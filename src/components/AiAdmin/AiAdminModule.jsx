import MobileTableView, { TableViewToggle, useTableViewPreference } from '@/components/common/MobileTableView';
import DateRangePicker, { computeDateRange } from '@/components/common/DateRangePicker';
import StandardTablePagination from '@/components/common/StandardTablePagination';
import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { usePathname } from 'next/navigation';
import { Bot, Save, Users, Zap, AlertTriangle, CheckCircle2, Edit2, X, FileText, Trash2, Loader2, ChevronDown, Search, Plus, Sparkles, Check, Key, Eye, EyeOff, ShieldCheck, RefreshCw, BarChart3, Shield, Building2, Mic, Volume2, Globe, Wallet, ExternalLink, Settings2 } from 'lucide-react';
import { PremiumProgressLoader } from '../PremiumProgressLoader';
import { useTableColumnResize, ColumnResizer } from '@/utils/tableColumnResize';
import { getTenantAiConfig, saveTenantAiConfig, testAiProviderKey, testVoiceProviderConfig, listPlivoKoyalVoices } from '@/app/actions/aiConfig';
import { getAiBillingSummary, saveAiBillingSettings } from '@/app/actions/aiBilling';
import { filterVisibleSubTabs, getSubItemPermissions } from '@/utils/permissionUtils';
import {
  aiCacheKeys,
  readAiCache,
  writeAiCache,
  sanitizeBillingSnapshotForCache,
} from '@/utils/aiWorkspaceLocalDb';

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
const NUM_FORMAT = new Intl.NumberFormat('en-IN');
const BILLING_PRESET_OPTIONS = [
  { id: 'today', label: 'Today' },
  { id: 'yesterday', label: 'Yesterday' },
  { id: '7d', label: 'Last 7 Days' },
  { id: '14d', label: 'Last 14 Days' },
  { id: '30d', label: 'Last 30 Days' },
  { id: 'this_week', label: 'This Week' },
  { id: 'last_week', label: 'Last Week' },
  { id: 'this_month', label: 'This Month' },
  { id: 'last_month', label: 'Last Month' }
];
const fmtIstYmdLocal = (date) => {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(date);
  } catch {
    return date.toISOString().split('T')[0];
  }
};
const resolveBillingDateRange = (preset, customStart = '', customEnd = '') => {
  if (preset === '7d' || preset === '14d' || preset === '30d') {
    const days = preset === '7d' ? 6 : preset === '14d' ? 13 : 29;
    const now = new Date();
    const start = new Date(now.getTime() - days * 24 * 60 * 60 * 1000);
    const s = fmtIstYmdLocal(start);
    const e = fmtIstYmdLocal(now);
    const label = preset === '7d' ? 'Last 7 Days' : preset === '14d' ? 'Last 14 Days' : 'Last 30 Days';
    return { startDate: s, endDate: e, label, fullLabel: `${label} (${s} → ${e})` };
  }
  return computeDateRange(preset, customStart, customEnd);
};
const formatDurationShort = (seconds) => {
  const s = Math.max(0, Math.round(Number(seconds) || 0));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return rem ? `${m}m ${rem}s` : `${m}m`;
};
const toIstInputDatetime = (iso) => {
  try {
    const d = iso ? new Date(iso) : new Date();
    if (!Number.isFinite(d.getTime())) return '';
    const pad = n => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  } catch {
    return '';
  }
};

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

  const sectionFromPath = (p) => (p === '/aiadmin/users' ? 'users' : p === '/aiadmin/billing' ? 'billing' : 'models');
  const [currentSection, setCurrentSection] = useState(() => {
    const isAllowed = (s) => visibleTabs.some(vt => vt.id === s);
    const candidate = sectionFromPath(sectionPath);
    return isAllowed(candidate) ? candidate : (visibleTabs[0]?.id || 'users');
  });
  const lastSectionPathRef = useRef(sectionPath);

  // Sync only when the URL pathname genuinely changes (prevents snap-back on pushState tab switches).
  useEffect(() => {
    if (sectionPath === lastSectionPathRef.current) return;
    lastSectionPathRef.current = sectionPath;
    if (!sectionPath || !sectionPath.startsWith('/aiadmin')) return;
    const candidate = sectionFromPath(sectionPath);
    if (visibleTabs.some(vt => vt.id === candidate)) {
      setCurrentSection(candidate);
    }
  }, [sectionPath, visibleTabs]);

  // Keep back/forward navigation working with zero lag.
  useEffect(() => {
    const onPopState = () => {
      const p = window.location.pathname.toLowerCase().replace(/\/$/, '');
      if (!p.startsWith('/aiadmin')) return;
      lastSectionPathRef.current = p;
      const candidate = sectionFromPath(p);
      if (visibleTabs.some(vt => vt.id === candidate)) {
        setCurrentSection(candidate);
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [visibleTabs]);

  // Fallback only if permissions change and hide the active tab.
  useEffect(() => {
    if (visibleTabs.length > 0 && !visibleTabs.some(vt => vt.id === currentSection)) {
      setCurrentSection(visibleTabs[0].id);
    }
  }, [visibleTabs, currentSection]);

  const activeSection = visibleTabs.some(vt => vt.id === currentSection) ? currentSection : (visibleTabs[0]?.id || 'users');
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(false);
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
  const [billingRange, setBillingRange] = useState(() => {
    const initial = resolveBillingDateRange('this_month');
    return { preset: 'this_month', startDate: initial.startDate, endDate: initial.endDate };
  });
  const [billingSearch, setBillingSearch] = useState('');
  const [showBillingSetup, setShowBillingSetup] = useState(false);
  const [showAdminKeyInput, setShowAdminKeyInput] = useState(false);
  const [billingSaving, setBillingSaving] = useState(false);
  const [billingSaveMsg, setBillingSaveMsg] = useState(null);
  const [billingForm, setBillingForm] = useState({
    openaiAdminKey: '',
    openAiApiKeyId: '',
    startingBalanceUsd: '',
    lowBalanceThresholdUsd: '5',
    asOfLocal: ''
  });
  const billingRequestId = useRef(0);

  // Dynamic AI Models State
  const [availableModels, setAvailableModels] = useState([]);
  const [liveSynced, setLiveSynced] = useState(false);
  const [openDropdownUserId, setOpenDropdownUserId] = useState(null);
  const [dropdownPosition, setDropdownPosition] = useState(null);
  const [modelSearch, setModelSearch] = useState("");
  const [userSearchQuery, setUserSearchQuery] = useState("");
  const [usersPage, setUsersPage] = useState(1);
  const [usersPageSize, setUsersPageSize] = useState(25);
  const [usersView, setUsersView] = useTableViewPreference('AiAdmin/AiAdminModule-1');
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
  const loadedScopeRef = useRef({ key: '', users: false, models: false, config: false, billingKey: '' });
  const workspaceKey = `${tenantId || ''}::${userCompany || ''}`;

  // Reset lazy-load flags when switching workspace/tenant.
  useEffect(() => {
    if (loadedScopeRef.current.key !== workspaceKey) {
      loadedScopeRef.current = { key: workspaceKey, users: false, models: false, config: false, billingKey: '' };
    }
  }, [workspaceKey]);

  // Lazy per-tab loading (instant 0ms return on already-loaded tabs; dead fetchDocuments removed).
  useEffect(() => {
    if (activeSection === 'users') {
      if (!loadedScopeRef.current.users) {
        loadedScopeRef.current.users = true;
        fetchUsers();
      }
      if (!loadedScopeRef.current.models) {
        loadedScopeRef.current.models = true;
        fetchModels();
      }
    } else if (activeSection === 'models') {
      if (!loadedScopeRef.current.config) {
        loadedScopeRef.current.config = true;
        loadAiConfig();
      }
      if (!loadedScopeRef.current.models) {
        loadedScopeRef.current.models = true;
        fetchModels();
      }
    }
  }, [activeSection, workspaceKey]);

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

  const loadBilling = useCallback(async (overrideRange, { force = false } = {}) => {
    const activeRange = overrideRange || billingRange;
    const payload = activeRange?.preset === 'custom'
      ? { preset: 'custom', startDate: activeRange.startDate, endDate: activeRange.endDate }
      : (activeRange?.preset || 'this_month');
    const rangeKeyStr = typeof payload === 'string' ? payload : `${payload.preset}:${payload.startDate}:${payload.endDate}`;
    const rangeCacheKey = `${workspaceKey}::${rangeKeyStr}`;
    if (!force && loadedScopeRef.current.billingKey === rangeCacheKey && billing?.success) {
      return;
    }
    const idbKey = aiCacheKeys().adminBilling(workspaceKey, rangeKeyStr);
    let paintedFromCache = false;
    if (!force) {
      try {
        const cached = await readAiCache(idbKey);
        if (cached?.data?.success) {
          paintedFromCache = true;
          setBilling(cached.data);
          if (cached.data.wallet) {
            setBillingForm({
              openaiAdminKey: cached.data.wallet.hasWorkspaceAdminKey ? cached.data.wallet.maskedAdminKey : '',
              openAiApiKeyId: cached.data.wallet.openAiApiKeyId || '',
              startingBalanceUsd: cached.data.wallet.startingBalanceUsd !== null && cached.data.wallet.startingBalanceUsd !== undefined ? String(cached.data.wallet.startingBalanceUsd) : '',
              lowBalanceThresholdUsd: cached.data.wallet.lowBalanceThresholdUsd !== null && cached.data.wallet.lowBalanceThresholdUsd !== undefined ? String(cached.data.wallet.lowBalanceThresholdUsd) : '5',
              asOfLocal: cached.data.wallet.asOfIso ? toIstInputDatetime(cached.data.wallet.asOfIso) : toIstInputDatetime(null)
            });
          }
        }
      } catch {}
    }
    const requestId = ++billingRequestId.current;
    if (!paintedFromCache) setBillingLoading(true);
    try {
      const result = await getAiBillingSummary(tenantId || userCompany, payload);
      if (requestId === billingRequestId.current) {
        setBilling(result);
        if (result?.success) {
          loadedScopeRef.current.billingKey = rangeCacheKey;
          writeAiCache(idbKey, sanitizeBillingSnapshotForCache(result)).catch(() => {});
        }
        if (result?.success && result.wallet) {
          setBillingForm({
            openaiAdminKey: result.wallet.hasWorkspaceAdminKey ? result.wallet.maskedAdminKey : '',
            openAiApiKeyId: result.wallet.openAiApiKeyId || '',
            startingBalanceUsd: result.wallet.startingBalanceUsd !== null && result.wallet.startingBalanceUsd !== undefined ? String(result.wallet.startingBalanceUsd) : '',
            lowBalanceThresholdUsd: result.wallet.lowBalanceThresholdUsd !== null && result.wallet.lowBalanceThresholdUsd !== undefined ? String(result.wallet.lowBalanceThresholdUsd) : '5',
            asOfLocal: result.wallet.asOfIso ? toIstInputDatetime(result.wallet.asOfIso) : toIstInputDatetime(null)
          });
        }
      }
    } catch {
      if (requestId === billingRequestId.current && !paintedFromCache) {
        setBilling({ success: false, error: 'Billing data unavailable. Try again later.' });
      }
    } finally {
      if (requestId === billingRequestId.current) setBillingLoading(false);
    }
  }, [tenantId, userCompany, billingRange, workspaceKey, billing?.success]);

  const handleSaveBillingSettings = async (extra = {}) => {
    setBillingSaving(true);
    setBillingSaveMsg(null);
    try {
      let asOfIso;
      if (billingForm.asOfLocal) {
        const parsed = Date.parse(billingForm.asOfLocal);
        if (Number.isFinite(parsed)) asOfIso = new Date(parsed).toISOString();
      }
      const res = await saveAiBillingSettings(tenantId || userCompany, {
        openaiAdminKey: billingForm.openaiAdminKey,
        openAiApiKeyId: billingForm.openAiApiKeyId,
        startingBalanceUsd: billingForm.startingBalanceUsd,
        lowBalanceThresholdUsd: billingForm.lowBalanceThresholdUsd,
        asOfIso,
        ...extra
      });
      if (res?.success) {
        setBillingSaveMsg({ type: 'success', text: res.message || 'Saved successfully.' });
        loadedScopeRef.current.billingKey = '';
        await loadBilling(billingRange, { force: true });
      } else {
        setBillingSaveMsg({ type: 'error', text: res?.error || 'Could not save billing settings.' });
      }
    } catch {
      setBillingSaveMsg({ type: 'error', text: 'Could not save billing settings.' });
    } finally {
      setBillingSaving(false);
    }
  };

  useEffect(() => {
    if (activeSection === 'billing') {
      loadBilling(billingRange);
    }
    return () => { billingRequestId.current += 1; };
  }, [activeSection, billingRange, loadBilling]);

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
    const modelsCacheKey = aiCacheKeys().adminModels(workspaceKey);
    try {
      const cached = await readAiCache(modelsCacheKey);
      if (Array.isArray(cached?.data?.models) && cached.data.models.length > 0) {
        setAvailableModels(cached.data.models);
        setLiveSynced(Boolean(cached.data.liveSynced));
      }
    } catch {}
    try {
      const res = await fetch('/api/ai/models');
      if (res.ok) {
        const data = await res.json();
        const models = data.models || [];
        const synced = !!data.liveSynced;
        setAvailableModels(models);
        setLiveSynced(synced);
        writeAiCache(modelsCacheKey, { models, liveSynced: synced }).catch(() => {});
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
    const usersCacheKey = aiCacheKeys().adminUsers(workspaceKey);
    let paintedFromCache = false;
    try {
      const cached = await readAiCache(usersCacheKey);
      if (Array.isArray(cached?.data)) {
        paintedFromCache = true;
        setUsers(cached.data);
        setLoading(false);
      }
    } catch {}
    if (!paintedFromCache) setLoading(true);
    try {
      const q = new URLSearchParams();
      if (userCompany) q.set('company', userCompany);
      if (tenantId) q.set('tenantId', tenantId);
      const res = await fetch(`/api/ai/admin${q.toString() ? `?${q.toString()}` : ''}`, { cache: 'no-store' });
      if (res.ok) {
        const data = await res.json();
        const list = data.users || [];
        setUsers(list);
        writeAiCache(usersCacheKey, list).catch(() => {});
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

  const effectiveUsersPageSize = usersPageSize === 'all' || Number(usersPageSize) <= 0 ? filteredUsers.length || 1 : Number(usersPageSize);
  const totalUsersPages = Math.max(1, Math.ceil(filteredUsers.length / effectiveUsersPageSize));
  const safeUsersPage = Math.min(usersPage, totalUsersPages);
  const paginatedUsers = usersPageSize === 'all' || Number(usersPageSize) <= 0
    ? filteredUsers
    : filteredUsers.slice((safeUsersPage - 1) * effectiveUsersPageSize, safeUsersPage * effectiveUsersPageSize);

  const switchSection = (section) => {
    if (!visibleTabs.some(vt => vt.id === section)) return;
    setOpenDropdownUserId(null);
    setCurrentSection(section);
    const route = `/aiadmin/${section}`;
    lastSectionPathRef.current = route;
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

  if (loading && activeSection === 'users') {
    return <PremiumProgressLoader message="Loading AI Stats" active={loading} />;
  }

  return (
    <div className="w-full">
      <div className="mb-4 md:mb-6 flex items-center justify-between flex-wrap gap-2.5 md:gap-4">
        <div className="flex items-center gap-2.5 md:gap-3.5 min-w-0">
          <div className="w-10 h-10 md:w-12 md:h-12 rounded-xl bg-accent flex items-center justify-center text-white shadow-xs shrink-0">
            <Bot size={22} />
          </div>
          <div className="min-w-0">
            <h2 className="text-ink text-base md:text-xl font-bold m-0 truncate">AI Admin Dashboard</h2>
            <div className="flex items-center gap-2 md:gap-2.5 mt-1 flex-wrap">
              <p className="hidden md:block text-muted m-0 text-sm">Monitor and manage AI token usage, model access &amp; API keys</p>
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

      <div role="tablist" aria-label="AI admin sections" onKeyDown={handleSectionKeyDown} className="flex flex-nowrap items-center gap-1.5 mb-4 md:mb-5 border-0 border-b border-solid border-line overflow-x-auto whitespace-nowrap no-scrollbar md:flex-wrap">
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
              className={`inline-flex items-center gap-1.5 md:gap-2 px-3 py-2 md:px-4 md:py-2.5 border-0 border-b-[3px] border-solid text-xs md:text-sm cursor-pointer rounded-t-lg whitespace-nowrap transition shrink-0 ${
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
      <div className="crm-saas-card p-3.5 md:p-5 mb-5 md:mb-7">
        {/* Card Header */}
        <div className={`flex justify-between items-center flex-wrap gap-3 ${isConfigExpanded ? 'mb-4 md:mb-5' : 'mb-0'}`}>
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-indigo-500/12 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
              <Key size={20} />
            </div>
            <div>
              <div className="font-bold text-[15px] md:text-base text-ink flex items-center gap-2 flex-wrap">
                Available AI Providers
                <span className="text-[11.5px] px-2 py-0.5 rounded-full bg-raised border border-solid border-line text-muted font-medium">
                  Workspace Scoped
                </span>
              </div>
              <div className="hidden md:block text-xs text-muted mt-0.5">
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
              <div className="flex flex-col sm:flex-row sm:flex-wrap gap-2 md:gap-3">
                {AI_PROVIDERS.filter(provider => availableProviderIds.includes(provider.id)).map(p => {
                  const isSelected = aiConfig.active_provider === p.id;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => setAiConfig(prev => ({ ...prev, active_provider: p.id }))}
                      className={`w-full sm:w-auto sm:flex-1 min-w-0 sm:min-w-[200px] px-3 py-2 md:px-3.5 md:py-2.5 rounded-xl cursor-pointer text-left transition ${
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
            <div className="grid grid-cols-1 md:grid-cols-[repeat(auto-fit,minmax(320px,1fr))] gap-3 md:gap-4">
              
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
            <div className="mt-5 md:mt-6 p-3.5 sm:p-5 rounded-xl border border-solid border-line bg-canvas">
              <div className="flex justify-between items-center flex-wrap gap-2.5 md:gap-3 mb-3.5 md:mb-4">
                <div>
                  <div className="font-bold text-[15px] text-ink flex items-center gap-2">
                    <Mic size={17} className="text-blue-600 dark:text-blue-400 shrink-0" /> Real-Time Voice AI Setup (STT, TTS, Plivo Koyal &amp; India Region)
                  </div>
                  <div className="hidden md:block text-xs text-muted mt-1">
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

              <div className="grid grid-cols-1 md:grid-cols-[repeat(auto-fit,minmax(290px,1fr))] gap-3 md:gap-4">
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
      <div className="flex justify-between items-center mb-3 flex-wrap gap-3">
        <div className="relative flex-1 min-w-0 w-full sm:w-auto sm:min-w-[240px] sm:max-w-[380px]">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted z-[5] pointer-events-none" />
          <input 
            type="text" 
            placeholder="Search by name, email, or role..." 
            value={userSearchQuery}
            onChange={(e) => { setUserSearchQuery(e.target.value); setUsersPage(1); }}
            className="search-input-field crm-saas-input w-full py-1.5 pl-9 pr-8 text-xs"
          />
          {userSearchQuery && (
            <button 
              type="button"
              onClick={() => { setUserSearchQuery(''); setUsersPage(1); }}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 bg-transparent border-0 text-muted hover:text-ink cursor-pointer p-0.5 flex items-center"
              title="Clear search"
            >
              <X size={14} />
            </button>
          )}
        </div>
        <div className="flex items-center justify-between sm:justify-end w-full sm:w-auto gap-3 sm:ml-auto">
          <div className="text-xs text-muted font-medium tabular-nums whitespace-nowrap">
            {filteredUsers.length === users.length
              ? `${users.length} users`
              : `Filtered: ${filteredUsers.length} of ${users.length} users`}
          </div>
          <TableViewToggle view={usersView} onChange={setUsersView} />
        </div>
      </div>

      <div className="crm-saas-card overflow-hidden flex flex-col">
        <div className="overflow-auto max-h-[calc(100vh-260px)]">
        <MobileTableView id="AiAdmin/AiAdminModule-1" view={usersView} hideToggle={true}><table className="w-full border-separate border-spacing-0 text-left table-fixed" style={{ width: '100%', minWidth: `${getTotalTableWidth()}px` }}>
          <thead className="bg-raised sticky top-0 z-10">
            <tr>
              <th style={{ width: `${Math.max(220, colWidths.employee)}px` }} className="px-3.5 py-2.5 border-b border-solid border-line bg-raised text-muted font-semibold text-[11px] uppercase tracking-wider relative box-border align-middle">
                <div className="flex items-center justify-between pr-2">
                  <span className="truncate">Employee</span>
                </div>
                <ColumnResizer colKey="employee" isResizing={resizingCol === 'employee'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
              </th>
              <th style={{ width: `${colWidths.role}px` }} className="px-3 py-2.5 border-b border-solid border-line bg-raised text-muted font-semibold text-[11px] uppercase tracking-wider relative box-border align-middle">
                <div className="flex items-center justify-between pr-2">
                  <span className="truncate">Role</span>
                </div>
                <ColumnResizer colKey="role" isResizing={resizingCol === 'role'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
              </th>
              <th style={{ width: `${colWidths.token_usage}px` }} className="px-3.5 py-2.5 border-b border-solid border-line bg-raised text-muted font-semibold text-[11px] uppercase tracking-wider relative box-border align-middle">
                <div className="flex items-center justify-between pr-2">
                  <span className="truncate">Token Usage</span>
                </div>
                <ColumnResizer colKey="token_usage" isResizing={resizingCol === 'token_usage'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
              </th>
              <th style={{ width: `${colWidths.token_limit}px` }} className="px-3.5 py-2.5 border-b border-solid border-line bg-raised text-muted font-semibold text-[11px] uppercase tracking-wider relative box-border align-middle text-right">
                <div className="flex items-center justify-end pr-2">
                  <span className="truncate">Token Limit</span>
                </div>
                <ColumnResizer colKey="token_limit" isResizing={resizingCol === 'token_limit'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
              </th>
              <th style={{ width: `${colWidths.premium_limit}px` }} className="px-3.5 py-2.5 border-b border-solid border-line bg-raised text-muted font-semibold text-[11px] uppercase tracking-wider relative box-border align-middle text-right">
                <div className="flex items-center justify-end pr-2">
                  <span className="truncate">Premium Limit</span>
                </div>
                <ColumnResizer colKey="premium_limit" isResizing={resizingCol === 'premium_limit'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
              </th>
              <th style={{ width: `${colWidths.ai_models}px` }} className="px-3.5 py-2.5 border-b border-solid border-line bg-raised text-muted font-semibold text-[11px] uppercase tracking-wider relative box-border align-middle">
                <div className="flex items-center justify-between pr-2">
                  <span className="truncate">AI Models</span>
                </div>
                <ColumnResizer colKey="ai_models" isResizing={resizingCol === 'ai_models'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
              </th>
              <th style={{ width: `${colWidths.actions}px` }} className="px-3.5 py-2.5 border-b border-solid border-line bg-raised text-muted font-semibold text-[11px] uppercase tracking-wider relative box-border align-middle text-right">
                <div className="flex items-center justify-end pr-2">
                  <span className="truncate">Actions</span>
                </div>
                <ColumnResizer colKey="actions" isResizing={resizingCol === 'actions'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
              </th>
            </tr>
          </thead>
          <tbody>
            {paginatedUsers.map(user => {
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
                <tr key={user.id} className="hover:bg-raised/50 transition-colors">
                  <td style={{ width: `${Math.max(220, colWidths.employee)}px` }} className="px-3.5 py-2.5 box-border align-middle border-b border-solid border-line">
                    <div className="font-semibold text-[13px] text-ink truncate leading-tight" title={user.name || 'Unknown User'}>{user.name || 'Unknown User'}</div>
                    <div className="text-[11px] text-muted truncate leading-tight mt-0.5" title={user.email}>{user.email}</div>
                  </td>
                  <td style={{ width: `${colWidths.role}px` }} className="px-3 py-2.5 box-border align-middle border-b border-solid border-line">
                    <span className="inline-flex px-2 py-0.5 bg-raised border border-solid border-line rounded-md text-[11px] text-ink capitalize font-medium whitespace-nowrap">
                      {user.role}
                    </span>
                  </td>
                  <td style={{ width: `${colWidths.token_usage}px` }} className="px-3.5 py-2.5 box-border align-middle border-b border-solid border-line">
                    <div className="flex flex-col gap-1 w-full tabular-nums">
                      <div className="flex justify-between text-[11px]">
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
                  <td style={{ width: `${colWidths.token_limit}px` }} className="px-3.5 py-2.5 box-border align-middle border-b border-solid border-line tabular-nums text-right">
                    {editingLimit === user.id ? (
                      <input 
                        type="number" 
                        value={newLimitValue} 
                        onChange={(e) => setNewLimitValue(e.target.value)}
                        className="crm-saas-input w-20 px-2 py-1 text-xs border-accent tabular-nums text-right"
                      />
                    ) : (
                      <span className="font-semibold text-[13px] text-ink">{user.token_limit.toLocaleString()}</span>
                    )}
                  </td>
                  <td style={{ width: `${colWidths.premium_limit}px` }} className="px-3.5 py-2.5 box-border align-middle border-b border-solid border-line tabular-nums text-right">
                    {editingLimit === user.id ? (
                      <input 
                        type="number" 
                        value={newPremiumLimitValue} 
                        onChange={(e) => setNewPremiumLimitValue(e.target.value)}
                        placeholder="Premium limit"
                        className="crm-saas-input w-20 px-2 py-1 text-xs border-accent tabular-nums text-right"
                      />
                    ) : (
                      <span className="font-semibold text-[13px] text-violet-600 dark:text-violet-400">{user.premium_limit ? user.premium_limit.toLocaleString() : 'N/A'}</span>
                    )}
                  </td>
                  
                  {/* Multi-Select Dropdown Column */}
                  <td style={{ width: `${colWidths.ai_models}px` }} className="px-3.5 py-2.5 relative box-border align-middle border-b border-solid border-line">
                    <button
                      ref={isDropdownOpen ? dropdownTriggerRef : null}
                      type="button"
                      aria-label={`Select AI models for ${user.name || 'user'}`}
                      aria-expanded={isDropdownOpen}
                      aria-haspopup="dialog"
                      onClick={(event) => toggleModelDropdown(event, user.id)}
                      className={`w-full px-2.5 py-1 rounded-lg border border-solid bg-surface cursor-pointer flex items-center justify-between gap-2 min-w-[160px] transition ${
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

                  <td style={{ width: `${colWidths.actions}px` }} className="px-3.5 py-2.5 box-border align-middle border-b border-solid border-line text-right">
                    {editingLimit === user.id ? (
                      <div className="flex items-center justify-end gap-1.5">
                        <button 
                          type="button"
                          onClick={() => handleSaveLimit(user.id)}
                          disabled={saving}
                          className="crm-saas-btn-primary px-2 py-1 cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed flex items-center justify-center"
                        >
                          <CheckCircle2 size={14} />
                        </button>
                        <button 
                          type="button"
                          onClick={() => { setEditingLimit(null); setNewLimitValue(""); setNewPremiumLimitValue(""); }}
                          disabled={saving}
                          className="bg-red-500 hover:bg-red-600 text-white border-0 rounded-lg px-2 py-1 cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed flex items-center justify-center transition"
                        >
                          <X size={14} />
                        </button>
                      </div>
                    ) : (
                      <button 
                        type="button"
                        onClick={() => { setEditingLimit(user.id); setNewLimitValue(user.token_limit.toString()); setNewPremiumLimitValue(user.premium_limit ? user.premium_limit.toString() : "10000"); }}
                        className="bg-transparent text-muted hover:text-ink border-0 cursor-pointer inline-flex items-center gap-1 text-xs font-medium px-2 py-1 rounded hover:bg-raised transition whitespace-nowrap"
                      >
                        <Edit2 size={13} /> Edit Limits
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
        {filteredUsers.length > 0 && (
          <StandardTablePagination
            currentPage={safeUsersPage}
            totalRecords={filteredUsers.length}
            pageSize={usersPageSize}
            onPageChange={setUsersPage}
            onPageSizeChange={(nextSize) => { setUsersPageSize(nextSize); setUsersPage(1); }}
          />
        )}
      </div>
      </div>

      <div id="ai-admin-billing-panel" role="tabpanel" aria-labelledby="ai-admin-billing-tab" hidden={activeSection !== 'billing' || !visibleTabs.some(vt => vt.id === 'billing')}>
        <div className="crm-saas-card p-3.5 md:p-5 space-y-4 md:space-y-5">
          {/* Header & Controls */}
          <div className="flex justify-between items-start flex-wrap gap-3 md:gap-4">
            <div>
              <h3 className="m-0 text-base md:text-lg font-bold text-ink">API Usage & Billing</h3>
              <p className="hidden md:block mt-1 mb-0 text-muted text-sm">
                OpenAI exact spend &amp; usage (via Read-only Admin Key), estimated prepaid wallet tracker, and live CRM Chat/Voice consumption.
              </p>
            </div>
            <div className="flex items-center flex-wrap gap-2 w-full sm:w-auto">
              <div className="relative w-full sm:w-auto min-w-0 sm:min-w-[230px]">
                <Search size={14} className="text-muted pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={billingSearch}
                  onChange={e => setBillingSearch(e.target.value)}
                  placeholder="Search user, model, date…"
                  aria-label="Search billing usage"
                  className="w-full pl-8 pr-7 py-1.5 rounded-lg border border-solid border-line-strong bg-surface text-ink text-xs focus:outline-none focus:border-accent"
                />
                {billingSearch && (
                  <button
                    type="button"
                    onClick={() => setBillingSearch('')}
                    aria-label="Clear billing search"
                    className="absolute right-2 top-1/2 -translate-y-1/2 bg-transparent border-none text-muted hover:text-ink cursor-pointer p-0.5"
                  >
                    <X size={13} />
                  </button>
                )}
              </div>
              <DateRangePicker
                preset={billingRange.preset}
                startDate={billingRange.startDate}
                endDate={billingRange.endDate}
                presetOptions={BILLING_PRESET_OPTIONS}
                rangeResolver={resolveBillingDateRange}
                title="Select Billing Date Range"
                onChange={({ preset, startDate, endDate }) => setBillingRange({ preset, startDate, endDate })}
              />
              <button
                type="button"
                onClick={() => { setShowBillingSetup(prev => !prev); setBillingSaveMsg(null); }}
                className="crm-saas-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold cursor-pointer"
              >
                <Settings2 size={14} />
                {showBillingSetup ? 'Hide Setup' : 'Billing & Wallet Setup'}
              </button>
              <button
                type="button"
                onClick={() => loadBilling(billingRange, { force: true })}
                disabled={billingLoading}
                className="crm-saas-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
              >
                {billingLoading ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}
                Refresh
              </button>
            </div>
          </div>

          {/* Collapsible Billing & Wallet Setup Drawer */}
          {showBillingSetup && (
            <div className="p-4 rounded-xl border border-solid border-line bg-raised space-y-4">
              <div className="flex items-start justify-between flex-wrap gap-2">
                <div>
                  <div className="text-sm font-bold text-ink flex items-center gap-1.5">
                    <Key size={15} />
                    Workspace Billing &amp; Wallet Setup
                  </div>
                  <p className="hidden md:block text-xs text-muted mt-1 mb-0">
                    Each workspace configures its own Read-only OpenAI Admin Key (<code className="text-[11px]">sk-admin-…</code>) and manual wallet snapshot. Secrets are never returned to the browser.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <a
                    href="https://platform.openai.com/settings/organization/admin-keys"
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-xs font-semibold text-accent hover:underline"
                  >
                    Create Admin Key <ExternalLink size={12} />
                  </a>
                  <a
                    href="https://platform.openai.com/settings/organization/billing"
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-xs font-semibold text-accent hover:underline"
                  >
                    OpenAI Wallet <ExternalLink size={12} />
                  </a>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                <label className="block space-y-1">
                  <span className="text-xs font-semibold text-ink">
                    OpenAI Admin Key <span className="text-muted font-normal">(sk-admin-…, Read-only)</span>
                  </span>
                  <div className="relative">
                    <input
                      type={showAdminKeyInput ? 'text' : 'password'}
                      value={billingForm.openaiAdminKey}
                      onChange={e => setBillingForm(prev => ({ ...prev, openaiAdminKey: e.target.value }))}
                      placeholder={billing?.wallet?.hasEnvAdminKey ? `Using server env (${billing.wallet.maskedAdminKey})` : 'sk-admin-...'}
                      className="w-full px-3 py-2 pr-9 rounded-lg border border-solid border-line bg-canvas text-ink text-xs focus:outline-none focus:border-accent"
                    />
                    <button
                      type="button"
                      onClick={() => setShowAdminKeyInput(s => !s)}
                      aria-label={showAdminKeyInput ? 'Hide admin key' : 'Show admin key'}
                      className="absolute right-2 top-1/2 -translate-y-1/2 bg-transparent border-none text-muted cursor-pointer p-0.5"
                    >
                      {showAdminKeyInput ? <EyeOff size={14} /> : <Eye size={14} />}
                    </button>
                  </div>
                </label>

                <label className="block space-y-1">
                  <span className="text-xs font-semibold text-ink">
                    OpenAI API Key ID <span className="text-muted font-normal">(optional filter)</span>
                  </span>
                  <input
                    type="text"
                    value={billingForm.openAiApiKeyId}
                    onChange={e => setBillingForm(prev => ({ ...prev, openAiApiKeyId: e.target.value }))}
                    placeholder="key_... (leave blank for full org)"
                    className="w-full px-3 py-2 rounded-lg border border-solid border-line bg-canvas text-ink text-xs focus:outline-none focus:border-accent"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-xs font-semibold text-ink">
                    Wallet Balance Snapshot <span className="text-muted font-normal">(USD)</span>
                  </span>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={billingForm.startingBalanceUsd}
                    onChange={e => setBillingForm(prev => ({ ...prev, startingBalanceUsd: e.target.value }))}
                    placeholder="e.g. 1.11 or 25.00"
                    className="w-full px-3 py-2 rounded-lg border border-solid border-line bg-canvas text-ink text-xs focus:outline-none focus:border-accent"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-xs font-semibold text-ink">Balance Checked On</span>
                  <input
                    type="datetime-local"
                    value={billingForm.asOfLocal}
                    onChange={e => setBillingForm(prev => ({ ...prev, asOfLocal: e.target.value }))}
                    className="w-full px-3 py-2 rounded-lg border border-solid border-line bg-canvas text-ink text-xs focus:outline-none focus:border-accent"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-xs font-semibold text-ink">
                    Low Balance Alert <span className="text-muted font-normal">(USD)</span>
                  </span>
                  <input
                    type="number"
                    step="0.5"
                    min="0"
                    value={billingForm.lowBalanceThresholdUsd}
                    onChange={e => setBillingForm(prev => ({ ...prev, lowBalanceThresholdUsd: e.target.value }))}
                    placeholder="5"
                    className="w-full px-3 py-2 rounded-lg border border-solid border-line bg-canvas text-ink text-xs focus:outline-none focus:border-accent"
                  />
                </label>
              </div>

              {billingSaveMsg && (
                <div className={`text-xs px-3 py-2 rounded-lg border border-solid ${
                  billingSaveMsg.type === 'success'
                    ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-400 border-emerald-500/30'
                    : 'bg-red-500/12 text-red-700 dark:text-red-400 border-red-500/30'
                }`}>
                  {billingSaveMsg.text}
                </div>
              )}

              <div className="flex items-center justify-between flex-wrap gap-2">
                <span className="text-[11px] text-muted">
                  OpenAI does not expose live prepaid wallet balance via API. Estimated Remaining = Snapshot Balance − OpenAI spend since that date.
                </span>
                <div className="flex items-center gap-2">
                  {billing?.wallet?.hasWorkspaceAdminKey && (
                    <button
                      type="button"
                      disabled={billingSaving}
                      onClick={() => handleSaveBillingSettings({ clearAdminKey: true })}
                      className="px-3 py-1.5 rounded-lg border border-solid border-red-500/30 bg-red-500/10 text-red-700 dark:text-red-400 text-xs font-semibold cursor-pointer disabled:opacity-60"
                    >
                      Remove Saved Key
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={billingSaving}
                    onClick={() => handleSaveBillingSettings()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg border-none bg-accent text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
                  >
                    {billingSaving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
                    Save Settings
                  </button>
                </div>
              </div>
            </div>
          )}

          {billingLoading && !billing && <div role="status" className="text-muted py-4 text-sm">Loading billing &amp; usage reports…</div>}
          {billing && !billing.success && <div role="alert" className="text-red-700 dark:text-red-400 bg-red-500/12 border border-solid border-red-500/30 p-3.5 rounded-xl text-sm">{billing.error}</div>}

          {billing?.success && (() => {
            const oai = billing.providers?.openai;
            const wallet = billing.wallet || {};
            const chat = billing.chatUsage;
            const voice = billing.voiceUsage;
            const chatPct = chat?.totalLimit > 0 ? Math.min(100, Math.round((chat.totalTokens / chat.totalLimit) * 100)) : 0;
            const searchTerm = billingSearch.trim().toLowerCase();
            const sourceChatUsers = searchTerm ? (chat?.allUsers || chat?.topUsers || []) : (chat?.topUsers || []);
            const filteredChatUsers = searchTerm
              ? sourceChatUsers.filter(u =>
                  `${u.name || ''} ${u.email || ''} ${u.role || ''}`.toLowerCase().includes(searchTerm)
                ).slice(0, 25)
              : sourceChatUsers;

            return (
              <div className="space-y-5">
                <div className="px-3.5 py-2.5 rounded-xl bg-raised border border-solid border-line text-muted text-xs flex items-center justify-between flex-wrap gap-2">
                  <span>
                    {billing.rangeLabel || 'Month to date'}: <strong className="text-ink">{billing.periodLabel}</strong>. Daily provider buckets begin at 05:30 IST.
                  </span>
                  {wallet.adminKeySource === 'workspace' && (
                    <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-emerald-500/12 text-emerald-700 dark:text-emerald-400 border border-solid border-emerald-500/30">
                      Workspace Admin Key Active
                    </span>
                  )}
                  {wallet.adminKeySource === 'env' && (
                    <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-emerald-500/12 text-emerald-700 dark:text-emerald-400 border border-solid border-emerald-500/30">
                      Master Env Admin Key ({oai?.scopeMode === 'api_key' ? 'Key Scoped' : 'Org-Wide'})
                    </span>
                  )}
                </div>

                {/* Top 4 KPI Cards */}
                <div className="grid grid-cols-2 gap-2 md:gap-3.5 lg:grid-cols-4">
                  <div className="p-2.5 md:p-4 rounded-xl bg-raised border border-solid border-line">
                    <div className="flex items-center justify-between gap-1 text-xs text-muted">
                      <span>OpenAI Spend ({billing.rangeLabel || 'MTD'})</span>
                      <BarChart3 size={14} className="shrink-0" />
                    </div>
                    <div className="text-lg md:text-2xl font-bold text-ink mt-1 md:mt-1.5 tabular-nums">
                      {oai?.status === 'ready' ? USD_FORMAT.format(oai.monthAmount || 0) : '—'}
                    </div>
                    <div className="text-xs md:text-[11px] text-muted mt-1">
                      {oai?.status === 'ready'
                        ? `Latest day: ${oai.latestDay ? USD_FORMAT.format(oai.latestDay.amount) : 'No bucket yet'}`
                        : 'Connect Admin Key to sync'}
                    </div>
                  </div>

                  <div className={`p-2.5 md:p-4 rounded-xl border border-solid ${
                    wallet.isLowBalance
                      ? 'bg-amber-500/10 border-amber-500/40'
                      : 'bg-raised border-line'
                  }`}>
                    <div className="flex items-center justify-between gap-1 text-xs text-muted">
                      <span>Est. OpenAI Wallet</span>
                      <Wallet size={14} className="shrink-0" />
                    </div>
                    <div className={`text-lg md:text-2xl font-bold mt-1 md:mt-1.5 tabular-nums ${wallet.isLowBalance ? 'text-amber-700 dark:text-amber-400' : 'text-ink'}`}>
                      {wallet.estimatedRemainingUsd !== null && wallet.estimatedRemainingUsd !== undefined
                        ? USD_FORMAT.format(wallet.estimatedRemainingUsd)
                        : 'Not set'}
                    </div>
                    <div className="text-xs md:text-[11px] text-muted mt-1 flex items-center justify-between gap-1">
                      <span>
                        {wallet.estimatedRemainingUsd !== null && wallet.estimatedRemainingUsd !== undefined
                          ? (wallet.spendSinceWalletUsd !== null ? `Spent ${USD_FORMAT.format(wallet.spendSinceWalletUsd)} since check` : 'Connect Admin Key to deduct')
                          : 'Click Setup to enter balance'}
                      </span>
                      {wallet.isLowBalance && <AlertTriangle size={12} className="text-amber-600 shrink-0" />}
                    </div>
                  </div>

                  <div className="p-2.5 md:p-4 rounded-xl bg-raised border border-solid border-line">
                    <div className="flex items-center justify-between gap-1 text-xs text-muted">
                      <span>CRM Chatbot Tokens</span>
                      <Zap size={14} className="shrink-0" />
                    </div>
                    <div className="text-lg md:text-2xl font-bold text-ink mt-1 md:mt-1.5 tabular-nums">
                      {chat ? NUM_FORMAT.format(chat.totalTokens) : '0'}
                    </div>
                    <div className="text-xs md:text-[11px] text-muted mt-1">
                      {chat ? `${chat.activeUsers} active users · ${chatPct}% of ${NUM_FORMAT.format(chat.totalLimit)} limit` : 'No chat usage logged'}
                    </div>
                  </div>

                  <div className="p-2.5 md:p-4 rounded-xl bg-raised border border-solid border-line">
                    <div className="flex items-center justify-between gap-1 text-xs text-muted">
                      <span>AI Voice Calls ({billing.rangeLabel || 'MTD'})</span>
                      <Mic size={14} className="shrink-0" />
                    </div>
                    <div className="text-lg md:text-2xl font-bold text-ink mt-1 md:mt-1.5 tabular-nums">
                      {voice ? NUM_FORMAT.format(voice.calls) : '0'}
                    </div>
                    <div className="text-xs md:text-[11px] text-muted mt-1 tabular-nums">
                      {voice ? `${formatDurationShort(voice.plivoSeconds)} talk · Est. ${USD_FORMAT.format(voice.estimatedCostUsd || 0)}` : 'No voice usage logged'}
                    </div>
                  </div>
                </div>

                {/* CRM Internal Usage Section (Always visible even without Admin Key) */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  <section aria-label="CRM Chatbot Token Usage" className="crm-saas-card p-4">
                    <div className="flex items-center justify-between gap-2 mb-3">
                      <strong className="text-ink text-sm flex items-center gap-1.5">
                        <Users size={15} /> CRM Chatbot Usage ({searchTerm ? `Filtered: ${filteredChatUsers.length}` : 'Top 5'})
                      </strong>
                      <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-emerald-500/12 text-emerald-700 dark:text-emerald-400 border border-solid border-emerald-500/30">
                        Live DB
                      </span>
                    </div>
                    {filteredChatUsers.length > 0 ? (
                      <div className="space-y-2.5 max-h-[260px] overflow-y-auto">
                        {filteredChatUsers.map(u => {
                          const pct = u.tokenLimit > 0 ? Math.min(100, Math.round((u.totalTokens / u.tokenLimit) * 100)) : 0;
                          return (
                            <div key={u.userId} className="space-y-1">
                              <div className="flex justify-between text-xs gap-2">
                                <span className="text-ink font-medium truncate" title={u.email || u.name}>{u.name}</span>
                                <span className="text-muted whitespace-nowrap tabular-nums">
                                  {NUM_FORMAT.format(u.totalTokens)} / {NUM_FORMAT.format(u.tokenLimit)} ({pct}%)
                                </span>
                              </div>
                              <div className="h-1.5 rounded-full bg-raised overflow-hidden">
                                <div
                                  className={`h-full rounded-full ${pct >= 90 ? 'bg-red-500' : pct >= 75 ? 'bg-amber-500' : 'bg-emerald-500'}`}
                                  style={{ width: `${pct}%` }}
                                />
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    ) : (
                      <div className="text-xs text-muted p-3 rounded-lg bg-raised">
                        {searchTerm ? `No users match "${billingSearch}".` : 'No chatbot token usage recorded for this workspace yet.'}
                      </div>
                    )}
                  </section>

                  <section aria-label="CRM AI Voice Center Usage" className="crm-saas-card p-4">
                    <div className="flex items-center justify-between gap-2 mb-3">
                      <strong className="text-ink text-sm flex items-center gap-1.5">
                        <Volume2 size={15} /> AI Voice Call Center Usage
                      </strong>
                      <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-emerald-500/12 text-emerald-700 dark:text-emerald-400 border border-solid border-emerald-500/30">
                        {billing.rangeLabel || 'MTD'}
                      </span>
                    </div>
                    {voice ? (
                      <div className="grid grid-cols-2 gap-2 md:gap-2.5 sm:grid-cols-3 text-xs">
                        <div className="p-2 md:p-2.5 rounded-lg bg-raised">
                          <div className="text-muted">Total Calls</div>
                          <div className="text-ink font-bold text-base mt-0.5 tabular-nums">{NUM_FORMAT.format(voice.calls)}</div>
                        </div>
                        <div className="p-2 md:p-2.5 rounded-lg bg-raised">
                          <div className="text-muted">LLM Tokens</div>
                          <div className="text-ink font-bold text-base mt-0.5 tabular-nums">{NUM_FORMAT.format(voice.llmTokens)}</div>
                        </div>
                        <div className="p-2 md:p-2.5 rounded-lg bg-raised">
                          <div className="text-muted">Est. Cost</div>
                          <div className="text-ink font-bold text-base mt-0.5 tabular-nums">{USD_FORMAT.format(voice.estimatedCostUsd || 0)}</div>
                        </div>
                        <div className="p-2 md:p-2.5 rounded-lg bg-raised">
                          <div className="text-muted">STT Audio</div>
                          <div className="text-ink font-bold text-base mt-0.5 tabular-nums">{formatDurationShort(voice.sttSeconds)}</div>
                        </div>
                        <div className="p-2 md:p-2.5 rounded-lg bg-raised">
                          <div className="text-muted">TTS Chars</div>
                          <div className="text-ink font-bold text-base mt-0.5 tabular-nums">{NUM_FORMAT.format(voice.ttsChars)}</div>
                        </div>
                        <div className="p-2 md:p-2.5 rounded-lg bg-raised">
                          <div className="text-muted">Plivo Talk Time</div>
                          <div className="text-ink font-bold text-base mt-0.5 tabular-nums">{formatDurationShort(voice.plivoSeconds)}</div>
                        </div>
                      </div>
                    ) : (
                      <div className="text-xs text-muted p-3 rounded-lg bg-raised">No AI voice usage recorded in this period.</div>
                    )}
                  </section>
                </div>

                {/* Provider Billing Reports */}
                {Object.keys(billing.providers || {}).length === 0 ? (
                  <div className="border border-dashed border-line rounded-xl p-5 text-muted text-sm bg-canvas">
                    No provider API key is configured. Add a provider in AI Model Setup or connect a Read-only OpenAI Admin Key above.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 gap-4">
                    {AI_PROVIDERS.filter(provider => billing.providers?.[provider.id]).map(provider => {
                      const report = billing.providers[provider.id];
                      const usage = report.usage;
                      return (
                        <section key={provider.id} aria-label={`${provider.label} billing`} className="crm-saas-card p-4">
                          <div className="flex justify-between items-center gap-2 flex-wrap mb-3">
                            <div className="flex items-center gap-2">
                              <strong className="text-ink text-sm">{provider.label}</strong>
                              {provider.id === 'openai' && report.scopeMode && (
                                <span className="text-[11px] text-muted">
                                  ({report.scopeMode === 'api_key' ? 'Filtered by API Key ID' : 'Organization-wide'})
                                </span>
                              )}
                            </div>
                            <span className={`text-xs font-bold px-2 py-0.5 rounded-full border border-solid ${
                              report.status === 'ready'
                                ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-400 border-emerald-500/30'
                                : 'bg-amber-500/12 text-amber-700 dark:text-amber-400 border-amber-500/30'
                            }`}>
                              {report.status === 'ready' ? 'Billing connected' : report.status === 'error' ? 'Report unavailable' : 'Setup needed'}
                            </span>
                          </div>

                          {report.status === 'ready' ? (
                            <div className="space-y-4">
                              <div className="grid grid-cols-2 gap-2 md:gap-2.5 sm:grid-cols-4">
                                <div className="p-2.5 md:p-3 bg-raised border border-solid border-line rounded-xl">
                                  <div className="text-muted text-xs">Latest available day</div>
                                  <div className="text-ink font-bold text-base md:text-lg mt-1 tabular-nums">
                                    {report.latestDay ? USD_FORMAT.format(report.latestDay.amount) : 'No report yet'}
                                  </div>
                                </div>
                                <div className="p-2.5 md:p-3 bg-raised border border-solid border-line rounded-xl">
                                  <div className="text-muted text-xs">{billing.rangeLabel || 'Month to date'}</div>
                                  <div className="text-ink font-bold text-base md:text-lg mt-1 tabular-nums">
                                    {USD_FORMAT.format(report.monthAmount || 0)}
                                  </div>
                                </div>
                                {usage?.completions && (
                                  <>
                                    <div className="p-2.5 md:p-3 bg-raised border border-solid border-line rounded-xl">
                                      <div className="text-muted text-xs">API Tokens (In / Out)</div>
                                      <div className="text-ink font-bold text-xs md:text-sm mt-1 tabular-nums">
                                        {NUM_FORMAT.format(usage.completions.inputTokens)} / {NUM_FORMAT.format(usage.completions.outputTokens)}
                                      </div>
                                      <div className="text-xs md:text-[11px] text-muted mt-0.5 tabular-nums">
                                        Cached: {NUM_FORMAT.format(usage.completions.cachedTokens)}
                                      </div>
                                    </div>
                                    <div className="p-2.5 md:p-3 bg-raised border border-solid border-line rounded-xl">
                                      <div className="text-muted text-xs">API Requests</div>
                                      <div className="text-ink font-bold text-base md:text-lg mt-1 tabular-nums">
                                        {NUM_FORMAT.format(usage.completions.requests)}
                                      </div>
                                    </div>
                                  </>
                                )}
                              </div>

                              {/* OpenAI Embeddings / TTS / STT Usage Strip */}
                              {provider.id === 'openai' && usage && (usage.embeddings || usage.tts || usage.stt) && (
                                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
                                  {usage.embeddings && (
                                    <div className="p-2.5 rounded-lg bg-raised border border-solid border-line flex justify-between items-center">
                                      <span className="text-muted">Embeddings (RAG)</span>
                                      <strong className="text-ink tabular-nums">{NUM_FORMAT.format(usage.embeddings.inputTokens)} tok · {NUM_FORMAT.format(usage.embeddings.requests)} req</strong>
                                    </div>
                                  )}
                                  {usage.tts && (
                                    <div className="p-2.5 rounded-lg bg-raised border border-solid border-line flex justify-between items-center">
                                      <span className="text-muted">Audio TTS</span>
                                      <strong className="text-ink tabular-nums">{NUM_FORMAT.format(usage.tts.characters)} chars · {NUM_FORMAT.format(usage.tts.requests)} req</strong>
                                    </div>
                                  )}
                                  {usage.stt && (
                                    <div className="p-2.5 rounded-lg bg-raised border border-solid border-line flex justify-between items-center">
                                      <span className="text-muted">Audio STT</span>
                                      <strong className="text-ink tabular-nums">{formatDurationShort(usage.stt.seconds)} · {NUM_FORMAT.format(usage.stt.requests)} req</strong>
                                    </div>
                                  )}
                                </div>
                              )}

                              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                                {report.daily?.length > 0 && (() => {
                                  const filteredDaily = searchTerm
                                    ? report.daily.filter(day => String(day.label || '').toLowerCase().includes(searchTerm))
                                    : report.daily;
                                  return (
                                    <div>
                                      <div className="text-ink font-semibold text-xs mb-1.5">Daily spend</div>
                                      <div className="max-h-[230px] overflow-y-auto grid gap-1.5">
                                        {filteredDaily.length > 0 ? filteredDaily.map(day => (
                                          <div key={day.start} className="flex justify-between gap-2 px-2.5 py-1.5 bg-raised rounded-lg text-xs tabular-nums">
                                            <span className="text-muted">{day.label}</span>
                                            <strong className="text-ink whitespace-nowrap">{USD_FORMAT.format(day.amount)}</strong>
                                          </div>
                                        )) : (
                                          <div className="text-xs text-muted p-2.5 bg-raised rounded-lg">No dates match &ldquo;{billingSearch}&rdquo;.</div>
                                        )}
                                      </div>
                                    </div>
                                  );
                                })()}

                                {provider.id === 'openai' && (report.lineItems?.length > 0 || report.modelFamilies?.length > 0) && (() => {
                                  const rawBreakdown = report.modelFamilies?.length > 0 ? report.modelFamilies : report.lineItems;
                                  const filteredBreakdown = searchTerm
                                    ? rawBreakdown.filter(item => String(item.label || '').toLowerCase().includes(searchTerm))
                                    : rawBreakdown;
                                  return (
                                    <div>
                                      <div className="text-ink font-semibold text-xs mb-1.5">
                                        {report.modelFamilies?.length > 0 ? 'Spend by model family' : 'Spend by line item'}
                                      </div>
                                      <div className="max-h-[230px] overflow-y-auto grid gap-1.5">
                                        {filteredBreakdown.length > 0 ? filteredBreakdown.map(item => (
                                          <div key={item.label} className="flex justify-between gap-2 px-2.5 py-1.5 bg-raised rounded-lg text-xs tabular-nums">
                                            <span className="text-muted truncate">{item.label}</span>
                                            <strong className="text-ink whitespace-nowrap">{USD_FORMAT.format(item.amount)}</strong>
                                          </div>
                                        )) : (
                                          <div className="text-xs text-muted p-2.5 bg-raised rounded-lg">No items match &ldquo;{billingSearch}&rdquo;.</div>
                                        )}
                                      </div>
                                    </div>
                                  );
                                })()}
                              </div>

                              {provider.id === 'openai' && usage?.models?.length > 0 && (() => {
                                const filteredModels = searchTerm
                                  ? usage.models.filter(m => String(m.model || '').toLowerCase().includes(searchTerm))
                                  : usage.models;
                                return (
                                  <div>
                                    <div className="text-ink font-semibold text-xs mb-1.5">Model-wise Completions Usage</div>
                                    <div className="overflow-x-auto rounded-lg border border-solid border-line">
                                      <table className="w-full text-xs border-collapse">
                                        <thead>
                                          <tr className="bg-raised text-muted text-left">
                                            <th className="py-2 px-3 font-semibold">Model</th>
                                            <th className="py-2 px-3 font-semibold text-right">Requests</th>
                                            <th className="py-2 px-3 font-semibold text-right">Input Tokens</th>
                                            <th className="py-2 px-3 font-semibold text-right">Cached</th>
                                            <th className="py-2 px-3 font-semibold text-right">Output Tokens</th>
                                          </tr>
                                        </thead>
                                        <tbody>
                                          {filteredModels.length > 0 ? filteredModels.map(m => (
                                            <tr key={m.model} className="border-t border-solid border-line tabular-nums">
                                              <td className="py-2 px-3 font-medium text-ink">{m.model}</td>
                                              <td className="py-2 px-3 text-right text-muted">{NUM_FORMAT.format(m.requests)}</td>
                                              <td className="py-2 px-3 text-right text-ink">{NUM_FORMAT.format(m.inputTokens)}</td>
                                              <td className="py-2 px-3 text-right text-muted">{NUM_FORMAT.format(m.cachedTokens)}</td>
                                              <td className="py-2 px-3 text-right text-ink">{NUM_FORMAT.format(m.outputTokens)}</td>
                                            </tr>
                                          )) : (
                                            <tr className="border-t border-solid border-line">
                                              <td colSpan={5} className="py-3 px-3 text-center text-muted">No models match &ldquo;{billingSearch}&rdquo;.</td>
                                            </tr>
                                          )}
                                        </tbody>
                                      </table>
                                    </div>
                                  </div>
                                );
                              })()}

                              {provider.id === 'claude' && <p className="text-muted text-xs m-0">Claude Cost API excludes Priority Tier charges.</p>}
                            </div>
                          ) : (
                            <div className="p-3 rounded-xl bg-raised text-muted text-xs flex items-center justify-between flex-wrap gap-2">
                              <span>{report.message}</span>
                              {provider.id === 'openai' && (
                                <button
                                  type="button"
                                  onClick={() => setShowBillingSetup(true)}
                                  className="px-2.5 py-1 rounded-lg border-none bg-accent text-white text-xs font-semibold cursor-pointer"
                                >
                                  Open Billing Setup
                                </button>
                              )}
                            </div>
                          )}
                        </section>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })()}
        </div>
      </div>

    </div>
  );
}

