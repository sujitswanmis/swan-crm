'use client';

import React, { useEffect, useRef, useState } from 'react';
import { officialTemplates } from '@/app/actions/whatsappOfficialOperations';
import { fastSnapshot, rememberSnapshot, readSnapshot, writeSnapshot, signalUpdate } from '@/utils/whatsappOfficialCache';

export default function WhatsappTemplateSync({target,scope,permissions,onMap,templates,isActive}) {
  const [snapshot,setSnapshot] = useState({rows:[]});
  const [busy,setBusy] = useState(false);
  const [note,setNote] = useState('');
  const [query,setQuery] = useState('');
  const [limit,setLimit] = useState(25);
  const request = useRef(null);
  const {workspace,provider}=target;
  const run = React.useCallback(async (action,extra={}) => {
    if (request.current) return;
    const token={};
    request.current=token;
    setBusy(true);
    try {
      const cached=fastSnapshot(scope);
      const local= cached?.version ? await readSnapshot(scope) : null;
      const result=await officialTemplates({workspace,provider,action,...extra,
        since:action==='read' && local?.version===cached?.version ? cached?.version : null});
      if (request.current!==token) return;
      if (!result.success) {
        setNote(result.error);
        if(action==='read') setSnapshot({rows:[]});
        return;
      }
      const version=result.info?.updated_at;
      const rows=result.rows || local?.rows.filter(row=>row.version===version).sort((a,b)=>a.key.localeCompare(b.key)) || [];
      setSnapshot({...result,rows});
      if (result.rows && version) {
        await writeSnapshot(scope,{version},rows.map(row=>({...row,version,key:row.name+'/'+row.language})));
        rememberSnapshot(scope,{version,count:rows.length});
      }
      if (action!=='read') signalUpdate(scope);
      setNote(action==='read' ? '' : 'Saved. Existing CRM mappings are unchanged.');
    } catch { setNote('Sync unavailable. Reconnect and refresh the list.'); }
    finally { if(request.current===token) {request.current=null; setBusy(false);} }
  },[scope,workspace,provider]);
  useEffect(()=>{
    if(!isActive) return;
    const refresh=()=>{ if(!document.hidden) void run('read'); };
    const listener=e=>{if(e.key===scope)refresh();};
    const first=setTimeout(refresh,0);
    const timer=setInterval(refresh,90000);
    window.addEventListener('storage',listener);
    window.addEventListener('online',refresh);
    return ()=>{clearTimeout(first);clearInterval(timer);request.current=null;window.removeEventListener('storage',listener);window.removeEventListener('online',refresh);};
  },[run,isActive,scope]);
  const {rows,info,remote}=snapshot;
  const filtered=rows.filter(t=>(t.name+' '+t.language+' '+t.body).toLowerCase().includes(query.trim().toLowerCase()));
  const mapped=new Set(templates.filter(t=>t.workspaceCode===workspace && (t.provider || t.company?.match(/\[([^\]]+)\]/)?.[1])===provider)
    .map(t=>(t.campaign_name || t.template_name)+'/'+(t.wa_language || t.language || '')));
  async function upload(event) {
    const file=event.target.files?.[0];
    event.target.value='';
    if (!file) return;
    if(file.size>750000) {setNote('Choose a JSON file smaller than 750 KB.');return;}
    try {
      const parsed=JSON.parse(await file.text());
      await run('import',{rows:Array.isArray(parsed)?parsed:parsed.data});
    } catch {setNote('Unable to read JSON. Check the provider export.');}
  }
  return <>
    <div className="wao-tools">
      <input placeholder="Find approved template" aria-label="Search approved templates" value={query} onChange={e=>{setQuery(e.target.value);setLimit(25);}}/>
      <button type="button" disabled={busy} onClick={()=>run('read')}>Refresh list</button>
      {permissions.edit && remote && <>
        <button type="button" className="wao-primary" disabled={busy} onClick={()=>run('refresh')}>Sync now</button>
        <label><input type="checkbox" disabled={busy} checked={!!info?.enabled} onChange={e=>run('schedule',{enabled:e.target.checked})}/> Hourly sync</label>
      </>}
      {permissions.edit && <label>Import approved JSON <input type="file" accept=".json,application/json" disabled={busy} onChange={upload}/></label>}
    </div>
    <p>{busy ? 'Updating…' : filtered.length+' templates'} · {info?.synced_at ? (info.source==='import'?'Imported':'Provider sync')+' · '+new Date(info.synced_at).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'})+' IST' : 'No sync yet'}</p>
    {permissions.edit && <details><summary>Import format</summary>
      <p>Use your provider export. Only APPROVED rows are included. Import replaces this gateway’s snapshot. CRM mappings stay unchanged.</p>
      <code>{JSON.stringify([{name:'order_ready',language:'en_US',status:'APPROVED',body:'Hello {{1}}'}])}</code>
    </details>}
    {(note || info?.last_error) && <p role="status">{note || info.last_error}</p>}
    <div className="wao-grid">{filtered.slice(0,limit).map(row=><article key={row.name+'/'+row.language}>
      <strong>{row.name}</strong><small>{row.language} · {row.category || 'Template'}</small><p>{row.body}</p>
      <small>{mapped.has(row.name+'/'+row.language) ? 'Existing CRM mapping' : mapped.has(row.name+'/') ? 'Existing mapping without a saved language' : ''}</small>
      {mapped.has(row.name+'/'+row.language) ? null :
        onMap && <button type="button" disabled={busy} onClick={()=>onMap(row)}>Review CRM mapping</button>}
    </article>)}</div>
    {filtered.length>limit && <button type="button" onClick={()=>setLimit(n=>n+25)}>Show more</button>}
  </>;
}
