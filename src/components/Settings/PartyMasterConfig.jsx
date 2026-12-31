'use client';

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Users, Building2, Layers, Sparkles, Hash, PhoneCall, ShieldCheck,
  CheckSquare, Save, RefreshCw, AlertCircle, CheckCircle2,
  ChevronRight, Eye, Edit3, Settings2, CreditCard, Clock, Truck,
  AlertTriangle, Lock, UserCheck, Check, DollarSign, MapPin
} from 'lucide-react';
import {
  getPartyMasterConfig,
  savePartyMasterConfig,
  resetPartyMasterConfig
} from '@/app/actions/partyMasterConfig';
import { getTenantBranches } from '@/app/actions/tenantBranches';
import UniversalBranchSelect from '@/components/common/UniversalBranchSelect';
import { crmConfirm } from '@/components/common/GlobalAlertDialog';

const ALL_TENANTS = [
  { code: 'TNT00002', name: 'New Swan Group' },
  { code: 'TNT00001', name: 'SuPuja Creations' },
  { code: 'TNT00003', name: 'Testing NSG' }
];

const CONFIG_TABS = [
  { id: 'numbering', label: 'Party Code & Numbering', icon: <Hash size={16} /> },
  { id: 'tiers', label: 'Partner Tiers & Categories', icon: <Users size={16} /> },
  { id: 'stages', label: 'Onboarding Stages (S00-S08)', icon: <Layers size={16} /> },
  { id: 'commercial', label: 'Commercial & Billing Terms', icon: <CreditCard size={16} /> }
];

const CALLING_FREQUENCIES = [
  { id: 'DAILY', label: 'Daily (Every Working Day)' },
  { id: 'WEEKLY', label: 'Weekly (Once a Week)' },
  { id: 'HALF_MONTHLY', label: 'Half-Monthly (Twice a Month)' },
  { id: 'MONTHLY', label: 'Monthly (Standard 30 Days)' },
  { id: 'QUARTERLY', label: 'Quarterly (Every 90 Days)' }
];

const DAYS_OF_WEEK = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

const BILLING_ROUTE_OPTIONS = [
  { id: 'DIRECT_COMPANY_BILLING', label: 'Direct Company / Factory Billing' },
  { id: 'DISTRIBUTOR_BILLED', label: 'Distributor Billed (Through Parent Hub)' },
  { id: 'DEALER_BILLED', label: 'Dealer Billed (Sub-Dealer Retail)' }
];

