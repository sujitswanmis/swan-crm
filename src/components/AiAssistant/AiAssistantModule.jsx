import MobileTableView from '@/components/common/MobileTableView';
import React, { useState, useRef, useEffect } from 'react';
import {
  Bot, Sparkles, Send, Loader2, MessageSquare, Mic, MicOff, Camera,
  Paperclip, Volume2, Square, X, AudioLines, Plus, MessageCircle,
  Menu, Settings2, Copy, Check, Pencil, AlertCircle, Trash2, RotateCcw,
  Mail, Download, Table2, Monitor, ExternalLink, Search, ArrowLeft, ChevronLeft, PhoneCall
} from 'lucide-react';
import ReactMarkdown from 'react-markdown';
import { PremiumProgressLoader } from '../PremiumProgressLoader';
import remarkGfm from 'remark-gfm';

let globalAiSessionsCache = null;
let globalAiCurrentSessionId = null;

function extractNodeText(node) {
  if (node == null || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(extractNodeText).join('');
  if (React.isValidElement(node)) return extractNodeText(node.props?.children);
  return '';
}

function parseEmailBlock(rawText = '') {
  const lines = String(rawText || '').replace(/\r\n/g, '\n').split('\n');
  let subject = '';
  let bodyStartIdx = 0;

  for (let i = 0; i < Math.min(lines.length, 4); i++) {
    const match = lines[i].match(/^\s*subject\s*:\s*(.+)$/i);
    if (match) {
      subject = match[1].trim();
      bodyStartIdx = i + 1;
      break;
    }
  }

  while (bodyStartIdx < lines.length && !lines[bodyStartIdx].trim()) {
    bodyStartIdx++;
  }
  const body = lines.slice(bodyStartIdx).join('\n').trim();
  return { subject, body: body || String(rawText || '').trim() };
}

function AiEmailCard({ rawText }) {
  const { subject, body } = parseEmailBlock(rawText);
  const [copiedType, setCopiedType] = useState(null);

  const copyVal = async (val, type) => {
    try {
      await navigator.clipboard.writeText(val);
      setCopiedType(type);
      setTimeout(() => setCopiedType(null), 1800);
    } catch (_) {}
  };

  const fullMail = subject ? `Subject: ${subject}\n\n${body}` : body;
  const mailtoHref = `mailto:?subject=${encodeURIComponent(subject || '')}&body=${encodeURIComponent(body || '')}`;

  return (
    <div className="swan-ai-card swan-ai-email-card">
      <div className="swan-ai-card-header">
        <div className="swan-ai-card-title">
          <Mail size={15} color="#2563eb" />
          <span>Ready Email Draft</span>
        </div>
        <div className="swan-ai-card-actions">
          <button type="button" data-flat="true" onClick={() => copyVal(body, 'body')} className="swan-ai-mini-btn">
            {copiedType === 'body' ? <Check size={13} color="#10b981" /> : <Copy size={13} />}
            {copiedType === 'body' ? 'Copied' : 'Copy Body'}
          </button>
          <button type="button" data-flat="true" onClick={() => copyVal(fullMail, 'full')} className="swan-ai-mini-btn swan-ai-mini-btn-primary">
            {copiedType === 'full' ? <Check size={13} /> : <Copy size={13} />}
            {copiedType === 'full' ? 'Copied Mail' : 'Copy Full Mail'}
          </button>
          <a href={mailtoHref} className="swan-ai-mini-btn" style={{ textDecoration: 'none' }} title="Open in Email App">
            <ExternalLink size={13} /> Open Mail
          </a>
        </div>
      </div>

      {subject && (
        <div className="swan-ai-email-subject">
          <span className="swan-ai-email-label">Subject:</span>
          <span style={{ flex: 1, fontWeight: 600, color: 'var(--text-primary)' }}>{subject}</span>
          <button type="button" data-flat="true" onClick={() => copyVal(subject, 'subject')} className="swan-ai-mini-btn">
            {copiedType === 'subject' ? <Check size={12} color="#10b981" /> : <Copy size={12} />}
            {copiedType === 'subject' ? 'Copied' : 'Copy Subject'}
          </button>
        </div>
      )}

      <div className="swan-ai-card-body">{body}</div>
    </div>
  );
}

function AiTemplateCard({ rawText, label = 'Message Template' }) {
  const cleanText = String(rawText || '').trim();
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(cleanText);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch (_) {}
  };

  return (
    <div className="swan-ai-card swan-ai-template-card">
      <div className="swan-ai-card-header">
        <div className="swan-ai-card-title">
          <MessageCircle size={15} color="#059669" />
          <span>{label}</span>
          <span className="swan-ai-badge">{cleanText.length} chars</span>
        </div>
        <div className="swan-ai-card-actions">
          <button type="button" data-flat="true" onClick={handleCopy} className="swan-ai-mini-btn swan-ai-mini-btn-green">
            {copied ? <Check size={13} /> : <Copy size={13} />}
            {copied ? 'Copied Message!' : 'Copy Message'}
          </button>
        </div>
      </div>
      <div className="swan-ai-card-body">{cleanText}</div>
    </div>
  );
}

function AiCodeCard({ rawText, language }) {
  const cleanText = String(rawText || '').replace(/\n$/, '');
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(cleanText);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch (_) {}
  };

  return (
    <div className="swan-ai-card">
      <div className="swan-ai-card-header">
        <div className="swan-ai-card-title">
          <span style={{ textTransform: 'uppercase', fontSize: '0.72rem', letterSpacing: '0.04em' }}>{language || 'Snippet'}</span>
        </div>
        <button type="button" data-flat="true" onClick={handleCopy} className="swan-ai-mini-btn">
          {copied ? <Check size={13} color="#10b981" /> : <Copy size={13} />}
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
      <pre style={{ margin: 0, padding: '0.85rem 1rem', maxWidth: '100%', overflowX: 'auto', WebkitOverflowScrolling: 'touch', fontSize: '0.84rem', lineHeight: 1.5 }}>
        {cleanText}
      </pre>
    </div>
  );
}

