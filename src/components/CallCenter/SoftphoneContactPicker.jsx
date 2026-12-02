'use client';
import React, { useEffect, useState } from 'react';
import { Search, Users, Building2, Hash, LoaderCircle } from 'lucide-react';
import styles from './Softphone.module.css';

const SOURCES = [['manual', 'Manual', Hash], ['private', 'My Contacts', Users],
  ['shared', 'Shared Groups', Users], ['party', 'My Active Parties', Building2]];

export default function SoftphoneContactPicker({
  userId, tenantId, branch = 'All', roomName, onSelect, onManual, disabled = false,
}) {
  const [source, setSource] = useState('manual');
  const [query, setQuery] = useState('');
  const [group, setGroup] = useState('');
  const [result, setResult] = useState(null);
  const [failure, setFailure] = useState(null);
  const [refresh, setRefresh] = useState(0);
  const term = query.trim().replace(/\s+/g, ' ');
  const scope = JSON.stringify([userId, tenantId, branch, roomName, source, group]);
  const key = JSON.stringify([scope, term, refresh]);
  const visibleResult = result?.scope === scope ? result : null;
  const current = visibleResult?.key === key;
  const error = failure?.key === key ? failure.message : '';
  const loading = !current && !error && !disabled;

  useEffect(() => {
    if (source === 'manual' || disabled || !userId || !roomName) return;
    const controller = new AbortController();
    let timeout;
    const timer = setTimeout(async () => {
      timeout = setTimeout(() => {
        controller.abort();
        setFailure({ key, message: 'Contact lookup timed out. You can enter a number manually.' });
      }, 9000);
      try {
        const params = new URLSearchParams({ mode: 'picker', source, q: term, branch, room: roomName, viewer: userId });
        if (tenantId) params.set('tenant_id', tenantId);
        if (group) params.set('group', group);
        const response = await fetch(`/api/plivo/call-contacts?${params}`, { cache: 'no-store', signal: controller.signal });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'Contacts could not be loaded.');
        if (!controller.signal.aborted) {
          setFailure(null);
          setResult({ scope, key, items: data.items || [], groups: data.groups || [] });
        }
      } catch (error) {
        if (!controller.signal.aborted) setFailure({ key, message: error.message });
      } finally {
        clearTimeout(timeout);
      }
    }, 250);
    return () => { clearTimeout(timer); clearTimeout(timeout); controller.abort(); };
  }, [key, scope, source, term, group, userId, tenantId, branch, roomName, disabled]);

  return <div className={styles.contactPicker}>
    <div className={styles.contactSources} role="group" aria-label="Add Call contact source">
      {SOURCES.map(([id, label, Icon]) => <button type="button" key={id} disabled={disabled} aria-pressed={source === id}
        onClick={() => { setSource(id); setGroup(''); setQuery(''); setRefresh(value => value + 1); onManual?.(); }}><Icon size={13} />{label}</button>)}
    </div>
    {source !== 'manual' && <>
      <label className={styles.contactSearch}><Search size={14} />
        <input className={styles.textInput} aria-label="Search call contacts"
          placeholder={source === 'party' ? 'Firm, party code, state or district' : 'Name, department or group'}
          value={query} maxLength={80} disabled={disabled}
          onChange={event => { setQuery(event.target.value); onManual?.(); }} />
        {loading && visibleResult && <span className={styles.contactSearchProgress} role="status" aria-label="Updating contacts">
          <LoaderCircle size={14} aria-hidden="true" />
        </span>}
      </label>
      {['private', 'shared'].includes(source) && Boolean(visibleResult?.groups?.some(item => !item.archived) || group) &&
        <label className={styles.label}>Group
          <select value={group} disabled={disabled} onChange={event => { setGroup(event.target.value); onManual?.(); }}>
            <option value="">All allowed groups</option>
            {visibleResult?.groups?.filter(item => !item.archived).map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </label>}
      {loading && !visibleResult && <p className={styles.chooserHint} role="status">Loading contacts…</p>}
      {error && <div className={styles.inlineError} role="status">
        {error} <button type="button" className={styles.secondaryButton}
          onClick={() => { setRefresh(value => value + 1); onManual?.(); }}>Retry contacts</button>
      </div>}
      {visibleResult && <div className={styles.contactResults} aria-label="Matching call contacts" aria-busy={loading}>
        {current && !visibleResult.items.length && <p className={styles.chooserHint}>No eligible contacts found. You can enter a number below.</p>}
        {visibleResult.items.map(contact => <div className={styles.contactResult} key={`${contact.id}:${contact.groupId || ''}`}>
          <span><strong>{contact.name}</strong>{contact.groupName && <small>{contact.groupName}</small>}
            {source === 'party' && <>
              {contact.code && <small>{contact.code}</small>}
              {(contact.state || contact.district) && <small>{[contact.state, contact.district].filter(Boolean).join(' · ')}</small>}
            </>}
          </span>
          <div className={styles.contactNumbers}>{(contact.numbers || []).map(number =>
            <button key={number.slot} type="button" disabled={disabled || !current || !number.ref}
              aria-label={`Select ${contact.name}, ${number.slot} ending in ${number.label.slice(-4)}`}
              onClick={() => onSelect?.({ ref: number.ref, label: number.label, name: contact.name })}>{number.label}</button>
          )}</div>
        </div>)}
      </div>}
    </>}
  </div>;
}
