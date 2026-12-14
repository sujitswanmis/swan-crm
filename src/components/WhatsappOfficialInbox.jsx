'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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

export default function WhatsappOfficialInbox({target,scope,permissions,ask,isActive}) {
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
    <div className="wao-tools">
      <input aria-label="Find number" placeholder="Search phone number" value={query} onChange={e=>setQuery(e.target.value)}/>
      <button type="button" disabled={busy} onClick={()=>refresh()}>{busy ? 'Updating…' : 'Refresh'}</button>
      {page.before && <button type="button" disabled={busy} onClick={()=>refresh(true)}>Load older</button>}
      <small>Times in IST · {threads.length} conversations</small>
    </div>
    {error && <p role="alert">{error}</p>}
    {phone ? <div className="wao-chat">
      <nav aria-label="Conversations">{threads.map(row=><button type="button" key={row.phone} aria-pressed={phone===row.phone}
        onClick={()=>setCurrent(row.phone)}><b>+{row.phone}</b><small>{stamp(row.at)}</small><span>{row.text}</span></button>)}</nav>
      <section aria-label="Conversation">
        <strong>+{phone}</strong>
        <div className="wao-history" key={phone}>{messages.map(row=>
          <article key={row.key} data-direction={row.direction}><div>{row.text}</div>
            {row.media && <a href={'/api/whatsapp/media/'+row.key+'?'+new URLSearchParams(target)} download>Download {row.media}</a>}
            <small>{stamp(row.at)} · {row.state}</small>
          </article>)}</div>
        <Composer key={page.sender+phone} target={target} sender={page.sender} phone={phone} scope={scope}
          ask={ask} refresh={()=>refresh()} inbound={inbound} allowed={page.canReply && permissions.add===true}/>
      </section>
    </div> : !error && <p role="status">{busy ? 'Loading signed messages…' : 'No matching messages. Incoming messages appear here after webhook setup.'}</p>}
  </>;
}
