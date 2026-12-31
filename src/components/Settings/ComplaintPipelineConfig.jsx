'use client';

import { SettingsGrid } from './Integrations/IntegrationTable';
import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  AlertTriangle, Settings2, Plus, Trash2, Save, RefreshCw, CheckCircle2,
  Clock, AlertCircle, Building2, Layers, CheckSquare, Sparkles, X, Edit3, ArrowRight, Lock,
  ShieldCheck, Users, UserCheck, Wrench, ShieldAlert
} from 'lucide-react';
import {
  getComplaintPipelineConfig,
  saveComplaintPipelineConfig,
  resetComplaintPipelineConfig
} from '@/app/actions/complaintPipelineConfig';
import { getTenantBranches } from '@/app/actions/tenantBranches';
import { getTeamMembers } from '@/app/actions/team';
import { crmConfirm } from '@/components/common/GlobalAlertDialog';

const ALL_TENANTS = [
  { code: 'TNT00002', name: 'New Swan Group' },
  { code: 'TNT00001', name: 'SuPuja Creations' },
  { code: 'TNT00003', name: 'Testing NSG' }
];

const DEPARTMENTS = [
  { id: 'QUALITY_ASSURANCE', label: 'Plant Quality Assurance (QA)' },
  { id: 'LOGISTICS_DISPATCH', label: 'Logistics & Dispatch' },
  { id: 'ACCOUNTS_FINANCE', label: 'Accounts & Billing' },
  { id: 'SERVICE_ENGINEERING', label: 'Field Service Engineering' },
  { id: 'SALES_DESK', label: 'Sales Coordination / Order Desk' }
];

const AVAILABLE_ROLES = [
  { key: 'admin', label: 'Admin / Master Admin', color: '#dc2626' },
  { key: 'crm', label: 'CRM Head', color: '#2563eb' },
  { key: 'service_engineer', label: 'Service Engineer / Tech', color: '#ec4899' },
  { key: 'quality_assurance', label: 'Quality Assurance (QC)', color: '#16a34a' },
  { key: 'logistics_incharge', label: 'Logistics & Dispatch', color: '#ea580c' },
  { key: 'accounts_team', label: 'Accounts & Billing', color: '#4f46e5' },
  { key: 'sales_coordinator', label: 'Sales Coordinator', color: '#7c3aed' },
  { key: 'sales_manager', label: 'Sales Manager', color: '#0284c7' },
  { key: 'telecaller', label: 'Telecaller / Order Desk', color: '#64748b' },
  { key: 'hod_dept_head', label: 'HOD / Dept Head', color: '#9333ea' }
];

const FIELD_TYPES = [
  { value: 'text', label: 'Single-line Text' },
  { value: 'number', label: 'Numeric Value (Quantity / Count)' },
  { value: 'date', label: 'Date Picker (IST)' },
  { value: 'select', label: 'Dropdown / Multiple Choice' },
  { value: 'checkbox', label: 'Yes/No Checkbox' },
  { value: 'file', label: 'File / Document Upload' }
];

