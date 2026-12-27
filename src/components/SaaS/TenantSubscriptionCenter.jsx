'use client';

import React, { useEffect, useRef, useState } from 'react';
import { readTenantCenter, readEarlierChanges } from '@/app/actions/saasTenantCenter';
import { readLocalCenter, saveLocalCenter, sendCenterChange, flushTenantChanges, centerEvent } from '@/utils/saasTenantLocalDb';
import { displayDate, mergeHistory } from '@/lib/saasTenantCenter';
import { formatINR } from '@/lib/saasPlanPricing';
import { PLAN_CYCLES } from '@/config/saasPlanCatalog';
import TenantPlanBuilder, { downloadQuote } from './TenantPlanBuilder';
import TenantLicences from './TenantLicences';
import SaasCheckoutPanel from './SaasCheckoutPanel';
import SaasBillingDocuments from './SaasBillingDocuments';
import SaasUsageBillingPanel from './SaasUsageBillingPanel';
import TenantOnboardingWizard from './TenantOnboardingWizard';
import s from './TenantSubscriptionCenter.module.css';

const sections={overview:'Overview',compare:'Compare Plans',build:'Build Your Plan',store:'Add-on Store',
  users:'Users & Licences',usage:'Usage & Limits',invoices:'Billing & Invoices',history:'Subscription History'};
const titles={m3_activated:'Verified payment',quote:'Saved quotation',submit:'Plan request',request_self:'Employee request',review:'Review',
  override:'Branch limit changed',assign:'Seat assigned',release:'Seat released',transfer:'Seat transferred'};

function initialSection() {
  if (typeof window==='undefined') return 'overview';
  const params=new URLSearchParams(window.location.search);
  if (params.has('cf_order_id')) return 'invoices';
  try {
    if (sessionStorage.getItem('open_saas_renewal_modal')==='1') return 'invoices';
  } catch { /* Browsers may block storage. */ }
  return Object.hasOwn(sections,params.get('section'))?params.get('section'):'overview';
}

function Activity({data,master,send,busy}) {
  const [reason,setReason]=useState('');
  const [limit,setLimit]=useState('');
  const [shown,setShown]=useState(12);
  const [older,setOlder]=useState([]);
  const [loading,setLoading]=useState(false);
  const [end,setEnd]=useState(false);
  const [error,setError]=useState('');
  const history=[...data.history,...older];
  async function earlier() {
    setLoading(true);
    try {
      const result=await readEarlierChanges(data.tenantId,history.at(-1).created_at,master);
      if(!result.success) throw new Error(result.error);
      setOlder(rows=>[...rows,...result.history]);
      setShown(n=>n+12);
      setEnd(result.history.length<200);
      setError('');
    } catch(e) { setError(e.message); }
    finally { setLoading(false); }
  }
  const w=data.workspace;
  const reviews=new Map(history.filter(r=>r.change_set.kind==='review').map(r=>[r.change_set.request,r.change_set]));
  const allowed=reason.trim().length>=3 && !busy;
  return <>
    {master && <article className={s.card}>
      <label>Reason for review or override<input value={reason} maxLength={500} onChange={e=>setReason(e.target.value)}/></label>
      {w && <div className={s.row}>
        <label>Branch limit for current term · {data.branches} active / {w.branchLimit ?? 'Unlimited'}
          <input type="number" min="1" value={limit} onChange={e=>setLimit(e.target.value)}/></label>
        <button disabled={!allowed || !Number.isInteger(+limit) || +limit<1} onClick={()=>send({kind:'override',item:w.id,limit:+limit,reason})}>Override limit</button>
      </div>}
    </article>}
    {!data.history.length && <p>No subscription changes recorded yet.</p>}
    {history.slice(0,shown).map(row=>{
      const c=row.change_set;
      const review=reviews.get(row.request_id);
      const request=['submit','request_self'].includes(c.kind);
      return <article key={row.request_id} className={s.card}>
        <div className={s.line}><b>{titles[c.kind]} {request && '· '+(review?.status || 'Pending review')}</b>
          <span>{displayDate(row.created_at)} IST</span></div>
        <small>Ref {row.request_id} · By {row.actor_id}</small>
        {c.quote && <div className={s.row}><span>{c.quote.name} · {c.quote.cycle} · {formatINR(c.quote.total)}</span>
          <button onClick={()=>downloadQuote(c)}>Download quotation</button></div>}
        {c.kind==='m3_activated' && <span>{c.taxInvoiceNumber} · {formatINR(c.totalPaise/100)} · Effective {displayDate(c.validFrom)}</span>}
        {c.feature && <span>{c.feature} · {c.need}</span>}
        {c.reason && <span>{c.status || 'Limit '+c.limit} · {c.reason} {c.request && '· '+c.request}</span>}
        {(c.from || c.to) && <span>{c.item} · {c.from} → {c.to || 'Released'}</span>}
        {master && request && !review && <div className={s.row}>{['reviewed','declined'].map(status=>
          <button key={status} disabled={!allowed} onClick={()=>send({kind:'review',request:row.request_id,status,reason})}>
            {status==='reviewed'?'Mark reviewed':'Decline'}</button>)}</div>}
      </article>;
    })}
    {shown<history.length ? <button onClick={()=>setShown(n=>n+12)}>Show more</button> :
      !end && data.history.length===200 && <button disabled={loading} onClick={earlier}>Load earlier changes</button>}
    {error && <p role="alert">{error}</p>}
  </>;
}

