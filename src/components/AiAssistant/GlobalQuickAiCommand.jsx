'use client';

import React, { useState, useRef, useEffect, useCallback } from 'react';
import {
  Mic, MicOff, Sparkles, Send, Loader2, X, AudioLines, Volume2, Square,
  Copy, Check, ExternalLink, Trash2, Table2, Download, Bot, PhoneCall
} from 'lucide-react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

function isPlivoCallActive() {
  if (typeof document === 'undefined') return false;
  return Boolean(document.querySelector('[aria-label="Call duration"], [data-connected]'));
}

function getPageAwareSummaryChip(activeTab) {
  const tab = String(activeTab || '').toLowerCase();
  if (['leads', 'registration', 'report'].includes(tab)) {
    return { label: '📊 Lead Summary', prompt: 'Aaj ka team lead work summary aur stage breakdown batao' };
  }
  if (tab === 'channel_ops') {
    return { label: '🚚 Orders & Complaints', prompt: 'Aaj ki order calling, S01-S13 pipeline aur open complaints summary dikhao' };
  }
  if (tab === 'party') {
    return { label: '🏢 Party Summary', prompt: 'Party Master dealers aur distributors ka summary batao' };
  }
  if (tab === 'attendance') {
    return { label: '🕒 Attendance & Absent', prompt: 'Aaj ki attendance report, absent list aur pending leaves batao' };
  }
  if (tab === 'checklist') {
    return { label: '✅ Missing Checklists', prompt: 'Aaj ka checklist summary aur missing checklists employee wise dikhao' };
  }
  if (['delegation', 'task_planner'].includes(tab)) {
    return { label: '📋 My Pending Tasks', prompt: 'Mere pending delegation tasks aur aaj ka task planner schedule dikhao' };
  }
  if (tab === 'field_force') {
    return { label: '🛰️ Field GPS Summary', prompt: 'Field Force live GPS status aur aaj ke field tasks batao' };
  }
  if (tab === 'recruiter') {
    return { label: '👥 Hiring S00-S12', prompt: 'Recruiter open positions aur S00-S12 pipeline summary batao' };
  }
  return { label: '📊 Today Work Summary', prompt: 'Aaj ka complete team work summary aur stage breakdown batao' };
}

