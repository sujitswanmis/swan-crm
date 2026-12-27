'use client';

import React, { useEffect, useState } from 'react';
import { findLicenceUsers } from '@/app/actions/saasTenantCenter';
import { PLAN_FEATURES } from '@/config/saasPlanCatalog';
import s from './TenantSubscriptionCenter.module.css';

export default function TenantLicences({data,send,busy,go}) {
  const [query,setQuery]=useState('');
  const [users,setUsers]=useState([]);
  const [target,setTarget]=useState('');
  const [error,setError]=useState('');
  const enabled=Boolean(data.workspace && data.items.length);
  useEffect(()=>{
    if (!enabled) return;
    let active=true;
    const timer=setTimeout(async()=>{
      try {
        const result=await findLicenceUsers(data.tenantId,query);
        if (active) {
          setUsers(result.users || []);
          setError(result.error || '');
        }
      } catch { if (active) setError('Connect to search for employees.'); }
    },250);
    return ()=>{active=false;clearTimeout(timer);};
  },[enabled,data.tenantId,query]);

  return <>
    <div className={s.row}><button onClick={()=>go('store')}>Request additional seats</button>
      <span>Assignments reserve purchased seats. Role permissions stay separate.</span></div>
    {!enabled ? <p>No active paid seat pools. Existing licences are shown under Billing & Invoices.</p> :
      <div className={s.row}>
        <label>Find employee<input type="search" value={query} placeholder="Search by name" onChange={e=>{setQuery(e.target.value);setTarget('');}}/></label>
        <label>Assign or transfer to<select value={target} onChange={e=>setTarget(e.target.value)}>
          <option value="">Choose an employee</option>{users.map(u=><option key={u.id} value={u.id}>{u.label}</option>)}</select></label>
        {error && <span role="alert">{error}</span>}
      </div>}
    {enabled && data.items.map(pool=>{
      const blocked=busy || !target || pool.assigned.includes(target);
      return <article className={s.card} key={pool.id}>
        <div className={s.line}><h3>{PLAN_FEATURES.find(f=>f.code===pool.code)?.label || pool.code} · {pool.assigned.length}/{pool.quantity} · {Math.max(0, pool.quantity - pool.assigned.length)} available</h3>
          <button disabled={blocked || pool.assigned.length>=pool.quantity}
            onClick={()=>send({kind:'assign',item:pool.id,to:target})}>Assign seat</button></div>
        {pool.code === 'LEADS_WITH_CALLING' && <small>One shared seat covers Leads and Calling for the same person.</small>}
        {PLAN_FEATURES.some(f=>f.code===pool.code && f.kind==='control') &&
          <small>Assign this add-on to eligible employees. Refresh the workspace after licence changes.</small>}
        {pool.assigned.map(from=><div key={from} className={s.line}>
          <span>{users.find(u=>u.id===from)?.label || from}</span>
          <div className={s.row}>
            <button disabled={blocked} onClick={()=>send({kind:'transfer',item:pool.id,from,to:target})}>Transfer</button>
            <button disabled={busy} onClick={()=>send({kind:'release',item:pool.id,from})}>Release</button>
          </div>
        </div>)}
      </article>;
    })}
  </>;
}
