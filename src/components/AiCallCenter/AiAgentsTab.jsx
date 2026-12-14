'use client';

import React, { useEffect, useId, useState } from 'react';
import {
  Bot,
  Plus,
  BookOpen,
  Cpu,
  ShieldCheck,
  ShieldAlert,
  Search,
  Edit3,
  CheckCircle2,
  AlertTriangle,
  ExternalLink,
  Loader2,
  Save,
  ArrowLeft,
  Sparkles,
} from 'lucide-react';
import { getTenantProducts } from '@/app/actions/tenantProducts';

const OPENAI_REALTIME_TTS_OPTION = {
  id: 'openai_realtime',
  label: 'OpenAI Realtime Audio (~0.4s Ultra-Fast One-Voice)',
  streaming: true,
  indiaRegion: false,
  voices: ['marin', 'coral', 'shimmer', 'alloy', 'ash', 'ballad', 'echo', 'sage', 'verse', 'cedar'],
  voiceLabels: {
    marin: 'Marin — Warm Conversational (OpenAI Realtime)',
    coral: 'Coral — Expressive Female (OpenAI Realtime)',
    shimmer: 'Shimmer — Clear Gentle Female (OpenAI Realtime)',
    alloy: 'Alloy — Balanced Neutral (OpenAI Realtime)',
    ash: 'Ash — Crisp Friendly (OpenAI Realtime)',
    ballad: 'Ballad — Calm Soft (OpenAI Realtime)',
    echo: 'Echo — Warm Male (OpenAI Realtime)',
    sage: 'Sage — Calm Professional (OpenAI Realtime)',
    verse: 'Verse — Dynamic Natural (OpenAI Realtime)',
    cedar: 'Cedar — Steady Natural (OpenAI Realtime)',
  },
};

export const VOICE_LANGUAGE_OPTIONS = [
  { id: 'Hindi', label: 'Hindi (hi-IN)' },
  { id: 'Hinglish', label: 'Hinglish (Hindi + English)' },
  { id: 'English', label: 'English-India (en-IN)' },
  { id: 'Punjabi', label: 'Punjabi (pa-IN)' },
  { id: 'Marathi', label: 'Marathi (mr-IN)' },
  { id: 'Gujarati', label: 'Gujarati (gu-IN)' },
  { id: 'Bengali', label: 'Bengali (bn-IN)' },
  { id: 'Tamil', label: 'Tamil (ta-IN)' },
  { id: 'Telugu', label: 'Telugu (te-IN)' },
  { id: 'Kannada', label: 'Kannada (kn-IN)' },
  { id: 'Malayalam', label: 'Malayalam (ml-IN)' },
  { id: 'Auto', label: 'Auto (Match Caller Language)' },
];

const KNOWLEDGE_MODE_OPTIONS = [
  { id: 'all_approved_public', label: 'All Approved Public Knowledge', desc: 'Retrieves any active, indexed, external-voice-approved public document for this organization/branch.' },
  { id: 'selected_categories', label: 'Selected Knowledge Categories', desc: 'Restricts agent retrieval to specific knowledge categories (e.g., products, warranty, support).' },
  { id: 'selected_documents', label: 'Selected Knowledge Documents', desc: 'Restricts agent retrieval to explicitly checked approved documents.' },
  { id: 'product_specific', label: 'Product-Specific Knowledge', desc: 'Retrieves only documents linked to the selected catalog products.' },
  { id: 'agent_specific', label: 'Agent-Specific Approved Knowledge', desc: 'Uses only approved documents assigned directly to this agent.' },
  { id: 'none', label: 'No Knowledge Base (Script / Prompt Only)', desc: 'Disables RAG retrieval; replies strictly using prompt rules and human escalation.' },
];

const VOICE_MODE_OPTIONS = [
  { id: 'xml_turn', label: 'Plivo XML turn loop' },
  { id: 'stream_ws', label: 'Bidirectional WebSocket stream' },
  { id: 'plivo_agent', label: 'Legacy external Plivo agent' },
];

const AGENT_DIRECTIONS = {
  both: 'Incoming and outgoing',
  inbound: 'Incoming only',
  outbound: 'Outgoing only',
};

const AGENT_STATUSES = {
  active: { label: 'Active', color: 'var(--spc-view-success)', background: 'var(--spc-view-success-bg)' },
  paused: { label: 'Paused', color: 'var(--spc-view-warning)', background: 'var(--spc-view-warning-bg)' },
  archived: { label: 'Archived', color: 'var(--spc-view-muted)', background: 'var(--spc-view-canvas)' },
};

const UNKNOWN_AGENT_STATUS = {
  label: 'Status unavailable', color: 'var(--spc-view-muted)', background: 'var(--spc-view-canvas)',
};

const EMPTY_AGENT_DATA = {
  agents: [],
  docs: [],
  products: [],
  voiceMeta: { sttProviders: [], ttsProviders: [], voiceCapabilities: [] },
  migrationPending: false,
  loadError: '',
};

const DEFAULT_AGENT_FORM = {
  name: '',
  description: '',
  direction: 'both',
  branch_code: 'all',
  status: 'active',
  language: 'Hindi',
  voice_mode: 'xml_turn',
  llm_provider: 'openai',
  llm_model: 'gpt-4o-mini',
  stt_provider: 'plivo_speech',
  tts_provider: 'plivo_koyal',
  voice_id: '6uWzc4xFj31t4jNJUaED',
  knowledge_mode: 'all_approved_public',
  selected_categories: [],
  selected_document_ids: [],
  selected_product_ids: [],
  agent_approved_document_ids: [],
  greeting_message: 'नमस्ते! मैं मीरा बोल रही हूँ। बताइए, मैं आपकी क्या मदद कर सकती हूँ?',
  system_prompt: 'You are a warm, concise Indian customer support and sales voice executive.',
  escalation_mode: 'telecalling_desk',
  escalation_number: '',
  india_only_enforced: false,
  max_call_seconds: 740,
};

