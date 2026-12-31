import MobileTableView, { TableViewToggle, useTableViewPreference } from '@/components/common/MobileTableView';
import React, { useState, useRef, useEffect, useCallback } from 'react';
import {
  Bot, Sparkles, Send, Loader2, MessageSquare, Mic, MicOff, Camera,
  Paperclip, Volume2, Play, Square, X, AudioLines, Plus, MessageCircle,
  Menu, Settings2, Copy, Check, Pencil, AlertCircle, Trash2, RotateCcw,
  Mail, Download, Table2, Monitor, ExternalLink, Search, ArrowLeft, PhoneCall,
  PanelLeftClose, ChevronDown, MessagesSquare, Ellipsis, SearchX, Clock3,
  Pin, PinOff, FolderPlus, Folder, LockKeyhole, LockKeyholeOpen
} from 'lucide-react';
import ReactMarkdown from 'react-markdown';
import { PremiumProgressLoader } from '../PremiumProgressLoader';
import remarkGfm from 'remark-gfm';
import {
  aiCacheKeys,
  readAiCache,
  writeAiCache,
  getAiCacheSync,
} from '@/utils/aiWorkspaceLocalDb';
import { crmConfirm } from '@/components/common/GlobalAlertDialog';

const VOICE_SAMPLE = 'नमस्ते, मैं आपकी एआई असिस्टेंट हूँ। आज मैं आपकी क्या मदद कर सकती हूँ?';
const ASSISTANT_VOICES = {
  alloy: 'Alloy (Neutral)', nova: 'Nova (Female)', echo: 'Echo (Male)',
  onyx: 'Onyx (Deep Male)', fable: 'Fable (Expressive)', shimmer: 'Shimmer (Clear Female)',
  ash: 'Ash', coral: 'Coral', sage: 'Sage', ballad: 'Ballad', verse: 'Verse',
  marin: 'Marin', cedar: 'Cedar'
};

function AssistantVoicePicker({ selected, preview, busy, error, onSelect, onPreview, onClose }) {
  const [open, setOpen] = useState(false);
  const root = useRef(null);
  const trigger = useRef(null);

  useEffect(() => {
    if (!open) return;
    const closeOutside = (event) => {
      if (!root.current?.contains(event.target)) {
        setOpen(false);
        onClose();
      }
    };
    document.addEventListener('pointerdown', closeOutside);
    document.addEventListener('focusin', closeOutside);
    return () => {
      document.removeEventListener('pointerdown', closeOutside);
      document.removeEventListener('focusin', closeOutside);
    };
  }, [open, onClose]);

  const close = () => {
    setOpen(false);
    onClose();
    trigger.current?.focus();
  };

  return (
    <div ref={root} className="swan-voice-picker" onKeyDown={(e) => {
      if (open && e.key === 'Escape') {
        e.stopPropagation();
        close();
      }
    }}>
      <button type="button" ref={trigger} className="swan-voice-trigger"
        aria-expanded={open} aria-label={'Assistant voice, ' + ASSISTANT_VOICES[selected]}
        onClick={() => open ? close() : setOpen(true)}>
        {ASSISTANT_VOICES[selected]} <Settings2 size={13} />
      </button>
      {open && (
        <div className="swan-voice-list" role="group" aria-label="Assistant voices">
          <div className="swan-voice-scroll">
            {Object.entries(ASSISTANT_VOICES).map(([id, label]) => {
              const playing = preview === id;
              const action = playing ? 'Stop' : 'Play';
              return (
                <div key={id} className="swan-voice-row" data-selected={selected === id}>
                  <button type="button" aria-pressed={selected === id} onClick={() => {
                    onSelect(id);
                    close();
                  }}>
                    {label} {selected === id && <Check size={15} />}
                  </button>
                  <button type="button" className="swan-voice-play" disabled={busy && !playing}
                    aria-label={action + ' ' + label} title={action + ' Hindi sample'}
                    onClick={() => onPreview(id)}>
                    {playing ? <Square size={12} fill="currentColor" /> : <Play size={13} fill="currentColor" />}
                    {action}
                  </button>
                </div>
              );
            })}
          </div>
          {error && <div role="alert" className="swan-voice-error">{error}</div>}
        </div>
      )}
    </div>
  );
}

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
  const mailDialog = useRef(null);

  const copyVal = async (val, type) => {
    try {
      await navigator.clipboard.writeText(val);
      setCopiedType(type);
      setTimeout(() => setCopiedType(null), 1800);
    } catch (_) {}
  };

  const fullMail = subject ? `Subject: ${subject}\n\n${body}` : body;
  const encodedSubject = encodeURIComponent(subject);
  const encodedBody = encodeURIComponent(body);
  const gmailHref = `https://mail.google.com/mail/?view=cm&fs=1&su=${encodedSubject}&body=${encodedBody}`;
  const outlookHref = `https://outlook.office.com/mail/deeplink/compose?subject=${encodedSubject}&body=${encodedBody}`;
  const mailtoHref = `mailto:?subject=${encodedSubject}&body=${encodedBody}`;
  const closeChooser = () => mailDialog.current?.close();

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
          <button type="button" data-flat="true" className="swan-ai-mini-btn" aria-haspopup="dialog"
            onClick={() => mailDialog.current?.showModal()}>
            <ExternalLink size={13} /> Open Mail
          </button>
        </div>
      </div>

      <dialog ref={mailDialog} className="swan-mail-chooser" aria-label="Open email draft">
        <strong>Open email draft</strong>
        <p>Choose where to edit your draft before sending.</p>
        <a href={gmailHref} target="_blank" rel="noopener noreferrer" onClick={closeChooser}>
          <Mail size={18} color="#dc4640" /> Gmail (Browser) <ExternalLink size={14} />
        </a>
        <a href={outlookHref} target="_blank" rel="noopener noreferrer" onClick={closeChooser}>
          <Mail size={18} color="#2879d7" /> Outlook (Browser) <ExternalLink size={14} />
        </a>
        <a href={mailtoHref} onClick={closeChooser}>
          <Monitor size={18} /> Default Mail App <ExternalLink size={14} />
        </a>
        <button type="button" data-flat="true" className="swan-ai-mini-btn" onClick={closeChooser}>Cancel</button>
      </dialog>

      {subject && (
        <div className="swan-ai-email-subject">
          <span className="swan-ai-email-label">Subject:</span>
          <span className="flex-1 font-semibold text-ink">{subject}</span>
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
          <span className="uppercase text-[11.5px] tracking-wider">{language || 'Snippet'}</span>
        </div>
        <button type="button" data-flat="true" onClick={handleCopy} className="swan-ai-mini-btn">
          {copied ? <Check size={13} color="#10b981" /> : <Copy size={13} />}
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
      <pre className="m-0 px-4 py-3.5 max-w-full overflow-x-auto text-[13.5px] leading-relaxed">
        {cleanText}
      </pre>
    </div>
  );
}

const AI_TABLE_VIEW_ID = 'AiAssistant/AiAssistantModule-1';

function AiInteractiveTable({ children }) {
  const [view, setView] = useTableViewPreference(AI_TABLE_VIEW_ID);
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
        <TableViewToggle view={view} onChange={setView} />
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
        <MobileTableView id={AI_TABLE_VIEW_ID} view={view} hideToggle>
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

const HISTORY_TIME = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit', hour12: true
});
const HISTORY_DAY = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short'
});

function highlightHistoryMatch(text, query, excerpt = false) {
  if (!query) return text;
  const index = text.toLowerCase().indexOf(query);
  if (index < 0) return text;
  let start = index > 32 ? index - 18 : 0;
  if (start > 0) {
    const space = text.lastIndexOf(' ', start);
    if (space >= start - 10) start = space + 1;
  }
  const end = index + query.length;
  return (
    <>{start > 0 && '…'}{text.slice(start, index)}<mark>{text.slice(index, end)}</mark>{text.slice(end, excerpt ? end + 90 : undefined)}</>
  );
}

function HistoryEntry({ session, group, query, snippet, active, onOpen, onRename, onTrash, onRestore, onDelete,
  organize, busy, unlocked }) {
  const [expanded, setExpanded] = useState(false);
  const moreButton = useRef(null);
  const actions = useRef(null);
  useEffect(() => {
    if (expanded) actions.current?.scrollIntoView({ block: 'nearest' });
  }, [expanded]);
  const title = session.locked ? 'Private chat · ' + String(session.id).slice(-5) : String(session.title || 'New Chat');
  const count = Array.isArray(session.messages) ? session.messages.length : 0;
  const date = session.locked ? null : getSessionActivityDate(session);
  const choose = action => {
    setExpanded(false);
    organize(action, session);
  };
  const details = (
    <>
      <span className="history-title">
        {session.pinnedAt && <Pin size={13} className="history-marker" />}
        {highlightHistoryMatch(title, query)}
      </span>
      {snippet && <span className="history-snippet">{highlightHistoryMatch(snippet, query, true)}</span>}
      <span className="history-meta">
        {session.locked
          ? (unlocked ? <><LockKeyholeOpen size={13} /> Unlocked</> : <><LockKeyhole size={13} /> PIN required</>)
          : <><MessageSquare size={12} /> {count} {count === 1 ? 'message' : 'messages'}</>}
        {date && (
          <time dateTime={date.toISOString()} title={HISTORY_DAY.format(date) + ', ' + HISTORY_TIME.format(date) + ' IST'}>
            <Clock3 size={12} /> {group === 'Today' || group === 'Yesterday' ? HISTORY_TIME.format(date) : HISTORY_DAY.format(date)}
          </time>
        )}
      </span>
      {session.project && <span className="history-project"><Folder size={12} /> <span>{session.project}</span></span>}
    </>
  );

  return (
    <div className="history-entry" data-active={active} data-expanded={expanded}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setExpanded(false);
      }}
      onKeyDown={(event) => {
        if (expanded && event.key === 'Escape') {
          event.stopPropagation();
          setExpanded(false);
          moreButton.current?.focus();
        }
      }}>
      <div className="history-line">
        {session.isDeleted ? (
          <div className="history-content" title={title}>{details}</div>
        ) : (
          <button type="button" data-flat="true" className="history-content" title={title}
            aria-current={active ? 'true' : undefined} onClick={() => { setExpanded(false); onOpen(); }}>{details}</button>
        )}
        <button type="button" data-flat="true" ref={moreButton} className="history-icon"
          title="Chat actions" aria-label={'Actions for ' + title} aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}>
          <Ellipsis size={18} />
        </button>
      </div>
      {expanded && (
        <div className="history-actions" ref={actions}>
          {session.isDeleted ? (
            <>
              <button type="button" data-flat="true" onClick={onRestore}><RotateCcw size={14} /> Restore</button>
              <button type="button" data-flat="true" className="history-danger" onClick={onDelete}><Trash2 size={14} /> Delete forever</button>
            </>
          ) : (
            <>
              {organize && <>
                <button type="button" data-flat="true" disabled={busy} onClick={() => choose('pin')}>
                  {session.pinnedAt ? <><PinOff size={15} /> Unpin</> : <><Pin size={15} /> Pin</>}
                </button>
                <button type="button" data-flat="true" disabled={busy} onClick={() => choose('project')}>
                  <FolderPlus size={15} /> {session.project ? 'Move to Project' : 'Add to Project'}
                </button>
                {session.locked ? <>
                  <button type="button" data-flat="true" disabled={busy} onClick={() => choose(unlocked ? 'close' : 'open')}>
                    {unlocked ? <><LockKeyhole size={15} /> Lock now</> : <><LockKeyholeOpen size={15} /> Unlock chat</>}
                  </button>
                  <button type="button" data-flat="true" disabled={busy} onClick={() => choose('removeLock')}>
                    <LockKeyholeOpen size={15} /> Remove PIN
                  </button>
                </> : (
                  <button type="button" data-flat="true" disabled={busy} onClick={() => choose('lock')}>
                    <LockKeyhole size={15} /> Lock Chat
                  </button>
                )}
              </>}
              {!session.locked && <>
                <button type="button" data-flat="true" onClick={onRename}><Pencil size={14} /> Rename</button>
                <button type="button" data-flat="true" className="history-danger" onClick={onTrash}><Trash2 size={14} /> Move to Recycle Bin</button>
              </>}
            </>
          )}
        </div>
      )}
    </div>
  );
}