function Summary({data,go}) {
  const {workspace:w,current:c,active,branches}=data;
  const cycle=PLAN_CYCLES.find(x=>x.months===w?.months);
  const expiry=w?.end || c?.valid_until;
  const expired=expiry && Date.parse(expiry)<=data.checkedAt;
  const cap=w?.users ?? c?.user_seat_limit;
  return <>
    <div className={s.grid}>
      <article className={s.card}><small>Current subscription</small>
        <strong>{data.catalog.plans.find(p=>p.id===w?.planId)?.name || w?.planId || c?.plan_name || 'Existing plan'}</strong>
        <span>{cycle?cycle.name+' · '+cycle.discount+'% off':c?.billing_cycle || 'See invoice terms'}</span>
        <button onClick={()=>go('compare')}>Compare options</button></article>
      <article className={s.card}><small>{expired?'Expired':'Valid until'} · IST</small>
        <strong>{displayDate(expiry)}</strong><span>{expired?'Renew to restore service':c?.status || 'See billing details'}</span>
        <button onClick={()=>go('invoices')}>Invoices & renewal</button></article>
      <article className={s.card}><small>Active users / seats</small><strong>{active ?? '—'} / {cap ?? '—'}</strong>
        <span>{cap && active>=cap?'Seat limit reached':'Workspace seats'}</span><button onClick={()=>go('users')}>Manage licences</button></article>
      <article className={s.card}><small>Active branches incl. HQ</small><strong>{branches ?? '—'} / {w?w.branchLimit ?? 'Unlimited':'Legacy'}</strong>
        <span>{w?.branchLimit && branches>=w.branchLimit?'Branch limit reached':'Recurring packs per company'}</span>
        <button onClick={()=>go('store')}>Explore branch packs</button></article>
    </div>
    {data.items.map(item=><div className={s.line} key={item.id}><b>{item.code}</b><span>{item.assigned.length} of {item.quantity} seats used</span></div>)}
  </>;
}