function AiInteractiveTable({ children }) {
  const wrapperRef = useRef(null);
  const [rowCount, setRowCount] = useState(0);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const tbl = wrapperRef.current?.querySelector('table');
    if (tbl) {
      const bodyRows = tbl.querySelectorAll('tbody tr').length;
      setRowCount(bodyRows || Math.max(0, tbl.querySelectorAll('tr').length - 1));
    }
  }, [children]);

  const handleCopyTable = async () => {
    const tbl = wrapperRef.current?.querySelector('table');
    if (!tbl) return;
    const rows = Array.from(tbl.querySelectorAll('tr'));
    const tsv = rows
      .map(tr => Array.from(tr.querySelectorAll('th, td')).map(c => (c.innerText || '').replace(/\s+/g, ' ').trim()).join('\t'))
      .join('\n');
    try {
      if (typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
        const htmlBlob = new Blob([tbl.outerHTML], { type: 'text/html' });
        const textBlob = new Blob([tsv], { type: 'text/plain' });
        await navigator.clipboard.write([new ClipboardItem({ 'text/html': htmlBlob, 'text/plain': textBlob })]);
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
    const rows = Array.from(tbl.querySelectorAll('tr'));
    const csv = rows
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
    a.download = `swan-ai-report-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div ref={wrapperRef} className="swan-ai-table-card">
      <div className="swan-ai-table-toolbar">
        <div className="swan-ai-card-title">
          <Table2 size={15} color="var(--accent-color)" />
          <span>Data Table</span>
          {rowCount > 0 && <span className="swan-ai-badge">{rowCount} rows</span>}
        </div>
        <div className="swan-ai-card-actions">
          <button type="button" data-flat="true" onClick={handleCopyTable} className="swan-ai-mini-btn">
            {copied ? <Check size={13} color="#10b981" /> : <Copy size={13} />}
            {copied ? 'Copied Table' : 'Copy Table'}
          </button>
          <button type="button" data-flat="true" onClick={handleExportCsv} className="swan-ai-mini-btn">
            <Download size={13} /> Export CSV
          </button>
        </div>
      </div>
      <div className="ai-table-scroll">
        <MobileTableView id="AiAssistant/AiAssistantModule-1">
          <table>{children}</table>
        </MobileTableView>
      </div>
    </div>
  );
}

const IST_DATE_FMT = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Kolkata',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit'
});

function getSessionActivityDate(session) {
  const msgs = Array.isArray(session?.messages) ? session.messages : [];
  for (let i = msgs.length - 1; i >= 0; i--) {
    if (msgs[i]?.timestamp) {
      const d = new Date(msgs[i].timestamp);
      if (!Number.isNaN(d.getTime())) return d;
    }
  }
  if (/^\d{12,14}$/.test(String(session?.id || ''))) {
    const d = new Date(Number(session.id));
    if (!Number.isNaN(d.getTime())) return d;
  }
  return null;
}

function groupSessionsByIstDate(activeSessions) {
  const now = new Date();
  const todayKey = IST_DATE_FMT.format(now);
  const yesterdayKey = IST_DATE_FMT.format(new Date(now.getTime() - 86400000));
  const sevenDaysAgoMs = now.getTime() - 7 * 86400000;

  const buckets = {
    Today: [],
    Yesterday: [],
    'Previous 7 Days': [],
    Older: []
  };

  activeSessions.forEach((s) => {
    const d = getSessionActivityDate(s);
    if (!d) {
      if (activeSessions.length <= 1) buckets.Today.push(s);
      else buckets.Older.push(s);
      return;
    }
    const dKey = IST_DATE_FMT.format(d);
    if (dKey === todayKey) buckets.Today.push(s);
    else if (dKey === yesterdayKey) buckets.Yesterday.push(s);
    else if (d.getTime() >= sevenDaysAgoMs) buckets['Previous 7 Days'].push(s);
    else buckets.Older.push(s);
  });

  return ['Today', 'Yesterday', 'Previous 7 Days', 'Older']
    .filter((label) => buckets[label].length > 0)
    .map((label) => ({ label, items: buckets[label] }));
}

export default function AiAssistantModule({ userRole, userId, lastScreenCapture, userCompany, tenantId }) {
  // Session State with instant memory cache
  const [sessions, setSessions] = useState(() => globalAiSessionsCache || [
    { id: '1', title: 'Welcome Chat', messages: [{ role: 'ai', content: 'Hello! I am AI Chatbot. How can I assist you with your tasks today?' }] }
  ]);
  const [currentSessionId, setCurrentSessionId] = useState(() => globalAiCurrentSessionId || (globalAiSessionsCache?.[0]?.id || '1'));
  const [isSidebarOpen, setIsSidebarOpen] = useState(true);
  const [isMobile, setIsMobile] = useState(false);

  useEffect(() => {
    const checkMobile = () => {
      const mobile = window.innerWidth <= 768;
      setIsMobile(mobile);
      if (mobile) {
        setIsSidebarOpen(false);
      }
    };
    checkMobile();
    window.addEventListener('resize', checkMobile);
    return () => window.removeEventListener('resize', checkMobile);
  }, []);
  const [isHistoryLoaded, setIsHistoryLoaded] = useState(() => Boolean(globalAiSessionsCache));
  const [showTrash, setShowTrash] = useState(false);
  const [renamingSessionId, setRenamingSessionId] = useState(null);
  const [newTitle, setNewTitle] = useState('');
  const [historySearch, setHistorySearch] = useState('');

  // Input & Tool State
  const [prompt, setPrompt] = useState('');
  const [isTyping, setIsTyping] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [isVoiceSession, setIsVoiceSession] = useState(false);
  const [selectedVoice, setSelectedVoice] = useState('alloy');
  const [attachments, setAttachments] = useState([]);
  const [copiedIndex, setCopiedIndex] = useState(null);
  const [speakingIndex, setSpeakingIndex] = useState(null);
  const [showScreenshotMenu, setShowScreenshotMenu] = useState(false);
  const [isCapturingWindow, setIsCapturingWindow] = useState(false);
  const [fullScreenImage, setFullScreenImage] = useState(null);
  const [zoomLevel, setZoomLevel] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [isDraggingImage, setIsDraggingImage] = useState(false);
  const [editingIndex, setEditingIndex] = useState(null);
  const [editPrompt, setEditPrompt] = useState('');
  const [errorPopup, setErrorPopup] = useState(null);
  
  const [assignedModels, setAssignedModels] = useState(["gpt-4o-mini"]);
  const [selectedAiModel, setSelectedAiModel] = useState("gpt-4o-mini");
  
  const fileInputRef = useRef(null);
  const screenshotMenuRef = useRef(null);
  const textareaRef = useRef(null);
  const recognitionRef = useRef(null);
  const promptRef = useRef(''); 
  const isVoiceSessionRef = useRef(false);
  const isTypingRef = useRef(false);
  const messagesEndRef = useRef(null);
  const messagesContainerRef = useRef(null);
  const isActuallyListeningRef = useRef(false);
  const shouldKeepListeningRef = useRef(false);
  const prefixBeforeMicRef = useRef('');
  const committedTranscriptRef = useRef('');
  const sessionFinalRef = useRef('');
  const voiceSilenceTimerRef = useRef(null);
  const handleAutoSubmitRef = useRef(null);
  const dragStart = useRef({ x: 0, y: 0 });

  useEffect(() => {
    if (!showScreenshotMenu) return;
    const handleOutsideClick = (e) => {
      if (screenshotMenuRef.current && !screenshotMenuRef.current.contains(e.target)) {
        setShowScreenshotMenu(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, [showScreenshotMenu]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 150)}px`;
    el.style.overflowY = el.scrollHeight > 150 ? 'auto' : 'hidden';
  }, [prompt]);

  // Current session messages
  const currentSession = sessions.find(s => s.id === currentSessionId) || sessions[0];
  const messages = currentSession?.messages || [];

  // Load History from Database
  const loadSessions = async () => {
    try {
      const response = await fetch(`/api/ai/history?userId=${userId || 'guest'}`);
      if (!response.ok) throw new Error('Failed to fetch history');
      const data = await response.json();
      
      let loadedSessions = data.sessions || [];
      const now = Date.now();
      const thirtyDaysMs = 30 * 24 * 60 * 60 * 1000;
      let needsSave = false;

      // Auto-delete chats older than 30 days in the Trash
      loadedSessions = loadedSessions.filter(s => {
        if (s.isDeleted && s.deletedAt) {
          if (now - new Date(s.deletedAt).getTime() > thirtyDaysMs) {
            needsSave = true;
            return false;
          }
        }
        return true;
      });
      
      if (loadedSessions.length > 0) {
        setSessions(loadedSessions);
        globalAiSessionsCache = loadedSessions;
        const firstActive = loadedSessions.find(s => !s.isDeleted);
        const activeId = firstActive ? firstActive.id : null;
        setCurrentSessionId(activeId);
        globalAiCurrentSessionId = activeId;
      } else {
        // Only create a new session if we successfully fetched and there are no sessions
        const newId = Date.now().toString();
        const newSession = { id: newId, title: 'Welcome Chat', messages: [{ role: 'ai', content: 'Hello! I am New Swan AI. How can I assist you with your tasks today?' }] };
        setSessions([newSession]);
        globalAiSessionsCache = [newSession];
        setCurrentSessionId(newId);
        globalAiCurrentSessionId = newId;
      }

      if (needsSave && loadedSessions.length > 0) {
        saveSessions(loadedSessions);
      }

      setIsHistoryLoaded(true);
    } catch (error) {
      console.error('Error loading history:', error);
      setIsHistoryLoaded(true);
    }
  };

  // Save History to Database
  const saveSessions = async (newSessions) => {
    setSessions(newSessions);
    globalAiSessionsCache = newSessions;
    try {
      await fetch('/api/ai/history', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: userId || 'guest', sessions: newSessions })
      });
    } catch (error) {
      console.error('Error saving history:', error);
    }
  };

  const fetchMyModels = async () => {
    try {
      const res = await fetch('/api/ai/my-models', { cache: 'no-store' });
      let models = ['gpt-4o-mini'];
      if (res.ok) {
        const data = await res.json();
        if (data.ai_models && data.ai_models.length > 0) {
          models = data.ai_models;
        }
      }

      // Also enrich with workspace AI config models
      try {
        const { getTenantAiConfig } = await import('@/app/actions/aiConfig');
        const cfg = await getTenantAiConfig(tenantId || userCompany);
        if (cfg.success && cfg.config) {
          const extraModels = [];
          if (cfg.config.openai?.is_available || cfg.config.openai?.is_configured) {
            extraModels.push(cfg.config.openai.default_model || 'gpt-4o-mini');
          }
          if (cfg.config.gemini?.is_available || cfg.config.gemini?.is_configured) {
            extraModels.push(cfg.config.gemini.default_model || 'gemini-2.0-flash');
          }
          if (cfg.config.claude?.is_available || cfg.config.claude?.is_configured) {
            extraModels.push(cfg.config.claude.default_model || 'claude-3-5-sonnet');
          }
          if (extraModels.length > 0) {
            models = Array.from(new Set([...models, ...extraModels]));
          }
          const activePref = cfg.config.active_provider;
          const activeDef = cfg.config[activePref]?.default_model;
          if (activeDef && models.includes(activeDef)) {
            models = [activeDef, ...models.filter(m => m !== activeDef)];
          }
        }
      } catch (_) {}

      setAssignedModels(models);
      setSelectedAiModel(models[0] || 'gpt-4o-mini');
    } catch (e) {
      console.error('Error fetching my models:', e);
    }
  };

  useEffect(() => {
    loadSessions();
    fetchMyModels();
  }, [userId]);

  const copyToClipboard = (text, index) => {
    navigator.clipboard.writeText(text);
    setCopiedIndex(index);
    setTimeout(() => setCopiedIndex(null), 2000);
  };

  const openFullScreen = (url) => {
    setFullScreenImage(url);
    setZoomLevel(1);
    setPan({ x: 0, y: 0 });
  };

  const createNewSession = () => {
    setShowTrash(false);
    setHistorySearch('');
    const newId = Date.now().toString();
    const newSession = {
      id: newId,
      title: 'New Chat',
      messages: [{ role: 'ai', content: 'How can I help you today?', timestamp: new Date().toISOString() }]
    };
    saveSessions([newSession, ...sessions]);
    setCurrentSessionId(newId);
  };

  const saveTitle = (id) => {
    if (newTitle.trim()) {
      const updatedSessions = sessions.map(s => s.id === id ? { ...s, title: newTitle.trim() } : s);
      saveSessions(updatedSessions);
    }
    setRenamingSessionId(null);
  };

  const softDeleteSession = (e, id) => {
    e.stopPropagation();
    const updatedSessions = sessions.map(s => s.id === id ? { ...s, isDeleted: true, deletedAt: new Date().toISOString() } : s);
    saveSessions(updatedSessions);
    if (currentSessionId === id) {
      const nextActive = updatedSessions.find(s => !s.isDeleted);
      setCurrentSessionId(nextActive ? nextActive.id : null);
    }
  };

  const restoreSession = (e, id) => {
    e.stopPropagation();
    const updatedSessions = sessions.map(s => s.id === id ? { ...s, isDeleted: false, deletedAt: null } : s);
    saveSessions(updatedSessions);
  };

  const hardDeleteSession = (e, id) => {
    e.stopPropagation();
    if (!window.confirm('Are you sure you want to permanently delete this chat?')) return;
    const updatedSessions = sessions.filter(s => s.id !== id);
    saveSessions(updatedSessions);
    if (currentSessionId === id) {
      const nextActive = updatedSessions.find(s => !s.isDeleted);
      setCurrentSessionId(nextActive ? nextActive.id : null);
    }
  };

  const updateCurrentSessionMessages = (newMessages) => {
    // Generate title from first user message if it's 'New Chat'
    let title = currentSession.title;
    if (title === 'New Chat' && newMessages.length > 1) {
      const firstUserMsg = newMessages.find(m => m.role === 'user');
      if (firstUserMsg && typeof firstUserMsg.content === 'string') {
        const clean = firstUserMsg.content.replace(/\s+/g, ' ').trim();
        if (clean) {
          title = clean.length > 60 ? `${clean.slice(0, 60)}...` : clean;
        }
      }
    }

    const updatedSessions = sessions.map(s => {
      if (s.id === currentSessionId) {
        return { ...s, title, messages: newMessages };
      }
      return s;
    });
    saveSessions(updatedSessions);
  };

  const scrollToBottom = (behavior = 'smooth') => {
    if (messagesContainerRef.current) {
      messagesContainerRef.current.scrollTo({
        top: messagesContainerRef.current.scrollHeight,
        behavior
      });
    }
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages, isTyping]);

  useEffect(() => {
    // Reset any unwanted ancestor scroll on mount
    window.scrollTo(0, 0);
    const mainContent = document.querySelector('.main-content');
    if (mainContent) mainContent.scrollTop = 0;
    const pageContent = document.querySelector('.page-content');
    if (pageContent) pageContent.scrollTop = 0;
  }, []);

  useEffect(() => {
    promptRef.current = prompt;
  }, [prompt]);

  useEffect(() => {
    isVoiceSessionRef.current = isVoiceSession;
  }, [isVoiceSession]);
  
  const setTypingState = (state) => {
    setIsTyping(state);
    isTypingRef.current = state;
  };

  const clearVoiceSilenceTimer = () => {
    if (voiceSilenceTimerRef.current) {
      clearTimeout(voiceSilenceTimerRef.current);
      voiceSilenceTimerRef.current = null;
    }
  };

  // Speech Recognition Setup
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) return;

    const recognition = new SpeechRecognition();
    recognition.continuous = true;
    recognition.interimResults = true;

    recognition.onstart = () => {
      isActuallyListeningRef.current = true;
      sessionFinalRef.current = '';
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

      const combined = prefixBeforeMicRef.current
        ? (spoken ? `${prefixBeforeMicRef.current}${spoken}` : prefixBeforeMicRef.current)
        : spoken;

      setPrompt(combined);
      promptRef.current = combined;

      // Only Live Voice Mode auto-submits after 2.5s of complete silence.
      clearVoiceSilenceTimer();
      if (isVoiceSessionRef.current && spoken) {
        voiceSilenceTimerRef.current = setTimeout(() => {
          if (isVoiceSessionRef.current && !isTypingRef.current && promptRef.current.trim()) {
            shouldKeepListeningRef.current = false;
            try {
              recognition.stop();
            } catch (_) {}
            handleAutoSubmitRef.current?.(promptRef.current.trim());
          }
        }, 2500);
      }
    };

    recognition.onerror = (e) => {
      console.log('Speech Error:', e.error);
      if (['not-allowed', 'service-not-allowed', 'audio-capture'].includes(e?.error)) {
        shouldKeepListeningRef.current = false;
        isActuallyListeningRef.current = false;
        setIsListening(false);
        clearVoiceSilenceTimer();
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

      if (shouldKeepListeningRef.current && !isTypingRef.current) {
        setTimeout(() => {
          if (!shouldKeepListeningRef.current || isTypingRef.current) {
            isActuallyListeningRef.current = false;
            setIsListening(false);
            return;
          }
          try {
            isActuallyListeningRef.current = true;
            recognition.start();
            setIsListening(true);
          } catch (_) {
            isActuallyListeningRef.current = false;
            setIsListening(false);
          }
        }, 50);
      } else {
        isActuallyListeningRef.current = false;
        setIsListening(false);
      }
    };

    recognitionRef.current = recognition;

    return () => {
      shouldKeepListeningRef.current = false;
      clearVoiceSilenceTimer();
      try {
        recognition.stop();
      } catch (_) {}
      isActuallyListeningRef.current = false;
    };
  }, []);

  const toggleVoiceSession = () => {
    if (!isVoiceSession) {
      setIsVoiceSession(true);
      isVoiceSessionRef.current = true;
      toggleListening(true);
    } else {
      setIsVoiceSession(false);
      isVoiceSessionRef.current = false;
      clearVoiceSilenceTimer();
      if (isListening || shouldKeepListeningRef.current) toggleListening(false);
      stopSpeaking();
    }
  };

  const toggleListening = (forceState = null) => {
    if (!recognitionRef.current) {
      alert("Voice recognition is not supported in this browser.");
      return;
    }
    const shouldListen = forceState !== null ? forceState : !isListening;

    if (!shouldListen) {
      shouldKeepListeningRef.current = false;
      clearVoiceSilenceTimer();
      if (isActuallyListeningRef.current) {
        try { recognitionRef.current.stop(); } catch (e) {}
      }
      setIsListening(false);
      isActuallyListeningRef.current = false;
    } else {
      if (shouldKeepListeningRef.current && isActuallyListeningRef.current) return;
      const existing = promptRef.current.trim();
      prefixBeforeMicRef.current = existing ? `${existing} ` : '';
      committedTranscriptRef.current = '';
      sessionFinalRef.current = '';
      clearVoiceSilenceTimer();
      shouldKeepListeningRef.current = true;

      try {
        isActuallyListeningRef.current = true;
        recognitionRef.current.start();
        setIsListening(true);
      } catch (err) {
        isActuallyListeningRef.current = false;
        if (err.name === 'NotAllowedError') {
          alert("Please allow microphone permissions in your browser's address bar to use Voice features.");
          shouldKeepListeningRef.current = false;
          setIsVoiceSession(false);
          isVoiceSessionRef.current = false;
          setIsListening(false);
        } else if (err.name === 'InvalidStateError') {
          // It's already listening, ignore silently so Next.js doesn't show a red error overlay
          isActuallyListeningRef.current = true;
          setIsListening(true);
        } else {
          shouldKeepListeningRef.current = false;
          console.warn("Microphone start warning:", err);
        }
      }
    }
  };

  const audioRef = useRef(null);

  const stopSpeaking = () => {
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
    setSpeakingIndex(null);
  };

  const speak = async (text, msgIndex = null) => {
    if (msgIndex !== null && speakingIndex === msgIndex) {
      stopSpeaking();
      return;
    }

    stopSpeaking();
    setSpeakingIndex(msgIndex);

    // Extract spoken text from <speak> tags if present
    let spokenText = String(text || '');
    const speakMatch = spokenText.match(/<speak>([\s\S]*?)<\/speak>/i);
    if (speakMatch) {
      spokenText = speakMatch[1].trim();
    }

    const playBrowserFallback = () => {
      if ('speechSynthesis' in window) {
        window.speechSynthesis.cancel();
        const utterance = new SpeechSynthesisUtterance(spokenText);
        utterance.onend = () => {
          setSpeakingIndex(null);
          if (isVoiceSessionRef.current) toggleListening(true);
        };
        utterance.onerror = () => setSpeakingIndex(null);
        window.speechSynthesis.speak(utterance);
      } else {
        setSpeakingIndex(null);
        if (isVoiceSessionRef.current) toggleListening(true);
      }
    };

    try {
      const response = await fetch('/api/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: spokenText, voice: selectedVoice })
      });

      if (!response.ok) throw new Error('TTS Failed');

      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const audio = new Audio(url);
      audioRef.current = audio;

      audio.onended = () => {
        setSpeakingIndex(null);
        if (isVoiceSessionRef.current) toggleListening(true);
        URL.revokeObjectURL(url);
      };

      const playPromise = audio.play();
      if (playPromise !== undefined) {
        playPromise.catch((error) => {
          console.error('Audio autoplay blocked or failed:', error);
          playBrowserFallback();
        });
      }
    } catch (err) {
      console.error('Error playing TTS:', err);
      playBrowserFallback();
    }
  };

  const compressImage = (base64Str) => {
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        let width = img.width;
        let height = img.height;
        const MAX = 1440;
        if (width > MAX || height > MAX) {
          if (width > height) {
            height = Math.round((height * MAX) / width);
            width = MAX;
          } else {
            width = Math.round((width * MAX) / height);
            height = MAX;
          }
        }
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', 0.75));
      };
      img.src = base64Str;
    });
  };

  const handleFileUpload = (e) => {
    const file = e.target.files[0];
    if (!file) return;

    const reader = new FileReader();
    if (file.type.startsWith('image/')) {
      reader.onload = async (event) => {
        const compressedBase64 = await compressImage(event.target.result);
        setAttachments(prev => [...prev, { type: 'image', url: compressedBase64, name: file.name }]);
      };
      reader.readAsDataURL(file);
    } else {
      reader.onload = (event) => {
        let content = event.target.result || '';
        if (typeof content === 'string') {
          // Clean unprintable binary null characters for docx/pdf/xlsx text parsing
          content = content.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F-\x9F]/g, ' ');
        }
        setAttachments(prev => [...prev, { type: 'document', content, name: file.name }]);
      };
      reader.readAsText(file);
    }
    e.target.value = '';
  };

  const handleDrop = async (e) => {
    e.preventDefault();
    setIsDragging(false);
    if (!e.dataTransfer.files || e.dataTransfer.files.length === 0) return;
    
    Array.from(e.dataTransfer.files).forEach(file => {
      const reader = new FileReader();
      if (file.type.startsWith('image/')) {
        reader.onload = async (event) => {
          const compressedBase64 = await compressImage(event.target.result);
          setAttachments(prev => [...prev, { type: 'image', url: compressedBase64, name: file.name }]);
        };
        reader.readAsDataURL(file);
      } else {
        reader.onload = (event) => {
          let content = event.target.result || '';
          if (typeof content === 'string') {
            content = content.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F-\x9F]/g, ' ');
          }
          setAttachments(prev => [...prev, { type: 'document', content, name: file.name }]);
        };
        reader.readAsText(file);
      }
    });
  };

  const handleDragOver = (e) => {
    e.preventDefault();
    setIsDragging(true);
  };

  const handleDragLeave = (e) => {
    e.preventDefault();
    setIsDragging(false);
  };

  const attachPreviousScreen = () => {
    if (!lastScreenCapture) return;
    setAttachments(prev => [...prev, { type: 'image', url: lastScreenCapture, name: 'Previous CRM Screen.jpg' }]);
    setShowScreenshotMenu(false);
  };

  const captureWindowsScreen = async () => {
    setShowScreenshotMenu(false);
    if (!navigator.mediaDevices?.getDisplayMedia) {
      fileInputRef.current?.click();
      return;
    }

    setIsCapturingWindow(true);
    let stream = null;
    try {
      stream = await navigator.mediaDevices.getDisplayMedia({
        video: { cursor: 'always' },
        audio: false
      });

      const video = document.createElement('video');
      video.srcObject = stream;
      video.muted = true;
      await video.play();

      await new Promise(resolve => setTimeout(resolve, 140));

      const rawW = video.videoWidth || 1280;
      const rawH = video.videoHeight || 720;
      const MAX = 1600;
      let width = rawW;
      let height = rawH;
      if (width > MAX || height > MAX) {
        if (width > height) {
          height = Math.round((height * MAX) / width);
          width = MAX;
        } else {
          width = Math.round((width * MAX) / height);
          height = MAX;
        }
      }

      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(video, 0, 0, width, height);
      const dataUrl = canvas.toDataURL('image/jpeg', 0.78);

      setAttachments(prev => [...prev, { type: 'image', url: dataUrl, name: 'Windows Screen Capture.jpg' }]);
    } catch (err) {
      if (err?.name !== 'NotAllowedError' && err?.name !== 'AbortError') {
        console.warn('Window screen capture error:', err);
      }
    } finally {
      if (stream) {
        stream.getTracks().forEach(t => t.stop());
      }
      setIsCapturingWindow(false);
    }
  };

  const takeScreenshot = async () => {
    if (lastScreenCapture) {
      setShowScreenshotMenu(prev => !prev);
    } else {
      await captureWindowsScreen();
    }
  };

  const handlePaste = async (e) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (const item of Array.from(items)) {
      if (item.type && item.type.startsWith('image/')) {
        e.preventDefault();
        const file = item.getAsFile();
        if (!file) continue;
        const reader = new FileReader();
        reader.onload = async (ev) => {
          const compressed = await compressImage(ev.target.result);
          setAttachments(prev => [...prev, { type: 'image', url: compressed, name: 'Pasted Screenshot.jpg' }]);
        };
        reader.readAsDataURL(file);
      }
    }
  };

  const removeAttachment = (index) => {
    setAttachments(prev => prev.filter((_, i) => i !== index));
  };

  const handleAutoSubmit = async (textPrompt) => {
    const currentAttachments = [...attachments];
    await processSubmit(textPrompt, currentAttachments);
  };

  useEffect(() => {
    handleAutoSubmitRef.current = handleAutoSubmit;
  });

  const handleSubmit = async (e) => {
    e.preventDefault();
    await processSubmit(prompt, attachments);
  };

  const processSubmit = async (currentPrompt, currentAttachments) => {
    if (!currentPrompt.trim() && currentAttachments.length === 0) return;
    
    if (isListening || shouldKeepListeningRef.current) toggleListening(false);
    prefixBeforeMicRef.current = '';
    committedTranscriptRef.current = '';
    sessionFinalRef.current = '';

    let userContent = [];
    if (currentPrompt.trim()) {
      userContent.push({ type: 'text', text: currentPrompt });
    } else if (currentAttachments.length > 0) {
      userContent.push({ type: 'text', text: 'Please analyze this uploaded attachment.' });
    }

    currentAttachments.forEach(att => {
      if (att.type === 'document') {
        userContent.push({ type: 'text', text: `\n\n--- Document: ${att.name} ---\n${att.content}\n--- End Document ---\n` });
      } else if (att.type === 'image') {
        userContent.push({ type: 'image_url', image_url: { url: att.url } });
      }
    });

    const uiMessage = { 
      role: 'user', 
      content: currentPrompt || 'Uploaded an attachment',
      apiContent: userContent, 
      hasAttachments: currentAttachments.length > 0,
      attachmentsData: currentAttachments, // Store for UI rendering
      timestamp: new Date().toISOString()
    };
    
    const newMessages = [...messages, uiMessage];
    updateCurrentSessionMessages(newMessages);
    
    setPrompt('');
    promptRef.current = '';
    setAttachments([]);

    await callAI(newMessages);
  };

  const saveEdit = async (index) => {
    const msgToEdit = messages[index];
    const newText = editPrompt;
    
    // Truncate history up to the edited message
    const truncatedMessages = messages.slice(0, index);
    
    setEditingIndex(null);
    
    let userContent = [];
    if (newText.trim()) {
      userContent.push({ type: 'text', text: newText });
    } else if (msgToEdit.hasAttachments) {
      userContent.push({ type: 'text', text: 'Please analyze this uploaded attachment.' });
    }

    if (msgToEdit.hasAttachments && msgToEdit.attachmentsData) {
      msgToEdit.attachmentsData.forEach(att => {
        if (att.type === 'document') {
          userContent.push({ type: 'text', text: `\n\n--- Document: ${att.name} ---\n${att.content}\n--- End Document ---\n` });
        } else if (att.type === 'image') {
          userContent.push({ type: 'image_url', image_url: { url: att.url } });
        }
      });
    }

    const updatedUiMessage = { 
      role: 'user', 
      content: newText || 'Uploaded an attachment',
      apiContent: userContent, 
      hasAttachments: msgToEdit.hasAttachments,
      attachmentsData: msgToEdit.attachmentsData,
      timestamp: new Date().toISOString()
    };

    const newMessages = [...truncatedMessages, updatedUiMessage];
    updateCurrentSessionMessages(newMessages);

    await callAI(newMessages);
  };

  const triggerSoftphoneFromChat = (phone, mode = 'dial') => {
    if (isListening || shouldKeepListeningRef.current) toggleListening(false);
    stopSpeaking();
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
  };

  const callAI = async (newMessages) => {
    const apiMessages = newMessages.map((msg, index) => {
      return {
        role: msg.role === 'ai' ? 'assistant' : 'user',
        content: msg.apiContent || msg.content
      };
    });

    setTypingState(true);

    try {
      const response = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ 
          messages: apiMessages, 
          userId: userId || 'guest', 
          selectedAiModel,
          company: userCompany || null,
          tenantId: tenantId || null
        })
      });

      let responseData = null;
      let errorMessage = `API Error: ${response.status}`;
      
      try {
        responseData = await response.json();
        if (responseData && responseData.error) {
          errorMessage = responseData.error;
        }
      } catch (e) {
        // failed to parse json
      }

      if (!response.ok) {
        throw new Error(errorMessage);
      }

      const actions = Array.isArray(responseData?.clientActions) ? responseData.clientActions : [];
      
      updateCurrentSessionMessages([...newMessages, { 
        role: 'ai', 
        content: responseData.content,
        clientActions: actions,
        timestamp: new Date().toISOString()
      }]);

      let didStartCall = false;
      for (const action of actions) {
        if (action?.type === 'crm_softphone_call' && action.phoneNumber) {
          didStartCall = true;
          triggerSoftphoneFromChat(action.phoneNumber, 'dial');
        } else if (action?.type === 'crm_softphone_open') {
          triggerSoftphoneFromChat(action.phoneNumber || '', 'open');
        }
      }
      
      if (isVoiceSessionRef.current && !didStartCall) {
        speak(responseData.content);
      }
    } catch (error) {
      console.error(error);
      const errorMsg = `Error: ${error.message}.`;
      if (error.message.includes('Token limit exceeded')) {
        setErrorPopup(error.message);
      } else {
        updateCurrentSessionMessages([...newMessages, { role: 'ai', content: errorMsg }]);
      }
      if (isVoiceSessionRef.current) {
        speak(errorMsg);
      }
    } finally {
      setTypingState(false);
    }
  };

  const activeChatSessions = sessions.filter(s => !s.isDeleted);
  const deletedChatSessions = sessions.filter(s => s.isDeleted);
  const searchTrimmed = historySearch.trim().toLowerCase();
  const filteredSidebarSessions = (showTrash ? deletedChatSessions : activeChatSessions).filter((s) => {
    if (!searchTrimmed) return true;
    if (String(s.title || '').toLowerCase().includes(searchTrimmed)) return true;
    return Array.isArray(s.messages) && s.messages.some(m => typeof m.content === 'string' && m.content.toLowerCase().includes(searchTrimmed));
  });
  const groupedActiveSessions = !showTrash ? groupSessionsByIstDate(filteredSidebarSessions) : [];

  return (
    <div className="swan-ai-pro" style={{ display: 'flex', height: '100%', width: '100%', background: 'var(--bg-surface)', color: 'var(--text-primary)', overflow: 'hidden', position: 'relative' }}>
      <style>{`
        .swan-ai-pro .markdown-body {
          font-size: 0.94rem;
          line-height: 1.65;
          color: var(--text-primary);
        }
        .swan-ai-pro .markdown-body h1,
        .swan-ai-pro .markdown-body h2,
        .swan-ai-pro .markdown-body h3,
        .swan-ai-pro .markdown-body h4 {
          margin: 1.1rem 0 0.55rem 0;
          font-weight: 700;
          color: var(--text-primary);
          line-height: 1.35;
        }
        .swan-ai-pro .markdown-body h3 {
          font-size: 1.05rem;
          padding-bottom: 0.35rem;
          border-bottom: 1px solid var(--border-light);
        }
        .swan-ai-pro .markdown-body h4 {
          font-size: 0.96rem;
        }
        .swan-ai-pro .markdown-body p {
          margin: 0.45rem 0;
        }
        .swan-ai-pro .markdown-body ul,
        .swan-ai-pro .markdown-body ol {
          margin: 0.45rem 0 0.75rem 0;
          padding-left: 1.35rem;
        }
        .swan-ai-pro .markdown-body li {
          margin: 0.25rem 0;
        }
        .swan-ai-pro .markdown-body blockquote {
          margin: 0.75rem 0;
          padding: 0.7rem 1rem;
          border-left: 4px solid var(--accent-color, #2563eb);
          background: rgba(37, 99, 235, 0.06);
          border-radius: 0 10px 10px 0;
          font-size: 0.9rem;
        }
        .swan-ai-pro .markdown-body code:not(pre code) {
          background: var(--bg-primary);
          border: 1px solid var(--border-light);
          padding: 0.12rem 0.38rem;
          border-radius: 5px;
          font-size: 0.84em;
        }
        .swan-ai-card,
        .swan-ai-table-card {
          margin: 0.85rem 0;
          border: 1px solid var(--border-light);
          border-radius: 12px;
          background: var(--bg-surface);
          box-shadow: 0 2px 10px rgba(15, 23, 42, 0.04);
          overflow: hidden;
        }
        .swan-ai-email-card {
          border-color: rgba(37, 99, 235, 0.28);
        }
        .swan-ai-template-card {
          border-color: rgba(16, 185, 129, 0.32);
        }
        .swan-ai-card-header,
        .swan-ai-table-toolbar {
          display: flex;
          align-items: center;
          justify-content: space-between;
          flex-wrap: wrap;
          gap: 0.5rem;
          padding: 0.55rem 0.85rem;
          background: var(--bg-primary);
          border-bottom: 1px solid var(--border-light);
        }
        .swan-ai-card-title {
          display: inline-flex;
          align-items: center;
          gap: 0.45rem;
          font-size: 0.8rem;
          font-weight: 700;
          color: var(--text-primary);
        }
        .swan-ai-badge {
          font-size: 0.7rem;
          font-weight: 600;
          padding: 0.1rem 0.45rem;
          border-radius: 999px;
          background: rgba(100, 116, 139, 0.12);
          color: var(--text-secondary);
        }
        .swan-ai-card-actions {
          display: flex;
          align-items: center;
          gap: 0.4rem;
          flex-wrap: wrap;
        }
        .swan-ai-mini-btn {
          display: inline-flex;
          align-items: center;
          gap: 0.3rem;
          padding: 0.28rem 0.6rem;
          border-radius: 7px;
          border: 1px solid var(--border-light);
          background: var(--bg-surface);
          color: var(--text-primary);
          font-size: 0.74rem;
          font-weight: 600;
          cursor: pointer;
          transition: all 0.15s ease;
        }
        .swan-ai-mini-btn:hover {
          border-color: var(--accent-color, #2563eb);
        }
        .swan-ai-mini-btn-primary {
          background: #2563eb;
          border-color: #2563eb;
          color: #ffffff;
        }
        .swan-ai-mini-btn-green {
          background: #059669;
          border-color: #059669;
          color: #ffffff;
        }
        .swan-ai-email-subject {
          display: flex;
          align-items: center;
          gap: 0.5rem;
          flex-wrap: wrap;
          padding: 0.6rem 0.9rem;
          border-bottom: 1px dashed var(--border-light);
          background: rgba(37, 99, 235, 0.03);
          font-size: 0.86rem;
        }
        .swan-ai-email-label {
          font-size: 0.76rem;
          font-weight: 700;
          text-transform: uppercase;
          color: var(--text-secondary);
        }
        .swan-ai-card-body {
          padding: 0.9rem 1rem;
          white-space: pre-wrap;
          word-break: break-word;
          font-size: 0.9rem;
          line-height: 1.62;
          color: var(--text-primary);
        }
        .swan-ai-table-card .ai-table-scroll {
          max-height: 420px;
          overflow: auto;
        }
        .swan-ai-table-card table {
          width: 100%;
          border-collapse: collapse;
          font-size: 0.84rem;
          margin: 0 !important;
        }
        .swan-ai-table-card th {
          position: sticky;
          top: 0;
          z-index: 2;
          background: var(--bg-primary);
          color: var(--text-primary);
          font-weight: 700;
          text-align: left;
          padding: 0.6rem 0.75rem;
          border-bottom: 1px solid var(--border-light);
          white-space: nowrap;
        }
        .swan-ai-table-card td {
          padding: 0.52rem 0.75rem;
          border-bottom: 1px solid var(--border-light);
          vertical-align: top;
        }
        .swan-ai-table-card tbody tr:nth-child(even) {
          background: rgba(148, 163, 184, 0.05);
        }
        .swan-ai-table-card tbody tr:hover {
          background: rgba(37, 99, 235, 0.05);
        }
        .swan-ai-new-btn {
          width: 100%;
          display: flex;
          align-items: center;
          justify-content: center;
          gap: 0.45rem;
          padding: 0.62rem 0.9rem;
          background: var(--accent-color, #2563eb);
          color: #ffffff;
          border: none;
          border-radius: 10px;
          cursor: pointer;
          font-size: 0.86rem;
          font-weight: 600;
          box-shadow: 0 2px 8px rgba(37, 99, 235, 0.22);
          transition: transform 0.14s ease, filter 0.14s ease, box-shadow 0.14s ease;
        }
        .swan-ai-new-btn:hover {
          filter: brightness(1.06);
          box-shadow: 0 4px 12px rgba(37, 99, 235, 0.28);
        }
        .swan-ai-new-btn:active {
          transform: scale(0.99);
        }
        .swan-ai-search-box {
          display: flex;
          align-items: center;
          gap: 0.45rem;
          padding: 0.42rem 0.65rem;
          border-radius: 9px;
          background: var(--bg-primary);
          border: 1px solid var(--border-light);
          transition: border-color 0.15s ease, background 0.15s ease;
        }
        .swan-ai-search-box:focus-within {
          border-color: var(--accent-color, #2563eb);
          background: var(--bg-surface);
        }
        .swan-ai-group-heading {
          font-size: 0.68rem;
          font-weight: 700;
          text-transform: uppercase;
          letter-spacing: 0.055em;
          color: var(--text-secondary);
          padding: 0.65rem 0.55rem 0.28rem 0.55rem;
          user-select: none;
        }
        .swan-ai-session-row {
          position: relative;
          display: flex;
          align-items: center;
          width: 100%;
          min-width: 0;
          border-radius: 9px;
          padding-right: 0.25rem;
          transition: background 0.15s ease;
        }
        .swan-ai-session-row:hover {
          background: var(--bg-primary);
        }
        .swan-ai-session-row.is-active {
          background: var(--nav-active-bg, rgba(37, 99, 235, 0.09));
        }
        .swan-ai-session-row.is-active::before {
          content: '';
          position: absolute;
          left: 0;
          top: 7px;
          bottom: 7px;
          width: 3px;
          border-radius: 0 3px 3px 0;
          background: var(--accent-color, #2563eb);
        }
        .swan-ai-row-actions {
          display: none;
          align-items: center;
          gap: 2px;
          flex-shrink: 0;
        }
        .swan-ai-session-row:hover .swan-ai-row-actions,
        .swan-ai-session-row:focus-within .swan-ai-row-actions,
        .swan-ai-session-row.is-mobile .swan-ai-row-actions,
        .swan-ai-session-row.is-renaming .swan-ai-row-actions {
          display: flex;
        }
        .swan-ai-row-icon-btn {
          width: 26px;
          height: 26px;
          border-radius: 6px;
          border: none;
          background: transparent;
          color: var(--text-secondary);
          display: inline-flex;
          align-items: center;
          justify-content: center;
          cursor: pointer;
          transition: all 0.14s ease;
        }
        .swan-ai-row-icon-btn:hover {
          background: var(--bg-surface);
          color: var(--text-primary);
        }
        .swan-ai-row-icon-btn.danger:hover {
          color: #ef4444;
          background: rgba(239, 68, 68, 0.08);
        }
        .swan-ai-row-icon-btn.restore:hover {
          color: #10b981;
          background: rgba(16, 185, 129, 0.1);
        }
      `}</style>
      
      {/* Mobile Sidebar Overlay / Backdrop */}
      {isMobile && isSidebarOpen && (
        <div 
          onClick={() => setIsSidebarOpen(false)}
          style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', zIndex: 998, backdropFilter: 'blur(2px)' }}
        />
      )}

      {/* Sidebar - Modern 3-Zone Workspace History */}
      <div
        className="swan-ai-sidebar"
        style={{
          width: isSidebarOpen ? '284px' : '0px',
          background: 'var(--bg-surface)',
          borderRight: isSidebarOpen && !isMobile ? '1px solid var(--border-light)' : 'none',
          display: 'flex',
          flexDirection: 'column',
          position: isMobile ? 'fixed' : 'relative',
          top: 0, bottom: 0, left: 0,
          zIndex: isMobile ? 999 : 'auto',
          boxShadow: isMobile && isSidebarOpen ? '4px 0 20px rgba(0,0,0,0.15)' : 'none',
          transition: 'width 0.25s ease',
          overflow: 'hidden',
          flexShrink: 0
        }}
      >
        {/* Zone 1: Header, New Chat CTA & Search */}
        <div style={{ padding: '0.85rem 0.85rem 0.65rem 0.85rem', borderBottom: '1px solid var(--border-light)', display: 'flex', flexDirection: 'column', gap: '0.6rem', flexShrink: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 0.15rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
              <span style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--text-primary)', letterSpacing: '0.01em' }}>
                {showTrash ? 'Recycle Bin' : 'Conversations'}
              </span>
              <span style={{
                fontSize: '0.68rem',
                fontWeight: 700,
                padding: '0.08rem 0.42rem',
                borderRadius: '999px',
                background: 'var(--bg-primary)',
                border: '1px solid var(--border-light)',
                color: 'var(--text-secondary)'
              }}>
                {showTrash ? deletedChatSessions.length : activeChatSessions.length}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setIsSidebarOpen(false)}
              className="swan-ai-row-icon-btn"
              title="Collapse Sidebar"
            >
              <ChevronLeft size={16} />
            </button>
          </div>

          <button
            type="button"
            onClick={createNewSession}
            className="swan-ai-new-btn"
          >
            <Plus size={16} strokeWidth={2.4} />
            <span>New Chat</span>
          </button>

          <div className="swan-ai-search-box">
            <Search size={14} style={{ color: 'var(--text-secondary)', flexShrink: 0 }} />
            <input
              type="text"
              value={historySearch}
              onChange={(e) => setHistorySearch(e.target.value)}
              placeholder={showTrash ? 'Search recycle bin...' : 'Search chats...'}
              style={{
                flex: 1,
                minWidth: 0,
                border: 'none',
                background: 'transparent',
                outline: 'none',
                fontSize: '0.8rem',
                color: 'var(--text-primary)'
              }}
            />
            {historySearch && (
              <button
                type="button"
                onClick={() => setHistorySearch('')}
                className="swan-ai-row-icon-btn"
                style={{ width: '20px', height: '20px' }}
                title="Clear Search"
              >
                <X size={13} />
              </button>
            )}
          </div>
        </div>

        {/* Zone 2: Scrollable Grouped Chat List */}
        <div style={{ flex: 1, overflowY: 'auto', overflowX: 'hidden', padding: '0.45rem 0.65rem 0.75rem 0.65rem', display: 'flex', flexDirection: 'column', gap: '0.15rem' }}>
          {showTrash ? (
            <>
              <div style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '0.4rem',
                padding: '0.45rem 0.6rem',
                marginBottom: '0.35rem',
                borderRadius: '8px',
                background: 'rgba(245, 158, 11, 0.09)',
                border: '1px solid rgba(245, 158, 11, 0.25)',
                fontSize: '0.7rem',
                color: 'var(--text-secondary)'
              }}>
                <span>Auto-deletes after 30 days</span>
                <button
                  type="button"
                  onClick={() => setShowTrash(false)}
                  style={{ background: 'none', border: 'none', color: 'var(--accent-color)', fontWeight: 700, cursor: 'pointer', fontSize: '0.72rem', padding: 0 }}
                >
                  ← Back
                </button>
              </div>

              {filteredSidebarSessions.length === 0 ? (
                <div style={{ textAlign: 'center', color: 'var(--text-secondary)', fontSize: '0.8rem', padding: '2.25rem 0.75rem' }}>
                  <Trash2 size={24} style={{ opacity: 0.3, margin: '0 auto 0.5rem auto', display: 'block' }} />
                  {searchTrimmed ? 'No matching chats in Recycle Bin' : 'Recycle bin is empty'}
                </div>
              ) : (
                filteredSidebarSessions.map((session) => (
                  <div
                    key={session.id}
                    className={`swan-ai-session-row ${isMobile ? 'is-mobile' : ''}`}
                    style={{ opacity: 0.9 }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem', padding: '0.58rem 0.55rem', flex: 1, minWidth: 0 }}>
                      <MessageSquare size={14} style={{ flexShrink: 0, color: 'var(--text-secondary)' }} />
                      <span
                        title={session.title}
                        style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', fontSize: '0.83rem', color: 'var(--text-primary)', minWidth: 0, flex: 1 }}
                      >
                        {session.title}
                      </span>
                    </div>
                    <div className="swan-ai-row-actions" style={{ display: 'flex' }}>
                      <button
                        type="button"
                        onClick={(e) => restoreSession(e, session.id)}
                        className="swan-ai-row-icon-btn restore"
                        title="Restore Chat"
                      >
                        <RotateCcw size={13} />
                      </button>
                      <button
                        type="button"
                        onClick={(e) => hardDeleteSession(e, session.id)}
                        className="swan-ai-row-icon-btn danger"
                        title="Delete Permanently"
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </>
          ) : groupedActiveSessions.length === 0 ? (
            <div style={{ textAlign: 'center', color: 'var(--text-secondary)', fontSize: '0.8rem', padding: '2.25rem 0.75rem' }}>
              <MessageCircle size={24} style={{ opacity: 0.3, margin: '0 auto 0.5rem auto', display: 'block' }} />
              <div>No matching conversations found</div>
              {searchTrimmed && (
                <button
                  type="button"
                  onClick={() => setHistorySearch('')}
                  style={{ marginTop: '0.45rem', background: 'none', border: 'none', color: 'var(--accent-color)', fontWeight: 600, fontSize: '0.78rem', cursor: 'pointer' }}
                >
                  Clear search
                </button>
              )}
            </div>
          ) : (
            groupedActiveSessions.map((group) => (
              <div key={group.label}>
                <div className="swan-ai-group-heading">{group.label}</div>
                {group.items.map((session) => {
                  const isActive = currentSessionId === session.id;
                  const isRenaming = renamingSessionId === session.id;
                  return (
                    <div
                      key={session.id}
                      className={`swan-ai-session-row ${isActive ? 'is-active' : ''} ${isMobile ? 'is-mobile' : ''} ${isRenaming ? 'is-renaming' : ''}`}
                    >
                      <button
                        type="button"
                        title={session.title}
                        onClick={() => {
                          setCurrentSessionId(session.id);
                          if (isMobile) setIsSidebarOpen(false);
                        }}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '0.55rem',
                          padding: '0.56rem 0.45rem 0.56rem 0.65rem',
                          flex: 1,
                          minWidth: 0,
                          background: 'transparent',
                          border: 'none',
                          borderRadius: '9px',
                          cursor: 'pointer',
                          textAlign: 'left',
                          color: isActive ? 'var(--accent-color)' : 'var(--text-primary)',
                          fontWeight: isActive ? 600 : 500
                        }}
                      >
                        <MessageSquare
                          size={15}
                          style={{ flexShrink: 0, color: isActive ? 'var(--accent-color)' : 'var(--text-secondary)' }}
                        />
                        {isRenaming ? (
                          <input
                            type="text"
                            value={newTitle}
                            autoFocus
                            onClick={(e) => e.stopPropagation()}
                            onChange={(e) => setNewTitle(e.target.value)}
                            onBlur={() => saveTitle(session.id)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') saveTitle(session.id);
                              if (e.key === 'Escape') setRenamingSessionId(null);
                            }}
                            style={{
                              flex: 1,
                              minWidth: 0,
                              border: '1px solid var(--accent-color)',
                              borderRadius: '5px',
                              padding: '0.14rem 0.35rem',
                              fontSize: '0.83rem',
                              outline: 'none',
                              background: 'var(--bg-surface)',
                              color: 'var(--text-primary)'
                            }}
                          />
                        ) : (
                          <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', fontSize: '0.84rem', minWidth: 0, flex: 1 }}>
                            {session.title}
                          </span>
                        )}
                      </button>

                      {isRenaming ? (
                        <div className="swan-ai-row-actions">
                          <button
                            type="button"
                            onMouseDown={(e) => { e.preventDefault(); e.stopPropagation(); saveTitle(session.id); }}
                            className="swan-ai-row-icon-btn restore"
                            title="Save Title"
                          >
                            <Check size={14} />
                          </button>
                          <button
                            type="button"
                            onMouseDown={(e) => { e.preventDefault(); e.stopPropagation(); setRenamingSessionId(null); }}
                            className="swan-ai-row-icon-btn danger"
                            title="Cancel Rename"
                          >
                            <X size={14} />
                          </button>
                        </div>
                      ) : (
                        <div className="swan-ai-row-actions">
                          <button
                            type="button"
                            onClick={(e) => { e.stopPropagation(); setRenamingSessionId(session.id); setNewTitle(session.title); }}
                            className="swan-ai-row-icon-btn"
                            title="Rename Chat"
                          >
                            <Pencil size={13} />
                          </button>
                          <button
                            type="button"
                            onClick={(e) => softDeleteSession(e, session.id)}
                            className="swan-ai-row-icon-btn danger"
                            title="Move to Recycle Bin"
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            ))
          )}
        </div>

        {/* Zone 3: Sticky Bottom Footer Dock for Recycle Bin */}
        <div style={{ padding: '0.6rem 0.75rem', borderTop: '1px solid var(--border-light)', background: 'var(--bg-primary)', flexShrink: 0 }}>
          <button
            type="button"
            onClick={() => {
              setShowTrash(!showTrash);
              setHistorySearch('');
            }}
            style={{
              width: '100%',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '0.5rem 0.65rem',
              borderRadius: '8px',
              border: showTrash ? '1px solid var(--accent-color)' : '1px solid transparent',
              background: showTrash ? 'var(--nav-active-bg, rgba(37, 99, 235, 0.08))' : 'transparent',
              color: showTrash ? 'var(--accent-color)' : 'var(--text-secondary)',
              fontSize: '0.8rem',
              fontWeight: 600,
              cursor: 'pointer',
              transition: 'all 0.15s ease'
            }}
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem' }}>
              {showTrash ? <ArrowLeft size={14} /> : <Trash2 size={14} />}
              <span>{showTrash ? 'Back to Active Chats' : 'Recycle Bin'}</span>
            </span>
            {!showTrash && (
              <span style={{
                fontSize: '0.7rem',
                fontWeight: 700,
                padding: '0.08rem 0.45rem',
                borderRadius: '999px',
                background: 'var(--bg-surface)',
                border: '1px solid var(--border-light)',
                color: 'var(--text-secondary)'
              }}>
                {deletedChatSessions.length}
              </span>
            )}
          </button>
        </div>
      </div>

      {/* Main Chat Area */}
      <div 
        onDrop={handleDrop}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        style={{ flex: 1, display: 'flex', flexDirection: 'column', position: 'relative', height: '100%', width: '100%', minWidth: 0, background: isDragging ? '#f0fdf4' : 'transparent', transition: 'background 0.2s' }}
      >
        {!isHistoryLoaded ? (
          <PremiumProgressLoader message="Loading Chat History" active={!isHistoryLoaded} />
        ) : (
          <>
        {isDragging && (
          <div style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: 50, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'rgba(255,255,255,0.8)', border: '2px dashed #10b981', margin: '1rem', borderRadius: '1rem' }}>
            <div style={{ textAlign: 'center', color: '#10b981' }}>
              <Camera size={48} style={{ marginBottom: '1rem' }} />
              <h2>Drop files here to upload</h2>
            </div>
          </div>
        )}
        
        {/* Header */}
        <div className="ai-mobile-header" style={{ padding: '0.75rem 1rem', display: 'flex', alignItems: 'center', justifyContent: 'space-between', borderBottom: '1px solid var(--border-light)', background: 'var(--bg-surface)', flexWrap: 'wrap', gap: '0.5rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
            <button 
              onClick={() => setIsSidebarOpen(!isSidebarOpen)}
              style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-secondary)', padding: '0.25rem' }}
            >
              <Menu size={20} />
            </button>
            <h2 style={{ fontSize: '1.1rem', fontWeight: 600, margin: 0, color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <Bot size={22} color="var(--accent-color)" /> AI Chatbot
            </h2>
            {userCompany && (
              <span style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.3rem',
                padding: '0.15rem 0.55rem',
                borderRadius: '12px',
                background: 'rgba(37, 99, 235, 0.08)',
                color: 'var(--accent-color)',
                fontSize: '0.74rem',
                fontWeight: 600,
                border: '1px solid rgba(37, 99, 235, 0.2)'
              }}>
                🏢 {userCompany}
              </span>
            )}
          </div>
          
          {/* Voice Settings & Toggle */}
          <div className="ai-mobile-controls mobile-scroll-row" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
            <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
              <select 
                value={selectedVoice} 
                onChange={(e) => setSelectedVoice(e.target.value)}
                style={{ 
                  appearance: 'none', background: 'var(--bg-surface)', border: '1px solid var(--border-light)', 
                  borderRadius: '20px', padding: '0.35rem 1.75rem 0.35rem 0.75rem', fontSize: '0.75rem', 
                  color: 'var(--text-primary)', cursor: 'pointer', outline: 'none' 
                }}
              >
                <option value="alloy">Alloy (Neutral)</option>
                <option value="nova">Nova (Female)</option>
                <option value="echo">Echo (Male)</option>
                <option value="onyx">Onyx (Deep Male)</option>
                <option value="fable">Fable (Expressive)</option>
                <option value="shimmer">Shimmer (Clear Female)</option>
              </select>
              <Settings2 size={12} style={{ position: 'absolute', right: '0.6rem', pointerEvents: 'none', color: 'var(--text-secondary)' }} />
            </div>

            {assignedModels.length > 0 && (
              <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
                <select 
                  value={selectedAiModel} 
                  onChange={(e) => setSelectedAiModel(e.target.value)}
                  style={{ 
                    appearance: 'none', background: 'var(--nav-active-bg)', border: '1px solid var(--border-light)', 
                    borderRadius: '20px', padding: '0.35rem 1.75rem 0.35rem 0.75rem', fontSize: '0.75rem', 
                    color: 'var(--accent-color)', cursor: 'pointer', outline: 'none', fontWeight: 600
                  }}
                  title="Select AI Model"
                >
                  {assignedModels.map(model => (
                    <option key={model} value={model}>{model}</option>
                  ))}
                </select>
                <Bot size={12} style={{ position: 'absolute', right: '0.6rem', pointerEvents: 'none', color: 'var(--accent-color)' }} />
              </div>
            )}
          </div>
        </div>

        {/* Messages */}
        <div 
          ref={messagesContainerRef}
          style={{ flex: 1, overflowY: 'auto', padding: '1.5rem 0.75rem', paddingBottom: '140px', width: '100%', minWidth: 0 }}
        >
          <div style={{ maxWidth: '850px', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '1.35rem', width: '100%', minWidth: 0 }}>
            {messages.length === 1 && messages[0].role === 'ai' && (
               <div style={{ textAlign: 'center', padding: '2.5rem 0 1.5rem 0', color: 'var(--text-secondary)' }}>
                  <Sparkles size={44} style={{ opacity: 0.25, margin: '0 auto 0.85rem auto', color: 'var(--accent-color)' }} />
                  <h3 style={{ fontSize: '1.45rem', fontWeight: 600, color: 'var(--text-primary)', marginBottom: '0.4rem' }}>How can I help you today?</h3>
                  <p style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', marginBottom: '1.5rem' }}>
                    Connected to Leads, Orders, Complaints, Field Force, Attendance, Checklists, Delegation, Party Master & Knowledge Base
                  </p>
                  <div style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))',
                    gap: '0.6rem',
                    maxWidth: '760px',
                    margin: '0 auto',
                    textAlign: 'left'
                  }}>
                    {[
                      { label: '📊 Aaj ka Team Work Summary', prompt: 'Aaj ka team work summary aur stage breakdown batao' },
                      { label: '✅ Aaj ka Checklist & Missing Status', prompt: 'Aaj ka checklist summary aur missing checklists employee wise dikhao' },
                      { label: '🕒 Attendance, Absent & Leaves Today', prompt: 'Aaj ki attendance report, absent employees aur pending leaves batao' },
                      { label: '🚚 Order Calling & S01-S13 Pipeline', prompt: 'Aaj ki order desk calling aur order-to-delivery pipeline S01-S13 status dikhao' },
                      { label: '⚠️ Open Complaints & SLA Breaches', prompt: 'Open service complaints C01-C06 aur SLA breached tickets ki list do' },
                      { label: '🛰️ Field Force Live GPS & Tasks', prompt: 'Field Force live GPS status, travel KM aur aaj ke field tasks batao' },
                      { label: '🏢 Party Master & Dealers Summary', prompt: 'Party Master distributors, dealers summary aur end customers count batao' },
                      { label: '📋 Mere Pending Delegation & Planner Tasks', prompt: 'Mere pending delegation tasks aur aaj ka task planner schedule dikhao' }
                    ].map((chip) => (
                      <button
                        key={chip.label}
                        type="button"
                        disabled={isTyping}
                        onClick={() => processSubmit(chip.prompt, [])}
                        style={{
                          padding: '0.7rem 0.9rem',
                          borderRadius: '10px',
                          border: '1px solid var(--border-light)',
                          background: 'var(--bg-primary)',
                          color: 'var(--text-primary)',
                          fontSize: '0.82rem',
                          fontWeight: 500,
                          textAlign: 'left',
                          cursor: isTyping ? 'not-allowed' : 'pointer',
                          transition: 'border-color 0.15s ease, transform 0.15s ease'
                        }}
                      >
                        {chip.label}
                      </button>
                    ))}
                  </div>
               </div>
            )}
            
            {messages.map((msg, index) => (
              <div key={index} style={{ display: 'flex', gap: '1rem', flexDirection: msg.role === 'user' ? 'row-reverse' : 'row', width: '100%', minWidth: 0 }}>
                <div style={{ 
                  width: '32px', height: '32px', borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
                  background: msg.role === 'user' ? 'var(--accent-color)' : '#8b5cf6',
                  color: 'white',
                  marginTop: '0.25rem'
                }}>
                  {msg.role === 'user' ? <MessageSquare size={16} /> : <Bot size={18} />}
                </div>
                
                <div style={{ 
                  maxWidth: msg.role === 'ai' ? '100%' : '85%', minWidth: 0, fontSize: '0.95rem', lineHeight: '1.6', color: 'var(--text-primary)',
                  background: msg.role === 'user' ? 'var(--bg-primary)' : 'transparent',
                  border: msg.role === 'user' ? '1px solid var(--border-light)' : 'none',
                  padding: msg.role === 'user' ? '0.85rem 1.1rem' : '0.25rem 0',
                  borderRadius: msg.role === 'user' ? '1.25rem' : '0',
                  borderBottomRightRadius: msg.role === 'user' ? '0.35rem' : '1.25rem',
                  position: 'relative'
                }}>
                  {msg.role === 'ai' ? (
                    (() => {
                      let aiBodyText = msg.content.replace(/<speak>[\s\S]*?<\/speak>/gi, '').trim();
                      
                      return (
                        <div style={{ width: '100%', minWidth: 0 }}>
                          <div className="markdown-body" style={{ width: '100%', minWidth: 0, overflowX: 'hidden' }}>
                            <ReactMarkdown 
                              remarkPlugins={[remarkGfm]}
                              components={{
                                table: ({ children }) => (
                                  <AiInteractiveTable>{children}</AiInteractiveTable>
                                ),
                                pre: ({ children }) => {
                                  const childArr = React.Children.toArray(children);
                                  const codeEl = childArr.find(c => React.isValidElement(c));
                                  const className = codeEl?.props?.className || '';
                                  const langMatch = String(className).match(/language-([a-zA-Z0-9_-]+)/);
                                  const lang = (langMatch?.[1] || '').toLowerCase();
                                  const rawText = extractNodeText(codeEl ? codeEl.props?.children : children);

                                  if (lang === 'email' || lang === 'mail' || (!lang && /^\s*subject\s*:/i.test(rawText))) {
                                    return <AiEmailCard rawText={rawText} />;
                                  }
                                  if (['whatsapp', 'template', 'sms', 'message', 'script'].includes(lang)) {
                                    const labelMap = {
                                      whatsapp: 'WhatsApp Ready Message',
                                      sms: 'SMS Template',
                                      script: 'Calling / Follow-up Script',
                                      message: 'Ready Message',
                                      template: 'Reusable Message Template'
                                    };
                                    return <AiTemplateCard rawText={rawText} label={labelMap[lang] || 'Message Template'} />;
                                  }
                                  return <AiCodeCard rawText={rawText} language={lang} />;
                                }
                              }}
                            >
                              {aiBodyText}
                            </ReactMarkdown>
                          </div>
                          {Array.isArray(msg.clientActions) && msg.clientActions.length > 0 && (
                            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.45rem', marginTop: '0.6rem' }}>
                              {msg.clientActions.map((act, aIdx) => {
                                if (act?.type === 'crm_softphone_call' && act.phoneNumber) {
                                  return (
                                    <button
                                      key={aIdx}
                                      type="button"
                                      data-flat="true"
                                      onClick={() => triggerSoftphoneFromChat(act.phoneNumber, 'dial')}
                                      className="swan-ai-mini-btn swan-ai-mini-btn-green"
                                    >
                                      <PhoneCall size={13} />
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
                                      onClick={() => triggerSoftphoneFromChat(cand.phone, 'dial')}
                                      className="swan-ai-mini-btn swan-ai-mini-btn-green"
                                    >
                                      <PhoneCall size={13} />
                                      {`Call ${cand.name} (+91 ${cand.phone})`}
                                    </button>
                                  ));
                                }
                                return null;
                              })}
                            </div>
                          )}
                        </div>
                      );
                    })()
                  ) : editingIndex === index ? (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', minWidth: '220px' }}>
                      <textarea 
                        value={editPrompt} 
                        onChange={(e) => setEditPrompt(e.target.value)} 
                        style={{ width: '100%', padding: '0.5rem', borderRadius: '8px', border: '1px solid var(--border-light)', outline: 'none', resize: 'none', fontFamily: 'inherit', background: 'var(--bg-surface)', color: 'var(--text-primary)' }} 
                        rows={3} 
                      />
                      <div style={{ display: 'flex', gap: '0.5rem', justifyContent: 'flex-end' }}>
                        <button onClick={() => setEditingIndex(null)} style={{ background: 'var(--bg-primary)', color: 'var(--text-primary)', border: '1px solid var(--border-light)', padding: '0.25rem 0.75rem', borderRadius: '4px', cursor: 'pointer', fontSize: '0.8rem' }}>Cancel</button>
                        <button onClick={() => saveEdit(index)} style={{ background: '#8b5cf6', color: 'white', border: 'none', padding: '0.25rem 0.75rem', borderRadius: '4px', cursor: 'pointer', fontSize: '0.8rem' }}>Save & Resend</button>
                      </div>
                    </div>
                  ) : (
                    <div style={{ position: 'relative', paddingRight: '20px', wordBreak: 'break-word', overflowWrap: 'anywhere' }}>
                      {msg.content}
                      <button 
                        onClick={() => { setEditingIndex(index); setEditPrompt(msg.content); }}
                        style={{ position: 'absolute', right: '-5px', top: '-5px', background: 'var(--bg-surface)', border: '1px solid var(--border-light)', borderRadius: '50%', width: '24px', height: '24px', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', color: 'var(--text-secondary)', opacity: 0.8 }}
                        title="Edit Message"
                      >
                        <Pencil size={12} />
                      </button>
                    </div>
                  )}
                  
                  {msg.role !== 'ai' && msg.timestamp && (
                    <div style={{ fontSize: '0.7rem', color: 'var(--text-secondary)', marginTop: '0.5rem', textAlign: 'right' }}>
                      {new Date(msg.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </div>
                  )}
                  
                  {/* Render UI Attachments if any */}
                  {msg.hasAttachments && msg.attachmentsData && (
                    <div style={{ marginTop: '1rem', display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                      {msg.attachmentsData.map((att, i) => (
                         <div key={i} style={{ padding: '0.5rem', background: 'var(--bg-surface)', border: '1px solid var(--border-light)', borderRadius: '8px', display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                            {att.type === 'image' ? (
                              <>
                                <img 
                                  src={att.url} 
                                  alt={att.name} 
                                  onClick={() => openFullScreen(att.url)}
                                  style={{ maxWidth: '200px', maxHeight: '200px', objectFit: 'contain', borderRadius: '4px', cursor: 'zoom-in' }} 
                                />
                                <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', maxWidth: '200px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={att.name}>{att.name}</span>
                              </>
                            ) : (
                              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', color: 'var(--text-primary)' }}>
                                <Paperclip size={14} />
                                <span style={{ fontSize: '0.8rem', maxWidth: '200px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={att.name}>{att.name}</span>
                              </div>
                            )}
                         </div>
                      ))}
                    </div>
                  )}

                  {msg.role === 'ai' && (
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem', marginTop: '0.65rem', flexWrap: 'wrap' }}>
                      {msg.timestamp && (
                        <span style={{ fontSize: '0.72rem', color: 'var(--text-secondary)' }}>
                          {new Date(msg.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </span>
                      )}
                      <button 
                        type="button"
                        data-flat="true"
                        onClick={() => speak(msg.content, index)}
                        className="swan-ai-mini-btn"
                        style={speakingIndex === index ? { borderColor: '#ef4444', color: '#ef4444' } : undefined}
                      >
                        {speakingIndex === index ? <Square size={12} /> : <Volume2 size={13} />}
                        {speakingIndex === index ? 'Stop Audio' : 'Listen'}
                      </button>
                      <button 
                        type="button"
                        data-flat="true"
                        onClick={() => {
                          const clean = (msg.content || '')
                            .replace(/<speak>[\s\S]*?<\/speak>/gi, '')
                            .replace(/```[a-zA-Z0-9_-]*\n?/g, '')
                            .trim();
                          copyToClipboard(clean, index);
                        }}
                        className="swan-ai-mini-btn"
                        style={copiedIndex === index ? { borderColor: '#10b981', color: '#10b981' } : undefined}
                      >
                        {copiedIndex === index ? <Check size={13} /> : <Copy size={13} />}
                        {copiedIndex === index ? 'Copied!' : 'Copy Message'}
                      </button>
                    </div>
                  )}
                </div>
              </div>
            ))}
            
            {isTyping && (
              <div style={{ display: 'flex', gap: '1.5rem' }}>
                <div style={{ width: '32px', height: '32px', borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#8b5cf6', color: 'white' }}>
                  <Bot size={18} />
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', color: 'var(--text-secondary)' }}>
                  <Loader2 size={16} className="spin" /> Thinking...
                </div>
              </div>
            )}
            <div ref={messagesEndRef} />
          </div>
        </div>

        {/* Floating Input Area */}
        <div style={{ 
          position: 'absolute', bottom: 0, left: 0, right: 0, 
          background: 'linear-gradient(to top, var(--bg-surface) 88%, transparent)', 
          padding: '1rem 0.75rem max(0.85rem, env(safe-area-inset-bottom)) 0.75rem',
          maxWidth: '100%'
        }}>
          <div style={{ maxWidth: '850px', margin: '0 auto', position: 'relative', width: '100%' }}>
            
            {/* Attachments Preview */}
            {attachments.length > 0 && (
              <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '0.6rem', flexWrap: 'wrap', paddingLeft: '0.5rem' }}>
                {attachments.map((att, i) => (
                  <div key={i} style={{ position: 'relative', border: '1px solid var(--border-light)', borderRadius: '10px', padding: '0.45rem 0.65rem', display: 'flex', alignItems: 'center', gap: '0.5rem', background: 'var(--bg-surface)', boxShadow: '0 2px 6px rgba(0,0,0,0.05)' }}>
                    {att.type === 'image' ? (
                      <img 
                        src={att.url} 
                        alt="upload" 
                        onClick={() => openFullScreen(att.url)}
                        style={{ width: '32px', height: '32px', objectFit: 'cover', borderRadius: '6px', cursor: 'zoom-in' }} 
                      />
                    ) : ( <Paperclip size={16} color="var(--text-secondary)" /> )}
                    <span style={{ fontSize: '0.8rem', maxWidth: '140px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: 'var(--text-primary)' }}>{att.name}</span>
                    <button onClick={() => removeAttachment(i)} style={{ position: 'absolute', top: '-6px', right: '-6px', background: '#ef4444', color: 'white', border: 'none', borderRadius: '50%', width: '16px', height: '16px', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}>
                      <X size={10} />
                    </button>
                  </div>
                ))}
              </div>
            )}

            {/* Input Pill */}
            <form 
              onSubmit={handleSubmit} 
              style={{ 
                background: 'var(--bg-primary)', borderRadius: '24px', padding: '0.4rem 0.55rem', 
                display: 'flex', alignItems: 'flex-end', gap: '0.35rem',
                border: '1px solid var(--border-light)', boxShadow: '0 4px 16px rgba(15, 23, 42, 0.06)',
                transition: 'border 0.2s', width: '100%', position: 'relative'
              }}
              onFocus={(e) => e.currentTarget.style.borderColor = 'var(--accent-color)'}
              onBlur={(e) => e.currentTarget.style.borderColor = 'var(--border-light)'}
            >
              
              {/* Left Tools */}
              <div ref={screenshotMenuRef} style={{ display: 'flex', gap: '0.15rem', paddingBottom: '0.2rem', paddingLeft: '0.15rem', position: 'relative' }}>
                <input type="file" ref={fileInputRef} style={{ display: 'none' }} onChange={handleFileUpload} accept="image/*,.txt,.csv,.json,.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx" />
                <button 
                  type="button" onClick={() => fileInputRef.current?.click()}
                  style={{ width: '34px', height: '34px', borderRadius: '50%', background: 'transparent', color: 'var(--text-secondary)', border: 'none', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
                  title="Attach File or Image"
                >
                  <Paperclip size={18} />
                </button>
                <button 
                  type="button"
                  onClick={takeScreenshot}
                  disabled={isCapturingWindow}
                  style={{
                    width: '34px', height: '34px', borderRadius: '50%',
                    background: showScreenshotMenu ? 'var(--nav-active-bg)' : 'transparent',
                    color: showScreenshotMenu ? 'var(--accent-color)' : 'var(--text-secondary)',
                    border: 'none', cursor: isCapturingWindow ? 'wait' : 'pointer',
                    display: 'flex', alignItems: 'center', justifyContent: 'center'
                  }}
                  title={lastScreenCapture ? "Screenshot: Previous CRM Screen or Windows Mode" : "Capture Screen / Window (Windows Mode)"}
                >
                  {isCapturingWindow ? <Loader2 size={17} className="spin" /> : <Camera size={18} />}
                </button>

                {/* Dual-Mode Screenshot Picker Popover */}
                {showScreenshotMenu && (
                  <div
                    style={{
                      position: 'absolute',
                      bottom: 'calc(100% + 12px)',
                      left: 0,
                      width: '285px',
                      background: 'var(--bg-surface)',
                      border: '1px solid var(--border-light)',
                      borderRadius: '14px',
                      boxShadow: '0 14px 36px rgba(15, 23, 42, 0.18)',
                      padding: '0.65rem',
                      zIndex: 120,
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '0.45rem'
                    }}
                  >
                    <div style={{ fontSize: '0.73rem', fontWeight: 700, color: 'var(--text-secondary)', padding: '0 0.25rem' }}>
                      Capture Screenshot
                    </div>

                    {lastScreenCapture && (
                      <button
                        type="button"
                        onClick={attachPreviousScreen}
                        style={{
                          display: 'flex', alignItems: 'center', gap: '0.6rem',
                          padding: '0.5rem', borderRadius: '10px',
                          border: '1px solid var(--border-light)',
                          background: 'var(--bg-primary)', color: 'var(--text-primary)',
                          cursor: 'pointer', textAlign: 'left'
                        }}
                      >
                        <img
                          src={lastScreenCapture}
                          alt="Previous screen preview"
                          style={{ width: '48px', height: '34px', objectFit: 'cover', borderRadius: '6px', border: '1px solid var(--border-light)', flexShrink: 0 }}
                        />
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontSize: '0.8rem', fontWeight: 600 }}>Previous CRM Screen</div>
                          <div style={{ fontSize: '0.7rem', color: 'var(--text-secondary)' }}>Pichhle tab ka snapshot attach karein</div>
                        </div>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={captureWindowsScreen}
                      style={{
                        display: 'flex', alignItems: 'center', gap: '0.65rem',
                        padding: '0.55rem 0.65rem', borderRadius: '10px',
                        border: '1px solid rgba(37, 99, 235, 0.28)',
                        background: 'rgba(37, 99, 235, 0.06)', color: 'var(--text-primary)',
                        cursor: 'pointer', textAlign: 'left'
                      }}
                    >
                      <div style={{ width: '34px', height: '34px', borderRadius: '8px', background: '#2563eb', color: 'white', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                        <Monitor size={17} />
                      </div>
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: '0.8rem', fontWeight: 600 }}>Windows / Screen Picker</div>
                        <div style={{ fontSize: '0.7rem', color: 'var(--text-secondary)' }}>Koi bhi Window, App ya Screen select karein</div>
                      </div>
                    </button>

                    <div style={{ fontSize: '0.69rem', color: 'var(--text-secondary)', padding: '0.15rem 0.25rem 0 0.25rem' }}>
                      Tip: Win+Shift+S karke seedha Ctrl+V paste bhi kar sakte hain.
                    </div>
                  </div>
                )}
              </div>

              {/* Textarea */}
              <textarea 
                ref={textareaRef}
                value={prompt}
                onChange={(e) => {
                  const val = e.target.value;
                  setPrompt(val);
                  promptRef.current = val;
                  if (isActuallyListeningRef.current && shouldKeepListeningRef.current) {
                    prefixBeforeMicRef.current = val ? `${val.trimEnd()} ` : '';
                    committedTranscriptRef.current = '';
                    sessionFinalRef.current = '';
                    clearVoiceSilenceTimer();
                    try {
                      recognitionRef.current?.stop();
                    } catch (_) {}
                  }
                }}
                onPaste={handlePaste}
                placeholder={isVoiceSession ? "Voice Active... Speak now" : "Message AI Chatbot..."}
                style={{ 
                  flex: 1, padding: '0.62rem 0.4rem', background: 'transparent', 
                  border: 'none', outline: 'none', fontSize: '0.94rem', color: 'var(--text-primary)',
                  resize: 'none', minHeight: '40px', maxHeight: '150px', overflowY: 'hidden', fontFamily: 'inherit', lineHeight: '1.45'
                }}
                rows={1}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); handleSubmit(e); }
                }}
              />
              
              {/* Right Tools: Mic + Voice Mode Icon + Send */}
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.2rem', paddingBottom: '0.2rem', paddingRight: '0.15rem', flexShrink: 0 }}>
                <button 
                  type="button"
                  onClick={() => toggleListening(null)}
                  title={isListening ? "Stop Voice Recording" : "Voice Record (Speech to Text)"}
                  style={{ width: '34px', height: '34px', borderRadius: '50%', background: isListening ? '#ef4444' : 'transparent', color: isListening ? 'white' : 'var(--text-secondary)', border: 'none', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', transition: 'all 0.2s' }}
                >
                  {isListening ? <MicOff size={18} /> : <Mic size={18} />}
                </button>
                <button
                  type="button"
                  onClick={toggleVoiceSession}
                  className={isVoiceSession ? "pulse" : ""}
                  title={isVoiceSession ? "Stop Voice Mode" : "Start Voice Mode"}
                  style={{
                    width: '34px',
                    height: '34px',
                    borderRadius: '50%',
                    background: isVoiceSession ? '#ef4444' : 'var(--bg-surface)',
                    color: isVoiceSession ? '#ffffff' : 'var(--text-secondary)',
                    border: isVoiceSession ? '1px solid #ef4444' : '1px solid var(--border-light)',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    transition: 'all 0.2s'
                  }}
                >
                  <AudioLines size={18} />
                </button>
                <button 
                  type="submit" 
                  disabled={(!prompt.trim() && attachments.length === 0) || isTyping}
                  title="Send Message"
                  style={{ 
                    width: '34px', height: '34px', borderRadius: '50%', 
                    background: (!prompt.trim() && attachments.length === 0) || isTyping ? 'var(--border-light)' : '#8b5cf6', 
                    color: 'white', border: 'none', cursor: ((!prompt.trim() && attachments.length === 0) || isTyping) ? 'not-allowed' : 'pointer',
                    display: 'flex', alignItems: 'center', justifyContent: 'center', transition: 'all 0.2s'
                  }}
                >
                  <Send size={16} />
                </button>
              </div>
            </form>
            <div style={{ textAlign: 'center', fontSize: '0.72rem', color: 'var(--text-secondary)', marginTop: '0.35rem' }}>
              AI can make mistakes. Check important info.
            </div>
          </div>
        </div>
        </>
        )}
      </div>

      {/* Full Screen Image Viewer / Lightbox */}
      {fullScreenImage && (
        <div 
          onClick={() => setFullScreenImage(null)}
          onWheel={(e) => {
            setZoomLevel(prev => Math.max(0.5, Math.min(prev - e.deltaY * 0.002, 5)));
          }}
          onMouseDown={(e) => {
            if(e.target.tagName === 'IMG') {
               e.stopPropagation();
               setIsDraggingImage(true);
               dragStart.current = { x: e.clientX - pan.x, y: e.clientY - pan.y };
            }
          }}
          onMouseMove={(e) => {
            if(isDraggingImage) {
               setPan({ x: e.clientX - dragStart.current.x, y: e.clientY - dragStart.current.y });
            }
          }}
          onMouseUp={() => setIsDraggingImage(false)}
          onMouseLeave={() => setIsDraggingImage(false)}
          style={{
            position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
            background: 'rgba(0,0,0,0.85)', zIndex: 9999,
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            cursor: isDraggingImage ? 'grabbing' : 'grab', padding: '2rem',
            overflow: 'hidden'
          }}
        >
          <img 
            src={fullScreenImage} 
            alt="Full screen preview" 
            draggable={false}
            onClick={(e) => e.stopPropagation()}
            style={{ 
              maxWidth: '90%', maxHeight: '90%', 
              objectFit: 'contain', borderRadius: '8px', 
              boxShadow: '0 10px 25px rgba(0,0,0,0.5)',
              transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoomLevel})`,
              transition: isDraggingImage ? 'none' : 'transform 0.1s'
            }} 
          />
          <button 
            onClick={(e) => { e.stopPropagation(); setFullScreenImage(null); }}
            style={{ position: 'absolute', top: '1rem', right: '1rem', background: 'white', border: 'none', borderRadius: '50%', width: '40px', height: '40px', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', boxShadow: '0 2px 10px rgba(0,0,0,0.2)', zIndex: 10000 }}
          >
            <X size={24} color="#333" />
          </button>
        </div>
      )}

      {/* Error Popup */}
      {errorPopup && (
        <div style={{
          position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, 
          backgroundColor: 'rgba(0,0,0,0.5)', zIndex: 9999,
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          backdropFilter: 'blur(2px)'
        }}>
          <div style={{
            background: 'white', padding: '2rem', borderRadius: '12px',
            maxWidth: '400px', width: '90%', boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.1), 0 10px 10px -5px rgba(0, 0, 0, 0.04)',
            textAlign: 'center', display: 'flex', flexDirection: 'column', alignItems: 'center'
          }}>
            <div style={{ color: '#ef4444', marginBottom: '1rem', background: '#fee2e2', padding: '1rem', borderRadius: '50%' }}>
              <AlertCircle size={36} />
            </div>
            <h3 style={{ margin: '0 0 0.5rem 0', color: '#111827', fontSize: '1.25rem', fontWeight: 600 }}>Token Limit Exceeded</h3>
            <p style={{ color: '#4b5563', marginBottom: '1.5rem', lineHeight: 1.5, fontSize: '0.95rem' }}>
              {errorPopup}
            </p>
            <button 
              onClick={() => setErrorPopup(null)}
              style={{
                background: '#ef4444', color: 'white', border: 'none', padding: '0.75rem 1.5rem',
                borderRadius: '8px', fontWeight: 600, cursor: 'pointer', width: '100%',
                transition: 'background 0.2s', fontSize: '1rem'
              }}
              onMouseOver={(e) => e.currentTarget.style.background = '#dc2626'}
              onMouseOut={(e) => e.currentTarget.style.background = '#ef4444'}
            >
              Close
            </button>
          </div>
        </div>
      )}

    </div>
  );
}
