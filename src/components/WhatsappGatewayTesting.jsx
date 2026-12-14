'use client';

import React, { useEffect, useState } from 'react';
import { configureWhatsappWebhook } from '@/app/actions/whatsapp';
import { gatewayFeatures } from '@/lib/whatsappBspEngine';

const modes = { check:'Check setup', template:'Template', text:'Text', image:'Image', document:'Document' };
const group = { display:'flex', flexWrap:'wrap', alignItems:'center', gap:10, margin:'12px 0' };
const field = { border:'1px solid var(--border-light)', borderRadius:8, padding:10, minWidth:0,
  background:'var(--bg-surface)', color:'var(--text-primary)', maxWidth:'100%' };

export default function WhatsappGatewayTesting({ office, provider, definition, mode, changeMode, input, changeInput, disabled }) {
  const features = gatewayFeatures(provider, definition);
  const [hook, setHook] = useState({});
  const [secret, setSecret] = useState('');
  const [verifyToken, setToken] = useState('');
  const [account, setAccount] = useState('');
  const [busy, setBusy] = useState(true);
  const [note, setNote] = useState('');
  const { code, tenant } = office;
  useEffect(() => {
    let active = true;
    configureWhatsappWebhook({ action:'inspect', workspace:{ code,tenant }, provider }).then(result => {
      if (!active) return;
      setHook(result);
      setAccount(result.account || '');
      setNote(result.error || '');
    }).catch(() => { if (active) setNote('Webhook details unavailable.'); })
      .finally(() => { if (active) setBusy(false); });
    return () => { active = false; };
  }, [code, tenant, provider]);
  async function save(action) {
    setBusy(true);
    try {
      const result = await configureWhatsappWebhook({ action, workspace:{ code,tenant }, provider, secret, verifyToken, account });
      if (!result.success) { setNote(result.error); return; }
      setHook(result);
      setSecret('');
      setToken('');
      setNote(result.enabled ? 'Saved. Copy the URL and enable delivery at your provider.' : 'Webhook disabled.');
    } catch { setNote('Could not confirm webhook settings.'); }
    finally { setBusy(false); }
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(window.location.origin + '/api/whatsapp/webhook/' + hook.id);
      setNote('URL copied. This host must be publicly reachable over HTTPS.');
    } catch { setNote('Allow clipboard access to copy the webhook URL.'); }
  }
  function entry(key, label) {
    return <input style={{ ...field, flex:'1 1 200px' }} aria-label={label} placeholder={label} value={input[key] || ''}
      onChange={e => changeInput({ ...input, [key]:e.target.value })} />;
  }
  return <fieldset disabled={disabled} style={{ border:0, padding:0, minWidth:0, flex:'1 0 100%', fontSize:14 }}>
    <p style={{ lineHeight:1.7, margin:'8px 0', overflowWrap:'anywhere' }}>
      <strong>{features.transport}</strong> · {features.media ? 'Chat and media' : 'Template tests only'} · {features.templateSync ? 'Template sync' : 'Template import'} · {features.wallet ? 'Balance lookup' : 'Balance unavailable'}
    </p>
    <div style={group} role="group" aria-label="Test type">
      {Object.entries(modes).map(([id,label]) => <button key={id} type="button" aria-pressed={mode === id}
        disabled={!features.modes.includes(id)} onClick={() => changeMode(id)}
        style={{ ...field, opacity:features.modes.includes(id) ? 1 : 0.45,
          ...(mode === id && { background:'var(--accent-color, #2563eb)', color:'white' }) }}>{label}</button>)}
    </div>
    {mode === 'check' && <p>{features.apiTxt
      ? 'Verify the saved API TXT key with a read-only account check. This does not test WhatsApp delivery.'
      : features.meta ? 'Verify the saved sender with Meta.' : 'Check the saved configuration locally. Provider access remains unverified.'} No message or wallet charge.</p>}
    {features.windowRequired.includes(mode) && <>
      <p>Requires a signed inbound message from this number in the last 24 hours. A real send may use credits.</p>
      <div style={group}>{mode === 'text' ? entry('text','Message') : <>
        {entry('url','Public HTTPS media URL')}{entry('caption','Caption (optional)')}
        {mode === 'document' && entry('filename','File name (optional)')}</>}</div>
    </>}
    <details style={{ marginTop:12 }}>
      <summary style={{ cursor:'pointer' }}>Delivery webhook · {busy ? 'Checking…' : hook.enabled ? 'Enabled' : 'Setup'}</summary>
      <p style={{ marginTop:10 }}>Use a public HTTPS deployment. Subscribe to incoming messages and status updates.
        {features.webhook === 'signed-json' && ' Requires compatible entry/changes JSON and X-Hub-Signature-256 HMAC signing.'}</p>
      <fieldset disabled={busy} style={{ ...group, border:0, padding:0 }}>
        {features.webhook === 'signed-json' && <input style={field} value={account} placeholder="Sender account ID" aria-label="Sender account ID" onChange={e => setAccount(e.target.value)} />}
        <input type="password" autoComplete="new-password" style={field} value={secret} aria-label="Webhook signing secret"
          placeholder={features.meta ? 'Meta app secret' : 'Webhook secret token'} onChange={e => setSecret(e.target.value)} />
        {features.meta && <input type="password" autoComplete="new-password" style={field} value={verifyToken} aria-label="Meta verify token" placeholder="Meta verify token" onChange={e => setToken(e.target.value)} />}
        <button type="button" style={field} disabled={!secret} onClick={() => save('save')}>Save webhook</button>
        {hook.enabled && <>
          <button type="button" style={field} onClick={copy}>Copy payload URL</button>
          <button type="button" style={field} onClick={() => save('disable')}>Disable webhook</button>
        </>}
      </fieldset>
      {note && <p role="status">{note}</p>}
    </details>
  </fieldset>;
}
