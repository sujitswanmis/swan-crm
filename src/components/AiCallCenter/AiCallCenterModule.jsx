'use client';

import MobileTableView, { TableViewToggle, useTableViewPreference } from '@/components/common/MobileTableView';
import StandardTablePagination from '@/components/common/StandardTablePagination';
import UniversalBranchSelect from '@/components/common/UniversalBranchSelect';
import { getTenantBranches } from '@/app/actions/tenantBranches';
import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  Bot,
  Settings2,
  Megaphone,
  Users,
  PlayCircle,
  Loader2,
  StopCircle,
  Plus,
  Upload,
  PhoneOutgoing,
  ArrowLeft,
  PhoneCall,
  Activity,
  History,
  Coins,
  Wrench,
  BookOpen,
  Cpu,
  ExternalLink,
  Contact,
  X,
  Search,
  Filter,
  Trash2,
  Eye,
  RotateCcw,
  ChevronLeft,
  ChevronRight,
  Building2,
  User,
  Phone,
  Mail,
  MapPin,
  FileSpreadsheet,
  WrapText,
  Pin,
  CheckCircle2,
  Clock,
  AlertCircle,
  ThumbsUp,
} from 'lucide-react';
import { ExecutiveKpiCard } from '@/components/common/ExecutiveKpiCard';
import Papa from 'papaparse';
import { INDIAN_DISTRICTS_MAP } from '@/constants/indianLocations';
import { formatLeadStage, mapCsvOrSubmittedContact } from '@/lib/aiCampaignContacts';
import AiAgentsTab, { VOICE_LANGUAGE_OPTIONS } from './AiAgentsTab';
import {
  TestCallTab,
  LiveCallsTab,
  CallHistoryTab,
  UsageCostTab,
  DiagnosticsTab,
} from './AiVoiceOpsTabs';
import { crmConfirm } from '@/components/common/GlobalAlertDialog';

const AI_VOICE_TAB_ICONS = {
  dashboard: <Megaphone size={17} />,
  agents: <Bot size={17} />,
  test_call: <PhoneCall size={17} />,
  campaigns: <PhoneOutgoing size={17} />,
  settings: <Settings2 size={17} />,
  live_calls: <Activity size={17} />,
  call_history: <History size={17} />,
  usage_cost: <Coins size={17} />,
  diagnostics: <Wrench size={17} />,
};

const AI_CAMPAIGN_WIDTHS = [240, 130, 140, 120, 175];
const AI_CONTACT_WIDTHS = [42, 200, 165, 195, 165, 195, 105, 130, 115];
const IMPORT_PREVIEW_WIDTHS = [42, 190, 145, 185, 145, 170, 96];
const CSV_PREVIEW_WIDTHS = [175, 128, 126, 135, 180];
const CAMPAIGN_LIST_VIEW_ID = 'AiCallCenter/AiCallCenterModule-1';
const CAMPAIGN_CONTACTS_VIEW_ID = 'AiCallCenter/AiCallCenterModule-2';
const CAMPAIGN_FLEX_COLUMNS = [0, 2, 3];
const CONTACT_FLEX_COLUMNS = [1, 2, 3, 4, 5];
const IMPORT_FLEX_COLUMNS = [1, 2, 3, 4, 5];
const CSV_FLEX_COLUMNS = [0, 1, 3, 4];
const TILE_COLUMN_HEADER = { tagName: 'th' };
const STICKY_THEAD_CLASS = 'sticky top-0 z-10 bg-view-surface shadow-[inset_0_-1px_0_var(--spc-view-border)]';

async function readAiCallResponse(url, errorMessage) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(errorMessage);
  return response.json();
}

function campaignResource(id, tenantId, mode) {
  const params = new URLSearchParams();
  if (tenantId) params.set('tenantId', tenantId);
  if (mode) params.set('mode', mode);
  return `/api/ai/campaign/${encodeURIComponent(id)}${params.size ? `?${params}` : ''}`;
}

export default function AiCallCenterModule({
  subpages = [],
  route = null,
  tenantId = null,
  userCompany = '',
  onNavigateTab = null,
}) {
  const allowedTabs = new Set(subpages.map(({ id }) => id));
  const [lastRoute, setLastRoute] = useState(route);
  // Keep the selected subpage mounted while the CRM shell hides this workspace.
  if (route && (route.tabId !== lastRoute?.tabId || route.campaignId !== lastRoute?.campaignId)) {
    setLastRoute(route);
  }
  const selectedRoute = route || lastRoute;
  const currentTab = allowedTabs.has(selectedRoute?.tabId) ? selectedRoute.tabId : subpages[0]?.id;
  const activeCampaignId = selectedRoute?.tabId === 'campaigns' ? selectedRoute.campaignId : null;

  const handleSelectSubTab = (nextTabId, campaignId = null) => {
    const tab = subpages.find(({ id }) => id === nextTabId);
    if (!tab) return;
    const path = `/aicallcenter/${tab.slug}`;
    const targetUrl = campaignId && nextTabId === 'campaigns' ? `${path}?id=${encodeURIComponent(campaignId)}` : path;
    if (window.location.pathname + window.location.search !== targetUrl) {
      window.history.pushState(null, '', targetUrl);
    }
  };
  const handleOpenCampaign = (campaignId) => handleSelectSubTab('campaigns', campaignId);

  const renderTab = () => {
    if (!subpages.length) {
      return (
        <div className="crm-saas-card p-8 sm:p-12 text-center text-view-muted">
          <h3 className="text-base font-bold text-red-600 dark:text-red-400 m-0 mb-2">Access Denied</h3>
          <p className="text-sm m-0">You do not have permission to view any sub-pages in AI Voice Call Center.</p>
        </div>
      );
    }

    if (currentTab === 'campaigns' && activeCampaignId) {
      return <CampaignDetail key={`${tenantId || ''}:${activeCampaignId}`} id={activeCampaignId} tenantId={tenantId} onBack={() => handleOpenCampaign(null)} />;
    }

    switch (currentTab) {
      case 'dashboard':
        return <DashboardTab tenantId={tenantId} allowedTabs={allowedTabs} onSwitchSubTab={handleSelectSubTab} />;
      case 'agents':
        return <AiAgentsTab tenantId={tenantId} userCompany={userCompany} onNavigateTab={onNavigateTab} />;
      case 'test_call':
        return <TestCallTab key={tenantId || userCompany} tenantId={tenantId} />;
      case 'campaigns':
        return <CampaignsTab key={tenantId} tenantId={tenantId} onSelectCampaign={handleOpenCampaign} />;
      case 'settings':
        return <SettingsTab key={tenantId || userCompany} tenantId={tenantId} userCompany={userCompany} />;
      case 'live_calls':
        return <LiveCallsTab key={tenantId || userCompany} tenantId={tenantId} />;
      case 'call_history':
        return <CallHistoryTab key={tenantId || userCompany} tenantId={tenantId} />;
      case 'usage_cost':
        return <UsageCostTab tenantId={tenantId} onNavigateTab={onNavigateTab} />;
      case 'diagnostics':
        return <DiagnosticsTab tenantId={tenantId} onNavigateTab={onNavigateTab} />;
      default:
        return null;
    }
  };

  const activeSubpage = subpages.find((t) => t.id === currentTab) || subpages[0] || null;

  return (
    <div data-spc-module-theme className="w-full min-w-0 min-h-full bg-view-canvas">
      {/* Desktop: Single ultra-slim Bar 1 (replaces redundant hero + 9-tab bar) */}
      <div className="hidden md:flex crm-saas-card px-2.5 py-1.5 mb-2.5 items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          {activeSubpage && (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-accent/12 text-view-accent border border-solid border-accent/25 text-xs font-semibold whitespace-nowrap">
              {AI_VOICE_TAB_ICONS[activeSubpage.id]}
              <span>{activeSubpage.label}</span>
            </span>
          )}
        </div>
        {onNavigateTab && (
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => onNavigateTab('aiknowledgebase')}
              className="crm-saas-btn-secondary border border-solid border-view-border inline-flex shrink-0 whitespace-nowrap items-center gap-1.5 px-2.5 py-1 text-xs cursor-pointer rounded-lg"
            >
              <BookOpen size={13} /> Manage Knowledge Base <ExternalLink size={11} />
            </button>
            <button
              type="button"
              onClick={() => onNavigateTab('aiadmin')}
              className="crm-saas-btn-secondary border border-solid border-view-border inline-flex shrink-0 whitespace-nowrap items-center gap-1.5 px-2.5 py-1 text-xs cursor-pointer rounded-lg"
            >
              <Cpu size={13} /> Manage AI Models <ExternalLink size={11} />
            </button>
          </div>
        )}
      </div>

      {/* Mobile: Keep compact hero & horizontal swipeable 9-tab navigation intact */}
      <div className="md:hidden mb-3 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="p-2 rounded-xl bg-accent text-white shadow-xs shrink-0">
            <Bot className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h1 className="text-base font-bold text-view-text m-0 truncate tracking-tight">AI Voice Call Center</h1>
          </div>
        </div>
        {onNavigateTab && (
          <div className="flex w-full max-w-full flex-nowrap overflow-x-auto whitespace-nowrap no-scrollbar gap-2">
            <button
              type="button"
              onClick={() => onNavigateTab('aiknowledgebase')}
              className="crm-saas-btn-secondary border border-solid border-view-border inline-flex shrink-0 whitespace-nowrap items-center gap-1.5 px-3 py-1.5 text-xs cursor-pointer"
            >
              <BookOpen size={14} /> Manage Knowledge Base <ExternalLink size={12} />
            </button>
            <button
              type="button"
              onClick={() => onNavigateTab('aiadmin')}
              className="crm-saas-btn-secondary border border-solid border-view-border inline-flex shrink-0 whitespace-nowrap items-center gap-1.5 px-3 py-1.5 text-xs cursor-pointer"
            >
              <Cpu size={14} /> Manage AI Models <ExternalLink size={12} />
            </button>
          </div>
        )}
      </div>

      {subpages.length > 0 && (
        <nav aria-label="AI Voice Call Center" className="md:hidden mb-3.5 flex max-w-full flex-nowrap overflow-x-auto whitespace-nowrap no-scrollbar gap-1.5 border-b border-solid border-view-border pb-2.5">
          {subpages.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => handleSelectSubTab(t.id)}
              aria-current={currentTab === t.id ? 'page' : undefined}
              className={`inline-flex shrink-0 whitespace-nowrap min-h-9 items-center gap-1.5 rounded-xl px-2.5 py-2 text-left text-xs font-semibold transition cursor-pointer sm:gap-2 sm:px-3.5 sm:text-sm border border-solid ${
                currentTab === t.id
                  ? 'bg-accent/12 text-view-accent border-accent/25 shadow-xs'
                  : 'bg-transparent text-view-muted border-transparent hover:bg-view-raised hover:text-view-text'
              }`}
            >
              {AI_VOICE_TAB_ICONS[t.id]} <span>{t.label}</span>
            </button>
          ))}
        </nav>
      )}

      {renderTab()}
    </div>
  );
}

// ── Dashboard ────────────────────────────────────────────────────────
function DashboardTab({ tenantId, allowedTabs, onSwitchSubTab }) {
  const [snapshot, setSnapshot] = useState(null);

  useEffect(() => {
    let active = true;
    const q = tenantId ? `?tenantId=${encodeURIComponent(tenantId)}` : '';
    Promise.allSettled([
      readAiCallResponse(`/api/ai/campaigns${q}`, 'Campaign metrics are unavailable'),
      readAiCallResponse(`/api/ai/agents${q}`, 'Agent counts are unavailable'),
      readAiCallResponse(`/api/ai/diagnostics${q}`, 'Readiness is unavailable'),
    ]).then(([campaigns, agents, diagnostics]) => {
      if (!active) return;
      setSnapshot({
        tenantId,
        campaigns: campaigns.status === 'fulfilled' ? (campaigns.value.campaigns || []) : null,
        agents: agents.status === 'fulfilled' ? (agents.value.agents || []) : null,
        diagnostics: diagnostics.status === 'fulfilled' ? diagnostics.value : null,
      });
    });
    return () => { active = false; };
  }, [tenantId]);

  const current = snapshot?.tenantId === tenantId ? snapshot : null;
  const campaigns = current?.campaigns;
  const readiness = current?.diagnostics?.readiness;
  const campaignCount = (key) => campaigns?.reduce((sum, campaign) => sum + (Number(campaign[key]) || 0), 0);

  return (
    <section aria-labelledby="ai-voice-overview" aria-busy={!current} className="flex min-w-0 flex-col gap-3 md:gap-4">
      <div className="crm-saas-card p-3 md:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2.5 md:gap-3">
          <h2 id="ai-voice-overview" className="m-0 text-[15px] md:text-lg font-bold text-view-text tracking-tight">Overview</h2>
          <div className="flex max-w-full flex-nowrap overflow-x-auto whitespace-nowrap no-scrollbar md:flex-wrap gap-2">
            {allowedTabs.has('agents') && (
              <button
                type="button"
                onClick={() => onSwitchSubTab('agents')}
                className="inline-flex shrink-0 whitespace-nowrap items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border border-solid border-accent/25 bg-accent/12 text-view-accent hover:bg-accent/18 cursor-pointer transition"
              >
                <Bot size={14} className="inline-block" /> AI Agents
              </button>
            )}
            {allowedTabs.has('test_call') && (
              <button
                type="button"
                onClick={() => onSwitchSubTab('test_call')}
                className="crm-saas-btn-primary border-0 inline-flex shrink-0 whitespace-nowrap items-center gap-1.5 px-3 py-1.5 text-xs cursor-pointer"
              >
                <PhoneCall size={14} className="inline-block" /> Test Call
              </button>
            )}
          </div>
        </div>

        <div className="mt-3 md:mt-4 grid grid-cols-2 gap-2 md:gap-2.5 md:grid-cols-3 xl:grid-cols-5 lux-stagger">
          <MetricBox label="Completed Calls" value={campaignCount('completed_calls')} tone="emerald" icon={CheckCircle2} />
          <MetricBox label="Interested" value={campaignCount('interested_count')} tone="violet" icon={ThumbsUp} />
          <MetricBox label="Callbacks" value={campaignCount('callback_count')} tone="amber" icon={Clock} />
          <MetricBox label="AI Agents" value={current?.agents?.length} tone="indigo" icon={Bot} />
          <MetricBox label="Voice-Approved Docs" value={current?.diagnostics?.knowledge?.voiceApprovedDocsCount} tone="teal" icon={BookOpen} />
        </div>
        {!current && <p role="status" className="mb-0 mt-3 text-xs text-view-muted">Loading workspace metrics…</p>}
        {current && (!campaigns || !current.agents || !current.diagnostics) && (
          <p role="status" className="mb-0 mt-3 text-xs text-view-muted">Some workspace metrics could not be loaded.</p>
        )}
        {campaigns?.length === 0 && <p className="mb-0 mt-3 text-xs text-view-muted">No campaigns have been created in this workspace.</p>}
      </div>

      <div className="crm-saas-card flex flex-wrap items-center justify-between gap-3 p-3 md:p-5">
        <div className="min-w-0">
          <h3 className="m-0 text-sm font-semibold text-view-text">Voice readiness</h3>
          <p className="mb-0 mt-1 break-words text-xs text-view-muted">
            {!current ? 'Checking configuration…' : !readiness ? 'Readiness information unavailable.' : readiness.nativeVoiceReady
              ? 'Plivo and the AI provider are configured.'
              : ['Setup required', ...(readiness.nativeMissing || [])].join(' · ')}
          </p>
        </div>
        {allowedTabs.has('diagnostics') && (
          <button type="button" onClick={() => onSwitchSubTab('diagnostics')} className="crm-saas-btn-secondary border border-solid border-view-border px-3 py-2 text-xs cursor-pointer">
            Open diagnostics
          </button>
        )}
      </div>
    </section>
  );
}

