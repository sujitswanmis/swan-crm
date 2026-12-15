'use client';

import React, { useEffect, useRef, useState } from 'react';
import { ClipboardPaste, Info, RefreshCw, Search, Upload, X } from 'lucide-react';
import { CRMToolbar, crmStyles } from '@/components/common/CRMDesignSystem';
import { officialTemplates } from '@/app/actions/whatsappOfficialOperations';
import { fastSnapshot, rememberSnapshot, readSnapshot, writeSnapshot, signalUpdate } from '@/utils/whatsappOfficialCache';

export default function WhatsappTemplateSync({target,scope,permissions,onMap,templates,isActive,scopeControls=null}) {
  const [snapshot,setSnapshot] = useState({rows:[]});
  const [busy,setBusy] = useState(false);
  const [note,setNote] = useState('');
  const [query,setQuery] = useState('');
  const [limit,setLimit] = useState(25);
  const [showPaste,setShowPaste] = useState(false);
  const [pasteText,setPasteText] = useState('');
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
        await writeSnapshot(scope,{version},rows.map(row=>({...row,version,key:row.name+'/'+row.language})), true);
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
  async function importJsonText(rawText) {
    try {
      const parsed = JSON.parse(rawText);
      await run('import', { rows: Array.isArray(parsed) ? parsed : parsed.data });
      setShowPaste(false);
      setPasteText('');
    } catch { setNote('Unable to read JSON. Check the provider export format.'); }
  }
  async function upload(event) {
    const file=event.target.files?.[0];
    event.target.value='';
    if (!file) return;
    if(file.size>750000) {setNote('Choose a JSON file smaller than 750 KB.');return;}
    await importJsonText(await file.text());
  }
  async function syncFromLibrary() {
    const workspaceRows = templates
      .filter(t => {
        const wsMatch = !t.workspaceCode || t.workspaceCode === workspace ||
          (!workspace.includes('-') && t.workspaceCode.startsWith(workspace + '-'));
        const tag = t.company?.match(/\[([^\]]+)\]/)?.[1];
        const gwMatch = !tag || tag === provider;
        return wsMatch && gwMatch && (t.campaign_name || t.template_name) && t.message_body;
      })
      .map(t => ({
        name: String(t.campaign_name || t.template_name).trim(),
        language: String(t.wa_language || t.language || 'en_US').trim(),
        status: 'APPROVED',
        body: t.message_body
      }));
    if (!workspaceRows.length) {
      setNote('No templates found in Templates Library for this workspace.');
      return;
    }
    await run('import', { rows: workspaceRows });
  }
  return <>
    <CRMToolbar style={{ display: 'flex', flexDirection: 'column', alignItems: 'stretch', gap: '0.65rem', padding: '12px 14px' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.5rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
          {scopeControls}
        </div>
        <div style={{ display: 'inline-flex', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem', marginLeft: 'auto' }}>
          <button
            type="button"
            className={crmStyles.button}
            disabled={busy}
            onClick={() => run('read')}
            style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', height: '38px', padding: '0 0.85rem', border: '1px solid var(--border-light)', backgroundColor: 'var(--bg-surface)', color: 'var(--text-primary)', cursor: busy ? 'not-allowed' : 'pointer', whiteSpace: 'nowrap' }}
          >
            <RefreshCw size={14} />
            Refresh list
          </button>

          {permissions.edit && remote && <>
            <button
              type="button"
              className={`${crmStyles.button} ${crmStyles.primaryButton}`}
              disabled={busy}
              onClick={() => run('refresh')}
              style={{ height: '38px', padding: '0 0.9rem', whiteSpace: 'nowrap' }}
            >
              Sync now
            </button>
            <label style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.45rem',
              height: '38px',
              padding: '0 0.75rem',
              borderRadius: '9px',
              border: '1px solid var(--border-light)',
              backgroundColor: 'var(--bg-primary)',
              fontSize: '0.8rem',
              fontWeight: 600,
              color: 'var(--text-primary)',
              cursor: busy ? 'not-allowed' : 'pointer',
              whiteSpace: 'nowrap'
            }}>
              <input type="checkbox" disabled={busy} checked={!!info?.enabled} onChange={e => run('schedule', { enabled: e.target.checked })} />
              Hourly sync
            </label>
          </>}

          {permissions.edit && (
            <>
              <button
                type="button"
                className={crmStyles.button}
                disabled={busy}
                onClick={() => setShowPaste(v => !v)}
                style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', height: '38px', padding: '0 0.85rem', border: '1px solid var(--border-light)', backgroundColor: showPaste ? 'var(--accent-subtle)' : 'var(--bg-surface)', color: 'var(--text-primary)', cursor: busy ? 'not-allowed' : 'pointer', whiteSpace: 'nowrap' }}
              >
                <ClipboardPaste size={14} />
                Paste JSON
              </button>
              <label
                className={crmStyles.button}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.4rem',
                  height: '38px',
                  padding: '0 0.9rem',
                  border: '1px solid var(--border-light)',
                  backgroundColor: 'var(--bg-surface)',
                  color: 'var(--text-primary)',
                  cursor: busy ? 'not-allowed' : 'pointer',
                  opacity: busy ? 0.6 : 1,
                  whiteSpace: 'nowrap'
                }}
              >
                <Upload size={14} />
                <span>Import approved JSON</span>
                <input
                  type="file"
                  aria-label="Import approved JSON"
                  accept=".json,application/json"
                  disabled={busy}
                  onChange={upload}
                  style={{ display: 'none' }}
                />
              </label>
            </>
          )}
        </div>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.5rem', paddingTop: '0.65rem', borderTop: '1px solid var(--border-light)' }}>
        <div style={{ position: 'relative', flex: '1 1 220px', minWidth: '180px', maxWidth: '340px' }}>
          <Search size={15} style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-secondary)', pointerEvents: 'none' }} />
          <input
            className={crmStyles.field}
            placeholder="Find approved template..."
            aria-label="Search approved templates"
            value={query}
            onChange={e => { setQuery(e.target.value); setLimit(25); }}
            style={{ width: '100%', height: '38px', padding: '0 2rem 0 2.1rem', fontSize: '0.82rem', color: 'var(--text-primary)' }}
          />
          {query && (
            <button
              type="button"
              aria-label="Clear template sync search"
              onClick={() => { setQuery(''); setLimit(25); }}
              style={{ position: 'absolute', right: '8px', top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-secondary)', padding: '2px', display: 'inline-flex', alignItems: 'center' }}
            >
              <X size={14} />
            </button>
          )}
        </div>
        <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', whiteSpace: 'nowrap' }}>
          <strong style={{ color: 'var(--text-primary)' }}>{busy ? 'Updating…' : `${filtered.length} templates`}</strong>
          {' · '}
          {info?.synced_at ? `${info.source === 'import' ? 'Imported' : 'Provider sync'} · ${new Date(info.synced_at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} IST` : 'No sync yet'}
        </span>
      </div>
    </CRMToolbar>

    <section className="wao" aria-label="Template Sync">
      {permissions.edit && !remote && (
        <div style={{
          display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.65rem',
          padding: '0.7rem 0.95rem', borderRadius: '10px', border: '1px solid var(--border-light)',
          backgroundColor: 'var(--bg-primary)', fontSize: '0.8rem', color: 'var(--text-secondary)', marginBottom: '12px'
        }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem' }}>
            <Info size={15} style={{ color: 'var(--accent-color)', flexShrink: 0 }} />
            <span>This gateway does not provide a remote template list API. Use <strong>Import approved JSON</strong>, <strong>Paste JSON</strong>, or import from your CRM Templates Library.</span>
          </span>
          <button
            type="button"
            className={crmStyles.button}
            disabled={busy}
            onClick={syncFromLibrary}
            style={{ height: '32px', padding: '0 0.75rem', border: '1px solid var(--border-light)', backgroundColor: 'var(--bg-surface)', color: 'var(--text-primary)', fontSize: '0.76rem', whiteSpace: 'nowrap' }}
          >
            Load from Templates Library
          </button>
        </div>
      )}
      {permissions.edit && showPaste && (
        <div style={{ marginBottom: '12px', padding: '0.85rem', borderRadius: '10px', border: '1px solid var(--border-light)', backgroundColor: 'var(--bg-primary)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem' }}>
            <strong style={{ fontSize: '0.82rem' }}>Paste Approved Templates JSON</strong>
            <button type="button" onClick={() => setPasteText(JSON.stringify([{ name: 'order_ready', language: 'en_US', status: 'APPROVED', body: 'Hello {{1}}' }], null, 2))}
              style={{ fontSize: '0.75rem', padding: '4px 8px' }}>Insert sample</button>
          </div>
          <textarea
            rows={4}
            aria-label="Paste approved templates JSON"
            value={pasteText}
            onChange={e => setPasteText(e.target.value)}
            placeholder='[{"name":"order_ready","language":"en_US","status":"APPROVED","body":"Hello {{1}}"}]'
            style={{ width: '100%', fontFamily: 'monospace', fontSize: '0.78rem', marginBottom: '0.5rem' }}
          />
          <div style={{ display: 'flex', gap: '0.5rem' }}>
            <button type="button" className="wao-primary" disabled={busy || !pasteText.trim()} onClick={() => importJsonText(pasteText)}>Import pasted JSON</button>
            <button type="button" onClick={() => { setShowPaste(false); setPasteText(''); }}>Cancel</button>
          </div>
        </div>
      )}
      {permissions.edit && (
        <details style={{
          margin: '10px 0',
          padding: '0.65rem 0.85rem',
          borderRadius: '10px',
          border: '1px solid var(--border-light)',
          backgroundColor: 'var(--bg-primary)'
        }}>
          <summary style={{ fontWeight: 600, fontSize: '0.82rem', color: 'var(--text-primary)' }}>Import format</summary>
          <p style={{ margin: '8px 0 6px', fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
            Use your provider export. Only APPROVED rows are included. Import replaces this gateway’s snapshot. CRM mappings stay unchanged.
          </p>
          <code style={{ display: 'block', padding: '0.5rem 0.65rem', borderRadius: '6px', backgroundColor: 'var(--bg-surface)', border: '1px solid var(--border-light)', fontSize: '0.76rem', overflowX: 'auto' }}>
            {JSON.stringify([{ name: 'order_ready', language: 'en_US', status: 'APPROVED', body: 'Hello {{1}}' }])}
          </code>
        </details>
      )}
      {(note || info?.last_error) && <p role="status" style={{ margin: '10px 0' }}>{note || info.last_error}</p>}
      <div className="wao-grid">{filtered.slice(0, limit).map(row => <article key={row.name + '/' + row.language}>
        <strong>{row.name}</strong><small>{row.language} · {row.category || 'Template'}</small><p>{row.body}</p>
        <small>{mapped.has(row.name + '/' + row.language) ? 'Existing CRM mapping' : mapped.has(row.name + '/') ? 'Existing mapping without a saved language' : ''}</small>
        {mapped.has(row.name + '/' + row.language) ? null :
          onMap && <button type="button" disabled={busy} onClick={() => onMap(row)}>Review CRM mapping</button>}
      </article>)}</div>
      {filtered.length > limit && <button type="button" onClick={() => setLimit(n => n + 25)}>Show more</button>}
    </section>
  </>;
}
