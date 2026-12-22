import MobileTableView from '@/components/common/MobileTableView';
import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { usePathname } from 'next/navigation';
import { Bot, Save, Users, Zap, AlertTriangle, CheckCircle2, Edit2, X, FileText, Trash2, Loader2, ChevronDown, Search, Plus, Sparkles, Check, Key, Eye, EyeOff, ShieldCheck, RefreshCw, BarChart3, Shield, Building2, Mic, Volume2, Globe } from 'lucide-react';
import { PremiumProgressLoader } from '../PremiumProgressLoader';
import { useTableColumnResize, ColumnResizer } from '@/utils/tableColumnResize';
import { getTenantAiConfig, saveTenantAiConfig, testAiProviderKey, testVoiceProviderConfig, listPlivoKoyalVoices } from '@/app/actions/aiConfig';
import { getAiBillingSummary } from '@/app/actions/aiBilling';
import { filterVisibleSubTabs, getSubItemPermissions } from '@/utils/permissionUtils';

const AI_ADMIN_TABS = [
  { id: 'users', label: 'AI Chatbot Users', Icon: Users },
  { id: 'billing', label: 'API Usage & Billing', Icon: BarChart3 },
  { id: 'models', label: 'AI Model Setup', Icon: Bot }
];
const AI_PROVIDERS = [
  { id: 'openai', label: 'OpenAI (ChatGPT)', desc: 'GPT models' },
  { id: 'gemini', label: 'Google Gemini', desc: 'Gemini models' },
  { id: 'claude', label: 'Anthropic Claude', desc: 'Claude models' }
];
const USD_FORMAT = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 4 });

const DEFAULT_AI_USERS_COL_WIDTHS = {
  employee: 240,
  role: 120,
  token_usage: 220,
  token_limit: 130,
  premium_limit: 130,
  ai_models: 260,
  actions: 120
};

const MIN_AI_USERS_COL_WIDTHS = {
  employee: 140,
  role: 80,
  token_usage: 150,
  token_limit: 90,
  premium_limit: 90,
  ai_models: 160,
  actions: 90
};

function getModelDropdownPosition(rect) {
  const width = Math.min(320, window.innerWidth - 16);
  const spaceBelow = window.innerHeight - rect.bottom - 8;
  const spaceAbove = rect.top - 8;
  const openAbove = spaceBelow < 340 && spaceAbove > spaceBelow;
  const availableSpace = openAbove ? spaceAbove : spaceBelow;
  return {
    left: Math.max(8, Math.min(rect.left, window.innerWidth - width - 8)),
    top: openAbove ? 'auto' : rect.bottom + 8,
    bottom: openAbove ? window.innerHeight - rect.top + 8 : 'auto',
    width,
    maxHeight: Math.max(120, Math.min(380, availableSpace - 8))
  };
}

