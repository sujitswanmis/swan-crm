'use client';

import MobileTableView from '@/components/common/MobileTableView';
import StandardTablePagination from '@/components/common/StandardTablePagination';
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
} from 'lucide-react';
import Papa from 'papaparse';
import { filterVisibleSubTabs } from '@/utils/permissionUtils';
import AiAgentsTab from './AiAgentsTab';
import {
  TestCallTab,
  LiveCallsTab,
  CallHistoryTab,
  UsageCostTab,
  DiagnosticsTab,
} from './AiVoiceOpsTabs';

const ALL_AICALL_TABS = [
  { id: 'dashboard', label: 'Dashboard', icon: <Megaphone size={17} /> },
  { id: 'agents', label: 'AI Agents', icon: <Bot size={17} /> },
  { id: 'test_call', label: 'Test Call', icon: <PhoneCall size={17} /> },
  { id: 'campaigns', label: 'Campaigns', icon: <PhoneOutgoing size={17} /> },
  { id: 'settings', label: 'Incoming Settings', icon: <Settings2 size={17} /> },
  { id: 'live_calls', label: 'Live Calls', icon: <Activity size={17} /> },
  { id: 'call_history', label: 'Call History', icon: <History size={17} /> },
  { id: 'usage_cost', label: 'Usage & Cost', icon: <Coins size={17} /> },
  { id: 'diagnostics', label: 'Settings & Diagnostics', icon: <Wrench size={17} /> },
];

const AI_CAMPAIGN_WIDTHS = [240, 140, 150, 140, 120];
const AI_CONTACT_WIDTHS = [175, 190, 135, 165, 175, 110, 105, 125];

export default function AiCallCenterModule({
  moduleAccess = {},
  userRole = '',
  tenantId = null,
  userCompany = '',
  onNavigateTab = null,
}) {
  const visibleTabs = filterVisibleSubTabs(moduleAccess, userRole, 'aicallcenter', ALL_AICALL_TABS);

  const [activeTab, setActiveTab] = useState(() => visibleTabs[0]?.id || 'dashboard');
  const currentTab = visibleTabs.some((t) => t.id === activeTab) ? activeTab : visibleTabs[0]?.id;
  const [activeCampaignId, setActiveCampaignId] = useState(null);

  const renderTab = () => {
    if (visibleTabs.length === 0) {
      return (
        <div className="bg-surface border border-line rounded-xl p-8 sm:p-12 text-center text-muted">
          <h3 style={{ color: 'var(--spc-view-danger)' }} className="text-base font-bold mb-2">Access Denied</h3>
          <p className="text-sm m-0">You do not have permission to view any sub-pages in AI Voice Call Center.</p>
        </div>
      );
    }

    if (activeCampaignId) {
      return <CampaignDetail id={activeCampaignId} onBack={() => setActiveCampaignId(null)} />;
    }

    switch (currentTab) {
      case 'dashboard':
        return <DashboardTab tenantId={tenantId} onNavigateTab={onNavigateTab} onSwitchSubTab={setActiveTab} />;
      case 'agents':
        return <AiAgentsTab tenantId={tenantId} userCompany={userCompany} onNavigateTab={onNavigateTab} />;
      case 'test_call':
        return <TestCallTab tenantId={tenantId} />;
      case 'campaigns':
        return <CampaignsTab tenantId={tenantId} onSelectCampaign={setActiveCampaignId} />;
      case 'settings':
        return <SettingsTab tenantId={tenantId} />;
      case 'live_calls':
        return <LiveCallsTab />;
      case 'call_history':
        return <CallHistoryTab />;
      case 'usage_cost':
        return <UsageCostTab tenantId={tenantId} onNavigateTab={onNavigateTab} />;
      case 'diagnostics':
        return <DiagnosticsTab tenantId={tenantId} onNavigateTab={onNavigateTab} />;
      default:
        return null;
    }
  };

  return (
    <div data-spc-module-theme style={{ background: 'var(--spc-view-canvas)' }} className="w-full min-h-full">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
        <div className="flex items-center gap-3.5 min-w-0">
          <div style={{ background: 'var(--spc-view-action)' }} className="p-3 rounded-xl text-white shadow-xs shrink-0">
            <Bot size={28} />
          </div>
          <div className="min-w-0">
            <h1 style={{ color: 'var(--spc-view-text)' }} className="text-xl sm:text-2xl font-bold m-0 truncate">AI Voice Call Center</h1>
            <p style={{ color: 'var(--spc-view-muted)' }} className="text-sm mt-1 mb-0">
              Manage AI Agents, Streaming Voice, Outgoing Campaigns &amp; Shared RAG Knowledge Calls
            </p>
          </div>
        </div>
        {onNavigateTab && (
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => onNavigateTab('aiknowledgebase')}
              style={{ borderColor: 'var(--spc-view-border)', color: 'var(--spc-view-text)' }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border bg-surface text-xs font-semibold cursor-pointer hover:opacity-90"
            >
              <BookOpen size={14} /> Manage Knowledge Base <ExternalLink size={12} />
            </button>
            <button
              type="button"
              onClick={() => onNavigateTab('aiadmin')}
              style={{ borderColor: 'var(--spc-view-border)', color: 'var(--spc-view-text)' }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border bg-surface text-xs font-semibold cursor-pointer hover:opacity-90"
            >
              <Cpu size={14} /> Manage AI Models <ExternalLink size={12} />
            </button>
          </div>
        )}
      </div>

      {!activeCampaignId && visibleTabs.length > 0 && (
        <div style={{ borderColor: 'var(--spc-view-border)' }} className="flex gap-2 mb-6 border-b pb-3 overflow-x-auto">
          {visibleTabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveTab(t.id)}
              style={{
                background: currentTab === t.id ? 'var(--spc-view-info-bg)' : 'transparent',
                color: currentTab === t.id ? 'var(--spc-view-info)' : 'var(--spc-view-muted)',
              }}
              className="flex items-center gap-2 px-3.5 py-2 rounded-lg cursor-pointer font-semibold text-xs sm:text-sm whitespace-nowrap transition shrink-0"
            >
              {t.icon} <span>{t.label}</span>
            </button>
          ))}
        </div>
      )}

      {renderTab()}
    </div>
  );
}

