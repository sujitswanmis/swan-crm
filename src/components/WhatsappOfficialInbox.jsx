'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle, Clock, FileText, Image as ImageIcon, MessageSquare, Mic, Music,
  Plus, RefreshCw, Search, Send, Sparkles, Square, Upload, UserCheck, Video, X
} from 'lucide-react';
import { CRMToolbar, crmStyles } from '@/components/common/CRMDesignSystem';
import { assignOfficialChat, officialChatDirectory, readOfficialChat, replyOfficialChat } from '@/app/actions/whatsappOfficialOperations';
import { serviceWindow } from '@/lib/whatsappBspEngine';
import { createClient } from '@/utils/supabase/client';
import { fastSnapshot, rememberSnapshot, readSnapshot, writeSnapshot, signalUpdate, mergeChat } from '@/utils/whatsappOfficialCache';

const stamp = value => new Date(value).toLocaleString('en-IN',{timeZone:'Asia/Kolkata',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'});
const cursor = row => ({changed:row.changed,key:row.key});
const initials = label => String(label || '?').replace(/^\+/, '').split(/\s+/).slice(0, 2).map(w => w[0]).join('').toUpperCase() || '#';
const normalizeNumber = v => {
  const d = String(v || '').replace(/\D/g, '');
  return d.length === 10 ? '91' + d : d;
};
const countVars = body => {
  const nums = Array.from(String(body || '').matchAll(/\{\{\s*(\d+)\s*\}\}/g), m => Number(m[1]));
  return nums.length ? Math.min(20, Math.max(...nums)) : 0;
};
const windowRemaining = ts => {
  const opened = Date.parse(ts);
  if (!Number.isFinite(opened)) return '';
  const ms = opened + 86400000 - Date.now();
  if (ms <= 0) return '';
  const h = Math.floor(ms / 3600000);
  const m = Math.floor((ms % 3600000) / 60000);
  return `${h}h ${m}m left`;
};

const MODES = [
  { id: 'text', label: 'Text', icon: MessageSquare, requiresWindow: true },
  { id: 'template', label: 'Template', icon: Sparkles, requiresWindow: false },
  { id: 'image', label: 'Image', icon: ImageIcon, requiresWindow: true },
  { id: 'video', label: 'Video', icon: Video, requiresWindow: true },
  { id: 'document', label: 'Document', icon: FileText, requiresWindow: true },
  { id: 'audio', label: 'Audio', icon: Music, requiresWindow: true }
];

function Composer({ target, sender, phone, scope, ask, refresh, inbound, allowed, templates = [] }) {
  const draftKey = scope && scope + '/' + sender + '/draft/' + phone;
  const open = serviceWindow(inbound);
  const [selectedMode, setMode] = useState(open ? 'text' : 'template');
  const mode = !open ? 'template' : selectedMode;
  const [body, setBody] = useState(() => fastSnapshot(draftKey)?.text || '');
  const [mediaUrl, setMediaUrl] = useState('');
  const [caption, setCaption] = useState('');
  const [filename, setFilename] = useState('');
  const [templateId, setTemplateId] = useState('');
  const [language, setLanguage] = useState('');
  const [tplValues, setTplValues] = useState([]);
  const [uploading, setUploading] = useState(false);
  const [recording, setRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [audioPreview, setAudioPreview] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const mounted = useRef(true);
  const recorderRef = useRef(null);
  const streamRef = useRef(null);
  const recordTimerRef = useRef(null);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      clearInterval(recordTimerRef.current);
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        try { recorderRef.current.stop(); } catch {}
      }
      streamRef.current?.getTracks().forEach(tr => tr.stop());
    };
  }, []);

  const workspaceTemplates = useMemo(() =>
    templates.filter(t => {
      const wsMatch = !t.workspaceCode || t.workspaceCode === target.workspace ||
        (!target.workspace.includes('-') && t.workspaceCode.startsWith(target.workspace + '-'));
      const tag = t.company?.match(/\[([^\]]+)\]/)?.[1];
      const gwMatch = !tag || tag === target.provider;
      return wsMatch && gwMatch;
    }),
    [templates, target.workspace, target.provider]);
  const selectedTpl = useMemo(() =>
    workspaceTemplates.find(t => String(t.id) === String(templateId)) || null,
    [workspaceTemplates, templateId]);
  const varCount = useMemo(() => countVars(selectedTpl?.message_body), [selectedTpl]);

  const change = text => { setBody(text); rememberSnapshot(draftKey, { text }); };

  async function uploadMediaFile(file) {
    if (file.size > 16 * 1024 * 1024) { setNote('Choose a file under 16 MB.'); return; }
    setUploading(true);
    setNote('');
    try {
      const supabase = createClient();
      const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
      const path = `live_chat/${target.workspace}/${Date.now()}_${safeName}`;
      const { error: upErr } = await supabase.storage.from('whatsapp_media').upload(path, file);
      if (upErr) throw upErr;
      const { data: pub } = supabase.storage.from('whatsapp_media').getPublicUrl(path);
      setMediaUrl(pub.publicUrl);
      if (mode === 'document' && !filename) setFilename(file.name);
      setNote('Media uploaded and ready to send.');
    } catch {
      setNote('Could not upload file. You can paste a public HTTPS URL directly.');
    } finally {
      if (mounted.current) setUploading(false);
    }
  }

  async function handleFileUpload(e) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (audioPreview) { try { URL.revokeObjectURL(audioPreview); } catch {} setAudioPreview(''); }
    await uploadMediaFile(file);
  }

  async function startRecording() {
    if (recording || uploading || busy) return;
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setNote('Microphone recording is unavailable in this browser.');
      return;
    }
    setNote('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const preferred = ['audio/ogg;codecs=opus', 'audio/mp4', 'audio/mpeg', 'audio/webm;codecs=opus', 'audio/webm']
        .find(mime => typeof MediaRecorder.isTypeSupported === 'function' && MediaRecorder.isTypeSupported(mime));
      const recorder = preferred ? new MediaRecorder(stream, { mimeType: preferred }) : new MediaRecorder(stream);
      const chunks = [];
      recorder.ondataavailable = ev => { if (ev.data?.size > 0) chunks.push(ev.data); };
      recorder.onstop = async () => {
        clearInterval(recordTimerRef.current);
        stream.getTracks().forEach(tr => tr.stop());
        streamRef.current = null;
        if (!mounted.current) return;
        setRecording(false);
        const mime = recorder.mimeType || preferred || 'audio/webm';
        const ext = mime.includes('ogg') ? 'ogg' : mime.includes('mp4') ? 'm4a' : mime.includes('mpeg') ? 'mp3' : 'webm';
        const blob = new Blob(chunks, { type: mime });
        if (!blob.size) return;
        const preview = URL.createObjectURL(blob);
        setAudioPreview(prev => { if (prev) try { URL.revokeObjectURL(prev); } catch {} return preview; });
        const file = new File([blob], `voice_note_${Date.now()}.${ext}`, { type: mime.split(';')[0] });
        await uploadMediaFile(file);
      };
      recorderRef.current = recorder;
      setRecordSeconds(0);
      setRecording(true);
      recorder.start();
      recordTimerRef.current = setInterval(() => {
        setRecordSeconds(s => s + 1);
      }, 1000);
    } catch {
      setNote('Microphone permission denied or unavailable.');
      setRecording(false);
    }
  }

  function stopRecording() {
    clearInterval(recordTimerRef.current);
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    }
  }

  async function send() {
    if (!navigator.onLine) { setNote('Offline. Draft retained. Review and send when connected.'); return; }
    if (busy || !allowed) return;
    if (mode !== 'template' && !open) { setNote('Reply window closed. Switch to Template to message.'); return; }
    if (mode === 'text' && !body.trim()) return;
    if (['image', 'video', 'document', 'audio'].includes(mode) && !mediaUrl.trim()) {
      setNote('Upload a file or paste a public HTTPS media URL.');
      return;
    }
    if (mode === 'template' && !selectedTpl) { setNote('Select an approved template.'); return; }

    setBusy(true);
    try {
      const label = mode === 'template' ? `template "${selectedTpl.campaign_name || selectedTpl.template_name}"` : mode;
      if (!await ask(`Send ${label} to +${phone} from ${target.workspace}? This sends a real WhatsApp message and may use credits.`, 'Send message') || !mounted.current) return;
      const replyKey = Array.from(crypto.getRandomValues(new Uint8Array(16)), v => v.toString(16).padStart(2, '0')).join('');
      const payload = mode === 'text'
        ? { mode: 'text', text: body.trim() }
        : mode === 'template'
          ? { mode: 'template', templateId: selectedTpl.id, values: tplValues.slice(0, varCount), language: language.trim() || selectedTpl.wa_language || '' }
          : { mode, url: mediaUrl.trim(), caption: caption.trim(), filename: filename.trim() };
      const result = await replyOfficialChat({ ...target, sender, phone, replyKey, ...payload });
      if (result.success) {
        if (mode === 'text') change('');
        else if (mode === 'template') { setTplValues([]); }
        else {
          setMediaUrl(''); setCaption(''); setFilename('');
          if (audioPreview) { try { URL.revokeObjectURL(audioPreview); } catch {} setAudioPreview(''); }
        }
      }
      setNote(result.message || result.error);
      signalUpdate(scope);
      refresh();
    } catch { setNote('Message unconfirmed. Check provider history before retrying.'); }
    finally { setBusy(false); }
  }

  if (!allowed) {
    return <div className="wao-compose"><p style={{ margin: 0 }}>Read only for this gateway or role.</p></div>;
  }

  const acceptMap = { image: 'image/*', video: 'video/*', audio: 'audio/*', document: '.pdf,.doc,.docx,.xls,.xlsx,.txt,.csv' };

  return (
    <div className="wao-compose">
      <div className="wao-compose-modes max-md:flex-nowrap! max-md:overflow-x-auto! max-md:whitespace-nowrap! no-scrollbar [&_button]:shrink-0" role="group" aria-label="Message type">
        {MODES.map(m => {
          const Icon = m.icon;
          const locked = m.requiresWindow && !open;
          return (
            <button key={m.id} type="button" aria-pressed={mode === m.id} disabled={locked}
              title={locked ? '24h customer window closed — use Template' : m.label}
              onClick={() => { setMode(m.id); setNote(''); }}>
              <Icon size={13} /> {m.label}
            </button>
          );
        })}
        {!open && <span className="wao-pill" data-tone="closed">24h window closed · Template only</span>}
      </div>

      {mode === 'text' && (
        <div className="wao-compose-row" style={{ alignItems: 'flex-end' }}>
          <textarea aria-label="Reply" rows={2} disabled={busy} maxLength={4096} placeholder="Type a WhatsApp message…" value={body} onChange={e => change(e.target.value)} />
          <button type="button" className="wao-primary" disabled={busy || !body.trim()} onClick={send}
            style={{ display: 'inline-flex', alignItems: 'center', gap: 6, height: 42, padding: '0 16px', whiteSpace: 'nowrap', flexShrink: 0 }}>
            <Send size={14} /> {busy ? 'Sending…' : 'Send reply'}
          </button>
        </div>
      )}

      {['image', 'video', 'document', 'audio'].includes(mode) && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, width: '100%' }}>
          <div className="wao-compose-row">
            <input aria-label="Media HTTPS URL" className="w-full sm:w-auto min-w-0" placeholder={`Paste public HTTPS ${mode} URL or ${mode === 'audio' ? 'record / upload →' : 'upload →'}`} value={mediaUrl}
              onChange={e => setMediaUrl(e.target.value)} style={{ flex: '1 1 240px', height: 38 }} />
            {mode === 'audio' && (
              !recording ? (
                <button type="button" onClick={startRecording} disabled={uploading || busy}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '0 12px', height: 38, background: 'var(--bg-primary)', whiteSpace: 'nowrap', flexShrink: 0 }}>
                  <Mic size={14} style={{ color: '#dc2626' }} /> Record Voice
                </button>
              ) : (
                <button type="button" onClick={stopRecording}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '0 12px', height: 38, background: '#fef2f2', borderColor: '#fca5a5', color: '#dc2626', fontWeight: 600, whiteSpace: 'nowrap', flexShrink: 0 }}>
                  <Square size={12} fill="#dc2626" /> Stop ({Math.floor(recordSeconds / 60)}:{String(recordSeconds % 60).padStart(2, '0')})
                </button>
              )
            )}
            <label className={crmStyles.button} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '0 12px', height: 38, border: '1px solid var(--border-light)', background: 'var(--bg-primary)', cursor: uploading ? 'wait' : 'pointer', whiteSpace: 'nowrap', flexShrink: 0 }}>
              <Upload size={14} /> {uploading ? 'Uploading…' : 'Upload file'}
              <input type="file" accept={acceptMap[mode]} disabled={uploading || busy || recording} onChange={handleFileUpload} style={{ display: 'none' }} />
            </label>
            <button type="button" className="wao-primary" disabled={busy || uploading || recording || !mediaUrl.trim()} onClick={send}
              style={{ display: 'inline-flex', alignItems: 'center', gap: 6, height: 38, padding: '0 16px', whiteSpace: 'nowrap', flexShrink: 0 }}>
              <Send size={14} /> {busy ? 'Sending…' : `Send ${mode}`}
            </button>
          </div>
          {mode === 'audio' && audioPreview && (
            <div className="wao-compose-row">
              <audio controls src={audioPreview} style={{ height: 34, flex: '1 1 240px' }} />
              <button type="button" onClick={() => { URL.revokeObjectURL(audioPreview); setAudioPreview(''); setMediaUrl(''); }}
                style={{ padding: '0 10px', height: 34, fontSize: '.76rem' }}>Discard</button>
            </div>
          )}
          {mode !== 'audio' && (
            <div className="wao-compose-row">
              <input aria-label="Caption" placeholder="Caption (optional)" value={caption} onChange={e => setCaption(e.target.value)} style={{ flex: '1 1 200px', height: 36 }} />
              {mode === 'document' && <input aria-label="Filename" placeholder="Filename e.g. Invoice.pdf (optional)" value={filename} onChange={e => setFilename(e.target.value)} style={{ flex: '1 1 180px', height: 36 }} />}
            </div>
          )}
        </div>
      )}

      {mode === 'template' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div className="wao-compose-row">
            <select aria-label="Approved template" className="w-full sm:w-auto min-w-0" value={templateId} onChange={e => { setTemplateId(e.target.value); setTplValues([]); }} style={{ flex: '2 1 220px' }}>
              <option value="">{workspaceTemplates.length ? 'Select approved template…' : 'No templates in this workspace'}</option>
              {workspaceTemplates.map(t => <option key={t.id} value={t.id}>{t.campaign_name || t.template_name}</option>)}
            </select>
            <input aria-label="Template language" className="w-full sm:w-auto min-w-0" placeholder="Language (e.g. en_US)" value={language} onChange={e => setLanguage(e.target.value)} style={{ flex: '1 1 130px', maxWidth: 160 }} />
            <button type="button" className="wao-primary" disabled={busy || !selectedTpl} onClick={send}
              style={{ display: 'inline-flex', alignItems: 'center', gap: 6, height: 38 }}>
              <Send size={14} /> {busy ? 'Sending…' : 'Send template'}
            </button>
          </div>
          {varCount > 0 && (
            <div className="wao-compose-row">
              {Array.from({ length: varCount }, (_, i) => (
                <input key={i} aria-label={`Variable ${i + 1}`} placeholder={`Variable {{${i + 1}}}`} value={tplValues[i] || ''}
                  onChange={e => { const next = [...tplValues]; next[i] = e.target.value; setTplValues(next); }}
                  style={{ flex: '1 1 140px' }} />
              ))}
            </div>
          )}
          {selectedTpl?.message_body && (
            <div style={{ padding: '8px 10px', borderRadius: 8, background: 'var(--bg-surface)', border: '1px solid var(--border-light)', fontSize: '.78rem', whiteSpace: 'pre-wrap' }}>
              {selectedTpl.message_body}
            </div>
          )}
        </div>
      )}

      {note && <small role="status">{note}</small>}
    </div>
  );
}