const MetricBox = ({ label, value, icon, tone = 'indigo' }) => (
  <ExecutiveKpiCard
    label={label}
    value={value?.toLocaleString('en-IN') ?? '—'}
    icon={icon}
    tone={tone}
  />
);

function useTableWidths(key, defaults) {
  const [widths, setWidths] = useState(defaults);
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(key) || 'null');
      if (Array.isArray(saved)) Promise.resolve().then(() => setWidths(defaults.map((width, index) => {
        const storedWidth = Number(saved[index]);
        return Math.max(Math.min(width, 70), Number.isFinite(storedWidth) && storedWidth > 0 ? storedWidth : width);
      })));
    } catch {}
  }, [key, defaults]);
  useEffect(() => { try { localStorage.setItem(key, JSON.stringify(widths)); } catch {} }, [key, widths]);
  return [widths, setWidths];
}

function useCampaignTableFit(widths, flexibleColumns, measureTable) {
  const viewport = useRef(null);
  const [available, setAvailable] = useState(0);
  useEffect(() => {
    const node = viewport.current;
    if (!measureTable || !node) return;
    const measure = () => setAvailable(node.clientWidth);
    const frame = window.requestAnimationFrame(measure);
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : null;
    observer?.observe(node);
    if (!observer) window.addEventListener('resize', measure);
    return () => {
      window.cancelAnimationFrame(frame);
      observer?.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [measureTable]);

  const minimumWidth = widths.reduce((sum, width) => sum + width, 0);
  const spareWidth = Math.max(0, available - minimumWidth);
  const share = Math.floor(spareWidth / flexibleColumns.length);
  const lastFlexible = flexibleColumns.at(-1);
  const columnWidths = widths.map((width, index) => {
    if (index === lastFlexible) return width + spareWidth - share * (flexibleColumns.length - 1);
    return flexibleColumns.includes(index) ? width + share : width;
  });
  return { viewport, columnWidths, tableWidth: minimumWidth + spareWidth };
}

function ResizableHeader({ label, index, width, defaultWidth, onWidth, stickyLeft = false, children = label }) {
  const drag = useRef(null);
  const minimumWidth = Math.min(70, defaultWidth);
  return (
    <th
      scope="col"
      style={{ minWidth: minimumWidth }}
      className={`sticky top-0 bg-view-surface px-3 py-2.5 select-none text-[11px] font-bold tracking-wider uppercase text-view-muted border-r border-solid border-view-border ${
        stickyLeft
          ? 'left-0 z-30 shadow-[inset_-1px_-1px_0_var(--spc-view-border)]'
          : 'z-10 shadow-[inset_0_-1px_0_var(--spc-view-border)]'
      }`}
    >
      <span className="block truncate pr-1.5">{children}</span>
      <span
        data-column-resize-handle="true"
        role="separator"
        aria-label={`Resize ${label} column`}
        aria-orientation="vertical"
        tabIndex={0}
        onPointerDown={(event) => {
          event.preventDefault();
          drag.current = { x: event.clientX, width };
          event.currentTarget.setPointerCapture(event.pointerId);
          event.currentTarget.style.background = 'var(--spc-view-action)';
        }}
        onPointerMove={(event) => {
          if (drag.current) onWidth(index, Math.max(minimumWidth, drag.current.width + event.clientX - drag.current.x));
        }}
        onPointerUp={(event) => {
          drag.current = null;
          event.currentTarget.style.background = 'transparent';
          event.currentTarget.releasePointerCapture(event.pointerId);
        }}
        onPointerCancel={(event) => {
          drag.current = null;
          event.currentTarget.style.background = 'transparent';
        }}
        onMouseEnter={(event) => {
          if (!drag.current) event.currentTarget.style.background = 'rgba(100, 116, 139, 0.25)';
        }}
        onMouseLeave={(event) => {
          if (!drag.current) event.currentTarget.style.background = 'transparent';
        }}
        onDoubleClick={() => onWidth(index, defaultWidth)}
        onKeyDown={(event) => {
          if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
            event.preventDefault();
            onWidth(index, Math.max(minimumWidth, width + (event.key === 'ArrowRight' ? 10 : -10)));
          }
        }}
        className="absolute right-0 top-0 h-full w-[5px] cursor-col-resize touch-none bg-transparent transition-colors"
      />
    </th>
  );
}

// ── Incoming Settings ────────────────────────────────────────────────────
function SettingsTab({ tenantId, userCompany = '' }) {
  const [agents, setAgents] = useState([]);
  const [branches, setBranches] = useState([]);
  const [workspace, setWorkspace] = useState(null);
  const [branchScope, setBranchScope] = useState('all');
  const [loadVersion, setLoadVersion] = useState(0);
  const [loaded, setLoaded] = useState(null);
  const [saveStatus, setSaveStatus] = useState(null);
  const [saving, setSaving] = useState(false);
  const [copiedWebhook, setCopiedWebhook] = useState(false);
  const [inboundAnswerUrl, setInboundAnswerUrl] = useState('');
  const tenantCode = workspace?.tenantCode || '';
  const candidateWorkspaceName = workspace?.companyName || (tenantId ? '' : userCompany);
  const workspaceName = /^[a-f\d-]{36}$/i.test(candidateWorkspaceName || '') ? '' : candidateWorkspaceName;
  const scopeParams = new URLSearchParams({ branchCode: branchScope });
  if (tenantId) scopeParams.set('tenantId', tenantId);
  const settingsQuery = scopeParams.toString();
  const requestKey = `${settingsQuery}:${loadVersion}`;
  const current = loaded?.requestKey === requestKey ? loaded : null;
  const settings = current?.settings || {};
  const readiness = loaded?.readiness;
  const branchOptions = branches
    .filter((branch) => branch.is_active !== false && /^TNT\d+-B\d+$/i.test(branch.branch_code || '') &&
      (!tenantCode || branch.branch_code.toUpperCase().startsWith(`${tenantCode.toUpperCase()}-B`)))
    .map((branch) => ({ ...branch, custom_code: null, legacy_code: null }));
  const selectedBranch = branches.find(({ branch_code }) => branch_code?.toUpperCase() === branchScope);
  const eligibleAgentScopes = new Set(['all', branchScope.toLowerCase(), ...[selectedBranch?.custom_code, selectedBranch?.legacy_code]
    .filter(Boolean).map((code) => code.toLowerCase())]);
  const eligibleAgents = agents.filter((agent) => eligibleAgentScopes.has(String(agent.branch_code || 'all').trim().toLowerCase()));

  useEffect(() => {
    const controller = new AbortController();
    async function loadSettings() {
      try {
        const response = await fetch(`/api/ai/settings?${settingsQuery}`, { signal: controller.signal });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'Could not load incoming settings.');
        if (String(data.settings?.loaded_branch_code || '').toUpperCase() !== branchScope.toUpperCase()) {
          throw new Error('The settings response belongs to a different branch. Reload to try again.');
        }
        if (!controller.signal.aborted) {
          setLoaded({ requestKey, settings: data.settings, readiness: data.readiness });
        }
      } catch (error) {
        if (!controller.signal.aborted) {
          setLoaded({ requestKey, error: error.message || 'Could not load incoming settings.' });
        }
      } finally {
        if (!controller.signal.aborted) setInboundAnswerUrl(`${window.location.origin}/api/ai/voice/answer`);
      }
    }
    loadSettings();
    return () => controller.abort();
  }, [branchScope, requestKey, settingsQuery]);

  useEffect(() => {
    let active = true;
    const q = tenantId ? `?tenantId=${encodeURIComponent(tenantId)}` : '';
    readAiCallResponse(`/api/ai/agents${q}`, 'Could not load AI agents')
      .then((d) => { if (active) setAgents(d.agents || []); })
      .catch(() => {});
    const workspaceKey = tenantId || userCompany;
    if (workspaceKey) {
      getTenantBranches(workspaceKey)
        .then((res) => {
          if (!active || !res?.success) return;
          const returnedWorkspace = res.tenant;
          if (tenantId && /^[a-f\d-]{36}$/i.test(tenantId) && returnedWorkspace?.tenantId?.toLowerCase() !== tenantId.toLowerCase()) return;
          if (tenantId && /^TNT\d+$/i.test(tenantId) && returnedWorkspace?.tenantCode?.toUpperCase() !== tenantId.toUpperCase()) return;
          setWorkspace(returnedWorkspace || null);
          setBranches(Array.isArray(res.branches) ? res.branches : []);
        })
        .catch(() => {});
    }
    return () => { active = false; };
  }, [tenantId, userCompany]);

  const updateField = (field, value) => {
    setLoaded((previous) => previous?.requestKey === requestKey
      ? { ...previous, settings: { ...previous.settings, [field]: value } }
      : previous);
    setSaveStatus(null);
  };

  const handleSave = async (event) => {
    event.preventDefault();
    if (saving || !current?.settings) return;
    setSaving(true);
    setSaveStatus(null);
    try {
      const response = await fetch('/api/ai/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...settings, tenantId }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Could not save incoming settings.');
      if (String(data.settings?.loaded_branch_code || '').toUpperCase() !== branchScope.toUpperCase()) {
        throw new Error('The save could not be verified for this branch. Reload to check it.');
      }
      setLoaded((previous) => previous?.requestKey === requestKey ? { ...previous, settings: data.settings } : previous);
      setSaveStatus({ message: 'Incoming settings saved.' });
    } catch (error) { setSaveStatus({ error: true, message: error.message || 'Could not save incoming settings.' }); }
    finally { setSaving(false); }
  };

  return (
    <form onSubmit={handleSave} className="crm-saas-card max-w-5xl p-3 md:p-6">
      <h2 className="mb-3 md:mb-4 mt-0 text-[15px] md:text-lg font-bold text-view-text tracking-tight">Incoming Settings</h2>

      {readiness && (
        <div
          className={`p-3.5 rounded-xl border border-solid text-xs mb-5 flex flex-col gap-1 text-view-text ${
            readiness.nativeVoiceReady
              ? 'bg-emerald-500/12 border-emerald-500/25'
              : 'bg-amber-500/12 border-amber-500/25'
          }`}
        >
          <div>
            <strong>Native AI Voice Pipeline:</strong>{' '}
            {readiness.nativeVoiceReady ? 'Ready (Plivo + LLM Key configured)' : `Needs: ${(readiness.nativeMissing || []).join(', ')}`}
          </div>
          <div>
            <strong>Legacy External Plivo Agent Flow:</strong>{' '}
            {readiness.outgoingReady ? 'Configured' : `Optional external flow missing (${(readiness.missing || []).join(', ')})`}
          </div>
        </div>
      )}

        <section className="mb-5 space-y-3">
          <h3 className="m-0 text-sm font-semibold text-view-text">Workspace and branch</h3>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="min-w-0">
              <span className="mb-1.5 block text-xs font-semibold text-view-text">Workspace</span>
              <div className="min-h-10 rounded-xl border border-solid border-view-border bg-view-canvas px-3 py-2 text-sm text-view-text break-words">
                {[tenantCode, workspaceName && workspaceName !== tenantCode ? workspaceName : null].filter(Boolean).join(' — ') || 'Current workspace'}
              </div>
            </div>
            <div className="min-w-0">
              <span className="mb-1.5 block text-xs font-semibold text-view-text">Branch Scope</span>
              {branchOptions.length > 0 ? (
                <UniversalBranchSelect
                  branches={branchOptions}
                  allowAll
                  allValue="all"
                  allLabel="All Branches"
                  title="Branch Scope"
                  placeholder="All Branches"
                  value={branchScope}
                  onChange={(value) => {
                    if (saving) return;
                    const code = !value || value === 'all' ? 'all' : value.toUpperCase();
                    if (code === branchScope) return;
                    setBranchScope(code);
                    setLoadVersion((version) => version + 1);
                    setSaveStatus(null);
                  }}
                  disabled={saving}
                />
              ) : (
                <div className="min-h-10 rounded-xl border border-solid border-view-border bg-view-canvas px-3 py-2 text-sm text-view-muted">
                  {branchScope === 'all' ? 'All Branches' : /^TNT\d+-B\d+$/i.test(branchScope) ? branchScope : 'Saved branch'}
                </div>
              )}
            </div>
          </div>
        </section>

      {!current && <p role="status" className="m-0 mb-4 text-sm text-view-muted">Loading incoming settings…</p>}
      {current?.error && (
        <div className="mb-4 flex flex-wrap items-center gap-3">
          <p role="alert" className="m-0 text-sm text-red-600 dark:text-red-400">{current.error}</p>
          <button type="button" className="crm-saas-btn-secondary border border-solid border-view-border px-3 py-1 text-xs cursor-pointer"
            onClick={() => setLoadVersion((version) => version + 1)}>Retry</button>
        </div>
      )}
      <fieldset disabled={!current?.settings || saving} aria-busy={!current} className="m-0 min-w-0 space-y-5 border-0 p-0">
        <section className="space-y-4 border-t border-solid border-view-border pt-4">
          <h3 className="m-0 text-sm font-semibold text-view-text">Call routing</h3>
          <label className="flex items-center gap-2 font-semibold text-sm text-view-text cursor-pointer">
            <input
              type="checkbox"
              checked={!!settings.is_incoming_ai_enabled}
              onChange={(e) => updateField('is_incoming_ai_enabled', e.target.checked)}
              className="border-0 accent-accent cursor-pointer"
            />
            <span>Enable AI for Incoming Calls</span>
          </label>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="ai-inbound-agent" className="block font-semibold text-xs text-view-text mb-1.5">Default Inbound AI Agent</label>
              <select
                id="ai-inbound-agent"
                value={settings.default_agent_id || ''}
                onChange={(e) => updateField('default_agent_id', e.target.value || null)}
                className="crm-saas-input border border-solid border-view-border w-full px-3 py-2.5 text-sm"
              >
                <option value="">Workspace Default Inbound Prompt (Public Voice RAG)</option>
                {settings.default_agent_id && !eligibleAgents.some((agent) => agent.id === settings.default_agent_id) && (
                  <option value={settings.default_agent_id}>Saved inbound agent</option>
                )}
                {eligibleAgents.map((a) => (
                  <option key={a.id} value={a.id}>{a.name} ({a.language} • {a.knowledge_mode})</option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="ai-inbound-mode" className="block font-semibold text-xs text-view-text mb-1.5">Voice Transport Mode</label>
              <select
                id="ai-inbound-mode"
                value={settings.voice_mode || 'xml_turn'}
                onChange={(e) => updateField('voice_mode', e.target.value)}
                className="crm-saas-input border border-solid border-view-border w-full px-3 py-2.5 text-sm"
              >
                <option value="xml_turn">Native Plivo XML + RAG Turn Loop</option>
                <option value="stream_ws">Vercel Native WebSocket Bidirectional Stream</option>
                <option value="plivo_agent">Legacy Plivo Agent Webhook</option>
              </select>
            </div>

            <div>
              <label htmlFor="ai-inbound-did" className="block font-semibold text-xs text-view-text mb-1.5">Plivo Inbound DID</label>
              <input
                id="ai-inbound-did"
                type="tel"
                value={settings.inbound_did || ''}
                onChange={(e) => updateField('inbound_did', e.target.value)}
                placeholder="+91…"
                className="crm-saas-input border border-solid border-view-border w-full px-3 py-2.5 text-sm"
              />
            </div>

            <div>
              <label htmlFor="ai-inbound-language" className="block font-semibold text-xs text-view-text mb-1.5">Default Language</label>
              <select
                id="ai-inbound-language"
                value={settings.default_language || 'Hindi'}
                onChange={(e) => updateField('default_language', e.target.value)}
                className="crm-saas-input border border-solid border-view-border w-full px-3 py-2.5 text-sm"
              >
                {VOICE_LANGUAGE_OPTIONS.map((lang) => (
                  <option key={lang.id} value={lang.id}>{lang.label}</option>
                ))}
              </select>
            </div>
          </div>
        </section>

        <section className="space-y-4 border-t border-solid border-view-border pt-4">
          <h3 className="m-0 text-sm font-semibold text-view-text">Fallback and human handoff</h3>
          <div>
            <label htmlFor="ai-inbound-transfer" className="block font-semibold text-xs text-view-text mb-1.5">Human Transfer Number</label>
            <input
              id="ai-inbound-transfer"
              type="tel"
              value={settings.human_transfer_number || ''}
              onChange={(e) => updateField('human_transfer_number', e.target.value)}
              placeholder="+91..."
              className="crm-saas-input border border-solid border-view-border w-full px-3 py-2.5 text-sm"
            />
          </div>
          <div>
            <label htmlFor="ai-inbound-prompt" className="block font-semibold text-xs text-view-text mb-1.5">Fallback Inbound AI Instructions</label>
            <textarea
              id="ai-inbound-prompt"
              value={settings.incoming_agent_prompt || ''}
              onChange={(e) => updateField('incoming_agent_prompt', e.target.value)}
              className="crm-saas-input border border-solid border-view-border w-full min-h-28 resize-y p-3 text-sm"
            />
          </div>
        </section>
      </fieldset>

      {inboundAnswerUrl && <div className="mb-5 mt-4 rounded-xl border border-solid border-view-border bg-view-canvas p-4">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
          <span className="font-semibold text-xs sm:text-sm text-view-text">
            Plivo Inbound Answer URL (POST)
          </span>
          <button
            type="button"
            onClick={() => {
              navigator.clipboard?.writeText(inboundAnswerUrl).then(() => {
                setCopiedWebhook(true);
                setTimeout(() => setCopiedWebhook(false), 2000);
              }).catch(() => {});
            }}
            className="crm-saas-btn-secondary border border-solid border-view-border px-3 py-1 text-xs cursor-pointer"
          >
            {copiedWebhook ? 'Copied!' : 'Copy Inbound URL'}
          </button>
        </div>
        <code className="block text-[11px] sm:text-xs break-all select-all text-indigo-700 dark:text-indigo-400 font-mono">
          {inboundAnswerUrl}
        </code>
        <p className="text-[11px] text-view-muted mt-1.5 mb-0">
          Set this URL on the Plivo application assigned to your inbound number.
        </p>
      </div>}

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="submit"
          disabled={saving || !current?.settings}
          className="crm-saas-btn-primary border-0 px-5 py-2.5 cursor-pointer text-sm disabled:opacity-60"
        >
          {saving ? 'Saving…' : 'Save Incoming Settings'}
        </button>
        {saveStatus && (
          <span role={saveStatus.error ? 'alert' : 'status'} className={`text-sm font-medium ${saveStatus.error ? 'text-red-600 dark:text-red-400' : 'text-emerald-700 dark:text-emerald-400'}`}>
            {saveStatus.message}
          </span>
        )}
      </div>
    </form>
  );
}

// ── Campaigns ────────────────────────────────────────────────────────
function readCrmDefaultPageSize() {
  try {
    const raw = typeof window !== 'undefined' ? window.localStorage.getItem('crmPageNavSettings') : null;
    if (!raw) return 25;
    const parsed = JSON.parse(raw);
    const def = parsed?.defaultPageSize;
    if (def === 'All') return 100000;
    const n = parseInt(def, 10);
    return Number.isFinite(n) && n > 0 ? n : 25;
  } catch {
    return 25;
  }
}

function useCrmPageSize(onPageChange) {
  const [pageSize, setPageSize] = useState(25);
  useEffect(() => {
    const sync = () => {
      setPageSize(readCrmDefaultPageSize());
      onPageChange(1);
    };
    const t = setTimeout(sync, 0);
    window.addEventListener('crm_page_nav_updated', sync);
    window.addEventListener('crm_config_updated', sync);
    window.addEventListener('storage', sync);
    return () => {
      clearTimeout(t);
      window.removeEventListener('crm_page_nav_updated', sync);
      window.removeEventListener('crm_config_updated', sync);
      window.removeEventListener('storage', sync);
    };
  }, [onPageChange]);
  return [pageSize, setPageSize];
}

function CampaignsTab({ tenantId, onSelectCampaign }) {
  const [campaigns, setCampaigns] = useState([]);
  const [campaignListState, setCampaignListState] = useState('loading');
  const [agents, setAgents] = useState([]);
  const defaults = AI_CAMPAIGN_WIDTHS;
  const [widths, setWidths] = useTableWidths('ai-campaigns-column-widths', defaults);
  const setWidth = (index, width) => setWidths((current) => current.map((item, i) => (i === index ? width : item)));
  const [wrapText, setWrapText] = useState(true);
  const [freezeFirstCol, setFreezeFirstCol] = useState(true);
  const [showCreate, setShowCreate] = useState(false);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState('');
  const [deletingId, setDeletingId] = useState(null);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useCrmPageSize(setCurrentPage);
  const [tableView, setTableView] = useTableViewPreference(CAMPAIGN_LIST_VIEW_ID);
  const isTable = tableView === 'table';
  const { viewport, columnWidths, tableWidth } = useCampaignTableFit(widths, CAMPAIGN_FLEX_COLUMNS, isTable && !showCreate && campaignListState === 'ready' && campaigns.length > 0);
  const [newCampaign, setNewCampaign] = useState({
    name: '',
    language: 'Hindi',
    script: '',
    agent_id: '',
    voice_mode: 'xml_turn',
    max_concurrent_calls: 1,
  });

  const loadCampaigns = useCallback(() => {
    const q = tenantId ? `?tenantId=${encodeURIComponent(tenantId)}` : '';
    readAiCallResponse(`/api/ai/campaigns${q}`, 'Could not load campaigns')
      .then((d) => {
        setCampaigns(d.campaigns || []);
        setCampaignListState('ready');
      })
      .catch(() => setCampaignListState('error'));
    fetch(`/api/ai/agents${q}`).then((r) => r.json()).then((d) => setAgents(d.agents || [])).catch(() => {});
  }, [tenantId]);

  useEffect(() => {
    loadCampaigns();
  }, [showCreate, loadCampaigns]);

  const handleCreate = async () => {
    setCreating(true);
    setCreateError('');
    try {
      const r = await fetch('/api/ai/campaign/create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          campaign_name: newCampaign.name,
          language: newCampaign.language,
          script: newCampaign.script,
          agent_id: newCampaign.agent_id || null,
          voice_mode: newCampaign.voice_mode,
          max_concurrent_calls: Number(newCampaign.max_concurrent_calls) || 1,
          tenantId,
        }),
      });
      const d = await r.json();
      if (!r.ok || !d.success) throw new Error(d.error || 'Failed to create campaign');
      setShowCreate(false);
      onSelectCampaign(d.campaign.id);
    } catch (error) {
      setCreateError(error.message || 'Failed to create campaign');
    } finally {
      setCreating(false);
    }
  };

  const handleDeleteCampaign = async (campaign) => {
    const ok = await crmConfirm(
      `Delete campaign "${campaign.campaign_name}" (${campaign.total_contacts || 0} contacts)?\n\nAll contacts inside this campaign will be removed. Historical call logs & transcripts remain preserved.`
    );
    if (!ok) return;
    setDeletingId(campaign.id);
    try {
      const r = await fetch(campaignResource(campaign.id, tenantId, 'campaign'), {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ deleteCampaign: true }),
      });
      const d = await r.json();
      if (!r.ok || !d.success) {
        alert(d.error || 'Failed to delete campaign');
        return;
      }
      loadCampaigns();
    } catch {
      alert('Failed to delete campaign');
    } finally {
      setDeletingId(null);
    }
  };

  if (showCreate) {
    return (
      <div className="crm-saas-card p-3.5 md:p-7 max-w-[820px]">
        <h3 className="mb-4 md:mb-5 mt-0 flex items-center gap-2 text-[15px] md:text-lg font-bold text-view-text tracking-tight">
          <button type="button" disabled={creating} onClick={() => { setShowCreate(false); setCreateError(''); }} aria-label="Back to campaigns" className="bg-transparent border-0 cursor-pointer text-view-muted hover:text-view-text p-1 rounded-lg">
            <ArrowLeft size={18} />
          </button>
          <span>Create New AI Calling Campaign</span>
        </h3>

        <input
          placeholder="Campaign Name *"
          value={newCampaign.name}
          onChange={(e) => setNewCampaign({ ...newCampaign, name: e.target.value })}
          className="crm-saas-input border border-solid border-view-border w-full px-3 py-3 mb-4 text-sm"
        />

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 mb-4">
          <div>
            <label className="block text-xs font-semibold text-view-text mb-1">Bind AI Voice Agent</label>
            <select
              value={newCampaign.agent_id}
              onChange={(e) => {
                const aid = e.target.value;
                const ag = agents.find((a) => a.id === aid);
                setNewCampaign({
                  ...newCampaign,
                  agent_id: aid,
                  ...(ag?.language ? { language: ag.language } : {}),
                  ...(ag?.voice_mode ? { voice_mode: ag.voice_mode } : {}),
                });
              }}
              className="crm-saas-input border border-solid border-view-border w-full px-3 py-2.5 text-sm"
            >
              <option value="">Custom Script Only</option>
              {agents.map((a) => (
                <option key={a.id} value={a.id}>{a.name} ({a.knowledge_mode})</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-view-text mb-1">Voice Transport Mode</label>
            <select
              value={newCampaign.voice_mode}
              onChange={(e) => setNewCampaign({ ...newCampaign, voice_mode: e.target.value })}
              className="crm-saas-input border border-solid border-view-border w-full px-3 py-2.5 text-sm"
            >
              <option value="xml_turn">Native Plivo XML + RAG</option>
              <option value="stream_ws">WebSocket Stream (bom1)</option>
              <option value="plivo_agent">Legacy Plivo Agent</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-view-text mb-1">Language</label>
            <select
              value={newCampaign.language}
              onChange={(e) => setNewCampaign({ ...newCampaign, language: e.target.value })}
              className="crm-saas-input border border-solid border-view-border w-full px-3 py-2.5 text-sm"
            >
              {VOICE_LANGUAGE_OPTIONS.map((lang) => (
                <option key={lang.id} value={lang.id}>{lang.label}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-view-text mb-1">Simultaneous Calls</label>
            <select
              value={newCampaign.max_concurrent_calls}
              onChange={(e) => setNewCampaign({ ...newCampaign, max_concurrent_calls: Number(e.target.value) })}
              className="crm-saas-input border border-solid border-view-border w-full px-3 py-2.5 text-sm"
            >
              <option value={1}>1 Call at a time (Sequential)</option>
              <option value={2}>2 Parallel Calls</option>
              <option value={3}>3 Parallel Calls</option>
              <option value={5}>5 Parallel Calls</option>
              <option value={10}>10 Parallel Calls (Fast)</option>
            </select>
          </div>
        </div>

        <textarea
          placeholder="AI Script / Opening Context (optional if an AI Agent is selected)"
          value={newCampaign.script}
          onChange={(e) => setNewCampaign({ ...newCampaign, script: e.target.value })}
          className="crm-saas-input border border-solid border-view-border w-full h-[140px] p-3 mb-4 text-sm"
        />
        {createError && <p role="alert" className="my-3 text-sm font-medium text-red-600 dark:text-red-400">{createError}</p>}
        <button
          type="button"
          onClick={handleCreate}
          disabled={creating}
          className="px-6 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl border-0 cursor-pointer font-semibold text-sm shadow-xs transition disabled:opacity-60"
        >
          {creating ? 'Creating…' : 'Create Campaign'}
        </button>
      </div>
    );
  }

  const totalPages = Math.max(1, Math.ceil(campaigns.length / Math.max(1, pageSize)));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedCampaigns = campaigns.slice((safePage - 1) * pageSize, safePage * pageSize);

  return (
    <div className="crm-saas-card min-w-0 p-2.5 md:p-5">
      <div className="mb-3 md:mb-4 flex flex-wrap items-center gap-2">
        <h2 className="m-0 mr-2 text-[15px] md:text-lg font-bold text-view-text tracking-tight tabular-nums">Campaigns{campaignListState === 'ready' && ` (${campaigns.length})`}</h2>
        {isTable && <div className="flex max-w-full flex-nowrap overflow-x-auto whitespace-nowrap no-scrollbar md:flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setWrapText((v) => !v)}
            className={`inline-flex shrink-0 whitespace-nowrap items-center gap-1 px-2.5 py-1.5 rounded-lg border border-solid text-xs font-semibold cursor-pointer transition ${
              wrapText
                ? 'bg-accent/12 text-view-accent border-accent/35'
                : 'bg-view-canvas text-view-text border-view-border hover:bg-view-raised'
            }`}
          >
            <WrapText size={13} /> <span>{wrapText ? 'Wrap: On' : 'Wrap: Off'}</span>
          </button>
          <button
            type="button"
            onClick={() => setFreezeFirstCol((v) => !v)}
            className={`inline-flex shrink-0 whitespace-nowrap items-center gap-1 px-2.5 py-1.5 rounded-lg border border-solid text-xs font-semibold cursor-pointer transition ${
              freezeFirstCol
                ? 'bg-accent/12 text-view-accent border-accent/35'
                : 'bg-view-canvas text-view-text border-view-border hover:bg-view-raised'
            }`}
          >
            <Pin size={13} /> <span>{freezeFirstCol ? 'Freeze: On' : 'Freeze Col'}</span>
          </button>
          <button
            type="button"
            onClick={() => setWidths(defaults)}
            className="inline-flex shrink-0 whitespace-nowrap items-center gap-1 px-2.5 py-1.5 rounded-lg border border-solid border-view-border bg-view-canvas text-view-text hover:bg-view-raised text-xs font-semibold cursor-pointer transition"
          >
            <RotateCcw size={12} /> <span>Reset Cols</span>
          </button>
        </div>}
        <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
          <button
            type="button"
            onClick={() => setShowCreate(true)}
            className="crm-saas-btn-primary border-0 inline-flex items-center gap-1.5 px-4 py-2 cursor-pointer text-sm"
          >
            <Plus size={16} /> <span>New Campaign</span>
          </button>
          <TableViewToggle view={tableView} onChange={setTableView} />
        </div>
      </div>
      {campaignListState === 'loading' ? (
        <p role="status" className="m-0 rounded-xl border border-solid border-view-border py-8 text-center text-sm text-view-muted">Loading campaigns…</p>
      ) : campaignListState === 'error' ? (
        <div className="rounded-xl border border-solid border-view-border p-6 text-center">
          <p role="alert" className="mt-0 mb-3 text-sm text-view-muted">Campaigns could not be loaded.</p>
          <button type="button" className="crm-saas-btn-secondary border border-solid border-view-border px-3 py-2 text-sm cursor-pointer" onClick={() => { setCampaignListState('loading'); loadCampaigns(); }}>Retry</button>
        </div>
      ) : campaigns.length === 0 ? (
        <p className="m-0 rounded-xl border border-solid border-view-border py-8 text-center text-sm text-view-muted">No campaigns yet. Select New Campaign to get started.</p>
      ) : (
      <div ref={viewport} tabIndex={isTable ? 0 : undefined} role={isTable ? 'region' : undefined} aria-label={isTable ? 'Campaigns table' : undefined} className={isTable ? 'min-w-0 max-w-full max-h-[65vh] overflow-auto rounded-xl border border-solid border-view-border' : 'min-w-0'}>
        <MobileTableView id={CAMPAIGN_LIST_VIEW_ID} view={tableView} hideToggle>
        <table data-column-resize-managed="true" style={{ width: tableWidth }} className="table-fixed border-separate border-spacing-0">
          <colgroup>{columnWidths.map((width, index) => <col key={index} style={{ width }} />)}</colgroup>
          <thead className={STICKY_THEAD_CLASS}>
            <tr className="text-left text-view-muted border-b border-solid border-view-border">
              {['Campaign Name', 'Status', 'Contacts', 'Interested', 'Actions'].map((label, index) => (
                <ResizableHeader key={label} node={TILE_COLUMN_HEADER} label={label} index={index} width={widths[index]} defaultWidth={defaults[index]} onWidth={setWidth} stickyLeft={freezeFirstCol && index === 0}>
                  {label}
                </ResizableHeader>
              ))}
            </tr>
          </thead>
          <tbody>
            {paginatedCampaigns.map((c) => (
              <tr key={c.id} className="border-t border-solid border-view-border hover:bg-view-raised/50 transition">
                <td
                  className={`py-3.5 px-3.5 font-semibold text-view-text ${
                    wrapText ? 'whitespace-normal [overflow-wrap:anywhere]' : 'whitespace-nowrap'
                  } ${freezeFirstCol ? 'sticky left-0 z-[5] bg-view-surface shadow-[2px_0_5px_-2px_rgba(0,0,0,0.08)]' : ''}`}
                >
                  <div className={wrapText ? '' : 'truncate'}>{c.campaign_name}</div>
                  <div className="flex flex-wrap gap-1.5 mt-1 font-normal text-[11px] text-view-muted">
                    {c.agent?.name && <span>Agent: {c.agent.name}</span>}
                    <span>• {c.voice_mode || 'xml_turn'}</span>
                    {c.language && <span>• {c.language}</span>}
                  </div>
                </td>
                <td className="py-3.5 px-3.5">
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold capitalize border border-solid ${
                      c.status === 'running'
                        ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-400 border-emerald-500/25'
                        : c.status === 'completed'
                          ? 'bg-indigo-500/12 text-indigo-700 dark:text-indigo-400 border-indigo-500/25'
                          : 'bg-raised text-ink border-line'
                    }`}
                  >
                    {c.status}
                  </span>
                </td>
                <td className="py-3.5 px-3.5 text-view-text tabular-nums font-medium">{c.completed_calls} / {c.total_contacts}</td>
                <td className="py-3.5 px-3.5 text-emerald-700 dark:text-emerald-400 font-semibold tabular-nums">{c.interested_count}</td>
                <td className="py-3.5 px-3.5">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onSelectCampaign(c.id)}
                      className="px-3 py-1.5 rounded-lg cursor-pointer font-semibold text-xs border border-solid border-accent/25 bg-accent/12 text-view-accent hover:bg-accent/18 transition"
                    >
                      Manage
                    </button>
                    <button
                      type="button"
                      disabled={deletingId === c.id}
                      onClick={() => handleDeleteCampaign(c)}
                      title="Delete Campaign"
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg cursor-pointer font-semibold text-xs border border-solid border-red-500/25 bg-red-500/12 text-red-700 dark:text-red-400 hover:bg-red-500/20 transition disabled:opacity-50"
                    >
                      {deletingId === c.id ? <Loader2 size={12} className="animate-spin" /> : <Trash2 size={12} />}
                      <span>Delete</span>
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table></MobileTableView>
      </div>
      )}
      {campaignListState === 'ready' && campaigns.length > 0 && (
        <StandardTablePagination
          currentPage={safePage}
          totalRecords={campaigns.length}
          pageSize={pageSize}
          onPageChange={setCurrentPage}
          onPageSizeChange={(n) => {
            setPageSize(n);
            setCurrentPage(1);
          }}
          style={{ marginTop: '12px', border: '1px solid var(--spc-view-border)', borderRadius: '10px' }}
        />
      )}
    </div>
  );
}

function ContactLeadDetailModal({ item, onClose }) {
  if (!item) return null;
  const ld = item.lead_details || item;
  const isLead = item.source_type === 'leads' || Boolean(ld.lead_id || ld.lead_ref_id);
  const businessName = ld.company_name || item.company_name || '';
  const cpNames = Array.isArray(ld.cp_names) && ld.cp_names.length > 0
    ? ld.cp_names
    : [ld.cp1_name || item.name, ld.cp2_name, ld.cp3_name].filter(Boolean);
  const allPhones = Array.isArray(ld.all_contacts) && ld.all_contacts.length > 0
    ? ld.all_contacts
    : (item.mobile ? [{ label: 'Primary Mobile', number: item.mobile, group: 'cp' }] : []);
  const bizEmails = Array.isArray(ld.business_emails) ? ld.business_emails : [];
  const cpEmails = Array.isArray(ld.cp_emails) ? ld.cp_emails : [];
  const locationParts = [ld.address, ld.city, ld.tehsil, ld.block, ld.district || item.district, ld.state || item.state, ld.pin_code].filter(Boolean);

  return (
    <div className="crm-saas-modal-backdrop z-[60]" onClick={onClose}>
      <div
        className="crm-saas-modal w-full max-w-3xl max-h-[88vh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-3.5 md:px-5 py-3 md:py-4 border-b border-solid border-view-border flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="m-0 text-[15px] md:text-base font-bold text-view-text truncate">{businessName || cpNames[0] || item.mobile || 'Contact Details'}</h3>
              {ld.lead_ref_id && (
                <span className="px-2 py-0.5 rounded-md bg-raised text-ink border border-solid border-line text-[11px] font-mono font-semibold">
                  Ref: {ld.lead_ref_id}
                </span>
              )}
              {ld.our_company && (
                <span className="px-2 py-0.5 rounded-md bg-amber-500/12 text-amber-700 dark:text-amber-400 border border-solid border-amber-500/25 text-[11px] font-semibold">{ld.our_company}</span>
              )}
              {ld.stage && (
                <span className="px-2 py-0.5 rounded-md bg-indigo-500/12 text-indigo-700 dark:text-indigo-400 border border-solid border-indigo-500/25 text-[11px] font-semibold">
                  {ld.stage_breadcrumb || ld.stage}
                </span>
              )}
            </div>
            <p className="hidden md:block m-0 mt-1 text-xs text-view-muted">
              {isLead ? 'Full CRM Lead Profile (Business, Contact Persons, Contacts & Pipeline)' : 'Campaign Contact Details'}
            </p>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg bg-transparent border-0 text-view-muted hover:text-view-text cursor-pointer">
            <X size={18} />
          </button>
        </div>

        <div className="flex-1 overflow-auto p-3.5 md:p-5 grid grid-cols-1 md:grid-cols-2 gap-3 md:gap-4 text-xs">
          <div className="p-3 md:p-3.5 rounded-xl border border-solid border-view-border bg-view-canvas">
            <div className="font-bold text-xs uppercase tracking-wide text-view-muted mb-2.5 flex items-center gap-1.5">
              <Building2 size={14} /> Business / Firm Details
            </div>
            <dl className="m-0 grid grid-cols-1 sm:grid-cols-[120px_1fr] gap-y-1 sm:gap-y-1.5 gap-x-2">
              <dt className="text-view-muted">Business Name</dt>
              <dd className="m-0 font-semibold text-view-text">{businessName || '—'}</dd>
              <dt className="text-view-muted">Business Type</dt>
              <dd className="m-0 text-view-text">{ld.business_type || '—'}</dd>
              <dt className="text-view-muted">GSTIN</dt>
              <dd className="m-0 font-mono text-view-text">{ld.business_gst || '—'}</dd>
              <dt className="text-view-muted">Lead Source</dt>
              <dd className="m-0 text-view-text">{[ld.source, ld.source_name].filter(Boolean).join(' • ') || item.custom_3 || '—'}</dd>
              <dt className="text-view-muted">Lead Date</dt>
              <dd className="m-0 text-view-text tabular-nums">{ld.lead_date || '—'}</dd>
              <dt className="text-view-muted">Client Status</dt>
              <dd className="m-0 text-view-text">{[ld.client_status, ld.priority].filter(Boolean).join(' • ') || '—'}</dd>
              <dt className="text-view-muted">Business Email</dt>
              <dd className="m-0 break-all text-view-text">{bizEmails.join(', ') || '—'}</dd>
            </dl>
          </div>

          <div className="p-3.5 rounded-xl border border-solid border-view-border bg-view-canvas">
            <div className="font-bold text-xs uppercase tracking-wide text-view-muted mb-2.5 flex items-center gap-1.5">
              <User size={14} /> Contact Persons (CP1 / CP2 / CP3)
            </div>
            {Array.isArray(ld.contact_persons) && ld.contact_persons.length > 0 ? (
              <div className="flex flex-col gap-2">
                {ld.contact_persons.map((cp) => (
                  <div key={cp.slot} className="p-2.5 rounded-lg border border-solid border-view-border bg-view-surface">
                    <div className="font-semibold text-view-text">
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-raised text-ink border border-solid border-line mr-1.5">{cp.slot}</span>
                      {cp.name || <span className="text-view-muted italic font-normal">CP Name not specified</span>}
                    </div>
                    {cp.phones?.length > 0 && (
                      <div className="text-view-muted mt-1 tabular-nums">Phones: {cp.phones.join(', ')}</div>
                    )}
                    {cp.emails?.length > 0 && (
                      <div className="text-view-muted mt-0.5 break-all">Email: {cp.emails.join(', ')}</div>
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <dl className="m-0 grid grid-cols-[110px_1fr] gap-y-1.5 gap-x-2">
                <dt className="text-view-muted">CP Name(s)</dt>
                <dd className="m-0 font-semibold text-view-text">{cpNames.join(', ') || <span className="text-view-muted italic font-normal">Not specified in CRM Lead</span>}</dd>
                <dt className="text-view-muted">CP Email</dt>
                <dd className="m-0 break-all text-view-text">{cpEmails.join(', ') || '—'}</dd>
              </dl>
            )}
          </div>

          <div className="p-3.5 rounded-xl border border-solid border-view-border bg-view-canvas">
            <div className="font-bold text-xs uppercase tracking-wide text-view-muted mb-2.5 flex items-center gap-1.5 tabular-nums">
              <Phone size={14} /> All Phone Numbers ({allPhones.length})
            </div>
            {allPhones.length === 0 ? (
              <div className="text-view-muted">No valid 10-digit phone numbers available.</div>
            ) : (
              <div className="flex flex-col gap-1.5">
                {allPhones.map((p, idx) => (
                  <div key={`${p.key || p.number}-${idx}`} className="flex items-center justify-between gap-2">
                    <span className={`px-1.5 py-0.5 rounded text-[10px] font-semibold border border-solid ${p.group === 'business' ? 'bg-blue-500/12 text-blue-700 dark:text-blue-400 border-blue-500/25' : 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-400 border-emerald-500/25'}`}>
                      {p.label}
                    </span>
                    <span className="font-mono font-semibold text-view-text tabular-nums">{p.number}</span>
                  </div>
                ))}
              </div>
            )}
            {(bizEmails.length > 0 || cpEmails.length > 0) && (
              <div className="mt-3 pt-2 border-t border-solid border-view-border flex items-start gap-1.5">
                <Mail size={13} className="text-view-muted shrink-0 mt-0.5" />
                <div className="break-all text-view-muted">{[...bizEmails, ...cpEmails].join(', ')}</div>
              </div>
            )}
          </div>

          <div className="p-3.5 rounded-xl border border-solid border-view-border bg-view-canvas">
            <div className="font-bold text-xs uppercase tracking-wide text-view-muted mb-2.5 flex items-center gap-1.5">
              <MapPin size={14} /> Location &amp; Requirement
            </div>
            <dl className="m-0 grid grid-cols-[110px_1fr] gap-y-1.5 gap-x-2">
              <dt className="text-view-muted">Location</dt>
              <dd className="m-0 text-view-text">{locationParts.join(', ') || '—'}</dd>
              <dt className="text-view-muted">Requirement</dt>
              <dd className="m-0 font-medium text-view-text">{ld.product_interest || item.product_interest || '—'}</dd>
              <dt className="text-view-muted">Investment</dt>
              <dd className="m-0 text-view-text">{ld.investment || '—'}</dd>
              <dt className="text-view-muted">Timeline</dt>
              <dd className="m-0 text-view-text">{ld.buying_timeline || '—'}</dd>
              {item.call_status && (
                <>
                  <dt className="text-view-muted">Call Status</dt>
                  <dd className="m-0 font-semibold text-view-text">{item.call_status}{item.ai_result ? ` • ${item.ai_result}` : ''}</dd>
                </>
              )}
              {item.summary && (
                <>
                  <dt className="text-view-muted">AI Summary</dt>
                  <dd className="m-0 text-view-text">{item.summary}</dd>
                </>
              )}
            </dl>
          </div>
        </div>

        <div className="px-5 py-3 border-t border-solid border-view-border flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="crm-saas-btn-secondary border border-solid border-view-border px-4 py-1.5 text-xs cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}

function CampaignImportModal({ campaignId, tenantId, source, onClose, onImported }) {
  const isLeads = source === 'leads';
  const [previewWidths, setPreviewWidths] = useTableWidths('ai-campaign-import-preview-widths', IMPORT_PREVIEW_WIDTHS);
  const changePreviewWidth = (index, width) => setPreviewWidths((current) => current.map((item, i) => i === index ? width : item));
  const { viewport, columnWidths, tableWidth } = useCampaignTableFit(previewWidths, IMPORT_FLEX_COLUMNS, true);
  const [loading, setLoading] = useState(true);
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState('');
  const [payload, setPayload] = useState(null);
  const [selectedIds, setSelectedIds] = useState(new Set());
  const [detailItem, setDetailItem] = useState(null);

  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState('100');
  const [stage, setStage] = useState('');
  const [stateFilter, setStateFilter] = useState('');
  const [districtFilter, setDistrictFilter] = useState('');
  const [ourCompany, setOurCompany] = useState('');
  const [sourceName, setSourceName] = useState('');
  const [businessType, setBusinessType] = useState('');
  const [hideAdded, setHideAdded] = useState(false);
  const [excludeDrafts, setExcludeDrafts] = useState(false);
  const [contactScope, setContactScope] = useState('all');
  const [groupId, setGroupId] = useState('');
  const [branch, setBranch] = useState('all');

  const loadPreview = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const qs = new URLSearchParams({
        campaign_id: campaignId,
        source,
        page: String(page),
        limit,
      });
      if (tenantId) qs.set('tenantId', tenantId);
      if (search.trim()) qs.set('search', search.trim());
      if (hideAdded) qs.set('hideAdded', '1');
      if (isLeads) {
        if (stage) qs.set('stage', stage);
        if (stateFilter) qs.set('state', stateFilter);
        if (districtFilter) qs.set('district', districtFilter);
        if (ourCompany) qs.set('ourCompany', ourCompany);
        if (sourceName) qs.set('sourceName', sourceName);
        if (businessType) qs.set('businessType', businessType);
        if (excludeDrafts) qs.set('excludeDrafts', '1');
      } else {
        qs.set('contactScope', contactScope);
        if (groupId) qs.set('groupId', groupId);
        if (branch && branch !== 'all') qs.set('branch', branch);
      }
      const res = await fetch(`/api/ai/campaign/upload-contacts?${qs.toString()}`);
      const json = await res.json();
      if (!res.ok || !json.success) {
        setError(json.error || 'Could not load source records');
        setPayload(null);
        return;
      }
      setPayload(json);
      setSelectedIds(new Set());
    } catch (err) {
      setError(err?.message || 'Failed to load preview');
    } finally {
      setLoading(false);
    }
  }, [
    campaignId,
    tenantId,
    source,
    page,
    limit,
    search,
    hideAdded,
    isLeads,
    stage,
    stateFilter,
    districtFilter,
    ourCompany,
    sourceName,
    businessType,
    excludeDrafts,
    contactScope,
    groupId,
    branch,
  ]);

  useEffect(() => {
    const timer = setTimeout(loadPreview, search ? 280 : 0);
    return () => clearTimeout(timer);
  }, [loadPreview, search]);

  const items = payload?.items || [];
  const readyItems = items.filter((i) => !i.alreadyInCampaign && i.hasValidMobile !== false);
  const selectedContacts = readyItems.filter((i) => selectedIds.has(i.id));
  const allReadySelected = readyItems.length > 0 && selectedContacts.length === readyItems.length;
  const totalPages = payload?.totalPages || 1;
  const totalMatched = payload?.totalMatched ?? 0;
  const districtOptions = stateFilter && INDIAN_DISTRICTS_MAP[stateFilter] ? INDIAN_DISTRICTS_MAP[stateFilter] : [];

  const resetFilters = () => {
    setSearch('');
    setStage('');
    setStateFilter('');
    setDistrictFilter('');
    setOurCompany('');
    setSourceName('');
    setBusinessType('');
    setHideAdded(false);
    setExcludeDrafts(false);
    setContactScope('all');
    setGroupId('');
    setBranch('all');
    setPage(1);
  };

  const toggleAll = () => {
    if (allReadySelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(readyItems.map((i) => i.id)));
    }
  };

  const toggleOne = (id) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleConfirmImport = async () => {
    if (selectedContacts.length === 0) return;
    setImporting(true);
    setError('');
    try {
      const r = await fetch('/api/ai/campaign/upload-contacts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          campaign_id: campaignId,
          tenantId,
          source,
          contacts: selectedContacts,
        }),
      });
      const d = await r.json();
      if (!r.ok || !d.success) {
        setError(d.error || 'Import failed');
        return;
      }
      const skipNote = d.skippedDuplicates > 0 ? ` (${d.skippedDuplicates} duplicates skipped)` : '';
      alert(`Imported ${d.count} contacts from ${isLeads ? 'CRM Leads' : 'Call Contact List'}${skipNote}!`);
      await onImported();
      onClose();
    } catch (err) {
      setError(err?.message || 'Import failed');
    } finally {
      setImporting(false);
    }
  };

  const handleImportAllMatched = async () => {
    if (!isLeads || totalMatched === 0) return;
    const cap = Math.min(totalMatched, 5000);
    const ok = await crmConfirm(
      `Import up to ${cap.toLocaleString('en-IN')} matching CRM Leads (with valid 10-digit numbers) into this campaign?\n\nDuplicates are automatically skipped.`
    );
    if (!ok) return;
    setImporting(true);
    setError('');
    try {
      const r = await fetch('/api/ai/campaign/upload-contacts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          campaign_id: campaignId,
          tenantId,
          source: 'leads',
          importAllMatched: true,
          filters: {
            search: search.trim(),
            stage,
            state: stateFilter,
            district: districtFilter,
            ourCompany,
            sourceName,
            businessType,
            excludeDrafts,
            hideAdded,
          },
        }),
      });
      const d = await r.json();
      if (!r.ok || !d.success) {
        setError(d.error || 'Bulk import failed');
        return;
      }
      const skipNote = d.skippedDuplicates > 0 ? ` (${d.skippedDuplicates} duplicates skipped)` : '';
      alert(`Imported ${d.count} CRM Leads${skipNote}!`);
      await onImported();
      onClose();
    } catch (err) {
      setError(err?.message || 'Bulk import failed');
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="crm-saas-modal-backdrop z-50 p-3 sm:p-4">
      {detailItem && <ContactLeadDetailModal item={detailItem} onClose={() => setDetailItem(null)} />}
      <div
        className="crm-saas-modal w-full max-w-6xl max-h-[90vh] flex flex-col overflow-hidden"
      >
        <div className="px-3.5 md:px-5 py-3 md:py-3.5 border-b border-solid border-view-border flex items-start justify-between gap-3">
          <div>
            <h3 className="m-0 text-[15px] md:text-base font-bold text-view-text flex items-center gap-2">
              {isLeads ? <Users size={18} /> : <Contact size={18} />}
              <span>{isLeads ? 'Import CRM Leads into Campaign' : 'Import from Call Center Contact List'}</span>
            </h3>
            <p className="hidden md:block m-0 mt-1 text-xs text-view-muted">
              {isLeads
                ? 'Shows complete CRM Leads across all records — Business / Firm Name, separated CP1/CP2/CP3 Names, Business & CP Mobiles, Location & Stage.'
                : 'Source: Call Center Contact List (call_contacts & call_contact_groups) — filter Shared/Private contacts by Group & Branch.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg bg-transparent border-0 text-view-muted hover:text-view-text cursor-pointer"
          >
            <X size={18} />
          </button>
        </div>

        <div className="px-3 md:px-5 py-2.5 md:py-3 border-b border-solid border-view-border bg-view-canvas flex flex-wrap items-center gap-2 text-xs">
          <div className="relative w-full sm:w-auto sm:flex-1 min-w-0 sm:min-w-[230px]">
            <Search size={14} className="absolute left-2.5 top-2 text-view-muted" />
            <input
              value={search}
              onChange={(e) => { setSearch(e.target.value); setPage(1); }}
              placeholder={isLeads ? 'Search firm, CP name, mobile, Ref ID, city, requirement...' : 'Search name, mobile, branch, group...'}
              className="crm-saas-input border border-solid border-view-border w-full pl-8 pr-7 py-1.5 text-xs"
            />
            {search && (
              <button
                type="button"
                onClick={() => { setSearch(''); setPage(1); }}
                className="absolute right-2 top-1.5 bg-transparent border-0 text-view-muted hover:text-view-text cursor-pointer p-0.5"
              >
                <X size={12} />
              </button>
            )}
          </div>

          {isLeads ? (
            <>
              <select value={ourCompany} onChange={(e) => { setOurCompany(e.target.value); setPage(1); }} className="crm-saas-input border border-solid border-view-border px-2.5 py-1.5 text-xs w-full sm:w-auto min-w-0">
                <option value="">All Companies</option>
                {(payload?.filters?.companies || []).map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
              <select value={stage} onChange={(e) => { setStage(e.target.value); setPage(1); }} className="crm-saas-input border border-solid border-view-border px-2.5 py-1.5 text-xs w-full sm:w-auto min-w-0 sm:max-w-[165px]">
                <option value="">All Lead Stages</option>
                {(payload?.filters?.stages || []).map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
              <select value={stateFilter} onChange={(e) => { setStateFilter(e.target.value); setDistrictFilter(''); setPage(1); }} className="crm-saas-input border border-solid border-view-border px-2.5 py-1.5 text-xs w-full sm:w-auto min-w-0 sm:max-w-[155px]">
                <option value="">All States</option>
                {(payload?.filters?.states || []).map((st) => <option key={st} value={st}>{st}</option>)}
              </select>
              {districtOptions.length > 0 && (
                <select value={districtFilter} onChange={(e) => { setDistrictFilter(e.target.value); setPage(1); }} className="crm-saas-input border border-solid border-view-border px-2.5 py-1.5 text-xs w-full sm:w-auto min-w-0 sm:max-w-[155px]">
                  <option value="">All Districts</option>
                  {districtOptions.map((d) => <option key={d} value={d}>{d}</option>)}
                </select>
              )}
              <select value={sourceName} onChange={(e) => { setSourceName(e.target.value); setPage(1); }} className="crm-saas-input border border-solid border-view-border px-2.5 py-1.5 text-xs w-full sm:w-auto min-w-0 sm:max-w-[155px]">
                <option value="">All Sources</option>
                {(payload?.filters?.sources || []).map((src) => <option key={src} value={src}>{src}</option>)}
              </select>
              <select value={businessType} onChange={(e) => { setBusinessType(e.target.value); setPage(1); }} className="crm-saas-input border border-solid border-view-border px-2.5 py-1.5 text-xs w-full sm:w-auto min-w-0">
                <option value="">All Business Types</option>
                {(payload?.filters?.businessTypes || []).map((bt) => <option key={bt} value={bt}>{bt}</option>)}
              </select>
            </>
          ) : (
            <>
              <select value={contactScope} onChange={(e) => { setContactScope(e.target.value); setPage(1); }} className="crm-saas-input border border-solid border-view-border px-2.5 py-1.5 text-xs w-full sm:w-auto min-w-0">
                <option value="all">Shared + My Private</option>
                <option value="shared">Shared Directory Only</option>
                <option value="private">My Private Only</option>
              </select>
              <select value={groupId} onChange={(e) => { setGroupId(e.target.value); setPage(1); }} className="crm-saas-input border border-solid border-view-border px-2.5 py-1.5 text-xs w-full sm:w-auto min-w-0">
                <option value="">All Contact Groups</option>
                {(payload?.filters?.groups || []).map((g) => <option key={g.id} value={g.id}>{g.name} ({g.scope})</option>)}
              </select>
              <div className="min-w-0 w-full sm:w-auto sm:min-w-[165px]">
                <UniversalBranchSelect
                  mode="filter"
                  compact
                  value={branch}
                  onChange={(val) => { setBranch(val); setPage(1); }}
                  branches={payload?.filters?.branches || []}
                  allValue="all"
                  allLabel="All Branches"
                  title="FILTER BY BRANCH"
                  portalZIndex={110050}
                />
              </div>
            </>
          )}

          <select value={limit} onChange={(e) => { setLimit(e.target.value); setPage(1); }} className="crm-saas-input border border-solid border-view-border px-2.5 py-1.5 text-xs w-full sm:w-auto min-w-0">
            <option value="50">50 / page</option>
            <option value="100">100 / page</option>
            <option value="250">250 / page</option>
          </select>

          <label className="inline-flex items-center gap-1.5 cursor-pointer select-none px-2.5 py-1.5 rounded-lg border border-solid border-view-border bg-view-surface text-view-text">
            <input type="checkbox" checked={hideAdded} onChange={(e) => { setHideAdded(e.target.checked); setPage(1); }} className="border-0 accent-accent cursor-pointer" />
            <span>Hide Added</span>
          </label>
          {isLeads && (
            <label className="inline-flex items-center gap-1.5 cursor-pointer select-none px-2.5 py-1.5 rounded-lg border border-solid border-view-border bg-view-surface text-view-text">
              <input type="checkbox" checked={excludeDrafts} onChange={(e) => { setExcludeDrafts(e.target.checked); setPage(1); }} className="border-0 accent-accent cursor-pointer" />
              <span>Exclude DRAFT</span>
            </label>
          )}
          <button type="button" onClick={resetFilters} className="crm-saas-btn-secondary border border-solid border-view-border px-2.5 py-1.5 text-xs cursor-pointer">
            Reset
          </button>
        </div>

        <div className="px-5 py-2 border-b border-solid border-view-border flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex flex-wrap items-center gap-2 text-view-text tabular-nums">
            <Filter size={13} className="text-view-muted" />
            <span>
              Total Matched: <strong>{totalMatched.toLocaleString('en-IN')}</strong> • Page{' '}
              <strong>{page}</strong> of <strong>{totalPages}</strong> • Ready on Page:{' '}
              <strong className="text-emerald-700 dark:text-emerald-400">{readyItems.length}</strong> • Already Added on Page:{' '}
              <strong className="text-view-muted">{payload?.alreadyAddedCount ?? 0}</strong>
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            {readyItems.length > 0 && (
              <button
                type="button"
                onClick={toggleAll}
                className="bg-transparent border-0 p-0 text-view-accent text-xs font-semibold cursor-pointer underline"
              >
                {allReadySelected ? 'Clear Page Selection' : `Select Page Ready (${readyItems.length})`}
              </button>
            )}
            {isLeads && totalMatched > readyItems.length && totalMatched > 0 && (
              <button
                type="button"
                disabled={importing}
                onClick={handleImportAllMatched}
                className="px-2.5 py-1 rounded-lg border border-solid border-accent/25 bg-accent/12 text-view-accent hover:bg-accent/18 text-xs font-semibold cursor-pointer transition disabled:opacity-50 tabular-nums"
              >
                Import All Matched ({Math.min(totalMatched, 5000).toLocaleString('en-IN')})
              </button>
            )}
          </div>
        </div>

        {error && (
          <div className="mx-5 mt-3 px-3 py-2 rounded-xl border border-solid border-red-500/25 bg-red-500/12 text-red-700 dark:text-red-400 text-xs font-semibold">
            {error}
          </div>
        )}

        <div ref={viewport} className="min-h-0 min-w-0 flex-1 overflow-auto">
          {loading ? (
            <div className="py-12 text-center text-view-muted text-sm"><Loader2 size={18} className="animate-spin inline-block mr-2" /> Loading {isLeads ? 'CRM Leads' : 'Contact List'}...</div>
          ) : items.length === 0 ? (
            <div className="py-12 text-center text-view-muted text-sm">No matching contacts found for the active filters.</div>
          ) : (
            <table data-column-resize-managed="true" style={{ width: tableWidth }} className="text-xs table-fixed border-separate border-spacing-0">
              <colgroup>{columnWidths.map((width, index) => <col key={index} style={{ width }} />)}</colgroup>
              <thead className={STICKY_THEAD_CLASS}>
                <tr className="text-left border-b border-solid border-view-border text-view-muted">
                  <ResizableHeader label="Selection" index={0} width={previewWidths[0]} defaultWidth={IMPORT_PREVIEW_WIDTHS[0]} onWidth={changePreviewWidth}>
                    <input type="checkbox" aria-label="Select eligible contacts on this page" checked={allReadySelected} onChange={toggleAll} disabled={readyItems.length === 0} className="border-0 accent-accent cursor-pointer" />
                  </ResizableHeader>
                  {(isLeads
                    ? ['Business / Firm Name', 'CP Name(s)', 'Contacts (Biz & CP)', 'Location', 'Requirement & Stage', 'Details']
                    : ['Name', 'Company / Role', 'Mobile & Email', 'Branch & Groups', 'Scope & Status', 'Details']
                  ).map((label, index) => (
                    <ResizableHeader key={label} label={label} index={index + 1} width={previewWidths[index + 1]} defaultWidth={IMPORT_PREVIEW_WIDTHS[index + 1]} onWidth={changePreviewWidth} />
                  ))}
                </tr>
              </thead>
              <tbody>
                {items.map((item) => {
                  const checked = selectedIds.has(item.id);
                  const canSelect = !item.alreadyInCampaign && item.hasValidMobile !== false;
                  const cpDisplay = Array.isArray(item.cp_names) && item.cp_names.length > 0
                    ? item.cp_names.join(', ')
                    : item.name;
                  const extraPhones = (item.all_contacts || []).slice(1);
                  const primaryEmail = (item.business_emails?.[0] || item.cp_emails?.[0] || '');
                  const locText = [item.city, item.district, item.state].filter(Boolean).join(', ') || '—';

                  return (
                    <tr
                      key={item.id}
                      onClick={() => canSelect && toggleOne(item.id)}
                      className={`border-b border-solid border-view-border ${!canSelect ? 'opacity-60' : 'cursor-pointer hover:bg-view-raised/50 transition'}`}
                    >
                      <td className="py-2.5 px-2.5 align-top">
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={!canSelect}
                          onChange={() => {}}
                          className="border-0 accent-accent cursor-pointer"
                        />
                      </td>
                      {isLeads ? (
                        <>
                          <td className="py-2.5 px-2.5 align-top">
                            <div className="font-semibold text-view-text">{item.company_name || <span className="text-view-muted italic font-normal">Individual / No Firm</span>}</div>
                            <div className="flex flex-wrap items-center gap-1.5 mt-0.5 text-[10px] text-view-muted">
                              {item.lead_ref_id && <span className="font-mono">Ref: {item.lead_ref_id}</span>}
                              {item.business_type && <span className="px-1.5 py-0.5 rounded bg-raised text-ink border border-solid border-line">{item.business_type}</span>}
                            </div>
                          </td>
                          <td className="py-2.5 px-2.5 align-top">
                            {cpDisplay ? (
                              <div className="font-medium text-view-text">{cpDisplay}</div>
                            ) : (
                              <span className="text-view-muted italic">—</span>
                            )}
                          </td>
                        </>
                      ) : (
                        <>
                          <td className="py-2.5 px-2.5 align-top font-semibold text-view-text">{item.name || '—'}</td>
                          <td className="py-2.5 px-2.5 align-top text-view-text">{item.company_name || '—'}</td>
                        </>
                      )}
                      <td className="py-2.5 px-2.5 align-top">
                        {item.mobile ? (
                          <div>
                            <div className="tabular-nums font-semibold text-view-text flex items-center gap-1.5">
                              <span>{item.mobile}</span>
                              {item.mobile_label && (
                                <span className={`px-1.5 py-0.5 rounded text-[9px] font-semibold border border-solid ${item.mobile_label.startsWith('Business') ? 'bg-blue-500/12 text-blue-700 dark:text-blue-400 border-blue-500/25' : 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-400 border-emerald-500/25'}`}>
                                  {item.mobile_label.replace(' Mobile 1', '').replace(' Contact ', ' ')}
                                </span>
                              )}
                            </div>
                            {extraPhones.length > 0 && (
                              <div className="text-[10px] text-view-muted mt-0.5 tabular-nums">
                                +{extraPhones.length}: {extraPhones.slice(0, 2).map((p) => p.number).join(', ')}
                              </div>
                            )}
                            {primaryEmail && (
                              <div className="text-[10px] text-view-muted truncate max-w-[180px]" title={primaryEmail}>{primaryEmail}</div>
                            )}
                          </div>
                        ) : (
                          <span className="px-1.5 py-0.5 rounded bg-red-500/12 text-red-700 dark:text-red-400 border border-solid border-red-500/25 text-[10px] font-semibold">No valid 10-digit mobile</span>
                        )}
                      </td>
                      <td className="py-2.5 px-2.5 align-top text-view-muted">
                        {isLeads ? (
                          <span>{locText}</span>
                        ) : (
                          <div>
                            <div>{item.branch_code || 'All Branches'}</div>
                            {item.groups?.length > 0 && <div className="text-[10px] text-indigo-600 dark:text-indigo-400">{item.groups.join(', ')}</div>}
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 px-2.5 align-top">
                        <div className="flex flex-wrap gap-1 items-center">
                          {item.alreadyInCampaign && (
                            <span className="px-2 py-0.5 rounded-full bg-raised text-ink border border-solid border-line text-[10px] font-semibold">Already Added</span>
                          )}
                          {isLeads ? (
                            <>
                              {item.stage && (
                                <span className={`px-1.5 py-0.5 rounded-full text-[10px] font-semibold border border-solid ${item.stage === 'DRAFT' ? 'bg-amber-500/15 text-amber-700 dark:text-amber-400 border-amber-500/30' : 'bg-indigo-500/12 text-indigo-700 dark:text-indigo-400 border-indigo-500/25'}`}>
                                  {item.stage}
                                </span>
                              )}
                              {item.our_company && <span className="px-1.5 py-0.5 rounded-full bg-amber-500/12 text-amber-700 dark:text-amber-400 border border-solid border-amber-500/25 text-[10px] font-semibold">{item.our_company}</span>}
                              {(item.source_name || item.source) && (
                                <span className="px-1.5 py-0.5 rounded-full bg-raised text-ink border border-solid border-line text-[10px]">{item.source_name || item.source}</span>
                              )}
                              {item.product_interest && <div className="w-full text-[11px] text-view-muted mt-0.5">{item.product_interest}</div>}
                            </>
                          ) : (
                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border border-solid ${item.scope === 'private' ? 'bg-amber-500/12 text-amber-700 dark:text-amber-400 border-amber-500/25' : 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-400 border-emerald-500/25'}`}>
                              {item.scope}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-2.5 px-2.5 align-top text-right" onClick={(e) => e.stopPropagation()}>
                        <button
                          type="button"
                          onClick={() => setDetailItem(item)}
                          className="crm-saas-btn-secondary border border-solid border-view-border inline-flex items-center gap-1 px-2 py-1 text-[11px] cursor-pointer"
                        >
                          <Eye size={12} /> View
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>

        <div className="px-3 md:px-5 py-2.5 md:py-3 border-t border-solid border-view-border flex flex-wrap items-center justify-between gap-2.5 md:gap-3">
          <div className="flex items-center gap-2 text-xs">
            <button
              type="button"
              disabled={page <= 1 || loading}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="crm-saas-btn-secondary border border-solid border-view-border inline-flex items-center gap-1 px-2.5 py-1.5 text-xs cursor-pointer disabled:opacity-45"
            >
              <ChevronLeft size={13} /> Prev
            </button>
            <span className="tabular-nums text-view-muted">
              Page <strong>{page}</strong> / <strong>{totalPages}</strong>
            </span>
            <button
              type="button"
              disabled={page >= totalPages || loading}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="crm-saas-btn-secondary border border-solid border-view-border inline-flex items-center gap-1 px-2.5 py-1.5 text-xs cursor-pointer disabled:opacity-45"
            >
              Next <ChevronRight size={13} />
            </button>
            <span className="hidden sm:inline ml-2 text-view-muted tabular-nums">
              Selected on page: <strong>{selectedContacts.length}</strong> (duplicates automatically skipped)
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="crm-saas-btn-secondary border border-solid border-view-border px-4 py-2 text-xs cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={importing || selectedContacts.length === 0}
              onClick={handleConfirmImport}
              className="crm-saas-btn-primary border-0 inline-flex items-center gap-1.5 px-4 py-2 text-xs cursor-pointer disabled:opacity-50 tabular-nums"
            >
              {importing ? <Loader2 size={14} className="animate-spin" /> : null}
              <span>{importing ? 'Importing...' : `Import Selected (${selectedContacts.length})`}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

// ── Campaign Detail ────────────────────────────────────────────────
function CampaignDetail({ id, tenantId, onBack }) {
  const [data, setData] = useState(null);
  const [dialing, setDialing] = useState(false);
  const [batchConcurrency, setBatchConcurrency] = useState(null);
  const [busyAction, setBusyAction] = useState(false);
  const [importModalSource, setImportModalSource] = useState(null);
  const [detailItem, setDetailItem] = useState(null);
  const [csvPreview, setCsvPreview] = useState(null);
  const [csvWidths, setCsvWidths] = useTableWidths('ai-campaign-csv-preview-widths', CSV_PREVIEW_WIDTHS);
  const changeCsvWidth = (index, width) => setCsvWidths((current) => current.map((item, i) => i === index ? width : item));
  const { viewport: csvViewport, columnWidths: csvColumnWidths, tableWidth: csvTableWidth } =
    useCampaignTableFit(csvWidths, CSV_FLEX_COLUMNS, Boolean(csvPreview?.validCount));
  const [contactSearch, setContactSearch] = useState('');
  const [sourceFilter, setSourceFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [selectedContactIds, setSelectedContactIds] = useState(new Set());
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useCrmPageSize(setCurrentPage);
  const defaults = AI_CONTACT_WIDTHS;
  const [widths, setWidths] = useTableWidths('ai-contacts-v3-widths', defaults);
  const setWidth = (index, width) => setWidths((current) => current.map((item, i) => (i === index ? width : item)));
  const [contactWrapText, setContactWrapText] = useState(true);
  const [contactFreezeCol, setContactFreezeCol] = useState(true);
  const [tableView, setTableView] = useTableViewPreference(CAMPAIGN_CONTACTS_VIEW_ID);
  const [campaignAction, setCampaignAction] = useState('');
  const [campaignFeedback, setCampaignFeedback] = useState(null);
  const isTable = tableView === 'table';
  const { viewport, columnWidths, tableWidth } = useCampaignTableFit(widths, CONTACT_FLEX_COLUMNS, isTable && Boolean(data?.campaign));

  const fetchDetail = useCallback(async () => {
    const res = await fetch(campaignResource(id, tenantId));
    const json = await res.json();
    if (!res.ok || !json.campaign) throw new Error(json.error || 'Could not refresh campaign.');
    setData(json);
    setSelectedContactIds(new Set());
    return json.campaign;
  }, [id, tenantId]);

  useEffect(() => {
    fetch(campaignResource(id, tenantId))
      .then((response) => response.json())
      .then(setData)
      .catch(() => setData({ error: 'Could not load campaign' }));
  }, [id, tenantId]);

  const handleUpload = (e) => {
    const file = e.target.files[0];
    if (!file) return;
    Papa.parse(file, {
      header: true,
      skipEmptyLines: true,
      transformHeader: (h) => h.trim(),
      complete: (results) => {
        const rawRows = results.data || [];
        const previewMapped = rawRows.map((row) => mapCsvOrSubmittedContact(row, 'csv')).filter(Boolean);
        setCsvPreview({
          fileName: file.name,
          headers: results.meta?.fields || [],
          totalRows: rawRows.length,
          validCount: previewMapped.length,
          invalidCount: rawRows.length - previewMapped.length,
          sample: previewMapped.slice(0, 8),
          rawRows,
        });
      },
    });
  };

  const confirmCsvUpload = async () => {
    if (!csvPreview || csvPreview.validCount === 0) return;
    setBusyAction(true);
    try {
      const r = await fetch('/api/ai/campaign/upload-contacts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ campaign_id: id, tenantId, source: 'csv', contacts: csvPreview.rawRows }),
      });
      const d = await r.json();
      if (d.success) {
        const skipNote = d.skippedDuplicates > 0 ? ` (${d.skippedDuplicates} duplicates skipped)` : '';
        alert(`Uploaded ${d.count} valid contacts${skipNote}!`);
        setCsvPreview(null);
        await fetchDetail();
      } else {
        alert(d.error || 'CSV upload failed');
      }
    } catch {
      alert('CSV upload failed');
    } finally {
      setBusyAction(false);
    }
  };

  const effectiveConcurrency = Number(batchConcurrency || data?.campaign?.max_concurrent_calls || 1);

  const handleStart = async () => {
    setCampaignAction('start');
    setCampaignFeedback(null);
    try {
      const response = await fetch('/api/ai/campaign/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ campaign_id: id, tenantId, concurrency: effectiveConcurrency }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not start campaign.');
      setCampaignFeedback({ message: result.message || 'Campaign started.' });
      await fetchDetail();
    } catch (error) {
      setCampaignFeedback({ error: true, message: error.message || 'Could not start campaign.' });
    } finally {
      setCampaignAction('');
    }
  };

  const handleStop = async () => {
    setCampaignAction('pause');
    setCampaignFeedback(null);
    try {
      const response = await fetch('/api/ai/campaign/stop', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ campaign_id: id, tenantId }),
      });
      if (!response.ok) throw new Error();
      const latestCampaign = await fetchDetail();
      if (latestCampaign.status !== 'stopped') throw new Error();
      setCampaignFeedback({ message: 'Campaign paused.' });
    } catch {
      setCampaignFeedback({ error: true, message: 'Could not pause campaign.' });
    } finally {
      setCampaignAction('');
    }
  };

  const dialNext = async () => {
    setDialing(true);
    setCampaignFeedback(null);
    try {
      const r = await fetch('/api/ai/campaign/dial-next', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ campaign_id: id, tenantId, concurrency: effectiveConcurrency }),
      });
      const d = await r.json();
      if (!r.ok || !d.success) throw new Error(d.error || 'The dial request failed.');
      const dialedCount = Number(d.dialedCount ?? d.dialed) || 0;
      setCampaignFeedback({ message: dialedCount > 0 ? `Submitted ${dialedCount} call request${dialedCount === 1 ? '' : 's'}.` : (d.message || 'No calls were queued.') });
      await fetchDetail();
    } catch (error) {
      setCampaignFeedback({ error: true, message: error.message || 'The dial request failed.' });
    }
    finally { setDialing(false); }
  };

  const handleRemoveContacts = async (payload, confirmMsg) => {
    if (confirmMsg && !(await crmConfirm(confirmMsg))) return;
    setBusyAction(true);
    try {
      const r = await fetch(campaignResource(id, tenantId), {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const d = await r.json();
      if (!r.ok || !d.success) {
        alert(d.error || 'Failed to remove contacts');
        return;
      }
      await fetchDetail();
    } catch {
      alert('Failed to remove contacts');
    } finally {
      setBusyAction(false);
    }
  };

  const handleResetDialing = async (contactIds = null) => {
    setBusyAction(true);
    try {
      const r = await fetch(campaignResource(id, tenantId), {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'reset_status',
          fromStatus: 'dialing',
          ...(contactIds ? { contactIds } : {}),
        }),
      });
      const d = await r.json();
      if (!r.ok || !d.success) {
        alert(d.error || 'Failed to reset status');
        return;
      }
      await fetchDetail();
    } catch {
      alert('Failed to reset status');
    } finally {
      setBusyAction(false);
    }
  };

  const handleDeleteCurrentCampaign = async () => {
    const ok = await crmConfirm(
      `Delete campaign "${data?.campaign?.campaign_name}" permanently?\n\nAll ${data?.contacts?.length || 0} campaign contacts will be removed while call history & recordings remain preserved.`
    );
    if (!ok) return;
    setBusyAction(true);
    try {
      const r = await fetch(campaignResource(id, tenantId, 'campaign'), {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ deleteCampaign: true }),
      });
      const d = await r.json();
      if (!r.ok || !d.success) {
        alert(d.error || 'Failed to delete campaign');
        return;
      }
      onBack();
    } catch {
      alert('Failed to delete campaign');
    } finally {
      setBusyAction(false);
    }
  };

  if (!data) return (
    <div className="crm-saas-card min-w-0 p-3 sm:p-5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h3 className="m-0 text-base font-bold text-view-text">Contacts</h3>
        <TableViewToggle view={tableView} onChange={setTableView} />
      </div>
      <div role="status" className="rounded-xl border border-solid border-view-border p-8 text-center text-sm text-view-muted">Loading campaign…</div>
    </div>
  );
  if (data.error || !data.campaign) return (
    <div className="crm-saas-card p-6">
      <p role="alert" className="mt-0 mb-3 text-sm text-red-600 dark:text-red-400">{data.error || 'Campaign not found.'}</p>
      <button type="button" onClick={onBack} className="crm-saas-btn-secondary border border-solid border-view-border px-3 py-2 text-sm cursor-pointer">Back to Campaigns</button>
    </div>
  );

  const { campaign, contacts = [] } = data;
  const dialingCount = contacts.filter((c) => c.call_status === 'dialing').length;
  const pendingCount = contacts.filter((c) => c.call_status === 'pending').length;
  const completedCount = contacts.filter((c) => c.call_status === 'completed').length;
  const failedCount = contacts.filter((c) => c.call_status === 'failed').length;

  const filteredContacts = contacts.filter((c) => {
    if (sourceFilter !== 'all' && (c.source_type || 'csv') !== sourceFilter) return false;
    if (statusFilter !== 'all' && (c.call_status || 'pending') !== statusFilter) return false;
    if (!contactSearch.trim()) return true;
    const term = contactSearch.toLowerCase();
    const ld = c.lead_details || {};
    const extraPhones = (ld.all_contacts || []).map((p) => p.number).join(' ');
    return `${c.name || ''} ${ld.cp2_name || ''} ${ld.cp3_name || ''} ${c.company_name || ''} ${c.mobile || ''} ${extraPhones} ${ld.lead_ref_id || ''} ${c.state || ''} ${c.district || ''} ${ld.city || ''} ${c.product_interest || ''} ${c.custom_1 || ''} ${c.custom_2 || ''} ${c.custom_3 || ''} ${c.source_type || ''}`
      .toLowerCase()
      .includes(term);
  });

  const totalContactPages = Math.max(1, Math.ceil(filteredContacts.length / Math.max(1, pageSize)));
  const safeContactPage = Math.min(currentPage, totalContactPages);
  const paginatedContacts = filteredContacts.slice((safeContactPage - 1) * pageSize, safeContactPage * pageSize);

  const pageIds = paginatedContacts.map((c) => c.id);
  const allPageSelected = pageIds.length > 0 && pageIds.every((cid) => selectedContactIds.has(cid));
  const selectedInCampaign = contacts.filter((c) => selectedContactIds.has(c.id));
  const hasActiveFilter = Boolean(contactSearch.trim() || sourceFilter !== 'all' || statusFilter !== 'all');

  const toggleContactPage = () => {
    setSelectedContactIds((prev) => {
      const next = new Set(prev);
      if (allPageSelected) {
        pageIds.forEach((cid) => next.delete(cid));
      } else {
        pageIds.forEach((cid) => next.add(cid));
      }
      return next;
    });
  };

  const toggleContactOne = (cid) => {
    setSelectedContactIds((prev) => {
      const next = new Set(prev);
      if (next.has(cid)) next.delete(cid);
      else next.add(cid);
      return next;
    });
  };

  return (
    <div className="flex min-w-0 flex-col gap-4">
      {detailItem && <ContactLeadDetailModal item={detailItem} onClose={() => setDetailItem(null)} />}

      {csvPreview && (
        <div className="crm-saas-modal-backdrop z-50">
          <div role="dialog" aria-modal="true" aria-labelledby="ai-csv-preview-title" className="crm-saas-modal w-full max-w-4xl max-h-[86vh] flex flex-col overflow-hidden">
            <div className="px-5 py-4 border-b border-solid border-view-border flex items-center justify-between">
              <div>
                <h3 id="ai-csv-preview-title" className="m-0 text-base font-bold text-view-text flex items-center gap-2 break-all"><FileSpreadsheet size={18} className="shrink-0" /> CSV Import Preview — {csvPreview.fileName}</h3>
                <p className="m-0 mt-1 text-xs text-view-muted tabular-nums">
                  Total Rows: <strong>{csvPreview.totalRows}</strong> • Valid (with 10-digit Mobile): <strong className="text-emerald-700 dark:text-emerald-400">{csvPreview.validCount}</strong> • Skipped (No valid mobile): <strong>{csvPreview.invalidCount}</strong>
                </p>
              </div>
              <button type="button" aria-label="Close CSV preview" onClick={() => setCsvPreview(null)} className="bg-transparent border-0 text-view-muted hover:text-view-text cursor-pointer p-1"><X size={18} /></button>
            </div>
            <div className="px-5 py-2.5 border-b border-solid border-view-border bg-view-canvas text-xs text-view-muted break-words">
              Detected CSV Columns: {csvPreview.headers.join(', ') || 'None'}
            </div>
            <div ref={csvViewport} className="min-h-0 min-w-0 flex-1 overflow-auto">
              {csvPreview.validCount === 0 ? (
                <div className="p-6 text-center text-red-700 dark:text-red-400 text-xs font-semibold">
                  No valid 10-digit mobile numbers detected. Ensure CSV has a column like Mobile, Phone, Business Contact 1, Business Contact in AIO, or CP Mobile in AIO.
                </div>
              ) : (
                <table data-column-resize-managed="true" style={{ width: csvTableWidth }} className="text-xs table-fixed border-separate border-spacing-0">
                  <colgroup>{csvColumnWidths.map((width, index) => <col key={index} style={{ width }} />)}</colgroup>
                  <thead className={STICKY_THEAD_CLASS}>
                    <tr className="text-left border-b border-solid border-view-border">
                      {['Business / Firm Name', 'CP Name', 'Mobile', 'Location', 'Requirement / Stage'].map((label, index) => (
                        <ResizableHeader key={label} label={label} index={index} width={csvWidths[index]} defaultWidth={CSV_PREVIEW_WIDTHS[index]} onWidth={changeCsvWidth} />
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {csvPreview.sample.map((row, idx) => (
                      <tr key={idx} className="border-b border-solid border-view-border">
                        <td className="py-2 px-2.5 font-medium text-view-text">{row.company_name || '—'}</td>
                        <td className="py-2 px-2.5 text-view-text">{row.name || '—'}</td>
                        <td className="py-2 px-2.5 text-view-text tabular-nums">{row.mobile}</td>
                        <td className="py-2 px-2.5 text-view-muted">{[row.district, row.state].filter(Boolean).join(', ') || '—'}</td>
                        <td className="py-2 px-2.5 text-view-muted">{[row.product_interest, row.custom_1].filter(Boolean).join(' • ') || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
            <div className="px-5 py-3 border-t border-solid border-view-border flex items-center justify-between gap-3">
              <span className="text-xs text-view-muted tabular-nums">Showing first {csvPreview.sample.length} of {csvPreview.validCount} valid contacts.</span>
              <div className="flex items-center gap-2">
                <button type="button" onClick={() => setCsvPreview(null)} className="crm-saas-btn-secondary border border-solid border-view-border px-4 py-2 text-xs cursor-pointer">Cancel</button>
                <button type="button" disabled={busyAction || csvPreview.validCount === 0} onClick={confirmCsvUpload} className="crm-saas-btn-primary border-0 px-4 py-2 text-xs cursor-pointer disabled:opacity-50 tabular-nums">
                  {busyAction ? 'Uploading...' : `Confirm & Upload (${csvPreview.validCount})`}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {importModalSource && (
        <CampaignImportModal
          campaignId={id}
          tenantId={tenantId}
          source={importModalSource}
          onClose={() => setImportModalSource(null)}
          onImported={fetchDetail}
        />
      )}

      <section className="crm-saas-card min-w-0 p-3 md:p-5">
        <button type="button" onClick={onBack} className="mb-2 inline-flex items-center gap-1.5 border-0 bg-transparent p-0 text-view-muted hover:text-view-text text-sm font-medium cursor-pointer transition">
          <ArrowLeft size={16} /> Back to Campaigns
        </button>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="m-0 break-words text-base md:text-xl font-bold text-view-text tracking-tight">{campaign.campaign_name}</h2>
              <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold capitalize border border-solid ${
                campaign.status === 'running'
                  ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-400 border-emerald-500/25'
                  : 'bg-raised text-ink border-line'
              }`}>{campaign.status}</span>
            </div>
            <p className="mb-0 mt-1 text-xs text-view-muted tabular-nums">{campaign.language || 'Hindi'} · {campaign.voice_mode || 'xml_turn'} · {effectiveConcurrency} simultaneous {effectiveConcurrency === 1 ? 'call' : 'calls'}</p>
          </div>
          {campaign.status === 'draft' || campaign.status === 'stopped' ? (
            <button type="button" disabled={Boolean(campaignAction) || dialing} onClick={handleStart} className="inline-flex items-center gap-2 px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl border-0 cursor-pointer font-semibold text-sm shadow-xs transition disabled:opacity-60">
              <PlayCircle size={18} /> <span>{campaignAction === 'start' ? 'Starting…' : 'Start Campaign'}</span>
            </button>
          ) : (
            <button type="button" disabled={Boolean(campaignAction) || dialing} onClick={handleStop} className="inline-flex items-center gap-2 px-4 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-xl border-0 cursor-pointer font-semibold text-sm shadow-xs transition disabled:opacity-60">
              <StopCircle size={18} /> <span>{campaignAction === 'pause' ? 'Pausing…' : 'Pause Campaign'}</span>
            </button>
          )}
        </div>
        <div className="mt-3 md:mt-4 grid grid-cols-2 gap-2 md:gap-2.5 md:grid-cols-4 lux-stagger">
          <MetricBox label="Pending" value={pendingCount} tone="amber" icon={Clock} />
          <MetricBox label="Dialing" value={dialingCount} tone="blue" icon={PhoneCall} />
          <MetricBox label="Completed" value={completedCount} tone="emerald" icon={CheckCircle2} />
          <MetricBox label="Failed" value={failedCount} tone="rose" icon={AlertCircle} />
        </div>
        {campaignFeedback && (
          <p role={campaignFeedback.error ? 'alert' : 'status'} className={`mb-0 mt-3 text-sm font-medium ${campaignFeedback.error ? 'text-red-600 dark:text-red-400' : 'text-emerald-700 dark:text-emerald-400'}`}>
            {campaignFeedback.message}
          </p>
        )}
        <div className="mt-3 md:mt-4 flex flex-wrap items-center gap-2 border-t border-solid border-view-border pt-3">
          <div className="flex max-w-full flex-nowrap overflow-x-auto whitespace-nowrap no-scrollbar md:flex-wrap items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => setImportModalSource('contact_list')}
              className="crm-saas-btn-secondary border border-solid border-view-border inline-flex shrink-0 whitespace-nowrap items-center gap-1.5 px-3 md:px-3.5 py-2 cursor-pointer text-xs sm:text-sm"
            >
              <Contact size={16} /> <span>Import Contact List</span>
            </button>

            <button
              type="button"
              onClick={() => setImportModalSource('leads')}
              className="crm-saas-btn-secondary border border-solid border-view-border inline-flex shrink-0 whitespace-nowrap items-center gap-1.5 px-3 md:px-3.5 py-2 cursor-pointer text-xs sm:text-sm"
            >
              <Users size={16} /> <span>Import CRM Leads</span>
            </button>

            <label className="crm-saas-btn-secondary border border-solid border-view-border inline-flex shrink-0 whitespace-nowrap items-center gap-2 px-3 md:px-3.5 py-2 cursor-pointer text-xs sm:text-sm focus-within:ring-2 focus-within:ring-accent">
              <Upload size={16} /> <span>Upload CSV</span>
              <input type="file" accept=".csv" onClick={(e) => { e.target.value = ''; }} onChange={handleUpload} className="sr-only border-0" />
            </label>
          </div>

          <details className="ml-auto text-right text-xs">
            <summary className="cursor-pointer rounded-xl border border-solid border-view-border bg-view-canvas px-3 py-2 font-semibold text-view-text">Campaign options</summary>
            <button
              type="button"
              disabled={busyAction}
              onClick={handleDeleteCurrentCampaign}
              className="mt-2 inline-flex items-center gap-1.5 rounded-xl border border-solid border-red-500/25 bg-red-500/12 px-3.5 py-2 font-semibold text-red-700 dark:text-red-400 cursor-pointer hover:bg-red-500/20 transition disabled:opacity-50"
            >
              <Trash2 size={14} /> Delete Campaign
            </button>
          </details>
        </div>
      </section>

      {campaign.status === 'running' && (
        <div className="border border-solid border-accent/25 bg-accent/10 p-3.5 md:p-5 rounded-2xl flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 md:gap-4">
          <div>
            <h3 className="m-0 text-sm font-semibold text-view-accent">Dial pending contacts</h3>
          </div>
          <div className="flex w-full sm:w-auto flex-wrap items-center gap-2 shrink-0">
            <select
              value={effectiveConcurrency}
              onChange={(e) => setBatchConcurrency(Number(e.target.value))}
              className="crm-saas-input border border-solid border-view-border px-3 py-2 text-xs font-semibold w-full sm:w-auto min-w-0"
              aria-label="Simultaneous call slots"
            >
              <option value={1}>1x Parallel</option>
              <option value={2}>2x Parallel</option>
              <option value={3}>3x Parallel</option>
              <option value={5}>5x Parallel</option>
              <option value={10}>10x Parallel</option>
            </select>
            <button type="button" onClick={dialNext} disabled={dialing || Boolean(campaignAction)} className="crm-saas-btn-primary border-0 inline-flex items-center gap-2 px-5 py-2.5 cursor-pointer text-sm shrink-0 disabled:opacity-60 tabular-nums">
              <PhoneOutgoing size={18} /> <span>{dialing ? 'Dialing...' : effectiveConcurrency > 1 ? `Dial Batch (${effectiveConcurrency}x)` : 'Dial Next Contact'}</span>
            </button>
          </div>
        </div>
      )}

      <div className="crm-saas-card min-w-0 p-2.5 md:p-5">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <div className="mr-2 flex flex-wrap items-center gap-2">
            <h3 className="m-0 text-[15px] md:text-base font-bold text-view-text tabular-nums">
              Contacts ({filteredContacts.length}{hasActiveFilter ? ` of ${contacts.length}` : ''})
            </h3>
            {dialingCount > 0 && (
              <button
                type="button"
                disabled={busyAction}
                onClick={() => handleResetDialing()}
                className="rounded-lg border border-solid border-amber-500/30 bg-amber-500/12 px-2.5 py-1 text-[11px] font-semibold text-amber-700 dark:text-amber-400 hover:bg-amber-500/20 cursor-pointer transition disabled:opacity-50"
              >
                Reset dialing to pending
              </button>
            )}
          </div>

          <div className="flex min-w-0 w-full md:w-auto flex-1 flex-wrap items-center gap-2">
            <div className="relative w-full sm:w-auto min-w-0 sm:grow sm:basis-52">
              <Search size={14} className="absolute left-2.5 top-2.5 text-view-muted" />
              <input
                value={contactSearch}
                onChange={(e) => { setContactSearch(e.target.value); setCurrentPage(1); }}
                aria-label="Search campaign contacts"
                placeholder="Search firm, CP name, mobile, city, requirement..."
                className="crm-saas-input border border-solid border-view-border w-full pl-8 pr-7 py-2 text-xs"
              />
              {contactSearch && (
                <button
                  type="button"
                  aria-label="Clear contact search"
                  onClick={() => { setContactSearch(''); setCurrentPage(1); }}
                  className="absolute right-2 top-2 bg-transparent border-0 text-view-muted hover:text-view-text cursor-pointer p-0.5"
                >
                  <X size={12} />
                </button>
              )}
            </div>

            <select
              aria-label="Filter contact source"
              value={sourceFilter}
              onChange={(e) => { setSourceFilter(e.target.value); setCurrentPage(1); setSelectedContactIds(new Set()); }}
              className="crm-saas-input border border-solid border-view-border px-2.5 py-2 text-xs font-medium w-full sm:w-auto min-w-0"
            >
              <option value="all">All Sources</option>
              <option value="leads">CRM Leads</option>
              <option value="contact_list">Contact List</option>
              <option value="csv">CSV</option>
            </select>

            <select
              aria-label="Filter call status"
              value={statusFilter}
              onChange={(e) => { setStatusFilter(e.target.value); setCurrentPage(1); setSelectedContactIds(new Set()); }}
              className="crm-saas-input border border-solid border-view-border px-2.5 py-2 text-xs font-medium w-full sm:w-auto min-w-0"
            >
              <option value="all">All Statuses</option>
              <option value="pending">Pending</option>
              <option value="dialing">Dialing</option>
              <option value="completed">Completed</option>
              <option value="failed">Failed</option>
            </select>
            {isTable && <div className="flex max-w-full flex-nowrap overflow-x-auto whitespace-nowrap no-scrollbar md:flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setContactWrapText((v) => !v)}
              className={`inline-flex shrink-0 whitespace-nowrap items-center gap-1 px-2.5 py-2 rounded-lg border border-solid text-xs font-semibold cursor-pointer transition ${
                contactWrapText
                  ? 'bg-accent/12 text-view-accent border-accent/35'
                  : 'bg-view-canvas text-view-text border-view-border hover:bg-view-raised'
              }`}
            >
              <WrapText size={13} /> <span>{contactWrapText ? 'Wrap: On' : 'Wrap: Off'}</span>
            </button>
            <button
              type="button"
              onClick={() => setContactFreezeCol((v) => !v)}
              className={`inline-flex shrink-0 whitespace-nowrap items-center gap-1 px-2.5 py-2 rounded-lg border border-solid text-xs font-semibold cursor-pointer transition ${
                contactFreezeCol
                  ? 'bg-accent/12 text-view-accent border-accent/35'
                  : 'bg-view-canvas text-view-text border-view-border hover:bg-view-raised'
              }`}
            >
              <Pin size={13} /> <span>{contactFreezeCol ? 'Freeze: On' : 'Freeze Col'}</span>
            </button>
            <button
              type="button"
              onClick={() => setWidths(defaults)}
              className="inline-flex shrink-0 whitespace-nowrap items-center gap-1 px-2.5 py-2 rounded-lg border border-solid border-view-border bg-view-canvas text-view-text hover:bg-view-raised text-xs font-semibold cursor-pointer transition"
            >
              <RotateCcw size={12} /> <span>Reset Cols</span>
            </button>
            </div>}
          </div>
          <div className="ml-auto flex justify-end">
            <TableViewToggle view={tableView} onChange={setTableView} />
          </div>
        </div>

        {contacts.length > 0 && (
          <div className="mb-3 px-3 py-2 rounded-xl border border-solid border-view-border bg-view-canvas flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              {selectedInCampaign.length > 0 ? (
                <>
                  <button
                    type="button"
                    disabled={busyAction}
                    onClick={() => handleRemoveContacts(
                      { contactIds: selectedInCampaign.map((c) => c.id) },
                      `Remove ${selectedInCampaign.length} selected contact(s) from this campaign?`
                    )}
                    className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-red-600 hover:bg-red-700 text-white font-semibold border-0 cursor-pointer transition disabled:opacity-50 tabular-nums"
                  >
                    <Trash2 size={13} /> Remove Selected ({selectedInCampaign.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedContactIds(new Set())}
                    className="crm-saas-btn-secondary border border-solid border-view-border px-2.5 py-1 text-xs cursor-pointer"
                  >
                    Clear Selection
                  </button>
                </>
              ) : (
                <span className="text-view-muted">Select rows using checkboxes to remove specific contacts, or remove by source/status filter.</span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {(sourceFilter !== 'all' || statusFilter !== 'all') && !contactSearch.trim() && filteredContacts.length > 0 && (
                <button
                  type="button"
                  disabled={busyAction}
                  onClick={() => handleRemoveContacts(
                    { sourceType: sourceFilter, callStatus: statusFilter },
                    `Remove all ${filteredContacts.length} contact(s) matching current filter (${sourceFilter !== 'all' ? sourceFilter : 'all sources'} / ${statusFilter !== 'all' ? statusFilter : 'all statuses'})?`
                  )}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-solid border-red-500/25 bg-red-500/12 text-red-700 dark:text-red-400 font-semibold cursor-pointer hover:bg-red-500/20 transition disabled:opacity-50 tabular-nums"
                >
                  <Trash2 size={12} /> Remove Filtered ({filteredContacts.length})
                </button>
              )}
              {contactSearch.trim() && filteredContacts.length > 0 && (
                <button
                  type="button"
                  disabled={busyAction}
                  onClick={() => handleRemoveContacts(
                    { contactIds: filteredContacts.map((c) => c.id) },
                    `Remove all ${filteredContacts.length} contact(s) matching "${contactSearch.trim()}"?`
                  )}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-solid border-red-500/25 bg-red-500/12 text-red-700 dark:text-red-400 font-semibold cursor-pointer hover:bg-red-500/20 transition disabled:opacity-50 tabular-nums"
                >
                  <Trash2 size={12} /> Remove Search Results ({filteredContacts.length})
                </button>
              )}
              <button
                type="button"
                disabled={busyAction}
                onClick={() => handleRemoveContacts(
                  { removeAll: true },
                  `Clear ALL ${contacts.length} contacts from "${campaign.campaign_name}"?\n\nHistorical call logs remain preserved.`
                )}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-solid border-red-500/25 bg-view-surface text-red-700 dark:text-red-400 font-semibold cursor-pointer hover:bg-red-500/12 transition disabled:opacity-50"
              >
                <Trash2 size={12} /> Clear All Contacts
              </button>
            </div>
          </div>
        )}

        <div ref={viewport} tabIndex={isTable && filteredContacts.length > 0 ? 0 : undefined} role={isTable && filteredContacts.length > 0 ? 'region' : undefined} aria-label={isTable && filteredContacts.length > 0 ? 'Campaign contacts table' : undefined} className={isTable ? 'min-w-0 max-w-full max-h-[65vh] overflow-auto rounded-xl border border-solid border-view-border' : 'min-w-0'}>
          {filteredContacts.length === 0 ? (
            <p className="m-0 px-4 py-8 text-center text-sm text-view-muted">
              {hasActiveFilter ? 'No contacts match the current filters.' : 'No contacts yet. Import leads, contacts, or a CSV file to get started.'}
            </p>
          ) : (
          <MobileTableView id={CAMPAIGN_CONTACTS_VIEW_ID} view={tableView} hideToggle summaryKeys={['company', 'numbers', 'status']}>
          <table data-column-resize-managed="true" style={{ width: tableWidth }} className="table-fixed border-separate border-spacing-0 text-[13px]">
            <colgroup>{columnWidths.map((width, index) => <col key={index} style={{ width }} />)}</colgroup>
            <thead className={STICKY_THEAD_CLASS}>
              <tr className="text-left text-view-muted border-b border-solid border-view-border">
                <ResizableHeader node={TILE_COLUMN_HEADER} label="Selection" index={0} width={widths[0]} defaultWidth={defaults[0]} onWidth={setWidth} stickyLeft={contactFreezeCol}>
                  <input type="checkbox" checked={allPageSelected} onChange={toggleContactPage} disabled={pageIds.length === 0} aria-label="Select page contacts" className="border-0 accent-accent cursor-pointer" />
                </ResizableHeader>
                {[
                  ['Company Name', 1],
                  ['CP Name', 2],
                  ['Contacts (Biz & CP)', 3],
                  ['Location', 4],
                  ['Requirement & Stage', 5],
                  ['Source', 6],
                  ['Call Status', 7],
                  ['Actions', 8],
                ].map(([label, index]) => (
                  <ResizableHeader
                    key={label}
                    node={TILE_COLUMN_HEADER}
                    label={label}
                    index={index}
                    width={widths[index]}
                    defaultWidth={defaults[index]}
                    onWidth={setWidth}
                  >
                    {label}
                  </ResizableHeader>
                ))}
              </tr>
            </thead>
            <tbody>
              {paginatedContacts.map((c) => {
                const ld = c.lead_details || {};
                const cd = c.contact_details || {};
                const isChecked = selectedContactIds.has(c.id);
                const locationText = [ld.city, c.district, c.state].filter(Boolean).join(', ') || '—';
                const cleanStage = formatLeadStage(ld.stage || c.custom_1 || '');
                const cpNames = Array.isArray(ld.cp_names) && ld.cp_names.length > 0
                  ? ld.cp_names.join(', ')
                  : (c.name || '');
                const allPhones = ld.all_contacts || cd.all_contacts || [];
                const primaryPhoneLabel = ld.mobile_label || '';
                const extraPhones = allPhones.slice(1);
                const primaryEmail = (ld.business_emails?.[0] || ld.cp_emails?.[0] || cd.business_emails?.[0] || '');
                const wrapCellClass = contactWrapText
                  ? 'whitespace-normal [overflow-wrap:anywhere]'
                  : 'whitespace-nowrap overflow-hidden text-ellipsis';

                return (
                  <tr key={c.id} className="border-t border-solid border-view-border hover:bg-view-raised/50 transition">
                    <td
                      className={`py-2.5 px-2.5 align-top ${
                        contactFreezeCol ? 'sticky left-0 z-[5] bg-view-surface shadow-[2px_0_5px_-2px_rgba(0,0,0,0.08)]' : ''
                      }`}
                    >
                      <input type="checkbox" checked={isChecked} onChange={() => toggleContactOne(c.id)} aria-label={`Select ${c.company_name || c.name || 'contact'}`} className="border-0 accent-accent cursor-pointer" />
                    </td>
                    <td key="company" className={`py-2.5 px-3 align-top ${wrapCellClass}`}>
                      <div className={`font-semibold text-view-text ${contactWrapText ? '' : 'truncate'}`} title={c.company_name || ''}>
                        {c.company_name || <span className="text-view-muted italic font-normal">—</span>}
                      </div>
                      {(ld.lead_ref_id || ld.business_type) && (
                        <div className="flex flex-wrap gap-1 mt-0.5 text-[10px] text-view-muted">
                          {ld.lead_ref_id && <span className="font-mono">Ref: {ld.lead_ref_id}</span>}
                          {ld.business_type && <span className="px-1.5 py-0.5 rounded bg-raised text-ink border border-solid border-line">{ld.business_type}</span>}
                        </div>
                      )}
                    </td>
                    <td className={`py-2.5 px-3 align-top ${wrapCellClass}`}>
                      {cpNames ? (
                        <div className={`font-medium text-view-text ${contactWrapText ? '' : 'truncate'}`} title={cpNames}>{cpNames}</div>
                      ) : (
                        <span className="text-view-muted italic text-xs">—</span>
                      )}
                    </td>
                    <td key="numbers" className={`py-2.5 px-3 align-top ${wrapCellClass}`}>
                      <div className="tabular-nums font-semibold text-view-text flex flex-wrap items-center gap-1.5">
                        <span>{c.mobile}</span>
                        {primaryPhoneLabel && (
                          <span className={`px-1.5 py-0.5 rounded text-[9px] font-semibold border border-solid ${primaryPhoneLabel.startsWith('Business') ? 'bg-blue-500/12 text-blue-700 dark:text-blue-400 border-blue-500/25' : 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-400 border-emerald-500/25'}`}>
                            {primaryPhoneLabel.replace(' Mobile 1', '').replace(' Contact ', ' ')}
                          </span>
                        )}
                      </div>
                      {extraPhones.length > 0 && (
                        <div className={`text-[10px] text-view-muted mt-0.5 tabular-nums ${contactWrapText ? '' : 'truncate'}`} title={extraPhones.map((p) => `${p.label}: ${p.number}`).join(' | ')}>
                          +{extraPhones.length}: {extraPhones.slice(0, 2).map((p) => p.number).join(', ')}
                        </div>
                      )}
                      {primaryEmail && (
                        <div className={`text-[10px] text-view-muted ${contactWrapText ? '' : 'truncate'}`} title={primaryEmail}>{primaryEmail}</div>
                      )}
                    </td>
                    <td className={`py-2.5 px-3 align-top text-view-muted ${wrapCellClass}`}>
                      <div className={contactWrapText ? '' : 'truncate'} title={locationText}>{locationText}</div>
                    </td>
                    <td className={`py-2.5 px-3 align-top ${wrapCellClass}`}>
                      <div className="flex flex-wrap gap-1 items-center">
                        {cleanStage && (
                          <span className="px-1.5 py-0.5 rounded-full bg-indigo-500/12 text-indigo-700 dark:text-indigo-400 border border-solid border-indigo-500/25 text-[10px] font-semibold">
                            {cleanStage}
                          </span>
                        )}
                        {c.custom_2 && (
                          <span className="px-1.5 py-0.5 rounded-full bg-amber-500/12 text-amber-700 dark:text-amber-400 border border-solid border-amber-500/25 text-[10px] font-semibold">
                            {c.custom_2}
                          </span>
                        )}
                        {c.custom_3 && (
                          <span className="px-1.5 py-0.5 rounded-full bg-raised text-ink border border-solid border-line text-[10px]">
                            {c.custom_3}
                          </span>
                        )}
                      </div>
                      {c.product_interest && (
                        <div className={`text-[11px] text-view-muted mt-0.5 ${contactWrapText ? '' : 'truncate'}`} title={c.product_interest}>
                          {c.product_interest}
                        </div>
                      )}
                    </td>
                    <td className="py-2.5 px-3 align-top">
                      <span className={`px-2 py-0.5 rounded-full text-[11px] font-semibold border border-solid ${
                        c.source_type === 'leads'
                          ? 'bg-indigo-500/12 text-indigo-700 dark:text-indigo-400 border-indigo-500/25'
                          : c.source_type === 'contact_list'
                            ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-400 border-emerald-500/25'
                            : 'bg-raised text-ink border-line'
                      }`}>
                        {c.source_type === 'leads' ? 'CRM Leads' : c.source_type === 'contact_list' ? 'Contact List' : (c.source_type || 'CSV').toUpperCase()}
                      </span>
                    </td>
                    <td key="status" className="py-2.5 px-3 align-top">
                      <div className="flex flex-wrap items-center gap-1">
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold capitalize border border-solid ${
                          c.call_status === 'completed'
                            ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-400 border-emerald-500/25'
                            : c.call_status === 'dialing'
                              ? 'bg-amber-500/15 text-amber-700 dark:text-amber-400 border-amber-500/30'
                              : c.call_status === 'failed'
                                ? 'bg-red-500/12 text-red-700 dark:text-red-400 border-red-500/25'
                                : 'bg-raised text-ink border-line'
                        }`}>
                          {c.call_status}
                        </span>
                        {c.call_status === 'dialing' && (
                          <button
                            type="button"
                            disabled={busyAction}
                            onClick={() => handleResetDialing([c.id])}
                            title="Reset to pending"
                            className="p-0.5 rounded border border-solid border-amber-500/30 bg-amber-500/12 text-amber-700 dark:text-amber-400 cursor-pointer"
                          >
                            <RotateCcw size={11} />
                          </button>
                        )}
                      </div>
                      {c.ai_result && (
                        <div className={`text-[11px] font-semibold mt-0.5 ${c.ai_result === 'Interested' ? 'text-emerald-700 dark:text-emerald-400' : 'text-view-text'}`}>
                          {c.ai_result}
                        </div>
                      )}
                    </td>
                    <td className="py-2.5 px-3 align-top">
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setDetailItem(c)}
                          title="View full lead / contact details"
                          className="crm-saas-btn-secondary border border-solid border-view-border p-1.5 cursor-pointer"
                        >
                          <Eye size={13} />
                        </button>
                        <button
                          type="button"
                          disabled={busyAction}
                          onClick={() => handleRemoveContacts(
                            { contactIds: [c.id] },
                            `Remove "${c.company_name || c.name || c.mobile}" from this campaign?`
                          )}
                          title="Remove from campaign"
                          className="p-1.5 rounded-lg border border-solid border-red-500/25 bg-red-500/12 text-red-700 dark:text-red-400 cursor-pointer hover:bg-red-500/20 transition disabled:opacity-50"
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table></MobileTableView>
          )}
        </div>
        {filteredContacts.length > 0 && (
          <StandardTablePagination
            currentPage={safeContactPage}
            totalRecords={filteredContacts.length}
            pageSize={pageSize}
            onPageChange={setCurrentPage}
            onPageSizeChange={(n) => {
              setPageSize(n);
              setCurrentPage(1);
            }}
            style={{ marginTop: '12px', border: '1px solid var(--spc-view-border)', borderRadius: '10px' }}
          />
        )}
      </div>
    </div>
  );
}
