'use client';

import { SettingsGrid } from './Integrations/IntegrationTable';
import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Truck, Settings2, Plus, Trash2, Save, RefreshCw, CheckCircle2,
  Clock, AlertCircle, Building2, Layers, CheckSquare, Sparkles, X, Edit3, ArrowRight, Lock,
  ShieldCheck, Users, UserCheck
} from 'lucide-react';
import {
  getOrderPipelineConfig,
  saveOrderPipelineConfig,
  resetOrderPipelineConfig
} from '@/app/actions/orderPipelineConfig';
import { getTenantBranches } from '@/app/actions/tenantBranches';
import { getTeamMembers } from '@/app/actions/team';
import { crmConfirm } from '@/components/common/GlobalAlertDialog';

const ALL_TENANTS = [
  { code: 'TNT00002', name: 'New Swan Group' },
  { code: 'TNT00001', name: 'SuPuja Creations' },
  { code: 'TNT00003', name: 'Testing NSG' }
];

const DEPARTMENTS = [
  'Sales / Order Desk',
  'Accounts / Billing',
  'Sales / Coordination',
  'Accounts & Sales',
  'Accounts Team',
  'Plant / Works',
  'Plant Floor Supervisor',
  'Quality Assurance (QC)',
  'Godown / Logistics',
  'Gate & Logistics',
  'Customer Support'
];

const AVAILABLE_ROLES = [
  { key: 'admin', label: 'Admin / Master Admin', color: '#dc2626' },
  { key: 'crm', label: 'CRM Head', color: '#2563eb' },
  { key: 'sales_coordinator', label: 'Sales Coordinator', color: '#7c3aed' },
  { key: 'sales_manager', label: 'Sales Manager', color: '#0284c7' },
  { key: 'sales_executive', label: 'Sales Executive', color: '#0d9488' },
  { key: 'accounts_team', label: 'Accounts & Billing', color: '#4f46e5' },
  { key: 'process_coordinator', label: 'Process Coordinator', color: '#0891b2' },
  { key: 'plant_supervisor', label: 'Plant / Works Supervisor', color: '#d97706' },
  { key: 'quality_assurance', label: 'Quality Assurance (QC)', color: '#16a34a' },
  { key: 'logistics_incharge', label: 'Logistics & Dispatch', color: '#ea580c' },
  { key: 'customer_support', label: 'Customer Support', color: '#db2777' },
  { key: 'telecaller', label: 'Telecaller / Order Desk', color: '#64748b' },
  { key: 'hod_dept_head', label: 'HOD / Dept Head', color: '#9333ea' }
];

const FIELD_TYPES = [
  { value: 'text', label: 'Single-line Text' },
  { value: 'number', label: 'Number / Amount' },
  { value: 'date', label: 'Date Picker (IST)' },
  { value: 'select', label: 'Dropdown / Multiple Choice' },
  { value: 'checkbox', label: 'Yes/No Checkbox' },
  { value: 'file', label: 'File / Document Upload' }
];