// ── Dashboard ────────────────────────────────────────────────────────
function DashboardTab({ tenantId, onSwitchSubTab, onNavigateTab }) {
  const [campaigns, setCampaigns] = useState([]);
  const [agentsCount, setAgentsCount] = useState(0);
  const [diag, setDiag] = useState(null);

  useEffect(() => {
    const q = tenantId ? `?tenantId=${encodeURIComponent(tenantId)}` : '';
    fetch(`/api/ai/campaigns${q}`).then((r) => r.json()).then((d) => setCampaigns(d.campaigns || [])).catch(() => {});
    fetch(`/api/ai/agents${q}`).then((r) => r.json()).then((d) => setAgentsCount((d.agents || []).length)).catch(() => {});
    fetch(`/api/ai/diagnostics${q}`).then((r) => r.json()).then(setDiag).catch(() => {});
  }, [tenantId]);

  const total = campaigns.reduce((sum, item) => sum + (item.completed_calls || 0), 0);
  const interested = campaigns.reduce((sum, item) => sum + (item.interested_count || 0), 0);
  const callbacks = campaigns.reduce((sum, item) => sum + (item.callback_count || 0), 0);

  return (
    <div className="flex flex-col gap-5">
      <div style={{ background: 'var(--spc-view-surface)', borderColor: 'var(--spc-view-border)' }} className="p-5 sm:p-7 rounded-xl border">
        <div className="flex flex-wrap justify-between items-start gap-3">
          <div>
            <h2 style={{ color: 'var(--spc-view-text)' }} className="text-lg font-bold m-0">AI Voice Overview</h2>
            <p style={{ color: 'var(--spc-view-muted)' }} className="text-sm mt-1 mb-0">
              Single-source RAG Knowledge + Plivo Telephony + Voice Agents overview.
            </p>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => onSwitchSubTab('agents')}
              style={{ background: 'var(--spc-view-info-bg)', color: 'var(--spc-view-info)' }}
              className="px-3 py-1.5 rounded-lg text-xs font-semibold border-none cursor-pointer"
            >
              Configure AI Agents
            </button>
            <button
              type="button"
              onClick={() => onSwitchSubTab('test_call')}
              style={{ background: 'var(--spc-view-action)' }}
              className="px-3 py-1.5 rounded-lg text-xs font-semibold text-white border-none cursor-pointer"
            >
              Run Voice Simulator / Test Call
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4 mt-5">
          <MetricBox label="Completed Calls" value={total} color="#3b82f6" />
          <MetricBox label="Interested" value={interested} color="#10b981" />
          <MetricBox label="Callbacks" value={callbacks} color="#f59e0b" />
          <MetricBox label="AI Agents" value={agentsCount} color="#6366f1" />
          <MetricBox label="Voice-Approved KB Docs" value={diag?.knowledge?.voiceApprovedDocsCount ?? 0} color="#0ea5e9" />
        </div>
      </div>

      {diag && (
        <div style={{ background: 'var(--spc-view-surface)', borderColor: 'var(--spc-view-border)' }} className="p-5 rounded-xl border flex flex-wrap justify-between items-center gap-3 text-xs">
          <div>
            <strong>Voice Runtime:</strong>{' '}
            {diag.readiness?.nativeVoiceReady
              ? 'Native Plivo Voice + RAG Ready'
              : `Setup needed (${(diag.readiness?.nativeMissing || []).join(', ')})`}{' '}
            • WebSocket Stream: <code>/api/ai/voice/stream</code> ({diag.runtime?.preferredVoiceRegion || 'bom1'})
          </div>
          {onNavigateTab && (
            <button
              type="button"
              onClick={() => onNavigateTab('aiknowledgebase')}
              style={{ color: 'var(--spc-view-info)' }}
              className="bg-transparent border-none font-semibold cursor-pointer underline"
            >
              Approve Public Docs for External Voice in /aiknowledgebase ➔
            </button>
          )}
        </div>
      )}
    </div>
  );
}

const MetricBox = ({ label, value, color }) => (
  <div style={{ background: 'var(--spc-view-canvas)', borderColor: 'var(--spc-view-border)', borderLeft: `4px solid ${color}` }} className="p-5 rounded-xl border">
    <div style={{ color: 'var(--spc-view-muted)' }} className="text-xs font-semibold uppercase tracking-wide">{label}</div>
    <div style={{ color: 'var(--spc-view-text)' }} className="text-3xl font-bold mt-2 tabular-nums">{value}</div>
  </div>
);

function useTableWidths(key, defaults) {
  const [widths, setWidths] = useState(defaults);
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(key) || 'null');
      if (Array.isArray(saved)) Promise.resolve().then(() => setWidths(defaults.map((width, index) => Math.max(70, Number(saved[index]) || width))));
    } catch {}
  }, [key, defaults]);
  useEffect(() => { try { localStorage.setItem(key, JSON.stringify(widths)); } catch {} }, [key, widths]);
  return [widths, setWidths];
}