function buildTenantAgentPresets(companyLabel = 'our company') {
  const co = String(companyLabel || 'our company').trim() || 'our company';
  return [
    {
      id: 'smart_router',
      label: 'All-in-One Smart Router (Customer / Dealer / Distributor)',
      greeting: `नमस्ते सर! मैं मीरा बोल रही हूँ ${co} से। क्या अभी 1 से 2 मिनट बात करने का सही समय है?`,
      prompt: [
        `Role: ${co} Voice Qualification Executive (Hinglish).`,
        `1. Identify Caller Role politely if unclear: ask whether they are an End-Customer/Farmer, looking for Retail Dealership (Dealer), or Wholesale Distributorship (Distributor). Immediately follow whichever role the caller mentions.`,
        `2. If End-Customer / Farmer: ask which product/machine they want, required size/capacity/spec, and their City/District/State/Pincode. Never ask business/warehouse/capital questions. Offer local team follow-up + WhatsApp catalog and mark [[OUTCOME:Interested]].`,
        `3. If Retail Dealer / Dealership: NEVER ask "how many dealers do you have?". Ask Firm/Showroom name, City/State, showroom/outlet availability, current brands dealt, monthly customer walk-ins, and planned initial investment budget.`,
        `4. If Wholesale Distributor / Distributorship: ask Firm name, Territory (State/District), existing brands distributed, number of dealers in network, warehouse & sales team, and planned investment/working capital.`,
        `5. Knowledge & Objections: answer product/company/objection questions strictly from Knowledge Base first. Never invent fixed pricing, margins, or unverified investment amounts — say our Regional/Area Sales Manager will share complete commercial terms within 24-48 hours.`,
        `6. Closing: confirm their WhatsApp number for company profile/catalogue, thank them warmly, mark [[OUTCOME:Interested]], and append [[END_CALL]] after final goodbye.`,
      ].join('\n'),
    },
    {
      id: 'dealer_recruitment',
      label: 'B2B Dealer Recruitment (Retail Dealership)',
      greeting: `नमस्ते सर! मैं मीरा बोल रही हूँ ${co} से। क्या अभी 1 से 2 मिनट बात करने का सही समय है?`,
      prompt: [
        `Role: ${co} Authorized Dealer Recruitment Executive.`,
        `1. Purpose: tell caller ${co} is appointing Authorized Dealers in selected areas to expand local customer reach.`,
        `2. Qualify one turn at a time: Firm/Showroom name & City/District/State, whether they currently run an outlet/showroom, brands handled, monthly customer enquiries, and planned initial investment budget.`,
        `3. Never ask a single Dealer how many sub-dealers they manage, and never invent exact margins/pricing unless explicitly in Knowledge Base.`,
        `4. Benefits: highlight strong dealer support, marketing & technical training, and wide product range from Knowledge Base.`,
        `5. Next Step: confirm WhatsApp number to share dealership profile & Area Sales Manager callback within 24-48 hours, mark [[OUTCOME:Interested]], and append [[END_CALL]] at goodbye.`,
      ].join('\n'),
    },
    {
      id: 'distributor_recruitment',
      label: 'B2B Distributor Recruitment (Regional Network)',
      greeting: `नमस्ते सर! मैं मीरा बोल रही हूँ ${co} से। क्या अभी 1 से 2 मिनट बात करने का सही समय है?`,
      prompt: [
        `Role: ${co} Regional Distributor Recruitment Executive.`,
        `1. Purpose: explain ${co} is appointing regional Distributors to build and supply a dealer network.`,
        `2. Qualify step-by-step: Firm name & State/District, current brands distributed, approximate dealer count in their network, warehouse/godown facility, dedicated sales team, and planned investment budget.`,
        `3. If caller asks specifically for single Retail Dealership instead of Distributorship, smoothly switch to Dealer questions (no sub-dealer count needed).`,
        `4. Next Step: confirm WhatsApp number for company presentation & Regional Business Manager call within 24-48 hours, mark [[OUTCOME:Interested]], and append [[END_CALL]] at goodbye.`,
      ].join('\n'),
    },
    {
      id: 'customer_advisory',
      label: 'Customer / Farmer Enquiry & Product Advisory',
      greeting: `नमस्ते! मैं मीरा बोल रही हूँ ${co} AI Desk से। बताइए, आपको किस प्रोडक्ट या सर्विस की जानकारी चाहिए?`,
      prompt: [
        `Role: ${co} Customer Product Advisor.`,
        `1. Greet warmly and answer caller's product/feature questions strictly from authorized Knowledge Base in simple 1-2 sentence Hinglish.`,
        `2. Collect exact need: product/model name, size/capacity/spec requirement, purchase timeline, and Location (City/District/State/Pincode).`,
        `3. Never ask end-customers B2B dealer/warehouse questions.`,
        `4. Confirm nearest dealer / sales executive callback + WhatsApp brochure, mark [[OUTCOME:Interested]], and append [[END_CALL]] at closing.`,
      ].join('\n'),
    },
  ];
}

