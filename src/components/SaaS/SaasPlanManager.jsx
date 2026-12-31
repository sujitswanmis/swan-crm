'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { BookOpen, ChevronDown, ChevronUp, Copy, Plus, RefreshCw, Save } from 'lucide-react';
import MasterDataTable from '../MasterAdmin/MasterDataTable';
import { ACCESS_MODES, BASE_ACCESS, createPlanCatalog, PLAN_CYCLES, PLAN_FEATURES } from '@/config/saasPlanCatalog';
import { formatINR, previewPlanAccess, validatePlanCatalog } from '@/lib/saasPlanPricing';
import { readPlanCatalog, savePlanCatalog } from '@/app/actions/saasPlans';
import {
  cachedCatalog, cacheCatalog, changeEvent, flushPlanChanges, notifyCatalogChange,
  pendingPlanChange, queuePlanChange, reopenQueuedDraft,
} from '@/utils/saasPlanLocalDb';
import SaasQuotePreview from './SaasQuotePreview';
import s from './SaasPlanManager.module.css';
import { crmConfirm } from '@/components/common/GlobalAlertDialog';

const ist = value => new Date(value).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' });
const numeric = event => event.target.value === '' ? '' : Number(event.target.value);
const packKeys = ['1', '5', '10', '25', 'unlimited'];
const labels = { included: 'Included', addon: 'Add-on', locked: 'Locked', read_only: 'Read only', limited: 'Limited' };

function adjustAccess(access, code, mode) {
  const result = { ...access, [code]: mode };
  if (code === 'LEADS_WITH_CALLING' && mode === 'included') result.LEADS_ONLY = result.CALLING_STANDALONE = 'included';
  if (['LEADS_ONLY', 'CALLING_STANDALONE'].includes(code)) {
    if (result.LEADS_ONLY === 'included' && result.CALLING_STANDALONE === 'included') result.LEADS_WITH_CALLING = 'included';
    else if (result.LEADS_WITH_CALLING === 'included') result.LEADS_WITH_CALLING = 'addon';
  }
  if (code === 'GEO' && mode === 'included') result.ATTENDANCE = 'included';
  if (code === 'FULL' && mode === 'included') result.BASIC = 'included';
  return result;
}

function compareVersions(older, current) {
  const changes = [];
  function add(label, before, after) {
    if (before !== after) changes.push(label + ' · ' + (before ?? 'Unlimited') + ' → ' + (after ?? 'Unlimited'));
  }
  current.plans.forEach((plan, index) => {
    const old = older.plans.find(item => item.id === plan.id);
    if (!old) { changes.push('New plan · ' + plan.name); return; }
    add(plan.name + ' position', older.plans.indexOf(old) + 1, index + 1);
    for (const key of ['name', 'rate', 'branches', 'status', 'badge', 'trial', 'visibility']) add(plan.name + ' ' + key, old[key], plan[key]);
    for (const feature of PLAN_FEATURES) add(plan.name + ' ' + feature.label, old.access[feature.code], plan.access[feature.code]);
  });
  for (const feature of PLAN_FEATURES) add(feature.label, older.rates[feature.code], current.rates[feature.code]);
  for (const key of packKeys) add('Pack ' + key, older.packs[key], current.packs[key]);
  add('Setup', older.setup, current.setup);
  return changes;
}