export default function OrderPipelineConfig({
  userCompany = 'New Swan Group',
  isMasterAdmin = false,
  userRole = ''
}) {
  const isMaster = isMasterAdmin === true || userRole === 'master_admin';

  // Determine user's company tenant code
  const userTenant = useMemo(() => {
    const comp = (userCompany || '').toLowerCase();
    if (comp.includes('supuja')) {
      return { code: 'TNT00001', name: 'SuPuja Creations' };
    }
    if (comp.includes('testing')) {
      return { code: 'TNT00003', name: 'Testing NSG' };
    }
    return { code: 'TNT00002', name: 'New Swan Group' };
  }, [userCompany]);

  // Only Master Admin can see other tenants. Tenant Admins strictly see their own!
  const availableTenants = useMemo(() => {
    if (isMaster) {
      return ALL_TENANTS;
    }
    return [userTenant];
  }, [isMaster, userTenant]);

  const [selectedTenant, setSelectedTenant] = useState(userTenant.code);
  const [selectedBranch, setSelectedBranch] = useState('All Branches');
  const [dynamicBranches, setDynamicBranches] = useState([]);

  // Load actual registered branches for selected tenant strictly from system records
  useEffect(() => {
    async function loadBranches() {
      try {
        const tenantObj = ALL_TENANTS.find(t => t.code === selectedTenant) || userTenant;
        const res = await getTenantBranches(tenantObj.name);
        if (res?.success && Array.isArray(res.branches)) {
          setDynamicBranches(res.branches);
        } else {
          setDynamicBranches([]);
        }
      } catch (_) {
        setDynamicBranches([]);
      }
    }
    loadBranches();
  }, [selectedTenant, userTenant]);

  // Construct branches list strictly from registered branches (No duplicates)
  const availableBranches = useMemo(() => {
    const list = [
      { code: 'All Branches', label: 'All Branches (Default Baseline)' }
    ];

    (dynamicBranches || []).forEach(db => {
      const branchCode = db.branch_code || db.id;
      const branchName = db.branch_name || db.name || 'Branch';
      const label = `${branchName} [${branchCode}]`;
      list.push({
        code: label,
        label: label
      });
    });

    return list;
  }, [dynamicBranches]);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [teamMembers, setTeamMembers] = useState([]);
  const [loadingMembers, setLoadingMembers] = useState(false);

  // Load team members for selected tenant
  useEffect(() => {
    async function loadTeam() {
      setLoadingMembers(true);
      try {
        const tenantObj = ALL_TENANTS.find(t => t.code === selectedTenant) || userTenant;
        const members = await getTeamMembers(tenantObj.name, selectedTenant);
        if (Array.isArray(members)) {
          setTeamMembers(members);
        } else {
          setTeamMembers([]);
        }
      } catch (err) {
        console.warn('Failed to load team members:', err);
        setTeamMembers([]);
      } finally {
        setLoadingMembers(false);
      }
    }
    loadTeam();
  }, [selectedTenant, userTenant]);

  // Pipeline Config State
  const [config, setConfig] = useState({
    tat_mode: 'DYNAMIC',
    default_advance_pct: 30,
    auto_skip_balance_on_full_advance: true,
    allow_regular_party_credit_waiver: true,
    allow_partial_split_lots: true,
    stages: []
  });

  // Active Stage for Custom Field Editing Modal
  const [editingStage, setEditingStage] = useState(null);
  const [newField, setNewField] = useState({
    id: '',
    label: '',
    type: 'text',
    optionsText: '',
    default_value: '',
    placeholder: '',
    required: false
  });

  // Fetch pipeline configuration
  const loadConfig = useCallback(async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const res = await getOrderPipelineConfig(selectedTenant, selectedBranch);
      if (res.success && res.config) {
        setConfig(res.config);
      } else {
        setErrorMsg(res.error || 'Failed to load pipeline configuration.');
      }
    } catch (err) {
      setErrorMsg(err.message);
    } finally {
      setLoading(false);
    }
  }, [selectedTenant, selectedBranch]);

  useEffect(() => {
    loadConfig();
  }, [loadConfig]);

  // Handle stage property updates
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

  // Add role to stage
  const handleAddRoleToStage = (stageId, roleKey) => {
    if (!roleKey) return;
    setConfig(prev => ({
      ...prev,
      stages: (prev.stages || []).map(st => {
        if (st.id === stageId) {
          const current = Array.isArray(st.authorized_roles) ? st.authorized_roles : [];
          if (!current.includes(roleKey)) {
            return { ...st, authorized_roles: [...current, roleKey] };
          }
        }
        return st;
      })
    }));
  };

  // Remove role from stage
  const handleRemoveRoleFromStage = (stageId, roleKey) => {
    setConfig(prev => ({
      ...prev,
      stages: (prev.stages || []).map(st => {
        if (st.id === stageId) {
          const current = Array.isArray(st.authorized_roles) ? st.authorized_roles : [];
          return { ...st, authorized_roles: current.filter(r => r !== roleKey) };
        }
        return st;
      })
    }));
  };

  // Assign employee incharge to stage
  const handleAssignEmpToStage = (stageId, empId) => {
    const emp = teamMembers.find(m => String(m.user_id || m.id) === String(empId));
    setConfig(prev => ({
      ...prev,
      stages: (prev.stages || []).map(st => {
        if (st.id === stageId) {
          return {
            ...st,
            assigned_emp_id: empId || '',
            assigned_emp_name: emp ? (emp.name || emp.full_name || emp.email || '') : ''
          };
        }
        return st;
      })
    }));
  };

  // Toggle stage active/inactive
  const handleToggleStage = (stageId) => {
    setConfig(prev => ({
      ...prev,
      stages: (prev.stages || []).map(st => {
        if (st.id === stageId) {
          return { ...st, is_enabled: !st.is_enabled };
        }
        return st;
      })
    }));
  };

  // Save changes
  const handleSaveConfig = async () => {
    setSaving(true);
    setErrorMsg('');
    setSaveSuccess(false);
    try {
      const res = await saveOrderPipelineConfig(selectedTenant, selectedBranch, config);
      if (res.success) {
        setSaveSuccess(true);
        setTimeout(() => setSaveSuccess(false), 3000);
      } else {
        setErrorMsg(res.error || 'Failed to save configuration');
      }
    } catch (err) {
      setErrorMsg(err.message);
    } finally {
      setSaving(false);
    }
  };

  // Reset to Defaults
  const handleReset = async () => {
    if (!(await crmConfirm(`Are you sure you want to restore the 13-stage baseline configuration for ${selectedTenant} (${selectedBranch})? Any custom modifications will be reset.`))) {
      return;
    }
    setLoading(true);
    try {
      const res = await resetOrderPipelineConfig(selectedTenant, selectedBranch);
      if (res.success && res.config) {
        setConfig(res.config);
        setSaveSuccess(true);
        setTimeout(() => setSaveSuccess(false), 3000);
      }
    } catch (err) {
      setErrorMsg(err.message);
    } finally {
      setLoading(false);
    }
  };

  // Open Custom Field Modal
  const openFieldModal = (stage) => {
    setEditingStage(stage);
    setNewField({
      id: '',
      label: '',
      type: 'text',
      optionsText: '',
      default_value: '',
      placeholder: '',
      required: false
    });
  };

  // Add Custom Field to Stage
  const handleAddCustomField = () => {
    if (!editingStage || !newField.label.trim()) {
      alert('Please enter a Field Label');
      return;
    }

    const fieldKey = (newField.id.trim() || newField.label.toLowerCase().replace(/[^a-z0-9_]/g, '_')).slice(0, 32);
    const existing = editingStage.custom_fields || [];
    if (existing.some(f => f.id === fieldKey)) {
      alert(`A field with ID "${fieldKey}" already exists on this stage.`);
      return;
    }

    const options = newField.type === 'select'
      ? newField.optionsText.split(',').map(s => s.trim()).filter(Boolean)
      : undefined;

    const constructedField = {
      id: fieldKey,
      label: newField.label.trim(),
      type: newField.type,
      default_value: newField.default_value,
      placeholder: newField.placeholder,
      required: newField.required,
      ...(options ? { options } : {})
    };

    const updatedStages = (config.stages || []).map(st => {
      if (st.id === editingStage.id) {
        const updatedFields = [...(st.custom_fields || []), constructedField];
        setEditingStage({ ...st, custom_fields: updatedFields });
        return { ...st, custom_fields: updatedFields };
      }
      return st;
    });

    setConfig(prev => ({ ...prev, stages: updatedStages }));
    setNewField({
      id: '',
      label: '',
      type: 'text',
      optionsText: '',
      default_value: '',
      placeholder: '',
      required: false
    });
  };

  // Delete Custom Field
  const handleDeleteCustomField = (fieldId) => {
    if (!editingStage) return;
    const updatedFields = (editingStage.custom_fields || []).filter(f => f.id !== fieldId);
    setEditingStage({ ...editingStage, custom_fields: updatedFields });

    setConfig(prev => ({
      ...prev,
      stages: (prev.stages || []).map(st => {
        if (st.id === editingStage.id) {
          return { ...st, custom_fields: updatedFields };
        }
        return st;
      })
    }));
  };

  return (
    <div data-settings-page="" className="min-w-0 w-full flex flex-col gap-5 p-0">
      {/* Header Banner */}
      <div data-panel-toolbar="" className="crm-saas-card bg-view-surface border border-solid border-view-border rounded-2xl p-3 md:px-6 md:py-5 flex justify-between items-center flex-wrap gap-3 md:gap-4">
        <div>
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[var(--spc-view-info-bg)] border border-solid border-[var(--spc-view-info-border)] flex items-center justify-center text-[var(--spc-view-info)] shrink-0">
              <Truck size={22} />
            </div>
            <div>
              <h2 className="text-base md:text-[1.2rem] font-extrabold m-0 text-view-text tracking-tight">
                Order to Delivery Pipeline Configuration
              </h2>
              <p className="hidden md:block m-0 mt-1 text-[0.82rem] text-view-muted">
                Customize 13 lifecycle stages, TAT SLAs, dynamic custom fields, and split lot policies per Tenant &amp; Branch.
              </p>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-3 flex-wrap">
          <button
            type="button"
            onClick={handleReset}
            disabled={loading || saving}
            className="crm-saas-btn-secondary border border-solid border-view-border bg-canvas hover:bg-view-raised text-view-muted hover:text-view-text px-4 py-2 text-[0.82rem] font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
          >
            <RefreshCw size={14} />
            Reset Defaults
          </button>

          <button
            type="button"
            onClick={handleSaveConfig}
            disabled={loading || saving}
            className={`${
              saveSuccess
                ? 'border-0 rounded-xl bg-[var(--spc-view-success-fill)] hover:brightness-110 text-white shadow-card'
                : 'crm-saas-btn-primary border-0'
            } px-5 py-2 text-[0.84rem] font-bold inline-flex items-center gap-2 transition-all ${
              saving ? 'cursor-not-allowed opacity-80' : 'cursor-pointer'
            }`}
          >
            {saving ? (
              <>
                <RefreshCw size={15} className="animate-spin" />
                Saving...
              </>
            ) : saveSuccess ? (
              <>
                <CheckCircle2 size={15} />
                Saved Successfully!
              </>
            ) : (
              <>
                <Save size={15} />
                Save Pipeline Config
              </>
            )}
          </button>
        </div>
      </div>

      {/* Scope Selector Bar (Tenant Code & Branch Code) */}
      <div className="crm-saas-card bg-view-surface border border-solid border-view-border rounded-2xl p-3 md:px-5 md:py-4 flex gap-3 md:gap-5 flex-wrap items-center">
        {/* Tenant Scope */}
        <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 w-full sm:w-auto sm:flex-[1_1_280px] min-w-0">
          <Building2 size={16} className="text-[var(--spc-view-info)] shrink-0" />
          <span className="text-[0.82rem] font-bold text-view-muted whitespace-nowrap">
            Tenant / Company:
          </span>
          {isMaster ? (
            <select
              className="crm-saas-input w-full sm:w-auto sm:flex-1 min-w-0 px-3 py-2 bg-canvas border border-solid border-view-border rounded-[0.65rem] text-view-text text-[0.84rem] font-bold cursor-pointer"
              value={selectedTenant}
              onChange={e => {
                setSelectedTenant(e.target.value);
                setSelectedBranch('All Branches');
              }}
            >
              {availableTenants.map(t => (
                <option key={t.code} value={t.code}>
                  {t.name} [{t.code}]
                </option>
              ))}
            </select>
          ) : (
            <div
              data-panel-toolbar=""
              className="flex-1 min-w-0 px-3 py-2 bg-canvas border border-solid border-view-border rounded-xl text-view-text text-[0.84rem] font-bold flex items-center justify-between gap-2"
            >
              <span className="truncate">{userTenant.name} [{userTenant.code}]</span>
              <span className="text-[0.72rem] text-[var(--spc-view-success)] font-bold bg-[var(--spc-view-success-bg)] border border-solid border-[var(--spc-view-success-border)] px-2 py-0.5 rounded-md inline-flex items-center gap-1 shrink-0">
                <Lock size={11} /> Workspace Locked
              </span>
            </div>
          )}
        </div>

        {/* Branch Scope */}
        <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 w-full sm:w-auto sm:flex-[1_1_340px] min-w-0">
          <Layers size={16} className="text-[var(--spc-view-violet)] shrink-0" />
          <span className="text-[0.82rem] font-bold text-view-muted whitespace-nowrap">
            Branch / Plant Scope:
          </span>
          <select
            className="crm-saas-input w-full sm:w-auto sm:flex-1 min-w-0 px-3 py-2 bg-canvas border border-solid border-view-border rounded-[0.65rem] text-view-text text-[0.84rem] font-bold cursor-pointer"
            value={selectedBranch}
            onChange={e => setSelectedBranch(e.target.value)}
          >
            {availableBranches.map(b => (
              <option key={b.code} value={b.code}>
                {b.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {errorMsg && (
        <div className="px-4 py-3 bg-[var(--spc-view-danger-bg)] border border-solid border-[var(--spc-view-danger-border)] rounded-xl text-[var(--spc-view-danger)] text-[0.84rem] font-medium flex items-center gap-2">
          <AlertCircle size={16} className="shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Global Commercial & TAT Rules Card */}
      <div className="crm-saas-card bg-view-surface border border-solid border-view-border rounded-2xl p-3 md:p-5 grid grid-cols-[repeat(auto-fit,minmax(min(100%,280px),1fr))] gap-3.5 md:gap-5">
        {/* TAT Mode */}
        <div className="flex flex-col gap-1.5">
          <label className="text-[0.82rem] font-bold text-view-text">
            ⏱️ TAT SLA Calculation Mode
          </label>
          <select
            className="crm-saas-input px-3 py-2 bg-canvas border border-solid border-view-border rounded-[0.65rem] text-view-text text-[0.84rem] cursor-pointer"
            value={config.tat_mode || 'DYNAMIC'}
            onChange={e => setConfig(prev => ({ ...prev, tat_mode: e.target.value }))}
          >
            <option value="DYNAMIC">Dynamic Handover (Actual Handover Timestamp + Target TAT)</option>
            <option value="FIXED">Fixed Baseline SLA (Planned Order Punch + Master TAT)</option>
            <option value="DUAL">Dual Mode (Show both Fixed Baseline &amp; Dynamic Handover)</option>
          </select>
          <span className="text-[0.74rem] text-view-muted">
            Controls how expected stage completion deadlines are calculated.
          </span>
        </div>

        {/* Commercial Policies */}
        <div className="flex flex-col gap-2">
          <label className="text-[0.82rem] font-bold text-view-text">
            💰 Commercial &amp; Advance Rules
          </label>
          <label className="flex items-center gap-2 text-[0.8rem] text-view-muted cursor-pointer hover:text-view-text transition-colors">
            <input
              type="checkbox"
              checked={!!config.auto_skip_balance_on_full_advance}
              onChange={e => setConfig(prev => ({ ...prev, auto_skip_balance_on_full_advance: e.target.checked }))}
              className="w-4 h-4 border border-solid border-line-strong cursor-pointer accent-[var(--accent-color)] shrink-0"
            />
            <span>Auto-skip balance payment (S09 &amp; S10) if 100% advance received upfront</span>
          </label>
          <label className="flex items-center gap-2 text-[0.8rem] text-view-muted cursor-pointer hover:text-view-text transition-colors">
            <input
              type="checkbox"
              checked={!!config.allow_regular_party_credit_waiver}
              onChange={e => setConfig(prev => ({ ...prev, allow_regular_party_credit_waiver: e.target.checked }))}
              className="w-4 h-4 border border-solid border-line-strong cursor-pointer accent-[var(--accent-color)] shrink-0"
            />
            <span>Allow regular trusted credit parties to waive advance &amp; proceed directly to production</span>
          </label>
          <label className="flex items-center gap-2 text-[0.8rem] text-view-muted cursor-pointer hover:text-view-text transition-colors">
            <input
              type="checkbox"
              checked={!!config.allow_partial_split_lots}
              onChange={e => setConfig(prev => ({ ...prev, allow_partial_split_lots: e.target.checked }))}
              className="w-4 h-4 border border-solid border-line-strong cursor-pointer accent-[var(--accent-color)] shrink-0"
            />
            <span>Allow partial split lots (dispatch ready units, keep remaining in active pipeline)</span>
          </label>
        </div>
      </div>

      {/* 13-Stages Configuration List */}
      <div className="crm-saas-card bg-view-surface border border-solid border-view-border rounded-2xl overflow-hidden">
        <div
          data-panel-toolbar=""
          className="px-3 py-3 md:px-5 md:py-4 border-0 border-b border-solid border-view-border flex justify-between items-center gap-3 flex-wrap"
        >
          <div>
            <h3 className="m-0 text-[0.98rem] font-extrabold text-view-text">
              13-Stage Master Lifecycle Flow
            </h3>
            <span className="text-[0.78rem] text-view-muted">
              Configure stage names, authorized roles, stage incharge, target TAT hours, and dynamic custom fields.
            </span>
          </div>
          <span className="text-[0.76rem] px-2.5 py-1 bg-[var(--spc-view-info-bg)] border border-solid border-[var(--spc-view-info-border)] text-[var(--spc-view-info)] rounded-md font-bold tabular-nums">
            {(config.stages || []).filter(s => s.is_enabled !== false).length} Active Stages
          </span>
        </div>

        {/* 3-Tier Execution Control Banner */}
        <div className="mx-3 my-3 md:mx-5 md:my-3.5 px-3 py-2.5 md:px-4 md:py-3 bg-[var(--spc-view-info-bg)] border border-solid border-[var(--spc-view-info-border)] rounded-xl flex items-start gap-3 text-[0.8rem] text-view-muted">
          <ShieldCheck size={18} className="text-[var(--spc-view-info)] shrink-0 mt-0.5" />
          <div className="flex-1 min-w-0">
            <strong className="text-view-text">3-Tier Stage Execution Control &amp; Permission Matrix Fallback:</strong>
            <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,240px),1fr))] gap-2 mt-1.5">
              <div>
                <span className="text-[var(--spc-view-success)] font-bold">1. Stage Incharge:</span> If an employee is selected, only they (or Admins) can advance this stage.
              </div>
              <div>
                <span className="text-[var(--spc-view-info)] font-bold">2. Authorized Roles:</span> If roles are picked, any staff with those roles can execute.
              </div>
              <div>
                <span className="text-[var(--spc-view-warning)] font-bold">3. Open Matrix Fallback:</span> If both are blank, access is decided directly by individual user <strong>Permission Matrix (View + Edit)</strong>.
              </div>
            </div>
          </div>
        </div>

        {loading ? (
          <div className="p-12 text-center text-view-muted flex flex-col items-center justify-center gap-2">
            <RefreshCw size={24} className="animate-spin text-accent" />
            <span className="text-sm font-medium">Loading pipeline configuration...</span>
          </div>
        ) : (
          <SettingsGrid id="order_stages" widths={{ stage: 98, active: 82, name: 214, roles: 220, incharge: 212, tat: 116, note: 192, fields: 210 }}
            rows={(config.stages || [])}>
            {(grid, mapRows) => (
            <table data-column-resize-managed="true" className="w-full table-fixed border-collapse text-left text-[0.83rem]" style={{ minWidth: grid.minWidth }}>
              <thead>
                <tr className="bg-view-raised border-0 border-b border-solid border-view-border text-view-muted">
                  <th className="px-3.5 py-3 font-semibold text-xs uppercase tracking-wider" style={grid.column('stage')}>Stage{grid.handle('stage')}</th>
                  <th className="px-3.5 py-3 font-semibold text-xs uppercase tracking-wider" style={grid.column('active')}>Active{grid.handle('active')}</th>
                  <th className="px-3.5 py-3 font-semibold text-xs uppercase tracking-wider" style={grid.column('name')}>Stage Name{grid.handle('name')}</th>
                  <th className="px-3.5 py-3 font-semibold text-xs uppercase tracking-wider" style={grid.column('roles')}>Authorized Roles (Multi-Select){grid.handle('roles')}</th>
                  <th className="px-3.5 py-3 font-semibold text-xs uppercase tracking-wider" style={grid.column('incharge')}>Stage Incharge (Assigned Emp){grid.handle('incharge')}</th>
                  <th className="px-3.5 py-3 font-semibold text-xs uppercase tracking-wider" style={grid.column('tat')}>Target TAT{grid.handle('tat')}</th>
                  <th className="px-3.5 py-3 font-semibold text-xs uppercase tracking-wider" style={grid.column('note')}>Default Note{grid.handle('note')}</th>
                  <th className="px-3.5 py-3 font-semibold text-xs uppercase tracking-wider text-center" style={grid.column('fields')}>Custom Fields</th>
                </tr>
              </thead>
              <tbody>
                {mapRows((stage) => {
                  const customFieldsCount = (stage.custom_fields || []).length;
                  const currentRoles = Array.isArray(stage.authorized_roles) ? stage.authorized_roles : [];

                  return (
                    <tr
                      key={stage.id}
                      className={`border-0 border-b border-solid border-view-border transition-colors hover:bg-view-raised/50 ${
                        stage.is_enabled === false ? 'opacity-50' : 'opacity-100'
                      }`}
                    >
                      {/* Stage ID */}
                      <td className="p-3.5 align-middle">
                        <span
                          className="inline-block px-2 py-1 rounded-md text-[0.76rem] font-extrabold border border-solid tabular-nums"
                          style={{
                            background: `${stage.color || '#3b82f6'}20`,
                            color: stage.color || '#3b82f6',
                            borderColor: `${stage.color || '#3b82f6'}40`
                          }}
                        >
                          {stage.id}
                        </span>
                      </td>

                      {/* Active Toggle Switch */}
                      <td className="p-3.5 align-middle">
                        <input
                          type="checkbox"
                          checked={stage.is_enabled !== false}
                          onChange={() => handleToggleStage(stage.id)}
                          className="cursor-pointer w-4 h-4 border border-solid border-line-strong accent-[var(--accent-color)]"
                        />
                      </td>

                      {/* Stage Name */}
                      <td className="p-3.5 align-middle">
                        <input
                          className="crm-saas-input w-full px-2.5 py-1.5 bg-canvas border border-solid border-view-border rounded-[0.65rem] text-view-text text-[0.83rem] font-bold"
                          type="text"
                          value={stage.name}
                          onChange={e => handleStageChange(stage.id, 'name', e.target.value)}
                        />
                      </td>

                      {/* Authorized Roles (Multi-Select Tags) */}
                      <td className="p-3.5 align-middle">
                        <div className="flex flex-col gap-1.5">
                          <div className="flex flex-wrap gap-1 min-h-[26px] items-center">
                            {currentRoles.length === 0 ? (
                              <span className="text-[0.73rem] text-view-muted italic">
                                🔓 All Roles / Fallback to Matrix
                              </span>
                            ) : (
                              currentRoles.map(rKey => {
                                const rObj = AVAILABLE_ROLES.find(r => r.key === rKey);
                                const rLabel = rObj?.label || rKey;
                                const rColor = rObj?.color || '#3b82f6';
                                return (
                                  <span
                                    key={rKey}
                                    className="inline-flex items-center gap-1 text-[0.71rem] font-bold px-1.5 py-0.5 rounded border border-solid"
                                    style={{
                                      background: `${rColor}15`,
                                      color: rColor,
                                      borderColor: `${rColor}35`
                                    }}
                                  >
                                    {rLabel}
                                    <button
                                      type="button"
                                      onClick={() => handleRemoveRoleFromStage(stage.id, rKey)}
                                      title={`Remove ${rLabel}`}
                                      className="bg-transparent border-0 cursor-pointer p-0 inline-flex items-center text-inherit hover:opacity-75 transition-opacity"
                                    >
                                      <X size={11} />
                                    </button>
                                  </span>
                                );
                              })
                            )}
                          </div>

                          <select
                            className="crm-saas-input w-full px-2 py-1 bg-canvas border border-solid border-view-border rounded-[0.65rem] text-view-text text-[0.75rem] cursor-pointer"
                            value=""
                            onChange={e => {
                              if (e.target.value) {
                                handleAddRoleToStage(stage.id, e.target.value);
                              }
                            }}
                          >
                            <option value="">➕ Add Authorized Role...</option>
                            {AVAILABLE_ROLES
                              .filter(r => !currentRoles.includes(r.key))
                              .map(r => (
                                <option key={r.key} value={r.key}>
                                  {r.label}
                                </option>
                              ))}
                          </select>
                        </div>
                      </td>

                      {/* Stage Incharge (Assigned Employee) */}
                      <td className="p-3.5 align-middle">
                        <div className="flex flex-col gap-1">
                          <select
                            value={stage.assigned_emp_id || ''}
                            onChange={e => handleAssignEmpToStage(stage.id, e.target.value)}
                            className={`crm-saas-input w-full px-2 py-1.5 bg-canvas rounded-md text-[0.76rem] border border-solid cursor-pointer ${
                              stage.assigned_emp_id
                                ? 'border-[var(--spc-view-success)] text-[var(--spc-view-success)] font-bold'
                                : 'border-view-border text-view-text font-normal'
                            }`}
                          >
                            <option value="">👥 Anyone with Role / Open</option>
                            {teamMembers.map(emp => {
                              const empId = emp.user_id || emp.id;
                              const empName = emp.name || emp.full_name || emp.email;
                              const empRole = emp.role || 'Staff';
                              return (
                                <option key={empId} value={empId}>
                                  👤 {empName} ({empRole})
                                </option>
                              );
                            })}
                          </select>
                          {stage.assigned_emp_name && (
                            <span className="text-[0.71rem] text-[var(--spc-view-success)] font-semibold">
                              ✓ Incharge: {stage.assigned_emp_name}
                            </span>
                          )}
                        </div>
                      </td>

                      {/* Target TAT */}
                      <td className="p-3.5 align-middle">
                        <div className="flex items-center gap-1.5">
                          <input
                            className="crm-saas-input w-14 px-1.5 py-1.5 bg-canvas border border-solid border-view-border rounded-[0.65rem] text-view-text text-[0.82rem] text-center tabular-nums"
                            type="number"
                            min="0"
                            max="720"
                            value={stage.tat_hours ?? 4}
                            onChange={e => handleStageChange(stage.id, 'tat_hours', Number(e.target.value) || 0)}
                          />
                          <span className="text-[0.76rem] text-view-muted">Hrs</span>
                        </div>
                      </td>

                      {/* Default Note */}
                      <td className="p-3.5 align-middle">
                        <input
                          className="crm-saas-input w-full px-2 py-1.5 bg-canvas border border-solid border-view-border rounded-[0.65rem] text-view-text text-[0.78rem]"
                          type="text"
                          value={stage.default_note || ''}
                          onChange={e => handleStageChange(stage.id, 'default_note', e.target.value)}
                          placeholder="Standard note text..."
                        />
                      </td>

                      {/* Custom Fields Action */}
                      <td className="p-3.5 align-middle text-center">
                        <button
                          type="button"
                          onClick={() => openFieldModal(stage)}
                          className={`px-2.5 py-1.5 rounded-md text-[0.78rem] font-bold inline-flex items-center gap-1.5 cursor-pointer border border-solid transition-colors tabular-nums ${
                            customFieldsCount > 0
                              ? 'bg-[var(--spc-view-violet-bg)] border-[var(--spc-view-violet-border)] text-[var(--spc-view-violet)] hover:brightness-95'
                              : 'bg-canvas border-view-border text-view-muted hover:bg-view-raised hover:text-view-text'
                          }`}
                        >
                          <Edit3 size={13} />
                          {customFieldsCount} Field{customFieldsCount === 1 ? '' : 's'}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            )}
          </SettingsGrid>
        )}
      </div>

      {/* Custom Fields Builder Modal */}
      {editingStage && (
        <div className="crm-saas-modal-backdrop z-[1000]">
          <div
            data-panel-dialog=""
            className="crm-saas-modal bg-view-surface border border-solid border-view-border rounded-2xl w-full max-w-[640px] max-h-[90vh] flex flex-col overflow-hidden"
          >
            {/* Modal Header */}
            <div
              data-panel-toolbar=""
              className="p-3.5 md:px-6 md:py-5 border-0 border-b border-solid border-view-border flex justify-between items-center gap-3"
            >
              <div>
                <h3 className="m-0 text-[1.1rem] font-extrabold text-view-text">
                  Dynamic Fields: {editingStage.id} — {editingStage.name}
                </h3>
                <span className="text-[0.8rem] text-view-muted">
                  Fields added here will automatically render in the Action Modal of this stage.
                </span>
              </div>
              <button
                type="button"
                onClick={() => setEditingStage(null)}
                className="bg-transparent border-0 text-view-muted hover:text-view-text hover:bg-view-raised rounded-lg cursor-pointer p-1.5 flex items-center justify-center transition-colors shrink-0"
              >
                <X size={20} />
              </button>
            </div>

            {/* Modal Content */}
            <div className="p-3.5 md:px-6 md:py-5 overflow-y-auto flex flex-col gap-4 md:gap-5">
              {/* Existing Fields List */}
              <div>
                <label className="text-[0.82rem] font-bold text-view-text mb-2 block tabular-nums">
                  Current Configured Fields ({(editingStage.custom_fields || []).length}):
                </label>
                {(editingStage.custom_fields || []).length === 0 ? (
                  <div className="p-5 bg-canvas border border-solid border-view-border rounded-xl text-center text-view-muted text-[0.82rem]">
                    No custom fields configured for this stage yet. Add one below.
                  </div>
                ) : (
                  <div className="flex flex-col gap-2">
                    {(editingStage.custom_fields || []).map((field) => (
                      <div
                        data-panel-toolbar=""
                        key={field.id}
                        className="flex items-center justify-between gap-3 px-3.5 py-2.5 bg-canvas border border-solid border-view-border rounded-xl text-[0.82rem]"
                      >
                        <div className="min-w-0">
                          <div className="font-bold text-view-text">
                            {field.label} {field.required && <span className="text-[var(--spc-view-danger)]">*</span>}
                          </div>
                          <div className="text-[0.74rem] text-view-muted mt-0.5 break-words">
                            Type: <span className="font-semibold text-[var(--spc-view-info)]">{field.type}</span> | Key: <code className="font-mono text-[0.72rem] bg-view-raised px-1 py-0.5 rounded">{field.id}</code>
                            {field.options && ` | Options: ${field.options.join(', ')}`}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleDeleteCustomField(field.id)}
                          className="bg-[var(--spc-view-danger-bg)] border border-solid border-[var(--spc-view-danger-border)] rounded-md text-[var(--spc-view-danger)] px-2 py-1.5 cursor-pointer inline-flex items-center gap-1 text-[0.74rem] font-semibold hover:brightness-95 transition-all shrink-0"
                        >
                          <Trash2 size={13} />
                          Remove
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Add New Custom Field Box */}
              <div className="bg-canvas border border-dashed border-view-border rounded-xl p-4 flex flex-col gap-3.5">
                <div className="text-[0.86rem] font-extrabold text-view-text flex items-center gap-1.5">
                  <Plus size={16} className="text-accent" />
                  Add New Custom Field
                </div>

                <div data-form-grid="" className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="text-[0.76rem] font-semibold text-view-muted">
                      Field Label *
                    </label>
                    <input
                      className="crm-saas-input w-full px-2.5 py-2 bg-view-surface border border-solid border-view-border rounded-[0.65rem] text-view-text text-[0.82rem] mt-1"
                      type="text"
                      placeholder="e.g. Tally PI Number"
                      value={newField.label}
                      onChange={e => setNewField({ ...newField, label: e.target.value })}
                    />
                  </div>

                  <div>
                    <label className="text-[0.76rem] font-semibold text-view-muted">
                      Field Type
                    </label>
                    <select
                      className="crm-saas-input w-full px-2.5 py-2 bg-view-surface border border-solid border-view-border rounded-[0.65rem] text-view-text text-[0.82rem] mt-1 cursor-pointer"
                      value={newField.type}
                      onChange={e => setNewField({ ...newField, type: e.target.value })}
                    >
                      {FIELD_TYPES.map(ft => (
                        <option key={ft.value} value={ft.value}>{ft.label}</option>
                      ))}
                    </select>
                  </div>
                </div>

                {newField.type === 'select' && (
                  <div>
                    <label className="text-[0.76rem] font-semibold text-view-muted">
                      Dropdown Options (comma-separated) *
                    </label>
                    <input
                      className="crm-saas-input w-full px-2.5 py-2 bg-view-surface border border-solid border-view-border rounded-[0.65rem] text-view-text text-[0.82rem] mt-1"
                      type="text"
                      placeholder="Option 1, Option 2, Option 3"
                      value={newField.optionsText}
                      onChange={e => setNewField({ ...newField, optionsText: e.target.value })}
                    />
                  </div>
                )}

                <div data-form-grid="" className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="text-[0.76rem] font-semibold text-view-muted">
                      Placeholder Text
                    </label>
                    <input
                      className="crm-saas-input w-full px-2.5 py-2 bg-view-surface border border-solid border-view-border rounded-[0.65rem] text-view-text text-[0.82rem] mt-1"
                      type="text"
                      placeholder="e.g. Enter voucher number"
                      value={newField.placeholder}
                      onChange={e => setNewField({ ...newField, placeholder: e.target.value })}
                    />
                  </div>

                  <div>
                    <label className="text-[0.76rem] font-semibold text-view-muted">
                      Default Value
                    </label>
                    <input
                      className="crm-saas-input w-full px-2.5 py-2 bg-view-surface border border-solid border-view-border rounded-[0.65rem] text-view-text text-[0.82rem] mt-1"
                      type="text"
                      placeholder="Optional default"
                      value={newField.default_value}
                      onChange={e => setNewField({ ...newField, default_value: e.target.value })}
                    />
                  </div>
                </div>

                <div data-panel-toolbar="" className="flex items-center justify-between gap-3 flex-wrap mt-1">
                  <label className="flex items-center gap-1.5 text-[0.8rem] text-view-muted cursor-pointer hover:text-view-text transition-colors">
                    <input
                      type="checkbox"
                      checked={newField.required}
                      onChange={e => setNewField({ ...newField, required: e.target.checked })}
                      className="w-4 h-4 border border-solid border-line-strong cursor-pointer accent-[var(--accent-color)]"
                    />
                    <span>Mandatory / Required Field</span>
                  </label>

                  <button
                    className="crm-saas-btn-primary border-0 px-4 py-2 text-[0.82rem] font-bold cursor-pointer inline-flex items-center gap-1.5"
                    type="button"
                    onClick={handleAddCustomField}
                  >
                    <Plus size={14} />
                    Insert Field
                  </button>
                </div>
              </div>
            </div>

            {/* Modal Footer */}
            <div className="p-3.5 md:px-6 md:py-4 border-0 border-t border-solid border-view-border flex justify-end bg-view-surface">
              <button
                className="crm-saas-btn-primary border-0 px-5 py-2 text-[0.84rem] font-bold cursor-pointer"
                type="button"
                onClick={() => setEditingStage(null)}
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