export default function AiAgentsTab({ tenantId, userCompany, onNavigateTab }) {
  const fieldId = useId();
  const [loadRevision, setLoadRevision] = useState(0);
  const [agentData, setAgentData] = useState(null);
  const workspaceKey = JSON.stringify([tenantId, userCompany]);
  const requestKey = JSON.stringify([tenantId, userCompany, loadRevision]);
  const loading = agentData?.requestKey !== requestKey;
  const { agents, docs, products, voiceMeta, migrationPending, loadError } = loading ? EMPTY_AGENT_DATA : agentData;

  const [editingId, setEditingId] = useState(null); // null = list view, 'new' = create, uuid = edit
  const [form, setForm] = useState(DEFAULT_AGENT_FORM);
  const [saving, setSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState(null);

  // Knowledge Preview & Retrieval Tester
  const [selectedAgentId, setSelectedAgentId] = useState(null);
  const selectedAgentDetail = agents.find((agent) => agent.id === selectedAgentId);
  const [testQuery, setTestQuery] = useState('');
  const [testingRag, setTestingRag] = useState(false);
  const [ragResult, setRagResult] = useState(null);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;

    async function loadAgents() {
      const qParam = tenantId ? `?tenantId=${encodeURIComponent(tenantId)}` : '';
      try {
        const [agRes, kbRes, modRes, prodRes] = await Promise.all([
          fetch(`/api/ai/agents${qParam}`, { signal }).then(async (response) => {
            const data = await response.json().catch(() => ({}));
            if (!response.ok || !Array.isArray(data.agents)) {
              throw new Error(data.error || 'Could not load AI agents.');
            }
            return data;
          }),
          fetch(`/api/ai/knowledge${qParam}`, { signal }).then((r) => r.json()).catch(() => ({})),
          fetch('/api/ai/models?includeVoice=true', { signal }).then((r) => r.json()).catch(() => ({})),
          getTenantProducts(tenantId || userCompany || 'Default', 'ALL').catch(() => ({ products: [] })),
        ]);

        if (signal.aborted) return;
        setAgentData({
          requestKey,
          agents: agRes.agents,
          docs: kbRes.documents || [],
          products: prodRes?.products || [],
          voiceMeta: {
            sttProviders: modRes.sttProviders || [],
            ttsProviders: modRes.ttsProviders || [],
            voiceCapabilities: modRes.voiceCapabilities || [],
          },
          migrationPending: Boolean(agRes.migrationPending),
          loadError: '',
        });
      } catch (err) {
        if (!signal.aborted) {
          setAgentData({ ...EMPTY_AGENT_DATA, requestKey, loadError: err.message || 'Could not load AI agents.' });
        }
      }
    }

    loadAgents();
    return () => controller.abort();
  }, [requestKey, tenantId, userCompany]);

  const voiceEligibleDocs = docs.filter(
    (d) => d.visibility === 'public' && d.externalVoiceApproved === true && d.isActive !== false
  );
  const internalOrUnapprovedDocs = docs.filter(
    (d) => !(d.visibility === 'public' && d.externalVoiceApproved === true && d.isActive !== false)
  );
  const uniqueCategories = [...new Set(docs.map((d) => String(d.category || 'general').toLowerCase()))].sort();

  const openCreate = () => {
    const companyLabel = userCompany || 'our company';
    const smartPreset = buildTenantAgentPresets(companyLabel)[0];
    setForm({
      ...DEFAULT_AGENT_FORM,
      greeting_message: smartPreset?.greeting || DEFAULT_AGENT_FORM.greeting_message,
      system_prompt: smartPreset?.prompt || DEFAULT_AGENT_FORM.system_prompt,
    });
    setEditingId('new');
    setStatusMsg(null);
  };

  const openEdit = (agent) => {
    const normalizedVoiceId =
      agent.voice_id === 'koyal-default' || agent.voice_id === 'koyal-hindi-female'
        ? '6uWzc4xFj31t4jNJUaED'
        : (agent.voice_id || DEFAULT_AGENT_FORM.voice_id);
    setForm({
      ...DEFAULT_AGENT_FORM,
      ...agent,
      voice_id: normalizedVoiceId,
      selected_categories: Array.isArray(agent.selected_categories) ? agent.selected_categories : [],
      selected_document_ids: Array.isArray(agent.selected_document_ids) ? agent.selected_document_ids : [],
      selected_product_ids: Array.isArray(agent.selected_product_ids) ? agent.selected_product_ids : [],
      agent_approved_document_ids: Array.isArray(agent.agent_approved_document_ids) ? agent.agent_approved_document_ids : [],
    });
    setEditingId(agent.id);
    setStatusMsg(null);
  };

  const toggleArrayValue = (field, value) => {
    setForm((prev) => {
      const curr = Array.isArray(prev[field]) ? prev[field] : [];
      const exists = curr.includes(value);
      return { ...prev, [field]: exists ? curr.filter((v) => v !== value) : [...curr, value] };
    });
  };

  const handleSaveAgent = async () => {
    if (!form.name.trim()) {
      setStatusMsg({ type: 'error', text: 'Agent name is required.' });
      return;
    }
    setSaving(true);
    setStatusMsg(null);
    try {
      const isNew = editingId === 'new';
      const url = isNew ? '/api/ai/agents' : `/api/ai/agents/${editingId}`;
      const method = isNew ? 'POST' : 'PATCH';
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...form, tenantId }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to save AI Agent');
      setEditingId(null);
      setStatusMsg({
        type: json.warning ? 'error' : 'success',
        text: json.warning || (isNew ? 'AI voice agent created.' : 'AI voice agent saved.'),
        workspaceKey,
      });
      setLoadRevision((revision) => revision + 1);
    } catch (err) {
      setStatusMsg({ type: 'error', text: err.message });
    } finally {
      setSaving(false);
    }
  };

  const runRetrievalTest = async (agentId) => {
    if (!testQuery.trim()) return;
    setTestingRag(true);
    setRagResult(null);
    try {
      const res = await fetch(`/api/ai/agents/${agentId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'test_retrieval', query: testQuery, tenantId }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Knowledge retrieval failed.');
      setRagResult({ ...json, agentId });
    } catch (err) {
      setRagResult({ error: err.message, agentId });
    } finally {
      setTestingRag(false);
    }
  };

  const baseTtsList = voiceMeta.ttsProviders.length > 0
    ? voiceMeta.ttsProviders
    : [
        { id: 'plivo_koyal', label: 'Plivo Koyal TTS (koyal-v1 — Exact Meera)' },
        { id: 'plivo_polly', label: 'Plivo Polly Voices (Fallback)' },
        { id: 'sarvam', label: 'Sarvam AI Bulbul TTS (India)' },
      ];
  const agentTtsProviders = [
    ...baseTtsList.slice(0, 1).map((t) =>
      t.id === 'plivo_koyal'
        ? { ...t, label: 'Plivo Koyal TTS (koyal-v1 — Exact Meera ~1.2s in stream_ws)' }
        : t
    ),
    ...(baseTtsList.some((t) => t.id === 'openai_realtime') ? [] : [OPENAI_REALTIME_TTS_OPTION]),
    ...baseTtsList.slice(1),
  ];
  const selectedTtsProviderObj = agentTtsProviders.find((p) => p.id === form.tts_provider);
  const rolePresets = buildTenantAgentPresets(userCompany || 'our company');
  const editingStatus = Object.hasOwn(AGENT_STATUSES, form.status) ? AGENT_STATUSES[form.status] : UNKNOWN_AGENT_STATUS;
  const retrievalResult = ragResult?.agentId === selectedAgentId ? ragResult : null;

  if (loading) {
    return (
      <div className="p-8 text-center text-sm text-muted" role="status">
        <Loader2 className="animate-spin inline-block mr-2" size={16} aria-hidden="true" /> Loading AI agents…
      </div>
    );
  }

  if (editingId) {
    return (
      <div style={{ background: 'var(--spc-view-surface)', borderColor: 'var(--spc-view-border)' }} className="p-5 sm:p-7 rounded-xl border max-w-[960px]">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
          <button
            type="button"
            onClick={() => setEditingId(null)}
            disabled={saving}
            style={{ color: 'var(--spc-view-muted)' }}
            className="flex items-center gap-1.5 bg-transparent border-none cursor-pointer text-sm font-semibold hover:opacity-80 disabled:opacity-60"
          >
            <ArrowLeft size={16} /> Back to AI Agents
          </button>
          <div className="flex flex-wrap gap-2">
            {onNavigateTab && (
              <>
                <button
                  type="button"
                  onClick={() => onNavigateTab('aiknowledgebase')}
                  style={{ borderColor: 'var(--spc-view-border)', color: 'var(--spc-view-text)' }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border bg-canvas text-xs font-semibold cursor-pointer"
                >
                  <BookOpen size={14} /> Manage Knowledge Base <ExternalLink size={12} />
                </button>
                <button
                  type="button"
                  onClick={() => onNavigateTab('aiadmin')}
                  style={{ borderColor: 'var(--spc-view-border)', color: 'var(--spc-view-text)' }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border bg-canvas text-xs font-semibold cursor-pointer"
                >
                  <Cpu size={14} /> Manage AI Models <ExternalLink size={12} />
                </button>
              </>
            )}
          </div>
        </div>

        <h3 style={{ color: 'var(--spc-view-text)' }} className="text-lg font-bold m-0 mb-4 break-words">
          {editingId === 'new' ? 'Create AI Voice Agent' : `Edit AI Voice Agent: ${form.name}`}
        </h3>

        {statusMsg && (
          <div
            role="alert"
            style={{
              background: statusMsg.type === 'error' ? 'var(--spc-view-danger-bg)' : 'var(--spc-view-success-bg)',
              color: 'var(--spc-view-text)',
            }}
            className="p-3 rounded-lg text-sm mb-4 font-medium"
          >
            {statusMsg.text}
          </div>
        )}

        <fieldset style={{ borderColor: 'var(--spc-view-border)' }} className="min-w-0 p-4 rounded-xl border mb-5" disabled={saving}>
          <legend className="px-1 text-sm font-bold">Identity</legend>
          <div className="flex items-center gap-2 mb-4 text-xs text-muted">
            <span>Status</span>
            <span style={{ color: editingStatus.color, background: editingStatus.background }} className="rounded-full px-2 py-0.5 font-semibold">
              {editingStatus.label}
            </span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label htmlFor={`${fieldId}-name`} className="block text-xs font-semibold mb-1.5">Agent Name *</label>
              <input
                id={`${fieldId}-name`}
                value={form.name}
                aria-required="true"
                aria-invalid={statusMsg?.text === 'Agent name is required.' || undefined}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="e.g., Swan Product Sales Hindi Agent"
                style={{ borderColor: 'var(--spc-view-border)' }}
                className="w-full p-2.5 rounded-lg border bg-canvas text-ink text-sm"
              />
            </div>
            <div>
              <label htmlFor={`${fieldId}-direction`} className="block text-xs font-semibold mb-1.5">Direction</label>
              <select
                id={`${fieldId}-direction`}
                value={form.direction}
                onChange={(e) => setForm({ ...form, direction: e.target.value })}
                style={{ borderColor: 'var(--spc-view-border)' }}
                className="w-full p-2.5 rounded-lg border bg-canvas text-ink text-sm"
              >
                <option value="both">Both Incoming &amp; Outgoing</option>
                <option value="inbound">Incoming Calls Only</option>
                <option value="outbound">Outgoing Campaigns Only</option>
              </select>
            </div>
          </div>
        </fieldset>

        <fieldset style={{ borderColor: 'var(--spc-view-border)' }} className="min-w-0 p-4 rounded-xl border mb-5" disabled={saving}>
          <legend className="px-1 text-sm font-bold">Voice</legend>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4">
            <div>
              <label htmlFor={`${fieldId}-voice-mode`} className="block text-xs font-semibold mb-1.5">Voice Transport Mode</label>
              <select
                id={`${fieldId}-voice-mode`}
                value={form.voice_mode}
                onChange={(e) => setForm({ ...form, voice_mode: e.target.value })}
                style={{ borderColor: 'var(--spc-view-border)' }}
                className="w-full p-2.5 rounded-lg border bg-canvas text-ink text-sm"
              >
                {VOICE_MODE_OPTIONS.map((mode) => (
                  <option key={mode.id} value={mode.id}>{mode.label}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor={`${fieldId}-language`} className="block text-xs font-semibold mb-1.5">Primary Language</label>
              <select
                id={`${fieldId}-language`}
                aria-describedby={`${fieldId}-language-help`}
                value={form.language}
                onChange={(e) => setForm({ ...form, language: e.target.value })}
                style={{ borderColor: 'var(--spc-view-border)' }}
                className="w-full p-2.5 rounded-lg border bg-canvas text-ink text-sm"
              >
                {VOICE_LANGUAGE_OPTIONS.map((lang) => (
                  <option key={lang.id} value={lang.id}>{lang.label}</option>
                ))}
              </select>
              <div id={`${fieldId}-language-help`} className="text-[11px] text-muted mt-1">
                Regional Indian languages &amp; Auto work best with WebSocket Stream (stream_ws) or Sarvam Bulbul TTS.
              </div>
            </div>
          </div>

          <div style={{ borderColor: 'var(--spc-view-border)', background: 'var(--spc-view-canvas)' }} className="p-3 rounded-lg border">
            <h4 className="text-xs font-semibold m-0 mb-3">Model and speech providers</h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div>
                <label htmlFor={`${fieldId}-llm-provider`} className="block text-xs font-semibold mb-1">LLM Provider</label>
                <select
                  id={`${fieldId}-llm-provider`}
                  value={form.llm_provider}
                  onChange={(e) => setForm({ ...form, llm_provider: e.target.value })}
                  style={{ borderColor: 'var(--spc-view-border)' }}
                  className="w-full p-2 rounded-lg border bg-surface text-xs"
                >
                  <option value="openai">OpenAI</option>
                  <option value="gemini">Google Gemini</option>
                  <option value="claude">Anthropic Claude</option>
                </select>
              </div>
              <div>
                <label htmlFor={`${fieldId}-llm-model`} className="block text-xs font-semibold mb-1">Voice-Optimized Model</label>
                <select
                  id={`${fieldId}-llm-model`}
                  value={form.llm_model}
                  onChange={(e) => setForm({ ...form, llm_model: e.target.value })}
                  style={{ borderColor: 'var(--spc-view-border)' }}
                  className="w-full p-2 rounded-lg border bg-surface text-xs"
                >
                  {(voiceMeta.voiceCapabilities.length > 0
                    ? voiceMeta.voiceCapabilities.filter((m) => m.provider === form.llm_provider)
                    : [{ id: 'gpt-4o-mini', voiceReady: true }, { id: 'gemini-2.0-flash', voiceReady: true }, { id: 'claude-3-5-haiku', voiceReady: true }]
                  ).map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.id} {m.voiceReady ? '' : '(Slow/Non-streaming)'}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor={`${fieldId}-stt-provider`} className="block text-xs font-semibold mb-1">Streaming STT</label>
                <select
                  id={`${fieldId}-stt-provider`}
                  value={form.stt_provider}
                  onChange={(e) => setForm({ ...form, stt_provider: e.target.value })}
                  style={{ borderColor: 'var(--spc-view-border)' }}
                  className="w-full p-2 rounded-lg border bg-surface text-xs"
                >
                  {(voiceMeta.sttProviders.length > 0
                    ? voiceMeta.sttProviders
                    : [{ id: 'plivo_speech', label: 'Plivo Built-in Speech' }, { id: 'sarvam', label: 'Sarvam AI (India)' }, { id: 'deepgram', label: 'Deepgram Nova-2' }]
                  ).map((s) => (
                    <option key={s.id} value={s.id}>{s.label}</option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor={`${fieldId}-tts-provider`} className="block text-xs font-semibold mb-1">Voice Output TTS</label>
                <select
                  id={`${fieldId}-tts-provider`}
                  value={form.tts_provider}
                  onChange={(e) => {
                    const prov = e.target.value;
                    const meta = agentTtsProviders.find((p) => p.id === prov);
                    setForm({ ...form, tts_provider: prov, voice_id: meta?.voices?.[0] || form.voice_id });
                  }}
                  style={{ borderColor: 'var(--spc-view-border)' }}
                  className="w-full p-2 rounded-lg border bg-surface text-xs"
                >
                  {agentTtsProviders.map((t) => (
                    <option key={t.id} value={t.id}>{t.label}</option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-3">
              <div>
                <label htmlFor={`${fieldId}-voice-id`} className="block text-xs font-semibold mb-1">Voice ID ({form.tts_provider})</label>
                <select
                  id={`${fieldId}-voice-id`}
                  value={form.voice_id}
                  onChange={(e) => setForm({ ...form, voice_id: e.target.value })}
                  style={{ borderColor: 'var(--spc-view-border)' }}
                  className="w-full p-2 rounded-lg border bg-surface text-xs"
                >
                  {(selectedTtsProviderObj?.voices || [
                    '6uWzc4xFj31t4jNJUaED',
                    'Hiqcy02wuf8a4sCMcdNO',
                    'OmziUEKO4d83QuGMo3bP',
                    'nzWUWk5ShuIYGSosxESk',
                    '3gVUACYdS3ibtu8qPruB',
                    'H25SvwivznBqsIx1R7hX',
                    '34AUgJTl9p1TLO99Mc7E',
                    'vGOW5Fzss7kzS9IxCObo',
                    'Polly.Kajal',
                  ]).map((v) => {
                    const label = selectedTtsProviderObj?.voiceLabels?.[v] || v;
                    return <option key={v} value={v}>{label}</option>;
                  })}
                </select>
                <div className="text-[10px] text-muted mt-1 leading-tight">
                  {form.tts_provider === 'openai_realtime'
                    ? 'Speaks greeting & full call in this OpenAI voice (~0.4s).'
                    : 'Uses exact Meera/Koyal Indian voice even inside WebSocket Stream.'}
                </div>
              </div>
              <div className="flex items-end pb-1">
                <label className="flex items-center gap-2 text-xs font-semibold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={!!form.india_only_enforced}
                    onChange={(e) => setForm({ ...form, india_only_enforced: e.target.checked })}
                  />
                  Enforce India-Region Processing
                </label>
              </div>
            </div>
          </div>
        </fieldset>

        <fieldset style={{ borderColor: 'var(--spc-view-border)' }} className="min-w-0 p-4 rounded-xl border mb-5" disabled={saving}>
          <legend className="px-1 text-sm font-bold">Knowledge</legend>
          <p style={{ color: 'var(--spc-view-muted)' }} className="text-xs m-0 mb-3">
            Callers can hear answers from active, indexed public documents with external voice approval.
            {' '}{voiceEligibleDocs.length} of {docs.length} documents are active, public and approved for voice.
          </p>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 mb-4">
            {KNOWLEDGE_MODE_OPTIONS.map((opt) => (
              <label
                key={opt.id}
                style={{
                  borderColor: form.knowledge_mode === opt.id ? 'var(--spc-view-action)' : 'var(--spc-view-border)',
                  background: form.knowledge_mode === opt.id ? 'var(--spc-view-info-bg)' : 'var(--spc-view-surface)',
                }}
                className="p-3 rounded-lg border cursor-pointer flex items-start gap-2.5"
              >
                <input
                  type="radio"
                  name={`${fieldId}-knowledge-mode`}
                  checked={form.knowledge_mode === opt.id}
                  onChange={() => setForm({ ...form, knowledge_mode: opt.id })}
                  className="mt-0.5"
                />
                <div>
                  <div className="text-xs font-bold">{opt.label}</div>
                  <div style={{ color: 'var(--spc-view-muted)' }} className="text-[11px] mt-0.5">{opt.desc}</div>
                </div>
              </label>
            ))}
          </div>

          {form.knowledge_mode === 'selected_categories' && (
            <div className="mb-3">
              <div className="text-xs font-semibold mb-1.5">Allowed Categories</div>
              <div className="flex flex-wrap gap-2">
                {uniqueCategories.length === 0 && <p className="text-xs text-muted m-0">No knowledge categories are available.</p>}
                {uniqueCategories.map((cat) => (
                  <label key={cat} className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-xs bg-surface cursor-pointer">
                    <input
                      type="checkbox"
                      checked={form.selected_categories.includes(cat)}
                      onChange={() => toggleArrayValue('selected_categories', cat)}
                    />
                    <span className="capitalize">{cat}</span>
                  </label>
                ))}
              </div>
            </div>
          )}

          {(form.knowledge_mode === 'selected_documents' || form.knowledge_mode === 'agent_specific') && (
            <div className="mb-3">
              <div className="text-xs font-semibold mb-1.5">
                {form.knowledge_mode === 'agent_specific'
                  ? 'Grant Agent-Specific Approved Knowledge Documents'
                  : 'Select Voice-Approved Documents'}
              </div>
              <div className="max-h-52 overflow-y-auto border rounded-lg p-2 bg-surface flex flex-col gap-1.5">
                {voiceEligibleDocs.length === 0 ? (
                  <div className="text-xs text-muted p-2">
                    No documents currently have Public + External Voice Approval enabled in Knowledge Base (/aiknowledgebase).
                  </div>
                ) : (
                  voiceEligibleDocs.map((d) => {
                    const targetField = form.knowledge_mode === 'agent_specific' ? 'agent_approved_document_ids' : 'selected_document_ids';
                    const checked = (form[targetField] || []).includes(d.id);
                    return (
                      <label key={d.id} className="flex items-center justify-between gap-2 text-xs p-1.5 rounded hover:bg-canvas cursor-pointer">
                        <span className="flex items-center gap-2 min-w-0">
                          <input type="checkbox" checked={checked} onChange={() => toggleArrayValue(targetField, d.id)} />
                          <span className="font-medium truncate">{d.title}</span>
                        </span>
                        <span className="text-[11px] px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 shrink-0">
                          {d.category} • {d.indexingStatus || 'indexed'}
                        </span>
                      </label>
                    );
                  })
                )}
              </div>
            </div>
          )}

          {form.knowledge_mode === 'product_specific' && (
            <div className="mb-3">
              <div className="text-xs font-semibold mb-1.5">Link Tenant Catalog Products</div>
              <div className="max-h-44 overflow-y-auto border rounded-lg p-2 bg-surface flex flex-wrap gap-2">
                {products.length === 0 ? (
                  <span className="text-xs text-muted">No catalog products loaded.</span>
                ) : (
                  products.map((p) => {
                    const pid = String(p.id || p.code || p.name);
                    const checked = form.selected_product_ids.includes(pid);
                    return (
                      <label key={pid} className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded border text-xs cursor-pointer">
                        <input type="checkbox" checked={checked} onChange={() => toggleArrayValue('selected_product_ids', pid)} />
                        <span>{p.name}</span>
                      </label>
                    );
                  })
                )}
              </div>
            </div>
          )}
        </fieldset>

        <fieldset style={{ borderColor: 'var(--spc-view-border)' }} className="min-w-0 p-4 rounded-xl border mb-5" disabled={saving}>
          <legend className="px-1 text-sm font-bold">Script &amp; Handoff</legend>
          <div className="grid grid-cols-1 gap-4">
            <div style={{ borderColor: 'var(--spc-view-border)', background: 'var(--spc-view-canvas)' }} className="p-3.5 rounded-xl border">
              <div className="text-xs font-bold mb-1.5 flex items-center gap-1.5">
                <Sparkles size={14} className="text-indigo-600" /> Script templates
              </div>
              <p style={{ color: 'var(--spc-view-muted)' }} className="text-[11px] m-0 mb-2.5">
                Applying a template replaces the greeting and instructions below. You can edit both before saving.
              </p>
              <div className="flex flex-wrap gap-2">
                {rolePresets.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => setForm((prev) => ({
                      ...prev,
                      greeting_message: preset.greeting,
                      system_prompt: preset.prompt,
                    }))}
                    style={{ borderColor: 'var(--spc-view-border)', color: 'var(--spc-view-text)' }}
                    className="px-2.5 py-1.5 rounded-lg border bg-surface text-[11px] font-semibold cursor-pointer hover:opacity-85"
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label htmlFor={`${fieldId}-greeting`} className="block text-xs font-semibold mb-1.5">Opening Spoken Greeting</label>
              <input
                id={`${fieldId}-greeting`}
                value={form.greeting_message}
                onChange={(e) => setForm({ ...form, greeting_message: e.target.value })}
                style={{ borderColor: 'var(--spc-view-border)' }}
                className="w-full p-2.5 rounded-lg border bg-canvas text-ink text-sm"
              />
              {(/मीरा|meera/i.test(form.greeting_message || '') && /\bAditi\b/i.test(form.system_prompt || '')) && (
                <div className="mt-1 text-[11px] text-amber-700">
                  Note: Your Greeting uses &quot;Meera&quot; while System Instructions mention &quot;Aditi&quot; — keep the persona name consistent (the voice prompt automatically prefers your Greeting name).
                </div>
              )}
            </div>
            <div>
              <label htmlFor={`${fieldId}-system-prompt`} className="block text-xs font-semibold mb-1.5">Agent System Instructions, Qualification Steps &amp; Rules</label>
              <textarea
                id={`${fieldId}-system-prompt`}
                value={form.system_prompt}
                onChange={(e) => setForm({ ...form, system_prompt: e.target.value })}
                style={{ borderColor: 'var(--spc-view-border)' }}
                className="w-full h-56 p-3 rounded-lg border bg-canvas text-ink text-sm font-mono leading-relaxed"
              />
            </div>
            <div>
              <label htmlFor={`${fieldId}-escalation`} className="block text-xs font-semibold mb-1.5">Escalation Target</label>
              <input
                id={`${fieldId}-escalation`}
                type="tel"
                value={form.escalation_number || ''}
                onChange={(e) => setForm({ ...form, escalation_number: e.target.value })}
                placeholder="+91... (Telecalling Desk fallback)"
                style={{ borderColor: 'var(--spc-view-border)' }}
                className="w-full p-2.5 rounded-lg border bg-canvas text-ink text-sm sm:max-w-sm"
              />
            </div>
          </div>
        </fieldset>

        <button
          type="button"
          onClick={handleSaveAgent}
          disabled={saving}
          aria-busy={saving}
          style={{ background: 'var(--spc-view-action)' }}
          className="inline-flex items-center gap-2 px-5 py-2.5 text-white rounded-lg font-semibold text-sm cursor-pointer disabled:opacity-60"
        >
          <Save size={16} /> {saving ? 'Saving Agent...' : 'Save AI Agent'}
        </button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-5">
      {/* Header Banner */}
      <div style={{ background: 'var(--spc-view-surface)', borderColor: 'var(--spc-view-border)' }} className="p-5 rounded-xl border flex flex-wrap justify-between items-center gap-4">
        <div>
          <h2 style={{ color: 'var(--spc-view-text)' }} className="text-lg font-bold m-0">AI Voice Agents</h2>
          <p style={{ color: 'var(--spc-view-muted)' }} className="text-xs sm:text-sm mt-1 mb-0">
            Configure how each agent speaks, which knowledge it can use, and where it hands off calls.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {onNavigateTab && (
            <>
              <button
                type="button"
                onClick={() => onNavigateTab('aiknowledgebase')}
                style={{ borderColor: 'var(--spc-view-border)', color: 'var(--spc-view-text)' }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border bg-canvas text-xs font-semibold cursor-pointer hover:opacity-90"
              >
                <BookOpen size={15} /> Manage Knowledge Base <ExternalLink size={12} />
              </button>
              <button
                type="button"
                onClick={() => onNavigateTab('aiadmin')}
                style={{ borderColor: 'var(--spc-view-border)', color: 'var(--spc-view-text)' }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border bg-canvas text-xs font-semibold cursor-pointer hover:opacity-90"
              >
                <Cpu size={15} /> Manage AI Models <ExternalLink size={12} />
              </button>
            </>
          )}
          <button
            type="button"
            onClick={openCreate}
            style={{ background: 'var(--spc-view-action)' }}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-white rounded-lg text-xs font-semibold cursor-pointer"
          >
            <Plus size={15} /> New AI Agent
          </button>
        </div>
      </div>

      {statusMsg?.type === 'success' && statusMsg.workspaceKey === workspaceKey && (
        <div role="status" style={{ background: 'var(--spc-view-success-bg)', color: 'var(--spc-view-success)' }} className="flex items-center gap-2 p-3 rounded-lg text-sm font-medium">
          <CheckCircle2 size={16} aria-hidden="true" /> {statusMsg.text}
        </div>
      )}

      {loadError && (
        <div role="alert" style={{ background: 'var(--spc-view-danger-bg)', color: 'var(--spc-view-text)' }} className="flex flex-wrap items-center justify-between gap-3 p-4 rounded-xl text-sm">
          <span>{loadError}</span>
          <button type="button" onClick={() => setLoadRevision((revision) => revision + 1)} className="px-3 py-1.5 rounded-lg border bg-surface text-xs font-semibold cursor-pointer">
            Retry
          </button>
        </div>
      )}

      {migrationPending && (
        <div role="status" style={{ background: 'var(--spc-view-warning-bg)', borderColor: 'var(--spc-view-border)' }} className="p-4 rounded-xl border flex items-start gap-3">
          <AlertTriangle size={18} className="shrink-0 mt-0.5 text-amber-600" />
          <div className="text-xs">
            <strong>Database Migration 69 Pending:</strong> Run{' '}
            <code>migrations/69_shared_rag_permissions_and_ai_voice_center.sql</code> in Supabase SQL Editor to persist custom AI Voice Agents and channel permission columns.
          </div>
        </div>
      )}

      {/* Agent Cards + Knowledge Source Preview */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {agents.map((ag) => {
          const status = Object.hasOwn(AGENT_STATUSES, ag.status) ? AGENT_STATUSES[ag.status] : UNKNOWN_AGENT_STATUS;
          const language = VOICE_LANGUAGE_OPTIONS.find((item) => item.id === ag.language)?.label || ag.language || 'Unspecified';
          const mode = VOICE_MODE_OPTIONS.find((item) => item.id === ag.voice_mode)?.label || ag.voice_mode || 'Unspecified';
          const knowledge = KNOWLEDGE_MODE_OPTIONS.find((item) => item.id === ag.knowledge_mode)?.label || ag.knowledge_mode || 'Unspecified';
          const direction = Object.hasOwn(AGENT_DIRECTIONS, ag.direction) ? AGENT_DIRECTIONS[ag.direction] : 'Unspecified';

          return (
            <div key={ag.id} style={{ background: 'var(--spc-view-surface)', borderColor: 'var(--spc-view-border)' }} className="min-w-0 p-4 sm:p-5 rounded-xl border flex flex-col gap-3">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div style={{ background: 'var(--spc-view-info-bg)', color: 'var(--spc-view-info)' }} className="p-2 rounded-lg shrink-0">
                    <Bot size={20} aria-hidden="true" />
                  </div>
                  <div className="min-w-0 flex flex-wrap items-center gap-x-2 gap-y-1">
                    <h3 style={{ color: 'var(--spc-view-text)' }} className="text-base font-bold m-0 break-words min-w-0">{ag.name}</h3>
                    <span style={{ color: status.color, background: status.background }} className="rounded-full px-2 py-0.5 text-[11px] font-semibold">
                      {status.label}
                    </span>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => openEdit(ag)}
                    style={{ borderColor: 'var(--spc-view-border)' }}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border bg-canvas text-xs font-semibold cursor-pointer"
                  >
                    <Edit3 size={13} /> Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedAgentId(ag.id);
                      setRagResult(null);
                    }}
                    style={{ background: 'var(--spc-view-info-bg)', color: 'var(--spc-view-info)' }}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold border-none cursor-pointer"
                  >
                    <Search size={13} /> Test RAG
                  </button>
                </div>
              </div>

              <dl className="grid grid-cols-1 min-[420px]:grid-cols-2 gap-x-4 gap-y-2 text-xs m-0">
                <div className="min-w-0">
                  <dt className="text-muted">Language</dt>
                  <dd className="font-semibold m-0 break-words">{language}</dd>
                </div>
                <div className="min-w-0">
                  <dt className="text-muted">Voice mode</dt>
                  <dd className="font-semibold m-0 break-words">{mode}</dd>
                </div>
                <div className="min-w-0">
                  <dt className="text-muted">Knowledge scope</dt>
                  <dd className="font-semibold m-0 break-words">{knowledge}</dd>
                </div>
                <div className="min-w-0">
                  <dt className="text-muted">Direction</dt>
                  <dd className="font-semibold m-0">{direction}</dd>
                </div>
              </dl>

              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted">
                <span className="break-all">Model: {ag.llm_model || 'Unspecified'}</span>
                <span className="break-all">TTS: {ag.tts_provider || 'Unspecified'}{ag.voice_id ? ` (${ag.voice_id})` : ''}</span>
                <span style={{ color: 'var(--spc-view-success)' }} className="inline-flex items-center gap-1 font-semibold">
                  <ShieldCheck size={12} aria-hidden="true" /> {ag.authorized_docs_count || 0} authorized documents
                </span>
              </div>

              {/* Selected Source Preview */}
              {Array.isArray(ag.authorized_docs_preview) && ag.authorized_docs_preview.length > 0 ? (
                <div style={{ borderColor: 'var(--spc-view-border)', background: 'var(--spc-view-canvas)' }} className="p-2.5 rounded-lg border text-xs">
                  <div className="font-semibold mb-1.5 text-[11px] text-muted">Authorized sources</div>
                  <div className="flex flex-wrap gap-1.5">
                    {ag.authorized_docs_preview.map((doc) => (
                      <span key={doc.id} className="inline-flex items-center min-w-0 gap-1 px-2 py-0.5 rounded bg-surface border text-[11px]">
                        <CheckCircle2 size={11} className="shrink-0 text-emerald-600" aria-hidden="true" />
                        <span className="min-w-0 break-words">{doc.title} <span className="text-muted">({doc.indexingStatus || 'indexed'})</span></span>
                      </span>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="text-xs text-muted flex items-center gap-1.5">
                  <ShieldAlert size={13} className="text-amber-600" />
                  {ag.knowledge_mode === 'none'
                    ? 'Knowledge Base disabled for this agent.'
                    : 'Zero external-voice-approved documents match this agent yet.'}
                </div>
              )}
            </div>
          );
        })}
        {agents.length === 0 && !migrationPending && !loadError && (
          <div style={{ background: 'var(--spc-view-surface)', borderColor: 'var(--spc-view-border)' }} className="col-span-full p-8 rounded-xl border text-center text-muted text-sm">
            No custom AI Voice Agents created yet. Click <strong>New AI Agent</strong> to bind models, Plivo Koyal voice, and approved Knowledge Base sources.
          </div>
        )}
      </div>

      {/* Inline Knowledge Retrieval Tester */}
      {selectedAgentDetail && (
        <div style={{ background: 'var(--spc-view-surface)', borderColor: 'var(--spc-view-action)' }} className="p-5 rounded-xl border">
          <div className="flex justify-between items-center mb-3">
            <h4 className="m-0 text-sm font-bold flex items-center gap-2">
              <Sparkles size={16} className="text-indigo-600" /> Knowledge Retrieval Test — {selectedAgentDetail.name}
            </h4>
            <button type="button" onClick={() => setSelectedAgentId(null)} className="text-xs text-muted bg-transparent border-none cursor-pointer">
              Close
            </button>
          </div>
          <form className="flex flex-wrap gap-2 mb-3" onSubmit={(event) => {
            event.preventDefault();
            if (!testingRag) runRetrievalTest(selectedAgentDetail.id);
          }}>
            <input
              value={testQuery}
              onChange={(e) => setTestQuery(e.target.value)}
              aria-label="Knowledge retrieval question"
              placeholder="Ask a customer question from this agent's approved Knowledge Base..."
              style={{ borderColor: 'var(--spc-view-border)' }}
              className="flex-1 min-w-0 p-2.5 rounded-lg border bg-canvas text-sm"
            />
            <button
              type="submit"
              disabled={testingRag || !testQuery.trim()}
              style={{ background: 'var(--spc-view-action)' }}
              className="px-4 py-2 text-white rounded-lg text-xs font-semibold cursor-pointer disabled:opacity-60"
            >
              {testingRag ? 'Testing...' : 'Test Retrieval'}
            </button>
          </form>
          {testingRag && <p role="status" className="text-xs text-muted m-0">Searching this agent’s approved knowledge…</p>}
          {retrievalResult && (
            <div style={{ background: 'var(--spc-view-canvas)', borderColor: 'var(--spc-view-border)' }} className="p-3 rounded-lg border text-xs">
              {retrievalResult.error ? (
                <div role="alert" style={{ color: 'var(--spc-view-danger)' }} className="font-semibold">{retrievalResult.error}</div>
              ) : (
                <>
                  <div role="status" className="flex flex-wrap gap-3 mb-2 font-semibold">
                    <span>Matched sources: {retrievalResult.totalMatched ?? retrievalResult.citations?.length ?? 0}</span>
                    <span>Latency: {retrievalResult.latencyMs || 0} ms</span>
                    <span>Cache hit: {retrievalResult.cacheHit ? 'Yes' : 'No'}</span>
                    {retrievalResult.blockedReason && <span className="text-amber-700">{retrievalResult.blockedReason}</span>}
                  </div>
                  {(retrievalResult.citations || []).map((citation) => (
                    <div key={citation.ref} className="p-2 rounded border bg-surface mb-2">
                      <div className="font-bold mb-1 break-words">{citation.title}</div>
                      {citation.snippet && <div className="text-ink whitespace-pre-wrap break-words">{citation.snippet}</div>}
                    </div>
                  ))}
                  {(retrievalResult.totalMatched ?? retrievalResult.citations?.length ?? 0) === 0 && (
                    <div className="text-muted">No approved knowledge sources matched this question.</div>
                  )}
                </>
              )}
            </div>
          )}
        </div>
      )}

      {/* Knowledge Availability Status Summary */}
      <div style={{ background: 'var(--spc-view-surface)', borderColor: 'var(--spc-view-border)' }} className="p-5 rounded-xl border">
        <h4 className="text-sm font-bold m-0 mb-2">Shared Knowledge Base Availability for Voice Calls</h4>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
          <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900">
            <div className="font-bold text-base tabular-nums">{voiceEligibleDocs.length}</div>
            <div>Active, Public &amp; Voice-Approved Docs</div>
          </div>
          <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-amber-900">
            <div className="font-bold text-base tabular-nums">{internalOrUnapprovedDocs.length}</div>
            <div>Protected / Internal Docs (Blocked from External Callers)</div>
          </div>
          <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-slate-900">
            <div className="font-bold text-base tabular-nums">{docs.filter((d) => (d.indexingStatus || 'indexed') === 'indexed').length}</div>
            <div>Total Indexed Docs Shared Across Chat &amp; Voice</div>
          </div>
        </div>
      </div>
    </div>
  );
}