export default function AiAdminModule({ userRole, userId, userCompany, tenantId, isMasterAdmin, moduleAccess = {} }) {
  const pathname = usePathname();
  const sectionPath = pathname?.toLowerCase().replace(/\/$/, '');

  const visibleTabs = useMemo(() => {
    return filterVisibleSubTabs(moduleAccess, userRole, 'aiadmin', AI_ADMIN_TABS);
  }, [moduleAccess, userRole]);

  const [currentSection, setCurrentSection] = useState(() => {
    const isAllowed = (s) => visibleTabs.some(vt => vt.id === s);
    const candidate = sectionPath === '/aiadmin/users' ? 'users' : sectionPath === '/aiadmin/billing' ? 'billing' : 'models';
    return isAllowed(candidate) ? candidate : (visibleTabs[0]?.id || 'users');
  });

  useEffect(() => {
    const isAllowed = (s) => visibleTabs.some(vt => vt.id === s);
    const candidate = sectionPath === '/aiadmin/users' ? 'users' : sectionPath === '/aiadmin/billing' ? 'billing' : 'models';
    if (isAllowed(candidate)) {
      setCurrentSection(candidate);
    } else if (visibleTabs.length > 0 && !visibleTabs.some(vt => vt.id === currentSection)) {
      setCurrentSection(visibleTabs[0]?.id || 'users');
    }
  }, [sectionPath, visibleTabs, currentSection]);

  const activeSection = visibleTabs.some(vt => vt.id === currentSection) ? currentSection : (visibleTabs[0]?.id || 'users');
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [editingLimit, setEditingLimit] = useState(null);
  const [newLimitValue, setNewLimitValue] = useState("");
  const [newPremiumLimitValue, setNewPremiumLimitValue] = useState("");
  const [saving, setSaving] = useState(false);

  // Multi-Provider AI API Keys & Settings State
  const effectiveWorkspace = userCompany || tenantId || 'Default Workspace';
  const [aiConfig, setAiConfig] = useState({
    active_provider: 'openai',
    openai: { api_key: '', default_model: 'gpt-4o-mini', is_configured: false, masked_key: '' },
    gemini: { api_key: '', default_model: 'gemini-2.0-flash', is_configured: false, masked_key: '' },
    claude: { api_key: '', default_model: 'claude-3-5-sonnet', is_configured: false, masked_key: '' },
    voice_config: {
      stt_provider: 'plivo_speech',
      stt_api_key: '',
      stt_language: 'hi-IN',
      tts_provider: 'plivo_koyal',
      tts_api_key: '',
      tts_voice_id: 'koyal-default',
      tts_model_id: 'koyal-v1',
      tts_language: 'hi-IN',
      tts_pace: 1.0,
      tts_volume: 1.0,
      default_voice_llm_provider: 'openai',
      default_voice_llm_model: 'gpt-4o-mini',
      default_voice_mode: 'xml_turn',
      india_region_strict: false,
      india_llm_endpoint: ''
    }
  });
  const [voiceCatalog, setVoiceCatalog] = useState({ sttProviders: [], ttsProviders: [], modelCapabilities: [], indiaRegionReport: null });
  const [koyalVoices, setKoyalVoices] = useState([]);
  const [syncingKoyal, setSyncingKoyal] = useState(false);
  const [voiceTestStatus, setVoiceTestStatus] = useState({});
  const [showKeys, setShowKeys] = useState({ openai: false, gemini: false, claude: false, stt: false, tts: false });
  const [testingProvider, setTestingProvider] = useState(null);
  const [testStatus, setTestStatus] = useState({});
  const [savingAiConfig, setSavingAiConfig] = useState(false);
  const [configSaveSuccess, setConfigSaveSuccess] = useState(false);
  const [isConfigExpanded, setIsConfigExpanded] = useState(true);
  const [availableProviderIds, setAvailableProviderIds] = useState([]);
  const [addingProvider, setAddingProvider] = useState(null);
  const [configLoaded, setConfigLoaded] = useState(false);
  const [configLoadError, setConfigLoadError] = useState('');
  const [billing, setBilling] = useState(null);
  const [billingLoading, setBillingLoading] = useState(false);
  const billingRequestId = useRef(0);

  // Dynamic AI Models State
  const [availableModels, setAvailableModels] = useState([]);
  const [liveSynced, setLiveSynced] = useState(false);
  const [openDropdownUserId, setOpenDropdownUserId] = useState(null);
  const [dropdownPosition, setDropdownPosition] = useState(null);
  const [modelSearch, setModelSearch] = useState("");
  const [userSearchQuery, setUserSearchQuery] = useState("");
  const [customModelInput, setCustomModelInput] = useState("");

  const [documents, setDocuments] = useState([]);
  const [docTitle, setDocTitle] = useState("");
  const [docContent, setDocContent] = useState("");
  const [uploadingDoc, setUploadingDoc] = useState(false);

  // Column Resizing Hook (Lead Data Pattern)
  const {
    colWidths,
    resizingCol,
    handleResizeStart,
    resetColWidth,
    getTotalTableWidth
  } = useTableColumnResize(
    'ai_admin_users_col_widths',
    DEFAULT_AI_USERS_COL_WIDTHS,
    MIN_AI_USERS_COL_WIDTHS
  );

  const dropdownRef = useRef(null);
  const dropdownTriggerRef = useRef(null);

  useEffect(() => {
    fetchUsers();
    fetchDocuments();
    fetchModels();
    loadAiConfig();

  }, [userCompany, tenantId]);

  useEffect(() => {
    if (openDropdownUserId === null) return;

    const handleClickOutside = (event) => {
      if (!dropdownRef.current?.contains(event.target) && !dropdownTriggerRef.current?.contains(event.target)) {
        setOpenDropdownUserId(null);
      }
    };
    const handleScroll = (event) => {
      if (dropdownRef.current?.contains(event.target)) return;
      const trigger = dropdownTriggerRef.current;
      if (!trigger?.isConnected) {
        setOpenDropdownUserId(null);
        return;
      }
      setDropdownPosition(getModelDropdownPosition(trigger.getBoundingClientRect()));
    };
    const closeDropdown = () => setOpenDropdownUserId(null);

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('scroll', handleScroll, true);
    window.addEventListener('resize', closeDropdown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('scroll', handleScroll, true);
      window.removeEventListener('resize', closeDropdown);
    };
  }, [openDropdownUserId]);

  const loadAiConfig = async () => {
    setConfigLoaded(false);
    setConfigLoadError('');
    try {
      const res = await getTenantAiConfig(tenantId || userCompany);
      if (res.success && res.config) {
        setAvailableProviderIds(AI_PROVIDERS.filter(provider => res.config[provider.id]?.is_available).map(provider => provider.id));
        if (res.voiceCatalog) setVoiceCatalog(res.voiceCatalog);
        setAiConfig(prev => ({
          ...prev,
          ...res.config,
          openai: { ...prev.openai, ...res.config.openai, api_key: res.config.openai.masked_key || '' },
          gemini: { ...prev.gemini, ...res.config.gemini, api_key: res.config.gemini.masked_key || '' },
          claude: { ...prev.claude, ...res.config.claude, api_key: res.config.claude.masked_key || '' },
          voice_config: {
            ...prev.voice_config,
            ...(res.config.voice_config || {}),
            stt_api_key: res.config.voice_config?.masked_stt_key || '',
            tts_api_key: res.config.voice_config?.masked_tts_key || ''
          }
        }));
      } else {
        setConfigLoadError(res.error || 'Could not load workspace AI settings.');
      }
    } catch (err) {
      console.error('Failed to load AI config:', err);
      setConfigLoadError('Could not load workspace AI settings.');
    } finally {
      setConfigLoaded(true);
    }
  };

  const handleSaveAiConfig = async () => {
    if (addingProvider && String(aiConfig[addingProvider]?.api_key || '').trim().length <= 5) {
      alert('Enter the provider API key before saving.');
      return;
    }
    setSavingAiConfig(true);
    setConfigSaveSuccess(false);
    try {
      const res = await saveTenantAiConfig(tenantId || userCompany, aiConfig);
      if (res.success) {
        setConfigSaveSuccess(true);
        setTimeout(() => setConfigSaveSuccess(false), 3500);
        await loadAiConfig();
        setAddingProvider(null);
      } else {
        alert(res.error || 'Failed to save AI configuration');
      }
    } catch (err) {
      alert(err.message);
    } finally {
      setSavingAiConfig(false);
    }
  };

  const loadBilling = useCallback(async () => {
    const requestId = ++billingRequestId.current;
    setBillingLoading(true);
    try {
      const result = await getAiBillingSummary(tenantId || userCompany);
      if (requestId === billingRequestId.current) setBilling(result);
    } catch {
      if (requestId === billingRequestId.current) setBilling({ success: false, error: 'Billing data unavailable. Try again later.' });
    } finally {
      if (requestId === billingRequestId.current) setBillingLoading(false);
    }
  }, [tenantId, userCompany]);

  useEffect(() => {
    if (activeSection === 'billing') {
      setBilling(null);
      loadBilling();
    }
    return () => { billingRequestId.current += 1; };
  }, [activeSection, loadBilling]);

  const handleTestProvider = async (provider) => {
    setTestingProvider(provider);
    setTestStatus(prev => ({ ...prev, [provider]: null }));
    try {
      const key = aiConfig[provider]?.api_key;
      const model = aiConfig[provider]?.default_model;
      const res = await testAiProviderKey(provider, key, model, tenantId || userCompany);
      setTestStatus(prev => ({
        ...prev,
        [provider]: {
          success: res.success,
          message: res.success ? (res.message || 'Key verified & connected!') : (res.error || 'Connection failed')
        }
      }));
    } catch (err) {
      setTestStatus(prev => ({
        ...prev,
        [provider]: { success: false, message: err.message }
      }));
    } finally {
      setTestingProvider(null);
    }
  };

  const fetchModels = async () => {
    try {
      const res = await fetch('/api/ai/models');
      if (res.ok) {
        const data = await res.json();
        setAvailableModels(data.models || []);
        setLiveSynced(!!data.liveSynced);
      }
    } catch (e) {
      console.error("Failed to fetch AI models:", e);
    }
  };

  const fetchDocuments = async () => {
    try {
      const q = new URLSearchParams();
      if (tenantId) q.set('tenantId', tenantId);
      if (userCompany) q.set('company', userCompany);
      const res = await fetch(`/api/ai/knowledge${q.toString() ? `?${q.toString()}` : ''}`);
      if (res.ok) {
        const data = await res.json();
        setDocuments(data.documents || []);
      }
    } catch (e) {
      console.error(e);
    }
  };

  const handleUploadDocument = async () => {
    if (!docTitle.trim() || !docContent.trim()) return alert("Title and content are required.");
    setUploadingDoc(true);
    try {
      const res = await fetch('/api/ai/knowledge', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ 
          title: docTitle, 
          content: docContent,
          tenantId: tenantId || null,
          company: userCompany || null
        })
      });
      if (res.ok) {
        setDocTitle("");
        setDocContent("");
        await fetchDocuments();
      } else {
        const data = await res.json();
        alert(data.error || "Failed to upload document");
      }
    } catch (e) {
      alert(e.message);
    } finally {
      setUploadingDoc(false);
    }
  };

  const handleDeleteDocument = async (id) => {
    if (!confirm("Are you sure you want to delete this document?")) return;
    try {
      const res = await fetch(`/api/ai/knowledge?id=${id}`, { method: 'DELETE' });
      if (res.ok) {
        setDocuments(prev => prev.filter(d => d.id !== id));
      }
    } catch (e) {
      console.error(e);
    }
  };

  const fetchUsers = async () => {
    try {
      const q = new URLSearchParams();
      if (userCompany) q.set('company', userCompany);
      if (tenantId) q.set('tenantId', tenantId);
      const res = await fetch(`/api/ai/admin${q.toString() ? `?${q.toString()}` : ''}`, { cache: 'no-store' });
      if (res.ok) {
        const data = await res.json();
        setUsers(data.users || []);
      }
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  };

  const handleSaveLimit = async (userId) => {
    if (!newLimitValue || isNaN(newLimitValue)) return;
    setSaving(true);
    try {
      const res = await fetch('/api/ai/admin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ 
          userId, 
          tokenLimit: parseInt(newLimitValue),
          premiumLimit: newPremiumLimitValue ? parseInt(newPremiumLimitValue) : 10000 
        })
      });
      if (res.ok) {
        await fetchUsers();
        setEditingLimit(null);
        setNewLimitValue("");
        setNewPremiumLimitValue("");
      } else {
        alert("Failed to update limit.");
      }
    } catch (e) {
      alert(e.message);
    } finally {
      setSaving(false);
    }
  };

  const handleModelChange = async (userId, newModels) => {
    // Optimistic UI Update
    setUsers(prev => prev.map(u => u.id === userId ? { ...u, ai_models: newModels } : u));

    try {
      const res = await fetch('/api/ai/admin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId, aiModels: newModels })
      });
      if (!res.ok) {
        alert("Failed to update AI Model.");
        await fetchUsers(); // Revert on failure
      }
    } catch (e) {
      alert(e.message);
      await fetchUsers(); // Revert on failure
    }
  };

  const handleAddCustomModel = (userId, currentSelected) => {
    const trimmed = customModelInput.trim();
    if (!trimmed) return;
    
    // Add to availableModels list if not already present
    if (!availableModels.includes(trimmed)) {
      setAvailableModels(prev => [trimmed, ...prev]);
    }
    
    // Select this model for the current user
    const updated = Array.from(new Set([...currentSelected, trimmed]));
    handleModelChange(userId, updated);
    setCustomModelInput("");
  };

  // Filter users by search query
  const filteredUsers = users.filter(user => {
    if (!userSearchQuery.trim()) return true;
    const q = userSearchQuery.toLowerCase();
    const name = (user.name || '').toLowerCase();
    const email = (user.email || '').toLowerCase();
    const role = (user.role || '').toLowerCase();
    return name.includes(q) || email.includes(q) || role.includes(q);
  });

  const switchSection = (section) => {
    if (!visibleTabs.some(vt => vt.id === section)) return;
    setOpenDropdownUserId(null);
    setCurrentSection(section);
    const route = `/aiadmin/${section}`;
    if (window.location.pathname !== route) window.history.pushState(null, '', route);
  };

  const toggleModelDropdown = (event, userId) => {
    if (openDropdownUserId === userId) {
      setOpenDropdownUserId(null);
      return;
    }

    dropdownTriggerRef.current = event.currentTarget;
    setDropdownPosition(getModelDropdownPosition(event.currentTarget.getBoundingClientRect()));
    setModelSearch('');
    setOpenDropdownUserId(userId);
  };

  const handleSectionKeyDown = (event) => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const currentIndex = visibleTabs.findIndex(tab => tab.id === activeSection);
    if (currentIndex === -1 || visibleTabs.length === 0) return;
    const nextIndex = event.key === 'Home' ? 0
      : event.key === 'End' ? visibleTabs.length - 1
      : (currentIndex + (event.key === 'ArrowRight' ? 1 : -1) + visibleTabs.length) % visibleTabs.length;
    const nextSection = visibleTabs[nextIndex].id;
    switchSection(nextSection);
    event.currentTarget.querySelector(`[data-ai-admin-tab="${nextSection}"]`)?.focus();
  };

  if (loading) {
    return <PremiumProgressLoader message="Loading AI Stats" active={loading} />;
  }

  return (
    <div className="w-full">
      <div className="mb-6 flex items-center justify-between flex-wrap gap-4">
        <div className="flex items-center gap-3.5 min-w-0">
          <div className="w-12 h-12 rounded-xl bg-accent flex items-center justify-center text-white shadow-xs shrink-0">
            <Bot size={24} />
          </div>
          <div className="min-w-0">
            <h2 className="text-ink text-xl font-bold m-0 truncate">AI Admin Dashboard</h2>
            <div className="flex items-center gap-2.5 mt-1 flex-wrap">
              <p className="text-muted m-0 text-sm">Monitor and manage AI token usage, model access &amp; API keys</p>
              {effectiveWorkspace && (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-blue-500/10 text-accent text-xs font-semibold border border-solid border-blue-500/20">
                  <Building2 size={13} className="shrink-0" />
                  <span>Workspace: {effectiveWorkspace}</span>
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Live Sync Status Badge */}
        <div className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-full border border-solid text-xs font-semibold tabular-nums ${
          liveSynced
            ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-600 dark:text-emerald-400'
            : 'bg-amber-500/10 border-amber-500/30 text-amber-600 dark:text-amber-400'
        }`}>
          <Sparkles size={14} className="shrink-0" />
          <span>{liveSynced ? `Auto-Synced with OpenAI (${availableModels.length} models)` : `Loaded Models (${availableModels.length})`}</span>
        </div>
      </div>

      <div role="tablist" aria-label="AI admin sections" onKeyDown={handleSectionKeyDown} className="flex items-center gap-1.5 mb-5 border-b border-solid border-line overflow-x-auto">
        {visibleTabs.map(({ id, label, Icon }) => {
          const selected = activeSection === id;
          return (
            <button
              key={id}
              id={`ai-admin-${id}-tab`}
              data-ai-admin-tab={id}
              type="button"
              role="tab"
              aria-selected={selected}
              aria-controls={`ai-admin-${id}-panel`}
              tabIndex={selected ? 0 : -1}
              onClick={() => switchSection(id)}
              className={`inline-flex items-center gap-2 px-4 py-2.5 border-0 border-b-[3px] border-solid text-sm cursor-pointer rounded-t-lg whitespace-nowrap transition shrink-0 ${
                selected
                  ? 'border-b-accent text-accent bg-surface font-bold'
                  : 'border-b-transparent text-muted bg-transparent font-semibold hover:bg-surface/60 hover:text-ink'
              }`}
            >
              <Icon size={17} aria-hidden="true" /> <span>{label}</span>
            </button>
          );
        })}
      </div>

      {/* Access Denied Card if current tab is not allowed */}
      {!visibleTabs.some(vt => vt.id === activeSection) && (
        <div className="crm-saas-card text-center py-14 px-6 my-8">
          <div className="w-14 h-14 rounded-full bg-red-500/10 text-red-600 dark:text-red-400 flex items-center justify-center mx-auto mb-5">
            <Shield size={28} />
          </div>
          <h3 className="text-lg font-bold m-0 mb-2 text-ink">Access Restricted</h3>
          <p className="text-muted text-sm max-w-[420px] mx-auto m-0">
            You do not have permission to view this section of AI Admin. Please contact your administrator.
          </p>
        </div>
      )}

      <div id="ai-admin-models-panel" role="tabpanel" aria-labelledby="ai-admin-models-tab" hidden={activeSection !== 'models' || !visibleTabs.some(vt => vt.id === 'models')}>
      {/* Multi-Provider AI API Keys & Workspace Setup Card */}
      <div className="crm-saas-card p-5 mb-7">
        {/* Card Header */}
        <div className={`flex justify-between items-center flex-wrap gap-3 ${isConfigExpanded ? 'mb-5' : 'mb-0'}`}>
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-indigo-500/12 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
              <Key size={20} />
            </div>
            <div>
              <div className="font-bold text-base text-ink flex items-center gap-2 flex-wrap">
                Available AI Providers
                <span className="text-[11.5px] px-2 py-0.5 rounded-full bg-raised border border-solid border-line text-muted font-medium">
                  Workspace Scoped
                </span>
              </div>
              <div className="text-xs text-muted mt-0.5">
                Workspace keys and active system API keys for <strong>{effectiveWorkspace}</strong> appear here.
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => setIsConfigExpanded(!isConfigExpanded)}
              className="crm-saas-btn-secondary px-3 py-2 text-xs text-muted hover:text-ink cursor-pointer inline-flex items-center gap-1.5"
            >
              {isConfigExpanded ? 'Collapse' : 'Expand Setup'}
              <ChevronDown size={14} className={`transition-transform duration-200 ${isConfigExpanded ? 'rotate-180' : ''}`} />
            </button>

            <button
              type="button"
              onClick={handleSaveAiConfig}
              disabled={savingAiConfig || !configLoaded || Boolean(configLoadError)}
              className="crm-saas-btn-primary px-4 py-2 text-sm inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
            >
              {savingAiConfig ? <Loader2 size={15} className="animate-spin" /> : <Save size={15} />}
              {savingAiConfig ? 'Saving...' : 'Save AI Settings'}
            </button>
          </div>
        </div>

        {configSaveSuccess && (
          <div className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-500/12 border border-solid border-emerald-500/30 text-emerald-700 dark:text-emerald-400 text-sm font-medium mb-4">
            <CheckCircle2 size={16} className="text-emerald-500 shrink-0" />
            Workspace AI Configuration saved successfully for {effectiveWorkspace}!
          </div>
        )}

        {configLoadError && (
          <div role="alert" className="p-3 mb-4 rounded-xl border border-solid border-red-500/30 text-red-700 dark:text-red-400 bg-red-500/12 text-sm">
            {configLoadError}
          </div>
        )}

        {isConfigExpanded && configLoaded && !configLoadError && (
          <div>
            <div className="flex items-center justify-between flex-wrap gap-3 mb-4">
              <div className="font-bold text-ink tabular-nums">
                {availableProviderIds.length} provider{availableProviderIds.length === 1 ? '' : 's'} available
              </div>
              {availableProviderIds.length < AI_PROVIDERS.length && (
                <div className="flex items-center flex-wrap gap-2">
                  <span className="text-xs text-muted">Add Provider:</span>
                  {AI_PROVIDERS.filter(provider => !availableProviderIds.includes(provider.id)).map(provider => (
                    <button
                      key={provider.id}
                      type="button"
                      onClick={() => setAddingProvider(provider.id)}
                      aria-pressed={addingProvider === provider.id}
                      className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-solid cursor-pointer font-semibold text-xs transition ${
                        addingProvider === provider.id
                          ? 'border-accent bg-blue-500/10 text-accent'
                          : 'border-line bg-canvas text-ink hover:bg-raised'
                      }`}
                    >
                      <Plus size={14} /> {provider.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
            {availableProviderIds.length === 0 && !addingProvider && (
              <div className="p-5 mb-4 rounded-xl bg-canvas border border-dashed border-line text-muted text-sm">
                No workspace or system API key is available. Choose a provider above, enter its key, then save AI settings.
              </div>
            )}
            {/* Primary Provider Selector */}
            {availableProviderIds.length > 0 && <div className="mb-5 px-4 py-3.5 rounded-xl bg-canvas border border-solid border-line">
              <div className="text-sm font-semibold text-ink mb-2">
                Primary Active AI Engine:
              </div>
              <div className="flex gap-3 flex-wrap">
                {AI_PROVIDERS.filter(provider => availableProviderIds.includes(provider.id)).map(p => {
                  const isSelected = aiConfig.active_provider === p.id;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => setAiConfig(prev => ({ ...prev, active_provider: p.id }))}
                      className={`flex-1 min-w-[200px] px-3.5 py-2.5 rounded-xl cursor-pointer text-left transition ${
                        isSelected
                          ? 'border-2 border-solid border-accent bg-blue-500/10'
                          : 'border border-solid border-line bg-surface hover:bg-raised'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className={`font-semibold text-sm ${isSelected ? 'text-accent' : 'text-ink'}`}>
                          {p.label}
                        </span>
                        {isSelected && <Check size={16} className="text-accent shrink-0" />}
                      </div>
                      <div className="text-xs text-muted mt-0.5">
                        {p.desc}
                      </div>
                    </button>
                  );
                })}
              </div>
              {!availableProviderIds.includes(aiConfig.active_provider) && (
                <div className="mt-2.5 text-muted text-xs">
                  Current engine uses the system fallback. Select a connected provider and save to change it.
                </div>
              )}
            </div>}

            {/* Provider Grid Cards */}
            <div className="grid grid-cols-[repeat(auto-fit,minmax(320px,1fr))] gap-4">
              
              {/* 1. OpenAI (ChatGPT) Card */}
              {(availableProviderIds.includes('openai') || addingProvider === 'openai') && (
              <div className="crm-saas-card p-4 flex flex-col gap-3.5">
                <div className="flex justify-between items-center gap-2">
                  <div className="flex items-center gap-2.5">
                    <div className="w-7 h-7 rounded-lg bg-emerald-500 text-white flex items-center justify-center text-xs font-bold shrink-0">
                      GPT
                    </div>
                    <div>
                      <div className="font-bold text-sm text-ink">ChatGPT (OpenAI)</div>
                      <div className="text-xs text-muted">api.openai.com</div>
                    </div>
                  </div>
                  <span className={`text-[11.5px] font-semibold px-2 py-0.5 rounded-full border border-solid ${
                    aiConfig.openai.is_available
                      ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-400 border-emerald-500/30'
                      : 'bg-raised text-muted border-line'
                  }`}>
                    {aiConfig.openai.is_configured ? 'Workspace Key' : aiConfig.openai.has_system_fallback ? 'System API Key' : 'New Provider'}
                  </span>
                </div>

                {aiConfig.openai.has_system_fallback && <div className="text-muted text-xs">Using the system API key. Enter and save a workspace key here to override it.</div>}

                {/* API Key Input */}
                <div>
                  <label className="text-xs font-semibold text-muted block mb-1">
                    OpenAI API Key
                  </label>
                  <div className="relative">
                    <input
                      type={showKeys.openai ? 'text' : 'password'}
                      placeholder="sk-proj-..."
                      value={aiConfig.openai.api_key || ''}
                      onChange={(e) => {
                        const val = e.target.value;
                        setAiConfig(prev => ({
                          ...prev,
                          openai: { ...prev.openai, api_key: val }
                        }));
                      }}
                      className="crm-saas-input w-full py-2 pr-9 pl-3 text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => setShowKeys(prev => ({ ...prev, openai: !prev.openai }))}
                      className="absolute right-2 top-1/2 -translate-y-1/2 bg-transparent border-0 text-muted hover:text-ink cursor-pointer p-0.5 flex items-center"
                    >
                      {showKeys.openai ? <EyeOff size={15} /> : <Eye size={15} />}
                    </button>
                  </div>
                </div>

                {/* Default Model */}
                <div>
                  <label className="text-xs font-semibold text-muted block mb-1">
                    Default Model
                  </label>
                  <select
                    value={aiConfig.openai.default_model || 'gpt-4o-mini'}
                    onChange={(e) => setAiConfig(prev => ({ ...prev, openai: { ...prev.openai, default_model: e.target.value } }))}
                    className="crm-saas-input w-full py-2 px-3 text-xs"
                  >
                    <option value="gpt-4o-mini">gpt-4o-mini (Fast & Cost-Effective)</option>
                    <option value="gpt-4o">gpt-4o (High Intelligence)</option>
                    <option value="gpt-4.1-mini">gpt-4.1-mini (Next-Gen Mini)</option>
                    <option value="gpt-4.1">gpt-4.1 (Next-Gen Flagship)</option>
                    <option value="o3-mini">o3-mini (Reasoning & Math)</option>
                    <option value="o1">o1 (Deep Reasoning)</option>
                  </select>
                </div>

                {/* Test Connection Button & Status */}
                <div className="mt-auto pt-1">
                  <button
                    type="button"
                    onClick={() => handleTestProvider('openai')}
                    disabled={testingProvider === 'openai'}
                    className="w-full py-2 px-3 rounded-lg border border-solid border-emerald-500/40 bg-emerald-500/10 hover:bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 text-xs font-semibold flex items-center justify-center gap-1.5 transition cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
                  >
                    {testingProvider === 'openai' ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}
                    {testingProvider === 'openai' ? 'Testing...' : 'Test OpenAI Connection'}
                  </button>

                  {testStatus.openai && (
                    <div className={`mt-1.5 text-xs font-medium px-2.5 py-1.5 rounded-lg border border-solid ${
                      testStatus.openai.success
                        ? 'text-emerald-700 dark:text-emerald-400 bg-emerald-500/12 border-emerald-500/30'
                        : 'text-red-700 dark:text-red-400 bg-red-500/12 border-red-500/30'
                    }`}>
                      {testStatus.openai.message}
                    </div>
                  )}
                </div>
              </div>
              )}

              {/* 2. Google Gemini Card */}
              {(availableProviderIds.includes('gemini') || addingProvider === 'gemini') && (
              <div className="crm-saas-card p-4 flex flex-col gap-3.5">
                <div className="flex justify-between items-center gap-2">
                  <div className="flex items-center gap-2.5">
                    <div className="w-7 h-7 rounded-lg bg-blue-500 text-white flex items-center justify-center text-xs font-bold shrink-0">
                      GEM
                    </div>
                    <div>
                      <div className="font-bold text-sm text-ink">Google Gemini</div>
                      <div className="text-xs text-muted">generativelanguage.googleapis.com</div>
                    </div>
                  </div>
                  <span className={`text-[11.5px] font-semibold px-2 py-0.5 rounded-full border border-solid ${
                    aiConfig.gemini.is_available
                      ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-400 border-emerald-500/30'
                      : 'bg-raised text-muted border-line'
                  }`}>
                    {aiConfig.gemini.is_configured ? 'Workspace Key' : aiConfig.gemini.has_system_fallback ? 'System API Key' : 'New Provider'}
                  </span>
                </div>

                {aiConfig.gemini.has_system_fallback && <div className="text-muted text-xs">Using the system API key. Enter and save a workspace key here to override it.</div>}

                {/* API Key Input */}
                <div>
                  <label className="text-xs font-semibold text-muted block mb-1">
                    Google AI / Gemini API Key
                  </label>
                  <div className="relative">
                    <input
                      type={showKeys.gemini ? 'text' : 'password'}
                      placeholder="AIzaSy..."
                      value={aiConfig.gemini.api_key || ''}
                      onChange={(e) => {
                        const val = e.target.value;
                        setAiConfig(prev => ({
                          ...prev,
                          gemini: { ...prev.gemini, api_key: val }
                        }));
                      }}
                      className="crm-saas-input w-full py-2 pr-9 pl-3 text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => setShowKeys(prev => ({ ...prev, gemini: !prev.gemini }))}
                      className="absolute right-2 top-1/2 -translate-y-1/2 bg-transparent border-0 text-muted hover:text-ink cursor-pointer p-0.5 flex items-center"
                    >
                      {showKeys.gemini ? <EyeOff size={15} /> : <Eye size={15} />}
                    </button>
                  </div>
                </div>

                {/* Default Model */}
                <div>
                  <label className="text-xs font-semibold text-muted block mb-1">
                    Default Model
                  </label>
                  <select
                    value={aiConfig.gemini.default_model || 'gemini-2.0-flash'}
                    onChange={(e) => setAiConfig(prev => ({ ...prev, gemini: { ...prev.gemini, default_model: e.target.value } }))}
                    className="crm-saas-input w-full py-2 px-3 text-xs"
                  >
                    <option value="gemini-2.0-flash">Gemini 2.0 Flash (Recommended, Superfast)</option>
                    <option value="gemini-2.5-flash">Gemini 2.5 Flash (Adaptive Reasoning)</option>
                    <option value="gemini-1.5-flash">Gemini 1.5 Flash (Lightweight)</option>
                    <option value="gemini-1.5-pro">Gemini 1.5 Pro (Large 1M Context)</option>
                  </select>
                </div>

                {/* Test Connection Button & Status */}
                <div className="mt-auto pt-1">
                  <button
                    type="button"
                    onClick={() => handleTestProvider('gemini')}
                    disabled={testingProvider === 'gemini'}
                    className="w-full py-2 px-3 rounded-lg border border-solid border-blue-500/40 bg-blue-500/10 hover:bg-blue-500/15 text-blue-700 dark:text-blue-400 text-xs font-semibold flex items-center justify-center gap-1.5 transition cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
                  >
                    {testingProvider === 'gemini' ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}
                    {testingProvider === 'gemini' ? 'Testing...' : 'Test Gemini Connection'}
                  </button>

                  {testStatus.gemini && (
                    <div className={`mt-1.5 text-xs font-medium px-2.5 py-1.5 rounded-lg border border-solid ${
                      testStatus.gemini.success
                        ? 'text-emerald-700 dark:text-emerald-400 bg-emerald-500/12 border-emerald-500/30'
                        : 'text-red-700 dark:text-red-400 bg-red-500/12 border-red-500/30'
                    }`}>
                      {testStatus.gemini.message}
                    </div>
                  )}
                </div>
              </div>
              )}

              {/* 3. Anthropic Claude Card */}
              {(availableProviderIds.includes('claude') || addingProvider === 'claude') && (
              <div className="crm-saas-card p-4 flex flex-col gap-3.5">
                <div className="flex justify-between items-center gap-2">
                  <div className="flex items-center gap-2.5">
                    <div className="w-7 h-7 rounded-lg bg-violet-500 text-white flex items-center justify-center text-xs font-bold shrink-0">
                      ANT
                    </div>
                    <div>
                      <div className="font-bold text-sm text-ink">Anthropic Claude</div>
                      <div className="text-xs text-muted">api.anthropic.com</div>
                    </div>
                  </div>
                  <span className={`text-[11.5px] font-semibold px-2 py-0.5 rounded-full border border-solid ${
                    aiConfig.claude.is_available
                      ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-400 border-emerald-500/30'
                      : 'bg-raised text-muted border-line'
                  }`}>
                    {aiConfig.claude.is_configured ? 'Workspace Key' : aiConfig.claude.has_system_fallback ? 'System API Key' : 'New Provider'}
                  </span>
                </div>

                {aiConfig.claude.has_system_fallback && <div className="text-muted text-xs">Using the system API key. Enter and save a workspace key here to override it.</div>}

                {/* API Key Input */}
                <div>
                  <label className="text-xs font-semibold text-muted block mb-1">
                    Anthropic API Key
                  </label>
                  <div className="relative">
                    <input
                      type={showKeys.claude ? 'text' : 'password'}
                      placeholder="sk-ant-api03-..."
                      value={aiConfig.claude.api_key || ''}
                      onChange={(e) => {
                        const val = e.target.value;
                        setAiConfig(prev => ({
                          ...prev,
                          claude: { ...prev.claude, api_key: val }
                        }));
                      }}
                      className="crm-saas-input w-full py-2 pr-9 pl-3 text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => setShowKeys(prev => ({ ...prev, claude: !prev.claude }))}
                      className="absolute right-2 top-1/2 -translate-y-1/2 bg-transparent border-0 text-muted hover:text-ink cursor-pointer p-0.5 flex items-center"
                    >
                      {showKeys.claude ? <EyeOff size={15} /> : <Eye size={15} />}
                    </button>
                  </div>
                </div>

                {/* Default Model */}
                <div>
                  <label className="text-xs font-semibold text-muted block mb-1">
                    Default Model
                  </label>
                  <select
                    value={aiConfig.claude.default_model || 'claude-3-5-sonnet'}
                    onChange={(e) => setAiConfig(prev => ({ ...prev, claude: { ...prev.claude, default_model: e.target.value } }))}
                    className="crm-saas-input w-full py-2 px-3 text-xs"
                  >
                    <option value="claude-3-7-sonnet">Claude 3.7 Sonnet (Hybrid Reasoning)</option>
                    <option value="claude-3-5-sonnet">Claude 3.5 Sonnet (State of the Art)</option>
                    <option value="claude-3-5-haiku">Claude 3.5 Haiku (Ultra Fast)</option>
                  </select>
                </div>

                {/* Test Connection Button & Status */}
                <div className="mt-auto pt-1">
                  <button
                    type="button"
                    onClick={() => handleTestProvider('claude')}
                    disabled={testingProvider === 'claude'}
                    className="w-full py-2 px-3 rounded-lg border border-solid border-violet-500/40 bg-violet-500/10 hover:bg-violet-500/15 text-violet-700 dark:text-violet-400 text-xs font-semibold flex items-center justify-center gap-1.5 transition cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
                  >
                    {testingProvider === 'claude' ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}
                    {testingProvider === 'claude' ? 'Testing...' : 'Test Claude Connection'}
                  </button>

                  {testStatus.claude && (
                    <div className={`mt-1.5 text-xs font-medium px-2.5 py-1.5 rounded-lg border border-solid ${
                      testStatus.claude.success
                        ? 'text-emerald-700 dark:text-emerald-400 bg-emerald-500/12 border-emerald-500/30'
                        : 'text-red-700 dark:text-red-400 bg-red-500/12 border-red-500/30'
                    }`}>
                      {testStatus.claude.message}
                    </div>
                  )}
                </div>
              </div>
              )}

            </div>

            {/* Real-Time Voice AI Providers (STT, TTS, Plivo Koyal & India-Region Compliance) */}
            <div className="mt-6 p-4 sm:p-5 rounded-xl border border-solid border-line bg-canvas">
              <div className="flex justify-between items-center flex-wrap gap-3 mb-4">
                <div>
                  <div className="font-bold text-[15px] text-ink flex items-center gap-2">
                    <Mic size={17} className="text-blue-600 dark:text-blue-400 shrink-0" /> Real-Time Voice AI Setup (STT, TTS, Plivo Koyal &amp; India Region)
                  </div>
                  <div className="text-xs text-muted mt-1">
                    Shared voice provider settings reused by AI Voice Call Center agents without duplicating credentials.
                  </div>
                </div>
                {voiceCatalog?.indiaRegionReport && (
                  <span className={`text-xs font-bold px-3 py-1 rounded-full border border-solid ${
                    voiceCatalog.indiaRegionReport.compliant
                      ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-400 border-emerald-500/30'
                      : 'bg-amber-500/12 text-amber-700 dark:text-amber-400 border-amber-500/30'
                  }`}>
                    {voiceCatalog.indiaRegionReport.compliant ? 'India-Region Ready' : 'Global LLM Warning (See India Checks)'}
                  </span>
                )}
              </div>

              <div className="grid grid-cols-[repeat(auto-fit,minmax(290px,1fr))] gap-4">
                {/* Streaming STT */}
                <div className="crm-saas-card p-3.5 flex flex-col gap-2.5">
                  <div className="font-bold text-sm text-ink flex items-center gap-1.5">
                    <Mic size={15} className="text-sky-600 dark:text-sky-400 shrink-0" /> Streaming Speech-to-Text (STT)
                  </div>
                  <select
                    value={aiConfig.voice_config?.stt_provider || 'plivo_speech'}
                    onChange={(e) => setAiConfig(prev => ({ ...prev, voice_config: { ...prev.voice_config, stt_provider: e.target.value } }))}
                    className="crm-saas-input w-full py-2 px-2.5 text-xs"
                  >
                    {(voiceCatalog.sttProviders || []).map(p => (
                      <option key={p.id} value={p.id}>{p.label} {p.indiaRegion ? '(India)' : '(Global)'}</option>
                    ))}
                  </select>
                  <select
                    value={aiConfig.voice_config?.stt_language || 'hi-IN'}
                    onChange={(e) => setAiConfig(prev => ({ ...prev, voice_config: { ...prev.voice_config, stt_language: e.target.value } }))}
                    className="crm-saas-input w-full py-2 px-2.5 text-xs"
                  >
                    <option value="hi-IN">Hindi / Hinglish (hi-IN)</option>
                    <option value="en-IN">English India (en-IN)</option>
                    <option value="pa-IN">Punjabi (pa-IN)</option>
                  </select>
                  {aiConfig.voice_config?.stt_provider !== 'plivo_speech' && (
                    <div className="relative">
                      <input
                        type={showKeys.stt ? 'text' : 'password'}
                        placeholder="STT API Key (Sarvam / Deepgram / Google)..."
                        value={aiConfig.voice_config?.stt_api_key || ''}
                        onChange={(e) => setAiConfig(prev => ({ ...prev, voice_config: { ...prev.voice_config, stt_api_key: e.target.value } }))}
                        className="crm-saas-input w-full py-1.5 pr-8 pl-2.5 text-xs"
                      />
                      <button type="button" onClick={() => setShowKeys(p => ({ ...p, stt: !p.stt }))} className="absolute right-2 top-1/2 -translate-y-1/2 bg-transparent border-0 cursor-pointer text-muted hover:text-ink p-0.5 flex items-center">
                        {showKeys.stt ? <EyeOff size={14} /> : <Eye size={14} />}
                      </button>
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={async () => {
                      const r = await testVoiceProviderConfig('stt', aiConfig.voice_config?.stt_provider || 'plivo_speech', aiConfig.voice_config?.stt_api_key, tenantId || userCompany);
                      setVoiceTestStatus(prev => ({ ...prev, stt: r }));
                    }}
                    className="mt-auto py-1.5 px-2.5 rounded-lg border border-solid border-sky-500/40 bg-sky-500/10 hover:bg-sky-500/15 text-sky-700 dark:text-sky-400 text-xs font-semibold cursor-pointer transition"
                  >
                    Test STT Provider
                  </button>
                  {voiceTestStatus.stt && (
                    <div className={`text-xs font-medium ${voiceTestStatus.stt.success ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-700 dark:text-red-400'}`}>
                      {voiceTestStatus.stt.message || voiceTestStatus.stt.error}
                    </div>
                  )}
                </div>

                {/* TTS & Plivo Koyal */}
                <div className="crm-saas-card p-3.5 flex flex-col gap-2.5">
                  <div className="font-bold text-sm text-ink flex items-center gap-1.5">
                    <Volume2 size={15} className="text-violet-600 dark:text-violet-400 shrink-0" /> Text-to-Speech &amp; Plivo Koyal TTS
                  </div>
                  <select
                    value={aiConfig.voice_config?.tts_provider || 'plivo_koyal'}
                    onChange={(e) => setAiConfig(prev => ({ ...prev, voice_config: { ...prev.voice_config, tts_provider: e.target.value } }))}
                    className="crm-saas-input w-full py-2 px-2.5 text-xs"
                  >
                    {(voiceCatalog.ttsProviders || []).map(p => (
                      <option key={p.id} value={p.id}>{p.label}</option>
                    ))}
                  </select>
                  <div className="flex gap-1.5">
                    <select
                      value={aiConfig.voice_config?.tts_voice_id || 'koyal-default'}
                      onChange={(e) => setAiConfig(prev => ({ ...prev, voice_config: { ...prev.voice_config, tts_voice_id: e.target.value } }))}
                      className="crm-saas-input flex-1 min-w-0 py-2 px-2.5 text-xs"
                    >
                      {(koyalVoices.length > 0
                        ? koyalVoices.map(v => ({ id: v.voice_id, label: `${v.name} (${v.language})` }))
                        : ((voiceCatalog.ttsProviders || []).find(p => p.id === (aiConfig.voice_config?.tts_provider || 'plivo_koyal'))?.voices || ['koyal-default']).map(v => ({ id: v, label: v }))
                      ).map(v => (
                        <option key={v.id} value={v.id}>{v.label}</option>
                      ))}
                    </select>
                    {aiConfig.voice_config?.tts_provider === 'plivo_koyal' && (
                      <button
                        type="button"
                        disabled={syncingKoyal}
                        onClick={async () => {
                          setSyncingKoyal(true);
                          const r = await listPlivoKoyalVoices(tenantId || userCompany);
                          if (r.success && Array.isArray(r.voices)) setKoyalVoices(r.voices);
                          setSyncingKoyal(false);
                        }}
                        className="crm-saas-btn-secondary px-2.5 py-1.5 text-xs shrink-0 cursor-pointer disabled:opacity-60"
                      >
                        {syncingKoyal ? '...' : 'Sync Koyal'}
                      </button>
                    )}
                  </div>
                  {!['plivo_koyal', 'plivo_polly'].includes(aiConfig.voice_config?.tts_provider) && (
                    <div className="relative">
                      <input
                        type={showKeys.tts ? 'text' : 'password'}
                        placeholder="TTS API Key (Sarvam / ElevenLabs)..."
                        value={aiConfig.voice_config?.tts_api_key || ''}
                        onChange={(e) => setAiConfig(prev => ({ ...prev, voice_config: { ...prev.voice_config, tts_api_key: e.target.value } }))}
                        className="crm-saas-input w-full py-1.5 pr-8 pl-2.5 text-xs"
                      />
                      <button type="button" onClick={() => setShowKeys(p => ({ ...p, tts: !p.tts }))} className="absolute right-2 top-1/2 -translate-y-1/2 bg-transparent border-0 cursor-pointer text-muted hover:text-ink p-0.5 flex items-center">
                        {showKeys.tts ? <EyeOff size={14} /> : <Eye size={14} />}
                      </button>
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={async () => {
                      const r = await testVoiceProviderConfig('tts', aiConfig.voice_config?.tts_provider || 'plivo_koyal', aiConfig.voice_config?.tts_api_key, tenantId || userCompany);
                      setVoiceTestStatus(prev => ({ ...prev, tts: r }));
                    }}
                    className="mt-auto py-1.5 px-2.5 rounded-lg border border-solid border-violet-500/40 bg-violet-500/10 hover:bg-violet-500/15 text-violet-700 dark:text-violet-400 text-xs font-semibold cursor-pointer transition"
                  >
                    Test TTS / Plivo Koyal
                  </button>
                  {voiceTestStatus.tts && (
                    <div className={`text-xs font-medium ${voiceTestStatus.tts.success ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-700 dark:text-red-400'}`}>
                      {voiceTestStatus.tts.message || voiceTestStatus.tts.error}
                    </div>
                  )}
                </div>

                {/* Streaming Model & India-Region Check */}
                <div className="crm-saas-card p-3.5 flex flex-col gap-2.5">
                  <div className="font-bold text-sm text-ink flex items-center gap-1.5">
                    <Globe size={15} className="text-emerald-600 dark:text-emerald-400 shrink-0" /> Voice Model &amp; India-Region Validation
                  </div>
                  <select
                    value={aiConfig.voice_config?.default_voice_llm_model || 'gpt-4o-mini'}
                    onChange={(e) => {
                      const selected = e.target.value;
                      const cap = (voiceCatalog.modelCapabilities || []).find(m => m.id === selected);
                      setAiConfig(prev => ({
                        ...prev,
                        voice_config: {
                          ...prev.voice_config,
                          default_voice_llm_model: selected,
                          default_voice_llm_provider: cap?.provider || prev.voice_config?.default_voice_llm_provider || 'openai'
                        }
                      }));
                    }}
                    className="crm-saas-input w-full py-2 px-2.5 text-xs"
                  >
                    {(voiceCatalog.modelCapabilities || []).map(m => (
                      <option key={m.id} value={m.id}>
                        {m.id} — {m.voiceReady ? `Voice Ready (${m.latencyTier})` : 'High Latency (Not Voice Ready)'}
                      </option>
                    ))}
                  </select>
                  <select
                    value={aiConfig.voice_config?.default_voice_mode || 'xml_turn'}
                    onChange={(e) => setAiConfig(prev => ({ ...prev, voice_config: { ...prev.voice_config, default_voice_mode: e.target.value } }))}
                    className="crm-saas-input w-full py-2 px-2.5 text-xs"
                  >
                    <option value="xml_turn">Plivo XML Turn Mode (&lt;GetInput&gt; + &lt;Speak&gt;)</option>
                    <option value="stream_ws">Vercel Native WebSocket Stream (&lt;Stream&gt; bom1)</option>
                    <option value="plivo_agent">External Plivo AI Agent Flow</option>
                  </select>
                  <input
                    type="url"
                    placeholder="Optional India LLM Endpoint (Vertex asia-south1 / Azure India)"
                    value={aiConfig.voice_config?.india_llm_endpoint || ''}
                    onChange={(e) => setAiConfig(prev => ({ ...prev, voice_config: { ...prev.voice_config, india_llm_endpoint: e.target.value } }))}
                    className="crm-saas-input w-full py-1.5 px-2.5 text-xs"
                  />
                  <label className="flex items-center gap-2 text-xs text-ink cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(aiConfig.voice_config?.india_region_strict)}
                      onChange={(e) => setAiConfig(prev => ({ ...prev, voice_config: { ...prev.voice_config, india_region_strict: e.target.checked } }))}
                    />
                    <span>Flag non-India LLM/STT/TTS routes in Diagnostics</span>
                  </label>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
      </div>

      <div id="ai-admin-users-panel" role="tabpanel" aria-labelledby="ai-admin-users-tab" hidden={activeSection !== 'users' || !visibleTabs.some(vt => vt.id === 'users')}>
      {/* User Search Bar Container */}
      <div className="flex justify-between items-center mb-5 flex-wrap gap-4">
        <div className="relative flex-1 max-w-[380px]">
          <Search size={18} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-muted z-[5] pointer-events-none" />
          <input 
            type="text" 
            placeholder="Search by name, email, or role..." 
            value={userSearchQuery}
            onChange={(e) => setUserSearchQuery(e.target.value)}
            className="search-input-field crm-saas-input w-full py-2 pl-11 pr-10 text-sm"
          />
          {userSearchQuery && (
            <button 
              type="button"
              onClick={() => setUserSearchQuery('')}
              className="absolute right-3 top-1/2 -translate-y-1/2 bg-transparent border-0 text-muted hover:text-ink cursor-pointer p-0.5 flex items-center"
              title="Clear search"
            >
              <X size={16} />
            </button>
          )}
        </div>
        <div className="text-sm text-muted font-medium tabular-nums">
          Showing {filteredUsers.length} of {users.length} users
        </div>
      </div>

      <div className="crm-saas-card overflow-auto max-h-[calc(100vh-240px)]">
        <MobileTableView id="AiAdmin/AiAdminModule-1"><table className="border-separate border-spacing-0 text-left table-fixed" style={{ width: `${getTotalTableWidth()}px` }}>
          <thead className="bg-raised">
            <tr>
              <th style={{ width: `${colWidths.employee}px` }} className="p-4 border-b border-solid border-line text-muted font-semibold text-xs uppercase tracking-wider relative box-border align-middle">
                <div className="flex items-center justify-between pr-2">
                  <span className="whitespace-normal break-words leading-tight">Employee</span>
                </div>
                <ColumnResizer colKey="employee" isResizing={resizingCol === 'employee'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
              </th>
              <th style={{ width: `${colWidths.role}px` }} className="p-4 border-b border-solid border-line text-muted font-semibold text-xs uppercase tracking-wider relative box-border align-middle">
                <div className="flex items-center justify-between pr-2">
                  <span className="whitespace-normal break-words leading-tight">Role</span>
                </div>
                <ColumnResizer colKey="role" isResizing={resizingCol === 'role'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
              </th>
              <th style={{ width: `${colWidths.token_usage}px` }} className="p-4 border-b border-solid border-line text-muted font-semibold text-xs uppercase tracking-wider relative box-border align-middle">
                <div className="flex items-center justify-between pr-2">
                  <span className="whitespace-normal break-words leading-tight">Token Usage</span>
                </div>
                <ColumnResizer colKey="token_usage" isResizing={resizingCol === 'token_usage'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
              </th>
              <th style={{ width: `${colWidths.token_limit}px` }} className="p-4 border-b border-solid border-line text-muted font-semibold text-xs uppercase tracking-wider relative box-border align-middle">
                <div className="flex items-center justify-between pr-2">
                  <span className="whitespace-normal break-words leading-tight">Token Limit</span>
                </div>
                <ColumnResizer colKey="token_limit" isResizing={resizingCol === 'token_limit'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
              </th>
              <th style={{ width: `${colWidths.premium_limit}px` }} className="p-4 border-b border-solid border-line text-muted font-semibold text-xs uppercase tracking-wider relative box-border align-middle">
                <div className="flex items-center justify-between pr-2">
                  <span className="whitespace-normal break-words leading-tight">Premium Limit</span>
                </div>
                <ColumnResizer colKey="premium_limit" isResizing={resizingCol === 'premium_limit'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
              </th>
              <th style={{ width: `${colWidths.ai_models}px` }} className="p-4 border-b border-solid border-line text-muted font-semibold text-xs uppercase tracking-wider relative box-border align-middle">
                <div className="flex items-center justify-between pr-2">
                  <span className="whitespace-normal break-words leading-tight">AI Models</span>
                </div>
                <ColumnResizer colKey="ai_models" isResizing={resizingCol === 'ai_models'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
              </th>
              <th style={{ width: `${colWidths.actions}px` }} className="p-4 border-b border-solid border-line text-muted font-semibold text-xs uppercase tracking-wider relative box-border align-middle">
                <div className="flex items-center justify-between pr-2">
                  <span className="whitespace-normal break-words leading-tight">Actions</span>
                </div>
                <ColumnResizer colKey="actions" isResizing={resizingCol === 'actions'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
              </th>
            </tr>
          </thead>
          <tbody>
            {filteredUsers.map(user => {
              const usagePercent = Math.min(100, Math.round((user.total_tokens / user.token_limit) * 100)) || 0;
              const isDanger = usagePercent >= 90;
              const isWarning = usagePercent >= 75 && usagePercent < 90;
              const selectedModels = user.ai_models || ['gpt-4o-mini'];
              const isDropdownOpen = openDropdownUserId === user.id;

              // Filtered models for dropdown search
              const filteredModels = availableModels.filter(m => 
                m.toLowerCase().includes(modelSearch.toLowerCase())
              );

              return (
                <tr key={user.id} className="border-b border-solid border-line hover:bg-raised/40 transition-colors">
                  <td style={{ width: `${colWidths.employee}px` }} className="p-4 box-border align-top border-b border-solid border-line">
                    <div className="font-semibold text-ink whitespace-normal break-words leading-snug" title={user.name || 'Unknown User'}>{user.name || 'Unknown User'}</div>
                    <div className="text-xs text-muted whitespace-normal break-all leading-snug mt-0.5" title={user.email}>{user.email}</div>
                  </td>
                  <td style={{ width: `${colWidths.role}px` }} className="p-4 box-border border-b border-solid border-line">
                    <span className="px-2 py-0.5 bg-raised border border-solid border-line rounded-md text-xs text-ink capitalize font-medium">
                      {user.role}
                    </span>
                  </td>
                  <td style={{ width: `${colWidths.token_usage}px` }} className="p-4 box-border border-b border-solid border-line">
                    <div className="flex flex-col gap-1.5 w-full tabular-nums">
                      <div className="flex justify-between text-xs">
                        <span className={`font-semibold ${isDanger ? 'text-red-500' : 'text-ink'}`}>{user.total_tokens.toLocaleString()}</span>
                        <span className="text-muted">{usagePercent}%</span>
                      </div>
                      <div className="h-1.5 w-full bg-line rounded-full overflow-hidden">
                        <div
                          className={`h-full rounded-full ${isDanger ? 'bg-red-500' : isWarning ? 'bg-amber-500' : 'bg-accent'}`}
                          style={{ width: `${usagePercent}%` }}
                        />
                      </div>
                    </div>
                  </td>
                  <td style={{ width: `${colWidths.token_limit}px` }} className="p-4 box-border border-b border-solid border-line tabular-nums">
                    {editingLimit === user.id ? (
                      <input 
                        type="number" 
                        value={newLimitValue} 
                        onChange={(e) => setNewLimitValue(e.target.value)}
                        className="crm-saas-input w-20 px-2 py-1.5 text-xs border-accent tabular-nums"
                      />
                    ) : (
                      <span className="font-semibold text-ink">{user.token_limit.toLocaleString()}</span>
                    )}
                  </td>
                  <td style={{ width: `${colWidths.premium_limit}px` }} className="p-4 box-border border-b border-solid border-line tabular-nums">
                    {editingLimit === user.id ? (
                      <input 
                        type="number" 
                        value={newPremiumLimitValue} 
                        onChange={(e) => setNewPremiumLimitValue(e.target.value)}
                        placeholder="Premium limit"
                        className="crm-saas-input w-20 px-2 py-1.5 text-xs border-accent tabular-nums"
                      />
                    ) : (
                      <span className="font-semibold text-violet-600 dark:text-violet-400">{user.premium_limit ? user.premium_limit.toLocaleString() : 'N/A'}</span>
                    )}
                  </td>
                  
                  {/* Multi-Select Dropdown Column */}
                  <td style={{ width: `${colWidths.ai_models}px` }} className="p-4 relative box-border border-b border-solid border-line">
                    <button
                      ref={isDropdownOpen ? dropdownTriggerRef : null}
                      type="button"
                      aria-label={`Select AI models for ${user.name || 'user'}`}
                      aria-expanded={isDropdownOpen}
                      aria-haspopup="dialog"
                      onClick={(event) => toggleModelDropdown(event, user.id)}
                      className={`w-full px-3 py-1.5 rounded-lg border border-solid bg-surface cursor-pointer flex items-center justify-between gap-2 min-w-[200px] max-w-[240px] transition ${
                        isDropdownOpen
                          ? 'border-accent ring-2 ring-indigo-500/20'
                          : 'border-line hover:border-line-strong'
                      }`}
                    >
                      <div className="flex flex-wrap gap-1 overflow-hidden max-h-[28px]">
                        {selectedModels.length === 0 && <span className="text-xs text-muted">Select Models...</span>}
                        {selectedModels.slice(0, 2).map(m => (
                          <span key={m} className="text-[11.5px] bg-indigo-500/12 text-indigo-700 dark:text-indigo-300 px-1.5 py-0.5 rounded font-semibold whitespace-nowrap">
                            {m}
                          </span>
                        ))}
                        {selectedModels.length > 2 && (
                          <span className="text-[11.5px] bg-raised text-muted px-1.5 py-0.5 rounded font-semibold tabular-nums">
                            +{selectedModels.length - 2} more
                          </span>
                        )}
                      </div>
                      <ChevronDown size={16} className={`text-muted shrink-0 transition-transform duration-200 ${isDropdownOpen ? 'rotate-180' : ''}`} />
                    </button>

                    {/* Popover Dropdown Menu */}
                    {isDropdownOpen && dropdownPosition && typeof document !== 'undefined' && createPortal(
                      <div 
                        ref={dropdownRef}
                        role="dialog"
                        aria-label={`AI models for ${user.name || 'user'}`}
                        className="crm-saas-modal fixed overflow-y-auto box-border z-[9999] p-3 flex flex-col gap-2.5"
                        style={{ ...dropdownPosition }}
                      >
                        {/* Search Header */}
                        <div className="relative flex items-center">
                          <Search size={14} className="absolute left-2.5 text-muted pointer-events-none" />
                          <input 
                            type="text" 
                            placeholder="Search AI models..." 
                            value={modelSearch} 
                            onChange={(e) => setModelSearch(e.target.value)}
                            className="crm-saas-input w-full py-1.5 pr-2 pl-8 text-xs bg-canvas"
                          />
                        </div>

                        {/* Quick Selection Actions */}
                        <div className="flex justify-between items-center text-xs px-0.5 tabular-nums">
                          <span className="text-muted font-medium">
                            {selectedModels.length} of {availableModels.length} selected
                          </span>
                          <div className="flex gap-2">
                            <button 
                              type="button"
                              onClick={() => handleModelChange(user.id, [...availableModels])}
                              className="border-0 bg-transparent text-indigo-600 dark:text-indigo-400 cursor-pointer font-semibold p-0"
                            >
                              Select All
                            </button>
                            <button 
                              type="button"
                              onClick={() => handleModelChange(user.id, ['gpt-4o-mini'])}
                              className="border-0 bg-transparent text-red-500 cursor-pointer font-semibold p-0"
                            >
                              Reset
                            </button>
                          </div>
                        </div>

                        {/* Scrollable Model Checkbox List */}
                        <div className="max-h-[180px] overflow-y-auto border border-solid border-line rounded-lg p-1 bg-canvas flex flex-col gap-0.5">
                          {filteredModels.map(model => {
                            const checked = selectedModels.includes(model);
                            return (
                              <label key={model} className={`flex items-center gap-2 px-2 py-1.5 rounded-md cursor-pointer text-xs transition-colors ${
                                checked
                                  ? 'bg-indigo-500/12 text-indigo-700 dark:text-indigo-300 font-semibold'
                                  : 'bg-transparent text-ink font-normal hover:bg-raised'
                              }`}>
                                <input 
                                  type="checkbox" 
                                  checked={checked}
                                  onChange={(e) => {
                                    let newModels;
                                    if (e.target.checked) {
                                      newModels = [...selectedModels, model];
                                    } else {
                                      newModels = selectedModels.filter(m => m !== model);
                                    }
                                    if (newModels.length === 0) newModels = ['gpt-4o-mini'];
                                    handleModelChange(user.id, newModels);
                                  }}
                                  className="cursor-pointer accent-indigo-600"
                                />
                                {model}
                              </label>
                            );
                          })}
                          {filteredModels.length === 0 && (
                            <div className="p-2 text-xs text-muted text-center">
                              No matching models found.
                            </div>
                          )}
                        </div>

                        {/* Add Custom Model Field */}
                        <div className="flex gap-1.5 border-t border-solid border-line pt-2">
                          <input 
                            type="text" 
                            placeholder="+ Add model name (e.g. gpt-4.1)"
                            value={customModelInput}
                            onChange={(e) => setCustomModelInput(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') handleAddCustomModel(user.id, selectedModels);
                            }}
                            className="crm-saas-input flex-1 px-2 py-1.5 text-xs"
                          />
                          <button 
                            type="button"
                            onClick={() => handleAddCustomModel(user.id, selectedModels)}
                            className="crm-saas-btn-primary px-2.5 py-1.5 text-xs cursor-pointer flex items-center gap-1 shrink-0"
                          >
                            <Plus size={12} /> Add
                          </button>
                        </div>
                      </div>, document.body
                    )}
                  </td>

                  <td style={{ width: `${colWidths.actions}px` }} className="p-4 box-border border-b border-solid border-line">
                    {editingLimit === user.id ? (
                      <div className="flex items-center gap-2">
                        <button 
                          type="button"
                          onClick={() => handleSaveLimit(user.id)}
                          disabled={saving}
                          className="crm-saas-btn-primary px-2.5 py-1.5 cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed flex items-center justify-center"
                        >
                          <CheckCircle2 size={16} />
                        </button>
                        <button 
                          type="button"
                          onClick={() => { setEditingLimit(null); setNewLimitValue(""); setNewPremiumLimitValue(""); }}
                          disabled={saving}
                          className="bg-red-500 hover:bg-red-600 text-white border-0 rounded-lg px-2.5 py-1.5 cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed flex items-center justify-center transition"
                        >
                          <X size={16} />
                        </button>
                      </div>
                    ) : (
                      <button 
                        type="button"
                        onClick={() => { setEditingLimit(user.id); setNewLimitValue(user.token_limit.toString()); setNewPremiumLimitValue(user.premium_limit ? user.premium_limit.toString() : "10000"); }}
                        className="bg-transparent text-muted hover:text-ink border-0 cursor-pointer flex items-center gap-1 text-xs font-medium p-1 rounded transition"
                      >
                        <Edit2 size={14} /> Edit Limits
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
            {filteredUsers.length === 0 && (
              <tr>
                <td colSpan="7" className="p-10 text-center text-muted text-sm">
                  {userSearchQuery ? `No users found matching "${userSearchQuery}"` : "No users found."}
                </td>
              </tr>
            )}
          </tbody>
        </table></MobileTableView>
      </div>
      </div>

      <div id="ai-admin-billing-panel" role="tabpanel" aria-labelledby="ai-admin-billing-tab" hidden={activeSection !== 'billing' || !visibleTabs.some(vt => vt.id === 'billing')}>
        <div className="crm-saas-card p-5">
          <div className="flex justify-between items-start flex-wrap gap-4 mb-5">
            <div>
              <h3 className="m-0 text-lg font-bold text-ink">API Usage & Billing</h3>
              <p className="mt-1.5 mb-0 text-muted text-sm">
                Provider reported spend for connected workspace accounts. This is usage cost, not wallet balance.
              </p>
            </div>
            <button type="button" onClick={loadBilling} disabled={billingLoading} className="crm-saas-btn-secondary inline-flex items-center gap-1.5 px-3 py-2 text-sm cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed">
              {billingLoading ? <Loader2 size={16} className="animate-spin" /> : <RefreshCw size={16} />}
              Refresh
            </button>
          </div>

          {billingLoading && !billing && <div role="status" className="text-muted py-4 text-sm">Loading provider billing reports…</div>}
          {billing && !billing.success && <div role="alert" className="text-red-700 dark:text-red-400 bg-red-500/12 border border-solid border-red-500/30 p-3.5 rounded-xl text-sm">{billing.error}</div>}
          {billing?.success && (
            <>
              <div className="px-3.5 py-2.5 rounded-xl bg-raised border border-solid border-line text-muted text-xs mb-4">
                Provider billing month to date: <strong className="text-ink">{billing.periodLabel}</strong>. Daily billing buckets begin at 05:30 IST. Reports can arrive with a delay.
              </div>
              {Object.keys(billing.providers || {}).length === 0 ? (
                <div className="border border-dashed border-line rounded-xl p-5 text-muted text-sm bg-canvas">
                  No workspace API key is saved. Add a provider in AI Model Setup to see its billing setup and usage here.
                </div>
              ) : (
                <div className="grid grid-cols-[repeat(auto-fit,minmax(300px,1fr))] gap-4">
                  {AI_PROVIDERS.filter(provider => billing.providers?.[provider.id]).map(provider => {
                    const report = billing.providers[provider.id];
                    return (
                      <section key={provider.id} aria-label={`${provider.label} billing`} className="crm-saas-card p-4">
                        <div className="flex justify-between items-center gap-2 mb-3">
                          <strong className="text-ink text-sm">{provider.label}</strong>
                          <span className={`text-xs font-bold px-2 py-0.5 rounded-full border border-solid ${
                            report.status === 'ready'
                              ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-400 border-emerald-500/30'
                              : 'bg-amber-500/12 text-amber-700 dark:text-amber-400 border-amber-500/30'
                          }`}>
                            {report.status === 'ready' ? 'Billing connected' : report.status === 'error' ? 'Report unavailable' : 'Setup needed'}
                          </span>
                        </div>
                        {report.status === 'ready' ? (
                          <>
                            <div className="grid grid-cols-2 gap-2.5">
                              <div className="p-3 bg-raised border border-solid border-line rounded-xl">
                                <div className="text-muted text-xs">Latest available day</div>
                                <div className="text-ink font-bold text-lg mt-1 tabular-nums">
                                  {report.latestDay ? USD_FORMAT.format(report.latestDay.amount) : 'No report yet'}
                                </div>
                              </div>
                              <div className="p-3 bg-raised border border-solid border-line rounded-xl">
                                <div className="text-muted text-xs">Month to date</div>
                                <div className="text-ink font-bold text-lg mt-1 tabular-nums">
                                  {report.monthAmount === null ? 'No report yet' : USD_FORMAT.format(report.monthAmount)}
                                </div>
                              </div>
                            </div>
                            {report.latestDay && <div className="text-muted text-xs mt-2">Latest day: {report.latestDay.label}</div>}
                            {report.daily?.length > 0 && (
                              <div className="mt-3.5">
                                <div className="text-ink font-semibold text-xs mb-1.5">Daily spend</div>
                                <div className="max-h-[230px] overflow-y-auto grid gap-1.5">
                                  {report.daily.map(day => (
                                    <div key={day.start} className="flex justify-between gap-2 px-2.5 py-1.5 bg-raised rounded-lg text-xs tabular-nums">
                                      <span className="text-muted">{day.label}</span>
                                      <strong className="text-ink whitespace-nowrap">{USD_FORMAT.format(day.amount)}</strong>
                                    </div>
                                  ))}
                                </div>
                              </div>
                            )}
                            {provider.id === 'claude' && <p className="text-muted text-xs mt-2.5 mb-0">Claude Cost API excludes Priority Tier charges.</p>}
                          </>
                        ) : (
                          <div className="p-3 rounded-xl bg-raised text-muted text-xs">{report.message}</div>
                        )}
                      </section>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </div>
      </div>

    </div>
  );
}

