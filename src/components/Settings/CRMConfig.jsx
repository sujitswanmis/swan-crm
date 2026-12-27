import { SettingsGrid } from './Integrations/IntegrationTable';
import React, { useState, useEffect } from 'react';
import { 
  Settings2, 
  Plus, 
  Trash2, 
  Save, 
  ChevronUp, 
  ChevronDown, 
  PlayCircle, 
  CheckCircle2, 
  AlertCircle, 
  Loader2,
  ToggleLeft,
  ToggleRight,
  FormInput,
  Briefcase,
  Check,
  RotateCcw
} from 'lucide-react';
import { logAuditAction } from '@/app/actions/audit';

export const DEFAULT_BUSINESS_TYPES = [
  'Dealer', 'Distributor', 'Retailer', 'Farmer', 'Trader', 
  'Manufacturer', 'Service Provider', 'Wholesaler', 'Broker', 'Other'
];

export const DEFAULT_CLIENT_FORM_FIELDS = {
  // 01 - Lead Information
  lead_date: { label: 'Lead Date', category: '01 - Lead Information', enabled: true, required: true },
  our_company: { label: 'Our Company Name', category: '01 - Lead Information', enabled: true, required: true },
  source: { label: 'Lead Source', category: '01 - Lead Information', enabled: true, required: true },
  source_name: { label: 'Source Name', category: '01 - Lead Information', enabled: true, required: false },
  entry_by: { label: 'Lead Entry By', category: '01 - Lead Information', enabled: true, required: true },
  assigned_to: { label: 'Assign To (Agent)', category: '01 - Lead Information', enabled: true, required: false },
  status: { label: 'Client Status', category: '01 - Lead Information', enabled: true, required: true },
  priority: { label: 'Lead Priority Type', category: '01 - Lead Information', enabled: true, required: false },

  // 02 - Business Details
  company: { label: 'Business / Firm Name', category: '02 - Business Details', enabled: true, required: true },
  business_type: { label: 'Business Type', category: '02 - Business Details', enabled: true, required: false },
  business_gst: { label: 'Business GSTIN', category: '02 - Business Details', enabled: true, required: false },
  business_pan: { label: 'Business PAN', category: '02 - Business Details', enabled: true, required: false },
  business_contact_1: { label: 'Business Contact 1', category: '02 - Business Details', enabled: true, required: false },
  business_contact_2: { label: 'Business Contact 2', category: '02 - Business Details', enabled: true, required: false },
  business_alt_1: { label: 'Business Alternate Number 1', category: '02 - Business Details', enabled: true, required: false },
  business_alt_2: { label: 'Business Alternate Number 2', category: '02 - Business Details', enabled: true, required: false },
  business_email_1: { label: 'Business Mail ID 1', category: '02 - Business Details', enabled: true, required: false },
  business_email_2: { label: 'Business Mail ID 2', category: '02 - Business Details', enabled: true, required: false },
  business_alt_email_1: { label: 'Business Alternate Mail 1', category: '02 - Business Details', enabled: true, required: false },
  business_alt_email_2: { label: 'Business Alternate Mail 2', category: '02 - Business Details', enabled: true, required: false },

  // 03 - Contact Person 1
  name: { label: 'CP1 Name (Primary Contact)', category: '03 - Contact Person 1', enabled: true, required: true },
  phone: { label: 'CP1 Mobile Number 1', category: '03 - Contact Person 1', enabled: true, required: true },
  cp1_mobile_2: { label: 'CP1 Mobile Number 2', category: '03 - Contact Person 1', enabled: true, required: false },
  cp1_alt_1: { label: 'CP1 Alternate Number 1', category: '03 - Contact Person 1', enabled: true, required: false },
  cp1_alt_2: { label: 'CP1 Alternate Number 2', category: '03 - Contact Person 1', enabled: true, required: false },
  email: { label: 'CP1 Mail ID 1', category: '03 - Contact Person 1', enabled: true, required: false },
  cp1_email_2: { label: 'CP1 Alternate Mail 1', category: '03 - Contact Person 1', enabled: true, required: false },

  // 04 - Contact Person 2
  cp2_name: { label: 'CP2 Name', category: '04 - Contact Person 2', enabled: true, required: false },
  cp2_mobile_1: { label: 'CP2 Mobile Number 1', category: '04 - Contact Person 2', enabled: true, required: false },
  cp2_mobile_2: { label: 'CP2 Mobile Number 2', category: '04 - Contact Person 2', enabled: true, required: false },
  cp2_alt_1: { label: 'CP2 Alternate Number 1', category: '04 - Contact Person 2', enabled: true, required: false },
  cp2_alt_2: { label: 'CP2 Alternate Number 2', category: '04 - Contact Person 2', enabled: true, required: false },
  cp2_email_1: { label: 'CP2 Mail ID 1', category: '04 - Contact Person 2', enabled: true, required: false },
  cp2_email_2: { label: 'CP2 Alternate Mail 1', category: '04 - Contact Person 2', enabled: true, required: false },

  // 05 - Contact Person 3
  cp3_name: { label: 'CP3 Name', category: '05 - Contact Person 3', enabled: true, required: false },
  cp3_mobile_1: { label: 'CP3 Mobile Number 1', category: '05 - Contact Person 3', enabled: true, required: false },
  cp3_mobile_2: { label: 'CP3 Mobile Number 2', category: '05 - Contact Person 3', enabled: true, required: false },
  cp3_alt_1: { label: 'CP3 Alternate Number 1', category: '05 - Contact Person 3', enabled: true, required: false },
  cp3_alt_2: { label: 'CP3 Alternate Number 2', category: '05 - Contact Person 3', enabled: true, required: false },
  cp3_email_1: { label: 'CP3 Mail ID 1', category: '05 - Contact Person 3', enabled: true, required: false },
  cp3_email_2: { label: 'CP3 Alternate Mail 1', category: '05 - Contact Person 3', enabled: true, required: false },

  // 06 - Location Details
  state_name: { label: 'State Name', category: '06 - Location Details', enabled: true, required: true },
  district_name: { label: 'District Name', category: '06 - Location Details', enabled: true, required: true },
  city_name: { label: 'Location Name', category: '06 - Location Details', enabled: true, required: true },
  tehsil_name: { label: 'Tehsil Name', category: '06 - Location Details', enabled: true, required: false },
  block_name: { label: 'Block Name', category: '06 - Location Details', enabled: true, required: false },
  pin_code: { label: 'PIN Code', category: '06 - Location Details', enabled: true, required: false },
  address: { label: 'Full Address', category: '06 - Location Details', enabled: true, required: false },

  // 07 - Requirements
  requirement: { label: 'Detailed Requirement', category: '07 - Requirements', enabled: true, required: false },
  investment: { label: 'Investment Size', category: '07 - Requirements', enabled: true, required: false },
  buying_timeline: { label: 'Buying Timeline', category: '07 - Requirements', enabled: true, required: false }
};

