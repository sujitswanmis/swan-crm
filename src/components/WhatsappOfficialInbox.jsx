'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, Clock, RefreshCw, Search, X } from 'lucide-react';
import { CRMToolbar, crmStyles } from '@/components/common/CRMDesignSystem';
import { readOfficialChat, replyOfficialChat } from '@/app/actions/whatsappOfficialOperations';
import { serviceWindow } from '@/lib/whatsappBspEngine';
import { fastSnapshot, rememberSnapshot, readSnapshot, writeSnapshot, signalUpdate, mergeChat } from '@/utils/whatsappOfficialCache';

const stamp = value => new Date(value).toLocaleString('en-IN',{timeZone:'Asia/Kolkata',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'});
const cursor = row => ({changed:row.changed,key:row.key});

function Composer({ target, sender, phone, scope, ask, refresh, inbound, allowed }) {
  const draftKey = scope && scope + '/' + sender + '/draft/' + phone;
  const [body,setBody] = useState(() => fastSnapshot(draftKey)?.text || '');
  const [note,setNote] = useState('');
  const [busy,setBusy] = useState(false);
  const mounted = useRef(true);
  useEffect(()=>{ mounted.current=true; return ()=>{mounted.current=false;}; },[]);
  const open = serviceWindow(inbound);
  const change = text => { setBody(text); rememberSnapshot(draftKey,{text}); };
  async function send() {
    if (!navigator.onLine) { setNote('Offline. Draft retained. Review and send when connected.'); return; }
    if (busy || !body.trim() || !open || !allowed) return;
    setBusy(true);
    try {
      if (!await ask('Reply to +' + phone + ' from ' + target.workspace + '? This sends a real WhatsApp message and may use credits.','Send reply') || !mounted.current) return;
      const replyKey = Array.from(crypto.getRandomValues(new Uint8Array(16)),v=>v.toString(16).padStart(2,'0')).join('');
      const result = await replyOfficialChat({...target,sender,phone,replyKey,text:body.trim()});
      if (result.success) change('');
      setNote(result.message || result.error);
      signalUpdate(scope);
      refresh();
    } catch { setNote('Reply unconfirmed. Check provider history before retrying.'); }
    finally { setBusy(false); }
  }
  return <div className="wao-compose">
    {allowed && open ? <>
      <textarea aria-label="Reply" rows={2} disabled={busy} maxLength={4096} placeholder="Write a reply…" value={body} onChange={e=>change(e.target.value)}/>
      <button type="button" className="wao-primary" disabled={busy || !body.trim()} onClick={send}>{busy ? 'Checking…' : 'Send reply'}</button>
    </> : <p>{!allowed ? 'Read only for this gateway or role.' : 'Reply window closed. Use an approved template.'}</p>}
    {note && <small role="status">{note}</small>}
  </div>;
}

export default function WhatsappOfficialInbox({target,scope,permissions,ask,isActive,scopeControls=null}) {
  const [page,setPage] = useState({rows:[]});
  const [current,setCurrent] = useState('');
  const [query,setQuery] = useState('');
  const [error,setError] = useState('');
  const [busy,setBusy] = useState(false);
  const state = useRef({rows:[]});
  const request = useRef(null);
  const {workspace,provider} = target;
  const refresh = useCallback(async function refreshChat(older=false) {
    if (request.current || !isActive) return;
    const token = {};
    request.current = token;
    setBusy(true);
    try {
      const prev = state.current;
      const cached = fastSnapshot(scope);
      const since = older ? null : prev.since || cached?.since || null;
      let before = older ? prev.before : null;
      let result, batch=[];
      do {
        result = await readOfficialChat({workspace,provider,since,before});
        if (request.current !== token) return;
        if (!result.success) {
          state.current = {rows:[]};
          setPage(state.current);
          setError(result.error);
          return;
        }
        batch.push(...result.rows);
        before = result.more ? cursor(result.rows.at(-1)) : null;
      } while (since && before);
      const store = scope && scope + '/' + result.sender;
      const local = !prev.sender && cached?.sender === result.sender ? await readSnapshot(store) : null;
      if (request.current !== token) return;
      if ((since && !local && !prev.sender) || (prev.sender && result.sender !== prev.sender) || (local && result.sender !== local.sender)) {
        rememberSnapshot(scope,null);
        state.current={rows:[]};
        setPage(state.current);
        request.current=null;
        return refreshChat();
      }
      const base = local || prev;
      const newest = batch[0]?.changed;
      const meta = {sender:result.sender, canReply:result.canReply,
        before:since ? base.before : before,
        since:!older && newest ? new Date(Date.parse(newest)-1000).toISOString() : base.since};
      const next = {...meta,rows:mergeChat(base.rows,batch)};
      state.current = next;
      setPage(next);
      setError('');
      await writeSnapshot(store,meta,batch);
      rememberSnapshot(scope,{sender:meta.sender,since:meta.since,count:next.rows.length});
    } catch { if (request.current === token) setError('Could not refresh messages. Check your connection.'); }
    finally {
      if (request.current === token) { request.current=null; setBusy(false); }
    }
  },[workspace,provider,scope,isActive]);
  useEffect(()=>{
    if (!isActive) return;
    const run = () => { if (!document.hidden) void refresh(); };
    const sync = e => { if (e.key===scope) run(); };
    const timer = setInterval(run,20000);
    const first = setTimeout(run,0);
    window.addEventListener('storage',sync);
    window.addEventListener('online',run);
    document.addEventListener('visibilitychange',run);
    return () => {
      request.current=null;
      clearInterval(timer); clearTimeout(first);
      window.removeEventListener('storage',sync);
      window.removeEventListener('online',run);
      document.removeEventListener('visibilitychange',run);
    };
  },[refresh,scope,isActive]);
  const threads = useMemo(()=>{
    const contacts=new Map();
    for (const row of page.rows) if (!contacts.has(row.phone)) contacts.set(row.phone,row);
    return [...contacts.values()].filter(row=>row.phone.includes(query.replace(/\D/g,'')));
  },[page.rows,query]);
  const phone = threads.find(row=>row.phone===current)?.phone || threads[0]?.phone;
  const messages=page.rows.filter(row=>row.phone===phone);
  const inbound=messages.find(row=>row.direction==='in')?.at;
  return <>
    <CRMToolbar style={{ display: 'flex', flexDirection: 'column', alignItems: 'stretch', gap: '0.65rem', padding: '12px 14px' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.5rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
          {scopeControls}
        </div>
        <div style={{ display: 'inline-flex', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem', marginLeft: 'auto' }}>
          <span style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '0.35rem',
            height: '38px',
            padding: '0 0.7rem',
            borderRadius: '9px',
            border: '1px solid var(--border-light)',
            backgroundColor: 'var(--bg-primary)',
            fontSize: '0.78rem',
            color: 'var(--text-secondary)',
            fontWeight: 500,
            whiteSpace: 'nowrap'
          }}>
            <Clock size={13} />
            <span>Times in IST · <strong style={{ color: 'var(--text-primary)' }}>{threads.length}</strong> conversations</span>
          </span>
          <button
            type="button"
            className={crmStyles.button}
            disabled={busy}
            onClick={() => refresh()}
            style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', height: '38px', padding: '0 0.85rem', border: '1px solid var(--border-light)', backgroundColor: 'var(--bg-surface)', color: 'var(--text-primary)', cursor: busy ? 'not-allowed' : 'pointer', whiteSpace: 'nowrap' }}
          >
            <RefreshCw size={14} />
            {busy ? 'Updating…' : 'Refresh'}
          </button>
        </div>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem', paddingTop: '0.65rem', borderTop: '1px solid var(--border-light)' }}>
        <div style={{ position: 'relative', flex: '1 1 220px', minWidth: '180px', maxWidth: '340px' }}>
          <Search size={15} style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-secondary)', pointerEvents: 'none' }} />
          <input
            aria-label="Find number"
            className={crmStyles.field}
            placeholder="Search phone number..."
            value={query}
            onChange={e => setQuery(e.target.value)}
            style={{ width: '100%', height: '38px', padding: '0 2rem 0 2.1rem', fontSize: '0.82rem', color: 'var(--text-primary)' }}
          />
          {query && (
            <button
              type="button"
              aria-label="Clear phone search"
              onClick={() => setQuery('')}
              style={{ position: 'absolute', right: '8px', top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-secondary)', padding: '2px', display: 'inline-flex', alignItems: 'center' }}
            >
              <X size={14} />
            </button>
          )}
        </div>
        {page.before && (
          <button
            type="button"
            className={crmStyles.button}
            disabled={busy}
            onClick={() => refresh(true)}
            style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', height: '38px', padding: '0 0.85rem', border: '1px solid var(--border-light)', backgroundColor: 'var(--bg-surface)', color: 'var(--text-primary)', cursor: busy ? 'not-allowed' : 'pointer', whiteSpace: 'nowrap' }}
          >
            Load older
          </button>
        )}
      </div>
    </CRMToolbar>

    <section className="wao" aria-label="Live Chat">
      {error && (
        <div role="alert" style={{
          display: 'flex',
          alignItems: 'center',
          gap: '0.5rem',
          padding: '0.75rem 1rem',
          borderRadius: '10px',
          border: '1px solid color-mix(in srgb, var(--spc-view-danger, #dc2626) 28%, transparent)',
          backgroundColor: 'color-mix(in srgb, var(--spc-view-danger, #dc2626) 7%, var(--bg-surface))',
          fontSize: '0.84rem',
          fontWeight: 500,
          marginBottom: phone ? '14px' : 0
        }}>
          <AlertCircle size={16} style={{ flexShrink: 0 }} />
          <span>{error}</span>
        </div>
      )}
      {phone ? <div className="wao-chat">
        <nav aria-label="Conversations">{threads.map(row => <button type="button" key={row.phone} aria-pressed={phone === row.phone}
          onClick={() => setCurrent(row.phone)}><b>+{row.phone}</b><small>{stamp(row.at)}</small><span>{row.text}</span></button>)}</nav>
        <section aria-label="Conversation">
          <strong>+{phone}</strong>
          <div className="wao-history" key={phone}>{messages.map(row =>
            <article key={row.key} data-direction={row.direction}><div>{row.text}</div>
              {row.media && <a href={'/api/whatsapp/media/' + row.key + '?' + new URLSearchParams(target)} download>Download {row.media}</a>}
              <small>{stamp(row.at)} · {row.state}</small>
            </article>)}</div>
          <Composer key={page.sender + phone} target={target} sender={page.sender} phone={phone} scope={scope}
            ask={ask} refresh={() => refresh()} inbound={inbound} allowed={page.canReply && permissions.add === true} />
        </section>
      </div> : !error && <p role="status" style={{ margin: 0, color: 'var(--text-secondary)' }}>{busy ? 'Loading signed messages…' : 'No matching messages. Incoming messages appear here after webhook setup.'}</p>}
    </section>
  </>;
}