export default function PartyMasterConfig({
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

  // Master Admin can switch tenants, tenant admins strictly see their own
  const availableTenants = useMemo(() => {
    if (isMaster) return ALL_TENANTS;
    return [userTenant];
  }, [isMaster, userTenant]);

  const [selectedTenant, setSelectedTenant] = useState(userTenant.code);
  const [selectedBranch, setSelectedBranch] = useState('All Branches');
  const [tenantBranches, setTenantBranches] = useState([]);
  const [activeTab, setActiveTab] = useState('numbering');

  const [config, setConfig] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [message, setMessage] = useState(null);

  // Load branches for selected tenant
  useEffect(() => {
    let isMounted = true;
    async function loadBranches() {
      try {
        const res = await getTenantBranches(selectedTenant);
        if (isMounted && res?.success) {
          setTenantBranches(res.branches || []);
        }
      } catch (err) {
        console.error('Failed to load branches:', err);
      }
    }
    loadBranches();
    return () => { isMounted = false; };
  }, [selectedTenant]);

  // Load config for selected tenant and branch
  const loadConfig = useCallback(async () => {
    setIsLoading(true);
    setMessage(null);
    try {
      const res = await getPartyMasterConfig(selectedTenant, selectedBranch);
      if (res?.success && res.config) {
        setConfig(res.config);
      } else {
        setMessage({ type: 'error', text: res?.error || 'Failed to load configuration' });
      }
    } catch (err) {
      setMessage({ type: 'error', text: err.message || 'Error fetching config' });
    } finally {
      setIsLoading(false);
    }
  }, [selectedTenant, selectedBranch]);

  useEffect(() => {
    loadConfig();
  }, [loadConfig]);

  // Save handler
  const handleSave = async () => {
    if (!config) return;
    setIsSaving(true);
    setMessage(null);
    try {
      const res = await savePartyMasterConfig(selectedTenant, selectedBranch, config);
      if (res?.success) {
        setMessage({ type: 'success', text: `Configuration successfully saved for ${selectedBranch}!` });
        // Dispatch window event so open operational tabs can sync in real-time
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('party_config_updated', {
            detail: { tenantCode: selectedTenant, branchName: selectedBranch, config }
          }));
        }
      } else {
        setMessage({ type: 'error', text: res?.error || 'Failed to save configuration' });
      }
    } catch (err) {
      setMessage({ type: 'error', text: err.message || 'Error saving config' });
    } finally {
      setIsSaving(false);
    }
  };

  // Reset handler
  const handleReset = async () => {
    if (!(await crmConfirm(`Are you sure you want to reset ${selectedBranch} configuration to standard baseline?`))) {
      return;
    }
    setIsSaving(true);
    setMessage(null);
    try {
      const res = await resetPartyMasterConfig(selectedTenant, selectedBranch);
      if (res?.success) {
        setConfig(res.config);
        setMessage({ type: 'success', text: 'Configuration reset to factory defaults!' });
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('party_config_updated', {
            detail: { tenantCode: selectedTenant, branchName: selectedBranch, config: res.config }
          }));
        }
      } else {
        setMessage({ type: 'error', text: res?.error || 'Failed to reset configuration' });
      }
    } catch (err) {
      setMessage({ type: 'error', text: err.message || 'Error resetting config' });
    } finally {
      setIsSaving(false);
    }
  };

  // State updates helpers
  const updateGeneral = (key, value) => {
    setConfig(prev => ({
      ...prev,
      general: {
        ...(prev?.general || {}),
        [key]: value
      }
    }));
  };

  const updateTier = (tierId, updates) => {
    setConfig(prev => ({
      ...prev,
      tiers: (prev?.tiers || []).map(t => t.id === tierId ? { ...t, ...updates } : t)
    }));
  };

  const updateStage = (stageId, updates) => {
    setConfig(prev => ({
      ...prev,
      stages: (prev?.stages || []).map(s => s.id === stageId ? { ...s, ...updates } : s)
    }));
  };

  const updateCallingDefaults = (key, value) => {
    setConfig(prev => ({
      ...prev,
      order_calling_defaults: {
        ...(prev?.order_calling_defaults || {}),
        [key]: value
      }
    }));
  };

  const updateCommercialDefaults = (key, value) => {
    setConfig(prev => ({
      ...prev,
      commercial_defaults: {
        ...(prev?.commercial_defaults || {}),
        [key]: value
      }
    }));
  };

  // Dynamic Live Preview of Universal Party Code
  const samplePartyCode = useMemo(() => {
    if (!config?.general) return 'PTY-NSMLR-000001';
    const pfx = config.general.party_code_prefix || 'PTY-';
    const br = config.general.include_branch_code ? 'NSMLR-' : '';
    const pad = parseInt(config.general.sequence_padding, 10) || 6;
    const start = parseInt(config.general.start_sequence, 10) || 1;
    const seqStr = String(start).padStart(pad, '0');
    return `${pfx}${br}${seqStr}`;
  }, [config?.general]);

  const sampleChannelCodes = useMemo(() => {
    if (!config?.general) return { dst: 'DST-NSMLR-000001', dlr: 'DLR-NSMLR-000001', sub: 'SUB-NSMLR-000001' };
    const pad = parseInt(config.general.sequence_padding, 10) || 6;
    const start = parseInt(config.general.start_sequence, 10) || 1;
    const seqStr = String(start).padStart(pad, '0');
    return {
      dst: `${config.general.distributor_code_prefix || 'DST-'}NSMLR-${seqStr}`,
      dlr: `${config.general.dealer_code_prefix || 'DLR-'}NSMLR-${seqStr}`,
      sub: `${config.general.subdealer_code_prefix || 'SUB-'}NSMLR-${seqStr}`
    };
  }, [config?.general]);

  if (isLoading) {
    return (
      <div className="p-12 text-center text-muted">
        <RefreshCw size={28} className="animate-spin mx-auto mb-4 text-accent" />
        <p className="m-0 text-[0.95rem]">Loading Party Master configuration...</p>
      </div>
    );
  }

  return (
    <div data-settings-page="" className="min-w-0 w-full box-border flex flex-col gap-5 p-0">
      {/* Header bar */}
      <div data-panel-toolbar="" className="flex flex-wrap justify-between items-center gap-3 md:gap-4 pb-3.5 md:pb-5 border-b border-solid border-line">
        <div className="min-w-0">
          <div className="flex items-center gap-2.5">
            <div className="h-[38px] w-[38px] rounded-xl bg-blue-500/10 text-accent flex items-center justify-center shrink-0">
              <Users size={20} />
            </div>
            <div className="min-w-0">
              <h2 className="m-0 text-base md:text-[1.25rem] font-semibold text-ink">
                Party Master &amp; Channel Network Config
              </h2>
              <p className="hidden md:block m-0 text-[0.85rem] text-muted">
                Tenants aur branches ke anusar Partner numbering, tiers, onboarding stages, order frequency aur commercial terms configure karein
              </p>
            </div>
          </div>
        </div>

        {/* Action Controls */}
        <div className="flex items-center gap-2 md:gap-2.5 flex-wrap w-full md:w-auto">
          {/* Tenant Selector */}
          {isMaster ? (
            <div className="flex items-center gap-1.5 w-full sm:w-auto min-w-0">
              <span className="text-[0.8rem] text-muted font-medium shrink-0">Tenant:</span>
              <select
                className="crm-saas-input w-full sm:w-auto min-w-0 flex-1 border border-solid bg-surface px-3 py-2 text-[0.85rem] font-medium text-ink cursor-pointer tabular-nums"
                value={selectedTenant}
                onChange={(e) => {
                  setSelectedTenant(e.target.value);
                  setSelectedBranch('All Branches');
                }}
              >
                {availableTenants.map(t => (
                  <option key={t.code} value={t.code}>{t.name} ({t.code})</option>
                ))}
              </select>
            </div>
          ) : (
            <span className="rounded-lg bg-raised border border-solid border-line px-3 py-1.5 text-[0.82rem] font-semibold text-ink tabular-nums">
              {userTenant.name} ({userTenant.code})
            </span>
          )}

          {/* Branch Selector */}
          <div className="flex items-center gap-1.5 w-full sm:w-auto min-w-0 sm:min-w-[240px]">
            <span className="text-[0.8rem] text-muted font-medium whitespace-nowrap">Branch Scope:</span>
            <UniversalBranchSelect
              mode="filter"
              valueField="name"
              compact
              value={selectedBranch}
              onChange={(val) => setSelectedBranch(val)}
              branches={tenantBranches}
              allValue="All Branches"
              allLabel="All Branches (Tenant Default)"
              title="BRANCH SCOPE"
              portalZIndex={110050}
            />
          </div>

          {/* Reset Button */}
          <button
            type="button"
            onClick={handleReset}
            disabled={isSaving}
            className="btn crm-saas-btn-secondary border border-solid inline-flex items-center gap-1.5 px-3.5 py-2 text-[0.85rem] text-muted cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
          >
            <RefreshCw size={14} />
            Reset Defaults
          </button>

          {/* Save Button */}
          <button
            type="button"
            onClick={handleSave}
            disabled={isSaving}
            className="btn btn-primary crm-saas-btn-primary border-0 inline-flex items-center gap-1.5 px-4 py-2 text-[0.85rem] cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
          >
            {isSaving ? (
              <>
                <RefreshCw size={14} className="animate-spin" />
                Saving...
              </>
            ) : (
              <>
                <Save size={14} />
                Save Changes
              </>
            )}
          </button>
        </div>
      </div>

      {/* Alert Messages */}
      {message && (
        <div
          className={`flex items-center gap-2.5 rounded-xl border border-solid px-4 py-3 text-[0.88rem] font-medium ${
            message.type === 'success'
              ? 'bg-emerald-500/10 border-[var(--spc-view-success-border)] text-[var(--spc-view-success)]'
              : 'bg-rose-500/10 border-[var(--spc-view-danger-border)] text-[var(--spc-view-danger)]'
          }`}
        >
          {message.type === 'success' ? <CheckCircle2 size={16} className="shrink-0" /> : <AlertCircle size={16} className="shrink-0" />}
          <span>{message.text}</span>
        </div>
      )}

      {/* Tabs navigation */}
      <div className="flex gap-1.5 border-b border-solid border-line flex-nowrap overflow-x-auto whitespace-nowrap no-scrollbar md:flex-wrap pb-1 max-w-full">
        {CONFIG_TABS.map(tab => {
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`shrink-0 flex items-center gap-2 px-3 md:px-4 py-2 md:py-2.5 text-[0.8125rem] md:text-[0.85rem] border-0 border-b-2 border-solid rounded-t-lg cursor-pointer whitespace-nowrap transition-all ${
                isActive
                  ? 'font-semibold text-accent bg-blue-500/10 border-b-accent'
                  : 'font-medium text-muted bg-transparent border-b-transparent hover:text-ink hover:bg-raised'
              }`}
            >
              {tab.icon}
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* TAB 1: AUTO-NUMBERING & PARTY CODE */}
      {activeTab === 'numbering' && (
        <div className="flex flex-col gap-5">
          {/* Live Preview Card */}
          <div className="rounded-2xl border border-solid border-slate-800 bg-slate-950 p-3 md:p-5 text-slate-50 flex flex-col gap-3">
            <div data-panel-toolbar="" className="flex items-center justify-between flex-wrap gap-2">
              <span className="text-[0.75rem] text-slate-400 uppercase tracking-wider font-semibold">
                Live Format Preview (Branch: NSMLR)
              </span>
              <span className="rounded-md bg-slate-800 px-2 py-0.5 text-[0.75rem] font-medium text-sky-400">
                Tenants Customized
              </span>
            </div>

            <div className="flex flex-wrap gap-6 items-center">
              <div>
                <div className="text-[0.75rem] text-slate-400 mb-1">Universal Party Code:</div>
                <div className="text-[1.25rem] font-mono font-bold text-emerald-400 tracking-wide tabular-nums">
                  {samplePartyCode}
                </div>
              </div>

              <div className="sm:border-l sm:border-solid sm:border-slate-700 sm:pl-6">
                <div className="text-[0.75rem] text-slate-400 mb-1">Channel Specific Codes:</div>
                <div className="flex flex-wrap gap-4 text-[0.85rem] font-mono text-slate-300 tabular-nums">
                  <span>Distributor: <strong className="text-blue-400">{sampleChannelCodes.dst}</strong></span>
                  <span>Dealer: <strong className="text-emerald-400">{sampleChannelCodes.dlr}</strong></span>
                  <span>Sub-Dealer: <strong className="text-purple-400">{sampleChannelCodes.sub}</strong></span>
                </div>
              </div>
            </div>
          </div>

          {/* Form Settings Grid */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {/* Universal Code Settings */}
            <div className="crm-saas-card bg-view-surface border border-solid border-line rounded-2xl p-3 md:p-5 flex flex-col gap-3.5 md:gap-4 min-w-0">
              <h4 className="m-0 text-[0.95rem] font-semibold text-ink flex items-center gap-2">
                <Hash size={16} className="text-accent shrink-0" />
                Universal Party Code Rules
              </h4>

              <div>
                <label className="block text-[0.82rem] font-medium text-muted mb-1.5">
                  Party Code Prefix
                </label>
                <input
                  className="crm-saas-input w-full box-border border border-solid bg-surface px-3 py-2 font-mono font-semibold text-ink"
                  type="text"
                  value={config?.general?.party_code_prefix || 'PTY-'}
                  onChange={(e) => updateGeneral('party_code_prefix', e.target.value.toUpperCase())}
                  placeholder="e.g. PTY-"
                />
                <span className="mt-1 block text-[0.75rem] text-muted">e.g. PTY-, VENDOR-, CLIENT-</span>
              </div>

              <div>
                <label className="block text-[0.82rem] font-medium text-muted mb-1.5">
                  Sequence Number Padding Length (Zeroes)
                </label>
                <div className="flex items-center flex-wrap gap-3">
                  <input
                    className="crm-saas-input w-20 box-border border border-solid bg-surface px-3 py-2 font-semibold text-ink tabular-nums"
                    type="number"
                    min="4"
                    max="12"
                    value={config?.general?.sequence_padding || 6}
                    onChange={(e) => updateGeneral('sequence_padding', parseInt(e.target.value, 10) || 6)}
                  />
                  <span className="text-[0.8rem] text-muted tabular-nums">
                    Digits (e.g. 9 digits = <strong>000000001</strong>, 6 digits = <strong>000001</strong>)
                  </span>
                </div>
              </div>

              <div>
                <label className="block text-[0.82rem] font-medium text-muted mb-1.5">
                  Sequence Start Number
                </label>
                <input
                  className="crm-saas-input w-full box-border border border-solid bg-surface px-3 py-2 font-semibold text-ink tabular-nums"
                  type="number"
                  min="1"
                  value={config?.general?.start_sequence || 1}
                  onChange={(e) => updateGeneral('start_sequence', parseInt(e.target.value, 10) || 1)}
                />
                <span className="mt-1 block text-[0.75rem] text-muted">Sequence counter yahan se aage badhega</span>
              </div>

              <div data-panel-toolbar="" className="flex items-center justify-between pt-3 border-t border-solid border-line">
                <div>
                  <div className="text-[0.85rem] font-medium text-ink">Include Branch Code</div>
                  <div className="text-[0.75rem] text-muted font-mono">e.g. PTY-<strong>NSMLR</strong>-000001</div>
                </div>
                <input
                  type="checkbox"
                  checked={config?.general?.include_branch_code !== false}
                  onChange={(e) => updateGeneral('include_branch_code', e.target.checked)}
                  className="h-[18px] w-[18px] cursor-pointer accent-accent border border-solid border-line-strong rounded shrink-0"
                />
              </div>
            </div>

            {/* Channel Category Code Prefixes */}
            <div className="crm-saas-card bg-view-surface border border-solid border-line rounded-2xl p-3 md:p-5 flex flex-col gap-3.5 md:gap-4 min-w-0">
              <h4 className="m-0 text-[0.95rem] font-semibold text-ink flex items-center gap-2">
                <Users size={16} className="text-[var(--spc-view-success)] shrink-0" />
                Channel Code Prefixes
              </h4>

              <div>
                <label className="block text-[0.82rem] font-medium text-muted mb-1.5">
                  Distributor Code Prefix
                </label>
                <input
                  className="crm-saas-input w-full box-border border border-solid bg-surface px-3 py-2 font-mono font-semibold text-ink"
                  type="text"
                  value={config?.general?.distributor_code_prefix || 'DST-'}
                  onChange={(e) => updateGeneral('distributor_code_prefix', e.target.value.toUpperCase())}
                  placeholder="e.g. DST- or DIS-"
                />
              </div>

              <div>
                <label className="block text-[0.82rem] font-medium text-muted mb-1.5">
                  Dealer Code Prefix
                </label>
                <input
                  className="crm-saas-input w-full box-border border border-solid bg-surface px-3 py-2 font-mono font-semibold text-ink"
                  type="text"
                  value={config?.general?.dealer_code_prefix || 'DLR-'}
                  onChange={(e) => updateGeneral('dealer_code_prefix', e.target.value.toUpperCase())}
                  placeholder="e.g. DLR-"
                />
              </div>

              <div>
                <label className="block text-[0.82rem] font-medium text-muted mb-1.5">
                  Sub-Dealer Code Prefix
                </label>
                <input
                  className="crm-saas-input w-full box-border border border-solid bg-surface px-3 py-2 font-mono font-semibold text-ink"
                  type="text"
                  value={config?.general?.subdealer_code_prefix || 'SUB-'}
                  onChange={(e) => updateGeneral('subdealer_code_prefix', e.target.value.toUpperCase())}
                  placeholder="e.g. SUB- or SDL-"
                />
              </div>

              {/* Data Quality Toggles */}
              <div className="flex flex-col gap-2.5 pt-3 border-t border-solid border-line">
                <div data-panel-toolbar="" className="flex items-center justify-between gap-3">
                  <span className="text-[0.82rem] text-ink">GSTIN Mandatory for B2B Registration</span>
                  <input
                    type="checkbox"
                    checked={config?.general?.gstin_mandatory !== false}
                    onChange={(e) => updateGeneral('gstin_mandatory', e.target.checked)}
                    className="h-4 w-4 cursor-pointer accent-accent border border-solid border-line-strong rounded shrink-0"
                  />
                </div>
                <div data-panel-toolbar="" className="flex items-center justify-between gap-3">
                  <span className="text-[0.82rem] text-ink">PAN Card Mandatory</span>
                  <input
                    type="checkbox"
                    checked={config?.general?.pan_mandatory !== false}
                    onChange={(e) => updateGeneral('pan_mandatory', e.target.checked)}
                    className="h-4 w-4 cursor-pointer accent-accent border border-solid border-line-strong rounded shrink-0"
                  />
                </div>
                <div data-panel-toolbar="" className="flex items-center justify-between gap-3">
                  <span className="text-[0.82rem] text-ink">Primary Mobile Duplicate Prevention</span>
                  <input
                    type="checkbox"
                    checked={config?.general?.phone_duplicate_check !== false}
                    onChange={(e) => updateGeneral('phone_duplicate_check', e.target.checked)}
                    className="h-4 w-4 cursor-pointer accent-accent border border-solid border-line-strong rounded shrink-0"
                  />
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: PARTNER TIERS & CATEGORIES */}
      {activeTab === 'tiers' && (
        <div className="flex flex-col gap-5">
          <div className="text-[0.85rem] text-muted">
            Apne network ke operational tiers enable/disable karein aur unke default commercial &amp; hierarchy rules set karein:
          </div>

          <div className="flex flex-col gap-4">
            {(config?.tiers || []).map(tier => (
              <div
                key={tier.id}
                className={`crm-saas-card rounded-2xl border border-solid p-3 md:p-5 flex flex-col gap-3.5 md:gap-4 ${
                  tier.enabled
                    ? 'border-line-strong bg-surface'
                    : 'border-line bg-raised opacity-85'
                }`}
              >
                <div data-panel-toolbar="" className="flex items-center justify-between flex-wrap gap-3">
                  <div className="flex items-center flex-wrap gap-3">
                    <span
                      className="rounded-md px-2.5 py-1 text-[0.82rem] font-semibold"
                      style={{
                        backgroundColor: tier.badge_bg || '#dbeafe',
                        color: tier.badge_color || '#2563eb'
                      }}
                    >
                      {tier.name}
                    </span>
                    <span className="text-[0.82rem] text-muted">
                      Identifier: <code className="font-mono text-ink tabular-nums">{tier.id}</code>
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    <label className={`text-[0.82rem] font-semibold cursor-pointer ${tier.enabled ? 'text-[var(--spc-view-success)]' : 'text-muted'}`}>
                      {tier.enabled ? 'Enabled' : 'Disabled'}
                    </label>
                    <input
                      type="checkbox"
                      checked={tier.enabled}
                      onChange={(e) => updateTier(tier.id, { enabled: e.target.checked })}
                      className="h-[18px] w-[18px] cursor-pointer accent-accent border border-solid border-line-strong rounded"
                    />
                  </div>
                </div>

                {tier.enabled && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 pt-3 border-t border-solid border-line">
                    <div>
                      <label className="block text-[0.78rem] text-muted mb-1">
                        Default Credit Days
                      </label>
                      <input
                        className="crm-saas-input w-full box-border border border-solid bg-surface px-3 py-2 text-[0.85rem] text-ink tabular-nums"
                        type="number"
                        min="0"
                        value={tier.default_credit_days || 0}
                        onChange={(e) => updateTier(tier.id, { default_credit_days: parseInt(e.target.value, 10) || 0 })}
                      />
                    </div>

                    <div>
                      <label className="block text-[0.78rem] text-muted mb-1">
                        Min Security Deposit (₹)
                      </label>
                      <input
                        className="crm-saas-input w-full box-border border border-solid bg-surface px-3 py-2 text-[0.85rem] text-ink tabular-nums"
                        type="number"
                        min="0"
                        step="5000"
                        value={tier.default_min_security_deposit || 0}
                        onChange={(e) => updateTier(tier.id, { default_min_security_deposit: parseInt(e.target.value, 10) || 0 })}
                      />
                    </div>

                    <div className="flex flex-col justify-center">
                      <label className="text-[0.78rem] text-muted mb-1">
                        Parent Hub / Distributor Mapping
                      </label>
                      <div className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={tier.requires_parent_hub}
                          onChange={(e) => updateTier(tier.id, { requires_parent_hub: e.target.checked })}
                          className="h-4 w-4 cursor-pointer accent-accent border border-solid border-line-strong rounded shrink-0"
                        />
                        <span className="text-[0.82rem] text-ink">
                          Must select Parent Hub
                        </span>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 3: ONBOARDING STAGES (S00 - S08) */}
      {activeTab === 'stages' && (
        <div className="flex flex-col gap-5">
          <div className="text-[0.85rem] text-muted">
            Party Onboarding Pipeline (S00 se lekar S08 Partner Activation) ke mandatory checkpoints configure karein:
          </div>

          <div className="flex flex-col gap-3">
            {(config?.stages || []).map((stage, idx) => (
              <div
                data-panel-toolbar=""
                className="crm-saas-card bg-view-surface border border-solid border-line rounded-2xl px-3 py-3 md:px-5 md:py-4 flex items-center justify-between flex-wrap gap-3 md:gap-4"
                key={stage.id}
              >
                <div className="flex items-center gap-3 flex-[1_1_300px] min-w-0">
                  <span className="h-[38px] w-[38px] rounded-xl bg-blue-500/10 text-accent flex items-center justify-center font-bold text-[0.85rem] tabular-nums shrink-0">
                    {stage.id}
                  </span>
                  <div className="min-w-0">
                    <div className="text-[0.92rem] font-semibold text-ink">
                      {stage.name}
                    </div>
                    <div className="text-[0.78rem] text-muted">
                      {stage.description}
                    </div>
                  </div>
                </div>

                {/* Stage Specific Controls */}
                <div className="flex items-center gap-4 flex-wrap">
                  {stage.id === 'S00' ? (
                    <div className="flex items-center gap-2">
                      <span className="text-[0.8rem] text-ink">Strict Admin Handoff Confirmation:</span>
                      <input
                        type="checkbox"
                        checked={stage.mandatory_confirmation !== false}
                        onChange={(e) => updateStage(stage.id, { mandatory_confirmation: e.target.checked })}
                        className="h-4 w-4 cursor-pointer accent-accent border border-solid border-line-strong rounded"
                      />
                    </div>
                  ) : (
                    <div className="flex items-center gap-2">
                      <span className="text-[0.8rem] text-ink">Mandatory Stage:</span>
                      <input
                        type="checkbox"
                        checked={stage.mandatory !== false}
                        onChange={(e) => updateStage(stage.id, { mandatory: e.target.checked })}
                        className="h-4 w-4 cursor-pointer accent-accent border border-solid border-line-strong rounded"
                      />
                    </div>
                  )}

                  {stage.id === 'S05' && (
                    <div className="flex items-center gap-2">
                      <span className="text-[0.8rem] text-ink">Require Security Cheque (PDC):</span>
                      <input
                        type="checkbox"
                        checked={stage.require_security_cheques !== false}
                        onChange={(e) => updateStage(stage.id, { require_security_cheques: e.target.checked })}
                        className="h-4 w-4 cursor-pointer accent-accent border border-solid border-line-strong rounded"
                      />
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 4: COMMERCIAL & BILLING TERMS */}
      {activeTab === 'commercial' && (
        <div className="flex flex-col gap-5">
          <div className="text-[0.85rem] text-muted">
            Billing routing, payment terms aur grace period ke tenant defaults:
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <div className="crm-saas-card bg-view-surface border border-solid border-line rounded-2xl p-3 md:p-5 flex flex-col gap-3.5 md:gap-4 min-w-0">
              <h4 className="m-0 text-[0.95rem] font-semibold text-ink flex items-center gap-2">
                <Truck size={16} className="text-accent shrink-0" />
                Default Billing Route
              </h4>

              <div>
                <label className="block text-[0.82rem] font-medium text-muted mb-1.5">
                  Default Route for New Partners
                </label>
                <select
                  className="crm-saas-input w-full box-border border border-solid bg-surface px-3 py-2 font-medium text-ink"
                  value={config?.commercial_defaults?.default_billing_route || 'DIRECT_COMPANY_BILLING'}
                  onChange={(e) => updateCommercialDefaults('default_billing_route', e.target.value)}
                >
                  {BILLING_ROUTE_OPTIONS.map(r => (
                    <option key={r.id} value={r.id}>{r.label}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[0.82rem] font-medium text-muted mb-1.5">
                  Default Credit Days
                </label>
                <input
                  className="crm-saas-input w-full box-border border border-solid bg-surface px-3 py-2 font-semibold text-ink tabular-nums"
                  type="number"
                  min="0"
                  max="180"
                  value={config?.commercial_defaults?.default_credit_days || 30}
                  onChange={(e) => updateCommercialDefaults('default_credit_days', parseInt(e.target.value, 10) || 30)}
                />
              </div>

              <div>
                <label className="block text-[0.82rem] font-medium text-muted mb-1.5">
                  Payment Overdue Grace Period (Days)
                </label>
                <input
                  className="crm-saas-input w-full box-border border border-solid bg-surface px-3 py-2 font-semibold text-ink tabular-nums"
                  type="number"
                  min="0"
                  max="30"
                  value={config?.commercial_defaults?.grace_period_days || 7}
                  onChange={(e) => updateCommercialDefaults('grace_period_days', parseInt(e.target.value, 10) || 7)}
                />
                <span className="mt-1 block text-[0.75rem] text-muted">Due date ke baad itne din tak dispatch lock hold nahi hoga</span>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