export default function CRMConfig({ userCompany = '' }) {
  const [loading, setLoading] = useState(false);
  const [isFetching, setIsFetching] = useState(true);
  const [saveStatus, setSaveStatus] = useState(null); // 'success' | 'error' | null
  const [saveMessage, setSaveMessage] = useState('');
  const [activeSubTab, setActiveSubTab] = useState('stages');
  
  const [sources, setSources] = useState(['Website', 'Facebook', 'Google Ads', 'IndiaMART', 'TradeIndia', 'WhatsApp', 'Phone Call', 'Field Visit', 'Dealer Reference', 'Customer Reference', 'Exhibition', 'Other']);
  const [newSource, setNewSource] = useState('');
  
  const [stages, setStages] = useState([
    { name: '01 - New Stage', enabled: true, is_closing: false, substages: ['New Lead', 'Assigned', 'Contact Pending'] },
    { name: '02 - Contact Stage', enabled: true, is_closing: false, substages: ['Contacted', 'Wrong Number', 'Call not connected', 'No Response', 'ReSchedule'] },
    { name: '03 - Qualification Stage', enabled: true, is_closing: false, substages: ['Interested', 'Qualified', 'Unqualified', 'Need Identified', 'Budget Confirmed', 'Call not connected', 'No Response', 'ReSchedule'] },
    { name: '04 - Follow Up Stage', enabled: true, is_closing: false, substages: ['Catalog Shared', 'Follow Up Required', 'Next Follow Up Set', 'Follow Up Done', 'Call not connected', 'No Response', 'ReSchedule'] },
    { name: '05 - Sales Process Stage', enabled: true, is_closing: false, substages: ['Visit Require Sales Person', 'Before Visit Conference Call Pending', 'Before Visit Conference Call Done', 'Visit Confirmation Date', 'Task Assigned in TrackWick', 'Meeting Pending', 'Meeting Done', 'Negotiation Pending', 'Negotiation Done', 'Client Documentation Pending', 'Client Documentation Done', 'Call not connected', 'No Response', 'ReSchedule'] },
    { name: '06 - Conversion Stage', enabled: true, is_closing: false, substages: ['Token Amount Pending', 'Token Amount Deposited', 'Client Details Pending', 'Client Details Received', 'Billing 1st Quotation Pending', 'Billing 1st Quotation Sent', 'Quotation Revision Required', 'Quotation Approved by Client', 'Billing 1st Advance Payment Pending', 'Billing 1st Advance Paid', 'Payment Verification Pending', 'Payment Verified', 'Order Confirmed', 'Stock Availability Check', 'Stock Not Available', 'Production Planning Required', 'Delivery Date Confirmed', 'Final Billing 1st Pending', 'Final Billing 1st Done', 'Ready for Dispatch', 'Call not connected', 'No Response', 'ReSchedule'] },
    { name: '07 - Final Stage', enabled: true, is_closing: true, substages: ['Converted - Out for Delivery', 'Converted - Order Received', 'Converted - Final Feedback From Client', 'Won', 'Lost After Quotation', 'Lost Due to Price Issue', 'Lost Due to Payment Issue', 'Lost Due to Stock Issue', 'Hold - Client Side', 'Hold - Company Side', 'Duplicate Lead', 'Call not connected', 'No Response', 'ReSchedule'] },
    { name: '08 - Transfer to Party', enabled: true, is_closing: false, substages: ['Pending Confirmation', 'Transferred to Party Master', 'Won - Transferred'] }
  ]);
  const [expandedStage, setExpandedStage] = useState(null);
  
  const [clientStatuses, setClientStatuses] = useState(['None', 'Hot', 'Warm', 'Cold', 'Active', 'InActive', 'Hold', 'In-Progress']);
  const [newClientStatus, setNewClientStatus] = useState('');
  
  const [priorities, setPriorities] = useState([
    'LP00: None', 'LP01: Immediate', 'LP02: High', 'LP03: Medium', 
    'LP04: Low', 'LP05: Cold', 'LP06: Disqualified', 'LP07: Irrelevant', 
    'LP08: Invalid', 'LP09: Spam', 'LP10: Archive', 'LP11: Competitor Dealer', 'LP12: Competitor Distributor'
  ]);
  const [newPriority, setNewPriority] = useState('');

  const [businessTypes, setBusinessTypes] = useState(DEFAULT_BUSINESS_TYPES);
  const [newBusinessType, setNewBusinessType] = useState('');

  const [assignmentRule, setAssignmentRule] = useState('round_robin');
  const [leadSyncChunkSize, setLeadSyncChunkSize] = useState('500');
  const [clientFormFields, setClientFormFields] = useState(DEFAULT_CLIENT_FORM_FIELDS);

  // Load from LocalStorage immediately for instant render, then fetch source of truth from Supabase
  useEffect(() => {
    let isMounted = true;

    // 1. Initial immediate load from localStorage
    try {
      const saved = localStorage.getItem('crm_config');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed.stages && Array.isArray(parsed.stages) && parsed.stages.length > 0) {
          setStages(parsed.stages.map(s => ({ ...s, enabled: s.enabled !== false })));
        }
        if (parsed.sources && Array.isArray(parsed.sources) && parsed.sources.length > 0) setSources(parsed.sources);
        if (parsed.clientStatuses && Array.isArray(parsed.clientStatuses) && parsed.clientStatuses.length > 0) setClientStatuses(parsed.clientStatuses);
        if (parsed.priorities && Array.isArray(parsed.priorities) && parsed.priorities.length > 0) setPriorities(parsed.priorities);
        if (parsed.businessTypes && Array.isArray(parsed.businessTypes) && parsed.businessTypes.length > 0) setBusinessTypes(parsed.businessTypes);
        if (parsed.assignmentRule) setAssignmentRule(parsed.assignmentRule);
        if (parsed.leadSyncChunkSize) setLeadSyncChunkSize(parsed.leadSyncChunkSize);
        if (parsed.client_form_fields) {
          const merged = { ...DEFAULT_CLIENT_FORM_FIELDS };
          Object.keys(parsed.client_form_fields).forEach(k => {
            merged[k] = {
              ...(DEFAULT_CLIENT_FORM_FIELDS[k] || {}),
              ...parsed.client_form_fields[k]
            };
          });
          setClientFormFields(merged);
        }
      }
    } catch (e) {
      console.error('Error reading crm_config from localStorage:', e);
    }

    // 2. Fetch latest source-of-truth from Supabase (tenant-aware)
    const url = `/api/settings/crm-config${userCompany ? `?company=${encodeURIComponent(userCompany)}` : ''}`;
    fetch(url)
      .then(res => res.json())
      .then(data => {
        if (!isMounted || !data?.config) return;
        const cfg = data.config;
        if (cfg.stages && Array.isArray(cfg.stages) && cfg.stages.length > 0) {
          let stgs = cfg.stages.map(s => ({ ...s, enabled: s.enabled !== false }));
          const hasS08 = stgs.some(s => s.name?.includes('08 - Transfer to Party') || s.name?.startsWith('08'));
          if (!hasS08) {
            stgs.push({
              name: '08 - Transfer to Party',
              enabled: true,
              is_closing: false,
              substages: ['Pending Confirmation', 'Transferred to Party Master', 'Won - Transferred']
            });
          }
          setStages(stgs);
        }
        if (cfg.sources && Array.isArray(cfg.sources) && cfg.sources.length > 0) setSources(cfg.sources);
        if (cfg.clientStatuses && Array.isArray(cfg.clientStatuses) && cfg.clientStatuses.length > 0) setClientStatuses(cfg.clientStatuses);
        if (cfg.priorities && Array.isArray(cfg.priorities) && cfg.priorities.length > 0) setPriorities(cfg.priorities);
        if (cfg.businessTypes && Array.isArray(cfg.businessTypes) && cfg.businessTypes.length > 0) setBusinessTypes(cfg.businessTypes);
        if (cfg.assignmentRule) setAssignmentRule(cfg.assignmentRule);
        if (cfg.leadSyncChunkSize) setLeadSyncChunkSize(cfg.leadSyncChunkSize);
        if (cfg.client_form_fields) {
          const merged = { ...DEFAULT_CLIENT_FORM_FIELDS };
          Object.keys(cfg.client_form_fields).forEach(k => {
            merged[k] = {
              ...(DEFAULT_CLIENT_FORM_FIELDS[k] || {}),
              ...cfg.client_form_fields[k]
            };
          });
          setClientFormFields(merged);
        }

        // Sync back to localStorage so other tabs / components have latest Supabase data
        try {
          const currentSaved = localStorage.getItem('crm_config');
          const localParsed = currentSaved ? JSON.parse(currentSaved) : {};
          const merged = { ...localParsed, ...cfg };
          localStorage.setItem('crm_config', JSON.stringify(merged));
          window.dispatchEvent(new CustomEvent('crm_config_updated', { detail: merged }));
        } catch (err) {}
      })
      .catch(err => {
        console.warn('Failed to fetch CRM config from Supabase:', err);
      })
      .finally(() => {
        if (isMounted) setIsFetching(false);
      });

    return () => {
      isMounted = false;
    };
  }, [userCompany]);

  const handleSave = async () => {
    setLoading(true);
    setSaveStatus(null);
    setSaveMessage('');

    let saveStages = [...stages];
    const hasS08Save = saveStages.some(s => s.name?.includes('08 - Transfer to Party') || s.name?.startsWith('08'));
    if (!hasS08Save) {
      saveStages.push({
        name: '08 - Transfer to Party',
        enabled: true,
        is_closing: false,
        substages: ['Pending Confirmation', 'Transferred to Party Master', 'Won - Transferred']
      });
    }

    const config = {
      sources,
      stages: saveStages,
      clientStatuses,
      priorities,
      businessTypes,
      assignmentRule,
      leadSyncChunkSize,
      client_form_fields: clientFormFields,
      company: userCompany || '',
      is_customized: true,
      updated_at: new Date().toISOString()
    };
    
    // Preserve existing client preferences if present
    try {
      const saved = localStorage.getItem('crm_config');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed.alertSound) config.alertSound = parsed.alertSound;
        if (parsed.alertDuration) config.alertDuration = parsed.alertDuration;
        if (parsed.browserPushEnabled !== undefined) config.browserPushEnabled = parsed.browserPushEnabled;
        if (parsed.confirmStageChange !== undefined) config.confirmStageChange = parsed.confirmStageChange;
      }
    } catch (e) {}
    
    // Optimistically update localStorage and notify all active modules
    localStorage.setItem('crm_config', JSON.stringify(config));
    window.dispatchEvent(new CustomEvent('crm_config_updated', { detail: config }));

    // Persist permanently to Supabase via API
    try {
      const res = await fetch('/api/settings/crm-config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(config)
      });

      const result = await res.json();

      if (!res.ok || !result.success) {
        throw new Error(result.error || 'Failed to save configuration to Supabase database');
      }

      setSaveStatus('success');
      setSaveMessage('Saved permanently to Supabase!');

      try {
        logAuditAction('Update CRM Config', `Updated CRM pipeline stages, client form fields, sources for ${userCompany || 'workspace'}`);
      } catch (e) {
        console.error('Audit Log failed', e);
      }
    } catch (err) {
      console.error('Error saving CRM config to Supabase:', err);
      setSaveStatus('error');
      setSaveMessage(err.message || 'Error saving to Supabase');
    } finally {
      setLoading(false);
      setTimeout(() => {
        setSaveStatus(null);
      }, 4000);
    }
  };

  const moveItem = (array, setArray, index, direction) => {
    if ((direction === -1 && index === 0) || (direction === 1 && index === array.length - 1)) return;
    const newArray = [...array];
    const temp = newArray[index];
    newArray[index] = newArray[index + direction];
    newArray[index + direction] = temp;
    setArray(newArray);
  };

  const reindexSubstages = (substagesList, stageIndex, stageName) => {
    const stageNum = stageIndex + 1;
    const cleanStageName = String(stageName || '').replace(/^\d+\s*-\s*/, '');
    return (substagesList || []).map((sub, idx) => {
      const subNum = String(idx + 1).padStart(2, '0');
      const prefix = `${stageNum};${subNum}>${cleanStageName}>`;
      const cleanSub = sub.includes('>') ? sub.split('>').pop() : sub;
      return `${prefix}${cleanSub}`;
    });
  };

  const DraggableItem = ({ item, index, array, setArray, onRemove, editable = false }) => (
    <div className="flex items-center gap-3 px-3.5 py-2.5 bg-view-surface border border-solid border-view-border rounded-xl text-sm text-view-text hover:border-line-strong transition-colors">
      <div className="flex flex-col gap-0.5 shrink-0">
        <button
          type="button"
          onClick={() => moveItem(array, setArray, index, -1)}
          disabled={index === 0}
          className="p-0.5 bg-transparent border-0 rounded cursor-pointer disabled:cursor-default text-view-muted hover:text-view-text hover:bg-view-raised disabled:text-line-strong disabled:hover:bg-transparent flex items-center justify-center transition-colors"
        >
          <ChevronUp size={16} />
        </button>
        <button
          type="button"
          onClick={() => moveItem(array, setArray, index, 1)}
          disabled={index === array.length - 1}
          className="p-0.5 bg-transparent border-0 rounded cursor-pointer disabled:cursor-default text-view-muted hover:text-view-text hover:bg-view-raised disabled:text-line-strong disabled:hover:bg-transparent flex items-center justify-center transition-colors"
        >
          <ChevronDown size={16} />
        </button>
      </div>
      
      {editable ? (
        <input 
          type="text" 
          value={item}
          onChange={(e) => {
            const newArray = [...array];
            newArray[index] = e.target.value;
            setArray(newArray);
          }}
          className="flex-1 min-w-0 px-2 py-1.5 border-0 border-b border-solid border-transparent focus:border-b-accent bg-transparent text-view-text outline-none text-sm font-medium transition-colors"
        />
      ) : (
        <span className="flex-1 min-w-0 font-medium">{item}</span>
      )}

      {onRemove && (
        <button
          type="button"
          onClick={() => onRemove(item)}
          className="bg-transparent border-0 cursor-pointer p-1.5 rounded-lg text-[var(--spc-view-danger)] hover:bg-[var(--spc-view-danger-bg)] flex items-center justify-center transition-colors"
        >
          <Trash2 size={16} />
        </button>
      )}
    </div>
  );

  const subTabs = [
    { id: 'stages', label: 'Pipeline Stages' },
    { id: 'client_form', label: 'Client Form Fields' },
    { id: 'business_types', label: 'Business Types' },
    { id: 'sources', label: 'Lead Sources' },
    { id: 'client_status', label: 'Client Statuses' },
    { id: 'priority', label: 'Priority Types' },
    { id: 'assignment', label: 'Auto-Assignment' },
    { id: 'sync', label: 'Lead Sync Settings' },
  ];

  const activeStagesCount = stages.filter(s => s.enabled !== false).length;

  return (
    <div data-settings-page="" className="min-w-0 w-full h-full flex flex-col box-border gap-4">
      
      {/* Header */}
      <div data-panel-toolbar="" className="crm-saas-card bg-view-surface p-3 md:px-5 md:py-4 flex justify-between items-center flex-wrap gap-3 md:gap-4">
        <div className="flex items-start gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-[var(--spc-view-info-bg)] text-accent flex items-center justify-center shrink-0">
            <Settings2 size={20} />
          </div>
          <div className="min-w-0">
            <h2 className="m-0 text-base md:text-xl font-bold text-view-text tracking-tight">
              CRM &amp; Lead Configurations
            </h2>
            <p className="hidden md:block m-0 mt-0.5 text-[13px] text-view-muted">
              Customize pipeline stages, tenant form fields, and lead rules {userCompany ? `for ${userCompany}` : ''}.
            </p>
          </div>
        </div>
        <div className="flex items-center flex-wrap gap-2 md:gap-3 w-full sm:w-auto">
          {saveStatus === 'success' && (
            <div className="flex items-center gap-1.5 text-[var(--spc-view-success)] text-[13px] font-semibold bg-[var(--spc-view-success-bg)] border border-solid border-[var(--spc-view-success-border)] px-3.5 py-2 rounded-lg">
              <CheckCircle2 size={15} /> {saveMessage}
            </div>
          )}
          {saveStatus === 'error' && (
            <div className="flex items-center gap-1.5 text-[var(--spc-view-danger)] text-[13px] font-semibold bg-[var(--spc-view-danger-bg)] border border-solid border-[var(--spc-view-danger-border)] px-3.5 py-2 rounded-lg">
              <AlertCircle size={15} /> {saveMessage}
            </div>
          )}
          <button
            type="button"
            className="crm-saas-btn-primary w-full sm:w-auto justify-center border-0 px-5 py-2.5 cursor-pointer disabled:cursor-not-allowed disabled:opacity-60 font-semibold text-sm flex items-center gap-2 whitespace-nowrap"
            onClick={handleSave}
            disabled={loading}
          >
            {loading ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
            {loading ? 'Saving to Supabase...' : 'Save & Update'}
          </button>
        </div>
      </div>

      {/* Submenu Tabs */}
      <div className="w-full overflow-x-auto no-scrollbar pb-1">
        <div className="crm-saas-pill-track inline-flex min-w-max flex-nowrap whitespace-nowrap gap-1 p-1 md:flex-wrap">
          {subTabs.map(tab => {
            const isActive = activeSubTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveSubTab(tab.id)}
                className={`px-3.5 py-2 rounded-lg cursor-pointer text-[13px] whitespace-nowrap transition-all flex items-center gap-1.5 shrink-0 ${
                  isActive
                    ? 'bg-view-surface text-view-text font-semibold border border-solid border-view-border shadow-xs'
                    : 'bg-transparent text-view-muted font-medium border border-solid border-transparent hover:text-view-text hover:bg-view-surface/60'
                }`}
              >
                {tab.id === 'client_form' && <FormInput size={14} />}
                {tab.id === 'business_types' && <Briefcase size={14} />}
                {tab.label}
                {tab.id === 'stages' && (
                  <span
                    className={`tabular-nums px-1.5 py-0.5 rounded-full text-[11px] font-bold ${
                      isActive
                        ? 'bg-accent text-white'
                        : 'bg-view-surface text-view-muted border border-solid border-view-border'
                    }`}
                  >
                    {activeStagesCount}/8
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Content Area */}
      <div className="flex-1 overflow-y-auto pr-1 min-w-0">
        
        {/* TAB 1: PIPELINE STAGES (WITH ACTIVE/DISABLED TOGGLES) */}
        {activeSubTab === 'stages' && (
          <div className="crm-saas-card bg-view-surface p-3 md:p-6">
            <div data-panel-toolbar="" className="flex justify-between items-start flex-wrap gap-3 mb-5">
              <div>
                <h3 className="m-0 mb-1 text-base font-bold text-view-text">
                  Pipeline Stages &amp; Substages Configuration
                </h3>
                <p className="m-0 text-[13px] text-view-muted">
                  Toggle stages ON/OFF for your workspace. For example, turn off S06, S07, S08 to run a 5-stage pipeline (S01 to S05).
                </p>
              </div>
              <div className="bg-view-raised px-3.5 py-1.5 rounded-lg border border-solid border-view-border text-xs font-semibold text-view-text tabular-nums">
                Active Stages: <span className="text-accent font-bold">{activeStagesCount}</span> of {stages.length}
              </div>
            </div>
            
            <div className="flex flex-col gap-3">
              {stages.map((stageObj, i) => {
                const isStageActive = stageObj.enabled !== false;
                const isExpanded = expandedStage === i;
                return (
                  <div 
                    key={`stage-${i}`} 
                    className={`rounded-xl overflow-hidden transition-all border ${
                      isStageActive
                        ? 'bg-view-surface border-solid border-view-border hover:border-line-strong'
                        : 'bg-view-raised/60 border-dashed border-view-border opacity-75'
                    }`}
                  >
                    
                    {/* Main Stage Header */}
                    <div className="flex items-center gap-2.5 md:gap-3 px-2.5 py-2 md:px-4 md:py-2.5 flex-wrap sm:flex-nowrap">
                      <div className="flex flex-col gap-0.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => moveItem(stages, setStages, i, -1)}
                          disabled={i === 0}
                          className="p-0.5 bg-transparent border-0 rounded cursor-pointer disabled:cursor-default text-view-muted hover:text-view-text hover:bg-view-raised disabled:text-line-strong disabled:hover:bg-transparent flex items-center justify-center transition-colors"
                        >
                          <ChevronUp size={15} />
                        </button>
                        <button
                          type="button"
                          onClick={() => moveItem(stages, setStages, i, 1)}
                          disabled={i === stages.length - 1}
                          className="p-0.5 bg-transparent border-0 rounded cursor-pointer disabled:cursor-default text-view-muted hover:text-view-text hover:bg-view-raised disabled:text-line-strong disabled:hover:bg-transparent flex items-center justify-center transition-colors"
                        >
                          <ChevronDown size={15} />
                        </button>
                      </div>
                      
                      <input 
                        type="text" 
                        value={stageObj.name}
                        onChange={(e) => {
                          const newStages = [...stages];
                          newStages[i].name = e.target.value;
                          setStages(newStages);
                        }}
                        className={`flex-1 min-w-0 sm:min-w-[160px] px-2 py-1.5 border-0 border-b border-solid border-transparent focus:border-b-accent bg-transparent outline-none font-semibold text-sm transition-colors ${
                          isStageActive ? 'text-view-text' : 'text-view-muted line-through'
                        }`}
                      />

                      <div className="flex items-center gap-2 shrink-0">
                        {/* Active / Inactive Switch */}
                        <button
                          type="button"
                          onClick={() => {
                            const newStages = [...stages];
                            newStages[i].enabled = !isStageActive;
                            setStages(newStages);
                          }}
                          className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer flex items-center gap-1.5 border border-solid transition-colors ${
                            isStageActive
                              ? 'border-[var(--spc-view-success-border)] bg-[var(--spc-view-success-bg)] text-[var(--spc-view-success)] hover:opacity-85'
                              : 'border-view-border bg-canvas text-view-muted hover:text-view-text'
                          }`}
                          title={isStageActive ? 'Click to disable stage' : 'Click to enable stage'}
                        >
                          {isStageActive ? '✓ Active' : '✕ Disabled'}
                        </button>

                        {/* Substages expand button */}
                        <button 
                          type="button"
                          onClick={() => setExpandedStage(isExpanded ? null : i)}
                          className={`px-3 py-1.5 rounded-lg text-xs cursor-pointer font-semibold tabular-nums border border-solid transition-colors ${
                            isExpanded
                              ? 'bg-[var(--spc-view-info-bg)] border-[var(--spc-view-info-border)] text-[var(--spc-view-info)]'
                              : 'bg-transparent border-view-border text-view-text hover:bg-view-raised'
                          }`}
                        >
                          {isExpanded ? 'Close' : `${stageObj.substages?.length || 0} Substages`}
                        </button>
                      </div>
                    </div>

                    {/* Expanded Substages */}
                    {isExpanded && (
                      <div className="p-4 bg-canvas border-t border-solid border-view-border">
                        <div className="text-xs font-semibold text-view-muted uppercase tracking-wider mb-3">
                          Substages for {stageObj.name}
                        </div>
                        
                        <div className="flex flex-col gap-1.5 mb-3.5">
                          {stageObj.substages.map((sub, j) => {
                            const stageNum = i + 1;
                            const subNum = String(j + 1).padStart(2, '0');
                            const cleanStageName = stageObj.name.replace(/^\d+\s*-\s*/, '');
                            const prefix = `${stageNum};${subNum}>${cleanStageName}>`;
                            const cleanSubName = sub.startsWith(prefix) ? sub.replace(prefix, '') : (sub.includes('>') ? sub.split('>').pop() : sub);
                            
                            return (
                              <div key={`sub-${j}`} className="flex items-center gap-2 bg-view-surface px-3 py-1.5 rounded-lg border border-solid border-view-border">
                                <div className="flex flex-col gap-0.5 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      if(j === 0) return;
                                      const newStages = [...stages];
                                      const temp = newStages[i].substages[j];
                                      newStages[i].substages[j] = newStages[i].substages[j-1];
                                      newStages[i].substages[j-1] = temp;
                                      newStages[i].substages = reindexSubstages(newStages[i].substages, i, newStages[i].name);
                                      setStages(newStages);
                                    }}
                                    disabled={j === 0}
                                    className="p-0.5 bg-transparent border-0 rounded cursor-pointer disabled:cursor-default text-view-muted hover:text-view-text disabled:text-line-strong flex items-center justify-center"
                                  >
                                    <ChevronUp size={13} />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      if(j === stageObj.substages.length - 1) return;
                                      const newStages = [...stages];
                                      const temp = newStages[i].substages[j];
                                      newStages[i].substages[j] = newStages[i].substages[j+1];
                                      newStages[i].substages[j+1] = temp;
                                      newStages[i].substages = reindexSubstages(newStages[i].substages, i, newStages[i].name);
                                      setStages(newStages);
                                    }}
                                    disabled={j === stageObj.substages.length - 1}
                                    className="p-0.5 bg-transparent border-0 rounded cursor-pointer disabled:cursor-default text-view-muted hover:text-view-text disabled:text-line-strong flex items-center justify-center"
                                  >
                                    <ChevronDown size={13} />
                                  </button>
                                </div>
                                
                                <div className="flex flex-1 min-w-0 flex-col items-stretch sm:flex-row sm:items-center bg-canvas rounded-md overflow-hidden border border-solid border-view-border focus-within:border-accent transition-colors">
                                  <span className="px-2 py-1 text-view-muted text-[11px] font-mono tabular-nums select-none border-b sm:border-b-0 sm:border-r border-solid border-view-border whitespace-nowrap bg-view-raised/60 overflow-x-auto no-scrollbar">
                                    {prefix}
                                  </span>
                                  <input 
                                    type="text" 
                                    value={cleanSubName}
                                    onChange={(e) => {
                                      const newStages = [...stages];
                                      newStages[i].substages[j] = `${prefix}${e.target.value}`;
                                      setStages(newStages);
                                    }}
                                    className="flex-1 min-w-0 px-2.5 py-1.5 border-0 bg-transparent text-view-text outline-none text-[13px]"
                                  />
                                </div>

                                <button 
                                  type="button"
                                  onClick={() => {
                                    const newStages = [...stages];
                                    newStages[i].substages.splice(j, 1);
                                    newStages[i].substages = reindexSubstages(newStages[i].substages, i, newStages[i].name);
                                    setStages(newStages);
                                  }}
                                  className="p-1.5 bg-transparent border-0 rounded-lg cursor-pointer text-[var(--spc-view-danger)] hover:bg-[var(--spc-view-danger-bg)] flex items-center justify-center transition-colors shrink-0"
                                >
                                  <Trash2 size={14} />
                                </button>
                              </div>
                            );
                          })}
                        </div>

                        {/* Add Substage */}
                        <div className="flex gap-2">
                          <input
                            className="crm-saas-input border border-solid flex-1 min-w-0 px-3 py-2 text-[13px]"
                            type="text" 
                            id={`new-sub-${i}`} 
                            placeholder="New substage name..." 
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' && e.target.value.trim()) {
                                const newStages = [...stages];
                                const stageNum = i + 1;
                                const subNum = String(newStages[i].substages.length + 1).padStart(2, '0');
                                const cleanStageName = stageObj.name.replace(/^\d+\s*-\s*/, '');
                                const prefix = `${stageNum};${subNum}>${cleanStageName}>`;
                                newStages[i].substages.push(`${prefix}${e.target.value.trim()}`);
                                setStages(newStages);
                                e.target.value = '';
                              }
                            }}
                          />
                          <button
                            type="button"
                            className="crm-saas-btn-primary border-0 px-4 py-2 cursor-pointer text-[13px] font-semibold flex items-center gap-1 shrink-0"
                            onClick={() => {
                              const input = document.getElementById(`new-sub-${i}`);
                              if (input && input.value.trim()) {
                                const newStages = [...stages];
                                const stageNum = i + 1;
                                const subNum = String(newStages[i].substages.length + 1).padStart(2, '0');
                                const cleanStageName = stageObj.name.replace(/^\d+\s*-\s*/, '');
                                const prefix = `${stageNum};${subNum}>${cleanStageName}>`;
                                newStages[i].substages.push(`${prefix}${input.value.trim()}`);
                                setStages(newStages);
                                input.value = '';
                              }
                            }}
                          >
                            <Plus size={14} /> Add
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* TAB 2: CLIENT REGISTRATION FORM FIELDS CONFIG */}
        {activeSubTab === 'client_form' && (
          <div className="crm-saas-card bg-view-surface p-3 md:p-6">
            <div data-panel-toolbar="" className="flex justify-between items-start flex-wrap gap-3 mb-5">
              <div>
                <h3 className="m-0 mb-1 text-base font-bold text-view-text flex items-center gap-2">
                  <FormInput size={18} className="text-accent shrink-0" />
                  Client Registration Form Fields (Tenant Control)
                </h3>
                <p className="m-0 text-[13px] text-view-muted">
                  Configure which fields appear in <strong className="text-view-text">Sales &gt; New Client Registration</strong> for your workspace, and which fields are mandatory. All 51 form fields across 7 sections are configurable.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setClientFormFields(DEFAULT_CLIENT_FORM_FIELDS)}
                className="crm-saas-btn-secondary border border-solid px-3.5 py-2 text-xs font-semibold text-view-muted hover:text-view-text cursor-pointer flex items-center gap-1.5"
              >
                <RotateCcw size={13} /> Reset to Defaults
              </button>
            </div>

            <SettingsGrid id="form_fields" widths={{ name: 250, section: 220, visible: 160, required: 185 }}
              rows={Object.entries(clientFormFields)
                    .sort(([, a], [, b]) => (a.category || '').localeCompare(b.category || ''))}>
              {(grid, mapRows) => (
              <div className="overflow-x-auto rounded-xl border border-solid border-view-border">
                <table data-column-resize-managed="true" style={{ minWidth: grid.minWidth }} className="w-full table-fixed border-collapse text-left text-[13px]">
                  <thead>
                    <tr className="bg-view-raised border-b border-solid border-view-border">
                      <th style={grid.column('name')} className="px-3.5 py-2.5 text-xs font-semibold uppercase tracking-wider text-view-muted">Field Name &amp; Key{grid.handle('name')}</th>
                      <th style={grid.column('section')} className="px-3.5 py-2.5 text-xs font-semibold uppercase tracking-wider text-view-muted">Section / Group{grid.handle('section')}</th>
                      <th style={grid.column('visible')} className="px-3.5 py-2.5 text-xs font-semibold uppercase tracking-wider text-view-muted text-center">Visible in Form{grid.handle('visible')}</th>
                      <th style={grid.column('required')} className="px-3.5 py-2.5 text-xs font-semibold uppercase tracking-wider text-view-muted text-center">Required (Mandatory)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {mapRows(([key, config]) => {
                        const isVisible = config.enabled !== false;
                        const isRequired = Boolean(config.required);
                        return (
                          <tr
                            key={key}
                            className={`border-b border-solid border-view-border last:border-b-0 transition-colors hover:bg-view-raised/50 ${
                              isVisible ? 'bg-transparent' : 'bg-view-raised/40 opacity-70'
                            }`}
                          >
                            <td className="px-3.5 py-2.5">
                              <div className={`font-semibold ${isVisible ? 'text-view-text' : 'text-view-muted'}`}>
                                {config.label}
                              </div>
                              <code className="text-[11px] font-mono text-view-muted">{key}</code>
                            </td>
                            <td className="px-3.5 py-2.5 text-view-muted text-xs">
                              <span className="bg-view-raised px-2 py-1 rounded-md border border-solid border-view-border font-medium inline-block">
                                {config.category || '01 - Lead Information'}
                              </span>
                            </td>
                            <td className="px-3.5 py-2.5 text-center">
                              <input 
                                type="checkbox"
                                checked={isVisible}
                                onChange={(e) => {
                                  setClientFormFields(prev => ({
                                    ...prev,
                                    [key]: { ...prev[key], enabled: e.target.checked }
                                  }));
                                }}
                                className="w-[17px] h-[17px] accent-[var(--accent-color)] cursor-pointer align-middle"
                              />
                            </td>
                            <td className="px-3.5 py-2.5 text-center">
                              <input 
                                type="checkbox"
                                checked={isRequired}
                                disabled={!isVisible}
                                onChange={(e) => {
                                  setClientFormFields(prev => ({
                                    ...prev,
                                    [key]: { ...prev[key], required: e.target.checked }
                                  }));
                                }}
                                className="w-[17px] h-[17px] accent-rose-500 cursor-pointer disabled:cursor-not-allowed disabled:opacity-40 align-middle"
                              />
                            </td>
                          </tr>
                        );
                      })}
                  </tbody>
                </table>
              </div>
              )}
            </SettingsGrid>
          </div>
        )}

        {/* TAB 3: BUSINESS TYPES */}
        {activeSubTab === 'business_types' && (
          <div className="crm-saas-card bg-view-surface p-3 md:p-6">
            <div data-panel-toolbar="" className="flex justify-between items-start flex-wrap gap-3 mb-5">
              <div>
                <h3 className="m-0 mb-1 text-base font-bold text-view-text flex items-center gap-2">
                  <Briefcase size={18} className="text-accent shrink-0" />
                  Business Types (Client Registration Dropdown)
                </h3>
                <p className="m-0 text-[13px] text-view-muted">
                  Manage the options that appear in the <strong className="text-view-text">Business Type</strong> dropdown in New Client Registration (e.g., Dealer, Distributor, Wholesaler, Broker).
                </p>
              </div>
              <button
                type="button"
                onClick={() => setBusinessTypes(DEFAULT_BUSINESS_TYPES)}
                className="crm-saas-btn-secondary border border-solid px-3.5 py-2 text-xs font-semibold text-view-muted hover:text-view-text cursor-pointer flex items-center gap-1.5"
              >
                <RotateCcw size={13} /> Reset to Defaults
              </button>
            </div>
            
            <div className="flex gap-2 mb-5">
              <input
                className="crm-saas-input border border-solid flex-1 min-w-0 px-3.5 py-2.5 text-sm"
                type="text" 
                value={newBusinessType}
                onChange={(e) => setNewBusinessType(e.target.value)}
                placeholder="Add new business type (e.g., Wholesaler, Broker, Franchise)..."
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && newBusinessType.trim()) {
                    const trimmed = newBusinessType.trim();
                    if (!businessTypes.some(b => b.toLowerCase() === trimmed.toLowerCase())) {
                      setBusinessTypes([...businessTypes, trimmed]);
                    }
                    setNewBusinessType('');
                  }
                }}
              />
              <button
                type="button"
                className="crm-saas-btn-primary border-0 px-5 py-2.5 cursor-pointer font-semibold text-sm flex items-center gap-1.5 shrink-0"
                onClick={() => {
                  if (newBusinessType.trim()) {
                    const trimmed = newBusinessType.trim();
                    if (!businessTypes.some(b => b.toLowerCase() === trimmed.toLowerCase())) {
                      setBusinessTypes([...businessTypes, trimmed]);
                    }
                    setNewBusinessType('');
                  }
                }}
              >
                <Plus size={16} /> Add
              </button>
            </div>

            <div className="flex flex-col gap-2">
              {businessTypes.map((bt, i) => (
                <DraggableItem 
                  key={`bt-${i}`} 
                  item={bt} 
                  index={i} 
                  array={businessTypes} 
                  setArray={setBusinessTypes} 
                  onRemove={() => setBusinessTypes(businessTypes.filter((_, idx) => idx !== i))} 
                  editable={true} 
                />
              ))}
            </div>
          </div>
        )}

        {/* TAB 3: SOURCES */}
        {activeSubTab === 'sources' && (
          <div className="crm-saas-card bg-view-surface p-3 md:p-6">
            <h3 className="m-0 mb-1 text-base font-bold text-view-text">Lead Sources</h3>
            <p className="m-0 mb-5 text-[13px] text-view-muted">Manage where your leads originate from.</p>
            
            <div className="flex gap-2 mb-5">
              <input
                className="crm-saas-input border border-solid flex-1 min-w-0 px-3.5 py-2.5 text-sm"
                type="text" 
                value={newSource}
                onChange={(e) => setNewSource(e.target.value)}
                placeholder="Add new source (e.g., LinkedIn Campaign)..."
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && newSource.trim()) {
                    const trimmed = newSource.trim();
                    if (!sources.some(s => s.toLowerCase() === trimmed.toLowerCase())) {
                      setSources([...sources, trimmed]);
                    }
                    setNewSource('');
                  }
                }}
              />
              <button
                type="button"
                className="crm-saas-btn-primary border-0 px-5 py-2.5 cursor-pointer font-semibold text-sm flex items-center gap-1.5 shrink-0"
                onClick={() => {
                  if (newSource.trim()) {
                    const trimmed = newSource.trim();
                    if (!sources.some(s => s.toLowerCase() === trimmed.toLowerCase())) {
                      setSources([...sources, trimmed]);
                    }
                    setNewSource('');
                  }
                }}
              >
                <Plus size={16} /> Add
              </button>
            </div>

            <div className="flex flex-col gap-2">
              {sources.map((src, i) => (
                <DraggableItem 
                  key={`source-${i}`} 
                  item={src} 
                  index={i} 
                  array={sources} 
                  setArray={setSources} 
                  onRemove={() => setSources(sources.filter((_, idx) => idx !== i))} 
                  editable={true} 
                />
              ))}
            </div>
          </div>
        )}

        {/* TAB 4: CLIENT STATUSES */}
        {activeSubTab === 'client_status' && (
          <div className="crm-saas-card bg-view-surface p-3 md:p-6">
            <h3 className="m-0 mb-1 text-base font-bold text-view-text">Client Statuses</h3>
            <p className="m-0 mb-5 text-[13px] text-view-muted">Manage client status badges like Hot, Warm, Cold.</p>
            
            <div className="flex gap-2 mb-5">
              <input
                className="crm-saas-input border border-solid flex-1 min-w-0 px-3.5 py-2.5 text-sm"
                type="text" 
                value={newClientStatus}
                onChange={(e) => setNewClientStatus(e.target.value)}
                placeholder="Add new status (e.g., VIP, High Intent)..."
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && newClientStatus.trim()) {
                    const trimmed = newClientStatus.trim();
                    if (!clientStatuses.some(st => st.toLowerCase() === trimmed.toLowerCase())) {
                      setClientStatuses([...clientStatuses, trimmed]);
                    }
                    setNewClientStatus('');
                  }
                }}
              />
              <button
                type="button"
                className="crm-saas-btn-primary border-0 px-5 py-2.5 cursor-pointer font-semibold text-sm flex items-center gap-1.5 shrink-0"
                onClick={() => {
                  if (newClientStatus.trim()) {
                    const trimmed = newClientStatus.trim();
                    if (!clientStatuses.some(st => st.toLowerCase() === trimmed.toLowerCase())) {
                      setClientStatuses([...clientStatuses, trimmed]);
                    }
                    setNewClientStatus('');
                  }
                }}
              >
                <Plus size={16} /> Add
              </button>
            </div>

            <div className="flex flex-col gap-2">
              {clientStatuses.map((st, i) => (
                <DraggableItem 
                  key={`status-${i}`} 
                  item={st} 
                  index={i} 
                  array={clientStatuses} 
                  setArray={setClientStatuses} 
                  onRemove={() => setClientStatuses(clientStatuses.filter((_, idx) => idx !== i))} 
                  editable={true} 
                />
              ))}
            </div>
          </div>
        )}

        {/* TAB 5: PRIORITIES */}
        {activeSubTab === 'priority' && (
          <div className="crm-saas-card bg-view-surface p-3 md:p-6">
            <h3 className="m-0 mb-1 text-base font-bold text-view-text">Priority Types</h3>
            <p className="m-0 mb-5 text-[13px] text-view-muted">Set lead priority levels for better triage.</p>
            
            <div className="flex gap-2 mb-5">
              <input
                className="crm-saas-input border border-solid flex-1 min-w-0 px-3.5 py-2.5 text-sm"
                type="text" 
                value={newPriority}
                onChange={(e) => setNewPriority(e.target.value)}
                placeholder="Add new priority (e.g., LP13: Urgent Escalation)..."
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && newPriority.trim()) {
                    const trimmed = newPriority.trim();
                    if (!priorities.some(p => p.toLowerCase() === trimmed.toLowerCase())) {
                      setPriorities([...priorities, trimmed]);
                    }
                    setNewPriority('');
                  }
                }}
              />
              <button
                type="button"
                className="crm-saas-btn-primary border-0 px-5 py-2.5 cursor-pointer font-semibold text-sm flex items-center gap-1.5 shrink-0"
                onClick={() => {
                  if (newPriority.trim()) {
                    const trimmed = newPriority.trim();
                    if (!priorities.some(p => p.toLowerCase() === trimmed.toLowerCase())) {
                      setPriorities([...priorities, trimmed]);
                    }
                    setNewPriority('');
                  }
                }}
              >
                <Plus size={16} /> Add
              </button>
            </div>

            <div className="flex flex-col gap-2">
              {priorities.map((p, i) => (
                <DraggableItem 
                  key={`priority-${i}`} 
                  item={p} 
                  index={i} 
                  array={priorities} 
                  setArray={setPriorities} 
                  onRemove={() => setPriorities(priorities.filter((_, idx) => idx !== i))} 
                  editable={true} 
                />
              ))}
            </div>
          </div>
        )}

        {/* TAB 6: AUTO-ASSIGNMENT */}
        {activeSubTab === 'assignment' && (
          <div className="crm-saas-card bg-view-surface p-3 md:p-6">
            <h3 className="m-0 mb-1 text-base font-bold text-view-text">Lead Auto-Assignment Rules</h3>
            <p className="m-0 mb-5 text-[13px] text-view-muted">Define how incoming unassigned leads get distributed.</p>

            <div className="flex flex-col gap-3">
              <label
                className={`flex items-start gap-3 p-4 border border-solid rounded-xl cursor-pointer transition-colors ${
                  assignmentRule === 'round_robin'
                    ? 'border-accent bg-[var(--spc-view-info-bg)]'
                    : 'border-view-border bg-transparent hover:border-line-strong hover:bg-view-raised/50'
                }`}
              >
                <input 
                  type="radio" 
                  name="assignmentRule" 
                  value="round_robin" 
                  checked={assignmentRule === 'round_robin'} 
                  onChange={(e) => setAssignmentRule(e.target.value)} 
                  className="mt-1 accent-[var(--accent-color)] cursor-pointer"
                />
                <div>
                  <div className="font-semibold text-sm text-view-text">Round Robin Distribution</div>
                  <div className="text-[13px] text-view-muted mt-1">Leads are evenly distributed among all active agents in a cyclic order.</div>
                </div>
              </label>

              <label
                className={`flex items-start gap-3 p-4 border border-solid rounded-xl cursor-pointer transition-colors ${
                  assignmentRule === 'manual'
                    ? 'border-accent bg-[var(--spc-view-info-bg)]'
                    : 'border-view-border bg-transparent hover:border-line-strong hover:bg-view-raised/50'
                }`}
              >
                <input 
                  type="radio" 
                  name="assignmentRule" 
                  value="manual" 
                  checked={assignmentRule === 'manual'} 
                  onChange={(e) => setAssignmentRule(e.target.value)} 
                  className="mt-1 accent-[var(--accent-color)] cursor-pointer"
                />
                <div>
                  <div className="font-semibold text-sm text-view-text">Manual Assignment Only</div>
                  <div className="text-[13px] text-view-muted mt-1">New leads stay unassigned until a manager or admin manually routes them.</div>
                </div>
              </label>
            </div>
          </div>
        )}

        {/* TAB 7: LEAD SYNC CHUNK SIZE */}
        {activeSubTab === 'sync' && (
          <div className="crm-saas-card bg-view-surface p-3 md:p-6">
            <h3 className="m-0 mb-1 text-base font-bold text-view-text">Database Sync Performance Settings</h3>
            <p className="m-0 mb-5 text-[13px] text-view-muted">Configure batch sizes for local lead updates and cache sync.</p>

            <div className="max-w-md">
              <label className="block text-[13px] text-view-text mb-2 font-semibold">Sync Batch Chunk Size (Records per Request)</label>
              <select
                className="crm-saas-input border border-solid w-full px-3.5 py-2.5 text-sm font-medium tabular-nums cursor-pointer"
                value={leadSyncChunkSize} 
                onChange={(e) => setLeadSyncChunkSize(e.target.value)}
              >
                <option value="250">250 records (Low Network / Mobile)</option>
                <option value="500">500 records (Balanced - Recommended)</option>
                <option value="1000">1000 records (High Speed Fiber)</option>
                <option value="2000">2000 records (Enterprise Server)</option>
              </select>
            </div>
          </div>
        )}

      </div>
    </div>
  );
}