function ResizableHeader({ label, index, width, defaultWidth, onWidth }) {
  const drag = useRef(null);
  return <th style={{ padding: '0.75rem 1rem', width, minWidth: 70, position: 'relative', userSelect: 'none' }}>
    {label}
    <span role="separator" aria-label={`Resize ${label} column`} aria-orientation="vertical" tabIndex={0}
      onPointerDown={(event) => {
        event.preventDefault();
        drag.current = { x: event.clientX, width };
        event.currentTarget.setPointerCapture(event.pointerId);
        event.currentTarget.style.background = 'var(--accent-color, #2563eb)';
      }}
      onPointerMove={(event) => { if (drag.current) onWidth(index, Math.max(70, drag.current.width + event.clientX - drag.current.x)); }}
      onPointerUp={(event) => { drag.current = null; event.currentTarget.style.background = '#cbd5e1'; event.currentTarget.releasePointerCapture(event.pointerId); }}
      onPointerCancel={(event) => { drag.current = null; event.currentTarget.style.background = '#cbd5e1'; }}
      onDoubleClick={() => onWidth(index, defaultWidth)}
      onKeyDown={(event) => { if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') onWidth(index, Math.max(70, width + (event.key === 'ArrowRight' ? 10 : -10))); }}
      style={{ position: 'absolute', right: 0, top: 0, height: '100%', width: 8, cursor: 'col-resize', touchAction: 'none', background: '#cbd5e1' }} />
  </th>;
}

// ── Incoming Settings ────────────────────────────────────────────────────
function SettingsTab({ tenantId }) {
  const [settings, setSettings] = useState({});
  const [readiness, setReadiness] = useState(null);
  const [agents, setAgents] = useState([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const q = tenantId ? `?tenantId=${encodeURIComponent(tenantId)}` : '';
    fetch(`/api/ai/settings${q}`).then((r) => r.json()).then((d) => { setSettings(d.settings || {}); setReadiness(d.readiness || null); }).catch(() => {});
    fetch(`/api/ai/agents${q}`).then((r) => r.json()).then((d) => setAgents(d.agents || [])).catch(() => {});
  }, [tenantId]);

  const handleSave = async () => {
    setSaving(true);
    try {
      const response = await fetch('/api/ai/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...settings, tenantId }),
      });
      const data = await response.json();
      alert(response.ok ? 'Settings saved.' : (data.error || 'Could not save settings'));
    } catch { alert('Could not save settings'); }
    finally { setSaving(false); }
  };

  return (
    <div style={{ background: 'var(--spc-view-surface)', borderColor: 'var(--spc-view-border)' }} className="p-5 sm:p-7 rounded-xl border max-w-[850px]">
      <h3 style={{ color: 'var(--spc-view-text)' }} className="text-lg font-bold mb-2 mt-0">Incoming AI &amp; DID Configuration</h3>
      <p style={{ color: 'var(--spc-view-muted)' }} className="text-sm mb-4 mt-0">
        Maps your Plivo incoming DID to an AI Voice Agent and configures Telecalling Desk human escalation without disturbing existing human calling flows.
      </p>

      {readiness && (
        <div
          style={{ background: readiness.nativeVoiceReady ? 'var(--spc-view-success-bg)' : 'var(--spc-view-warning-bg)', color: 'var(--spc-view-text)' }}
          className="p-3.5 rounded-lg text-xs mb-5 flex flex-col gap-1"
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

      <div className="mb-5">
        <label style={{ color: 'var(--spc-view-text)' }} className="flex items-center gap-2 font-semibold text-sm cursor-pointer">
          <input
            type="checkbox"
            checked={!!settings.is_incoming_ai_enabled}
            onChange={(e) => setSettings({ ...settings, is_incoming_ai_enabled: e.target.checked })}
          />
          <span>Enable AI for Incoming Calls</span>
        </label>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-5">
        <div>
          <label className="block font-semibold text-xs mb-1.5">Default Inbound AI Agent</label>
          <select
            value={settings.default_agent_id || ''}
            onChange={(e) => setSettings({ ...settings, default_agent_id: e.target.value || null })}
            style={{ borderColor: 'var(--spc-view-border)' }}
            className="w-full p-2.5 rounded-lg border bg-canvas text-ink text-sm"
          >
            <option value="">Workspace Default Inbound Prompt (Public Voice RAG)</option>
            {agents.map((a) => (
              <option key={a.id} value={a.id}>{a.name} ({a.language} • {a.knowledge_mode})</option>
            ))}
          </select>
        </div>

        <div>
          <label className="block font-semibold text-xs mb-1.5">Inbound Voice Transport Mode</label>
          <select
            value={settings.voice_mode || 'xml_turn'}
            onChange={(e) => setSettings({ ...settings, voice_mode: e.target.value })}
            style={{ borderColor: 'var(--spc-view-border)' }}
            className="w-full p-2.5 rounded-lg border bg-canvas text-ink text-sm"
          >
            <option value="xml_turn">Native Plivo XML + RAG Turn Loop</option>
            <option value="stream_ws">Vercel Native WebSocket Bidirectional Stream</option>
            <option value="plivo_agent">Legacy Plivo Agent Webhook</option>
          </select>
        </div>

        <div>
          <label className="block font-semibold text-xs mb-1.5">Mapped Plivo Inbound DID</label>
          <input
            type="text"
            value={settings.inbound_did || ''}
            onChange={(e) => setSettings({ ...settings, inbound_did: e.target.value })}
            placeholder="+918035340622"
            style={{ borderColor: 'var(--spc-view-border)' }}
            className="w-full p-2.5 rounded-lg border bg-canvas text-ink text-sm"
          />
        </div>

        <div>
          <label className="block font-semibold text-xs mb-1.5">Branch Scope</label>
          <input
            type="text"
            value={settings.branch_code || 'all'}
            onChange={(e) => setSettings({ ...settings, branch_code: e.target.value })}
            placeholder="all or TNT00002-B1"
            style={{ borderColor: 'var(--spc-view-border)' }}
            className="w-full p-2.5 rounded-lg border bg-canvas text-ink text-sm"
          />
        </div>
      </div>

      <div className="mb-5">
        <label style={{ color: 'var(--spc-view-text)' }} className="block font-semibold text-sm mb-2">Fallback Inbound AI Instructions</label>
        <textarea
          value={settings.incoming_agent_prompt || ''}
          onChange={(e) => setSettings({ ...settings, incoming_agent_prompt: e.target.value })}
          style={{ borderColor: 'var(--spc-view-border)' }}
          className="w-full h-[130px] p-3 rounded-lg border bg-canvas text-ink text-sm outline-none focus:border-accent"
        />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-6">
        <div>
          <label style={{ color: 'var(--spc-view-text)' }} className="block font-semibold text-sm mb-2">Default Language</label>
          <select
            value={settings.default_language || 'Hindi'}
            onChange={(e) => setSettings({ ...settings, default_language: e.target.value })}
            style={{ borderColor: 'var(--spc-view-border)' }}
            className="w-full p-2.5 rounded-lg border bg-canvas text-ink text-sm outline-none focus:border-accent"
          >
            <option value="Hindi">Hindi</option>
            <option value="English">English</option>
            <option value="Punjabi">Punjabi</option>
          </select>
        </div>
        <div>
          <label style={{ color: 'var(--spc-view-text)' }} className="block font-semibold text-sm mb-2">Human Transfer Number (Telecalling Desk)</label>
          <input
            type="text"
            value={settings.human_transfer_number || ''}
            onChange={(e) => setSettings({ ...settings, human_transfer_number: e.target.value })}
            placeholder="+91..."
            style={{ borderColor: 'var(--spc-view-border)' }}
            className="w-full p-2.5 rounded-lg border bg-canvas text-ink text-sm outline-none focus:border-accent"
          />
        </div>
      </div>

      <button
        type="button"
        onClick={handleSave}
        disabled={saving}
        style={{ background: 'var(--spc-view-action)' }}
        className="px-6 py-2.5 text-white rounded-lg cursor-pointer font-semibold text-sm hover:opacity-95 transition disabled:opacity-60"
      >
        {saving ? 'Saving...' : 'Save Incoming Settings'}
      </button>
    </div>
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

function useCrmPageSize() {
  const [pageSize, setPageSize] = useState(25);
  useEffect(() => {
    const sync = () => setPageSize(readCrmDefaultPageSize());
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
  }, []);
  return [pageSize, setPageSize];
}

function CampaignsTab({ tenantId, onSelectCampaign }) {
  const [campaigns, setCampaigns] = useState([]);
  const [agents, setAgents] = useState([]);
  const defaults = AI_CAMPAIGN_WIDTHS;
  const [widths, setWidths] = useTableWidths('ai-campaigns-column-widths', defaults);
  const setWidth = (index, width) => setWidths((current) => current.map((item, i) => (i === index ? width : item)));
  const [showCreate, setShowCreate] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useCrmPageSize();
  const [newCampaign, setNewCampaign] = useState({
    name: '',
    language: 'Hindi',
    script: '',
    agent_id: '',
    voice_mode: 'xml_turn',
  });

  useEffect(() => {
    const q = tenantId ? `?tenantId=${encodeURIComponent(tenantId)}` : '';
    fetch(`/api/ai/campaigns${q}`).then((r) => r.json()).then((d) => setCampaigns(d.campaigns || [])).catch(() => {});
    fetch(`/api/ai/agents${q}`).then((r) => r.json()).then((d) => setAgents(d.agents || [])).catch(() => {});
  }, [showCreate, tenantId]);

  const handleCreate = async () => {
    const r = await fetch('/api/ai/campaign/create', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        campaign_name: newCampaign.name,
        language: newCampaign.language,
        script: newCampaign.script,
        agent_id: newCampaign.agent_id || null,
        voice_mode: newCampaign.voice_mode,
        tenantId,
      }),
    });
    const d = await r.json();
    if (d.success) {
      setShowCreate(false);
      onSelectCampaign(d.campaign.id);
    } else {
      alert(d.error || 'Failed to create campaign');
    }
  };

  if (showCreate) {
    return (
      <div style={{ background: 'var(--spc-view-surface)', borderColor: 'var(--spc-view-border)' }} className="p-5 sm:p-7 rounded-xl border max-w-[820px]">
        <h3 style={{ color: 'var(--spc-view-text)' }} className="mb-5 mt-0 flex items-center gap-2 text-lg font-bold">
          <button type="button" onClick={() => setShowCreate(false)} className="bg-transparent border-none cursor-pointer text-muted hover:text-ink p-1 rounded">
            <ArrowLeft size={18} />
          </button>
          <span>Create New AI Calling Campaign</span>
        </h3>

        <input
          placeholder="Campaign Name *"
          value={newCampaign.name}
          onChange={(e) => setNewCampaign({ ...newCampaign, name: e.target.value })}
          style={{ borderColor: 'var(--spc-view-border)' }}
          className="w-full p-3 mb-4 rounded-lg border bg-canvas text-ink text-sm outline-none focus:border-accent"
        />

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-4">
          <div>
            <label className="block text-xs font-semibold mb-1">Bind AI Voice Agent</label>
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
              style={{ borderColor: 'var(--spc-view-border)' }}
              className="w-full p-2.5 rounded-lg border bg-canvas text-ink text-sm"
            >
              <option value="">Custom Script Only</option>
              {agents.map((a) => (
                <option key={a.id} value={a.id}>{a.name} ({a.knowledge_mode})</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">Voice Transport Mode</label>
            <select
              value={newCampaign.voice_mode}
              onChange={(e) => setNewCampaign({ ...newCampaign, voice_mode: e.target.value })}
              style={{ borderColor: 'var(--spc-view-border)' }}
              className="w-full p-2.5 rounded-lg border bg-canvas text-ink text-sm"
            >
              <option value="xml_turn">Native Plivo XML + RAG</option>
              <option value="stream_ws">WebSocket Stream (bom1)</option>
              <option value="plivo_agent">Legacy Plivo Agent</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">Language</label>
            <select
              value={newCampaign.language}
              onChange={(e) => setNewCampaign({ ...newCampaign, language: e.target.value })}
              style={{ borderColor: 'var(--spc-view-border)' }}
              className="w-full p-2.5 rounded-lg border bg-canvas text-ink text-sm"
            >
              <option value="Hindi">Hindi</option>
              <option value="English">English</option>
              <option value="Hinglish">Hinglish</option>
              <option value="Punjabi">Punjabi</option>
            </select>
          </div>
        </div>

        <textarea
          placeholder="AI Script / Opening Context (optional if an AI Agent is selected)"
          value={newCampaign.script}
          onChange={(e) => setNewCampaign({ ...newCampaign, script: e.target.value })}
          style={{ borderColor: 'var(--spc-view-border)' }}
          className="w-full h-[140px] p-3 mb-4 rounded-lg border bg-canvas text-ink text-sm outline-none focus:border-accent"
        />
        <button
          type="button"
          onClick={handleCreate}
          style={{ background: 'var(--spc-view-success-fill)' }}
          className="px-6 py-2.5 text-white rounded-lg cursor-pointer font-semibold text-sm hover:opacity-95 transition"
        >
          Create Campaign
        </button>
      </div>
    );
  }

  const totalPages = Math.max(1, Math.ceil(campaigns.length / Math.max(1, pageSize)));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedCampaigns = campaigns.slice((safePage - 1) * pageSize, safePage * pageSize);

  return (
    <div style={{ background: 'var(--spc-view-surface)', borderColor: 'var(--spc-view-border)' }} className="p-5 sm:p-7 rounded-xl border">
      <div className="flex flex-wrap justify-between items-center gap-3 mb-5">
        <h3 style={{ color: 'var(--spc-view-text)' }} className="m-0 text-lg font-bold">Outgoing Campaigns ({campaigns.length})</h3>
        <button
          type="button"
          onClick={() => setShowCreate(true)}
          style={{ background: 'var(--spc-view-action)' }}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-white rounded-lg cursor-pointer text-sm font-semibold hover:opacity-95 transition"
        >
          <Plus size={16} /> <span>New Campaign</span>
        </button>
      </div>
      <MobileTableView id="AiCallCenter/AiCallCenterModule-1"><table style={{ width: '100%', minWidth: widths.reduce((a, b) => a + b, 0), tableLayout: 'fixed', borderCollapse: 'collapse' }}>
        <thead style={{ backgroundColor: 'var(--th-bg)' }}>
          <tr style={{ textAlign: 'left', color: 'var(--text-secondary)', fontSize: '0.85rem' }}>
            {['Name', 'Status', 'Contacts', 'Interested', 'Action'].map((label, index) => <ResizableHeader key={label} label={label} index={index} width={widths[index]} defaultWidth={defaults[index]} onWidth={setWidth} />)}
          </tr>
        </thead>
        <tbody>
          {paginatedCampaigns.map((c) => (
            <tr key={c.id} style={{ borderTop: '1px solid var(--spc-view-border)' }}>
              <td style={{ padding: '1rem', fontWeight: 600 }}>
                <div>{c.campaign_name}</div>
                {c.agent?.name && <div className="text-xs text-muted font-normal">Agent: {c.agent.name} ({c.voice_mode || 'xml_turn'})</div>}
              </td>
              <td style={{ padding: '1rem' }}>{c.status}</td>
              <td style={{ padding: '1rem' }} className="tabular-nums">{c.completed_calls} / {c.total_contacts}</td>
              <td style={{ padding: '1rem', color: 'var(--spc-view-success)', fontWeight: 600 }} className="tabular-nums">{c.interested_count}</td>
              <td style={{ padding: '1rem' }}><button type="button" onClick={() => onSelectCampaign(c.id)} style={{ background: 'var(--spc-view-info-bg)', color: 'var(--spc-view-info)' }} className="px-3 py-1.5 rounded-md cursor-pointer font-semibold text-xs border-none">Manage</button></td>
            </tr>
          ))}
          {campaigns.length === 0 && <tr><td colSpan="5" style={{ padding: '2rem', textAlign: 'center', color: 'var(--spc-view-muted)' }}>No campaigns found.</td></tr>}
        </tbody>
      </table></MobileTableView>
      {campaigns.length > 0 && (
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

function CampaignImportModal({ campaignId, source, onClose, onImported }) {
  const isLeads = source === 'leads';
  const [loading, setLoading] = useState(true);
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState('');
  const [payload, setPayload] = useState(null);
  const [selectedIds, setSelectedIds] = useState(new Set());

  const [search, setSearch] = useState('');
  const [limit, setLimit] = useState('100');
  const [stage, setStage] = useState('');
  const [stateFilter, setStateFilter] = useState('');
  const [ourCompany, setOurCompany] = useState('');
  const [sourceName, setSourceName] = useState('');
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
        limit,
      });
      if (search.trim()) qs.set('search', search.trim());
      if (isLeads) {
        if (stage) qs.set('stage', stage);
        if (stateFilter) qs.set('state', stateFilter);
        if (ourCompany) qs.set('ourCompany', ourCompany);
        if (sourceName) qs.set('sourceName', sourceName);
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
      const ready = new Set((json.items || []).filter((i) => !i.alreadyInCampaign).map((i) => i.id));
      setSelectedIds(ready);
    } catch (err) {
      setError(err?.message || 'Failed to load preview');
    } finally {
      setLoading(false);
    }
  }, [campaignId, source, limit, search, isLeads, stage, stateFilter, ourCompany, sourceName, contactScope, groupId, branch]);

  useEffect(() => {
    const timer = setTimeout(loadPreview, search ? 250 : 0);
    return () => clearTimeout(timer);
  }, [loadPreview, search]);

  const items = payload?.items || [];
  const readyItems = items.filter((i) => !i.alreadyInCampaign);
  const selectedContacts = readyItems.filter((i) => selectedIds.has(i.id));
  const allReadySelected = readyItems.length > 0 && selectedContacts.length === readyItems.length;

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

  return (
    <div style={{ background: 'rgba(15, 23, 42, 0.55)' }} className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div
        style={{ background: 'var(--spc-view-surface)', borderColor: 'var(--spc-view-border)', color: 'var(--spc-view-text)' }}
        className="w-full max-w-5xl max-h-[88vh] rounded-2xl border shadow-2xl flex flex-col overflow-hidden"
      >
        <div style={{ borderColor: 'var(--spc-view-border)' }} className="px-5 py-4 border-b flex items-start justify-between gap-3">
          <div>
            <h3 className="m-0 text-base font-bold flex items-center gap-2">
              {isLeads ? <Users size={18} /> : <Contact size={18} />}
              <span>{isLeads ? 'Import CRM Leads into Campaign' : 'Import from Call Center Contact List'}</span>
            </h3>
            <p style={{ color: 'var(--spc-view-muted)' }} className="m-0 mt-1 text-xs">
              {isLeads
                ? 'Source: CRM Leads table (leads) — maps Firm Name, Contact Person, Business/CP Mobile, State/District, Stage & Requirement.'
                : 'Source: Call Center Contact List (call_contacts & call_contact_groups) — filter Shared/Private contacts by Group & Branch.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            style={{ color: 'var(--spc-view-muted)' }}
            className="p-1.5 rounded-lg bg-transparent border-none cursor-pointer hover:opacity-80"
          >
            <X size={18} />
          </button>
        </div>

        <div style={{ background: 'var(--spc-view-canvas)', borderColor: 'var(--spc-view-border)' }} className="px-5 py-3 border-b flex flex-wrap items-center gap-2 text-xs">
          <div className="relative flex-1 min-w-[200px]">
            <Search size={14} className="absolute left-2.5 top-2.5 text-muted" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={isLeads ? 'Search firm, name, mobile, city, requirement...' : 'Search name, mobile, branch, group...'}
              style={{ borderColor: 'var(--spc-view-border)', background: 'var(--spc-view-surface)' }}
              className="w-full pl-8 pr-3 py-1.5 rounded-lg border text-xs"
            />
          </div>

          {isLeads ? (
            <>
              <select value={ourCompany} onChange={(e) => setOurCompany(e.target.value)} style={{ borderColor: 'var(--spc-view-border)', background: 'var(--spc-view-surface)' }} className="px-2.5 py-1.5 rounded-lg border text-xs">
                <option value="">All Companies</option>
                {(payload?.filters?.companies || []).map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
              <select value={stage} onChange={(e) => setStage(e.target.value)} style={{ borderColor: 'var(--spc-view-border)', background: 'var(--spc-view-surface)' }} className="px-2.5 py-1.5 rounded-lg border text-xs">
                <option value="">All Lead Stages</option>
                {(payload?.filters?.stages || []).map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
              <select value={stateFilter} onChange={(e) => setStateFilter(e.target.value)} style={{ borderColor: 'var(--spc-view-border)', background: 'var(--spc-view-surface)' }} className="px-2.5 py-1.5 rounded-lg border text-xs">
                <option value="">All States</option>
                {(payload?.filters?.states || []).map((st) => <option key={st} value={st}>{st}</option>)}
              </select>
              <select value={sourceName} onChange={(e) => setSourceName(e.target.value)} style={{ borderColor: 'var(--spc-view-border)', background: 'var(--spc-view-surface)' }} className="px-2.5 py-1.5 rounded-lg border text-xs">
                <option value="">All Sources</option>
                {(payload?.filters?.sources || []).map((src) => <option key={src} value={src}>{src}</option>)}
              </select>
            </>
          ) : (
            <>
              <select value={contactScope} onChange={(e) => setContactScope(e.target.value)} style={{ borderColor: 'var(--spc-view-border)', background: 'var(--spc-view-surface)' }} className="px-2.5 py-1.5 rounded-lg border text-xs">
                <option value="all">Shared + My Private</option>
                <option value="shared">Shared Directory Only</option>
                <option value="private">My Private Only</option>
              </select>
              <select value={groupId} onChange={(e) => setGroupId(e.target.value)} style={{ borderColor: 'var(--spc-view-border)', background: 'var(--spc-view-surface)' }} className="px-2.5 py-1.5 rounded-lg border text-xs">
                <option value="">All Contact Groups</option>
                {(payload?.filters?.groups || []).map((g) => <option key={g.id} value={g.id}>{g.name} ({g.scope})</option>)}
              </select>
              <select value={branch} onChange={(e) => setBranch(e.target.value)} style={{ borderColor: 'var(--spc-view-border)', background: 'var(--spc-view-surface)' }} className="px-2.5 py-1.5 rounded-lg border text-xs">
                <option value="all">All Branches</option>
                {(payload?.filters?.branches || []).map((b) => <option key={b} value={b}>{b}</option>)}
              </select>
            </>
          )}

          <select value={limit} onChange={(e) => setLimit(e.target.value)} style={{ borderColor: 'var(--spc-view-border)', background: 'var(--spc-view-surface)' }} className="px-2.5 py-1.5 rounded-lg border text-xs">
            <option value="50">Show 50</option>
            <option value="100">Show 100</option>
            <option value="250">Show 250</option>
          </select>
        </div>

        <div style={{ borderColor: 'var(--spc-view-border)' }} className="px-5 py-2 border-b flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <Filter size={13} className="text-muted" />
            <span>
              Matched: <strong>{payload?.totalMatched ?? 0}</strong> • Showing: <strong>{items.length}</strong> • Ready to Import:{' '}
              <strong style={{ color: 'var(--spc-view-success)' }}>{readyItems.length}</strong> • Already Added:{' '}
              <strong style={{ color: 'var(--spc-view-muted)' }}>{payload?.alreadyAddedCount ?? 0}</strong>
            </span>
          </div>
          {readyItems.length > 0 && (
            <button
              type="button"
              onClick={toggleAll}
              style={{ color: 'var(--spc-view-info)' }}
              className="bg-transparent border-none text-xs font-semibold cursor-pointer underline"
            >
              {allReadySelected ? 'Clear Selection' : `Select All Ready (${readyItems.length})`}
            </button>
          )}
        </div>

        {error && (
          <div style={{ background: 'var(--spc-view-danger-bg)', color: 'var(--spc-view-danger)' }} className="mx-5 mt-3 px-3 py-2 rounded-lg text-xs font-semibold">
            {error}
          </div>
        )}

        <div className="flex-1 overflow-auto px-5 py-3">
          {loading ? (
            <div className="py-12 text-center text-muted text-sm"><Loader2 size={18} className="animate-spin inline-block mr-2" /> Loading {isLeads ? 'CRM Leads' : 'Contact List'}...</div>
          ) : items.length === 0 ? (
            <div className="py-12 text-center text-muted text-sm">No matching contacts with valid 10-digit phone numbers found for the active filters.</div>
          ) : (
            <table className="w-full text-xs border-collapse">
              <thead style={{ backgroundColor: 'var(--th-bg)' }}>
                <tr className="text-left border-b border-line" style={{ color: 'var(--text-secondary)' }}>
                  <th className="py-2 px-2.5 w-9">
                    <input type="checkbox" checked={allReadySelected} onChange={toggleAll} disabled={readyItems.length === 0} />
                  </th>
                  <th className="py-2 px-2.5 font-semibold">Name</th>
                  <th className="py-2 px-2.5 font-semibold">{isLeads ? 'Firm / Company' : 'Department / Role'}</th>
                  <th className="py-2 px-2.5 font-semibold">Mobile</th>
                  <th className="py-2 px-2.5 font-semibold">{isLeads ? 'Location' : 'Branch & Groups'}</th>
                  <th className="py-2 px-2.5 font-semibold">{isLeads ? 'Requirement & Stage' : 'Scope & Status'}</th>
                </tr>
              </thead>
              <tbody>
                {items.map((item) => {
                  const checked = selectedIds.has(item.id);
                  return (
                    <tr
                      key={item.id}
                      onClick={() => !item.alreadyInCampaign && toggleOne(item.id)}
                      style={{ borderBottom: '1px solid var(--spc-view-border)' }}
                      className={item.alreadyInCampaign ? 'opacity-55' : 'cursor-pointer hover:bg-canvas/70'}
                    >
                      <td className="py-2 px-2.5">
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={item.alreadyInCampaign}
                          onChange={() => {}}
                        />
                      </td>
                      <td className="py-2 px-2.5 font-semibold">
                        <div>{item.name || '—'}</div>
                        {item.lead_ref_id && <div className="text-[10px] text-muted font-normal">Ref: {item.lead_ref_id}</div>}
                      </td>
                      <td className="py-2 px-2.5">{item.company_name || '—'}</td>
                      <td className="py-2 px-2.5 tabular-nums font-medium">{item.mobile}</td>
                      <td className="py-2 px-2.5 text-muted">
                        {isLeads ? (
                          <span>{[item.district, item.state].filter(Boolean).join(', ') || '—'}</span>
                        ) : (
                          <div>
                            <div>{item.branch_code || 'All Branches'}</div>
                            {item.groups?.length > 0 && <div className="text-[10px] text-indigo-600">{item.groups.join(', ')}</div>}
                          </div>
                        )}
                      </td>
                      <td className="py-2 px-2.5">
                        {item.alreadyInCampaign ? (
                          <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-600 text-[10px] font-semibold">Already in Campaign</span>
                        ) : isLeads ? (
                          <div className="flex flex-wrap gap-1 items-center">
                            {item.stage && <span className="px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 text-[10px] font-semibold">{item.stage}</span>}
                            {item.our_company && <span className="px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 text-[10px] font-semibold">{item.our_company}</span>}
                            {item.product_interest && <span className="text-[11px] text-muted">{item.product_interest}</span>}
                          </div>
                        ) : (
                          <span className={`px-2 py-0.5 rounded text-[10px] font-semibold ${item.scope === 'private' ? 'bg-amber-50 text-amber-800' : 'bg-emerald-50 text-emerald-700'}`}>
                            {item.scope}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>

        <div style={{ borderColor: 'var(--spc-view-border)' }} className="px-5 py-3.5 border-t flex items-center justify-between gap-3">
          <div style={{ color: 'var(--spc-view-muted)' }} className="text-xs">
            Selected: <strong>{selectedContacts.length}</strong> contact(s) will be added cleanly with full metadata (duplicates automatically skipped).
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              style={{ borderColor: 'var(--spc-view-border)', color: 'var(--spc-view-text)' }}
              className="px-4 py-2 rounded-lg border bg-canvas text-xs font-semibold cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={importing || selectedContacts.length === 0}
              onClick={handleConfirmImport}
              style={{ background: 'var(--spc-view-action)' }}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-white text-xs font-semibold border-none cursor-pointer disabled:opacity-50"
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
function CampaignDetail({ id, onBack }) {
  const [data, setData] = useState(null);
  const [dialing, setDialing] = useState(false);
  const [importModalSource, setImportModalSource] = useState(null);
  const [contactSearch, setContactSearch] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useCrmPageSize();
  const defaults = AI_CONTACT_WIDTHS;
  const [widths, setWidths] = useTableWidths('ai-contacts-v2-widths', defaults);
  const setWidth = (index, width) => setWidths((current) => current.map((item, i) => (i === index ? width : item)));

  const fetchDetail = useCallback(async () => {
    const res = await fetch(`/api/ai/campaign/${id}`);
    const json = await res.json();
    setData(json);
  }, [id]);

  useEffect(() => {
    fetch(`/api/ai/campaign/${id}`).then((response) => response.json()).then(setData).catch(() => setData({ error: 'Could not load campaign' }));
  }, [id]);

  const handleUpload = (e) => {
    const file = e.target.files[0];
    if (!file) return;
    Papa.parse(file, {
      header: true,
      skipEmptyLines: true,
      transformHeader: (h) => h.toLowerCase().trim(),
      complete: async (results) => {
        const r = await fetch('/api/ai/campaign/upload-contacts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ campaign_id: id, source: 'csv', contacts: results.data }),
        });
        const d = await r.json();
        if (d.success) {
          const skipNote = d.skippedDuplicates > 0 ? ` (${d.skippedDuplicates} duplicates skipped)` : '';
          alert(`Uploaded ${d.count} valid contacts${skipNote}!`);
          fetchDetail();
        } else {
          alert(d.error);
        }
      },
    });
  };

  const handleStart = async () => {
    try {
      const response = await fetch('/api/ai/campaign/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ campaign_id: id }),
      });
      const result = await response.json();
      if (!response.ok) alert(result.error || 'Could not start campaign');
      else { alert(result.message); await fetchDetail(); }
    } catch { alert('Could not start campaign'); }
  };

  const handleStop = async () => {
    try {
      const response = await fetch('/api/ai/campaign/stop', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ campaign_id: id }),
      });
      if (!response.ok) throw new Error();
      await fetchDetail();
    } catch { alert('Could not pause campaign'); }
  };

  const dialNext = async () => {
    setDialing(true);
    try {
      const r = await fetch('/api/ai/campaign/dial-next', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ campaign_id: id }),
      });
      const d = await r.json();
      alert(d.success ? (d.dialed ? 'AI call initiated for one contact' : d.message) : (d.error || 'Call failed'));
      await fetchDetail();
    } catch { alert('Call failed'); }
    finally { setDialing(false); }
  };

  if (!data) return <div className="p-8 text-center text-muted"><Loader2 className="animate-spin inline-block" /></div>;
  if (data.error) return <div style={{ color: 'var(--spc-view-danger)' }} className="p-8 font-semibold">Error: {data.error}</div>;
  if (!data.campaign) return <div className="p-8 text-muted">Campaign not found.</div>;

  const { campaign, contacts = [] } = data;
  const filteredContacts = contacts.filter((c) => {
    if (!contactSearch.trim()) return true;
    const term = contactSearch.toLowerCase();
    return `${c.name || ''} ${c.company_name || ''} ${c.mobile || ''} ${c.state || ''} ${c.district || ''} ${c.product_interest || ''} ${c.custom_1 || ''} ${c.source_type || ''}`
      .toLowerCase()
      .includes(term);
  });
  const totalContactPages = Math.max(1, Math.ceil(filteredContacts.length / Math.max(1, pageSize)));
  const safeContactPage = Math.min(currentPage, totalContactPages);
  const paginatedContacts = filteredContacts.slice((safeContactPage - 1) * pageSize, safeContactPage * pageSize);

  return (
    <div className="flex flex-col gap-5">
      {importModalSource && (
        <CampaignImportModal
          campaignId={id}
          source={importModalSource}
          onClose={() => setImportModalSource(null)}
          onImported={fetchDetail}
        />
      )}
      <div style={{ background: 'var(--spc-view-surface)', borderColor: 'var(--spc-view-border)' }} className="p-5 rounded-xl border flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div className="min-w-0">
          <button type="button" onClick={onBack} style={{ color: 'var(--spc-view-muted)' }} className="flex items-center gap-1.5 bg-transparent border-none cursor-pointer mb-2 text-sm hover:opacity-80">
            <ArrowLeft size={16} /> <span>Back to Campaigns</span>
          </button>
          <h2 style={{ color: 'var(--spc-view-text)' }} className="m-0 flex flex-wrap items-center gap-2 text-xl font-bold">
            <span>{campaign.campaign_name}</span>
            <span style={{ background: 'var(--spc-view-raised)' }} className="text-xs px-2 py-0.5 rounded-md font-semibold">{campaign.status}</span>
            <span className="text-xs px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-700 font-semibold">{campaign.voice_mode || 'xml_turn'}</span>
          </h2>
        </div>
        <div className="flex flex-wrap gap-2.5 shrink-0">
          {campaign.status === 'draft' || campaign.status === 'stopped' ? (
            <button type="button" onClick={handleStart} style={{ background: 'var(--spc-view-success-fill)' }} className="inline-flex items-center gap-2 px-4 py-2 text-white rounded-lg cursor-pointer font-semibold text-sm hover:opacity-95 transition">
              <PlayCircle size={18} /> <span>Start Campaign</span>
            </button>
          ) : (
            <button type="button" onClick={handleStop} style={{ background: 'var(--spc-view-warning-fill)' }} className="inline-flex items-center gap-2 px-4 py-2 text-white rounded-lg cursor-pointer font-semibold text-sm hover:opacity-95 transition">
              <StopCircle size={18} /> <span>Pause Campaign</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setImportModalSource('contact_list')}
            style={{ background: 'var(--spc-view-canvas)', borderColor: 'var(--spc-view-border)', color: 'var(--spc-view-text)' }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 border rounded-lg cursor-pointer font-semibold text-xs sm:text-sm hover:opacity-90"
          >
            <Contact size={16} /> <span>Import Contact List</span>
          </button>

          <button
            type="button"
            onClick={() => setImportModalSource('leads')}
            style={{ background: 'var(--spc-view-canvas)', borderColor: 'var(--spc-view-border)', color: 'var(--spc-view-text)' }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 border rounded-lg cursor-pointer font-semibold text-xs sm:text-sm hover:opacity-90"
          >
            <Users size={16} /> <span>Import CRM Leads</span>
          </button>

          <label style={{ background: 'var(--spc-view-canvas)', borderColor: 'var(--spc-view-border)', color: 'var(--spc-view-text)' }} className="inline-flex items-center gap-2 px-4 py-2 border rounded-lg cursor-pointer font-semibold text-sm hover:opacity-90 transition">
            <Upload size={18} /> <span>Upload CSV</span>
            <input type="file" accept=".csv" onClick={(e) => { e.target.value = null; }} onChange={handleUpload} className="hidden" />
          </label>
        </div>
      </div>

      {campaign.status === 'running' && (
        <div style={{ background: 'var(--spc-view-info-bg)', borderColor: 'var(--spc-view-info-border)' }} className="border p-5 rounded-xl flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
          <div>
            <h4 style={{ color: 'var(--spc-view-info)' }} className="m-0 mb-1 font-bold text-sm">Campaign is Running ({campaign.voice_mode || 'xml_turn'})</h4>
            <p style={{ color: 'var(--spc-view-info)' }} className="m-0 text-xs sm:text-sm">Dial one contact manually or let the scheduled worker trigger Plivo AI calls automatically.</p>
          </div>
          <button type="button" onClick={dialNext} disabled={dialing} style={{ background: 'var(--spc-view-action)' }} className="inline-flex items-center gap-2 px-5 py-2.5 text-white rounded-lg cursor-pointer font-semibold text-sm shrink-0 disabled:opacity-60">
            <PhoneOutgoing size={18} /> <span>{dialing ? 'Dialing...' : 'Dial Next Contact'}</span>
          </button>
        </div>
      )}

      <div style={{ background: 'var(--spc-view-surface)', borderColor: 'var(--spc-view-border)' }} className="p-5 rounded-xl border">
        <div className="flex flex-wrap justify-between items-center gap-3 mb-4">
          <h3 style={{ color: 'var(--spc-view-text)' }} className="m-0 text-base font-bold tabular-nums">
            Contacts ({filteredContacts.length}{contactSearch ? ` of ${contacts.length}` : ''})
          </h3>
          <input
            value={contactSearch}
            onChange={(e) => { setContactSearch(e.target.value); setCurrentPage(1); }}
            placeholder="Search name, company, mobile, city..."
            style={{ borderColor: 'var(--spc-view-border)' }}
            className="px-3 py-1.5 rounded-lg border bg-canvas text-xs min-w-[220px]"
          />
        </div>
        <div className="overflow-x-auto">
          <MobileTableView id="AiCallCenter/AiCallCenterModule-2"><table style={{ width: '100%', minWidth: widths.reduce((a, b) => a + b, 0), tableLayout: 'fixed', borderCollapse: 'collapse', fontSize: '0.85rem' }}>
            <thead style={{ backgroundColor: 'var(--th-bg)' }}>
              <tr style={{ textAlign: 'left', color: 'var(--text-secondary)' }}>
                {['Name', 'Company / Firm', 'Mobile', 'Location / Branch', 'Requirement / Stage', 'Source', 'Status', 'AI Result'].map((label, index) => <ResizableHeader key={label} label={label} index={index} width={widths[index]} defaultWidth={defaults[index]} onWidth={setWidth} />)}
              </tr>
            </thead>
            <tbody>
              {paginatedContacts.map((c) => {
                const locationText = [c.district, c.state].filter(Boolean).join(', ') || c.custom_1 || '—';
                const interestParts = [c.product_interest, c.custom_1 && c.state ? c.custom_1 : '', c.custom_2].filter(Boolean);
                return (
                  <tr key={c.id} style={{ borderTop: '1px solid var(--spc-view-border)' }}>
                    <td style={{ padding: '0.7rem 0.9rem' }} className="font-medium truncate">{c.name || c.company_name || '—'}</td>
                    <td style={{ padding: '0.7rem 0.9rem' }} className="text-muted truncate">{c.company_name || '—'}</td>
                    <td style={{ padding: '0.7rem 0.9rem' }} className="tabular-nums">{c.mobile}</td>
                    <td style={{ padding: '0.7rem 0.9rem' }} className="text-muted truncate">{locationText}</td>
                    <td style={{ padding: '0.7rem 0.9rem' }} className="text-muted truncate" title={interestParts.join(' • ')}>
                      {interestParts.length > 0 ? interestParts.join(' • ') : '—'}
                    </td>
                    <td style={{ padding: '0.7rem 0.9rem' }}>
                      <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 text-[11px] font-semibold">
                        {c.source_type === 'leads' ? 'CRM Leads' : c.source_type === 'contact_list' ? 'Contact List' : (c.source_type || 'CSV')}
                      </span>
                    </td>
                    <td style={{ padding: '0.7rem 0.9rem' }}>{c.call_status}</td>
                    <td style={{ padding: '0.7rem 0.9rem', fontWeight: 600, color: c.ai_result === 'Interested' ? 'var(--spc-view-success)' : 'inherit' }}>{c.ai_result || '—'}</td>
                  </tr>
                );
              })}
              {filteredContacts.length === 0 && (
                <tr><td colSpan={8} style={{ padding: '2rem', textAlign: 'center', color: 'var(--spc-view-muted)' }}>No contacts found. Use Import CRM Leads, Import Contact List, or Upload CSV above.</td></tr>
              )}
            </tbody>
          </table></MobileTableView>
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
