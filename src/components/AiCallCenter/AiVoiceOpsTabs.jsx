'use client';

import React, { useState, useEffect, useCallback } from 'react';
import {
  PhoneCall,
  Play,
  Activity,
  History,
  Coins,
  Wrench,
  PhoneOff,
  PhoneForwarded,
  Send,
  RefreshCw,
  BookOpen,
  Cpu,
  ShieldCheck,
  AlertTriangle,
  ExternalLink,
  Volume2,
  Loader2,
  CheckCircle2,
} from 'lucide-react';

function formatIST(dateStr) {
  if (!dateStr) return '—';
  try {
    return new Date(dateStr).toLocaleString('en-IN', {
      timeZone: 'Asia/Kolkata',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  } catch {
    return String(dateStr);
  }
}

// ── Test Call & Voice Simulator ──────────────────────────────────────────
export function TestCallTab({ tenantId }) {
  const [agents, setAgents] = useState([]);
  const [agentId, setAgentId] = useState('');
  const [utterance, setUtterance] = useState('');
  const [history, setHistory] = useState([]);
  const [simResult, setSimResult] = useState(null);
  const [simulating, setSimulating] = useState(false);

  const [phoneNumber, setPhoneNumber] = useState('');
  const [dialing, setDialing] = useState(false);
  const [callStatusMsg, setCallStatusMsg] = useState(null);

  useEffect(() => {
    const q = tenantId ? `?tenantId=${encodeURIComponent(tenantId)}` : '';
    fetch(`/api/ai/agents${q}`)
      .then((r) => r.json())
      .then((d) => {
        const list = d.agents || [];
        setAgents(list);
        if (list[0]?.id) setAgentId(list[0].id);
      })
      .catch(() => {});
  }, [tenantId]);

  const runSimulation = async () => {
    if (!utterance.trim()) return;
    setSimulating(true);
    setSimResult(null);
    try {
      const res = await fetch('/api/ai/voice/test-call', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'simulate',
          agentId: agentId || null,
          utterance,
          history,
        }),
      });
      const json = await res.json();
      setSimResult(json);
      if (json.replyText) {
        setHistory((prev) => [
          ...prev,
          { role: 'user', content: utterance },
          { role: 'assistant', content: json.replyText },
        ]);
        setUtterance('');
      }
    } finally {
      setSimulating(false);
    }
  };

  const triggerLiveCall = async () => {
    if (!phoneNumber.trim()) return;
    setDialing(true);
    setCallStatusMsg(null);
    try {
      const res = await fetch('/api/ai/voice/test-call', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'live_call',
          agentId: agentId || null,
          phoneNumber,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to place live test call');
      setCallStatusMsg({
        type: 'success',
        text: `Live test call placed (${json.voiceMode || 'xml_turn'}). Call Log ID: ${json.callLogId || 'N/A'}`,
      });
    } catch (err) {
      setCallStatusMsg({ type: 'error', text: err.message });
    } finally {
      setDialing(false);
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
      {/* Simulator */}
      <div style={{ background: 'var(--spc-view-surface)', borderColor: 'var(--spc-view-border)' }} className="p-5 rounded-xl border">
        <h3 style={{ color: 'var(--spc-view-text)' }} className="text-base font-bold m-0 mb-1 flex items-center gap-2">
          <Play size={17} /> Real-Time RAG Voice Pipeline Simulator
        </h3>
        <p style={{ color: 'var(--spc-view-muted)' }} className="text-xs m-0 mb-4">
          Tests Intent Detection ➔ Authorized Knowledge Retrieval ➔ Voice-Concise LLM Response.
        </p>

        <div className="mb-3">
          <label className="block text-xs font-semibold mb-1">Select AI Agent</label>
          <select
            value={agentId}
            onChange={(e) => {
              setAgentId(e.target.value);
              setHistory([]);
              setSimResult(null);
            }}
            style={{ borderColor: 'var(--spc-view-border)' }}
            className="w-full p-2.5 rounded-lg border bg-canvas text-sm"
          >
            <option value="">Default Workspace Inbound Prompt + Public Voice RAG</option>
            {agents.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name} ({a.language} • {a.knowledge_mode})
              </option>
            ))}
          </select>
        </div>

        {history.length > 0 && (
          <div style={{ background: 'var(--spc-view-canvas)', borderColor: 'var(--spc-view-border)' }} className="max-h-56 overflow-y-auto p-3 rounded-lg border mb-3 flex flex-col gap-2 text-xs">
            {history.map((h, i) => (
              <div key={i} className={h.role === 'user' ? 'text-right' : 'text-left'}>
                <span
                  className={`inline-block px-3 py-1.5 rounded-lg ${
                    h.role === 'user' ? 'bg-indigo-600 text-white' : 'bg-surface border text-ink'
                  }`}
                >
                  {h.content}
                </span>
              </div>
            ))}
          </div>
        )}

        <div className="flex gap-2">
          <input
            value={utterance}
            onChange={(e) => setUtterance(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && runSimulation()}
            placeholder="Speak/type a caller question (e.g., Rotavator blade price kya hai?)"
            style={{ borderColor: 'var(--spc-view-border)' }}
            className="flex-1 p-2.5 rounded-lg border bg-canvas text-sm"
          />
          <button
            type="button"
            onClick={runSimulation}
            disabled={simulating}
            style={{ background: 'var(--spc-view-action)' }}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-white rounded-lg text-xs font-semibold cursor-pointer disabled:opacity-60"
          >
            <Send size={14} /> {simulating ? 'Running...' : 'Simulate Turn'}
          </button>
        </div>

        {simResult && (
          <div style={{ background: 'var(--spc-view-canvas)', borderColor: 'var(--spc-view-border)' }} className="mt-4 p-3 rounded-lg border text-xs">
            <div className="flex flex-wrap gap-3 font-semibold mb-1.5">
              <span>Intent: <code className="text-indigo-600">{simResult.intent}</code></span>
              <span>RAG Queried: {simResult.ragUsed ? 'Yes' : 'Skipped (small-talk/escalation)'}</span>
              <span>RAG Latency: {simResult.ragLatencyMs || 0} ms</span>
              <span>Total Latency: {simResult.totalLatencyMs || 0} ms</span>
            </div>
            {Array.isArray(simResult.sources) && simResult.sources.length > 0 && (
              <div className="mt-2">
                <div className="font-semibold text-emerald-700 mb-1">Authorized Sources Cited:</div>
                {simResult.sources.map((s, idx) => (
                  <div key={idx} className="text-[11px] text-ink">• {s.title} ({s.category})</div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Live Plivo Call */}
      <div style={{ background: 'var(--spc-view-surface)', borderColor: 'var(--spc-view-border)' }} className="p-5 rounded-xl border h-fit">
        <h3 style={{ color: 'var(--spc-view-text)' }} className="text-base font-bold m-0 mb-1 flex items-center gap-2">
          <PhoneCall size={17} /> Place Live Plivo Test Call
        </h3>
        <p style={{ color: 'var(--spc-view-muted)' }} className="text-xs m-0 mb-4">
          Dials your phone via configured workspace Plivo telephony and connects your selected AI Agent + Plivo Koyal voice.
        </p>

        <div className="mb-4">
          <label className="block text-xs font-semibold mb-1">Target Mobile Number</label>
          <input
            value={phoneNumber}
            onChange={(e) => setPhoneNumber(e.target.value)}
            placeholder="10-digit Indian mobile or +91..."
            style={{ borderColor: 'var(--spc-view-border)' }}
            className="w-full p-2.5 rounded-lg border bg-canvas text-sm"
          />
        </div>

        <button
          type="button"
          onClick={triggerLiveCall}
          disabled={dialing}
          style={{ background: 'var(--spc-view-success-fill)' }}
          className="inline-flex items-center gap-2 px-5 py-2.5 text-white rounded-lg text-sm font-semibold cursor-pointer disabled:opacity-60"
        >
          <PhoneCall size={16} /> {dialing ? 'Dialing via Plivo...' : 'Call Now'}
        </button>

        {callStatusMsg && (
          <div
            style={{
              background: callStatusMsg.type === 'error' ? 'var(--spc-view-danger-bg)' : 'var(--spc-view-success-bg)',
            }}
            className="mt-4 p-3 rounded-lg text-xs font-medium"
          >
            {callStatusMsg.text}
          </div>
        )}
      </div>
    </div>
  );
}

// ── Live Calls Monitor ───────────────────────────────────────────────────
export function LiveCallsTab() {
  const [calls, setCalls] = useState([]);
  const [loading, setLoading] = useState(true);
  const [actingId, setActingId] = useState(null);

  const loadLive = useCallback(async () => {
    try {
      const res = await fetch('/api/ai/calls?mode=live');
      const json = await res.json();
      setCalls(json.calls || []);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadLive();
    const timer = setInterval(loadLive, 8000);
    return () => clearInterval(timer);
  }, [loadLive]);

  const sendControl = async (callLogId, action) => {
    setActingId(callLogId);
    try {
      await fetch('/api/ai/calls', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ callLogId, action }),
      });
      await loadLive();
    } finally {
      setActingId(null);
    }
  };

  return (
    <div style={{ background: 'var(--spc-view-surface)', borderColor: 'var(--spc-view-border)' }} className="p-5 rounded-xl border">
      <div className="flex justify-between items-center mb-4">
        <div>
          <h3 style={{ color: 'var(--spc-view-text)' }} className="text-base font-bold m-0 flex items-center gap-2">
            <Activity size={17} className="text-emerald-600" /> Active Live AI Voice Calls
          </h3>
          <p style={{ color: 'var(--spc-view-muted)' }} className="text-xs m-0 mt-0.5">Auto-refreshes every 8 seconds. Hangup or escalate to a human Telecalling agent anytime.</p>
        </div>
        <button
          type="button"
          onClick={loadLive}
          style={{ borderColor: 'var(--spc-view-border)' }}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border bg-canvas text-xs font-semibold cursor-pointer"
        >
          <RefreshCw size={13} /> Refresh
        </button>
      </div>

      {loading ? (
        <div className="p-6 text-center text-muted text-sm"><Loader2 className="animate-spin inline-block mr-2" size={16} /> Checking active calls...</div>
      ) : calls.length === 0 ? (
        <div className="p-8 text-center text-muted text-sm border rounded-xl bg-canvas">No live AI calls right now.</div>
      ) : (
        <div className="flex flex-col gap-3">
          {calls.map((c) => (
            <div key={c.id} style={{ borderColor: 'var(--spc-view-border)', background: 'var(--spc-view-canvas)' }} className="p-4 rounded-xl border flex flex-wrap justify-between items-center gap-3">
              <div>
                <div className="font-bold text-sm">{c.call_direction === 'incoming' ? c.caller_number : c.receiver_number}</div>
                <div className="text-xs text-muted">
                  Status: <span className="font-semibold text-emerald-700">{c.call_status}</span> • Mode: {c.voice_mode || 'xml_turn'} • Started: {formatIST(c.created_at)} IST
                </div>
                {c.transcript && (
                  <div className="text-xs mt-1.5 text-ink max-w-2xl line-clamp-2">{c.transcript}</div>
                )}
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={actingId === c.id}
                  onClick={() => sendControl(c.id, 'transfer')}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-amber-600 text-white text-xs font-semibold cursor-pointer"
                >
                  <PhoneForwarded size={13} /> Escalate Human
                </button>
                <button
                  type="button"
                  disabled={actingId === c.id}
                  onClick={() => sendControl(c.id, 'hangup')}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-red-600 text-white text-xs font-semibold cursor-pointer"
                >
                  <PhoneOff size={13} /> Hangup
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ── Call History & Knowledge Audit Trail ─────────────────────────────────
export function CallHistoryTab() {
  const [calls, setCalls] = useState([]);
  const [loading, setLoading] = useState(true);
  const [expandedId, setExpandedId] = useState(null);
  const [search, setSearch] = useState('');

  const loadHistory = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/ai/calls?mode=history');
      const json = await res.json();
      setCalls(json.calls || []);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadHistory();
  }, [loadHistory]);

  const filtered = calls.filter((c) => {
    if (!search.trim()) return true;
    const term = search.toLowerCase();
    return (
      String(c.caller_number || '').toLowerCase().includes(term) ||
      String(c.receiver_number || '').toLowerCase().includes(term) ||
      String(c.ai_outcome || '').toLowerCase().includes(term) ||
      String(c.ai_summary || '').toLowerCase().includes(term)
    );
  });

  return (
    <div style={{ background: 'var(--spc-view-surface)', borderColor: 'var(--spc-view-border)' }} className="p-5 rounded-xl border">
      <div className="flex flex-wrap justify-between items-center gap-3 mb-4">
        <div>
          <h3 style={{ color: 'var(--spc-view-text)' }} className="text-base font-bold m-0 flex items-center gap-2">
            <History size={17} /> Call History &amp; Knowledge Audit Logs
          </h3>
          <p style={{ color: 'var(--spc-view-muted)' }} className="text-xs m-0 mt-0.5">
            Inspect full transcripts, CRM lead sync links, and exact RAG Knowledge Documents cited per voice turn.
          </p>
        </div>
        <div className="flex gap-2">
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search number / outcome..."
            style={{ borderColor: 'var(--spc-view-border)' }}
            className="px-3 py-1.5 rounded-lg border bg-canvas text-xs"
          />
          <button
            type="button"
            onClick={loadHistory}
            style={{ borderColor: 'var(--spc-view-border)' }}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border bg-canvas text-xs font-semibold cursor-pointer"
          >
            <RefreshCw size={13} /> Refresh
          </button>
        </div>
      </div>

      {loading ? (
        <div className="p-6 text-center text-muted text-sm"><Loader2 className="animate-spin inline-block mr-2" size={16} /> Loading call logs...</div>
      ) : filtered.length === 0 ? (
        <div className="p-8 text-center text-muted text-sm border rounded-xl bg-canvas">No call logs found.</div>
      ) : (
        <div className="flex flex-col gap-3">
          {filtered.map((c) => {
            const isOpen = expandedId === c.id;
            const audits = Array.isArray(c.knowledge_audits) ? c.knowledge_audits : [];
            return (
              <div key={c.id} style={{ borderColor: 'var(--spc-view-border)', background: 'var(--spc-view-canvas)' }} className="p-4 rounded-xl border">
                <div className="flex flex-wrap justify-between items-center gap-2">
                  <div>
                    <div className="text-sm font-bold">
                      {c.call_direction === 'incoming' ? `Inbound: ${c.caller_number}` : `Outbound: ${c.receiver_number}`}
                      {c.ai_outcome && (
                        <span className="ml-2 px-2 py-0.5 rounded text-[11px] bg-indigo-50 text-indigo-700 font-semibold">{c.ai_outcome}</span>
                      )}
                      {c.transfer_required && (
                        <span className="ml-1.5 px-2 py-0.5 rounded text-[11px] bg-amber-100 text-amber-800 font-semibold">Escalated</span>
                      )}
                    </div>
                    <div className="text-xs text-muted mt-0.5">
                      {formatIST(c.created_at)} IST • Duration: {c.duration_seconds || 0}s • Status: {c.call_status} • RAG Sources Audited: {audits.length}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    {c.recording_url && (
                      <a
                        href={c.recording_url}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded border text-xs bg-surface text-ink no-underline"
                      >
                        <Volume2 size={13} /> Recording
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={() => setExpandedId(isOpen ? null : c.id)}
                      style={{ background: 'var(--spc-view-info-bg)', color: 'var(--spc-view-info)' }}
                      className="px-3 py-1 rounded-lg text-xs font-semibold border-none cursor-pointer"
                    >
                      {isOpen ? 'Hide Audit' : 'View Transcript & KB Audit'}
                    </button>
                  </div>
                </div>

                {isOpen && (
                  <div className="mt-3 pt-3 border-t border-line flex flex-col gap-3 text-xs">
                    {c.ai_summary && (
                      <div><strong>Summary:</strong> {c.ai_summary}</div>
                    )}
                    {c.transcript && (
                      <div className="p-2.5 rounded bg-surface border whitespace-pre-wrap">{c.transcript}</div>
                    )}
                    <div>
                      <div className="font-bold mb-1.5">Knowledge Documents Used (Audit Trail):</div>
                      {audits.length === 0 ? (
                        <div className="text-muted">No RAG knowledge chunks were retrieved during this call.</div>
                      ) : (
                        audits.map((a, idx) => (
                          <div key={idx} className="p-2 rounded bg-surface border mb-1.5">
                            <div className="font-semibold">
                              Turn {a.turn_index} • Intent: <code>{a.intent}</code> • Latency: {a.latency_ms}ms
                            </div>
                            <div className="text-muted">Query: &quot;{a.query_text}&quot;</div>
                            <div>
                              Docs Used:{' '}
                              {(a.matched_titles || []).length > 0 ? (a.matched_titles || []).join(', ') : 'None'}
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

// ── Usage & Cost Tab ─────────────────────────────────────────────────────
export function UsageCostTab({ tenantId, onNavigateTab }) {
  const [data, setData] = useState(null);

  useEffect(() => {
    const q = tenantId ? `?tenantId=${encodeURIComponent(tenantId)}` : '';
    fetch(`/api/ai/usage${q}`)
      .then((r) => r.json())
      .then(setData)
      .catch(() => {});
  }, [tenantId]);

  const summary = data?.summary || {
    totalCalls: 0,
    totalTokens: 0,
    totalSttSeconds: 0,
    totalTtsChars: 0,
    totalPlivoSeconds: 0,
    estimatedCostUsd: 0,
  };

  return (
    <div className="flex flex-col gap-5">
      <div style={{ background: 'var(--spc-view-surface)', borderColor: 'var(--spc-view-border)' }} className="p-5 rounded-xl border flex flex-wrap justify-between items-center gap-3">
        <div>
          <h3 style={{ color: 'var(--spc-view-text)' }} className="text-base font-bold m-0 flex items-center gap-2">
            <Coins size={17} /> AI Voice Usage &amp; Cost Tracking
          </h3>
          <p style={{ color: 'var(--spc-view-muted)' }} className="text-xs m-0 mt-0.5">
            Unified billing metrics across LLM tokens, Streaming STT, Plivo Koyal TTS characters, and telephony duration.
          </p>
        </div>
        {onNavigateTab && (
          <button
            type="button"
            onClick={() => onNavigateTab('aiadmin')}
            style={{ background: 'var(--spc-view-action)' }}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-white rounded-lg text-xs font-semibold cursor-pointer"
          >
            <Cpu size={14} /> Open AI Admin &amp; Billing <ExternalLink size={12} />
          </button>
        )}
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-6 gap-3">
        <Stat label="Voice Sessions" value={summary.totalCalls} />
        <Stat label="LLM Tokens" value={summary.totalTokens.toLocaleString('en-IN')} />
        <Stat label="STT Seconds" value={summary.totalSttSeconds} />
        <Stat label="TTS Characters" value={summary.totalTtsChars.toLocaleString('en-IN')} />
        <Stat label="Plivo Call Sec" value={summary.totalPlivoSeconds} />
        <Stat label="Est. Voice Cost" value={`$${summary.estimatedCostUsd}`} />
      </div>

      <div style={{ background: 'var(--spc-view-surface)', borderColor: 'var(--spc-view-border)' }} className="p-5 rounded-xl border">
        <h4 className="text-sm font-bold m-0 mb-3">Recent Voice Usage Logs</h4>
        {(data?.logs || []).length === 0 ? (
          <div className="text-xs text-muted">No voice usage records logged yet.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="text-left border-b border-line text-muted">
                  <th className="py-2 pr-3">Time (IST)</th>
                  <th className="py-2 pr-3">Provider / Model</th>
                  <th className="py-2 pr-3">STT / TTS</th>
                  <th className="py-2 pr-3">Tokens</th>
                  <th className="py-2 pr-3">TTS Chars</th>
                  <th className="py-2">Est. Cost</th>
                </tr>
              </thead>
              <tbody>
                {(data?.logs || []).slice(0, 25).map((r) => (
                  <tr key={r.id} className="border-b border-line">
                    <td className="py-2 pr-3">{formatIST(r.created_at)}</td>
                    <td className="py-2 pr-3">{r.llm_provider} / {r.llm_model}</td>
                    <td className="py-2 pr-3">{r.stt_provider} / {r.tts_provider}</td>
                    <td className="py-2 pr-3 tabular-nums">{r.llm_tokens}</td>
                    <td className="py-2 pr-3 tabular-nums">{r.tts_chars}</td>
                    <td className="py-2 tabular-nums">${Number(r.estimated_cost_usd || 0).toFixed(4)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

const Stat = ({ label, value }) => (
  <div style={{ background: 'var(--spc-view-surface)', borderColor: 'var(--spc-view-border)' }} className="p-4 rounded-xl border">
    <div style={{ color: 'var(--spc-view-muted)' }} className="text-[11px] font-semibold uppercase">{label}</div>
    <div style={{ color: 'var(--spc-view-text)' }} className="text-xl font-bold mt-1 tabular-nums">{value}</div>
  </div>
);

// ── Settings & Diagnostics Tab ───────────────────────────────────────────
export function DiagnosticsTab({ tenantId, onNavigateTab }) {
  const [diag, setDiag] = useState(null);
  const [loading, setLoading] = useState(true);

  const loadDiag = useCallback(async () => {
    setLoading(true);
    try {
      const q = tenantId ? `?tenantId=${encodeURIComponent(tenantId)}` : '';
      const res = await fetch(`/api/ai/diagnostics${q}`);
      const json = await res.json();
      setDiag(json);
    } finally {
      setLoading(false);
    }
  }, [tenantId]);

  useEffect(() => {
    loadDiag();
  }, [loadDiag]);

  if (loading) {
    return <div className="p-8 text-center text-muted text-sm"><Loader2 className="animate-spin inline-block mr-2" size={16} /> Running diagnostics...</div>;
  }

  return (
    <div className="flex flex-col gap-5">
      <div style={{ background: 'var(--spc-view-surface)', borderColor: 'var(--spc-view-border)' }} className="p-5 rounded-xl border flex flex-wrap justify-between items-center gap-3">
        <div>
          <h3 style={{ color: 'var(--spc-view-text)' }} className="text-base font-bold m-0 flex items-center gap-2">
            <Wrench size={17} /> AI Voice Infrastructure &amp; Region Diagnostics
          </h3>
          <p style={{ color: 'var(--spc-view-muted)' }} className="text-xs m-0 mt-0.5">
            Verifies Call Admin Plivo credentials, Shared Knowledge Base voice readiness, Vercel Fluid Compute/WebSocket stream health, and India-region compliance.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {onNavigateTab && (
            <>
              <button type="button" onClick={() => onNavigateTab('aiknowledgebase')} style={{ borderColor: 'var(--spc-view-border)' }} className="px-3 py-1.5 rounded-lg border bg-canvas text-xs font-semibold cursor-pointer inline-flex items-center gap-1">
                <BookOpen size={13} /> Manage Knowledge Base <ExternalLink size={11} />
              </button>
              <button type="button" onClick={() => onNavigateTab('aiadmin')} style={{ borderColor: 'var(--spc-view-border)' }} className="px-3 py-1.5 rounded-lg border bg-canvas text-xs font-semibold cursor-pointer inline-flex items-center gap-1">
                <Cpu size={13} /> Manage AI Models <ExternalLink size={11} />
              </button>
              <button type="button" onClick={() => onNavigateTab('calladmin')} style={{ borderColor: 'var(--spc-view-border)' }} className="px-3 py-1.5 rounded-lg border bg-canvas text-xs font-semibold cursor-pointer inline-flex items-center gap-1">
                <PhoneCall size={13} /> Call Admin &amp; SIP <ExternalLink size={11} />
              </button>
            </>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
        <div style={{ background: 'var(--spc-view-surface)', borderColor: 'var(--spc-view-border)' }} className="p-4 rounded-xl border">
          <div className="font-bold text-sm mb-2 flex items-center gap-1.5">
            <ShieldCheck size={16} className="text-emerald-600" /> Telephony &amp; Runtime Readiness
          </div>
          <ul className="m-0 pl-4 flex flex-col gap-1.5">
            <li>Plivo Workspace Mode: <strong>{diag?.telephony?.mode || 'managed'}</strong> ({diag?.telephony?.fromNumber || 'Not set'})</li>
            <li>Native Voice Pipeline Ready: <strong>{diag?.readiness?.nativeVoiceReady ? 'YES' : `NO (${(diag?.readiness?.nativeMissing || []).join(', ')})`}</strong></li>
            <li>Vercel WebSocket Stream Endpoint: <strong>/api/ai/voice/stream</strong> (Preferred Region: <code>bom1</code>, Max Duration: {diag?.runtime?.maxStreamSeconds || 800}s)</li>
            <li>Active Request Vercel Pop: <code>{diag?.runtime?.vercelId || 'local'}</code></li>
          </ul>
        </div>

        <div style={{ background: 'var(--spc-view-surface)', borderColor: 'var(--spc-view-border)' }} className="p-4 rounded-xl border">
          <div className="font-bold text-sm mb-2 flex items-center gap-1.5">
            <BookOpen size={16} className="text-indigo-600" /> Shared Knowledge &amp; Database State
          </div>
          <ul className="m-0 pl-4 flex flex-col gap-1.5">
            <li>Total Organization Docs in KB: <strong>{diag?.knowledge?.totalTenantDocsCount ?? 0}</strong></li>
            <li>External Voice Approved Docs: <strong>{diag?.knowledge?.voiceApprovedDocsCount ?? 0}</strong></li>
            <li>Migration 69 Schema Applied: <strong>{diag?.migration69Applied ? 'YES' : 'PENDING (Run migrations/69_shared_rag_permissions_and_ai_voice_center.sql)'}</strong></li>
          </ul>
        </div>
      </div>

      {diag?.indiaRegion && (
        <div
          style={{
            background: diag.indiaRegion.compliant ? 'var(--spc-view-success-bg)' : 'var(--spc-view-warning-bg)',
            borderColor: 'var(--spc-view-border)',
          }}
          className="p-4 rounded-xl border text-xs"
        >
          <div className="font-bold text-sm mb-1 flex items-center gap-1.5">
            {diag.indiaRegion.compliant ? <CheckCircle2 size={16} /> : <AlertTriangle size={16} />}
            India-Region Processing Status ({diag.indiaRegion.strict ? 'Strict Mode ON' : 'Advisory'})
          </div>
          {(diag.indiaRegion.warnings || []).length === 0 ? (
            <div>All active voice STT, TTS, and LLM endpoints match India-region configuration.</div>
          ) : (
            <ul className="m-0 pl-4 mt-1 flex flex-col gap-1">
              {diag.indiaRegion.warnings.map((w, idx) => (
                <li key={idx}>{w}</li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
