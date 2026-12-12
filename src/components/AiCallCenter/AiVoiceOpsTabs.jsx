'use client';

import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  PhoneCall,
  Play,
  Pause,
  RotateCcw,
  RotateCw,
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
  FileSpreadsheet,
  Download,
  ChevronDown,
  ChevronUp,
  Copy,
  Check,
  WrapText,
  Pin,
} from 'lucide-react';
import StandardTablePagination from '@/components/common/StandardTablePagination';
import { TableViewToggle, useTableViewPreference } from '@/components/common/MobileTableView';
import { fitCRMColumnWidths } from '@/components/common/CRMDesignSystem';
import { supabase } from '@/lib/supabase';

const USD_TO_INR_RATE = 92.7;
const ACTIVE_CALL_STATUSES = new Set(['dialing', 'ringing', 'in-progress', 'initiated']);

function resolveDisplayCallUuid(call) {
  return String(call?.plivo_call_uuid || call?.plivo_request_uuid || call?.call_log_id || call?.id || '').trim();
}

function CopyCallUuidChip({ uuid, fallback = '—' }) {
  const [copied, setCopied] = useState(false);
  const val = String(uuid || '').trim();
  if (!val) return <span className="text-muted text-[11px]">{fallback}</span>;
  const shortVal = val.length > 16 ? `${val.slice(0, 8)}...${val.slice(-4)}` : val;
  return (
    <span className="inline-flex items-center gap-1 font-mono text-[11px] bg-canvas border border-line rounded px-1.5 py-0.5 max-w-[165px]" title={val}>
      <span className="truncate select-all">{shortVal}</span>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          navigator.clipboard?.writeText(val).then(() => {
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          }).catch(() => {});
        }}
        title={`Copy Call UUID (${val})`}
        className="bg-transparent border-none p-0 text-muted hover:text-ink cursor-pointer inline-flex items-center shrink-0"
      >
        {copied ? <Check size={11} className="text-emerald-600" /> : <Copy size={11} />}
      </button>
    </span>
  );
}

function isCallActiveStatus(status) {
  return ACTIVE_CALL_STATUSES.has(String(status || '').toLowerCase());
}

function callStatusLabel(status) {
  const value = String(status || '').trim().replace(/[-_]/g, ' ');
  return value ? value[0].toUpperCase() + value.slice(1) : 'Pending';
}

function renderLiveTranscript(transcript, emptyText = 'Waiting for conversation turns...') {
  const lines = String(transcript || '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (lines.length === 0) {
    return <div className="text-xs text-muted italic">{emptyText}</div>;
  }
  return (
    <div className="flex flex-col gap-1.5">
      {lines.map((line, idx) => {
        const isAi = /^AI:/i.test(line);
        const isCaller = /^Caller:/i.test(line);
        const cleanBody = line.replace(/^(AI|Caller):\s*/i, '');
        return (
          <div
            key={idx}
            className={`px-2.5 py-1.5 rounded-lg text-xs leading-relaxed ${
              isAi
                ? 'bg-indigo-50/80 border border-indigo-200/70 text-slate-900'
                : isCaller
                  ? 'bg-emerald-50/80 border border-emerald-200/70 text-slate-900'
                  : 'bg-surface border border-line text-ink'
            }`}
          >
            {isAi && <span className="font-bold text-indigo-700 mr-1.5">AI:</span>}
            {isCaller && <span className="font-bold text-emerald-700 mr-1.5">Caller:</span>}
            <span>{cleanBody}</span>
          </div>
        );
      })}
    </div>
  );
}

function formatDualCost(usdVal, rate = USD_TO_INR_RATE) {
  const num = Number(usdVal);
  if (!Number.isFinite(num) || num <= 0) {
    return { hasCost: false, usd: '—', inr: '—', combined: '—' };
  }
  const usd = `$${num.toFixed(4)}`;
  const inr = `₹${(num * rate).toFixed(2)}`;
  return { hasCost: true, usd, inr, combined: `${usd} / ${inr}` };
}

function formatCompactInr(usdVal, rate = USD_TO_INR_RATE) {
  const num = Number(usdVal);
  if (!Number.isFinite(num) || num <= 0) return '₹0.00';
  return `₹${(num * rate).toFixed(2)}`;
}

function CostSplitInline({ breakdown }) {
  if (!breakdown) return null;
  const llm = Number(breakdown.llmUsd) || 0;
  const tts = Number(breakdown.ttsUsd) || 0;
  const plivo = Number(breakdown.plivoUsd) || 0;
  if (llm <= 0 && tts <= 0 && plivo <= 0) return null;
  return (
    <div className="flex flex-wrap gap-1 mt-0.5 text-[10px] leading-tight text-muted">
      {breakdown.noAiUsage && plivo > 0 && <span className="px-1 rounded bg-slate-100 text-slate-600">No AI</span>}
      {llm > 0 && <span className="px-1 rounded bg-indigo-50 text-indigo-700">AI {formatCompactInr(llm)}</span>}
      {tts > 0 && <span className="px-1 rounded bg-purple-50 text-purple-700">TTS {formatCompactInr(tts)}</span>}
      {plivo > 0 && <span className="px-1 rounded bg-emerald-50 text-emerald-700">Plivo {formatCompactInr(plivo)}</span>}
      {breakdown.legacyEstimated && <span title="Pre-fix estimate before exact token/CDR split">(est)</span>}
    </div>
  );
}

const CALL_HISTORY_DEFAULT_WIDTHS = {
  time: 155,
  uuid: 165,
  direction: 95,
  customer: 145,
  outcome: 135,
  duration: 85,
  status: 95,
  cost: 165,
  rag: 65,
  summary: 250,
  recording: 245,
  actions: 90,
};

const CALL_HISTORY_MIN_WIDTHS = {
  time: 115,
  uuid: 115,
  direction: 75,
  customer: 110,
  outcome: 95,
  duration: 70,
  status: 75,
  cost: 120,
  rag: 55,
  summary: 130,
  recording: 180,
  actions: 75,
};

const USAGE_COST_DEFAULT_WIDTHS = {
  time: 155,
  customer: 235,
  agent: 225,
  stack: 190,
  usage: 185,
  split: 175,
  total: 120,
};

const USAGE_COST_MIN_WIDTHS = {
  time: 115,
  customer: 155,
  agent: 135,
  stack: 130,
  usage: 130,
  split: 120,
  total: 95,
};

const HISTORY_FIXED_COLUMNS = ['time', 'direction', 'duration', 'status', 'rag', 'actions'];
const USAGE_FIXED_COLUMNS = ['time', 'total'];
const TABLE_VIEWPORT_CLASS = 'min-w-0 max-w-full max-h-[66vh] overflow-auto rounded-xl border bg-canvas';
const tableViewportStyle = { borderColor: 'var(--spc-view-border)', scrollbarGutter: 'stable' };
const stickyHeaderStyle = {
  position: 'sticky',
  top: 0,
  zIndex: 10,
  backgroundColor: 'var(--spc-view-surface, var(--bg-surface))',
  boxShadow: 'inset 0 -1px 0 var(--spc-view-border, var(--border-light))',
};

function readSavedColumnWidths(storageKey, defaults, minimums) {
  try {
    if (typeof window === 'undefined') return {};
    const stored = JSON.parse(window.localStorage.getItem(storageKey) || '{}') || {};
    const saved = stored.overrides || stored;
    return Object.fromEntries(Object.keys(defaults).flatMap((key) => {
      const width = Number(saved[key]);
      return Number.isFinite(width) && width > 0 && (stored.overrides || width !== defaults[key])
        ? [[key, Math.max(minimums[key], width)]]
        : [];
    }));
  } catch {
    return {};
  }
}

function useAiTableViewport() {
  const [viewportWidth, setViewportWidth] = useState(0);
  const attachViewport = useCallback((viewport) => {
    if (!viewport) return;
    const measure = () => {
      const width = viewport.clientWidth;
      if (width > 0) setViewportWidth(width);
    };
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : null;
    observer?.observe(viewport);
    const frame = window.requestAnimationFrame(measure);
    window.addEventListener('resize', measure);
    return () => {
      observer?.disconnect();
      window.cancelAnimationFrame(frame);
      window.removeEventListener('resize', measure);
    };
  }, []);
  return [viewportWidth, attachViewport];
}

function useAiTableWidths(storageKey, defaults, minimums, fixedColumns, viewportWidth) {
  const [saved, setSaved] = useState(() => readSavedColumnWidths(storageKey, defaults, minimums));
  const [dragLayout, setDragLayout] = useState(null);

  const widths = dragLayout?.viewportWidth === viewportWidth
    ? dragLayout.widths
    : fitCRMColumnWidths({ ...defaults, ...saved }, minimums, viewportWidth, [...fixedColumns, ...Object.keys(saved)]);
  const dataWidth = Object.values(widths).reduce((sum, width) => sum + width, 0);
  const spacerWidth = Math.max(0, viewportWidth - dataWidth);

  const persist = (next) => {
    setSaved(next);
    try { window.localStorage.setItem(storageKey, JSON.stringify({ overrides: next })); } catch {}
  };
  const resize = (key, width, save = false) => {
    const nextWidth = Math.max(minimums[key], Math.round(width));
    setDragLayout({ viewportWidth, widths: { ...widths, [key]: nextWidth } });
    if (save) persist({ ...saved, [key]: nextWidth });
  };
  const reset = (key) => {
    const next = { ...saved };
    delete next[key];
    const responsiveDefaults = fitCRMColumnWidths(defaults, minimums, viewportWidth, fixedColumns);
    setDragLayout({ viewportWidth, widths: { ...widths, [key]: responsiveDefaults[key] } });
    persist(next);
  };
  const resetAll = () => {
    setDragLayout(null);
    persist({});
  };

  return { widths, minimums, resize, reset, resetAll, spacerWidth, tableWidth: dataWidth + spacerWidth };
}

function AiTableColumns({ layout }) {
  return (
    <colgroup>
      {Object.entries(layout.widths).map(([key, width]) => <col key={key} style={{ width }} />)}
      {layout.spacerWidth > 0 && <col style={{ width: layout.spacerWidth }} />}
    </colgroup>
  );
}

