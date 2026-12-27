'use client';

import React, { useEffect, useState } from 'react';
import { PLAN_CYCLES, PLAN_FEATURES } from '@/config/saasPlanCatalog';
import { comparePlanQuotes, formatINR } from '@/lib/saasPlanPricing';
import { tenantQuote } from '@/lib/saasTenantCenter';
import SaasPlanMatrix from './SaasPlanMatrix';
import s from './TenantSubscriptionCenter.module.css';

export function downloadQuote(result) {
  const {quote:q,options,revision}=result;
  const content=[
    'SPC Workspace · Subscription estimate', revision ? 'Catalog revision '+revision : 'Preview only',
    q.name+' · '+q.cycle+' · '+q.users+' users · '+q.branches+' branches',
    ...q.lines.map(l=>l.label+'   '+l.quantity+' × '+formatINR(l.rate)+' = '+formatINR(l.amount)+'/month'),
    'Cycle discount −'+formatINR(q.discount),'Full cycle '+formatINR(q.term),
    ...(options.timing==='now'?['Prior term −'+formatINR(q.priorTerm),result.remaining+' of '+result.days+' days left']:[]),
    'Recurring '+formatINR(q.recurring),'One-time setup '+formatINR(q.setup),'Estimate '+formatINR(q.total),
    'Excludes tax and metered usage. This estimate does not activate services or collect payment.',
  ].join('\n');
  const a=document.createElement('a');
  a.href=URL.createObjectURL(new Blob([content],{type:'text/plain;charset=utf-8'}));
  a.download='SPC-quotation-'+options.planId+'.txt';
  a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),1000);
}

function NumberField({label,value,set,min=0,max=100000}) {
  return <label>{label}<input type="number" min={min} max={max} value={value}
    onChange={e=>set(e.target.value===''?'':Number(e.target.value))}/></label>;
}