export default function WhatsappOfficialInbox({ target, scope, permissions, ask, isActive, scopeControls = null, templates = [], userId = '' }) {
  const [page, setPage] = useState({ rows: [] });
  const [current, setCurrent] = useState('');
  const [query, setQuery] = useState('');
  const [filterMode, setFilterMode] = useState('all'); // 'all' | 'unassigned' | 'mine'
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [directory, setDirectory] = useState({ team: [], crmByPhone: {}, contacts: [], threadMeta: {} });
  const [loadingContacts, setLoadingContacts] = useState(false);
  const [assigning, setAssigning] = useState(false);
  const [showNewChat, setShowNewChat] = useState(false);
  const [newPhone, setNewPhone] = useState('');
  const [contactSearch, setContactSearch] = useState('');
  const state = useRef({ rows: [] });
  const request = useRef(null);
  const { workspace, provider } = target;
  const dirScope = scope ? scope + '/dir' : '';

  const loadDirectory = useCallback(async (includeContacts = false) => {
    if (!isActive || typeof officialChatDirectory !== 'function') return;
    if (includeContacts) setLoadingContacts(true);
    try {
      if (!includeContacts && dirScope) {
        const cachedDir = fastSnapshot(dirScope) || await readSnapshot(dirScope);
        const cachedData = cachedDir?.rows?.[0] || cachedDir;
        if (cachedData?.team) {
          setDirectory(prev => ({
            ...prev,
            team: cachedData.team || prev.team,
            threadMeta: cachedData.threadMeta || prev.threadMeta
          }));
        }
      }
      const res = await officialChatDirectory({ workspace, provider, includeContacts });
      if (res?.success) {
        setDirectory(prev => ({
          team: res.team || prev.team,
          crmByPhone: includeContacts ? (res.crmByPhone || {}) : prev.crmByPhone,
          contacts: includeContacts ? (res.contacts || []) : prev.contacts,
          threadMeta: res.threadMeta || prev.threadMeta
        }));
        if (!includeContacts && dirScope) {
          const meta = { team: res.team || [], threadMeta: res.threadMeta || {} };
          rememberSnapshot(dirScope, meta);
          await writeSnapshot(dirScope, { updatedAt: Date.now() }, [{ key: 'dir', ...meta }], true);
        }
      }
    } catch { /* Directory enrichment is optional */ }
    finally { if (includeContacts) setLoadingContacts(false); }
  }, [workspace, provider, isActive, dirScope]);

  const refresh = useCallback(async function refreshChat(older = false) {
    if (request.current || !isActive) return;
    const token = {};
    request.current = token;
    const cached = fastSnapshot(scope);
    if (!older && !state.current.rows?.length && cached?.sender && scope) {
      const store = scope + '/' + cached.sender;
      const preloaded = await readSnapshot(store);
      if (request.current !== token) return;
      if (preloaded?.rows?.length) {
        state.current = preloaded;
        setPage(preloaded);
      }
    }
    setBusy(!state.current.rows?.length);
    try {
      const prev = state.current;
      const since = older ? null : prev.since || cached?.since || null;
      let before = older ? prev.before : null;
      let result, batch = [];
      do {
        result = await readOfficialChat({ workspace, provider, since, before });
        if (request.current !== token) return;
        if (!result.success) {
          if (!state.current.rows?.length) {
            state.current = { rows: [] };
            setPage(state.current);
          }
          setError(result.error);
          return;
        }
        batch.push(...result.rows);
        before = result.more ? cursor(result.rows.at(-1)) : null;
      } while (since && before);
      const store = scope && scope + '/' + result.sender;
      const local = !prev.sender && cached?.sender === result.sender ? await readSnapshot(store) : null;
      if (request.current !== token) return;
      if ((since && !local && !prev.sender) || (prev.sender && result.sender !== prev.sender) || (local && result.sender !== local.sender) ||
          (since && local?.rows?.some(r => r.direction === 'in' && r.name === undefined))) {
        rememberSnapshot(scope, null);
        state.current = { rows: [] };
        setPage(state.current);
        request.current = null;
        return refreshChat();
      }
      const base = local || prev;
      const newest = batch[0]?.changed;
      const meta = {
        sender: result.sender, canReply: result.canReply,
        before: since ? base.before : before,
        since: !older && newest ? new Date(Date.parse(newest) - 1000).toISOString() : base.since
      };
      const next = { ...meta, rows: mergeChat(base.rows, batch) };
      state.current = next;
      setPage(next);
      setError('');
      await writeSnapshot(store, meta, batch);
      rememberSnapshot(scope, { sender: meta.sender, since: meta.since, count: next.rows.length });
    } catch { if (request.current === token) setError('Could not refresh messages. Check your connection.'); }
    finally {
      if (request.current === token) { request.current = null; setBusy(false); }
    }
  }, [workspace, provider, scope, isActive]);

  useEffect(() => {
    if (!isActive) return;
    const run = () => { if (!document.hidden) void refresh(); };
    const sync = e => { if (e.key === scope) run(); };
    const timer = setInterval(run, 20000);
    const first = setTimeout(() => { void refresh(); void loadDirectory(false); }, 0);
    window.addEventListener('storage', sync);
    window.addEventListener('online', run);
    document.addEventListener('visibilitychange', run);
    return () => {
      request.current = null;
      clearInterval(timer); clearTimeout(first);
      window.removeEventListener('storage', sync);
      window.removeEventListener('online', run);
      document.removeEventListener('visibilitychange', run);
    };
  }, [refresh, loadDirectory, scope, isActive]);

  const threads = useMemo(() => {
    const contacts = new Map();
    for (const row of page.rows) {
      const existing = contacts.get(row.phone);
      if (!existing) contacts.set(row.phone, { ...row });
      else if (!existing.name && row.name) existing.name = row.name;
    }
    const cleanNew = normalizeNumber(newPhone);
    if (current && /^[1-9]\d{9,14}$/.test(current) && !contacts.has(current)) {
      const crm = directory.crmByPhone[current];
      contacts.set(current, {
        key: 'draft_' + current, phone: current, name: crm?.name || '',
        direction: 'out', at: new Date().toISOString(), text: 'New conversation — send a template to start'
      });
    } else if (cleanNew && /^[1-9]\d{9,14}$/.test(cleanNew) && current === cleanNew && !contacts.has(cleanNew)) {
      contacts.set(cleanNew, {
        key: 'draft_' + cleanNew, phone: cleanNew, name: directory.crmByPhone[cleanNew]?.name || '',
        direction: 'out', at: new Date().toISOString(), text: 'New conversation'
      });
    }
    const q = query.trim().toLowerCase();
    const digits = q.replace(/\D/g, '');
    return [...contacts.values()].map(row => {
      const tMeta = directory.threadMeta[row.phone] || {};
      const crm = directory.crmByPhone[row.phone] || {};
      const resolvedName = row.name || tMeta.contact_name || crm.name || '';
      return {
        ...row,
        name: resolvedName,
        assignedTo: tMeta.assigned_to || '',
        assignedName: tMeta.assigned_name || '',
        crmType: tMeta.crm_type || crm.crmType || ''
      };
    }).filter(row => {
      if (filterMode === 'unassigned' && row.assignedTo) return false;
      if (filterMode === 'mine' && (!userId || row.assignedTo !== userId)) return false;
      if (!q) return true;
      const nameMatch = row.name && row.name.toLowerCase().includes(q);
      const phoneMatch = digits ? row.phone.includes(digits) : row.phone.includes(q);
      return nameMatch || phoneMatch;
    });
  }, [page.rows, query, filterMode, userId, directory, current, newPhone]);

  const activeThread = threads.find(row => row.phone === current) || threads[0] || null;
  const phone = activeThread?.phone;
  const messages = page.rows.filter(row => row.phone === phone);
  const inbound = messages.find(row => row.direction === 'in')?.at;
  const remaining = windowRemaining(inbound);

  async function handleAssign(assignedTo) {
    if (!phone || assigning) return;
    setAssigning(true);
    try {
      const crm = directory.crmByPhone[phone] || {};
      const res = await assignOfficialChat({
        workspace, provider, phone, assignedTo,
        contactName: activeThread?.name || crm.name || '',
        crmType: activeThread?.crmType || crm.crmType || '',
        crmId: crm.crmId || ''
      });
      if (res.success) {
        setDirectory(prev => ({
          ...prev,
          threadMeta: {
            ...prev.threadMeta,
            [phone]: { ...(prev.threadMeta[phone] || {}), assigned_to: res.assignedTo, assigned_name: res.assignedName }
          }
        }));
      } else {
        setError(res.error);
      }
    } finally { setAssigning(false); }
  }

  function startNewChat(targetPhone) {
    const clean = normalizeNumber(targetPhone);
    if (!/^[1-9]\d{9,14}$/.test(clean)) {
      setError('Enter a valid 10-digit mobile number or number with country code.');
      return;
    }
    setCurrent(clean);
    setShowNewChat(false);
    setNewPhone('');
    setContactSearch('');
    setError('');
  }

  const filteredContacts = useMemo(() => {
    const q = contactSearch.trim().toLowerCase();
    const digits = q.replace(/\D/g, '');
    return directory.contacts.filter(c => !q || c.name.toLowerCase().includes(q) || (digits && c.phone.includes(digits))).slice(0, 40);
  }, [directory.contacts, contactSearch]);

  return <>
    <CRMToolbar style={{ gap: '0.55rem', padding: '10px 14px', alignItems: 'center' }}>
      <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto flex-1 min-w-0">
        {scopeControls}
      </div>
      <div className="inline-flex flex-wrap items-center gap-2 w-full sm:w-auto sm:ml-auto">
        <span style={{
          display: 'inline-flex', alignItems: 'center', gap: '0.35rem', height: '38px', padding: '0 0.7rem',
          borderRadius: '9px', border: '1px solid var(--border-light)', backgroundColor: 'var(--bg-primary)',
          fontSize: '0.78rem', color: 'var(--text-secondary)', fontWeight: 500, whiteSpace: 'nowrap'
        }}>
          <Clock size={13} />
          <span>Times in IST · <strong style={{ color: 'var(--text-primary)' }}>{threads.length}</strong> conversations</span>
        </span>
        {page.before && (
          <button type="button" className={crmStyles.button} disabled={busy} onClick={() => refresh(true)}
            style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', height: '38px', padding: '0 0.85rem', border: '1px solid var(--border-light)', backgroundColor: 'var(--bg-surface)', color: 'var(--text-primary)', cursor: busy ? 'not-allowed' : 'pointer', whiteSpace: 'nowrap' }}>
            Load older
          </button>
        )}
        {permissions.add === true && (
          <button
            type="button"
            className={`${crmStyles.button} ${crmStyles.primaryButton}`}
            onClick={() => {
              setShowNewChat(true);
              if (!directory.contacts.length) void loadDirectory(true);
            }}
            style={{ height: '38px', padding: '0 0.9rem', whiteSpace: 'nowrap' }}
          >
            <Plus size={14} /> New Chat
          </button>
        )}
        <button
          type="button"
          className={crmStyles.button}
          disabled={busy}
          onClick={() => { void refresh(); void loadDirectory(); }}
          style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', height: '38px', padding: '0 0.85rem', border: '1px solid var(--border-light)', backgroundColor: 'var(--bg-surface)', color: 'var(--text-primary)', cursor: busy ? 'not-allowed' : 'pointer', whiteSpace: 'nowrap' }}
        >
          <RefreshCw size={14} />
          {busy ? 'Updating…' : 'Refresh'}
        </button>
      </div>
    </CRMToolbar>

    {showNewChat && (
      <div className="wao-modal-backdrop" onClick={() => setShowNewChat(false)}>
        <div className="wao-modal" onClick={e => e.stopPropagation()} role="dialog" aria-label="Start new WhatsApp chat">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
            <strong style={{ fontSize: '1rem' }}>Start New WhatsApp Chat</strong>
            <button type="button" aria-label="Close" onClick={() => setShowNewChat(false)} style={{ border: 0, background: 'transparent', padding: 4 }}><X size={18} /></button>
          </div>
          <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
            <input
              aria-label="New WhatsApp number"
              placeholder="Enter 10-digit mobile or +9198XXXXXXXX"
              value={newPhone}
              onChange={e => setNewPhone(e.target.value)}
              style={{ flex: 1, padding: '8px 10px', border: '1px solid var(--border-light)', borderRadius: 8 }}
            />
            <button type="button" className="wao-primary" onClick={() => startNewChat(newPhone)} style={{ padding: '8px 14px', borderRadius: 8 }}>Start</button>
          </div>
          <div style={{ borderTop: '1px solid var(--border-light)', paddingTop: 10 }}>
            <input
              aria-label="Search CRM contacts"
              placeholder="Search existing Leads, Parties or End Customers…"
              value={contactSearch}
              onChange={e => setContactSearch(e.target.value)}
              style={{ width: '100%', padding: '8px 10px', border: '1px solid var(--border-light)', borderRadius: 8, marginBottom: 8 }}
            />
            <div style={{ maxHeight: 240, overflow: 'auto', display: 'flex', flexDirection: 'column', gap: 6 }}>
              {filteredContacts.map(c => (
                <button key={c.phone + c.crmId} type="button" onClick={() => startNewChat(c.phone)}
                  style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, padding: '8px 10px', border: '1px solid var(--border-light)', borderRadius: 8, background: 'var(--bg-primary)', textAlign: 'left' }}>
                  <span>
                    <strong style={{ display: 'block', fontSize: '.84rem' }}>{c.name}</strong>
                    <small style={{ margin: 0 }}>+{c.phone}{c.sub ? ` · ${c.sub}` : ''}</small>
                  </span>
                  <span className="wao-pill" data-tone="crm">{c.crmType}</span>
                </button>
              ))}
              {!filteredContacts.length && <small>{loadingContacts ? 'Loading CRM contacts…' : 'No matching CRM contacts. Enter any mobile number above.'}</small>}
            </div>
          </div>
        </div>
      </div>
    )}

    <section className="wao wao-inbox-shell" aria-label="Live Chat">
      {error && (
        <div role="alert" style={{
          display: 'flex', alignItems: 'center', gap: '0.5rem', padding: '0.75rem 1rem', borderRadius: '10px',
          border: '1px solid color-mix(in srgb, var(--spc-view-danger, #dc2626) 28%, transparent)',
          backgroundColor: 'color-mix(in srgb, var(--spc-view-danger, #dc2626) 7%, var(--bg-surface))',
          fontSize: '0.84rem', fontWeight: 500, margin: '12px'
        }}>
          <AlertCircle size={16} style={{ flexShrink: 0 }} />
          <span>{error}</span>
        </div>
      )}
      {phone ? <div className="wao-chat">
        <div className="wao-chat-sidebar">
          <div style={{ position: 'relative', width: '100%' }}>
            <Search size={14} style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-secondary)', pointerEvents: 'none' }} />
            <input
              aria-label="Find number"
              className={crmStyles.field}
              placeholder="Search name or number..."
              value={query}
              onChange={e => setQuery(e.target.value)}
              style={{ width: '100%', height: '36px', padding: '0 1.8rem 0 2rem', fontSize: '0.8rem', color: 'var(--text-primary)' }}
            />
            {query && (
              <button type="button" aria-label="Clear phone search" onClick={() => setQuery('')}
                style={{ position: 'absolute', right: '6px', top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-secondary)', padding: '2px', display: 'inline-flex', alignItems: 'center' }}>
                <X size={13} />
              </button>
            )}
          </div>
          <div className="wao-filter-pills max-md:flex-nowrap! max-md:overflow-x-auto! max-md:whitespace-nowrap! no-scrollbar [&_button]:shrink-0" role="group" aria-label="Filter conversations">
            {[['all', 'All'], ['unassigned', 'Unassigned'], ['mine', 'Mine']].map(([id, label]) => (
              <button key={id} type="button" aria-pressed={filterMode === id} onClick={() => setFilterMode(id)}>{label}</button>
            ))}
          </div>
          <nav aria-label="Conversations">{threads.map(row => (
            <button type="button" key={row.phone} aria-pressed={phone === row.phone} onClick={() => setCurrent(row.phone)}>
              <span className="wao-avatar">{initials(row.name || row.phone)}</span>
              <span className="wao-thread-body">
                <span className="wao-thread-top">
                  <b>{row.name || `+${row.phone}`}</b>
                  <small style={{ margin: 0, flexShrink: 0 }}>{stamp(row.at)}</small>
                </span>
                <span className="wao-snippet">{row.text}</span>
                <span className="wao-thread-badges">
                  {row.name && <span className="wao-pill">+{row.phone}</span>}
                  {row.crmType && <span className="wao-pill" data-tone="crm">{row.crmType}</span>}
                  {row.assignedName && <span className="wao-pill">{row.assignedName}</span>}
                </span>
              </span>
            </button>
          ))}</nav>
        </div>

        <section className="wao-chat-main" aria-label="Conversation">
          <div className="wao-chat-head">
            <div className="wao-chat-head-meta">
              <span className="wao-avatar">{initials(activeThread?.name || phone)}</span>
              <div className="min-w-0">
                <strong className="block text-[0.95rem] break-all sm:break-normal">{activeThread?.name ? `${activeThread.name} (+${phone})` : `+${phone}`}</strong>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 3 }}>
                  <span className="wao-pill" data-tone={remaining ? 'open' : 'closed'}>
                    {remaining ? `24h Window · ${remaining}` : 'Window Closed · Use Template'}
                  </span>
                  {activeThread?.crmType && <span className="wao-pill" data-tone="crm">{activeThread.crmType}</span>}
                </div>
              </div>
            </div>
            <div className="wao-chat-head-actions w-full sm:w-auto">
              <label className="inline-flex items-center gap-1.5 text-xs font-semibold w-full sm:w-auto min-w-0">
                <UserCheck size={14} className="shrink-0" />
                <select aria-label="Assign conversation" className="w-full sm:w-auto min-w-0" disabled={assigning || !permissions.edit}
                  value={activeThread?.assignedTo || ''} onChange={e => handleAssign(e.target.value)}
                  style={{ padding: '6px 10px', fontSize: '.78rem' }}>
                  <option value="">Unassigned</option>
                  {directory.team.map(m => <option key={m.id} value={m.id}>{m.name}{m.role ? ` (${m.role})` : ''}</option>)}
                </select>
              </label>
            </div>
          </div>

          <div className="wao-history" key={phone}>{messages.map(row =>
            <article key={row.key} data-direction={row.direction}>
              <div>{row.text}</div>
              {row.media && <a href={'/api/whatsapp/media/' + row.key + '?' + new URLSearchParams(target)} download>Download {row.media}</a>}
              <small>{stamp(row.at)} · {row.state}</small>
            </article>)}
          </div>
          <Composer key={page.sender + phone} target={target} sender={page.sender} phone={phone} scope={scope}
            ask={ask} refresh={() => refresh()} inbound={inbound} allowed={page.canReply && permissions.add === true} templates={templates} />
        </section>
      </div> : !error && <p role="status" style={{ margin: 0, padding: '20px', color: 'var(--text-secondary)' }}>{busy ? 'Loading signed messages…' : 'No matching messages. Click "+ New Chat" or wait for incoming webhook messages.'}</p>}
    </section>
  </>;
}