function getColCellStyle({ stickyLeft = false, wrapText = true, align = 'left' } = {}) {
  return {
    whiteSpace: wrapText ? 'normal' : 'nowrap',
    overflowWrap: wrapText ? 'anywhere' : 'normal',
    wordBreak: wrapText ? 'break-word' : 'normal',
    ...(wrapText ? {} : { overflow: 'hidden', textOverflow: 'ellipsis' }),
    ...(stickyLeft
      ? {
          position: 'sticky',
          left: 0,
          zIndex: 20,
          backgroundColor: 'var(--spc-view-surface)',
          boxShadow: '2px 0 5px -2px rgba(0, 0, 0, 0.08)',
        }
      : {}),
    ...(align !== 'left' ? { textAlign: align } : {}),
  };
}

function AiResizableTh({ colKey, label, layout, stickyLeft = false, alignRight = false }) {
  const drag = useRef(null);
  const [resizing, setResizing] = useState(false);
  const width = layout.widths[colKey];
  const finish = (event) => {
    const active = drag.current;
    if (!active || active.id !== event.pointerId) return;
    drag.current = null;
    setResizing(false);
    if (active.latest !== active.width) layout.resize(colKey, active.latest, true);
  };

  return (
    <th
      scope="col"
      data-column-key={colKey}
      style={{
        ...stickyHeaderStyle,
        ...(stickyLeft ? { left: 0, zIndex: 30, boxShadow: 'inset 0 -1px 0 var(--spc-view-border), 2px 0 5px -2px rgba(0, 0, 0, 0.1)' } : {}),
      }}
      className={`py-2.5 px-3 font-semibold select-none ${alignRight ? 'text-right' : 'text-left'}`}
    >
      <div className="pr-2 leading-tight">{label}</div>
      <span
        role="separator"
        tabIndex={0}
        aria-label={'Resize ' + label + ' column'}
        aria-orientation="vertical"
        aria-valuemin={layout.minimums[colKey]}
        aria-valuenow={Math.round(width)}
        title="Drag to resize · Double-click to reset"
        className="absolute inset-y-0 right-0 z-[1] flex w-3 touch-none cursor-col-resize select-none items-center justify-end pr-0.5 focus-visible:outline focus-visible:outline-2"
        onPointerDown={(event) => {
          if (event.button !== 0 || !event.isPrimary) return;
          event.preventDefault();
          event.currentTarget.focus({ preventScroll: true });
          event.currentTarget.setPointerCapture(event.pointerId);
          drag.current = { id: event.pointerId, x: event.clientX, width, latest: width };
          setResizing(true);
        }}
        onPointerMove={(event) => {
          const active = drag.current;
          if (!active || active.id !== event.pointerId) return;
          active.latest = Math.max(layout.minimums[colKey], active.width + event.clientX - active.x);
          layout.resize(colKey, active.latest);
        }}
        onPointerUp={finish}
        onPointerCancel={finish}
        onLostPointerCapture={finish}
        onDoubleClick={() => layout.reset(colKey)}
        onKeyDown={(event) => {
          if (event.key === 'Home') {
            event.preventDefault();
            layout.reset(colKey);
          } else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
            event.preventDefault();
            layout.resize(colKey, width + (event.key === 'ArrowRight' ? 10 : -10), true);
          }
        }}
      >
        <span
          className="h-2/3 w-0.5 rounded-full"
          style={{ backgroundColor: resizing ? 'var(--spc-view-action)' : 'var(--spc-view-border, #cbd5e1)' }}
        />
      </span>
    </th>
  );
}

function AiTableToolbarControls({ wrapText, onToggleWrap, freezeFirstCol, onToggleFreeze, onResetWidths }) {
  return (
    <div className="inline-flex flex-wrap items-center gap-1.5">
      <button
        type="button"
        onClick={onToggleWrap}
        style={wrapText ? { background: 'var(--spc-view-info-bg)', color: 'var(--spc-view-info)', borderColor: 'var(--spc-view-info)' } : { borderColor: 'var(--spc-view-border)' }}
        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border bg-canvas text-xs font-semibold cursor-pointer"
        title="Toggle multi-line text wrapping inside columns"
      >
        <WrapText size={13} />
        <span>{wrapText ? 'Wrap: On' : 'Wrap: Off'}</span>
      </button>
      <button
        type="button"
        onClick={onToggleFreeze}
        style={freezeFirstCol ? { background: 'var(--spc-view-info-bg)', color: 'var(--spc-view-info)', borderColor: 'var(--spc-view-info)' } : { borderColor: 'var(--spc-view-border)' }}
        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border bg-canvas text-xs font-semibold cursor-pointer"
        title="Freeze top column names & first column while scrolling"
      >
        <Pin size={13} />
        <span>{freezeFirstCol ? 'Freeze: On' : 'Freeze Col'}</span>
      </button>
      <button
        type="button"
        onClick={onResetWidths}
        style={{ borderColor: 'var(--spc-view-border)' }}
        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border bg-canvas text-xs font-semibold cursor-pointer"
        title="Reset column widths to default (or double-click column divider)"
      >
        <RotateCcw size={12} />
        <span>Reset Cols</span>
      </button>
    </div>
  );
}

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

function useCrmPageSize(onPageReset) {
  const [pageSize, setPageSize] = useState(25);
  useEffect(() => {
    const sync = () => {
      setPageSize(readCrmDefaultPageSize());
      onPageReset(1);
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
  }, [onPageReset]);
  return [pageSize, setPageSize];
}

function useVoiceReport(endpoint, tenantId, failureMessage) {
  const query = tenantId ? `?tenantId=${encodeURIComponent(tenantId)}` : '';
  const url = endpoint + query;
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState(null);

  useEffect(() => {
    const controller = new AbortController();
    const load = async () => {
      try {
        const response = await fetch(url, { signal: controller.signal });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || failureMessage);
        if (!controller.signal.aborted) setResult({ url, revision, data, error: '' });
      } catch (error) {
        if (!controller.signal.aborted) setResult({ url, revision, data: null, error: error.message || failureMessage });
      }
    };
    load();
    return () => controller.abort();
  }, [url, revision, failureMessage]);

  const current = result?.url === url && result.revision === revision ? result : null;
  return { loading: !current, data: current?.data, error: current?.error, refresh: () => setRevision((value) => value + 1) };
}

