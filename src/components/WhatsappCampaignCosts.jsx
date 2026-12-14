'use client';

import React, { useEffect, useRef, useState } from 'react';
import { officialCosts } from '@/app/actions/whatsappOfficialOperations';
import { fastSnapshot, rememberSnapshot } from '@/utils/whatsappOfficialCache';

const today = () => new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const number = value => Number(value).toLocaleString('en-IN',{maximumFractionDigits:8});
export default function WhatsappCampaignCosts({target,scope,isActive,allowWallet=false}) {
  const [from,setFrom]=useState(today);
  const [to,setTo]=useState(today);
  const [report,setReport]=useState(null);
  const [wallet,setWallet]=useState(null);
  const [rate,setRate]=useState('');
  const [busy,setBusy]=useState(false);
  const [note,setNote]=useState('');
  const [search,setSearch]=useState('');
  const {workspace,provider}=target;
  const key=scope && scope+'/'+from+'/'+to;
  const request=useRef(0);
  const cancel=React.useCallback(()=>{request.current++;},[]);
  const fetchData=React.useCallback(async (balance=false)=>{
    const id=++request.current;
    if (balance) setWallet(null);
    setBusy(true);
    try {
      const result=await officialCosts({workspace,provider,from,to,wallet:balance});
      if (request.current!==id) return;
      if (!result.success) {
        if(!balance) setReport(null);
        setWallet(null);
        setNote(result.error);
        return;
      }
      if (balance) setWallet(result.wallet);
      else {
        const next={key,rows:result.rows,asOf:Date.now()};
        setReport(next);
        rememberSnapshot(key,next);
      }
      setNote('');
    } catch { if (request.current === id) setNote('Unable to refresh. Check your connection.'); }
    finally { if(request.current===id)setBusy(false); }
  },[workspace,provider,from,to,key,request]);
  useEffect(()=>{
    if (!isActive) return;
    const timer=setTimeout(()=>fetchData(),250);
    return ()=>{clearTimeout(timer);cancel();};
  },[fetchData,isActive,cancel]);
  const data=report?.key===key ? report : null;
  const rows=(data?.rows || []).filter(row=>row.campaign.toLowerCase().includes(search.trim().toLowerCase()));
  const totals=rows.reduce((acc,row)=>{
    for(const field of ['attempts','accepted','delivered','reads','failed','charged'])acc[field]+=Number(row[field]);
    if (row.unit==='credits' && row.amount!=null) acc.credits=(acc.credits || 0)+Number(row.amount);
    return acc;
  },{attempts:0,accepted:0,delivered:0,reads:0,failed:0,charged:0,credits:null});
  const estimate = rate.trim() && Number(rate)>=0 && Number.isFinite(Number(rate)) && totals.credits!=null;
  return <>
    <div className="wao-tools">
      <label>From <input type="date" value={from} onChange={e=>setFrom(e.target.value)}/></label>
      <label>To <input type="date" value={to} onChange={e=>setTo(e.target.value)}/></label>
      <input aria-label="Search campaigns" placeholder="Filter campaigns" value={search} onChange={e=>setSearch(e.target.value)}/>
      <button type="button" disabled={busy} onClick={()=>fetchData()}>Refresh</button>
      {allowWallet && <button type="button" disabled={busy} onClick={()=>fetchData(true)}>Check wallet</button>}
    </div>
    {allowWallet && <p role="status">Account wallet · {wallet
      ? number(wallet.amount)+' '+wallet.currency+' · '+new Date(wallet.asOf).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'})+' IST'
      : 'Check the saved provider account balance across all campaigns.'}</p>}
    {note && <p role="alert">{note}</p>}
    {busy && <small role="status">{fastSnapshot(key)?.asOf ? 'Refreshing saved report…' : 'Loading report…'}</small>}
    {data && <>
      <div className="wao-grid wao-metrics">{['attempts','accepted','delivered','reads','failed'].map(label=>
        <article key={label}><small>{label}</small><strong>{number(totals[label])}</strong></article>)}</div>
      <p>Reported charge · <strong>{totals.credits==null?'Unavailable':number(totals.credits)+' credits'}</strong> · {totals.charged} of {totals.attempts} attempts with billing data</p>
      {totals.credits!=null && <label>Estimate per credit (₹) <input type="number" min="0" step="any" value={rate} placeholder="Enter your rate" onChange={e=>setRate(e.target.value)}/>
        {estimate && <strong> Estimated ₹{number(totals.credits*Number(rate))}</strong>}</label>}
      <small>IST · Tracked campaign attempts only. Delivered includes read receipts. Charges can change after refunds.</small>
      {!rows.length && <p>No tracked campaigns in this period.</p>}
      <div className="wao-grid">{rows.map(row=><article key={row.campaign+'/'+row.unit}>
        <strong>{row.campaign}</strong>
        <small>{row.attempts} attempts · {row.accepted} accepted · {row.delivered} delivered · {row.reads} read · {row.failed} failed</small>
        <p>{row.amount==null?'Charge unavailable':number(row.amount)+' '+row.unit}</p>
      </article>)}</div>
    </>}
  </>;
}