function ChatActionDialog({ action, session, projects, onApply, onDismiss, busy }) {
  const dialog = useRef(null);
  const [error, setError] = useState('');
  const [choice, setChoice] = useState(session.project || projects[0] || '');
  const [creating, setCreating] = useState(!projects.length);
  const isProject = action === 'project';
  const title = isProject ? (session.project ? 'Move to Project' : 'Add to Project')
    : action === 'lock' ? 'Lock Chat' : action === 'open' ? 'Unlock chat' : 'Remove PIN';

  useEffect(() => {
    const el = dialog.current;
    el.showModal();
    return () => el.close();
  }, []);

  const submit = async (event) => {
    event.preventDefault();
    if (busy) return;
    const form = new FormData(event.currentTarget);
    const fields = {};
    if (isProject) {
      const name = creating ? String(form.get('name') || '').trim().replace(/\s+/g, ' ') : choice;
      if (!name && creating) return setError('Enter a project name.');
      fields.project = projects.find(p => p.toLowerCase() === name.toLowerCase()) || name;
    } else {
      fields.pin = String(form.get('pin') || '');
      if (!/^\d{6}$/.test(fields.pin)) return setError('Enter a six-digit PIN.');
      if (action === 'lock' && fields.pin !== form.get('confirm')) return setError('The PINs do not match.');
    }
    setError('');
    try {
      await onApply(action, session, fields);
      onDismiss();
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <dialog className="assistant-chat-action" ref={dialog} aria-label={title}
      onCancel={event => { event.preventDefault(); if (!busy) onDismiss(); }}>
      <form onSubmit={submit}>
        <h3>{isProject ? <FolderPlus size={20} /> : <LockKeyhole size={20} />}{title}</h3>
        <p>{session.locked ? 'Private chat · ' + String(session.id).slice(-5) : session.title}</p>
        {isProject ? (
          <>
            {!!projects.length && (
              <div className="project-switch">
                <button type="button" aria-pressed={!creating} onClick={() => setCreating(false)}>Existing project</button>
                <button type="button" aria-pressed={creating} onClick={() => setCreating(true)}>+ New project</button>
              </div>
            )}
            {creating ? (
              <label>Project name<input autoFocus name="name" placeholder="e.g. Sales follow-ups" maxLength={60} required /></label>
            ) : (
              <label>Project<select value={choice} onChange={e => setChoice(e.target.value)}>
                {projects.map(project => <option key={project} value={project}>{project}</option>)}
                {session.project && <option value="">Remove from project</option>}
              </select></label>
            )}
          </>
        ) : (
          <>
            <label>{action === 'lock' ? 'Set a 6-digit PIN' : '6-digit PIN'}
              <input autoFocus name="pin" type="password" autoComplete="off" inputMode="numeric" maxLength={6} required />
            </label>
            {action === 'lock' && (
              <label>Confirm PIN<input name="confirm" type="password" autoComplete="off" inputMode="numeric" maxLength={6} required /></label>
            )}
            <small>{action === 'lock' ? 'Keep this PIN safe. If you forget it, this chat cannot be recovered. Project and pin status stay visible.'
              : action === 'open' ? 'Switching chats or refreshing locks this chat again.' : 'This chat will return to regular history and search.'}</small>
          </>
        )}
        {error && <div role="alert">{error}</div>}
        <footer>
          <button type="button" disabled={busy} onClick={onDismiss}>Cancel</button>
          <button type="submit" disabled={busy}>{busy ? 'Please wait…' : isProject ? 'Save project' : title}</button>
        </footer>
      </form>
    </dialog>
  );
}

export default function AiAssistantModule(props) {
  return <AssistantWorkspace key={JSON.stringify([props.tenantId, props.userId, props.userRole])} {...props} />;
}

function AssistantWorkspace({ userRole, userId, lastScreenCapture, userCompany, tenantId }) {
  const [sessions, setSessions] = useState([]);
  const sessionsRef = useRef([]);
  const welcomeChat = useRef(null);
  const historyWrites = useRef(Promise.resolve());
  const [currentSessionId, setCurrentSessionId] = useState(null);
  const [canOrganize, setCanOrganize] = useState(false);
  const [projectFilter, setProjectFilter] = useState('');
  const [chatDialog, setChatDialog] = useState(null);
  const [savingAction, setSavingAction] = useState(false);
  const [historyError, setHistoryError] = useState('');
  const [openPrivate, setOpenPrivate] = useState(null);
  const privateAccess = useRef(null);
  const workspaceRef = useRef(null);
  const [isSidebarOpen, setIsSidebarOpen] = useState(true);
  const [isMobile, setIsMobile] = useState(false);

  useEffect(() => {
    // A software keyboard can resize the viewport while the user searches.
    const breakpoint = window.matchMedia('(max-width: 768px)');
    const checkMobile = () => {
      setIsMobile(breakpoint.matches);
      if (breakpoint.matches) setIsSidebarOpen(false);
    };
    checkMobile();
    breakpoint.addEventListener('change', checkMobile);
    return () => breakpoint.removeEventListener('change', checkMobile);
  }, []);
  const [isHistoryLoaded, setIsHistoryLoaded] = useState(false);
  const [showTrash, setShowTrash] = useState(false);
  const [renamingSessionId, setRenamingSessionId] = useState(null);
  const [newTitle, setNewTitle] = useState('');
  const [historySearch, setHistorySearch] = useState('');
  const [collapsedGroups, setCollapsedGroups] = useState({});
  const historyInput = useRef(null);
  const historyList = useRef(null);

  // Input & Tool State
  const [prompt, setPrompt] = useState('');
  const [isTyping, setIsTyping] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [isVoiceSession, setIsVoiceSession] = useState(false);
  const [voiceIssue, setVoiceIssue] = useState(null);
  const [selectedVoice, setSelectedVoice] = useState('alloy');
  const [attachments, setAttachments] = useState([]);
  const [copiedIndex, setCopiedIndex] = useState(null);
  const [speakingIndex, setSpeakingIndex] = useState(null);
  // Message positions are numbers. A sample uses the voice ID so it never changes selection.
  const isPreviewing = typeof speakingIndex === 'string';
  const previewFailed = typeof voiceIssue?.msgIndex === 'string';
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
  const voiceRunRef = useRef(0);
  const audioContextRef = useRef(null);
  const playbackRef = useRef(null);
  const resumeAfterPreviewRef = useRef(false);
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
  const selectedChat = sessions.find(s => s.id === currentSessionId && !s.isDeleted);
  const currentSession = selectedChat?.locked
    ? (openPrivate?.id === selectedChat.id ? openPrivate : null)
    : selectedChat;
  const messages = currentSession?.messages || [];

  // Load History from LocalDB first (0ms instant paint), then `?since=` delta sync from DB
  const loadSessions = async () => {
    const cacheKey = aiCacheKeys().chatHistory(userId || 'guest');
    let cachedCursor = null;
    let paintedFromCache = false;
    try {
      const cached = await readAiCache(cacheKey);
      if (cached && Array.isArray(cached.data) && cached.data.length > 0) {
        paintedFromCache = true;
        cachedCursor = cached.cursor || null;
        if (typeof cached.canOrganize === 'boolean') setCanOrganize(cached.canOrganize);
        setSessions(cached.data);
        sessionsRef.current = cached.data;
        const firstCached = cached.data.find(s => !s.isDeleted && !s.locked) || cached.data.find(s => !s.isDeleted);
        if (firstCached) setCurrentSessionId(firstCached.id);
        setIsHistoryLoaded(true);
      }
    } catch {}

    try {
      const qs = new URLSearchParams({ workspace: 'assistant', userId: String(userId || 'guest') });
      if (cachedCursor && paintedFromCache) qs.set('since', cachedCursor);
      const response = await fetch(`/api/ai/history?${qs.toString()}`, { cache: 'no-store' });
      if (!response.ok) throw new Error('Failed to fetch history');
      const data = await response.json();
      setCanOrganize(data.canOrganize === true);

      // Server confirmed local cache is already up-to-date — skip redundant re-render!
      if (data.unchanged === true && paintedFromCache) {
        return;
      }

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
        sessionsRef.current = loadedSessions;
        if (!paintedFromCache || !loadedSessions.some(s => s.id === currentSessionId && !s.isDeleted)) {
          const firstActive = loadedSessions.find(s => !s.isDeleted && !s.locked) || loadedSessions.find(s => !s.isDeleted);
          setCurrentSessionId(firstActive ? firstActive.id : null);
        }
        writeAiCache(cacheKey, loadedSessions, {
          cursor: data.updated_at || null,
          extra: { canOrganize: data.canOrganize === true },
        }).catch(() => {});
      } else {
        // Only create a new session if we successfully fetched and there are no sessions
        const newId = Date.now().toString();
        const newSession = { id: newId, title: 'Welcome Chat', messages: [{ role: 'ai', content: 'Hello! I am New Swan AI. How can I assist you with your tasks today?' }] };
        setSessions([newSession]);
        welcomeChat.current = newSession;
        sessionsRef.current = [newSession];
        setCurrentSessionId(newId);
        writeAiCache(cacheKey, [], { cursor: data.updated_at || null }).catch(() => {});
      }

      if (needsSave && loadedSessions.length > 0) {
        saveSessions(loadedSessions);
      }

      setIsHistoryLoaded(true);
    } catch (error) {
      console.error('Error loading history:', error);
      if (!paintedFromCache) {
        setHistoryError('History unavailable. Refresh before making changes.');
      }
      setIsHistoryLoaded(true);
    }
  };

  // Keep writes ordered: a late answer or an older snapshot must not undo a lock.
  const queueHistory = (work) => {
    const result = historyWrites.current.then(work);
    historyWrites.current = result.catch(() => {});
    return result;
  };

  const replaceHistory = (next) => {
    sessionsRef.current = next;
    setSessions(next);
    const cacheKey = aiCacheKeys().chatHistory(userId || 'guest');
    const prev = getAiCacheSync(cacheKey);
    writeAiCache(cacheKey, next, {
      cursor: prev?.cursor || null,
      extra: { canOrganize: prev?.canOrganize === true || canOrganize },
    }).catch(() => {});
  };

  const patchChat = async (action, id, fields) => {
    const response = await fetch('/api/ai/history', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, id, userId, ...fields })
    });
    const data = await response.json();
    if (!response.ok || !data.chat) throw new Error(data.error || 'Chat update failed.');
    return data.chat;
  };

  const saveSessions = (next) => {
    replaceHistory(next);
    return queueHistory(async () => {
      const response = await fetch('/api/ai/history', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: userId || 'guest', sessions: next.filter(item => !item.locked) })
      });
      if (!response.ok) throw new Error('Chat history could not be saved. Refresh before continuing.');
      welcomeChat.current = null;
    }).catch(error => setHistoryError(error.message));
  };
  const fetchMyModels = async () => {
    const modelsKey = aiCacheKeys().chatModels(userId || 'guest');
    try {
      const cachedModels = await readAiCache(modelsKey);
      if (Array.isArray(cachedModels?.data) && cachedModels.data.length > 0) {
        setAssignedModels(cachedModels.data);
        setSelectedAiModel(prev => (cachedModels.data.includes(prev) ? prev : cachedModels.data[0]));
      }
    } catch {}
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
      writeAiCache(modelsKey, models).catch(() => {});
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
    if (openPrivate) closeProtectedChat();
    setShowTrash(false);
    setHistorySearch('');
    setCollapsedGroups({});
    historyList.current?.scrollTo({ top: 0 });
    if (isMobile) setIsSidebarOpen(false);
    const newId = new Date().getTime().toString();
    const newSession = {
      id: newId,
      title: 'New Chat',
      ...(activeProject && canOrganize ? { project: activeProject } : {}),
      messages: [{ role: 'ai', content: 'How can I help you today?', timestamp: new Date().toISOString() }]
    };
    saveSessions([newSession, ...sessions]);
    if (activeProject && canOrganize) {
      applyChatAction('project', newSession, { project: activeProject }).catch(err => setHistoryError(err.message));
    }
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

  const hardDeleteSession = async (e, id) => {
    e.stopPropagation();
    if (!(await crmConfirm('Are you sure you want to permanently delete this chat?'))) return;
    const updatedSessions = sessions.filter(s => s.id !== id);
    saveSessions(updatedSessions);
    if (currentSessionId === id) {
      const nextActive = updatedSessions.find(s => !s.isDeleted);
      setCurrentSessionId(nextActive ? nextActive.id : null);
    }
  };

  const updateCurrentSessionMessages = (newMessages, access = privateAccess.current) => {
    if (!currentSession) return;
    if (selectedChat.locked) {
      if (!access || access.id !== currentSessionId) return;
      // A pending answer can finish saving after relock without reopening the private view.
      if (privateAccess.current === access) setOpenPrivate({ ...currentSession, messages: newMessages });
      queueHistory(async () => {
        const chat = await patchChat('saveLocked', access.id, {
          revision: access.revision, pin: access.pin, messages: newMessages
        });
        access.revision = chat.revision;
        replaceHistory(sessionsRef.current.map(s => s.id === chat.id ? chat : s));
      }).catch(err => setHistoryError('Locked chat was not saved. ' + err.message));
      return;
    }
    if (sessionsRef.current.find(s => s.id === currentSessionId)?.locked) return;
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

    const updatedSessions = sessionsRef.current.map(s => {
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

  const setTypingState = (state) => {
    setIsTyping(state);
    isTypingRef.current = state;
  };

  const clearVoiceSilenceTimer = useCallback(() => {
    if (voiceSilenceTimerRef.current) {
      clearTimeout(voiceSilenceTimerRef.current);
      voiceSilenceTimerRef.current = null;
    }
  }, []);

  const stopSpeaking = useCallback(() => {
    playbackRef.current?.abort();
    playbackRef.current = null;
    setSpeakingIndex(null);
  }, []);

  const endVoiceSession = useCallback(() => {
    voiceRunRef.current++;
    isVoiceSessionRef.current = false;
    setIsVoiceSession(false);
    setVoiceIssue(null);
    shouldKeepListeningRef.current = false;
    clearVoiceSilenceTimer();
    if (isActuallyListeningRef.current) {
      try { recognitionRef.current?.abort(); } catch (_) {}
    }
    isActuallyListeningRef.current = false;
    setIsListening(false);
    stopSpeaking();
    audioContextRef.current?.close().catch(() => {});
    audioContextRef.current = null;
  }, [clearVoiceSilenceTimer, stopSpeaking]);

  const startRecognition = useCallback(() => {
    try {
      recognitionRef.current.start();
    } catch (err) {
      if (err.name !== 'InvalidStateError') {
        endVoiceSession();
        setVoiceIssue({ message: 'Could not start voice input. Check microphone access and try again.' });
        return;
      }
    }
    isActuallyListeningRef.current = true;
    setIsListening(true);
  }, [endVoiceSession]);

  // Speech Recognition Setup
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) return;

    const recognition = new SpeechRecognition();
    recognition.continuous = true;
    recognition.interimResults = true;

    recognition.onstart = () => {
      if (!shouldKeepListeningRef.current) {
        try { recognition.abort(); } catch (_) {}
        return;
      }
      isActuallyListeningRef.current = true;
      sessionFinalRef.current = '';
      setIsListening(true);
    };

    recognition.onresult = (event) => {
      // stop() can deliver a final transcript after the turn was already sent.
      if (!shouldKeepListeningRef.current && isVoiceSessionRef.current) return;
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

      // Give interim results more time to settle than a final transcript.
      clearVoiceSilenceTimer();
      if (isVoiceSessionRef.current && spoken) {
        voiceSilenceTimerRef.current = setTimeout(() => {
          if (isVoiceSessionRef.current && !isTypingRef.current && promptRef.current.trim()) {
            handleAutoSubmitRef.current?.(promptRef.current.trim());
          }
        }, sessionInterim.trim() ? 2500 : 1100);
      }
    };

    recognition.onerror = (e) => {
      if (!shouldKeepListeningRef.current || ['aborted', 'no-speech'].includes(e.error)) return;
      endVoiceSession();
      setVoiceIssue({ message: ['not-allowed', 'service-not-allowed', 'audio-capture'].includes(e.error)
        ? 'Check your microphone and allow access, then start again.'
        : 'Voice recognition failed. Check your connection and start again.' });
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
          if (recognitionRef.current !== recognition || !shouldKeepListeningRef.current || isTypingRef.current) {
            isActuallyListeningRef.current = false;
            setIsListening(false);
            return;
          }
          startRecognition();
        }, 50);
      } else {
        isActuallyListeningRef.current = false;
        setIsListening(false);
      }
    };

    recognitionRef.current = recognition;

    return () => {
      recognition.onstart = recognition.onresult = recognition.onend = recognition.onerror = null;
      recognitionRef.current = null;
      shouldKeepListeningRef.current = false;
      clearVoiceSilenceTimer();
      try {
        recognition.stop();
      } catch (_) {}
      isActuallyListeningRef.current = false;
    };
  }, [clearVoiceSilenceTimer, endVoiceSession, startRecognition]);

  // Invalidate pending chat replies and release audio when leaving this conversation.
  useEffect(() => endVoiceSession, [currentSessionId, userId, endVoiceSession]);

  const toggleVoiceSession = () => {
    if (isVoiceSessionRef.current) return endVoiceSession();
    if (!recognitionRef.current) {
      setVoiceIssue({ message: 'Voice recognition is unavailable in this browser.' });
      return;
    }
    stopSpeaking();
    prepareVoiceAudio();
    voiceRunRef.current++;
    setIsVoiceSession(true);
    isVoiceSessionRef.current = true;
    setVoiceIssue(null);
    toggleListening(true);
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
      setVoiceIssue(null);
      startRecognition();
    }
  };

  // Resume inside the user's click, before waiting for recognition, chat and TTS.
  const prepareVoiceAudio = () => {
    try {
      const AudioContext = window.AudioContext || window.webkitAudioContext;
      if (AudioContext) {
        audioContextRef.current ??= new AudioContext();
        audioContextRef.current.resume().catch(() => {});
      }
    } catch (_) { /* HTML audio and browser speech can still work. */ }
    window.speechSynthesis?.getVoices();
  };

  const speak = async (text, msgIndex) => {
    const preview = typeof msgIndex === 'string';
    if (preview && !isPreviewing && !previewFailed) {
      resumeAfterPreviewRef.current = shouldKeepListeningRef.current;
    }
    const resumeMic = isVoiceSessionRef.current && (!preview || resumeAfterPreviewRef.current);
    if (msgIndex != null && speakingIndex === msgIndex) {
      stopSpeaking();
      if (resumeMic) toggleListening(true);
      return;
    }

    stopSpeaking();
    if (shouldKeepListeningRef.current) toggleListening(false);
    setVoiceIssue(null);
    setSpeakingIndex(msgIndex);
    const playback = new AbortController();
    const { signal } = playback;
    playbackRef.current = playback;

    const content = String(text || '');
    const spokenText = content.match(/<speak>([\s\S]*?)<\/speak>/i)?.[1].trim()
      || content.replace(/<\/?speak>/gi, '').trim();

    const finish = (failed = false, message = '') => {
      if (signal.aborted) return;
      stopSpeaking();
      if (failed) {
        setVoiceIssue({
          message: message || (preview ? 'Voice sample unavailable. Check site sound or try another voice.'
            : 'Audio unavailable. Check site sound and try again.'),
          text, msgIndex, resumeMic
        });
      } else if (resumeMic) {
        toggleListening(true);
      }
    };

    let fallbackStarted = false;
    const playBrowserFallback = () => {
      if (signal.aborted || fallbackStarted) return;
      fallbackStarted = true;
      // A preview must play the actual selected voice, never a device substitute.
      if (preview) return finish(true);
      const synth = window.speechSynthesis;
      if (!synth || !spokenText) return finish(true);
      try {
        const utterance = new SpeechSynthesisUtterance(spokenText);
        utterance.lang = /[\u0900-\u097f]/.test(spokenText) ? 'hi-IN' : 'en-IN';
        const voices = synth.getVoices();
        const voice = voices.find(v => v.lang.replace('_', '-') === utterance.lang)
          || voices.find(v => v.lang.startsWith(utterance.lang.slice(0, 2)));
        if (voice) utterance.voice = voice;
        // Keep the utterance alive and cancel only speech started by this component.
        let pending = true;
        const timeout = setTimeout(() => finish(true), 8000);
        utterance.onstart = () => {
          clearTimeout(timeout);
        };
        utterance.onend = () => { pending = false; finish(); };
        utterance.onerror = () => { pending = false; finish(true); };
        signal.addEventListener('abort', () => {
          clearTimeout(timeout);
          utterance.onstart = utterance.onend = utterance.onerror = null;
          if (pending) synth.cancel();
        }, { once: true });
        if (synth.paused) synth.resume();
        synth.speak(utterance);
      } catch (_) {
        finish(true);
      }
    };

    try {
      const response = await fetch('/api/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: spokenText, voice: preview ? msgIndex : selectedVoice, channel: 'ai_assistant_chat' }),
        signal: AbortSignal.any([signal, AbortSignal.timeout(12000)])
      });
      if (!response.ok && preview) {
        if (response.status === 429) return finish(true, 'Voice request limit reached. Try again in a few minutes.');
        if (response.status === 401) return finish(true, 'Sign in again to test voices.');
        return finish(true, 'The voice service could not generate this sample. Try again or choose another voice.');
      }
      if (!response.ok) return playBrowserFallback();
      const bytes = await response.arrayBuffer();
      if (signal.aborted) return;
      const context = audioContextRef.current;
      if (context?.state === 'running') {
        const buffer = await context.decodeAudioData(bytes);
        if (signal.aborted) return;
        const source = context.createBufferSource();
        source.buffer = buffer;
        source.connect(context.destination);
        source.onended = () => finish();
        signal.addEventListener('abort', () => {
          source.onended = null;
          try { source.stop(); } catch (_) {}
          source.disconnect();
        }, { once: true });
        source.start();
      } else {
        const url = URL.createObjectURL(new Blob([bytes], { type: 'audio/mpeg' }));
        const audio = new Audio(url);
        const release = () => {
          audio.onended = audio.onerror = null;
          audio.pause();
          URL.revokeObjectURL(url);
        };
        signal.addEventListener('abort', release, { once: true });
        audio.onended = () => finish();
        audio.onerror = () => {
          release();
          playBrowserFallback();
        };
        try {
          await audio.play();
        } catch (_) {
          release();
          playBrowserFallback();
        }
      }
    } catch (_) {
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
    if (!currentSession || savingAction) return;
    if (!currentPrompt.trim() && currentAttachments.length === 0) return;
    if (isVoiceSessionRef.current && isTypingRef.current) return;
    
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
    const replyAccess = privateAccess.current;
    const voiceRun = voiceRunRef.current;
    if (isVoiceSessionRef.current) {
      toggleListening(false);
      stopSpeaking();
      setVoiceIssue(null);
    }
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
      }], replyAccess);

      let didStartCall = false;
      for (const action of actions) {
        if (action?.type === 'crm_softphone_call' && action.phoneNumber) {
          didStartCall = true;
          triggerSoftphoneFromChat(action.phoneNumber, 'dial');
        } else if (action?.type === 'crm_softphone_open') {
          triggerSoftphoneFromChat(action.phoneNumber || '', 'open');
        }
      }
      
      if (isVoiceSessionRef.current && voiceRun === voiceRunRef.current && !didStartCall) {
        speak(responseData.content, newMessages.length);
      }
    } catch (error) {
      console.error(error);
      const errorMsg = `Error: ${error.message}.`;
      if (error.message.includes('Token limit exceeded')) {
        setErrorPopup(error.message);
      } else {
        updateCurrentSessionMessages([...newMessages, { role: 'ai', content: errorMsg }], replyAccess);
      }
      if (isVoiceSessionRef.current && voiceRun === voiceRunRef.current) {
        speak(errorMsg, newMessages.length);
      }
    } finally {
      setTypingState(false);
    }
  };

  const closeProtectedChat = useCallback(() => {
    privateAccess.current = null;
    setOpenPrivate(null);
    setEditingIndex(null);
    setEditPrompt('');
    setFullScreenImage(null);
    setAttachments([]);
    setPrompt('');
    promptRef.current = '';
    setHistorySearch('');
    endVoiceSession();
  }, [endVoiceSession]);

  // CRM tabs can stay mounted when hidden. Discard the unlocked view on leaving.
  useEffect(() => {
    if (!openPrivate) return;
    const root = workspaceRef.current;
    const hide = () => {
      if (document.hidden || !root?.getClientRects().length) closeProtectedChat();
    };
    const observer = new ResizeObserver(hide);
    observer.observe(root);
    document.addEventListener('visibilitychange', hide);
    return () => {
      observer.disconnect();
      document.removeEventListener('visibilitychange', hide);
    };
  }, [openPrivate, closeProtectedChat]);

  const applyChatAction = async (action, session, fields = {}) => {
    if (!canOrganize || savingAction) return;
    setSavingAction(true);
    try {
      const chat = await queueHistory(async () => {
        const revision = sessionsRef.current.find(s => s.id === session.id)?.revision;
        const welcome = welcomeChat.current?.id === session.id ? welcomeChat.current : undefined;
        const result = await patchChat(action, session.id, { ...fields, revision, welcome });
        if (welcome) welcomeChat.current = null;
        if (action === 'open') {
          if (document.hidden || !workspaceRef.current?.getClientRects().length) return null;
          closeProtectedChat();
          privateAccess.current = { id: result.id, pin: fields.pin, revision };
        }
        return result;
      });
      if (!chat) return;
      if (action === 'open') {
        setOpenPrivate(chat);
        setCurrentSessionId(chat.id);
        if (isMobile) setIsSidebarOpen(false);
        return;
      }
      replaceHistory(sessionsRef.current.map(s => s.id === chat.id ? chat : s));
      if (action === 'lock' || action === 'removeLock') {
        if (chat.id === currentSessionId) closeProtectedChat();
        setHistorySearch('');
        setCollapsedGroups({});
      }
      if (action === 'pin') {
        setCollapsedGroups({});
        if (chat.pinnedAt) historyList.current?.scrollTo({ top: 0 });
      }
      if (action === 'project' && projectFilter) setProjectFilter(chat.project || '');
    } finally {
      setSavingAction(false);
    }
  };

  const organizeChat = (action, session) => {
    if (!canOrganize || savingAction) return;
    if (action === 'close') return closeProtectedChat();
    if (action === 'pin') {
      applyChatAction('pin', session, { pinned: !session.pinnedAt }).catch(err => setHistoryError(err.message));
      return;
    }
    if (action !== 'project') endVoiceSession();
    setChatDialog({ action, session });
  };

  const selectChat = (session) => {
    if (session.locked && openPrivate?.id !== session.id) {
      organizeChat('open', session);
      return;
    }
    if (openPrivate && openPrivate.id !== session.id) closeProtectedChat();
    setCurrentSessionId(session.id);
    if (isMobile) setIsSidebarOpen(false);
  };

  const activeChatSessions = sessions.filter(s => !s.isDeleted);
  const deletedChatSessions = sessions.filter(s => s.isDeleted);
  const searchTrimmed = historySearch.trim().toLowerCase();
  const historyMatches = new Map();
  const projects = [...new Set(activeChatSessions.map(s => s.project).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const activeProject = projects.includes(projectFilter) ? projectFilter : '';
  const visibleSessions = showTrash ? deletedChatSessions : activeProject
    ? activeChatSessions.filter(s => s.project === activeProject) : activeChatSessions;
  const filteredSidebarSessions = visibleSessions.filter((s) => {
    if (!searchTrimmed) return true;
    if (s.locked) return false;
    if (String(s.title || '').toLowerCase().includes(searchTrimmed)) return true;
    const match = Array.isArray(s.messages) && s.messages.find(m =>
      typeof m.content === 'string' && m.content.toLowerCase().includes(searchTrimmed)
    );
    if (match) historyMatches.set(s.id, match.content);
    return Boolean(match);
  });
  const historyGroups = showTrash ? [{ label: 'Deleted chats', items: filteredSidebarSessions }] : [
    { label: 'Pinned', items: filteredSidebarSessions.filter(s => s.pinnedAt)
      .sort((a, b) => b.pinnedAt.localeCompare(a.pinnedAt)) },
    { label: 'Private', items: filteredSidebarSessions.filter(s => s.locked && !s.pinnedAt) },
    ...groupSessionsByIstDate(filteredSidebarSessions.filter(s => !s.locked && !s.pinnedAt))
  ].filter(group => group.items.length);
  const historyCount = visibleSessions.length;
  const updateHistorySearch = (value) => {
    setHistorySearch(value);
    historyList.current?.scrollTo({ top: 0 });
  };

  return (
    <div ref={workspaceRef} className="swan-ai-pro flex h-full w-full bg-surface text-ink overflow-hidden relative">
      <style>{`
        @layer components {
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
        .swan-mail-chooser {
          width: min(370px, 92vw);
          box-sizing: border-box;
          margin: auto;
          padding: 1.15rem;
          border: 1px solid var(--border-light);
          border-radius: 16px;
          background: var(--bg-surface);
          color: var(--text-primary);
          box-shadow: 0 18px 55px rgba(0,0,0,.2);
          font-size: 1rem;
        }
        .swan-mail-chooser::backdrop { background: rgba(15,23,42,.42); }
        .swan-mail-chooser p { margin: .35rem 0 1rem; font-size: .82rem; color: var(--text-secondary); }
        .swan-ai-email-card .swan-mail-chooser a {
          display: flex;
          align-items: center;
          gap: .65rem;
          min-height: 46px;
          padding: .55rem .75rem;
          margin-top: .45rem;
          border: 1px solid var(--border-light);
          border-radius: 10px;
          font-size: .87rem;
          font-weight: 600;
          color: var(--text-primary);
          text-decoration: none;
        }
        .swan-mail-chooser a svg:last-child { margin-left: auto; color: var(--text-secondary); }
        .swan-ai-email-card .swan-mail-chooser a:is(:hover, :focus-visible) {
          background: var(--bg-primary);
          border-color: var(--accent-color);
        }
        .swan-mail-chooser button.swan-ai-mini-btn { display: block; margin: 1rem 0 0 auto; padding: .5rem .9rem; }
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
        .swan-voice-picker { position: relative; }
        .swan-voice-trigger, .swan-voice-row button {
          display: flex;
          align-items: center;
          gap: 0.45rem;
          cursor: pointer;
          background: transparent;
          color: var(--text-primary);
          border: none;
          font-size: 0.78rem;
        }
        .swan-voice-trigger {
          justify-content: space-between;
          min-width: 9.5rem;
          padding: 0.35rem 0.7rem;
          border-radius: 20px;
          border: 1px solid var(--border-light);
          background: var(--bg-surface);
        }
        .swan-voice-list {
          position: absolute;
          z-index: 40;
          top: calc(100% + 0.4rem);
          right: 0;
          width: min(18rem, 85vw);
          padding: 0.35rem;
          border: 1px solid var(--border-light);
          border-radius: 14px;
          background: var(--bg-surface);
          box-shadow: 0 10px 32px rgba(0,0,0,0.16);
        }
        .swan-voice-scroll { max-height: min(34rem, 52dvh); overflow-y: auto; overscroll-behavior: contain; }
        .swan-voice-row { display: flex; align-items: center; border-radius: 9px; padding-right: 0.25rem; }
        .swan-voice-row:hover { background: var(--bg-primary); }
        .swan-voice-row[data-selected="true"] { background: var(--nav-active-bg, var(--bg-primary)); }
        .swan-voice-row button:first-child { flex: 1; min-height: 42px; padding: 0.45rem; text-align: left; }
        .swan-voice-row button[aria-pressed="true"] { color: var(--accent-color); font-weight: 600; }
        .swan-voice-row .swan-voice-play {
          color: var(--accent-color);
          border: 1px solid var(--border-light);
          border-radius: 16px;
          min-width: 4.5rem;
          min-height: 32px;
          justify-content: center;
          background: var(--bg-surface);
        }
        .swan-voice-row .swan-voice-play:hover:not(:disabled) { background: var(--accent-color); color: white; }
        .swan-voice-row button:disabled { opacity: 0.5; cursor: default; }
        .swan-voice-row button:focus-visible { outline: 2px solid var(--accent-color); outline-offset: -2px; }
        .swan-voice-error { padding: 0.6rem; font-size: 0.8rem; color: var(--text-primary); }
        @media (max-width: 768px) {
          .swan-voice-list { left: 0; right: auto; }
          .swan-voice-row button:first-child { min-height: 48px; }
          .swan-voice-row .swan-voice-play { min-height: 40px; }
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
          margin: 0 !important;
          border: 0 !important;
          border-radius: 0 !important;
        }
        @media (max-width: 639px) {
          .swan-ai-table-card {
            margin: 0.5rem 0;
            border-radius: 10px;
          }
          .swan-ai-table-toolbar {
            padding: 0.45rem 0.55rem;
            gap: 0.375rem;
          }
          .swan-ai-card-actions {
            width: 100%;
            gap: 0.35rem;
          }
          .swan-ai-mini-btn {
            padding: 0.25rem 0.5rem;
            font-size: 0.72rem;
          }
          .swan-ai-table-card th,
          .swan-ai-table-card td {
            white-space: normal !important;
            padding: 0.45rem 0.55rem;
            font-size: 0.8rem;
          }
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
        .swan-ai-sidebar {
          --history-tint: color-mix(in srgb, var(--accent-color) 9%, var(--bg-surface));
          --history-border: color-mix(in srgb, var(--accent-color) 23%, var(--bg-surface));
          --history-ink: color-mix(in srgb, var(--accent-color) 78%, var(--text-primary));
          position: relative;
          width: clamp(282px, 23vw, 316px);
          background: var(--bg-surface);
          border-right: 1px solid var(--border-light);
          display: flex;
          flex-flow: column nowrap;
          flex-shrink: 0;
          overflow: hidden;
          transition: width .2s ease;
        }
        .swan-ai-sidebar[data-mobile=true] {
          position: fixed; inset: 0 auto 0 0; z-index: 999;
          width: min(336px, 90vw);
          box-shadow: 8px 0 30px #0002;
        }
        .swan-ai-sidebar[data-open=false] { width: 0; border: 0; visibility: hidden; }
        .swan-ai-sidebar button {
          display: inline-flex; align-items: center; justify-content: center; gap: 7px;
          font: inherit; border: 0; background: transparent; color: inherit;
          cursor: pointer; padding: 0; box-shadow: none; border-radius: 8px;
        }
        .swan-ai-sidebar button:focus-visible { outline: 2px solid var(--accent-color); outline-offset: -2px; }
        .swan-ai-sidebar svg { flex-shrink: 0; }
        .swan-ai-sidebar .history-head { flex: none; padding: 16px 14px 13px; display: grid; gap: 10px; border-bottom: 1px solid var(--border-light); }
        .swan-ai-sidebar .history-heading, .swan-ai-sidebar .history-search, .swan-ai-sidebar .history-rename, .swan-ai-sidebar .history-line, .swan-ai-sidebar .history-meta, .swan-ai-sidebar .history-actions, .swan-ai-sidebar .history-retention {
          display: flex; align-items: center; min-width: 0;
        }
        .swan-ai-sidebar .history-heading { gap: 8px; margin-bottom: 3px; }
        .swan-ai-sidebar .history-heading h2 { margin: 0; color: var(--text-primary); font-size: 0.94rem; font-weight: 700; letter-spacing: -.02em; }
        .swan-ai-sidebar .history-symbol, .swan-ai-sidebar .history-count { display: inline-grid; place-items: center; background: var(--history-tint); color: var(--history-ink); }
        .swan-ai-sidebar .history-symbol { width: 31px; height: 31px; border-radius: 10px; }
        .swan-ai-sidebar .history-count { border-radius: 20px; padding: 2px 7px; min-width: 22px; font-size: .71rem; font-weight: 650; line-height: 1.45; }
        .swan-ai-sidebar button.history-icon { width: 30px; height: 30px; flex: none; margin-left: auto; color: var(--text-secondary); }
        .swan-ai-sidebar button.history-icon:is(:hover, [aria-expanded=true]) { color: var(--history-ink); background: var(--history-tint); }
        .swan-ai-sidebar button.history-new {
          width: 100%; min-height: 39px; border-radius: 10px; color: white;
          background: linear-gradient(115deg, var(--accent-color), color-mix(in srgb, var(--accent-color) 86%, black));
          font-weight: 650; font-size: .85rem;
          box-shadow: 0 3px 8px color-mix(in srgb, var(--accent-color) 17%, transparent);
        }
        .swan-ai-sidebar button.history-new:hover { filter: brightness(1.08); }
        .swan-ai-sidebar .history-search, .swan-ai-sidebar .history-rename {
          gap: 7px; border: 1px solid var(--border-light); border-radius: 10px;
          background: var(--bg-primary); padding: 0 6px 0 11px; color: var(--text-secondary); min-height: 38px;
        }
        .swan-ai-sidebar .history-search:focus-within, .swan-ai-sidebar .history-rename:focus-within {
          border-color: var(--accent-color); background: var(--bg-surface); box-shadow: 0 0 0 3px var(--history-tint);
        }
        .swan-ai-sidebar .history-search input, .swan-ai-sidebar .history-rename input {
          flex: 1; width: 100%; min-width: 0; min-height: 0; height: 34px; margin: 0;
          border: 0 !important; background: transparent !important; box-shadow: none !important;
          outline: none; padding: 0 !important; font-size: .8rem; color: var(--text-primary);
        }
        .swan-ai-sidebar .history-search input::placeholder { color: var(--text-secondary); opacity: .8; }
        .swan-ai-sidebar .history-result { font-size: .74rem; color: var(--text-secondary); }
        .swan-ai-sidebar .history-scroll { flex: 1; min-height: 0; overflow: hidden auto; overscroll-behavior: contain; scrollbar-width: thin; padding: 5px 10px 14px; }
        .swan-ai-sidebar .history-group + .history-group { margin-top: 6px; }
        .swan-ai-sidebar button.history-group-label {
          width: 100%; padding: 10px 9px 7px; justify-content: start;
          color: var(--text-secondary); font-size: .69rem; text-transform: uppercase; font-weight: 700; letter-spacing: .065em;
        }
        .swan-ai-sidebar .history-group-label span { font-size: .68rem; font-variant-numeric: tabular-nums; opacity: .8; }
        .swan-ai-sidebar .history-group-label svg { margin-left: auto; }
        .swan-ai-sidebar .history-group-label[aria-expanded=false] svg { transform: rotate(-90deg); }
        .swan-ai-sidebar .history-group-label:disabled { cursor: default; opacity: 1; }
        .swan-ai-sidebar .history-entry { position: relative; border: 1px solid transparent; border-radius: 12px; margin: 2px 0; padding-right: 5px; }
        .swan-ai-sidebar .history-entry:hover, .swan-ai-sidebar .history-entry[data-expanded=true], .swan-ai-sidebar button.history-group-label:enabled:hover, .swan-ai-sidebar .history-footer button:hover {
          background: var(--bg-primary);
        }
        .swan-ai-sidebar .history-entry[data-active=true] { background: var(--history-tint); border-color: var(--history-border); }
        .swan-ai-sidebar .history-entry[data-active=true]::before {
          content: ''; position: absolute; left: 0; top: 12px; bottom: 12px; width: 3px;
          background: var(--accent-color); border-radius: 0 4px 4px 0;
        }
        .swan-ai-sidebar .history-line .history-content {
          display: flex; flex: 1; flex-direction: column; align-items: stretch; min-width: 0;
          padding: 10px 4px 10px 12px; text-align: left; gap: 5px;
        }
        .swan-ai-sidebar .history-title, .swan-ai-sidebar .history-snippet {
          display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden;
          overflow-wrap: anywhere; font-size: .84rem; font-weight: 550; line-height: 1.4; color: var(--text-primary);
        }
        .swan-ai-sidebar .history-entry[data-active=true] .history-title { color: var(--history-ink); font-weight: 700; }
        .swan-ai-sidebar .history-snippet { color: var(--text-secondary); font-size: .76rem; font-weight: 400; }
        .swan-ai-sidebar .history-content mark { background: #ffdf81; color: #493213; border-radius: 3px; }
        .swan-ai-sidebar .history-meta, .swan-ai-sidebar .history-meta time { gap: 5px; font-size: .7rem; color: var(--text-secondary); line-height: 1.4; font-weight: 450; }
        .swan-ai-sidebar .history-meta time { display: inline-flex; align-items: center; margin-left: 8px; font-variant-numeric: tabular-nums; }
        .swan-ai-sidebar .history-actions { justify-content: space-around; flex-wrap: wrap; border-top: 1px solid var(--border-light); margin: 0 3px 4px 8px; padding-top: 4px; }
        .swan-ai-sidebar .history-actions button { min-height: 32px; gap: 5px; padding: 4px; color: var(--history-ink); font-size: .74rem; font-weight: 600; }
        .swan-ai-sidebar .history-actions .history-danger { color: color-mix(in srgb, #ed3333 72%, var(--text-primary)); }
        .swan-ai-sidebar .history-actions button:hover { background: var(--bg-surface); }
        .swan-ai-sidebar .history-marker { vertical-align: middle; margin-right: 6px; color: var(--accent-color); }
        .swan-ai-sidebar .history-project, .swan-ai-sidebar .history-project-filter {
          display: flex; align-items: center; gap: 6px; color: var(--history-ink);
          font-size: .73rem; font-weight: 600;
        }
        .swan-ai-sidebar .history-project span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .swan-ai-sidebar .history-project-filter { padding: 0 9px; background: var(--history-tint); border-radius: 9px; }
        .swan-ai-sidebar .history-project-filter select {
          font: inherit; min-width: 0; flex: 1; padding: 8px 0; border: 0; color: inherit; background: transparent;
        }
        .swan-ai-sidebar .history-project-filter option { background: var(--bg-surface); color: var(--text-primary); }
        .swan-ai-sidebar .history-actions { display: grid; grid-template-columns: 1fr 1.5fr; gap: 2px; }
        .swan-ai-sidebar .history-actions button { justify-content: flex-start; padding: 7px; text-align: left; }
        .swan-ai-sidebar .history-actions button:last-child:nth-child(odd) { grid-column: 1 / -1; }
        .swan-ai-sidebar button:disabled { opacity: .55; cursor: default; }
        .assistant-chat-action {
          margin: auto; width: min(380px, 92vw); padding: 20px; border-radius: 18px; box-sizing: border-box;
          border: 1px solid var(--border-light); background: var(--bg-surface); color: var(--text-primary);
          box-shadow: 0 18px 55px #0003;
        }
        .assistant-chat-action::backdrop { background: #0f172a66; }
        .assistant-chat-action form { display: grid; grid-template-columns: minmax(0, 1fr); gap: 14px; }
        .assistant-chat-action h3, .assistant-chat-action footer, .assistant-chat-action .project-switch,
        .assistant-private-status { display: flex; align-items: center; gap: 8px; }
        .assistant-chat-action h3 { margin: 0; font-size: 1.05rem; }
        .assistant-chat-action p, .assistant-chat-action small {
          color: var(--text-secondary); font-size: .82rem; white-space: normal; overflow-wrap: anywhere; margin: 0; line-height: 1.5;
        }
        .assistant-chat-action label { display: grid; gap: 6px; color: var(--text-primary); font-size: .82rem; font-weight: 600; }
        .assistant-chat-action input, .assistant-chat-action select, .assistant-chat-action button {
          padding: 10px; border-radius: 9px; border: 1px solid var(--border-light);
          background: var(--bg-surface); color: var(--text-primary); font: inherit; min-width: 0;
        }
        .assistant-chat-action input[type=password] { letter-spacing: .5em; font-size: 1.1rem; }
        .assistant-chat-action footer { justify-content: end; }
        .assistant-chat-action button { cursor: pointer; font-size: .82rem; font-weight: 600; }
        .assistant-chat-action .project-switch button { flex: 1; }
        .assistant-chat-action button:is([type=submit], [aria-pressed=true]) { background: var(--accent-color); color: white; }
        .assistant-chat-action [role=alert], .assistant-history-error { color: #dc4141; font-size: .82rem; }
        .assistant-history-error { padding: 8px 14px; }
        .assistant-locked { flex: 1; display: grid; place-content: center; justify-items: center; gap: 16px; }
        .assistant-locked > svg { color: var(--accent-color); }
        .assistant-locked button.swan-ai-mini-btn { padding: 10px 18px; background: var(--accent-color); border: 0; }
        .assistant-private-status { justify-content: center; padding: 6px; font-size: .78rem; background: var(--bg-primary); }

        .swan-ai-sidebar .history-rename { gap: 2px; margin: 6px 2px; }
        .swan-ai-sidebar .history-footer { padding: 8px 12px; flex: none; border-top: 1px solid var(--border-light); }
        .swan-ai-sidebar .history-footer button { justify-content: start; padding: 11px; width: 100%; font-size: .81rem; font-weight: 600; color: var(--text-secondary); }
        .swan-ai-sidebar .history-footer .history-count { margin-left: auto; }
        .swan-ai-sidebar .history-retention { padding: 10px 15px; gap: 8px; font-size: .73rem; background: var(--history-tint); color: var(--history-ink); }
        .swan-ai-sidebar .history-empty { display: grid; justify-items: center; gap: 10px; padding: 3rem 0; color: var(--text-secondary); font-size: .83rem; }
        .swan-ai-sidebar .history-empty button { color: var(--history-ink); font-weight: 600; padding: 6px; }
        @media (max-width: 768px) {
          .swan-ai-sidebar button.history-icon { width: 40px; height: 40px; }
          .swan-ai-sidebar .history-actions button { min-height: 42px; }
          .swan-ai-sidebar .history-group-label { min-height: 40px; }
        }
        }
      `}</style>
      
      {/* Mobile Sidebar Overlay / Backdrop */}
      {isMobile && isSidebarOpen && (
        <div 
          onClick={() => setIsSidebarOpen(false)}
          className="fixed inset-0 bg-black/50 z-[998] backdrop-blur-[2px]"
        />
      )}

      <aside
        className="swan-ai-sidebar"
        aria-label="Chat history"
        inert={!isSidebarOpen}
        data-mobile={isMobile}
        data-open={isSidebarOpen}
        onKeyDown={(e) => {
          if (e.key !== 'Escape' || e.nativeEvent.isComposing) return;
          if (renamingSessionId) setRenamingSessionId(null);
          else if (historySearch) updateHistorySearch('');
          else setIsSidebarOpen(false);
        }}
      >
        <div className="history-head">
          <div className="history-heading">
            <span className="history-symbol">{showTrash ? <Trash2 size={17} /> : <MessagesSquare size={18} />}</span>
            <h2>{showTrash ? 'Recycle Bin' : 'Conversations'}</h2>
            <span className="history-count">{historyCount}</span>
            <button type="button" data-flat="true" className="history-icon" onClick={() => setIsSidebarOpen(false)}
              title="Collapse Sidebar" aria-label="Collapse Sidebar">
              {isMobile ? <X size={19} /> : <PanelLeftClose size={17} />}
            </button>
          </div>
          <button type="button" className="history-new" data-flat="true" disabled={!isHistoryLoaded || savingAction || !!historyError} onClick={createNewSession}>
            <Plus size={17} strokeWidth={2.4} /> New Chat
          </button>
          <div className="history-search">
            <Search size={16} />
            <input
              ref={historyInput}
              type="text"
              aria-label={showTrash ? 'Search recycle bin' : 'Search chats and messages'}
              placeholder={showTrash ? 'Search recycle bin…' : 'Search chats and messages…'}
              value={historySearch}
              onChange={e => updateHistorySearch(e.target.value)}
            />
            {historySearch && (
              <button type="button" data-flat="true" className="history-icon" aria-label="Clear search"
                onClick={() => { updateHistorySearch(''); historyInput.current?.focus(); }}>
                <X size={15} />
              </button>
            )}
          </div>
          {canOrganize && !showTrash && projects.length > 0 && (
            <label className="history-project-filter">
              <Folder size={15} />
              <select aria-label="Filter by project" value={activeProject} onChange={e => {
                setProjectFilter(e.target.value);
                setCollapsedGroups({});
                updateHistorySearch('');
              }}>
                <option value="">All projects</option>
                {projects.map(project => <option key={project} value={project}>{project}</option>)}
              </select>
            </label>
          )}
          {searchTrimmed && (
            <span className="history-result" role="status">
              {filteredSidebarSessions.length} of {historyCount} {historyCount === 1 ? 'chat' : 'chats'}
            </span>
          )}
        </div>

        {showTrash && <div className="history-retention"><Clock3 size={14} /> Deleted chats are kept for 30 days.</div>}
        <div className="history-scroll" ref={historyList}>
          {filteredSidebarSessions.length === 0 ? (
            <div className="history-empty">
              {searchTrimmed ? <SearchX size={26} /> : showTrash ? <Trash2 size={26} /> : <MessagesSquare size={26} />}
              <strong>{searchTrimmed ? 'No chats found' : showTrash ? 'Recycle Bin is empty' : 'No conversations yet'}</strong>
              {searchTrimmed && (
                <button type="button" data-flat="true" onClick={() => {
                  updateHistorySearch('');
                  historyInput.current?.focus();
                }}>Clear search</button>
              )}
            </div>
          ) : historyGroups.map(({ label, items }) => {
            const collapsed = !searchTrimmed && !!collapsedGroups[label];
            return (
              <section key={label} aria-label={label} className="history-group">
                <button type="button" data-flat="true" className="history-group-label"
                  aria-expanded={!collapsed} disabled={!!searchTrimmed}
                  onClick={() => setCollapsedGroups(prev => ({ ...prev, [label]: !prev[label] }))}>
                  {label} <span>{items.length}</span>
                  {!searchTrimmed && <ChevronDown size={14} />}
                </button>
                {!collapsed && items.map(session => renamingSessionId === session.id ? (
                  <form className="history-rename" key={session.id}
                    onSubmit={e => { e.preventDefault(); saveTitle(session.id); }}
                    onBlur={e => {
                      if (!e.currentTarget.contains(e.relatedTarget)) saveTitle(session.id);
                    }}>
                    <input autoFocus aria-label="Chat title" value={newTitle} onChange={e => setNewTitle(e.target.value)} />
                    <button type="submit" data-flat="true" className="history-icon" aria-label="Save title"
                      onMouseDown={e => e.preventDefault()}><Check size={16} /></button>
                    <button type="button" data-flat="true" className="history-icon" aria-label="Cancel rename"
                      onMouseDown={e => e.preventDefault()} onClick={() => setRenamingSessionId(null)}><X size={16} /></button>
                  </form>
                ) : (
                  <HistoryEntry
                    key={session.id}
                    session={session}
                    active={!showTrash && session.id === currentSessionId}
                    group={label}
                    query={searchTrimmed}
                    snippet={historyMatches.get(session.id)}
                    organize={canOrganize ? organizeChat : null}
                    busy={savingAction || isTyping || !!historyError}
                    unlocked={openPrivate?.id === session.id}
                    onOpen={() => selectChat(session)}
                    onRename={() => { setNewTitle(session.title || ''); setRenamingSessionId(session.id); }}
                    onTrash={event => softDeleteSession(event, session.id)}
                    onRestore={event => restoreSession(event, session.id)}
                    onDelete={event => hardDeleteSession(event, session.id)}
                  />
                ))}
              </section>
            );
          })}
        </div>
        <div className="history-footer">
          <button type="button" data-flat="true" onClick={() => {
            setShowTrash(!showTrash);
            setProjectFilter('');
            setCollapsedGroups({});
            updateHistorySearch('');
          }}>
            {showTrash ? <ArrowLeft size={16} /> : <Trash2 size={16} />}
            {showTrash ? 'Back to conversations' : 'Recycle Bin'}
            {!showTrash && <span className="history-count">{deletedChatSessions.length}</span>}
          </button>
        </div>
      </aside>
      {/* Main Chat Area */}
      <div 
        onDrop={handleDrop}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        className={`flex-1 flex flex-col relative h-full w-full min-w-0 transition-colors duration-200 ${
          isDragging ? 'bg-emerald-500/10' : 'bg-transparent'
        }`}
      >
        {!isHistoryLoaded ? (
          <PremiumProgressLoader message="Loading Chat History" active={!isHistoryLoaded} />
        ) : (
          <>
        {isDragging && (
          <div className="absolute inset-0 z-50 flex items-center justify-center bg-surface/85 backdrop-blur-xs border-2 border-dashed border-emerald-500 m-4 rounded-2xl">
            <div className="text-center text-emerald-500">
              <Camera size={48} className="mx-auto mb-4" />
              <h2 className="m-0 text-xl font-bold">Drop files here to upload</h2>
            </div>
          </div>
        )}
        
        {/* Header */}
        <div className="ai-mobile-header px-2.5 py-2 sm:px-4 sm:py-3 flex items-center justify-between border-0 border-b border-solid border-line bg-surface flex-wrap gap-2">
          <div className="flex items-center gap-3">
            <button 
              type="button"
              aria-label="Toggle conversations"
              aria-expanded={isSidebarOpen}
              onClick={() => setIsSidebarOpen(!isSidebarOpen)}
              className="bg-transparent border-0 cursor-pointer text-muted hover:text-ink p-1 rounded-lg transition flex items-center justify-center"
            >
              <Menu size={20} />
            </button>
            <h2 className="text-base md:text-lg font-semibold m-0 text-ink flex items-center gap-2">
              <Bot size={22} className="text-accent shrink-0" /> AI Chatbot
            </h2>
            {userCompany && (
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-blue-500/10 text-accent text-xs font-semibold border border-solid border-blue-500/20">
                🏢 {userCompany}
              </span>
            )}
          </div>
          
          {/* Voice Settings & Toggle */}
          <div className="ai-mobile-controls flex items-center gap-2 flex-wrap">
            <AssistantVoicePicker
              selected={selectedVoice}
              preview={isPreviewing ? speakingIndex : null}
              busy={isTyping || (speakingIndex !== null && !isPreviewing) || (isListening && !isVoiceSession)}
              error={previewFailed ? voiceIssue.message : null}
              onSelect={setSelectedVoice}
              onPreview={(id) => {
                if (speakingIndex !== id) prepareVoiceAudio();
                speak(VOICE_SAMPLE, id);
              }}
              onClose={() => {
                if (!isPreviewing && !previewFailed) return;
                stopSpeaking();
                setVoiceIssue(null);
                if (isVoiceSessionRef.current && resumeAfterPreviewRef.current) toggleListening(true);
              }}
            />

            {assignedModels.length > 0 && (
              <div className="relative flex items-center">
                <select 
                  value={selectedAiModel} 
                  onChange={(e) => setSelectedAiModel(e.target.value)}
                  className="appearance-none bg-raised border border-solid border-line rounded-full py-1.5 pr-7 pl-3 text-xs text-accent cursor-pointer outline-none font-semibold"
                  title="Select AI Model"
                >
                  {assignedModels.map(model => (
                    <option key={model} value={model}>{model}</option>
                  ))}
                </select>
                <Bot size={12} className="absolute right-2.5 pointer-events-none text-accent" />
              </div>
            )}
          </div>
        </div>

        {historyError && <div role="alert" className="assistant-history-error">{historyError}</div>}
        {openPrivate && (
          <div className="assistant-private-status">
            <LockKeyholeOpen size={15} /> Unlocked for this chat
            <button type="button" className="swan-ai-mini-btn" onClick={closeProtectedChat}>
              <LockKeyhole size={14} /> Lock now
            </button>
          </div>
        )}
        {!currentSession ? (
          <div className="assistant-locked">
            {selectedChat?.locked ? <>
              <LockKeyhole size={34} />
              <strong>This chat is locked</strong>
              <button type="button" className="swan-ai-mini-btn swan-ai-mini-btn-primary"
                onClick={() => organizeChat('open', selectedChat)}>Unlock chat</button>
            </> : !historyError && (
              <button type="button" className="swan-ai-mini-btn" onClick={createNewSession}><Plus size={16} /> New Chat</button>
            )}
          </div>
        ) : <>
        {/* Messages */}
        <div 
          ref={messagesContainerRef}
          className="flex-1 overflow-y-auto px-2 sm:px-3 pt-3 sm:pt-6 pb-[165px] sm:pb-[140px] w-full min-w-0"
        >
          <div className="max-w-[850px] mx-auto flex flex-col gap-3.5 sm:gap-5 w-full min-w-0">
            {messages.length === 1 && messages[0].role === 'ai' && (
               <div className="text-center pt-4 md:pt-10 pb-4 md:pb-6 text-muted">
                  <Sparkles size={44} className="opacity-25 mx-auto mb-3.5 text-accent" />
                  <h3 className="text-base md:text-2xl font-semibold text-ink m-0 mb-2 md:mb-1.5">How can I help you today?</h3>
                  <p className="hidden md:block text-sm text-muted m-0 mb-6">
                    Connected to Leads, Orders, Complaints, Field Force, Attendance, Checklists, Delegation, Party Master & Knowledge Base
                  </p>
                  <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,150px),1fr))] sm:grid-cols-[repeat(auto-fit,minmax(210px,1fr))] gap-2 sm:gap-2.5 max-w-[760px] mx-auto text-left">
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
                        className={`crm-saas-card-interactive px-2.5 py-2 md:px-3.5 md:py-2.5 rounded-xl border border-solid border-line bg-raised text-ink text-xs md:text-[13px] font-medium text-left transition ${
                          isTyping ? 'cursor-not-allowed opacity-60' : 'cursor-pointer hover:border-accent'
                        }`}
                      >
                        {chip.label}
                      </button>
                    ))}
                  </div>
               </div>
            )}
            
            {messages.map((msg, index) => (
              <div key={index} className={`flex gap-2 sm:gap-4 w-full min-w-0 ${msg.role === 'user' ? 'flex-row-reverse' : 'flex-row'}`}>
                <div className={`w-8 h-8 rounded-full items-center justify-center shrink-0 text-white mt-1 ${
                  msg.role === 'user' ? 'flex bg-accent' : 'hidden sm:flex bg-violet-500'
                }`}>
                  {msg.role === 'user' ? <MessageSquare size={16} /> : <Bot size={18} />}
                </div>
                
                <div className={`min-w-0 text-[14px] md:text-[15px] leading-relaxed text-ink relative ${
                  msg.role === 'ai'
                    ? 'flex-1 w-full max-w-full bg-transparent border-0 py-0.5 sm:py-1 px-0 rounded-none rounded-br-2xl'
                    : 'max-w-[88%] sm:max-w-[85%] bg-raised border border-solid border-line px-3 py-2.5 sm:px-4 sm:py-3.5 rounded-2xl rounded-br-md'
                }`}>
                  {msg.role === 'ai' ? (
                    (() => {
                      let aiBodyText = msg.content.replace(/<speak>[\s\S]*?<\/speak>/gi, '').trim();
                      
                      return (
                        <div className="w-full min-w-0">
                          <div className="markdown-body w-full min-w-0 overflow-x-hidden">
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
                            <div className="flex flex-wrap gap-2 mt-2.5">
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
                    <div className="flex flex-col gap-2 min-w-0 w-full sm:min-w-[220px]">
                      <textarea 
                        value={editPrompt} 
                        onChange={(e) => setEditPrompt(e.target.value)} 
                        className="crm-saas-input w-full p-2 resize-none font-inherit text-sm" 
                        rows={3} 
                      />
                      <div className="flex gap-2 justify-end">
                        <button type="button" onClick={() => setEditingIndex(null)} className="crm-saas-btn-secondary px-3 py-1 text-xs cursor-pointer">Cancel</button>
                        <button type="button" onClick={() => saveEdit(index)} className="border-0 bg-violet-500 hover:bg-violet-600 text-white px-3 py-1 rounded-lg cursor-pointer text-xs font-semibold transition">Save & Resend</button>
                      </div>
                    </div>
                  ) : (
                    <div className="relative pr-5 break-words [overflow-wrap:anywhere]">
                      {msg.content}
                      <button 
                        type="button"
                        onClick={() => { setEditingIndex(index); setEditPrompt(msg.content); }}
                        className="absolute -right-1.5 -top-1.5 bg-surface border border-solid border-line rounded-full w-6 h-6 flex items-center justify-center cursor-pointer text-muted hover:text-ink opacity-80 hover:opacity-100 transition"
                        title="Edit Message"
                      >
                        <Pencil size={12} />
                      </button>
                    </div>
                  )}
                  
                  {msg.role !== 'ai' && msg.timestamp && (
                    <div className="text-xs md:text-[11px] text-muted mt-2 text-right tabular-nums">
                      {new Date(msg.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </div>
                  )}
                  
                  {/* Render UI Attachments if any */}
                  {msg.hasAttachments && msg.attachmentsData && (
                    <div className="mt-4 flex gap-2 flex-wrap">
                      {msg.attachmentsData.map((att, i) => (
                         <div key={i} className="p-2 bg-surface border border-solid border-line rounded-lg flex flex-col gap-2">
                            {att.type === 'image' ? (
                              <>
                                <img 
                                  src={att.url} 
                                  alt={att.name} 
                                  onClick={() => openFullScreen(att.url)}
                                  className="max-w-[200px] max-h-[200px] object-contain rounded cursor-zoom-in" 
                                />
                                <span className="text-xs text-muted max-w-[200px] truncate" title={att.name}>{att.name}</span>
                              </>
                            ) : (
                              <div className="flex items-center gap-2 text-ink">
                                <Paperclip size={14} />
                                <span className="text-xs max-w-[200px] truncate" title={att.name}>{att.name}</span>
                              </div>
                            )}
                         </div>
                      ))}
                    </div>
                  )}

                  {msg.role === 'ai' && (
                    <div className="flex items-center gap-2.5 mt-2.5 flex-wrap">
                      {msg.timestamp && (
                        <span className="text-xs md:text-[11.5px] text-muted tabular-nums">
                          {new Date(msg.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </span>
                      )}
                      <button 
                        type="button"
                        data-flat="true"
                        onClick={() => speak(msg.content, index)}
                        disabled={isVoiceSession && isTyping}
                        className={`swan-ai-mini-btn ${speakingIndex === index ? 'border-red-500 text-red-500' : ''}`}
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
                        className={`swan-ai-mini-btn ${copiedIndex === index ? 'border-emerald-500 text-emerald-500' : ''}`}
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
              <div className="flex gap-2.5 md:gap-6 items-center">
                <div className="w-8 h-8 rounded-full flex items-center justify-center bg-violet-500 text-white shrink-0">
                  <Bot size={18} />
                </div>
                <div className="flex items-center gap-2 text-muted text-sm">
                  <Loader2 size={16} className="spin" /> Thinking...
                </div>
              </div>
            )}
            <div ref={messagesEndRef} />
          </div>
        </div>

        {/* Floating Input Area */}
        <div className="absolute bottom-0 left-0 right-0 bg-gradient-to-t from-surface from-90% to-transparent pt-3 px-2 sm:px-3 pb-[max(0.65rem,env(safe-area-inset-bottom))] max-w-full">
          <div className="max-w-[850px] mx-auto relative w-full">
            
            {/* Attachments Preview */}
            {attachments.length > 0 && (
              <div className="flex gap-2 mb-2.5 flex-wrap pl-2">
                {attachments.map((att, i) => (
                  <div key={i} className="relative border border-solid border-line rounded-xl px-2.5 py-2 flex items-center gap-2 bg-surface shadow-xs">
                    {att.type === 'image' ? (
                      <img 
                        src={att.url} 
                        alt="upload" 
                        onClick={() => openFullScreen(att.url)}
                        className="w-8 h-8 object-cover rounded-md cursor-zoom-in" 
                      />
                    ) : ( <Paperclip size={16} className="text-muted" /> )}
                    <span className="text-xs max-w-[140px] truncate text-ink">{att.name}</span>
                    <button type="button" onClick={() => removeAttachment(i)} className="absolute -top-1.5 -right-1.5 bg-red-500 hover:bg-red-600 text-white border-0 rounded-full w-4 h-4 flex items-center justify-center cursor-pointer">
                      <X size={10} />
                    </button>
                  </div>
                ))}
              </div>
            )}

            {voiceIssue && !previewFailed && (
              <div role="alert" className="flex gap-2.5 items-center flex-wrap mx-2.5 mb-2 text-xs text-ink">
                <span>{voiceIssue.message}</span>
                {voiceIssue.text && (
                  <button type="button" className="swan-ai-mini-btn" onClick={() => {
                    prepareVoiceAudio();
                    speak(voiceIssue.text, voiceIssue.msgIndex);
                  }}>Retry audio</button>
                )}
                <button type="button" className="swan-ai-mini-btn" onClick={() => {
                  setVoiceIssue(null);
                  if (isVoiceSessionRef.current && voiceIssue.resumeMic) toggleListening(true);
                }}>{isVoiceSession && voiceIssue.resumeMic ? 'Resume listening' : 'Dismiss'}</button>
              </div>
            )}
            {/* Input Pill (2-row native-app layout on mobile, single-row on desktop) */}
            <form 
              onSubmit={handleSubmit} 
              className="bg-canvas rounded-2xl sm:rounded-3xl px-2.5 py-2 sm:py-1.5 flex flex-wrap sm:flex-nowrap items-end justify-between gap-1.5 border border-solid border-line focus-within:border-accent shadow-[0_4px_16px_rgba(15,23,42,0.06)] transition-colors w-full relative"
            >
              
              {/* Left Tools */}
              <div ref={screenshotMenuRef} className="flex gap-0.5 pb-0.5 sm:pb-1 pl-0.5 relative order-2 sm:order-none">
                <input type="file" ref={fileInputRef} className="hidden" onChange={handleFileUpload} accept="image/*,.txt,.csv,.json,.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx" />
                <button 
                  type="button" onClick={() => fileInputRef.current?.click()}
                  className="w-[34px] h-[34px] rounded-full bg-transparent text-muted hover:text-ink hover:bg-raised border-0 cursor-pointer flex items-center justify-center transition"
                  title="Attach File or Image"
                >
                  <Paperclip size={18} />
                </button>
                <button 
                  type="button"
                  onClick={takeScreenshot}
                  disabled={isCapturingWindow}
                  className={`w-[34px] h-[34px] rounded-full border-0 flex items-center justify-center transition ${
                    showScreenshotMenu
                      ? 'bg-raised text-accent'
                      : 'bg-transparent text-muted hover:text-ink hover:bg-raised'
                  } ${isCapturingWindow ? 'cursor-wait' : 'cursor-pointer'}`}
                  title={lastScreenCapture ? "Screenshot: Previous CRM Screen or Windows Mode" : "Capture Screen / Window (Windows Mode)"}
                >
                  {isCapturingWindow ? <Loader2 size={17} className="spin" /> : <Camera size={18} />}
                </button>

                {/* Dual-Mode Screenshot Picker Popover */}
                {showScreenshotMenu && (
                  <div className="crm-saas-modal absolute bottom-[calc(100%+12px)] left-0 w-[min(calc(100vw-24px),285px)] sm:w-[285px] p-2.5 z-[120] flex flex-col gap-2">
                    <div className="text-xs font-bold text-muted px-1">
                      Capture Screenshot
                    </div>

                    {lastScreenCapture && (
                      <button
                        type="button"
                        onClick={attachPreviousScreen}
                        className="flex items-center gap-2.5 p-2 rounded-xl border border-solid border-line bg-canvas hover:bg-raised text-ink cursor-pointer text-left transition"
                      >
                        <img
                          src={lastScreenCapture}
                          alt="Previous screen preview"
                          className="w-12 h-[34px] object-cover rounded-md border border-solid border-line shrink-0"
                        />
                        <div className="min-w-0">
                          <div className="text-xs font-semibold">Previous CRM Screen</div>
                          <div className="text-[11px] text-muted">Pichhle tab ka snapshot attach karein</div>
                        </div>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={captureWindowsScreen}
                      className="flex items-center gap-2.5 px-2.5 py-2 rounded-xl border border-solid border-blue-500/30 bg-blue-500/10 hover:bg-blue-500/15 text-ink cursor-pointer text-left transition"
                    >
                      <div className="w-[34px] h-[34px] rounded-lg bg-blue-600 text-white flex items-center justify-center shrink-0">
                        <Monitor size={17} />
                      </div>
                      <div className="min-w-0">
                        <div className="text-xs font-semibold">Windows / Screen Picker</div>
                        <div className="text-[11px] text-muted">Koi bhi Window, App ya Screen select karein</div>
                      </div>
                    </button>

                    <div className="text-[11px] text-muted px-1 pt-0.5">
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
                placeholder={!isVoiceSession ? "Message AI Chatbot..." : isTyping ? "Thinking..." :
                  speakingIndex !== null ? "Playing voice reply..." : isListening ? "Listening... Speak now" : "Mic paused"}
                className="order-1 sm:order-none basis-full sm:basis-auto w-full sm:w-auto sm:flex-1 py-1.5 sm:py-2.5 px-1.5 bg-transparent border-0 outline-none text-[15px] text-ink resize-none min-h-[38px] sm:min-h-[40px] max-h-[150px] overflow-y-hidden font-inherit leading-snug"
                rows={1}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); handleSubmit(e); }
                }}
              />
              
              {/* Right Tools: Mic + Voice Mode Icon + Send */}
              <div className="flex items-center gap-1 pb-0.5 sm:pb-1 pr-0.5 shrink-0 order-3 sm:order-none">
                <button 
                  type="button"
                  onClick={() => toggleListening(null)}
                  disabled={isPreviewing || (isVoiceSession && (isTyping || speakingIndex !== null))}
                  title={isListening ? "Stop Voice Recording" : "Voice Record (Speech to Text)"}
                  className={`w-[34px] h-[34px] rounded-full border-0 cursor-pointer flex items-center justify-center transition disabled:opacity-50 disabled:cursor-not-allowed ${
                    isListening
                      ? 'bg-red-500 text-white'
                      : 'bg-transparent text-muted hover:text-ink hover:bg-raised'
                  }`}
                >
                  {isListening ? <MicOff size={18} /> : <Mic size={18} />}
                </button>
                <button
                  type="button"
                  onClick={toggleVoiceSession}
                  disabled={!isVoiceSession && isTyping}
                  className={`w-[34px] h-[34px] rounded-full border border-solid cursor-pointer flex items-center justify-center transition disabled:opacity-50 disabled:cursor-not-allowed ${
                    isVoiceSession
                      ? 'pulse bg-red-500 text-white border-red-500'
                      : 'bg-surface text-muted border-line hover:text-ink hover:bg-raised'
                  }`}
                  title={isVoiceSession ? "Stop Voice Mode" : "Start Voice Mode"}
                >
                  <AudioLines size={18} />
                </button>
                <button 
                  type="submit" 
                  disabled={(!prompt.trim() && attachments.length === 0) || isTyping}
                  title="Send Message"
                  className={`w-[34px] h-[34px] rounded-full border-0 flex items-center justify-center transition ${
                    (!prompt.trim() && attachments.length === 0) || isTyping
                      ? 'bg-line text-muted cursor-not-allowed'
                      : 'bg-violet-500 hover:bg-violet-600 text-white cursor-pointer'
                  }`}
                >
                  <Send size={16} />
                </button>
              </div>
            </form>
            <div className="text-center text-[11.5px] text-muted mt-1.5">
              AI can make mistakes. Check important info.
            </div>
          </div>
        </div>
        </>}
        </>
        )}
      </div>

      {chatDialog && (
        <ChatActionDialog {...chatDialog} projects={projects} busy={savingAction}
          onDismiss={() => setChatDialog(null)} onApply={applyChatAction} />
      )}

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
          className={`fixed inset-0 bg-black/85 z-[9999] flex items-center justify-center p-8 overflow-hidden ${
            isDraggingImage ? 'cursor-grabbing' : 'cursor-grab'
          }`}
        >
          <img 
            src={fullScreenImage} 
            alt="Full screen preview" 
            draggable={false}
            onClick={(e) => e.stopPropagation()}
            className={`max-w-[90%] max-h-[90%] object-contain rounded-lg shadow-2xl ${
              isDraggingImage ? 'transition-none' : 'transition-transform duration-100'
            }`}
            style={{ transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoomLevel})` }}
          />
          <button 
            type="button"
            onClick={(e) => { e.stopPropagation(); setFullScreenImage(null); }}
            className="absolute top-4 right-4 bg-surface text-ink border border-solid border-line rounded-full w-10 h-10 flex items-center justify-center cursor-pointer shadow-lg z-[10000] hover:bg-raised transition"
          >
            <X size={24} />
          </button>
        </div>
      )}

      {/* Error Popup */}
      {errorPopup && (
        <div className="crm-saas-modal-backdrop z-[9999]">
          <div className="crm-saas-modal p-8 max-w-[400px] w-[90%] text-center flex flex-col items-center">
            <div className="text-red-500 mb-4 bg-red-500/12 p-4 rounded-full flex items-center justify-center">
              <AlertCircle size={36} />
            </div>
            <h3 className="m-0 mb-2 text-ink text-xl font-semibold">Token Limit Exceeded</h3>
            <p className="m-0 mb-6 text-muted leading-relaxed text-[15px]">
              {errorPopup}
            </p>
            <button 
              type="button"
              onClick={() => setErrorPopup(null)}
              className="border-0 bg-red-500 hover:bg-red-600 text-white py-3 px-6 rounded-xl font-semibold cursor-pointer w-full transition text-base"
            >
              Close
            </button>
          </div>
        </div>
      )}

    </div>
  );
}