export default function ComplaintPipelineConfig({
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

  // Master Configuration State
  const [config, setConfig] = useState({
    tat_mode: 'DYNAMIC',
    otp_verification_mandatory: true,
    job_card_photo_mandatory: true,
    max_photo_size_kb: 100,
    allow_external_technician: true,
    enable_spares_tracking: true,
    categories: [],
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
      const res = await getComplaintPipelineConfig(selectedTenant, selectedBranch);
      if (res.success && res.config) {
        setConfig(res.config);
      } else {
        setErrorMsg(res.error || 'Failed to load complaint pipeline configuration.');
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

  // Handle stage enable/disable toggle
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
            assigned_emp_name: emp ? (emp.emp_name || emp.name || emp.full_name) : ''
          };
        }
        return st;
      })
    }));
  };

  // Handle category property updates
  const handleCategoryChange = (catId, field, value) => {
    setConfig(prev => ({
      ...prev,
      categories: (prev.categories || []).map(cat => {
        if (cat.id === catId) {
          return { ...cat, [field]: value };
        }
        return cat;
      })
    }));
  };

  // Save Pipeline Configuration
  const handleSaveConfig = async () => {
    setSaving(true);
    setErrorMsg('');
    setSaveSuccess(false);

    try {
      const res = await saveComplaintPipelineConfig(selectedTenant, selectedBranch, config);
      if (res.success) {
        setSaveSuccess(true);
        setTimeout(() => setSaveSuccess(false), 3500);
      } else {
        setErrorMsg(res.error || 'Failed to save configuration.');
      }
    } catch (err) {
      setErrorMsg(err.message);
    } finally {
      setSaving(false);
    }
  };

  // Reset to Baseline
  const handleReset = async () => {
    if (!(await crmConfirm(`Are you sure you want to restore the default complaint pipeline configuration for ${selectedTenant} (${selectedBranch})? Any custom modifications will be reset.`))) {
      return;
    }
    setLoading(true);
    try {
      const res = await resetComplaintPipelineConfig(selectedTenant, selectedBranch);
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
    <div data-settings-page="" className="min-w-0 w-full flex flex-col gap-5">
      {/* Header Banner - Matching Order to Delivery Pipeline Config Style */}
      <div data-panel-toolbar="" className="crm-saas-card bg-view-surface p-3 md:px-6 md:py-5 flex justify-between items-center flex-wrap gap-3 md:gap-4">
        <div className="flex items-center gap-2.5">
          <div className="w-[38px] h-[38px] rounded-[10px] bg-rose-500/15 flex items-center justify-center text-[var(--spc-view-danger)] shrink-0">
            <ShieldAlert size={22} />
          </div>
          <div>
            <h2 className="m-0 text-base md:text-[1.2rem] font-extrabold text-ink">
              Complaint Management Pipeline Configuration
            </h2>
            <p className="hidden md:block m-0 mt-0.5 text-[0.82rem] text-muted">
              Customize 6 lifecycle stages, 8 category SLAs, technician assignment, and digital proof policies per Tenant &amp; Branch.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3 flex-wrap">
          <button
            type="button"
            onClick={handleReset}
            disabled={loading || saving}
            className="crm-saas-btn-secondary border border-solid border-line px-4 py-2 text-[0.82rem] font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-55 disabled:cursor-not-allowed"
          >
            <RefreshCw size={14} />
            Reset Defaults
          </button>

          <button
            type="button"
            onClick={handleSaveConfig}
            disabled={loading || saving}
            className={`border-0 rounded-xl px-5 py-2 text-[0.84rem] font-bold inline-flex items-center gap-2 shadow-sm transition-colors disabled:opacity-60 ${
              saving ? 'cursor-not-allowed' : 'cursor-pointer'
            } ${
              saveSuccess
                ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                : 'crm-saas-btn-primary'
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
      <div className="crm-saas-card bg-view-surface p-3 md:px-5 md:py-4 flex gap-3 md:gap-5 flex-wrap items-center">
        {/* Tenant Scope */}
        <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 w-full sm:w-auto sm:flex-[1_1_280px] min-w-0">
          <Building2 size={16} className="text-[var(--spc-view-info)] shrink-0" />
          <span className="text-[0.82rem] font-bold text-muted whitespace-nowrap">
            Tenant / Company:
          </span>
          {isMaster ? (
            <select
              className="crm-saas-input w-full sm:w-auto sm:flex-1 min-w-0 px-3 py-2 bg-canvas border border-solid border-line text-ink text-[0.84rem] font-bold"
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
            <div data-panel-toolbar="" className="flex-1 min-w-0 px-3 py-2 bg-canvas border border-solid border-line rounded-xl text-ink text-[0.84rem] font-bold flex items-center justify-between gap-2">
              <span className="truncate">{userTenant.name} [{userTenant.code}]</span>
              <span className="text-[0.72rem] text-[var(--spc-view-success)] font-bold bg-emerald-500/10 border border-solid border-emerald-500/25 px-2 py-0.5 rounded inline-flex items-center gap-1 shrink-0">
                <Lock size={11} /> Workspace Locked
              </span>
            </div>
          )}
        </div>

        {/* Branch Scope */}
        <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 w-full sm:w-auto sm:flex-[1_1_340px] min-w-0">
          <Layers size={16} className="text-accent shrink-0" />
          <span className="text-[0.82rem] font-bold text-muted whitespace-nowrap">
            Branch / Plant Scope:
          </span>
          <select
            className="crm-saas-input w-full sm:w-auto sm:flex-1 min-w-0 px-3 py-2 bg-canvas border border-solid border-line text-ink text-[0.84rem] font-bold"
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
        <div className="px-4 py-3 bg-rose-500/10 border border-solid border-rose-500/30 rounded-xl text-[var(--spc-view-danger)] text-[0.84rem] flex items-center gap-2">
          <AlertCircle size={16} className="shrink-0" />
          {errorMsg}
        </div>
      )}

      {/* Global Commercial & Field Service Policy Rules Card */}
      <div className="crm-saas-card bg-view-surface p-3 md:p-5 grid grid-cols-[repeat(auto-fit,minmax(min(100%,280px),1fr))] gap-3.5 md:gap-5">
        {/* TAT Mode */}
        <div className="flex flex-col gap-1.5">
          <label className="text-[0.82rem] font-bold text-ink">
            ⏱️ TAT SLA Calculation Mode
          </label>
          <select
            className="crm-saas-input px-3 py-2 bg-canvas border border-solid border-line text-ink text-[0.84rem]"
            value={config.tat_mode || 'DYNAMIC'}
            onChange={e => setConfig(prev => ({ ...prev, tat_mode: e.target.value }))}
          >
            <option value="DYNAMIC">Dynamic Handover (Actual Stage Transition Timestamp + Target TAT)</option>
            <option value="FIXED">Fixed Baseline SLA (Planned Ticket Creation + Master SLA)</option>
            <option value="DUAL">Dual Mode (Show both Fixed Baseline &amp; Dynamic Handover)</option>
          </select>
          <span className="text-[0.74rem] text-muted">
            Controls how expected stage completion deadlines are calculated in Indian Standard Time (IST).
          </span>
        </div>

        {/* Field Service & Technician Policies */}
        <div className="flex flex-col gap-2">
          <label className="text-[0.82rem] font-bold text-ink">
            🧑‍🔧 Field Service &amp; Technician Policies
          </label>
          <label className="flex items-center gap-2 text-[0.8rem] text-muted cursor-pointer">
            <input
              type="checkbox"
              checked={!!config.otp_verification_mandatory}
              onChange={e => setConfig(prev => ({ ...prev, otp_verification_mandatory: e.target.checked }))}
              className="m-0 border border-solid border-line-strong cursor-pointer"
            />
            <span>Mandatory Customer 4-Digit OTP in C05 before ticket closure</span>
          </label>
          <label className="flex items-center gap-2 text-[0.8rem] text-muted cursor-pointer">
            <input
              type="checkbox"
              checked={!!config.allow_external_technician}
              onChange={e => setConfig(prev => ({ ...prev, allow_external_technician: e.target.checked }))}
              className="m-0 border border-solid border-line-strong cursor-pointer"
            />
            <span>Allow authorized third-party / local vendor mechanic assignment in C03</span>
          </label>
          <label className="flex items-center gap-2 text-[0.8rem] text-muted cursor-pointer">
            <input
              type="checkbox"
              checked={!!config.enable_spares_tracking}
              onChange={e => setConfig(prev => ({ ...prev, enable_spares_tracking: e.target.checked }))}
              className="m-0 border border-solid border-line-strong cursor-pointer"
            />
            <span>Enable replacement spare parts consumption tracking on Digital Job Card</span>
          </label>
          <div className="flex items-center gap-2 mt-1 flex-wrap">
            <span className="text-[0.78rem] text-muted">Max Photo Size:</span>
            <input
              className="crm-saas-input w-[68px] px-1.5 py-1 bg-canvas border border-solid border-line text-ink text-[0.78rem] text-center tabular-nums"
              type="number"
              min={50}
              max={500}
              value={config.max_photo_size_kb || 100}
              onChange={e => setConfig(prev => ({ ...prev, max_photo_size_kb: Number(e.target.value) || 100 }))}
            />
            <span className="text-[0.76rem] text-[var(--spc-view-success)] font-semibold">KB (Client-side auto-compressed)</span>
          </div>
        </div>
      </div>

      {/* 8-Categories & SLA Auto-Routing Section */}
      <div className="crm-saas-card bg-view-surface overflow-hidden">
        <div data-panel-toolbar="" className="px-3 py-3 md:px-5 md:py-4 border-b border-solid border-line flex justify-between items-center flex-wrap gap-2">
          <div>
            <h3 className="m-0 text-[0.98rem] font-extrabold text-ink">
              8 Complaint Categories &amp; Department Routing Matrix
            </h3>
            <span className="text-[0.78rem] text-muted">
              Assign default departments, standard SLA turnaround hours, and technician deputation rules.
            </span>
          </div>
          <span className="text-[0.76rem] px-2.5 py-1 bg-rose-500/10 text-[var(--spc-view-danger)] border border-solid border-rose-500/25 rounded-md font-bold tabular-nums">
            {(config.categories || []).length} Categories Active
          </span>
        </div>

        <SettingsGrid id="complaint_categories" widths={{ name: 225, assignee: 235, sla: 155, required: 210 }}
          rows={(config.categories || [])}>
          {(grid, mapRows) => (
          <table data-column-resize-managed="true" className="w-full table-fixed border-collapse text-left text-[0.83rem]" style={{ minWidth: grid.minWidth }}>
            <thead>
              <tr className="bg-raised border-b border-solid border-line text-muted">
                <th className="px-4 py-3 font-bold" style={grid.column('name')}>Category Name{grid.handle('name')}</th>
                <th className="px-4 py-3 font-bold" style={grid.column('assignee')}>Default Assigned Department{grid.handle('assignee')}</th>
                <th className="px-4 py-3 font-bold" style={grid.column('sla')}>SLA (Hours){grid.handle('sla')}</th>
                <th className="px-4 py-3 font-bold" style={grid.column('required')}>Technician Requirement</th>
              </tr>
            </thead>
            <tbody>
              {mapRows(cat => (
                <tr key={cat.id} className="border-b border-solid border-line transition-colors hover:bg-raised">
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-2">
                      <div className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: cat.color || '#ef4444' }} />
                      <strong className="text-ink">{cat.name}</strong>
                    </div>
                  </td>

                  <td className="px-4 py-3">
                    <select
                      className="crm-saas-input w-full px-2 py-1.5 bg-canvas border border-solid border-line text-ink text-[0.8rem]"
                      value={cat.department}
                      onChange={e => handleCategoryChange(cat.id, 'department', e.target.value)}
                    >
                      {DEPARTMENTS.map(d => (
                        <option key={d.id} value={d.id}>{d.label}</option>
                      ))}
                    </select>
                  </td>

                  <td className="px-4 py-3">
                    <div className="flex items-center gap-1.5">
                      <input
                        className="crm-saas-input w-[60px] px-1.5 py-1.5 bg-canvas border border-solid border-line text-ink text-[0.82rem] text-center tabular-nums"
                        type="number"
                        min="1"
                        max="720"
                        value={cat.sla_hours || 24}
                        onChange={e => handleCategoryChange(cat.id, 'sla_hours', Number(e.target.value) || 24)}
                      />
                      <span className="text-[0.76rem] text-muted">Hrs</span>
                    </div>
                  </td>

                  <td className="px-4 py-3">
                    <select
                      className="crm-saas-input w-full px-2 py-1.5 bg-canvas border border-solid border-line text-ink text-[0.8rem]"
                      value={cat.technician_mode || 'NONE'}
                      onChange={e => handleCategoryChange(cat.id, 'technician_mode', e.target.value)}
                    >
                      <option value="MANDATORY">🧑‍🔧 Mandatory Field Visit</option>
                      <option value="OPTIONAL">Optional Site Visit</option>
                      <option value="NONE">None (Internal Dept Action)</option>
                    </select>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          )}
        </SettingsGrid>
      </div>

      {/* 6-Stages Configuration List - EXACT SAME TABLE AS OrderPipelineConfig */}
      <div className="crm-saas-card bg-view-surface overflow-hidden">
        <div data-panel-toolbar="" className="px-3 py-3 md:px-5 md:py-4 border-b border-solid border-line flex justify-between items-center flex-wrap gap-2">
          <div>
            <h3 className="m-0 text-[0.98rem] font-extrabold text-ink">
              6-Stage Master Complaint Lifecycle Flow
            </h3>
            <span className="text-[0.78rem] text-muted">
              Configure stage names, authorized roles, stage incharge, target TAT hours, and dynamic custom fields.
            </span>
          </div>
          <span className="text-[0.76rem] px-2.5 py-1 bg-blue-500/10 text-[var(--spc-view-info)] border border-solid border-blue-500/25 rounded-md font-bold tabular-nums">
            {(config.stages || []).filter(s => s.is_enabled !== false).length} Active Stages
          </span>
        </div>

        {/* 3-Tier Execution Control Banner */}
        <div className="mx-3 my-3 md:mx-5 md:my-3.5 px-3 py-2.5 md:px-4 md:py-3 bg-blue-500/10 border border-solid border-blue-500/25 rounded-xl flex items-start gap-3 text-[0.8rem] text-muted">
          <ShieldCheck size={18} className="text-[var(--spc-view-info)] shrink-0 mt-0.5" />
          <div>
            <strong className="text-ink">3-Tier Stage Execution Control &amp; Permission Matrix Fallback:</strong>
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
          <div className="p-12 text-center text-muted">
            <RefreshCw size={24} className="animate-spin mx-auto mb-2 block" />
            Loading complaint pipeline configuration...
          </div>
        ) : (
          <SettingsGrid id="complaint_stages" widths={{ stage: 98, active: 82, name: 214, roles: 220, incharge: 212, tat: 116, note: 192, fields: 210 }}
            rows={(config.stages || [])}>
            {(grid, mapRows) => (
            <table data-column-resize-managed="true" className="w-full table-fixed border-collapse text-left text-[0.83rem]" style={{ minWidth: grid.minWidth }}>
              <thead>
                <tr className="bg-raised border-b border-solid border-line text-muted">
                  <th className="px-3.5 py-3 font-bold" style={grid.column('stage')}>Stage{grid.handle('stage')}</th>
                  <th className="px-3.5 py-3 font-bold" style={grid.column('active')}>Active{grid.handle('active')}</th>
                  <th className="px-3.5 py-3 font-bold" style={grid.column('name')}>Stage Name{grid.handle('name')}</th>
                  <th className="px-3.5 py-3 font-bold" style={grid.column('roles')}>Authorized Roles (Multi-Select){grid.handle('roles')}</th>
                  <th className="px-3.5 py-3 font-bold" style={grid.column('incharge')}>Stage Incharge (Assigned Emp){grid.handle('incharge')}</th>
                  <th className="px-3.5 py-3 font-bold" style={grid.column('tat')}>Target TAT{grid.handle('tat')}</th>
                  <th className="px-3.5 py-3 font-bold" style={grid.column('note')}>Default Note{grid.handle('note')}</th>
                  <th className="px-3.5 py-3 font-bold text-center" style={grid.column('fields')}>Custom Fields</th>
                </tr>
              </thead>
              <tbody>
                {mapRows((stage) => {
                  const customFieldsCount = (stage.custom_fields || []).length;
                  const currentRoles = Array.isArray(stage.authorized_roles) ? stage.authorized_roles : [];

                  return (
                    <tr
                      key={stage.id}
                      className={`border-b border-solid border-line transition-colors hover:bg-raised ${
                        stage.is_enabled === false ? 'opacity-50' : 'opacity-100'
                      }`}
                    >
                      {/* Stage ID */}
                      <td className="px-3.5 py-3.5">
                        <span
                          className="inline-block px-2 py-1 rounded-md border border-solid text-[0.76rem] font-extrabold tabular-nums"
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
                      <td className="px-3.5 py-3.5">
                        <input
                          type="checkbox"
                          checked={stage.is_enabled !== false}
                          onChange={() => handleToggleStage(stage.id)}
                          className="m-0 border border-solid border-line-strong cursor-pointer w-4 h-4"
                        />
                      </td>

                      {/* Stage Name */}
                      <td className="px-3.5 py-3.5">
                        <input
                          className="crm-saas-input w-full px-2.5 py-1.5 bg-canvas border border-solid border-line text-ink text-[0.83rem] font-bold"
                          type="text"
                          value={stage.name}
                          onChange={e => handleStageChange(stage.id, 'name', e.target.value)}
                        />
                      </td>

                      {/* Authorized Roles (Multi-Select Tags) */}
                      <td className="px-3.5 py-3.5">
                        <div className="flex flex-col gap-1.5">
                          <div className="flex flex-wrap gap-1 min-h-[26px] items-center">
                            {currentRoles.length === 0 ? (
                              <span className="text-[0.73rem] text-muted italic">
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
                                    className="inline-flex items-center gap-1 border border-solid text-[0.71rem] font-bold px-1.5 py-0.5 rounded"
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
                                      className="bg-transparent border-0 cursor-pointer p-0 inline-flex items-center text-inherit"
                                    >
                                      <X size={11} />
                                    </button>
                                  </span>
                                );
                              })
                            )}
                          </div>

                          <select
                            className="crm-saas-input w-full px-2 py-1 bg-canvas border border-solid border-line text-ink text-[0.75rem]"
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
                      <td className="px-3.5 py-3.5">
                        <div className="flex flex-col gap-1">
                          <select
                            value={stage.assigned_emp_id || ''}
                            onChange={e => handleAssignEmpToStage(stage.id, e.target.value)}
                            className={`crm-saas-input w-full px-2 py-1.5 bg-canvas border border-solid text-[0.76rem] ${
                              stage.assigned_emp_id
                                ? 'border-emerald-500/60 text-[var(--spc-view-success)] font-bold'
                                : 'border-line text-ink font-normal'
                            }`}
                          >
                            <option value="">👥 Anyone with Role / Open</option>
                            {teamMembers.map(emp => {
                              const empId = emp.user_id || emp.id;
                              const empName = emp.emp_name || emp.name || emp.full_name || emp.email;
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
                      <td className="px-3.5 py-3.5">
                        <div className="flex items-center gap-1.5">
                          <input
                            className="crm-saas-input w-[55px] px-1.5 py-1.5 bg-canvas border border-solid border-line text-ink text-[0.82rem] text-center tabular-nums"
                            type="number"
                            min="0"
                            max="720"
                            value={stage.tat_hours ?? 4}
                            onChange={e => handleStageChange(stage.id, 'tat_hours', Number(e.target.value) || 0)}
                          />
                          <span className="text-[0.76rem] text-muted">Hrs</span>
                        </div>
                      </td>

                      {/* Default Note */}
                      <td className="px-3.5 py-3.5">
                        <input
                          className="crm-saas-input w-full px-2 py-1.5 bg-canvas border border-solid border-line text-ink text-[0.78rem]"
                          type="text"
                          value={stage.default_note || ''}
                          onChange={e => handleStageChange(stage.id, 'default_note', e.target.value)}
                          placeholder="Standard note text..."
                        />
                      </td>

                      {/* Custom Fields Action */}
                      <td className="px-3.5 py-3.5 text-center">
                        <button
                          type="button"
                          onClick={() => openFieldModal(stage)}
                          className={`px-2.5 py-1.5 rounded-lg text-[0.78rem] font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors tabular-nums ${
                            customFieldsCount > 0
                              ? 'bg-accent/10 border border-solid border-accent/50 text-accent hover:bg-accent/15'
                              : 'crm-saas-btn-secondary border border-solid border-line text-muted'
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

      {/* Custom Fields Builder Modal - EXACT SAME AS OrderPipelineConfig */}
      {editingStage && (
        <div className="crm-saas-modal-backdrop z-[1000]">
          <div data-panel-dialog="" className="crm-saas-modal w-full max-w-[640px] max-h-[90vh] flex flex-col overflow-hidden">
            {/* Modal Header */}
            <div data-panel-toolbar="" className="p-3.5 md:px-6 md:py-5 border-b border-solid border-line flex justify-between items-center gap-3">
              <div>
                <h3 className="m-0 text-[1.1rem] font-extrabold text-ink">
                  Dynamic Fields: {editingStage.id} — {editingStage.name}
                </h3>
                <span className="text-[0.8rem] text-muted">
                  Fields added here will automatically render in the Action Modal of this stage.
                </span>
              </div>
              <button
                type="button"
                onClick={() => setEditingStage(null)}
                className="bg-transparent border-0 text-muted hover:text-ink cursor-pointer p-1.5 flex rounded-md transition-colors"
              >
                <X size={20} />
              </button>
            </div>

            {/* Modal Content */}
            <div className="p-3.5 md:px-6 md:py-5 overflow-y-auto flex flex-col gap-4 md:gap-5">
              {/* Existing Fields List */}
              <div>
                <label className="text-[0.82rem] font-bold text-ink mb-2 block tabular-nums">
                  Current Configured Fields ({(editingStage.custom_fields || []).length}):
                </label>
                {(editingStage.custom_fields || []).length === 0 ? (
                  <div className="p-5 bg-canvas border border-dashed border-line rounded-xl text-center text-muted text-[0.82rem]">
                    No custom fields configured for this stage yet. Add one below.
                  </div>
                ) : (
                  <div className="flex flex-col gap-2">
                    {(editingStage.custom_fields || []).map((field) => (
                      <div
                        data-panel-toolbar=""
                        key={field.id}
                        className="flex items-center justify-between gap-3 px-3.5 py-2.5 bg-canvas border border-solid border-line rounded-xl text-[0.82rem]"
                      >
                        <div className="min-w-0">
                          <div className="font-bold text-ink">
                            {field.label} {field.required && <span className="text-[var(--spc-view-danger)]">*</span>}
                          </div>
                          <div className="text-[0.74rem] text-muted mt-0.5">
                            Type: <span className="font-semibold text-[var(--spc-view-info)]">{field.type}</span> | Key: <code className="font-mono">{field.id}</code>
                            {field.options && ` | Options: ${field.options.join(', ')}`}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleDeleteCustomField(field.id)}
                          className="bg-rose-500/10 hover:bg-rose-500/20 border border-solid border-rose-500/30 rounded-md text-[var(--spc-view-danger)] px-2 py-1.5 cursor-pointer flex items-center gap-1 text-[0.74rem] font-semibold shrink-0 transition-colors"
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
              <div className="bg-canvas border border-dashed border-line-strong rounded-xl p-4 flex flex-col gap-3.5">
                <div className="text-[0.86rem] font-extrabold text-ink flex items-center gap-1.5">
                  <Plus size={16} className="text-accent" />
                  Add New Custom Field
                </div>

                <div data-form-grid="" className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="text-[0.76rem] font-semibold text-muted block mb-1">
                      Field Label *
                    </label>
                    <input
                      className="crm-saas-input w-full px-2.5 py-2 bg-surface border border-solid border-line text-ink text-[0.82rem]"
                      type="text"
                      placeholder="e.g. Defect Component Name"
                      value={newField.label}
                      onChange={e => setNewField({ ...newField, label: e.target.value })}
                    />
                  </div>

                  <div>
                    <label className="text-[0.76rem] font-semibold text-muted block mb-1">
                      Field Type
                    </label>
                    <select
                      className="crm-saas-input w-full px-2.5 py-2 bg-surface border border-solid border-line text-ink text-[0.82rem]"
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
                    <label className="text-[0.76rem] font-semibold text-muted block mb-1">
                      Dropdown Options (comma-separated) *
                    </label>
                    <input
                      className="crm-saas-input w-full px-2.5 py-2 bg-surface border border-solid border-line text-ink text-[0.82rem]"
                      type="text"
                      placeholder="Option 1, Option 2, Option 3"
                      value={newField.optionsText}
                      onChange={e => setNewField({ ...newField, optionsText: e.target.value })}
                    />
                  </div>
                )}

                <div data-form-grid="" className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="text-[0.76rem] font-semibold text-muted block mb-1">
                      Placeholder Text
                    </label>
                    <input
                      className="crm-saas-input w-full px-2.5 py-2 bg-surface border border-solid border-line text-ink text-[0.82rem]"
                      type="text"
                      placeholder="e.g. Enter value"
                      value={newField.placeholder}
                      onChange={e => setNewField({ ...newField, placeholder: e.target.value })}
                    />
                  </div>

                  <div>
                    <label className="text-[0.76rem] font-semibold text-muted block mb-1">
                      Default Value
                    </label>
                    <input
                      className="crm-saas-input w-full px-2.5 py-2 bg-surface border border-solid border-line text-ink text-[0.82rem]"
                      type="text"
                      placeholder="Optional default"
                      value={newField.default_value}
                      onChange={e => setNewField({ ...newField, default_value: e.target.value })}
                    />
                  </div>
                </div>

                <div data-panel-toolbar="" className="flex items-center justify-between flex-wrap gap-2 mt-1">
                  <label className="flex items-center gap-1.5 text-[0.8rem] text-muted cursor-pointer">
                    <input
                      type="checkbox"
                      checked={newField.required}
                      onChange={e => setNewField({ ...newField, required: e.target.checked })}
                      className="m-0 border border-solid border-line-strong cursor-pointer"
                    />
                    <span>Mandatory / Required Field</span>
                  </label>

                  <button
                    className="crm-saas-btn-primary border-0 px-4 py-2 text-[0.82rem] font-bold inline-flex items-center gap-1.5 cursor-pointer"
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
            <div className="p-3.5 md:px-6 md:py-4 border-t border-solid border-line flex justify-end bg-surface">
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