export default function TenantSubscriptionCenter({tenantId,master=false,children}) {
  const [section,setSection]=useState(initialSection);
  const [openedBuilder,setOpenedBuilder]=useState(false);
  function go(id) {
    if (['compare','build','store'].includes(section)) setOpenedBuilder(true);
    setSection(id);
  }
  const [data,setData]=useState(null);
  const [checkoutSelection,setCheckoutSelection]=useState(null);
  const [busy,setBusy]=useState(false);
  const [notice,setNotice]=useState('');
  const [error,setError]=useState('');
  const refresh=useRef(null);
  useEffect(()=>{
    let stopped=false,loading=false,repeat=false,current;
    async function load(){
      if (loading) { repeat=true; return; }
      loading=true;
      try {
        if (!current) {
          current=await readLocalCenter(tenantId,master).catch(()=>null);
          if (!stopped && current) setData(current);
        }
        const result=await readTenantCenter(tenantId,current?.history[0]?.created_at,master);
        if (stopped) return;
        if (!result.success) { current=null;setData(null);setError(result.error);return; }
        const prior=current?.actor===result.actor?current.history:[];
        current={...result,history:mergeHistory(prior,result.history)};
        setData(current);
        setError('');
        await saveLocalCenter(current,master).catch(()=>{});
      } catch { if (!stopped) setError('Offline or unavailable. Saved data may be out of date.'); }
      finally { loading=false;if (repeat && !stopped) { repeat=false;void load(); } }
    }
    refresh.current=load;
    const online=()=>{void flushTenantChanges().catch(()=>{});void load();};
    const storage=e=>{if(e.key===centerEvent) void load();};
    const renew=()=>setSection('invoices');
    const navigate=()=>setSection(initialSection());
    const open=e=>{if(Object.hasOwn(sections,e.detail)) setSection(e.detail);};
    const events={online,storage,[centerEvent]:load,crm_trigger_delta_sync:load,'open-renewal-proforma-modal':renew,popstate:navigate,'spc:open-subscription':open};
    Object.entries(events).forEach(([k,v])=>window.addEventListener(k,v));
    const timer=setInterval(()=>{if(!document.hidden && navigator.onLine) void load();},90000);
    if(navigator.onLine) online();else void load();
    return ()=>{stopped=true;clearInterval(timer);Object.entries(events).forEach(([k,v])=>window.removeEventListener(k,v));};
  },[tenantId,master]);

  async function send(change) {
    if (busy) return;
    setBusy(true);
    try {
      const result=await sendCenterChange(data,change);
      setNotice(result.queued?'Queued for server validation. No changes applied yet.':result.success?'Saved in Subscription History.':result.error);
    } catch(e) { setNotice(e.message); }
    finally { setBusy(false); }
  }
  const builder=['compare','build','store'].includes(section);
  return <div className={s.center}>
    {master && <div className={s.line}><h2>Subscription requests</h2>
      <button onClick={()=>refresh.current?.()}>Refresh</button></div>}
    {!master && <div className={s.tabBar}>
      <nav className={s.row}>{Object.entries(sections).map(([id,label])=>
        <button key={id} aria-pressed={section===id} onClick={()=>{go(id);setNotice('');}}>{label}</button>)}</nav>
      <button className={s.refreshBtn} onClick={()=>refresh.current?.()}>Refresh</button>
    </div>}
    {error && <p role="alert">{error}</p>}
    {notice && <p role="status">{notice}</p>}
    {!data && !error && <small>Checking current subscription…</small>}
    {data && (data.pending || !data.revision) && <p>Preview only for new plans. Publication or workspace setup is pending. Existing invoices remain available.</p>}
    {data?.scheduled && <p role="status">{data.scheduled.change_kind.replace('_',' ')} · {displayDate(data.scheduled.effective_at)} · {data.scheduled.status} {data.scheduled.resolution_note}</p>}
    {data?.reminder && data.current?.valid_until && displayDate(data.reminder.cycle_expiry_date)===displayDate(data.current.valid_until)
      && <p role="status">Renewal reminder · {displayDate(data.current.valid_until)} IST</p>}
    {data && (master || section==='history') && <Activity data={data} master={master} send={send} busy={busy}/>}
    {data && !master && ['overview','usage'].includes(section) && <Summary data={data} go={go}/>}
    {data?.order && !data.workspace && !master && section==='overview' && <article className={s.card}>
      <h3>Review your order · {data.order.planId}</h3>
      <p>{data.order.users} users · {data.order.branches} branches · {data.order.months} months</p>
      <button type="button" onClick={()=>setCheckoutSelection(data.order)}>Review total &amp; pay</button>
    </article>}
    {data && !master && section==='overview' && <TenantOnboardingWizard tenantId={tenantId} entitlements={data.enabled || {}}/>}
    {data && !master && section==='usage' && <><p>Branch limits count active locations including HQ. Inactive branches retain their history. For legacy usage see Billing &amp; Invoices.</p><SaasUsageBillingPanel tenantId={tenantId} onCheckout={setCheckoutSelection}/></>}
    {data && !master && section==='users' && <TenantLicences data={data} send={send} busy={busy} go={go}/>}
    {data && !master && (builder || openedBuilder) && data.catalog.plans.length>0 && <div hidden={!builder}>
      <TenantPlanBuilder key={data.actor} data={data} section={section} go={go} send={send} busy={busy} onCheckout={sel=>setCheckoutSelection(sel)}/>
    </div>}
    {data && !master && checkoutSelection && <SaasCheckoutPanel key={JSON.stringify(checkoutSelection)} tenantId={tenantId} selection={checkoutSelection} onClose={()=>setCheckoutSelection(null)} onPaid={()=>{setCheckoutSelection(null);setSection('invoices');refresh.current?.();}}/>}
    {builder && data && !data.catalog.plans.length && <p>No public plans available.</p>}
    {!master && section==='invoices' && <>{children}<SaasBillingDocuments tenantId={tenantId}/></>}
  </div>;
}