function formatAudioSeconds(sec) {
  const clean = Math.max(0, Math.floor(Number(sec) || 0));
  const m = Math.floor(clean / 60);
  const s = clean % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function CallRecordingPlayer({ call, activePlayingId, onActivatePlay, onRecordingResolved }) {
  const audioRef = useRef(null);
  const [playing, setPlaying] = useState(false);
  const [checking, setChecking] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(Number(call.duration_seconds) || 0);

  const hasKnownRecording = Boolean(call.recording_url);
  const canProbeRecording = !hasKnownRecording && Boolean(call.plivo_call_uuid) && Number(call.duration_seconds) > 0;
  const proxySrc = `/api/ai/voice/recording?id=${encodeURIComponent(call.id)}`;
  const downloadHref = `/api/ai/voice/recording?id=${encodeURIComponent(call.id)}&download=1`;

  useEffect(() => {
    if (activePlayingId && activePlayingId !== call.id && playing && audioRef.current) {
      audioRef.current.pause();
    }
  }, [activePlayingId, call.id, playing]);

  const togglePlay = async () => {
    const el = audioRef.current;
    if (!el) return;
    if (!el.src) el.src = proxySrc;
    if (playing) {
      el.pause();
      return;
    }
    onActivatePlay?.(call.id);
    try {
      await el.play();
    } catch {
      setUnavailable(true);
    }
  };

  const seekBy = (deltaSec) => {
    const el = audioRef.current;
    if (!el) return;
    if (!el.src) el.src = proxySrc;
    const maxDur = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : duration || 600;
    const next = Math.max(0, Math.min(maxDur, (el.currentTime || currentTime) + deltaSec));
    el.currentTime = next;
    setCurrentTime(next);
  };

  const handleScrub = (e) => {
    const next = Number(e.target.value) || 0;
    setCurrentTime(next);
    if (audioRef.current) {
      if (!audioRef.current.src) audioRef.current.src = proxySrc;
      audioRef.current.currentTime = next;
    }
  };

  const handleProbe = async () => {
    setChecking(true);
    try {
      const res = await fetch(`${proxySrc}&check=1`);
      const json = await res.json().catch(() => null);
      if (res.ok && json?.available && json.recordingUrl) {
        onRecordingResolved?.(call.id, json.recordingUrl);
      } else {
        setUnavailable(true);
      }
    } catch {
      setUnavailable(true);
    } finally {
      setChecking(false);
    }
  };

  if (unavailable) {
    return <span className="text-[11px] text-muted">No Audio</span>;
  }

  if (!hasKnownRecording) {
    if (!canProbeRecording) {
      return <span className="text-[11px] text-muted">—</span>;
    }
    return (
      <button
        type="button"
        onClick={handleProbe}
        disabled={checking}
        style={{ borderColor: 'var(--spc-view-border)' }}
        className="inline-flex items-center gap-1 px-2 py-1 rounded border bg-canvas text-[11px] font-medium text-ink cursor-pointer hover:opacity-85 disabled:opacity-60"
        title="Check Plivo for call recording"
      >
        {checking ? <Loader2 size={11} className="animate-spin" /> : <Volume2 size={11} />}
        <span>{checking ? 'Checking...' : 'Check Audio'}</span>
      </button>
    );
  }

  const sliderMax = Math.max(1, Number.isFinite(duration) && duration > 0 ? duration : 1);

  return (
    <div className="inline-flex items-center gap-1.5 px-2 py-1 rounded-lg border border-line bg-canvas min-w-[265px] max-w-[320px]">
      <audio
        ref={audioRef}
        preload="none"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => {
          setPlaying(false);
          setCurrentTime(0);
        }}
        onLoadedMetadata={(e) => {
          const d = e.currentTarget.duration;
          if (Number.isFinite(d) && d > 0) setDuration(d);
        }}
        onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime || 0)}
        onError={() => {
          setPlaying(false);
          setUnavailable(true);
        }}
      />
      <button
        type="button"
        onClick={togglePlay}
        title={playing ? 'Pause Recording' : 'Play Recording'}
        style={{ background: 'var(--spc-view-info-bg)', color: 'var(--spc-view-info)' }}
        className="w-6 h-6 rounded-full inline-flex items-center justify-center border-none cursor-pointer shrink-0"
      >
        {playing ? <Pause size={11} /> : <Play size={11} />}
      </button>
      <button
        type="button"
        onClick={() => seekBy(-10)}
        title="Back 10 seconds"
        className="inline-flex items-center gap-0.5 px-1 py-0.5 rounded bg-transparent border border-line text-[10px] font-semibold text-ink cursor-pointer shrink-0 hover:opacity-80"
      >
        <RotateCcw size={10} />
        <span>10</span>
      </button>
      <div className="flex flex-col flex-1 min-w-[84px]">
        <input
          type="range"
          min={0}
          max={sliderMax}
          step={0.2}
          value={Math.min(currentTime, sliderMax)}
          onChange={handleScrub}
          aria-label="Seek recording"
          className="w-full h-1.5 accent-indigo-600 cursor-pointer"
        />
        <div className="text-[9px] text-muted tabular-nums text-center leading-tight mt-0.5">
          {formatAudioSeconds(currentTime)} / {formatAudioSeconds(duration)}
        </div>
      </div>
      <button
        type="button"
        onClick={() => seekBy(10)}
        title="Forward 10 seconds"
        className="inline-flex items-center gap-0.5 px-1 py-0.5 rounded bg-transparent border border-line text-[10px] font-semibold text-ink cursor-pointer shrink-0 hover:opacity-80"
      >
        <span>10</span>
        <RotateCw size={10} />
      </button>
      <a
        href={downloadHref}
        title="Download MP3 Recording"
        className="inline-flex items-center justify-center w-6 h-6 rounded border border-line bg-surface text-ink no-underline shrink-0 hover:opacity-80"
      >
        <Download size={11} />
      </a>
    </div>
  );
}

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
  const [simError, setSimError] = useState('');
  const [simulating, setSimulating] = useState(false);

  const [phoneNumber, setPhoneNumber] = useState('');
  const [voiceModeOverride, setVoiceModeOverride] = useState('');
  const [dialing, setDialing] = useState(false);
  const [callStatusMsg, setCallStatusMsg] = useState(null);
  const [liveCallLogId, setLiveCallLogId] = useState(null);
  const [liveCallRow, setLiveCallRow] = useState(null);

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

  useEffect(() => {
    if (!liveCallLogId) return undefined;
    let active = true;
    let postCompletePolls = 0;

    const pullCallState = async () => {
      try {
        const res = await fetch('/api/ai/calls?mode=history');
        if (!res.ok) return;
        const json = await res.json();
        const found = (json.calls || []).find((c) => c.id === liveCallLogId);
        if (found && active) {
          setLiveCallRow(found);
          if (!isCallActiveStatus(found.call_status)) {
            postCompletePolls += 1;
            if (postCompletePolls >= 2) {
              clearInterval(timer);
            }
          }
        }
      } catch {
        // Ignore transient network poll errors during live call monitoring
      }
    };

    pullCallState();
    const timer = setInterval(pullCallState, 1500);

    let channel = null;
    try {
      if (supabase && typeof supabase.channel === 'function') {
        channel = supabase
          .channel(`ai-test-call-${liveCallLogId}`)
          .on(
            'postgres_changes',
            { event: '*', schema: 'public', table: 'ai_call_logs', filter: `id=eq.${liveCallLogId}` },
            (payload) => {
              if (payload?.new && active) {
                setLiveCallRow((prev) => ({ ...(prev || {}), ...payload.new }));
              }
            }
          )
          .subscribe();
      }
    } catch {
      // Polling fallback remains active even if Realtime is disabled
    }

    return () => {
      active = false;
      clearInterval(timer);
      if (channel && supabase?.removeChannel) {
        try {
          supabase.removeChannel(channel);
        } catch {}
      }
    };
  }, [liveCallLogId]);

  const runSimulation = async () => {
    const question = utterance.trim();
    if (!question || simulating) return;
    setSimulating(true);
    setSimResult(null);
    setSimError('');
    try {
      const res = await fetch('/api/ai/voice/test-call', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'simulate',
          agentId: agentId || null,
          utterance: question,
          history,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Simulation failed. Please try again.');
      const reply = json.spokenReply || json.replyText;
      setSimResult({
        intent: json.detectedIntent || json.intent,
        ragUsed: json.ragTriggered ?? json.ragUsed,
        ragLatencyMs: json.ragLatencyMs,
        totalLatencyMs: json.latencyMs ?? json.totalLatencyMs,
        sources: json.citations ?? json.sources,
      });
      if (reply) {
        setHistory((prev) => [
          ...prev,
          { role: 'user', content: question },
          { role: 'assistant', content: reply },
        ]);
        setUtterance('');
      } else {
        setSimError('The simulator returned an empty reply. Try another question.');
      }
    } catch (error) {
      setSimError(error.message || 'Simulation failed. Please try again.');
    } finally {
      setSimulating(false);
    }
  };

  const triggerLiveCall = async () => {
    if (!phoneNumber.trim() || dialing) return;
    setDialing(true);
    setCallStatusMsg(null);
    setLiveCallRow(null);
    setLiveCallLogId(null);
    try {
      const res = await fetch('/api/ai/voice/test-call', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'live_call',
          agentId: agentId || null,
          phoneNumber,
          ...(voiceModeOverride ? { voiceMode: voiceModeOverride } : {}),
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to place live test call');
      setLiveCallLogId(json.callLogId || null);
      if (json.callLogId) {
        setLiveCallRow({
          id: json.callLogId,
          call_status: 'dialing',
          voice_mode: json.voiceMode || 'xml_turn',
          transcript: '',
        });
      }
      setCallStatusMsg({
        type: 'info',
        text: json.callLogId ? 'Dial request accepted.' : 'Dial request accepted. Call tracking is unavailable.',
      });
    } catch (err) {
      setCallStatusMsg({ type: 'error', text: err.message });
    } finally {
      setDialing(false);
    }
  };

  return (
    <div className="grid min-w-0 grid-cols-1 lg:grid-cols-2 gap-4">
      {/* Simulator */}
      <div style={{ background: 'var(--spc-view-surface)', borderColor: 'var(--spc-view-border)' }} className="min-w-0 p-4 sm:p-5 rounded-xl border">
        <h3 style={{ color: 'var(--spc-view-text)' }} className="text-base font-bold m-0 mb-1 flex items-center gap-2">
          <Play size={17} /> Conversation Simulator
        </h3>
        <p style={{ color: 'var(--spc-view-muted)' }} className="text-xs m-0 mb-4">
          Type a caller question to review the agent’s reply, knowledge sources, and processing time.
        </p>

        <div className="mb-3">
          <label htmlFor="ai-voice-test-agent" className="block text-xs font-semibold mb-1">AI agent for both tests</label>
          <select
            id="ai-voice-test-agent"
            disabled={simulating || dialing}
            value={agentId}
            onChange={(e) => {
              setAgentId(e.target.value);
              setHistory([]);
              setSimResult(null);
              setSimError('');
            }}
            style={{ borderColor: 'var(--spc-view-border)' }}
            className="w-full p-2.5 rounded-lg border bg-canvas text-sm"
          >
            <option value="">Workspace default</option>
            {agents.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name} ({a.language} • {a.knowledge_mode})
              </option>
            ))}
          </select>
        </div>

        {history.length > 0 && (
          <div role="log" aria-label="Simulator transcript" style={{ background: 'var(--spc-view-canvas)', borderColor: 'var(--spc-view-border)' }} className="max-h-56 overflow-y-auto break-words p-3 rounded-lg border mb-3 flex flex-col gap-2 text-xs">
            {history.map((h, i) => (
              <div key={i} className={h.role === 'user' ? 'text-right' : 'text-left'}>
                <span
                  className={`inline-block px-3 py-1.5 rounded-lg ${
                    h.role === 'user' ? 'bg-indigo-600 text-white' : 'bg-surface border text-ink'
                  }`}
                >
                  <span className="sr-only">{h.role === 'user' ? 'Caller: ' : 'AI agent: '}</span>{h.content}
                </span>
              </div>
            ))}
          </div>
        )}

        <div className="flex flex-wrap gap-2">
          <input
            aria-label="Caller question"
            value={utterance}
            disabled={simulating}
            onChange={(e) => setUtterance(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && runSimulation()}
            placeholder="Type a caller question"
            style={{ borderColor: 'var(--spc-view-border)' }}
            className="min-w-0 flex-[1_1_12rem] p-2.5 rounded-lg border bg-canvas text-sm"
          />
          <button
            type="button"
            onClick={runSimulation}
            disabled={simulating || !utterance.trim()}
            style={{ background: 'var(--spc-view-action)' }}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-white rounded-lg text-xs font-semibold cursor-pointer disabled:opacity-60"
          >
            <Send size={14} /> {simulating ? 'Running...' : 'Simulate Turn'}
          </button>
        </div>

        {simError && <p role="alert" className="mt-3 text-xs font-medium text-red-600">{simError}</p>}
        {simResult && (
          <div style={{ background: 'var(--spc-view-canvas)', borderColor: 'var(--spc-view-border)' }} className="mt-4 p-3 rounded-lg border text-xs">
            <div className="flex flex-wrap gap-3 font-semibold mb-1.5">
              <span>Intent: <code>{simResult.intent || '—'}</code></span>
              <span>Knowledge lookup: {simResult.ragUsed ? 'Queried' : 'Skipped'}</span>
              {simResult.ragLatencyMs != null && <span>Lookup: {simResult.ragLatencyMs} ms</span>}
              {simResult.totalLatencyMs != null && <span>Processing: {simResult.totalLatencyMs} ms</span>}
            </div>
            {Array.isArray(simResult.sources) && simResult.sources.length > 0 && (
              <div className="mt-2">
                <div className="font-semibold text-emerald-700 mb-1">Authorized Sources Cited:</div>
                {simResult.sources.map((s, idx) => (
                  <div key={idx} className="text-[11px] text-ink">• {s.title || 'Knowledge document'}{s.category ? ` (${s.category})` : ''}</div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Live Plivo Call */}
      <div style={{ background: 'var(--spc-view-surface)', borderColor: 'var(--spc-view-border)' }} className="min-w-0 p-4 sm:p-5 rounded-xl border">
        <h3 style={{ color: 'var(--spc-view-text)' }} className="text-base font-bold m-0 mb-1 flex items-center gap-2">
          <PhoneCall size={17} /> Live Test Call
        </h3>
        <p style={{ color: 'var(--spc-view-muted)' }} className="text-xs m-0 mb-4">
          Call a test number through Plivo to check the selected agent on the phone.
        </p>

        <div className="mb-3">
          <label htmlFor="ai-voice-test-number" className="block text-xs font-semibold mb-1">Target mobile number</label>
          <input
            id="ai-voice-test-number"
            type="tel"
            value={phoneNumber}
            onChange={(e) => setPhoneNumber(e.target.value)}
            placeholder="10-digit Indian mobile or +91..."
            style={{ borderColor: 'var(--spc-view-border)' }}
            className="w-full p-2.5 rounded-lg border bg-canvas text-sm"
          />
        </div>

        <div className="mb-4">
          <label htmlFor="ai-voice-test-mode" className="block text-xs font-semibold mb-1">Voice mode for this test</label>
          <select
            id="ai-voice-test-mode"
            value={voiceModeOverride}
            onChange={(e) => setVoiceModeOverride(e.target.value)}
            style={{ borderColor: 'var(--spc-view-border)' }}
            className="w-full p-2.5 rounded-lg border bg-canvas text-xs font-medium"
          >
            <option value="">Use Agent Configured Default</option>
            <option value="stream_ws">Real-Time Full-Duplex Stream (stream_ws / OpenAI Realtime)</option>
            <option value="xml_turn">Native Plivo XML + RAG Turn Loop (xml_turn)</option>
          </select>
        </div>

        <button
          type="button"
          onClick={triggerLiveCall}
          disabled={dialing || !phoneNumber.trim()}
          style={{ background: 'var(--spc-view-success-fill)' }}
          className="inline-flex items-center gap-2 px-5 py-2.5 text-white rounded-lg text-sm font-semibold cursor-pointer disabled:opacity-60"
        >
          <PhoneCall size={16} /> {dialing ? 'Dialing via Plivo...' : 'Call Now'}
        </button>

        {callStatusMsg && (
          <div
            role={callStatusMsg.type === 'error' ? 'alert' : 'status'}
            style={{
              background: callStatusMsg.type === 'error' ? 'var(--spc-view-danger-bg)' : 'var(--spc-view-info-bg)',
            }}
            className="mt-4 p-3 rounded-lg text-xs font-medium"
          >
            {callStatusMsg.text}
          </div>
        )}

        {liveCallLogId && (
          <div style={{ borderColor: 'var(--spc-view-border)', background: 'var(--spc-view-canvas)' }} className="mt-4 p-3.5 rounded-xl border">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
              <div className="text-xs font-bold flex items-center gap-1.5">
                {liveCallRow?.call_status === 'in-progress' && (
                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-600 text-white text-[10px] font-bold animate-pulse">
                    LIVE
                  </span>
                )}
                <span>Call transcript</span>
              </div>
              <div role="status" className="text-[11px] text-muted">
                Status: <strong className="text-ink">{callStatusLabel(liveCallRow?.call_status)}</strong>
                {liveCallRow?.voice_mode ? ` • ${liveCallRow.voice_mode}` : ''}
                {liveCallRow?.duration_seconds ? ` • ${liveCallRow.duration_seconds}s` : ''}
              </div>
            </div>
            <div className="max-h-72 overflow-y-auto pr-1">
              {renderLiveTranscript(liveCallRow?.transcript, isCallActiveStatus(liveCallRow?.call_status) ? 'Waiting for the first spoken turn…' : 'No transcript was captured.')}
            </div>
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
  const [loadError, setLoadError] = useState('');
  const [controlError, setControlError] = useState('');

  const loadLive = useCallback(async (silent = false) => {
    try {
      const res = await fetch('/api/ai/calls?mode=live');
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Could not load live calls.');
      setCalls(json.calls || []);
      setLoadError('');
    } catch (error) {
      setLoadError(error.message || 'Could not load live calls.');
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const initial = setTimeout(() => loadLive(false), 0);
    const timer = setInterval(() => loadLive(true), 1500);

    let channel = null;
    try {
      if (supabase && typeof supabase.channel === 'function') {
        channel = supabase
          .channel('ai-live-calls-tab')
          .on('postgres_changes', { event: '*', schema: 'public', table: 'ai_call_logs' }, () => {
            loadLive(true);
          })
          .subscribe();
      }
    } catch {
      // Polling fallback handles updates cleanly
    }

    return () => {
      clearTimeout(initial);
      clearInterval(timer);
      if (channel && supabase?.removeChannel) {
        try {
          supabase.removeChannel(channel);
        } catch {}
      }
    };
  }, [loadLive]);

  const sendControl = async (callLogId, action) => {
    setActingId(callLogId);
    setControlError('');
    try {
      const response = await fetch('/api/ai/calls', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ callLogId, action }),
      });
      if (!response.ok) {
        const result = await response.json().catch(() => ({}));
        throw new Error(result.error || 'Could not update the call.');
      }
      await loadLive();
    } catch (error) {
      setControlError(error.message || 'Could not update the call.');
    } finally {
      setActingId(null);
    }
  };

  return (
    <div style={{ background: 'var(--spc-view-surface)', borderColor: 'var(--spc-view-border)' }} className="min-w-0 p-4 sm:p-5 rounded-xl border">
      <div className="flex flex-wrap justify-between items-center gap-3 mb-4">
        <div>
          <h3 style={{ color: 'var(--spc-view-text)' }} className="text-base font-bold m-0 flex items-center gap-2">
            <Activity size={17} className="text-emerald-600" /> Live Calls
          </h3>
          <p className="text-xs text-muted m-0 mt-0.5">Follow active transcripts, transfer a call to a person, or end it.</p>
        </div>
        <button
          type="button"
          disabled={loading}
          onClick={() => { setLoading(true); loadLive(false); }}
          style={{ borderColor: 'var(--spc-view-border)' }}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border bg-canvas text-xs font-semibold cursor-pointer"
        >
          <RefreshCw size={13} /> Refresh
        </button>
      </div>

      {loadError && <p role="alert" className="mb-3 text-xs font-medium text-red-600">{loadError}</p>}
      {controlError && <p role="alert" className="mb-3 text-xs font-medium text-red-600">{controlError}</p>}
      {loading && calls.length === 0 ? (
        <div className="p-6 text-center text-muted text-sm"><Loader2 className="animate-spin inline-block mr-2" size={16} /> Checking active calls...</div>
      ) : calls.length === 0 ? (
        !loadError && <div className="p-8 text-center text-muted text-sm border rounded-xl bg-canvas">No live AI calls right now.</div>
      ) : (
        <div className="flex flex-col gap-3">
          {calls.map((c) => (
            <div key={c.id} style={{ borderColor: 'var(--spc-view-border)', background: 'var(--spc-view-canvas)' }} className="p-4 rounded-xl border flex flex-col gap-3">
              <div className="flex flex-wrap justify-between items-center gap-3">
                <div>
                  <div className="font-bold text-sm flex flex-wrap items-center gap-2">
                    <span className="inline-block w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                    <span>{c.call_direction === 'incoming' ? c.caller_number : c.receiver_number}</span>
                    <CopyCallUuidChip uuid={resolveDisplayCallUuid(c)} />
                  </div>
                  <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted">
                    <span className="font-semibold text-emerald-700">{callStatusLabel(c.call_status)}</span>
                    <span>{c.voice_mode || 'xml_turn'}</span>
                    <span>Started {formatIST(c.created_at)} IST</span>
                    {Number(c.duration_seconds) > 0 && <span>{c.duration_seconds}s elapsed</span>}
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={actingId === c.id}
                    onClick={() => sendControl(c.id, 'transfer')}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-amber-600 text-white text-xs font-semibold cursor-pointer"
                  >
                    <PhoneForwarded size={13} /> Transfer to human
                  </button>
                  <button
                    type="button"
                    disabled={actingId === c.id}
                    onClick={() => sendControl(c.id, 'hangup')}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-red-600 text-white text-xs font-semibold cursor-pointer"
                  >
                    <PhoneOff size={13} /> End call
                  </button>
                </div>
              </div>
              <div className="max-h-56 overflow-y-auto pr-1">
                {renderLiveTranscript(c.transcript, 'Waiting for first spoken turn...')}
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
  const [loadError, setLoadError] = useState('');
  const [expandedId, setExpandedId] = useState(null);
  const [activePlayingId, setActivePlayingId] = useState(null);
  const [search, setSearch] = useState('');
  const [directionFilter, setDirectionFilter] = useState('all');
  const [outcomeFilter, setOutcomeFilter] = useState('all');
  const [viewMode, setViewMode] = useTableViewPreference('ai-call-history');
  const [wrapText, setWrapText] = useState(true);
  const [freezeFirstCol, setFreezeFirstCol] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useCrmPageSize(setCurrentPage);
  const [viewportWidth, attachViewport] = useAiTableViewport();
  const historyLayout = useAiTableWidths('ai_call_history_col_widths_v1', CALL_HISTORY_DEFAULT_WIDTHS, CALL_HISTORY_MIN_WIDTHS, HISTORY_FIXED_COLUMNS, viewportWidth);

  const handleRecordingResolved = useCallback((callId, recUrl) => {
    setCalls((prev) => prev.map((row) => (row.id === callId ? { ...row, recording_url: recUrl } : row)));
  }, []);

  const loadHistory = useCallback(async (silent = false) => {
    try {
      const res = await fetch('/api/ai/calls?mode=history');
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Could not load call history.');
      setCalls(json.calls || []);
      setLoadError('');
    } catch (error) {
      if (!silent) setLoadError(error.message || 'Could not load call history.');
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const initial = setTimeout(() => loadHistory(false), 0);
    return () => clearTimeout(initial);
  }, [loadHistory]);

  const hasActiveCalls = calls.some((c) => isCallActiveStatus(c.call_status));

  useEffect(() => {
    const shouldPoll = hasActiveCalls || Boolean(expandedId);
    const timer = shouldPoll ? setInterval(() => loadHistory(true), 2000) : null;

    let debounceTimer = null;
    const scheduleSilentRefresh = () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => loadHistory(true), 250);
    };

    let channel = null;
    try {
      if (supabase && typeof supabase.channel === 'function') {
        channel = supabase
          .channel('ai-history-live')
          .on('postgres_changes', { event: '*', schema: 'public', table: 'ai_call_logs' }, scheduleSilentRefresh)
          .on('postgres_changes', { event: '*', schema: 'public', table: 'ai_call_knowledge_audits' }, scheduleSilentRefresh)
          .subscribe();
      }
    } catch {
      // Silent polling fallback handles updates cleanly
    }

    return () => {
      if (timer) clearInterval(timer);
      if (debounceTimer) clearTimeout(debounceTimer);
      if (channel && supabase?.removeChannel) {
        try {
          supabase.removeChannel(channel);
        } catch {}
      }
    };
  }, [hasActiveCalls, expandedId, loadHistory]);

  const filtered = calls.filter((c) => {
    if (directionFilter !== 'all' && c.call_direction !== directionFilter) return false;
    const outcome = String(c.call_result || c.ai_outcome || '').toLowerCase();
    const isEsc = Boolean(c.transfer_required || c.escalated);
    if (outcomeFilter === 'escalated' && !isEsc) return false;
    if (outcomeFilter !== 'all' && outcomeFilter !== 'escalated' && outcome !== outcomeFilter.toLowerCase()) return false;
    if (!search.trim()) return true;
    const term = search.toLowerCase();
    return (
      String(c.caller_number || '').toLowerCase().includes(term) ||
      String(c.receiver_number || '').toLowerCase().includes(term) ||
      resolveDisplayCallUuid(c).toLowerCase().includes(term) ||
      String(c.id || '').toLowerCase().includes(term) ||
      outcome.includes(term) ||
      String(c.ai_summary || '').toLowerCase().includes(term) ||
      String(c.transcript || '').toLowerCase().includes(term)
    );
  });

  const exportToExcel = async () => {
    if (filtered.length === 0) return;
    setExporting(true);
    try {
      const ExcelJS = (await import('exceljs')).default;
      const { saveAs } = await import('file-saver');
      const workbook = new ExcelJS.Workbook();

      const sheet = workbook.addWorksheet('AI Call History');
      sheet.columns = [
        { header: 'Call ID', key: 'id', width: 38 },
        { header: 'Call UUID (Plivo)', key: 'plivo_call_uuid', width: 38 },
        { header: 'Date / Time (IST)', key: 'created_at', width: 24 },
        { header: 'Direction', key: 'direction', width: 12 },
        { header: 'Caller Number', key: 'caller_number', width: 18 },
        { header: 'Receiver Number', key: 'receiver_number', width: 18 },
        { header: 'AI Agent', key: 'agent_name', width: 28 },
        { header: 'Voice Mode', key: 'voice_mode', width: 12 },
        { header: 'Call Status', key: 'call_status', width: 14 },
        { header: 'Outcome', key: 'outcome', width: 16 },
        { header: 'Escalated', key: 'escalated', width: 12 },
        { header: 'Duration (s)', key: 'duration_seconds', width: 14 },
        { header: 'LLM Tokens', key: 'llm_tokens', width: 13 },
        { header: 'OpenAI AI (INR)', key: 'llm_cost_inr', width: 14 },
        { header: 'TTS (INR)', key: 'tts_cost_inr', width: 12 },
        { header: 'Plivo Call (INR)', key: 'plivo_cost_inr', width: 14 },
        { header: 'Est. Cost (USD)', key: 'estimated_cost_usd', width: 15 },
        { header: 'Est. Cost (INR)', key: 'estimated_cost_inr', width: 15 },
        { header: 'RAG Turns Audited', key: 'rag_turns', width: 16 },
        { header: 'AI Summary', key: 'ai_summary', width: 38 },
        { header: 'Recording URL', key: 'recording_url', width: 42 },
        { header: 'Full Transcript', key: 'transcript', width: 60 },
      ];
      sheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
      sheet.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E293B' } };

      const auditSheet = workbook.addWorksheet('RAG Knowledge Audits');
      auditSheet.columns = [
        { header: 'Call ID', key: 'call_id', width: 38 },
        { header: 'Customer Phone', key: 'phone', width: 18 },
        { header: 'Turn #', key: 'turn_index', width: 10 },
        { header: 'Caller Speech', key: 'utterance', width: 34 },
        { header: 'Detected Intent', key: 'intent', width: 18 },
        { header: 'RAG Triggered', key: 'rag_triggered', width: 14 },
        { header: 'Documents Cited', key: 'citations', width: 36 },
        { header: 'Latency (ms)', key: 'latency_ms', width: 14 },
        { header: 'AI Reply Preview', key: 'response_preview', width: 42 },
        { header: 'Timestamp (IST)', key: 'created_at', width: 24 },
      ];
      auditSheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
      auditSheet.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E293B' } };

      filtered.forEach((c) => {
        const audits = Array.isArray(c.knowledge_audits) ? c.knowledge_audits : [];
        const customerPhone = c.call_direction === 'incoming' ? c.caller_number : c.receiver_number;
        const bd = c.cost_breakdown || {};
        const effectiveTotalUsd = Number(bd.totalUsd > 0 ? bd.totalUsd : (c.estimated_cost_usd || 0));
        sheet.addRow({
          id: c.id,
          plivo_call_uuid: resolveDisplayCallUuid(c),
          created_at: formatIST(c.created_at),
          direction: c.call_direction === 'incoming' ? 'Inbound' : 'Outbound',
          caller_number: c.caller_number || '—',
          receiver_number: c.receiver_number || '—',
          agent_name: c.agent_name || '—',
          voice_mode: c.voice_mode || 'xml_turn',
          call_status: c.call_status || '—',
          outcome: c.call_result || c.ai_outcome || '—',
          escalated: c.transfer_required || c.escalated ? 'Yes' : 'No',
          duration_seconds: Number(c.duration_seconds) || 0,
          llm_tokens: Number(c.usage_summary?.llm_tokens || 0),
          llm_cost_inr: (Number(bd.llmUsd || 0) * USD_TO_INR_RATE).toFixed(2),
          tts_cost_inr: (Number(bd.ttsUsd || 0) * USD_TO_INR_RATE).toFixed(2),
          plivo_cost_inr: (Number(bd.plivoUsd || 0) * USD_TO_INR_RATE).toFixed(2),
          estimated_cost_usd: effectiveTotalUsd.toFixed(5),
          estimated_cost_inr: (effectiveTotalUsd * USD_TO_INR_RATE).toFixed(2),
          rag_turns: audits.length,
          ai_summary: c.ai_summary || '—',
          recording_url: c.recording_url || '',
          transcript: c.transcript || '',
        });

        audits.forEach((a) => {
          const citationTitles = Array.isArray(a.citations) && a.citations.length > 0
            ? a.citations.map((ct) => ct.title || ct.documentId).filter(Boolean)
            : (Array.isArray(a.matched_titles) ? a.matched_titles : []);
          auditSheet.addRow({
            call_id: c.id,
            phone: customerPhone || '—',
            turn_index: a.turn_index ?? '—',
            utterance: a.user_utterance || a.query_text || '',
            intent: a.detected_intent || a.intent || '—',
            rag_triggered: a.rag_triggered ? 'Yes' : 'No',
            citations: citationTitles.join(', ') || 'None',
            latency_ms: Number(a.latency_ms) || 0,
            response_preview: a.response_preview || '',
            created_at: formatIST(a.created_at || c.created_at),
          });
        });
      });

      const buffer = await workbook.xlsx.writeBuffer();
      const istDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
      saveAs(
        new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
        `AI_Call_History_${istDate}.xlsx`
      );
    } catch (err) {
      alert(`Excel export failed: ${err?.message || 'Unknown error'}`);
    } finally {
      setExporting(false);
    }
  };

  const totalPages = Math.max(1, Math.ceil(filtered.length / Math.max(1, pageSize)));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedCalls = filtered.slice((safePage - 1) * pageSize, safePage * pageSize);

  return (
    <div style={{ background: 'var(--spc-view-surface)', borderColor: 'var(--spc-view-border)' }} className="min-w-0 max-w-full p-4 sm:p-5 rounded-xl border">
      <div className="space-y-3 mb-4">
        <div>
          <h3 style={{ color: 'var(--spc-view-text)' }} className="text-base font-bold m-0 flex items-center gap-2">
            <History size={17} /> Call History
            <span style={{ background: 'var(--spc-view-raised)', color: 'var(--spc-view-muted)' }} className="text-[11px] px-2 py-0.5 rounded-full font-semibold tabular-nums">
              {filtered.length}
            </span>
            {hasActiveCalls && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-600 text-white text-[10px] font-bold animate-pulse">
                LIVE
              </span>
            )}
          </h3>
          <p style={{ color: 'var(--spc-view-muted)' }} className="text-xs m-0 mt-0.5">
            Review recordings, transcripts, and knowledge citations.
          </p>
        </div>
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <input
            aria-label="Search call history"
            value={search}
            onChange={(e) => { setSearch(e.target.value); setCurrentPage(1); }}
            placeholder="Search number / outcome / text..."
            style={{ borderColor: 'var(--spc-view-border)' }}
            className="min-w-0 max-w-full px-3 py-1.5 rounded-lg border bg-canvas text-xs"
          />
          <select
            aria-label="Call direction"
            value={directionFilter}
            onChange={(e) => { setDirectionFilter(e.target.value); setCurrentPage(1); }}
            style={{ borderColor: 'var(--spc-view-border)' }}
            className="px-2.5 py-1.5 rounded-lg border bg-canvas text-xs font-medium"
          >
            <option value="all">All Directions</option>
            <option value="outgoing">Outbound</option>
            <option value="incoming">Inbound</option>
          </select>
          <select
            aria-label="Call outcome"
            value={outcomeFilter}
            onChange={(e) => { setOutcomeFilter(e.target.value); setCurrentPage(1); }}
            style={{ borderColor: 'var(--spc-view-border)' }}
            className="px-2.5 py-1.5 rounded-lg border bg-canvas text-xs font-medium"
          >
            <option value="all">All Outcomes</option>
            <option value="Interested">Interested</option>
            <option value="Callback">Callback</option>
            <option value="Not Interested">Not Interested</option>
            <option value="Completed">Completed</option>
            <option value="No Answer">No Answer</option>
            <option value="escalated">Escalated</option>
          </select>
          <button
            type="button"
            disabled={exporting || filtered.length === 0}
            onClick={exportToExcel}
            style={{ background: 'var(--spc-view-success-fill)' }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-white text-xs font-semibold border-none cursor-pointer disabled:opacity-50"
          >
            {exporting ? <Loader2 size={13} className="animate-spin" /> : <FileSpreadsheet size={13} />}
            <span>{exporting ? 'Exporting...' : `Export Excel (${filtered.length})`}</span>
          </button>
          <button
            type="button"
            disabled={loading}
            onClick={() => { setLoading(true); loadHistory(false); }}
            style={{ borderColor: 'var(--spc-view-border)' }}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border bg-canvas text-xs font-semibold cursor-pointer"
          >
            <RefreshCw size={13} /> Refresh
          </button>
          {viewMode === 'table' && (
            <AiTableToolbarControls
              wrapText={wrapText}
              onToggleWrap={() => setWrapText((v) => !v)}
              freezeFirstCol={freezeFirstCol}
              onToggleFreeze={() => setFreezeFirstCol((v) => !v)}
              onResetWidths={historyLayout.resetAll}
            />
          )}
          <div className="ml-auto">
            <TableViewToggle view={viewMode} onChange={(view) => { setViewMode(view); setCurrentPage(1); }} />
          </div>
        </div>
      </div>

      {loadError && <p role="alert" className="mb-3 text-xs font-medium text-red-600">{loadError}</p>}
      {loading && calls.length === 0 ? (
        <div className="p-6 text-center text-muted text-sm"><Loader2 className="animate-spin inline-block mr-2" size={16} /> Loading call logs...</div>
      ) : filtered.length === 0 ? (
        !loadError && <div className="p-8 text-center text-muted text-sm border rounded-xl bg-canvas">{calls.length ? 'No calls match these filters.' : 'No calls have been logged yet.'}</div>
      ) : viewMode === 'table' ? (
        <div ref={attachViewport} role="region" aria-label="Call history table" tabIndex={0} className={TABLE_VIEWPORT_CLASS} style={tableViewportStyle}>
          <table
            data-column-resize-managed="true"
            className="text-xs border-collapse"
            style={{ width: historyLayout.tableWidth, tableLayout: 'fixed' }}
          >
            <AiTableColumns layout={historyLayout} />
            <thead style={{ backgroundColor: 'var(--th-bg)' }}>
              <tr className="text-left border-b border-line" style={{ color: 'var(--text-secondary)' }}>
                <AiResizableTh colKey="time" label="Time (IST)" layout={historyLayout} stickyLeft={freezeFirstCol} />
                <AiResizableTh colKey="uuid" label="Call UUID" layout={historyLayout} />
                <AiResizableTh colKey="direction" label="Direction" layout={historyLayout} />
                <AiResizableTh colKey="customer" label="Customer Number" layout={historyLayout} />
                <AiResizableTh colKey="outcome" label="Outcome" layout={historyLayout} />
                <AiResizableTh colKey="duration" label="Duration" layout={historyLayout} />
                <AiResizableTh colKey="status" label="Status" layout={historyLayout} />
                <AiResizableTh colKey="cost" label="Cost ($ / ₹)" layout={historyLayout} />
                <AiResizableTh colKey="rag" label="RAG" layout={historyLayout} />
                <AiResizableTh colKey="summary" label="AI Summary" layout={historyLayout} />
                <AiResizableTh colKey="recording" label="Recording File" layout={historyLayout} />
                <AiResizableTh colKey="actions" label="Actions" layout={historyLayout} alignRight />
                {historyLayout.spacerWidth > 0 && <th aria-hidden="true" style={stickyHeaderStyle} />}
              </tr>
            </thead>
            <tbody>
              {paginatedCalls.map((c) => {
                const isOpen = expandedId === c.id;
                const audits = Array.isArray(c.knowledge_audits) ? c.knowledge_audits : [];
                const outcomeLabel = c.call_result || c.ai_outcome || '';
                const customerPhone = c.call_direction === 'incoming' ? c.caller_number : c.receiver_number;
                const cost = formatDualCost(c.cost_breakdown?.totalUsd > 0 ? c.cost_breakdown.totalUsd : c.estimated_cost_usd);
                return (
                  <React.Fragment key={c.id}>
                    <tr className="border-b border-line hover:bg-canvas/60 transition">
                      <td style={getColCellStyle({ stickyLeft: freezeFirstCol, wrapText })} className="py-2.5 px-3 align-top text-muted tabular-nums">
                        {formatIST(c.created_at)}
                      </td>
                      <td style={getColCellStyle({ wrapText })} className="py-2.5 px-3 align-top">
                        <CopyCallUuidChip uuid={resolveDisplayCallUuid(c)} />
                      </td>
                      <td style={getColCellStyle({ wrapText })} className="py-2.5 px-3 align-top">
                        <span className={`px-2 py-0.5 rounded text-[11px] font-semibold ${c.call_direction === 'incoming' ? 'bg-sky-50 text-sky-700' : 'bg-slate-100 text-slate-700'}`}>
                          {c.call_direction === 'incoming' ? 'Inbound' : 'Outbound'}
                        </span>
                      </td>
                      <td style={getColCellStyle({ wrapText })} className="py-2.5 px-3 align-top font-semibold tabular-nums">
                        {customerPhone || '—'}
                      </td>
                      <td style={getColCellStyle({ wrapText })} className="py-2.5 px-3 align-top">
                        <div className="flex items-center gap-1 flex-wrap">
                          {outcomeLabel ? (
                            <span
                              className={`px-2 py-0.5 rounded text-[11px] font-semibold ${
                                outcomeLabel === 'Interested'
                                  ? 'bg-emerald-50 text-emerald-700'
                                  : outcomeLabel === 'Callback'
                                    ? 'bg-amber-50 text-amber-700'
                                    : 'bg-indigo-50 text-indigo-700'
                              }`}
                            >
                              {outcomeLabel}
                            </span>
                          ) : (
                            <span className="text-muted">—</span>
                          )}
                          {(c.transfer_required || c.escalated) && (
                            <span className="px-1.5 py-0.5 rounded text-[10px] bg-amber-100 text-amber-800 font-semibold">Escalated</span>
                          )}
                        </div>
                      </td>
                      <td style={getColCellStyle({ wrapText })} className="py-2.5 px-3 align-top tabular-nums">{c.duration_seconds || 0}s</td>
                      <td style={getColCellStyle({ wrapText })} className="py-2.5 px-3 align-top text-muted">{c.call_status || '—'}</td>
                      <td style={getColCellStyle({ wrapText })} className="py-2.5 px-3 align-top tabular-nums">
                        {cost.hasCost ? (
                          <div className="leading-tight">
                            <div className="font-semibold text-ink">{cost.usd}</div>
                            <div className="text-[11px] text-muted">{cost.inr}</div>
                            <CostSplitInline breakdown={c.cost_breakdown} />
                          </div>
                        ) : '—'}
                      </td>
                      <td style={getColCellStyle({ wrapText, align: 'center' })} className="py-2.5 px-3 align-top tabular-nums">{audits.length}</td>
                      <td style={getColCellStyle({ wrapText })} className="py-2.5 px-3 align-top text-muted" title={c.ai_summary || ''}>
                        {c.ai_summary || '—'}
                      </td>
                      <td style={getColCellStyle({ wrapText })} className="py-2.5 px-3 align-top">
                        <CallRecordingPlayer
                          call={c}
                          activePlayingId={activePlayingId}
                          onActivatePlay={setActivePlayingId}
                          onRecordingResolved={handleRecordingResolved}
                        />
                      </td>
                      <td style={getColCellStyle({ wrapText, align: 'right' })} className="py-2.5 px-3 align-top">
                        <button
                          type="button"
                          onClick={() => setExpandedId(isOpen ? null : c.id)}
                          style={{ background: 'var(--spc-view-info-bg)', color: 'var(--spc-view-info)' }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold border-none cursor-pointer"
                        >
                          {isOpen ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
                          {isOpen ? 'Hide' : 'Audit'}
                        </button>
                      </td>
                      {historyLayout.spacerWidth > 0 && <td aria-hidden="true" />}
                    </tr>
                    {isOpen && (
                      <tr className="bg-canvas/70 border-b border-line">
                        <td colSpan={12 + Number(historyLayout.spacerWidth > 0)} className="p-4">
                          <div className="flex flex-col gap-3 text-xs">
                            <div className="flex flex-wrap items-center gap-3 text-muted bg-surface border border-line rounded-lg px-3 py-2">
                              <span className="inline-flex items-center gap-1.5">
                                <strong>Call UUID:</strong>
                                <CopyCallUuidChip uuid={resolveDisplayCallUuid(c)} />
                              </span>
                              <span>• <strong>Agent:</strong> {c.agent_name || 'Default Agent'}</span>
                              <span>• <strong>Mode:</strong> <code>{c.voice_mode || 'xml_turn'}</code></span>
                              {c.usage_summary?.llm_tokens > 0 && (
                                <span>• <strong>Tokens:</strong> {c.usage_summary.llm_tokens.toLocaleString('en-IN')}</span>
                              )}
                              {c.usage_summary?.tts_chars > 0 && (
                                <span>• <strong>TTS:</strong> {c.usage_summary.tts_chars.toLocaleString('en-IN')} chars</span>
                              )}
                              {cost.hasCost && (
                                <span className="inline-flex items-center gap-1.5">
                                  • <strong>Split:</strong>
                                  <span>OpenAI {formatCompactInr(c.cost_breakdown?.llmUsd)}</span>
                                  <span>+ TTS {formatCompactInr(c.cost_breakdown?.ttsUsd)}</span>
                                  <span>+ Plivo {formatCompactInr(c.cost_breakdown?.plivoUsd)}</span>
                                  <span>= <strong className="text-ink">{cost.combined}</strong></span>
                                </span>
                              )}
                            </div>
                            {c.ai_summary && (
                              <div><strong>Summary:</strong> {c.ai_summary}</div>
                            )}
                            <div className="p-2.5 rounded bg-surface border border-line max-h-80 overflow-y-auto">
                              {renderLiveTranscript(c.transcript, 'Waiting for live transcript...')}
                            </div>
                            <div>
                              <div className="font-bold mb-1.5">Knowledge Documents Used (Audit Trail):</div>
                              {audits.length === 0 ? (
                                <div className="text-muted">No RAG knowledge chunks were retrieved during this call.</div>
                              ) : (
                                audits.map((a, idx) => {
                                  const intentName = a.detected_intent || a.intent || 'unknown';
                                  const queryText = a.user_utterance || a.query_text || '';
                                  const citationTitles = Array.isArray(a.citations) && a.citations.length > 0
                                    ? a.citations.map((ct) => ct.title || ct.documentId).filter(Boolean)
                                    : (Array.isArray(a.matched_titles) ? a.matched_titles : []);
                                  return (
                                    <div key={idx} className="p-2 rounded bg-surface border border-line mb-1.5">
                                      <div className="font-semibold">
                                        Turn {a.turn_index} • Intent: <code>{intentName}</code> • RAG: {a.rag_triggered ? 'Yes' : 'Skipped'} • Latency: {a.latency_ms}ms
                                      </div>
                                      <div className="text-muted">Caller: &quot;{queryText}&quot;</div>
                                      {a.response_preview && (
                                        <div className="text-ink mt-0.5">AI: &quot;{a.response_preview}&quot;</div>
                                      )}
                                      <div className="mt-0.5">
                                        Docs Used:{' '}
                                        {citationTitles.length > 0 ? citationTitles.join(', ') : 'None'}
                                      </div>
                                    </div>
                                  );
                                })
                              )}
                            </div>
                          </div>
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {paginatedCalls.map((c) => {
            const isOpen = expandedId === c.id;
            const audits = Array.isArray(c.knowledge_audits) ? c.knowledge_audits : [];
            const outcomeLabel = c.call_result || c.ai_outcome || '';
            const cost = formatDualCost(c.cost_breakdown?.totalUsd > 0 ? c.cost_breakdown.totalUsd : c.estimated_cost_usd);
            const costLabel = cost.hasCost ? ` • Cost: ${cost.combined}` : '';
            return (
              <div key={c.id} style={{ borderColor: 'var(--spc-view-border)', background: 'var(--spc-view-canvas)' }} className="p-4 rounded-xl border">
                <div className="flex flex-wrap justify-between items-center gap-2">
                  <div>
                    <div className="text-sm font-bold">
                      {c.call_direction === 'incoming' ? `Inbound: ${c.caller_number}` : `Outbound: ${c.receiver_number}`}
                      {outcomeLabel && (
                        <span className="ml-2 px-2 py-0.5 rounded text-[11px] bg-indigo-50 text-indigo-700 font-semibold">{outcomeLabel}</span>
                      )}
                      {(c.transfer_required || c.escalated) && (
                        <span className="ml-1.5 px-2 py-0.5 rounded text-[11px] bg-amber-100 text-amber-800 font-semibold">Escalated</span>
                      )}
                    </div>
                    <div className="text-xs text-muted mt-0.5 flex flex-wrap items-center gap-1.5">
                      <span>
                        {formatIST(c.created_at)} IST • Duration: {c.duration_seconds || 0}s • {c.agent_name ? `Agent: ${c.agent_name.slice(0, 32)} • ` : ''}{costLabel} • RAG Turns Audited: {audits.length}
                      </span>
                      <CostSplitInline breakdown={c.cost_breakdown} />
                      <CopyCallUuidChip uuid={resolveDisplayCallUuid(c)} />
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <CallRecordingPlayer
                      call={c}
                      activePlayingId={activePlayingId}
                      onActivatePlay={setActivePlayingId}
                      onRecordingResolved={handleRecordingResolved}
                    />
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
                    <div className="p-2.5 rounded bg-surface border max-h-80 overflow-y-auto">
                      {renderLiveTranscript(c.transcript, 'Waiting for live transcript...')}
                    </div>
                    <div>
                      <div className="font-bold mb-1.5">Knowledge Documents Used (Audit Trail):</div>
                      {audits.length === 0 ? (
                        <div className="text-muted">No RAG knowledge chunks were retrieved during this call.</div>
                      ) : (
                        audits.map((a, idx) => {
                          const intentName = a.detected_intent || a.intent || 'unknown';
                          const queryText = a.user_utterance || a.query_text || '';
                          const citationTitles = Array.isArray(a.citations) && a.citations.length > 0
                            ? a.citations.map((ct) => ct.title || ct.documentId).filter(Boolean)
                            : (Array.isArray(a.matched_titles) ? a.matched_titles : []);
                          return (
                            <div key={idx} className="p-2 rounded bg-surface border mb-1.5">
                              <div className="font-semibold">
                                Turn {a.turn_index} • Intent: <code>{intentName}</code> • RAG: {a.rag_triggered ? 'Yes' : 'Skipped'} • Latency: {a.latency_ms}ms
                              </div>
                              <div className="text-muted">Caller: &quot;{queryText}&quot;</div>
                              {a.response_preview && (
                                <div className="text-ink mt-0.5">AI: &quot;{a.response_preview}&quot;</div>
                              )}
                              <div className="mt-0.5">
                                Docs Used:{' '}
                                {citationTitles.length > 0 ? citationTitles.join(', ') : 'None'}
                              </div>
                            </div>
                          );
                        })
                      )}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {!loading && filtered.length > 0 && (
        <StandardTablePagination
          currentPage={safePage}
          totalRecords={filtered.length}
          pageSize={pageSize}
          onPageChange={setCurrentPage}
          onPageSizeChange={(n) => {
            setPageSize(n);
            setCurrentPage(1);
          }}
          style={{ borderRadius: '0 0 12px 12px', marginTop: '10px', border: '1px solid var(--spc-view-border)' }}
        />
      )}
    </div>
  );
}

// ── Usage & Cost Tab ─────────────────────────────────────────────────────
export function UsageCostTab({ tenantId, onNavigateTab }) {
  const { data, loading, error, refresh } = useVoiceReport('/api/ai/usage', tenantId, 'Could not load voice usage.');
  const [viewMode, setViewMode] = useState('calls');
  const [wrapText, setWrapText] = useState(true);
  const [freezeFirstCol, setFreezeFirstCol] = useState(true);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useCrmPageSize(setCurrentPage);
  const [viewportWidth, attachViewport] = useAiTableViewport();
  const usageLayout = useAiTableWidths('ai_usage_cost_col_widths_v1', USAGE_COST_DEFAULT_WIDTHS, USAGE_COST_MIN_WIDTHS, USAGE_FIXED_COLUMNS, viewportWidth);

  const summary = data?.summary || {
    totalCalls: 0,
    totalTurns: 0,
    totalTokens: 0,
    totalSttSeconds: 0,
    totalTtsChars: 0,
    totalPlivoSeconds: 0,
    llmCostUsd: 0,
    ttsCostUsd: 0,
    plivoCostUsd: 0,
    estimatedCostUsd: 0,
  };
  const summaryCost = formatDualCost(summary.estimatedCostUsd);
  const callSummaries = data?.callSummaries || [];
  const logs = data?.logs || [];
  const activeRows = viewMode === 'calls' ? callSummaries : logs;
  const totalPages = Math.max(1, Math.ceil(activeRows.length / Math.max(1, pageSize)));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedRows = activeRows.slice((safePage - 1) * pageSize, safePage * pageSize);

  return (
    <div className="flex min-w-0 max-w-full flex-col gap-4">
      <div style={{ background: 'var(--spc-view-surface)', borderColor: 'var(--spc-view-border)' }} className="p-4 sm:p-5 rounded-xl border flex flex-wrap justify-between items-center gap-3">
        <div>
          <h3 style={{ color: 'var(--spc-view-text)' }} className="text-base font-bold m-0 flex items-center gap-2">
            <Coins size={17} /> Usage &amp; Cost
          </h3>
          <p style={{ color: 'var(--spc-view-muted)' }} className="text-xs m-0 mt-0.5">
            Estimated AI, speech, and Plivo charges for recorded voice activity.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={loading}
            onClick={() => { setCurrentPage(1); refresh(); }}
            style={{ borderColor: 'var(--spc-view-border)' }}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border bg-canvas text-xs font-semibold cursor-pointer"
          >
            <RefreshCw size={13} className={loading ? 'animate-spin' : ''} /> Refresh
          </button>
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
      </div>

      {data && <div className="grid grid-cols-2 md:grid-cols-3 2xl:grid-cols-6 gap-3">
        <Stat
          label="Estimated total"
          value={
            <div className="leading-tight">
              <div>{summaryCost.hasCost ? summaryCost.usd : '$0.0000'}</div>
              <div className="text-xs font-semibold text-emerald-700 mt-0.5">{summaryCost.hasCost ? summaryCost.inr : '₹0.00'}</div>
              <div className="text-[11px] font-normal text-muted mt-0.5">
                AI {formatCompactInr(summary.llmCostUsd)} · TTS {formatCompactInr(summary.ttsCostUsd)} · Plivo {formatCompactInr(summary.plivoCostUsd)}
              </div>
            </div>
          }
        />
        <Stat
          label="Voice Calls"
          value={
            <div className="leading-tight">
              <div>{summary.totalCalls}</div>
              <div className="text-[11px] font-medium text-muted mt-0.5">{summary.totalTurns || 0} turns</div>
            </div>
          }
        />
        <Stat label="LLM Tokens" value={(summary.totalTokens || 0).toLocaleString('en-IN')} />
        <Stat label="STT / Audio Sec" value={`${summary.totalSttSeconds || 0}s`} />
        <Stat label="TTS Characters" value={(summary.totalTtsChars || 0).toLocaleString('en-IN')} />
        <Stat label="Plivo Call Sec" value={`${summary.totalPlivoSeconds || 0}s`} />
      </div>}

      <div style={{ background: 'var(--spc-view-surface)', borderColor: 'var(--spc-view-border)' }} className="min-w-0 max-w-full p-4 sm:p-5 rounded-xl border">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <h4 className="text-sm font-bold m-0">
            {viewMode === 'calls' ? 'Per-call breakdown' : 'Turn-by-turn usage'}
          </h4>
          <div className="flex flex-wrap items-center gap-2">
            {activeRows.length > 0 && <AiTableToolbarControls
              wrapText={wrapText}
              onToggleWrap={() => setWrapText((v) => !v)}
              freezeFirstCol={freezeFirstCol}
              onToggleFreeze={() => setFreezeFirstCol((v) => !v)}
              onResetWidths={usageLayout.resetAll}
            />}
            <div className="inline-flex rounded-lg border border-line overflow-hidden text-xs">
              <button
                type="button"
                aria-pressed={viewMode === 'calls'}
                onClick={() => { setViewMode('calls'); setCurrentPage(1); }}
                className={`px-3 py-1.5 font-semibold cursor-pointer border-none ${viewMode === 'calls' ? 'bg-slate-900 text-white' : 'bg-canvas text-muted'}`}
              >
                By Call{data ? ` (${callSummaries.length})` : ''}
              </button>
              <button
                type="button"
                aria-pressed={viewMode === 'turns'}
                onClick={() => { setViewMode('turns'); setCurrentPage(1); }}
                className={`px-3 py-1.5 font-semibold cursor-pointer border-none ${viewMode === 'turns' ? 'bg-slate-900 text-white' : 'bg-canvas text-muted'}`}
              >
                All Turns{data ? ` (${logs.length})` : ''}
              </button>
            </div>
          </div>
        </div>

        {loading ? (
          <div role="status" className="p-6 text-center text-sm text-muted"><Loader2 className="animate-spin inline-block mr-2" size={16} /> Loading voice usage…</div>
        ) : error ? (
          <div role="alert" className="p-4 rounded-lg text-sm" style={{ background: 'var(--spc-view-danger-bg)' }}>{error}</div>
        ) : activeRows.length === 0 ? (
          <div className="p-6 text-center text-sm text-muted rounded-lg border border-line bg-canvas">{viewMode === 'calls' ? 'No per-call usage is available yet.' : 'No voice turns have been logged yet.'}</div>
        ) : (
          <>
            <div ref={attachViewport} role="region" aria-label="Voice usage table" tabIndex={0} className={TABLE_VIEWPORT_CLASS} style={tableViewportStyle}>
              <table
                data-column-resize-managed="true"
                className="text-xs border-collapse"
                style={{ width: usageLayout.tableWidth, tableLayout: 'fixed' }}
              >
                <AiTableColumns layout={usageLayout} />
                <thead>
                  <tr className="text-left border-b border-line text-muted">
                    <AiResizableTh colKey="time" label="Time (IST)" layout={usageLayout} stickyLeft={freezeFirstCol} />
                    <AiResizableTh colKey="customer" label="Customer & Call" layout={usageLayout} />
                    <AiResizableTh colKey="agent" label="AI Agent / Mode" layout={usageLayout} />
                    <AiResizableTh colKey="stack" label="Provider / STT / TTS" layout={usageLayout} />
                    <AiResizableTh colKey="usage" label="Usage & Plivo Sec" layout={usageLayout} />
                    <AiResizableTh colKey="split" label="Cost Split (AI / TTS / Call)" layout={usageLayout} />
                    <AiResizableTh colKey="total" label="Total Cost ($ / ₹)" layout={usageLayout} />
                    {usageLayout.spacerWidth > 0 && <th aria-hidden="true" style={stickyHeaderStyle} />}
                  </tr>
                </thead>
                <tbody>
                  {paginatedRows.map((r) => {
                    const split = r.cost_breakdown || r.turn_cost_breakdown || null;
                    const rowCost = formatDualCost(split?.totalUsd > 0 ? split.totalUsd : r.estimated_cost_usd);
                    const secVal = viewMode === 'calls' ? (r.plivo_seconds || 0) : (r.duration_seconds || r.plivo_seconds || 0);
                    return (
                      <tr key={r.id} className="border-b border-line hover:bg-canvas/50">
                        <td style={getColCellStyle({ stickyLeft: freezeFirstCol, wrapText })} className="py-2.5 px-3 align-top text-muted tabular-nums">
                          {formatIST(r.created_at)}
                        </td>
                        <td style={getColCellStyle({ wrapText })} className="py-2.5 px-3 align-top">
                          <div className="flex flex-col gap-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-semibold text-ink tabular-nums">{r.customer_number || 'Test / Unknown'}</span>
                              {r.call_direction && (
                                <span className={`px-1.5 py-0.2 rounded text-[10px] font-semibold ${r.call_direction === 'incoming' ? 'bg-sky-50 text-sky-700' : 'bg-slate-100 text-slate-700'}`}>
                                  {r.call_direction === 'incoming' ? 'Inbound' : 'Outbound'}
                                </span>
                              )}
                              {r.call_result && (
                                <span className="px-1.5 py-0.2 rounded text-[10px] font-semibold bg-indigo-50 text-indigo-700">
                                  {r.call_result}
                                </span>
                              )}
                            </div>
                            <CopyCallUuidChip uuid={r.plivo_call_uuid || r.call_log_id || r.id} />
                          </div>
                        </td>
                        <td style={getColCellStyle({ wrapText })} className="py-2.5 px-3 align-top">
                          <div className={`font-medium text-ink ${wrapText ? '' : 'truncate'}`} title={r.agent_name || 'Default Agent'}>
                            {r.agent_name || 'Default Agent'}
                          </div>
                          <div className="text-[10px] text-muted mt-0.5">
                            <code>{r.voice_mode || 'xml_turn'}</code>
                            {viewMode === 'calls' && r.turn_count > 0 ? ` · ${r.turn_count} turns` : ''}
                          </div>
                        </td>
                        <td style={getColCellStyle({ wrapText })} className="py-2.5 px-3 align-top">
                          <div>{r.llm_provider} / {r.llm_model}</div>
                          <div className="text-[10px] text-muted">{r.stt_provider} / {r.tts_provider}</div>
                        </td>
                        <td style={getColCellStyle({ wrapText })} className="py-2.5 px-3 align-top tabular-nums">
                          <div>{(Number(r.llm_tokens) || 0).toLocaleString('en-IN')} tok · {(Number(r.tts_chars) || 0).toLocaleString('en-IN')} ch</div>
                          <div className="text-[10px] text-muted">{secVal}s Plivo duration</div>
                        </td>
                        <td style={getColCellStyle({ wrapText })} className="py-2.5 px-3 align-top">
                          {split ? (
                            <CostSplitInline breakdown={split} />
                          ) : (
                            <span className="text-muted">—</span>
                          )}
                        </td>
                        <td style={getColCellStyle({ wrapText })} className="py-2.5 px-3 align-top tabular-nums">
                          {rowCost.hasCost ? (
                            <div className="leading-tight">
                              <div className="font-semibold text-ink">{rowCost.usd}</div>
                              <div className="text-[11px] text-muted">{rowCost.inr}</div>
                            </div>
                          ) : '$0.0000 / ₹0.00'}
                        </td>
                        {usageLayout.spacerWidth > 0 && <td aria-hidden="true" />}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <StandardTablePagination
              currentPage={safePage}
              totalRecords={activeRows.length}
              pageSize={pageSize}
              onPageChange={setCurrentPage}
              onPageSizeChange={(n) => {
                setPageSize(n);
                setCurrentPage(1);
              }}
              style={{ marginTop: '10px', border: '1px solid var(--spc-view-border)', borderRadius: '10px' }}
            />
          </>
        )}
      </div>
    </div>
  );
}

const Stat = ({ label, value }) => (
  <div style={{ background: 'var(--spc-view-surface)', borderColor: 'var(--spc-view-border)' }} className="min-w-0 break-words p-3 sm:p-4 rounded-xl border">
    <div style={{ color: 'var(--spc-view-muted)' }} className="text-[11px] font-semibold uppercase">{label}</div>
    <div style={{ color: 'var(--spc-view-text)' }} className="text-xl font-bold mt-1 tabular-nums">{value}</div>
  </div>
);

// ── Settings & Diagnostics Tab ───────────────────────────────────────────
export function DiagnosticsTab({ tenantId, onNavigateTab }) {
  const { data: diag, loading, error, refresh } = useVoiceReport('/api/ai/diagnostics', tenantId, 'Could not load voice diagnostics.');
  const setupItems = [
    !diag?.readiness?.nativeVoiceReady && ((diag?.readiness?.nativeMissing || []).join(', ') || 'Configure the voice pipeline'),
    !diag?.migration69Applied && 'Apply the AI Voice database migration',
    diag?.indiaRegion?.strict && !diag.indiaRegion.compliant && 'Review India-region processing settings',
  ].filter(Boolean);
  const ready = setupItems.length === 0;

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <div style={{ background: 'var(--spc-view-surface)', borderColor: 'var(--spc-view-border)' }} className="p-5 rounded-xl border flex flex-wrap justify-between items-center gap-3">
        <div>
          <h3 style={{ color: 'var(--spc-view-text)' }} className="text-base font-bold m-0 flex items-center gap-2">
            <Wrench size={17} /> Voice Diagnostics
          </h3>
          <p style={{ color: 'var(--spc-view-muted)' }} className="text-xs m-0 mt-0.5">
            Check voice setup, approved knowledge, and processing-region settings.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={loading} onClick={refresh} className="px-3 py-1.5 rounded-lg border border-line bg-canvas text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-60">
            <RefreshCw size={13} className={loading ? 'animate-spin' : ''} /> Run checks
          </button>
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

      {loading && <div role="status" className="p-6 text-center text-sm text-muted">Running voice diagnostics…</div>}
      {error && <div role="alert" className="p-4 rounded-lg text-sm" style={{ background: 'var(--spc-view-danger-bg)' }}>{error}</div>}
      {diag && (
        <>
          <div className="rounded-xl border border-line p-4" style={{ background: ready ? 'var(--spc-view-success-bg)' : 'var(--spc-view-warning-bg)' }}>
            <div className="flex items-center gap-2 font-semibold text-sm">
              {ready ? <CheckCircle2 size={17} /> : <AlertTriangle size={17} />}
              {ready ? 'Configuration ready' : 'Needs setup'}
            </div>
            {ready ? (
              <p className="mt-1 mb-0 text-xs">The configuration checks passed. Use Test Call to check live call delivery.</p>
            ) : (
              <ul className="mt-2 mb-0 pl-5 text-xs">{setupItems.map((item) => <li key={item}>{item}</li>)}</ul>
            )}
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
            <div style={{ background: 'var(--spc-view-surface)', borderColor: 'var(--spc-view-border)' }} className="p-4 rounded-xl border">
              <div className="font-bold text-sm mb-2 flex items-center gap-1.5">
                <ShieldCheck size={16} className="text-emerald-600" /> Telephony &amp; Runtime Readiness
              </div>
              <ul className="m-0 pl-4 flex flex-col gap-1.5">
                <li>Plivo Workspace Mode: <strong>{diag?.telephony?.mode || 'managed'}</strong> ({diag?.telephony?.fromNumber || 'Not set'})</li>
                <li>Native Voice Pipeline Ready: <strong>{diag?.readiness?.nativeVoiceReady ? 'YES (Active for xml_turn & stream_ws)' : `NO (${(diag?.readiness?.nativeMissing || []).join(', ')})`}</strong></li>
                <li>Call Recording Webhook: <strong>Enabled via Signed Session Token</strong> (no extra secret required)</li>
                <li>Legacy External Plivo Agent Flow: <strong>{diag?.readiness?.outgoingReady ? 'Configured' : 'Optional / Not used by Native Voice'}</strong></li>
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
        </>
      )}
    </div>
  );
}