function CatalogEditor() {
  const [snapshot, setSnapshot] = useState(null);
  const [edits, setEdits] = useState(null);
  const [selected, setSelected] = useState('pro');
  const [search, setSearch] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [effective, setEffective] = useState('');
  const [comparison, setComparison] = useState(null);
  const [pending, setPending] = useState(null);
  const [readError, setReadError] = useState('');
  const current = useRef(null);
  const loading = useRef(false);
  const request = useRef(null);
  const [seed] = useState(createPlanCatalog);

  const refresh = useCallback(async () => {
    if (loading.current) return;
    loading.current = true;
    try {
      const cached = current.current || await cachedCatalog().catch(() => null);
      if (cached && !current.current) {
        current.current = cached;
        setSnapshot(cached);
        setPending(await pendingPlanChange(cached.userId).catch(() => null));
      }
      let response = await readPlanCatalog(cached?.record?.revision || 0);
      if (cached && response.userId && response.userId !== cached.userId) {
        current.current = null;
        setSnapshot(null);
        setEdits(null);
        setComparison(null);
        response = await readPlanCatalog();
      }
      if (!response.success && !response.missing) {
        current.current = null;
        setSnapshot(null);
        setEdits(null);
        setComparison(null);
        setReadError(response.error);
        return;
      }
      const last = current.current;
      if (last?.localDraft && !response.missing) {
        setEdits(old => old || { catalog: last.localDraft, base: last.record?.revision || 0 });
        setMessage('Browser draft restored. Review the comparison before saving to the server.');
      }
      const history = [...(response.history || []), ...(last?.history || [])].slice(0, 25);
      const next = {
        userId: response.userId, history, missing: response.missing === true,
        record: response.record || last?.record || null,
        localDraft: response.missing ? last?.localDraft : undefined,
      };
      current.current = next;
      setSnapshot(next);
      setReadError('');
      setPending(await pendingPlanChange(next.userId).catch(() => null));
      if (response.record || !last) await cacheCatalog(next).catch(() => setMessage('Local cache unavailable. Server version loaded.'));
    } catch {
      setReadError('Connection unavailable. Showing the last available preview.');
    } finally { loading.current = false; }
  }, []);

  useEffect(() => {
    const reload = () => { if (!document.hidden) void refresh(); };
    const online = () => flushPlanChanges().catch(() => {}).finally(reload);
    const storage = event => { if (event.key === changeEvent) reload(); };
    const timer = setInterval(reload, 60000);
    const start = setTimeout(reload, 0);
    window.addEventListener('online', online);
    window.addEventListener('storage', storage);
    window.addEventListener(changeEvent, reload);
    window.addEventListener('supuja_offline_sync_completed', reload);
    window.addEventListener('crm_trigger_delta_sync', reload);
    document.addEventListener('visibilitychange', reload);
    return () => {
      clearTimeout(start);
      clearInterval(timer);
      window.removeEventListener('online', online);
      window.removeEventListener('storage', storage);
      window.removeEventListener(changeEvent, reload);
      window.removeEventListener('supuja_offline_sync_completed', reload);
      window.removeEventListener('crm_trigger_delta_sync', reload);
      document.removeEventListener('visibilitychange', reload);
    };
  }, [refresh]);

  const revision = snapshot?.record?.revision || 0;
  const original = snapshot?.localDraft || snapshot?.record?.catalog || seed;
  const catalog = pending?.request?.catalog || edits?.catalog || original;
  const stale = edits && edits.base !== revision;
  const plan = catalog.plans.find(item => item.id === selected) || catalog.plans[0];
  const edit = updated => {
    setEdits({ base: edits?.base ?? revision, catalog: updated });
    setMessage('');
  };
  const updatePlan = (id, patch) => edit({ ...catalog, plans: catalog.plans.map(item => item.id === id ? { ...item, ...patch } : item) });
  const patch = fields => updatePlan(plan.id, fields);

  function create(copy) {
    const id = 'p_' + crypto.randomUUID();
    const fresh = { ...plan, id, name: (copy ? plan.name.slice(0, 31) + ' copy ' : 'New plan ') + (catalog.plans.length + 1),
      visibility: 'private', status: 'active', badge: '' };
    if (!copy) Object.assign(fresh, { rate: 99, branches: 1, trial: false, access: Object.fromEntries(PLAN_FEATURES.map(({code}) => [code, 'addon'])) });
    edit({ ...catalog, plans: [...catalog.plans, fresh] });
    setSelected(id);
  }

  function move(index) {
    const plans = catalog.plans.filter(item => item.id !== plan.id);
    plans.splice(index, 0, plan);
    edit({ ...catalog, plans });
  }

  async function submit(operation) {
    if (busy || stale || !snapshot || pending) return;
    setBusy(true);
    try {
      const clean = validatePlanCatalog(catalog);
      const when = operation === 'publish' && effective ? effective + ':00+05:30' : null;
      if (when && !(Date.parse(when) > Date.now())) throw new Error('Choose a future IST time or clear the date.');
      if (operation === 'publish' && !(await crmConfirm('Publish this catalog revision for Master Admin review? Existing tenant billing and access will stay unchanged.'))) return;
      const data = { actor: snapshot.userId, expected: revision, catalog: clean, operation, effective: when };
      if (snapshot.missing) {
        if (operation !== 'draft') return;
        const local = { ...snapshot, localDraft: clean };
        await cacheCatalog(local);
        current.current = local;
        setSnapshot(local);
        setEdits(null);
        setMessage('Saved in this browser only. Migration 81 is required for server drafts.');
        return;
      }
      const fingerprint = JSON.stringify(data);
      if (request.current?.fingerprint !== fingerprint) request.current = { fingerprint, id: crypto.randomUUID() };
      const payload = { ...data, requestId: request.current.id };
      if (!navigator.onLine) {
        await queuePlanChange(payload);
        setPending(await pendingPlanChange(snapshot.userId));
        setEdits(null);
        setMessage('Queued on this device. Reconnect to sync.');
        return;
      }
      const result = await savePlanCatalog(payload);
      if (!result.success) throw new Error(result.error);
      request.current = null;
      setEdits(null);
      setEffective('');
      setComparison(null);
      setMessage('Catalog revision ' + result.revision + ' saved. Existing tenants unchanged.');
      await refresh();
      notifyCatalogChange();
    } catch (error) { setMessage(error.message); }
    finally { setBusy(false); }
  }

  async function compare(version) {
    if (!version) { setComparison(null); return; }
    try {
      const response = await readPlanCatalog(0, Number(version));
      if (!response.success || !response.record) throw new Error('Revision unavailable.');
      setComparison(response.record);
    } catch (error) { setMessage(error.message); }
  }

  async function recover() {
    try {
      if (!(await crmConfirm('Move this pending change back to the editor for review against the latest version?'))) return;
      const draft = await reopenQueuedDraft(pending.id, snapshot.userId);
      setPending(null);
      setEdits({ catalog: draft, base: revision });
      setMessage('Review differences before saving the recovered draft.');
    } catch (error) { setMessage(error.message); }
  }

  const changes = compareVersions(comparison?.catalog || original, catalog);
  const matching = PLAN_FEATURES.filter(feature => feature.label.toLowerCase().includes(search.toLowerCase()));
  const status = snapshot?.record?.operation;
  return <div className={s.editor}>
    <div className={s.flex}>
      <strong>{snapshot?.localDraft ? 'Browser draft' : revision ? 'Revision ' + revision + ' · ' + status : 'Starter catalog'}</strong>
      {edits && <span className={s.tag}>Working draft</span>}
      <button type="button" onClick={refresh}><RefreshCw size={14}/> Refresh</button>
    </div>
    {snapshot?.missing && <p className={s.warning}>Migration 81 pending. Only browser drafts and previews are available.</p>}
    {readError && <p role="alert">{readError}</p>}
    {message && <p className={s.notice} role="status">{message}</p>}
    {pending && <p className={s.warning}>Pending sync · {pending.error || 'waiting for confirmation'} <button type="button" onClick={recover}>Review pending draft</button></p>}
    {stale && <p className={s.warning}>A newer revision arrived. Compare the edits below before continuing.
      <button type="button" onClick={() => setEdits({ base: revision, catalog })}>Keep my version for review</button></p>}
    <fieldset disabled={busy || Boolean(pending)}>
      <div className={s.flex}>
        <h3>Plan settings</h3>
        <button type="button" onClick={() => create(false)}><Plus size={14}/> New plan</button>
        <button type="button" onClick={() => create(true)}><Copy size={14}/> Duplicate</button>
      </div>
      <div className={s.fields}>
        <label>Plan<select value={plan.id} onChange={event => setSelected(event.target.value)}>
          {catalog.plans.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select></label>
        <label>Name<input maxLength={48} value={plan.name} onChange={event => patch({ name: event.target.value })}/></label>
        <label>Monthly ₹ / user<input type="number" min="1" value={plan.rate} onChange={event => patch({ rate: numeric(event) })}/></label>
        <label>Included branches<input type="number" min="1" disabled={plan.branches === null} value={plan.branches ?? ''} placeholder="Unlimited" onChange={event => patch({ branches: numeric(event) })}/></label>
        <label>Display order<select value={catalog.plans.indexOf(plan)} onChange={event => move(numeric(event))}>
          {catalog.plans.map((item, i) => <option key={item.id} value={i}>{i+1}</option>)}</select></label>
        <label>Status<select value={plan.status} disabled={original.plans.find(p => p.id === plan.id)?.status === 'retired'} onChange={event => patch({ status: event.target.value })}>
          <option value="active">Active</option><option value="inactive">Inactive</option><option value="retired">Retired</option>
        </select></label>
        <label>Visibility<select value={plan.visibility} onChange={event => patch({ visibility: event.target.value })}>
          <option value="public">Public</option><option value="private">Private</option></select></label>
        <label>Badge<select value={plan.badge} onChange={event => patch({ badge: event.target.value })}>
          <option value="">None</option><option>Most popular</option><option>Recommended</option></select></label>
      </div>
      <div className={s.flex}>
        <label><input type="checkbox" checked={plan.trial} onChange={event => patch({ trial: event.target.checked })}/> Trial eligible</label>
        <label><input type="checkbox" checked={plan.branches === null} onChange={event => patch({ branches: event.target.checked ? null : 1 })}/> Unlimited branches</label>
      </div>
      <div className={s.cycles}>
        {PLAN_CYCLES.map(c => <div key={c.months}><span>{c.name} · {c.discount}% off</span><b>{formatINR(plan.rate * c.months * (100-c.discount) / 100)}</b></div>)}
      </div>
      <details>
        <summary>{plan.name} · included access preview</summary>
        <p>Plan coverage before role and branch restrictions. This preview does not grant permissions.</p>
        {previewPlanAccess(plan).map(([label, value]) => <div className={s.row} key={label}><b>{label}</b><span>{value}</span></div>)}
      </details>

      <details>
        <summary>Feature matrix and monthly rates</summary>
        <p>Common access · {BASE_ACCESS.join(' · ')}. Actual user permissions still apply.</p>
        <p>Rates are shared across this catalog. Read only and Limited are policy labels for review. Live permissions remain unchanged.</p>
        <input type="search" aria-label="Find a feature" placeholder="Find a module or control" value={search} onChange={event => setSearch(event.target.value)}/>
        <MasterDataTable id="SaaS/planFeatures" label="Features" maxHeight={440}
          columnKeys={['label','rate',...catalog.plans.map(p => p.id)]}
          widths={[215,120,...catalog.plans.map(() => 148)]} minWidths={[170,98,...catalog.plans.map(() => 125)]}>
          <table><thead><tr><th>Feature</th><th>Fee (₹)</th>{catalog.plans.map(item => <th key={item.id}>{item.name}</th>)}</tr></thead>
            <tbody>{matching.map(({code,label,unit}) => <tr key={code}>
              <td>{label}<small> / {unit}</small></td>
              <td><input aria-label={label + ' fee'} type="number" min="1" value={catalog.rates[code]}
                onChange={event => edit({ ...catalog, rates: { ...catalog.rates, [code]: numeric(event) } })}/></td>
              {catalog.plans.map(item => <td key={item.id}>
                <select className={item.access[code] === 'included' ? s.included : ''} value={item.access[code]} aria-label={item.name + ' ' + label}
                  onChange={event => updatePlan(item.id, { access: adjustAccess(item.access, code, event.target.value) })}>
                  {ACCESS_MODES.map(mode => <option value={mode} key={mode}>{labels[mode]}</option>)}
                </select>
              </td>)}
            </tr>)}</tbody>
          </table>
        </MasterDataTable>
        {!matching.length && <p>No matching feature.</p>}
      </details>
      <details><summary>Branch packs and one-time setup</summary>
        <p>Monthly fee per company. All branch and feature control rates start as proposals.</p>
        <div className={s.fields}>
          {packKeys.map(key => <label key={key}>{key === 'unlimited' ? 'Unlimited' : key + ' slots'} (₹)
            <input type="number" min="1" value={catalog.packs[key]} onChange={event => edit({ ...catalog, packs: { ...catalog.packs, [key]: numeric(event) } })}/></label>)}
          <label>WhatsApp setup (₹)<input type="number" min="0" value={catalog.setup} onChange={event => edit({ ...catalog, setup: numeric(event) })}/></label>
        </div>
      </details>
      <details><summary>Version history and changes ({changes.length})</summary>
        <label>Compare against the latest 25 revisions<select value={comparison?.revision ?? ''} onChange={event => compare(event.target.value)}>
          <option value="">Current saved version</option>
          {snapshot?.history?.map(item => <option key={item.revision} value={item.revision}>#{item.revision} · {item.operation} · {ist(item.created_at)} IST {item.effective_at ? ' · effective ' + ist(item.effective_at) : ''}</option>)}
        </select></label>
        {changes.length ? <ul>{changes.map((text, i) => <li key={i}>{text}</li>)}</ul> : <p>No differences.</p>}
      </details>
      <div className={s.flex}>
        <button type="button" disabled={!snapshot || !!stale} onClick={() => submit('draft')}><Save size={15}/>{snapshot?.missing ? 'Save browser draft' : 'Save draft'}</button>
        <button type="button" disabled={!edits} onClick={async () => {
          if (await crmConfirm('Reset unsaved edits to the current saved version?')) {
            setEdits(null);
            setMessage('');
          }
        }}>Reset edits</button>
        <label>Effective from (IST, optional)<input type="datetime-local" value={effective} onChange={event => setEffective(event.target.value)}/></label>
        <button type="button" className={s.primary} disabled={!!edits || status !== 'draft' || snapshot?.missing} onClick={() => submit('publish')}>Publish saved draft</button>
      </div>
    </fieldset>
    <SaasQuotePreview catalog={catalog} revision={edits || pending || snapshot?.missing ? 0 : revision} selectedId={plan.id}/>
  </div>;
}

export default function SaasPlanManager() {
  const [open, setOpen] = useState(false);
  return <section className={s.root} aria-label="Plan management">
    <div className={s.header}>
      <div>
        <h2><BookOpen size={18}/> Plan management</h2>
        <p>Fixed, Custom and Hybrid pricing. This catalog does not change current subscriptions or invoices.</p>
      </div>
      <button className={s.primary} type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? <ChevronUp size={16}/> : <ChevronDown size={16}/>}{open ? 'Close editor' : 'Manage plans'}
      </button>
    </div>
    {open && <CatalogEditor/>}
  </section>;
}