function QuickPopoverTable({ children }) {
  const wrapperRef = useRef(null);
  const [copied, setCopied] = useState(false);

  const handleCopyTable = async () => {
    const tbl = wrapperRef.current?.querySelector('table');
    if (!tbl) return;
    const tsv = Array.from(tbl.querySelectorAll('tr'))
      .map(tr => Array.from(tr.querySelectorAll('th, td')).map(c => (c.innerText || '').replace(/\s+/g, ' ').trim()).join('\t'))
      .join('\n');
    try {
      if (typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
        await navigator.clipboard.write([
          new ClipboardItem({
            'text/html': new Blob([tbl.outerHTML], { type: 'text/html' }),
            'text/plain': new Blob([tsv], { type: 'text/plain' })
          })
        ]);
      } else {
        await navigator.clipboard.writeText(tsv);
      }
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch (_) {
      try {
        await navigator.clipboard.writeText(tsv);
        setCopied(true);
        setTimeout(() => setCopied(false), 1800);
      } catch (__) {}
    }
  };

  const handleExportCsv = () => {
    const tbl = wrapperRef.current?.querySelector('table');
    if (!tbl) return;
    const csv = Array.from(tbl.querySelectorAll('tr'))
      .map(tr =>
        Array.from(tr.querySelectorAll('th, td'))
          .map(c => `"${String(c.innerText || '').replace(/\s+/g, ' ').trim().replace(/"/g, '""')}"`)
          .join(',')
      )
      .join('\n');
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `quick-ai-report-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div ref={wrapperRef} className="qai-table-card">
      <div className="qai-table-bar">
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem', fontWeight: 700, fontSize: '0.72rem' }}>
          <Table2 size={13} color="var(--accent-color)" /> Table
        </span>
        <div style={{ display: 'flex', gap: '0.3rem' }}>
          <button type="button" data-flat="true" onClick={handleCopyTable} className="qai-mini-btn">
            {copied ? <Check size={11} color="#10b981" /> : <Copy size={11} />}
            {copied ? 'Copied' : 'Copy Table'}
          </button>
          <button type="button" data-flat="true" onClick={handleExportCsv} className="qai-mini-btn">
            <Download size={11} /> CSV
          </button>
        </div>
      </div>
      <div className="qai-table-scroll">
        <table>{children}</table>
      </div>
    </div>
  );
}

export default function GlobalQuickAiCommand({
  userId,
  userRole,
  userCompany,
  tenantId,
  activeTab,
  onOpenFullAiChat
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [input, setInput] = useState('');
  const [quickMessages, setQuickMessages] = useState([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [isLiveVoiceMode, setIsLiveVoiceMode] = useState(false);
  const [callPausedMic, setCallPausedMic] = useState(false);
  const [copiedIdx, setCopiedIdx] = useState(null);
  const [speakingIdx, setSpeakingIdx] = useState(null);
  const [selectedModel, setSelectedModel] = useState('gpt-4o-mini');
  const [isMobile, setIsMobile] = useState(false);
  const [popoverPos, setPopoverPos] = useState({ top: 58, right: 16, maxHeight: 520 });

  const containerRef = useRef(null);
  const triggerBtnRef = useRef(null);
  const inputRef = useRef('');
  const textInputElRef = useRef(null);
  const messagesEndRef = useRef(null);
  const recognitionRef = useRef(null);
  const audioRef = useRef(null);
  const isListeningRef = useRef(false);
  const shouldKeepListeningRef = useRef(false);
  const isLiveVoiceModeRef = useRef(false);
  const isLoadingRef = useRef(false);
  const prefixTextRef = useRef('');
  const committedTranscriptRef = useRef('');
  const sessionFinalRef = useRef('');
  const voiceSilenceTimerRef = useRef(null);
  const submitCommandRef = useRef(null);
  const modelLoadedRef = useRef(false);
  const quickMessagesRef = useRef([]);

  const updatePopoverPosition = useCallback(() => {
    const btn = triggerBtnRef.current;
    if (!btn || typeof window === 'undefined') return;
    const rect = btn.getBoundingClientRect();
    const nextTop = Math.max(50, Math.round(rect.bottom + 8));
    const nextRight = Math.max(12, Math.round(window.innerWidth - rect.right));
    const availHeight = Math.max(280, Math.round(window.innerHeight - nextTop - 16));
    setPopoverPos({ top: nextTop, right: nextRight, maxHeight: availHeight });
  }, []);

  useEffect(() => {
    inputRef.current = input;
  }, [input]);

  useEffect(() => {
    isLiveVoiceModeRef.current = isLiveVoiceMode;
  }, [isLiveVoiceMode]);

  useEffect(() => {
    isLoadingRef.current = isLoading;
  }, [isLoading]);

  useEffect(() => {
    quickMessagesRef.current = quickMessages;
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [quickMessages, isLoading]);

  useEffect(() => {
    const check = () => setIsMobile(window.innerWidth <= 768);
    check();
    window.addEventListener('resize', check);
    return () => window.removeEventListener('resize', check);
  }, []);

  const stopAudio = useCallback(() => {
    if (audioRef.current) {
      try {
        audioRef.current.pause();
        audioRef.current.currentTime = 0;
      } catch (_) {}
      audioRef.current = null;
    }
    try {
      window.speechSynthesis?.cancel();
    } catch (_) {}
    setSpeakingIdx(null);
  }, []);

  const clearSilenceTimer = useCallback(() => {
    if (voiceSilenceTimerRef.current) {
      clearTimeout(voiceSilenceTimerRef.current);
      voiceSilenceTimerRef.current = null;
    }
  }, []);

  const stopListening = useCallback(() => {
    shouldKeepListeningRef.current = false;
    clearSilenceTimer();
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch (_) {}
    }
    isListeningRef.current = false;
    setIsListening(false);
  }, [clearSilenceTimer]);

  const launchRecognitionInstance = useCallback(() => {
    if (typeof window === 'undefined') return;
    if (!shouldKeepListeningRef.current || isLoadingRef.current || isPlivoCallActive()) {
      isListeningRef.current = false;
      setIsListening(false);
      return;
    }

    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      shouldKeepListeningRef.current = false;
      textInputElRef.current?.focus();
      return;
    }

    try {
      const recognition = new SpeechRecognition();
      recognition.continuous = true;
      recognition.interimResults = true;
      sessionFinalRef.current = '';

      recognition.onstart = () => {
        isListeningRef.current = true;
        setIsListening(true);
      };

      recognition.onresult = (event) => {
        let sessionFinal = '';
        let sessionInterim = '';
        for (let i = 0; i < event.results.length; i++) {
          const piece = event.results[i][0]?.transcript || '';
          if (event.results[i].isFinal) {
            sessionFinal += piece;
          } else {
            sessionInterim += piece;
          }
        }

        sessionFinalRef.current = sessionFinal.trim();
        const spoken = [committedTranscriptRef.current, sessionFinalRef.current, sessionInterim.trim()]
          .filter(Boolean)
          .join(' ')
          .replace(/\s+/g, ' ')
          .trim();

        const combined = prefixTextRef.current
          ? (spoken ? `${prefixTextRef.current}${spoken}` : prefixTextRef.current)
          : spoken;

        setInput(combined);
        inputRef.current = combined;

        // Only Live Voice Mode auto-submits after 2.5s of complete silence.
        clearSilenceTimer();
        if (isLiveVoiceModeRef.current && spoken) {
          voiceSilenceTimerRef.current = setTimeout(() => {
            if (isLiveVoiceModeRef.current && !isLoadingRef.current && inputRef.current.trim()) {
              submitCommandRef.current?.(inputRef.current.trim());
            }
          }, 2500);
        }
      };

      recognition.onerror = (e) => {
        const errType = e?.error;
        if (['not-allowed', 'service-not-allowed', 'audio-capture'].includes(errType)) {
          shouldKeepListeningRef.current = false;
          isListeningRef.current = false;
          setIsListening(false);
          clearSilenceTimer();
        }
      };

      recognition.onend = () => {
        if (sessionFinalRef.current) {
          committedTranscriptRef.current = [committedTranscriptRef.current, sessionFinalRef.current]
            .filter(Boolean)
            .join(' ')
            .replace(/\s+/g, ' ')
            .trim();
          sessionFinalRef.current = '';
        }

        if (shouldKeepListeningRef.current && !isLoadingRef.current && !isPlivoCallActive()) {
          setTimeout(() => {
            if (shouldKeepListeningRef.current && !isLoadingRef.current && !isPlivoCallActive()) {
              launchRecognitionInstance();
            }
          }, 50);
        } else {
          isListeningRef.current = false;
          setIsListening(false);
        }
      };

      recognitionRef.current = recognition;
      recognition.start();
    } catch (err) {
      if (err?.name === 'InvalidStateError') {
        isListeningRef.current = true;
        setIsListening(true);
      } else {
        shouldKeepListeningRef.current = false;
        isListeningRef.current = false;
        setIsListening(false);
      }
    }
  }, [clearSilenceTimer]);

  const startListening = useCallback(() => {
    if (isPlivoCallActive()) {
      setCallPausedMic(true);
      textInputElRef.current?.focus();
      return;
    }
    setCallPausedMic(false);

    if (typeof window === 'undefined') return;
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      textInputElRef.current?.focus();
      return;
    }

    if (shouldKeepListeningRef.current && isListeningRef.current) return;

    const existing = inputRef.current.trim();
    prefixTextRef.current = existing ? `${existing} ` : '';
    committedTranscriptRef.current = '';
    sessionFinalRef.current = '';
    clearSilenceTimer();
    shouldKeepListeningRef.current = true;
    launchRecognitionInstance();
  }, [clearSilenceTimer, launchRecognitionInstance]);

  const speakReply = useCallback(async (text, idx = null) => {
    if (idx !== null && speakingIdx === idx) {
      stopAudio();
      return;
    }
    stopAudio();
    setSpeakingIdx(idx);

    const spokenText = String(text || '')
      .replace(/<speak>([\s\S]*?)<\/speak>/gi, '$1')
      .replace(/```[\s\S]*?```/g, ' ')
      .replace(/[#*|>`_]/g, ' ')
      .trim()
      .slice(0, 1200);

    if (!spokenText) {
      setSpeakingIdx(null);
      return;
    }

    const browserFallback = () => {
      if ('speechSynthesis' in window) {
        window.speechSynthesis.cancel();
        const utter = new SpeechSynthesisUtterance(spokenText);
        utter.onend = () => {
          setSpeakingIdx(null);
          if (isLiveVoiceModeRef.current && !isPlivoCallActive()) startListening();
        };
        utter.onerror = () => setSpeakingIdx(null);
        window.speechSynthesis.speak(utter);
      } else {
        setSpeakingIdx(null);
      }
    };

    try {
      const res = await fetch('/api/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: spokenText, voice: 'alloy' })
      });
      if (!res.ok) throw new Error('TTS failed');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const audio = new Audio(url);
      audioRef.current = audio;
      audio.onended = () => {
        setSpeakingIdx(null);
        URL.revokeObjectURL(url);
        if (isLiveVoiceModeRef.current && !isPlivoCallActive()) startListening();
      };
      await audio.play().catch(browserFallback);
    } catch (_) {
      browserFallback();
    }
  }, [speakingIdx, stopAudio, startListening]);

  const triggerSoftphoneCall = useCallback((phone, mode = 'dial') => {
    stopListening();
    stopAudio();
    if (typeof window === 'undefined') return;
    if (mode === 'open') {
      window.dispatchEvent(new CustomEvent('open-softphone', {
        detail: phone ? { number: String(phone) } : {}
      }));
      return;
    }
    if (!phone) return;
    window.dispatchEvent(new CustomEvent('crm:make-call', {
      detail: { number: String(phone) }
    }));
  }, [stopListening, stopAudio]);

  const submitCommand = useCallback(async (rawText) => {
    const text = String(rawText ?? inputRef.current ?? '').trim();
    if (!text || isLoadingRef.current) return;

    stopListening();
    prefixTextRef.current = '';
    committedTranscriptRef.current = '';
    sessionFinalRef.current = '';
    setInput('');
    inputRef.current = '';

    const userMsg = { role: 'user', content: text, timestamp: new Date().toISOString() };
    const nextHistory = [...quickMessagesRef.current, userMsg];
    setQuickMessages(nextHistory);
    setIsLoading(true);
    isLoadingRef.current = true;

    try {
      const apiMessages = nextHistory.map(m => ({
        role: m.role === 'ai' ? 'assistant' : 'user',
        content: m.content
      }));

      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: apiMessages,
          userId: userId || 'guest',
          selectedAiModel: selectedModel,
          company: userCompany || null,
          tenantId: tenantId || null
        })
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || `API Error (${res.status})`);
      }

      const actions = Array.isArray(data.clientActions) ? data.clientActions : [];
      const aiMsg = {
        role: 'ai',
        content: data.content || 'Done.',
        clientActions: actions,
        timestamp: new Date().toISOString()
      };
      const finalMsgs = [...nextHistory, aiMsg];
      setQuickMessages(finalMsgs);

      let didStartCall = false;
      for (const action of actions) {
        if (action?.type === 'crm_softphone_call' && action.phoneNumber) {
          didStartCall = true;
          triggerSoftphoneCall(action.phoneNumber, 'dial');
        } else if (action?.type === 'crm_softphone_open') {
          triggerSoftphoneCall(action.phoneNumber || '', 'open');
        }
      }

      if (!didStartCall && isLiveVoiceModeRef.current && !isPlivoCallActive()) {
        speakReply(aiMsg.content, finalMsgs.length - 1);
      }
    } catch (err) {
      setQuickMessages(prev => [
        ...prev,
        { role: 'ai', content: `Error: ${err.message}`, timestamp: new Date().toISOString() }
      ]);
    } finally {
      setIsLoading(false);
      isLoadingRef.current = false;
    }
  }, [userId, selectedModel, userCompany, tenantId, stopListening, speakReply, triggerSoftphoneCall]);

  useEffect(() => {
    submitCommandRef.current = submitCommand;
  }, [submitCommand]);

  const applyQuickPrefix = useCallback((prefix) => {
    clearSilenceTimer();
    setInput(prefix);
    inputRef.current = prefix;
    prefixTextRef.current = prefix;
    committedTranscriptRef.current = '';
    sessionFinalRef.current = '';
    if (isListeningRef.current && recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch (_) {}
    }
    setTimeout(() => textInputElRef.current?.focus(), 20);
  }, [clearSilenceTimer]);

  const closePopover = useCallback(() => {
    setIsOpen(false);
    stopListening();
    stopAudio();
  }, [stopListening, stopAudio]);

  const openPopover = useCallback(async () => {
    updatePopoverPosition();
    setIsOpen(true);

    if (!modelLoadedRef.current) {
      modelLoadedRef.current = true;
      try {
        const res = await fetch('/api/ai/my-models', { cache: 'no-store' });
        if (res.ok) {
          const data = await res.json();
          if (Array.isArray(data.ai_models) && data.ai_models.length > 0) {
            setSelectedModel(data.ai_models[0]);
          }
        }
      } catch (_) {}
    }

    if (isPlivoCallActive()) {
      setCallPausedMic(true);
      setTimeout(() => textInputElRef.current?.focus(), 60);
    } else {
      setCallPausedMic(false);
      setTimeout(() => startListening(), 80);
    }
  }, [updatePopoverPosition, startListening]);

  const togglePopover = useCallback(() => {
    if (isOpen) {
      closePopover();
    } else {
      openPopover();
    }
  }, [isOpen, closePopover, openPopover]);

  useEffect(() => {
    if (!isOpen) return;
    updatePopoverPosition();
    window.addEventListener('resize', updatePopoverPosition);
    window.addEventListener('scroll', updatePopoverPosition, { passive: true, capture: true });
    return () => {
      window.removeEventListener('resize', updatePopoverPosition);
      window.removeEventListener('scroll', updatePopoverPosition, { capture: true });
    };
  }, [isOpen, updatePopoverPosition]);

  useEffect(() => {
    return () => {
      stopListening();
      stopAudio();
    };
  }, [stopListening, stopAudio]);

  // Global Alt + A shortcut & Escape / outside click
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.altKey && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        togglePopover();
      } else if (e.key === 'Escape' && isOpen) {
        closePopover();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, togglePopover, closePopover]);

  useEffect(() => {
    if (!isOpen) return;
    const handleOutside = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        closePopover();
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [isOpen, closePopover]);

  const handleOpenInFullChat = async () => {
    if (quickMessages.length > 0 && userId) {
      try {
        const histRes = await fetch(`/api/ai/history?userId=${encodeURIComponent(userId)}`);
        let existingSessions = [];
        if (histRes.ok) {
          const hData = await histRes.json();
          existingSessions = Array.isArray(hData.sessions) ? hData.sessions : [];
        }
        const firstUser = quickMessages.find(m => m.role === 'user')?.content || 'Quick AI Command';
        const newSession = {
          id: Date.now().toString(),
          title: firstUser.slice(0, 32) + (firstUser.length > 32 ? '...' : ''),
          messages: quickMessages
        };
        await fetch('/api/ai/history', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ userId, sessions: [newSession, ...existingSessions] })
        });
      } catch (_) {}
    }
    closePopover();
    onOpenFullAiChat?.();
  };

  const pageChip = getPageAwareSummaryChip(activeTab);

  return (
    <div ref={containerRef} className="qai-root" style={{ position: 'relative', flexShrink: 0 }}>
      <style>{`
        .qai-popover .markdown-body { font-size: 0.85rem; line-height: 1.55; color: var(--text-primary); }
        .qai-popover .markdown-body h3, .qai-popover .markdown-body h4 { font-size: 0.9rem; font-weight: 700; margin: 0.65rem 0 0.35rem 0; }
        .qai-popover .markdown-body p { margin: 0.3rem 0; }
        .qai-popover .markdown-body ul, .qai-popover .markdown-body ol { margin: 0.3rem 0 0.5rem 0; padding-left: 1.2rem; }
        .qai-table-card { margin: 0.55rem 0; border: 1px solid var(--border-light); border-radius: 10px; overflow: hidden; background: var(--bg-surface); }
        .qai-table-bar { display: flex; align-items: center; justify-content: space-between; padding: 0.35rem 0.6rem; background: var(--bg-primary); border-bottom: 1px solid var(--border-light); }
        .qai-table-scroll { max-height: 220px; overflow: auto; }
        .qai-table-scroll table { width: 100%; border-collapse: collapse; font-size: 0.76rem; }
        .qai-table-scroll th { position: sticky; top: 0; background: var(--bg-primary); padding: 0.4rem 0.55rem; text-align: left; font-weight: 700; border-bottom: 1px solid var(--border-light); white-space: nowrap; }
        .qai-table-scroll td { padding: 0.35rem 0.55rem; border-bottom: 1px solid var(--border-light); vertical-align: top; }
        .qai-mini-btn { display: inline-flex; align-items: center; gap: 0.25rem; padding: 0.2rem 0.48rem; border-radius: 6px; border: 1px solid var(--border-light); background: var(--bg-surface); color: var(--text-secondary); font-size: 0.7rem; font-weight: 600; cursor: pointer; }
        .qai-mini-btn:hover { color: var(--text-primary); border-color: var(--accent-color); }
      `}</style>

      {/* Top Bar Quick AI Voice Button */}
      <button
        ref={triggerBtnRef}
        type="button"
        onClick={togglePopover}
        className="header-icon-btn"
        data-open={isOpen ? 'true' : undefined}
        style={{
          width: '36px',
          height: '36px',
          borderRadius: '10px',
          border: isListening ? '1px solid #ef4444' : '1px solid var(--border-light)',
          backgroundColor: isListening ? '#ef4444' : (isOpen ? 'var(--nav-active-bg)' : 'var(--bg-surface)'),
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          cursor: 'pointer',
          color: isListening ? '#ffffff' : (isOpen ? 'var(--accent-color)' : 'var(--text-primary)'),
          transition: 'all 0.18s cubic-bezier(0.16, 1, 0.3, 1)',
          boxShadow: 'var(--shadow-xs)',
          position: 'relative'
        }}
        title="Quick AI Voice Command & Summary (Alt + A)"
      >
        {isListening ? <MicOff size={17} /> : <Mic size={17} />}
        <span
          style={{
            position: 'absolute',
            top: '-3px',
            right: '-3px',
            width: '14px',
            height: '14px',
            borderRadius: '50%',
            background: '#8b5cf6',
            color: '#ffffff',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            border: '2px solid var(--bg-surface)',
            pointerEvents: 'none'
          }}
        >
          <Sparkles size={8} />
        </span>
      </button>

      {/* Floating Quick AI Popover */}
      {isOpen && (
        <div
          className="qai-popover"
          style={{
            position: 'fixed',
            top: `${popoverPos.top}px`,
            right: isMobile ? '10px' : `${popoverPos.right}px`,
            left: isMobile ? '10px' : 'auto',
            width: isMobile ? 'auto' : '460px',
            maxWidth: 'calc(100vw - 20px)',
            maxHeight: `${popoverPos.maxHeight}px`,
            background: 'var(--bg-surface)',
            border: '1px solid var(--border-light)',
            borderRadius: '16px',
            boxShadow: '0 20px 50px rgba(15, 23, 42, 0.22)',
            zIndex: 9500,
            display: 'flex',
            flexDirection: 'column',
            overflow: 'hidden'
          }}
        >
          {/* Header */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '0.65rem 0.9rem',
              background: 'var(--bg-primary)',
              borderBottom: '1px solid var(--border-light)',
              gap: '0.5rem'
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', minWidth: 0 }}>
              <div style={{ width: '26px', height: '26px', borderRadius: '8px', background: '#8b5cf6', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                <Bot size={15} />
              </div>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: '0.84rem', fontWeight: 700, color: 'var(--text-primary)', lineHeight: 1.2 }}>
                  Quick AI Assistant
                </div>
                <div style={{ fontSize: '0.68rem', color: 'var(--text-secondary)' }}>
                  {isListening
                    ? (isLiveVoiceMode ? 'Voice ON... bolne ke 2.5s baad auto-send hoga' : 'Recording... pura bol kar Send (➤) dabayein')
                    : 'Assign task ya report puchhein (Alt + A)'}
                </div>
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', flexShrink: 0 }}>
              <button
                type="button"
                onClick={() => {
                  const next = !isLiveVoiceMode;
                  setIsLiveVoiceMode(next);
                  isLiveVoiceModeRef.current = next;
                  if (!next) {
                    clearSilenceTimer();
                    stopAudio();
                  }
                }}
                title={isLiveVoiceMode ? 'Voice Reply ON (Click to mute)' : 'Enable Spoken Voice Reply'}
                className="qai-mini-btn"
                style={isLiveVoiceMode ? { background: '#ef4444', color: '#fff', borderColor: '#ef4444' } : undefined}
              >
                <AudioLines size={12} />
                <span>{isLiveVoiceMode ? 'Voice ON' : 'Voice'}</span>
              </button>
              {quickMessages.length > 0 && (
                <button
                  type="button"
                  onClick={() => { stopAudio(); setQuickMessages([]); }}
                  title="Clear quick messages"
                  className="qai-mini-btn"
                >
                  <Trash2 size={12} />
                </button>
              )}
              <button
                type="button"
                onClick={handleOpenInFullChat}
                title="Open in Full AI Chat"
                className="qai-mini-btn"
              >
                <ExternalLink size={12} /> Full Chat
              </button>
              <button
                type="button"
                onClick={closePopover}
                style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-secondary)', padding: '0.15rem', display: 'flex' }}
                title="Close (Esc)"
              >
                <X size={16} />
              </button>
            </div>
          </div>

          {/* Live Call Safety Notice */}
          {callPausedMic && (
            <div style={{ padding: '0.4rem 0.85rem', background: 'rgba(245, 158, 11, 0.12)', borderBottom: '1px solid rgba(245, 158, 11, 0.25)', fontSize: '0.73rem', color: '#b45309', fontWeight: 600 }}>
              📞 Live call active — mic paused to protect your call. Type below.
            </div>
          )}

          {/* Quick Chips (Assign Task / Add Planner / Call / Page Summary) */}
          <div style={{ display: 'flex', gap: '0.4rem', padding: '0.55rem 0.8rem', borderBottom: '1px solid var(--border-light)', overflowX: 'auto', flexShrink: 0 }}>
            <button
              type="button"
              onClick={() => applyQuickPrefix('Assign delegation task to ')}
              className="qai-mini-btn"
              style={{ flexShrink: 0, padding: '0.3rem 0.6rem', fontSize: '0.74rem', color: 'var(--text-primary)' }}
            >
              ➕ Assign Task
            </button>
            <button
              type="button"
              onClick={() => applyQuickPrefix('Add to my task planner: ')}
              className="qai-mini-btn"
              style={{ flexShrink: 0, padding: '0.3rem 0.6rem', fontSize: '0.74rem', color: 'var(--text-primary)' }}
            >
              📅 Add Planner
            </button>
            <button
              type="button"
              onClick={() => applyQuickPrefix('Call ')}
              className="qai-mini-btn"
              style={{ flexShrink: 0, padding: '0.3rem 0.6rem', fontSize: '0.74rem', color: '#059669', borderColor: 'rgba(16, 185, 129, 0.35)', background: 'rgba(16, 185, 129, 0.08)' }}
            >
              📞 Call
            </button>
            <button
              type="button"
              disabled={isLoading}
              onClick={() => submitCommand(pageChip.prompt)}
              className="qai-mini-btn"
              style={{ flexShrink: 0, padding: '0.3rem 0.6rem', fontSize: '0.74rem', color: 'var(--accent-color)', borderColor: 'rgba(37, 99, 235, 0.3)', background: 'rgba(37, 99, 235, 0.06)' }}
            >
              {pageChip.label}
            </button>
          </div>

          {/* Messages Area */}
          <div style={{ maxHeight: `${Math.max(130, popoverPos.maxHeight - 175)}px`, minHeight: '110px', overflowY: 'auto', padding: '0.75rem 0.85rem', display: 'flex', flexDirection: 'column', gap: '0.75rem', flex: 1 }}>
            {quickMessages.length === 0 && !isLoading && (
              <div style={{ textAlign: 'center', padding: '1rem 0.5rem', color: 'var(--text-secondary)', fontSize: '0.8rem' }}>
                {isListening ? (
                  <div style={{ color: '#ef4444', fontWeight: 600, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.4rem' }}>
                    <span style={{ width: '8px', height: '8px', borderRadius: '50%', background: '#ef4444', display: 'inline-block' }} />
                    {isLiveVoiceMode ? 'Sun raha hoon... rukne ke 2.5s baad auto-send hoga' : 'Recording chal rahi hai... pura bol kar Send (➤) dabayein'}
                  </div>
                ) : (
                  <div>
                    Bina page chhode kisi ko <strong>task assign</strong> karein ya <strong>live summary</strong> dekhein.
                  </div>
                )}
              </div>
            )}

            {quickMessages.map((msg, idx) => (
              <div
                key={idx}
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: msg.role === 'user' ? 'flex-end' : 'flex-start'
                }}
              >
                {msg.role === 'user' ? (
                  <div style={{
                    maxWidth: '88%',
                    padding: '0.5rem 0.8rem',
                    borderRadius: '14px',
                    borderBottomRightRadius: '4px',
                    background: 'var(--bg-primary)',
                    border: '1px solid var(--border-light)',
                    fontSize: '0.84rem',
                    color: 'var(--text-primary)'
                  }}>
                    {msg.content}
                  </div>
                ) : (
                  <div style={{ width: '100%' }}>
                    <div className="markdown-body">
                      <ReactMarkdown
                        remarkPlugins={[remarkGfm]}
                        components={{
                          table: ({ children }) => <QuickPopoverTable>{children}</QuickPopoverTable>
                        }}
                      >
                        {String(msg.content || '').replace(/<speak>[\s\S]*?<\/speak>/gi, '').trim()}
                      </ReactMarkdown>
                    </div>
                    {Array.isArray(msg.clientActions) && msg.clientActions.length > 0 && (
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem', marginTop: '0.45rem' }}>
                        {msg.clientActions.map((act, aIdx) => {
                          if (act?.type === 'crm_softphone_call' && act.phoneNumber) {
                            return (
                              <button
                                key={aIdx}
                                type="button"
                                data-flat="true"
                                onClick={() => triggerSoftphoneCall(act.phoneNumber, 'dial')}
                                className="qai-mini-btn"
                                style={{
                                  background: '#059669',
                                  borderColor: '#059669',
                                  color: '#ffffff',
                                  padding: '0.28rem 0.62rem',
                                  fontSize: '0.74rem'
                                }}
                              >
                                <PhoneCall size={12} />
                                {act.contactName ? `Call ${act.contactName} (+91 ${act.phoneNumber})` : `Redial +91 ${act.phoneNumber}`}
                              </button>
                            );
                          }
                          if (act?.type === 'crm_softphone_candidates' && Array.isArray(act.candidates)) {
                            return act.candidates.map((cand, cIdx) => (
                              <button
                                key={`${aIdx}-${cIdx}`}
                                type="button"
                                data-flat="true"
                                onClick={() => triggerSoftphoneCall(cand.phone, 'dial')}
                                className="qai-mini-btn"
                                style={{
                                  background: '#059669',
                                  borderColor: '#059669',
                                  color: '#ffffff',
                                  padding: '0.28rem 0.62rem',
                                  fontSize: '0.74rem'
                                }}
                              >
                                <PhoneCall size={12} />
                                {`Call ${cand.name} (+91 ${cand.phone})`}
                              </button>
                            ));
                          }
                          return null;
                        })}
                      </div>
                    )}
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', marginTop: '0.4rem' }}>
                      <button
                        type="button"
                        data-flat="true"
                        onClick={() => speakReply(msg.content, idx)}
                        className="qai-mini-btn"
                        style={speakingIdx === idx ? { color: '#ef4444', borderColor: '#ef4444' } : undefined}
                      >
                        {speakingIdx === idx ? <Square size={10} /> : <Volume2 size={11} />}
                        {speakingIdx === idx ? 'Stop' : 'Listen'}
                      </button>
                      <button
                        type="button"
                        data-flat="true"
                        onClick={() => {
                          const clean = String(msg.content || '').replace(/<speak>[\s\S]*?<\/speak>/gi, '').replace(/```[a-zA-Z0-9_-]*\n?/g, '').trim();
                          navigator.clipboard?.writeText(clean);
                          setCopiedIdx(idx);
                          setTimeout(() => setCopiedIdx(null), 1600);
                        }}
                        className="qai-mini-btn"
                        style={copiedIdx === idx ? { color: '#10b981', borderColor: '#10b981' } : undefined}
                      >
                        {copiedIdx === idx ? <Check size={11} /> : <Copy size={11} />}
                        {copiedIdx === idx ? 'Copied' : 'Copy'}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ))}

            {isLoading && (
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', color: 'var(--text-secondary)', fontSize: '0.82rem' }}>
                <Loader2 size={14} className="spin" /> Processing...
              </div>
            )}
            <div ref={messagesEndRef} />
          </div>

          {/* Input Bar */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              submitCommand(input);
            }}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '0.35rem',
              padding: '0.55rem 0.7rem',
              borderTop: '1px solid var(--border-light)',
              background: 'var(--bg-primary)'
            }}
          >
            <input
              ref={textInputElRef}
              type="text"
              value={input}
              onChange={(e) => {
                const val = e.target.value;
                setInput(val);
                inputRef.current = val;
                if (isListeningRef.current) {
                  prefixTextRef.current = val ? `${val.trimEnd()} ` : '';
                  committedTranscriptRef.current = '';
                  sessionFinalRef.current = '';
                  clearSilenceTimer();
                  try {
                    recognitionRef.current?.stop();
                  } catch (_) {}
                }
              }}
              placeholder={isListening ? 'Recording... bolte rahein, phir Send dabayein' : 'Bolkar ya likhkar command dein...'}
              style={{
                flex: 1,
                border: '1px solid var(--border-light)',
                borderRadius: '20px',
                padding: '0.45rem 0.85rem',
                fontSize: '0.84rem',
                background: 'var(--bg-surface)',
                color: 'var(--text-primary)',
                outline: 'none'
              }}
            />
            <button
              type="button"
              onClick={() => (isListening ? stopListening() : startListening())}
              title={isListening ? 'Stop Mic' : 'Voice Record'}
              style={{
                width: '34px',
                height: '34px',
                borderRadius: '50%',
                border: 'none',
                background: isListening ? '#ef4444' : 'var(--bg-surface)',
                color: isListening ? '#ffffff' : 'var(--text-secondary)',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0
              }}
            >
              {isListening ? <MicOff size={16} /> : <Mic size={16} />}
            </button>
            <button
              type="submit"
              disabled={!input.trim() || isLoading}
              title="Send"
              style={{
                width: '34px',
                height: '34px',
                borderRadius: '50%',
                border: 'none',
                background: !input.trim() || isLoading ? 'var(--border-light)' : '#8b5cf6',
                color: '#ffffff',
                cursor: !input.trim() || isLoading ? 'not-allowed' : 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0
              }}
            >
              <Send size={15} />
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