export default function TenantPlanBuilder({data,section,go,send,busy,onCheckout=null}) {
  const {catalog,workspace:w,current,revision}=data;
  const draftKey=['spc:subscription:cart',data.tenantId,data.actor,revision,w?.id || 'next'].join(':');
  const defaults={
    planId:w?.planId || catalog.plans.find(p=>p.name.toLowerCase()===current?.plan_name?.toLowerCase())?.id || catalog.plans[0]?.id || 'custom',
    users:w?.users || Math.max(data.active || 1,current?.user_seat_limit || 1),
    branches:Math.max(1,data.branches || 1),months:w?.months || 12,quantities:w?.quantities || {},newAccounts:0,timing:'renewal',
  };
  const [draft,setDraft]=useState(()=>{
    try {
      const saved=JSON.parse(sessionStorage.getItem(draftKey));
      if (saved?.quantities && PLAN_CYCLES.some(c=>c.months===saved.months)) return saved;
    } catch { /* Optional session draft */ }
    return defaults;
  });
  useEffect(()=>{
    try { sessionStorage.setItem(draftKey,JSON.stringify(draft)); } catch { /* Quote can still be downloaded. */ }
  },[draft,draftKey]);
  const update=patch=>setDraft(old=>({...old,...patch}));
  const select=id=>{
    const selected=catalog.plans.find(p=>p.id===id);
    const quantities=Object.fromEntries(Object.entries(draft.quantities).filter(([k])=>!selected || selected.access[k]==='addon'));
    update({planId:id,quantities});
    go('build');
  };
  const plan=catalog.plans.find(p=>p.id===draft.planId);
  const cycle=PLAN_CYCLES.find(c=>c.months===draft.months);
  const cycles=<div className={s.row}>{PLAN_CYCLES.map(c=><button key={c.months} aria-pressed={c.months===draft.months}
    onClick={()=>update({months:c.months,timing:'renewal'})}>{c.name} · {c.discount}% off</button>)}</div>;
  if (section==='compare') return <SaasPlanMatrix
    catalog={{ ...catalog, cycles: PLAN_CYCLES, features: PLAN_FEATURES }}
    defaultView="featured"
    months={draft.months}
    onMonthsChange={months => update({ months, timing: 'renewal' })}
    onSelectPlan={select}
    onBuildCustom={() => select('custom')}
    onConfigureHybrid={id => select(id)}
  />;

  let result,error,best;
  try {
    result=tenantQuote(catalog,draft,w,new Date(data.checkedAt));
    if (draft.timing==='renewal' && ['build','store'].includes(section)) best=comparePlanQuotes(catalog,draft)[0];
  } catch(e) { error=e.message; }
  if (!['build','store'].includes(section)) return null;
  const q=result?.quote;
  const action=kind=>send({kind,options:result.options,revision,workspace:w?.id || null,total:q.total});
  const ready=Boolean(revision && !data.pending && !busy);
  return <>
    {cycles}
    <div className={s.split}>
      <div className={s.stack}>
        <article className={s.card}>
          <h3>{section==='store'?'Add users, branches or modules':'Build your plan'}</h3>
          <div className={s.row}>
            <label>Base plan<select value={draft.planId} onChange={e=>select(e.target.value)}>
              {catalog.plans.map(p=><option key={p.id} value={p.id}>{p.name} · {formatINR(p.rate)}</option>)}
              <option value="custom">Custom · modules only</option></select></label>
            <NumberField label="Total users" value={draft.users} min={1} set={users=>update({users})}/>
            <NumberField label="Active branches incl. HQ" value={draft.branches} min={1} set={branches=>update({branches})}/>
          </div>
          <span>Extra branches · recurring per company. The lowest-cost pack mix is applied.</span>
          <small>{Object.entries(catalog.packs).map(([size,price])=>size+' for '+formatINR(price)).join(' · ')}</small>
          {w && <label>Start<select value={draft.timing} onChange={e=>update({timing:e.target.value,months:w.months})}>
            <option value="renewal">Next renewal</option><option value="now">Current cycle · prorated to renewal</option></select></label>}
          {!w && <small>Full-cycle estimate. Existing billing stays unchanged.</small>}
        </article>
        <article className={s.card}>
          <h3>{plan?'Hybrid · optional extras':'Custom · select modules'}</h3>
          <small>Enter licence counts for selected users. Company controls need one licence. Use Leads + Calling for shared seats.</small>
          <p>Assign per-user feature add-ons under Licences after payment. Role permissions still apply.</p>
          {PLAN_FEATURES.map(f=>{
            const mode=plan?.access[f.code] || 'addon';
            return <div className={s.line} key={f.code}><span>{f.label}
              {mode==='addon' && <small>{formatINR(catalog.rates[f.code])} / {f.unit} / month</small>}</span>
              {mode==='addon'?<NumberField label={f.unit==='company'?'Company':'Seats'} max={f.unit==='company'?1:draft.users}
                value={draft.quantities[f.code]??0} set={n=>update({quantities:{...draft.quantities,[f.code]:n}})}/>:<b>{mode.replace('_',' ')}</b>}</div>;
          })}
          <NumberField label={'WhatsApp setup · '+formatINR(catalog.setup)+' per new account'} value={draft.newAccounts}
            set={newAccounts=>update({newAccounts})}/>
        </article>
      </div>
      <aside className={s.card}>
        <div className={s.line}><h3>Quote summary</h3><button onClick={()=>setDraft(defaults)}>Reset cart</button></div>
        {error && <p role="alert">{error}</p>}
        {q && <>
          <b>{q.name} · {q.cycle}</b>
          {q.lines.map(l=><div key={l.label} className={s.line}><span>{l.quantity} × {l.label}</span><b>{formatINR(l.amount)}</b></div>)}
          <span>{formatINR(q.monthly)} monthly · {q.included ?? 'Unlimited'} branches included</span>
          <span>Cycle discount −{formatINR(q.discount)}</span>
          {result.days && <span>Less {formatINR(q.priorTerm)} paid term, then prorated for {result.remaining}/{result.days} days</span>}
          <span>Recurring {formatINR(q.recurring)} · Setup {formatINR(q.setup)}</span>
          <strong>{formatINR(q.total)}</strong>
          <small>Excludes tax, calls, messages and AI usage. Review requests do not collect payment. Checkout shows the final amount.</small>
          {best && best.total<q.total && <button onClick={()=>select(best.id)}>Save {formatINR(q.total-best.total)} with {best.name}</button>}
          <button onClick={()=>downloadQuote({...result,revision})}>Download estimate</button>
          <button disabled={!ready} onClick={()=>action('quote')}>Save quotation</button>
          <button disabled={!ready} onClick={()=>action('submit')}>Submit cart for review</button>
          {onCheckout && <button className={s.primary} disabled={!ready} onClick={()=>onCheckout(result.options)}>{w && draft.timing==='renewal'?'Pay for next term':'Review checkout'}</button>}
        </>}
      </aside>
    </div>
  </>;
}
