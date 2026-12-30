'use client';

import React, { useEffect, useRef, useState } from 'react';
import { RefreshCw, Search, Wallet, X, Send, CheckCircle2, CheckCheck, Eye, XCircle } from 'lucide-react';
import { ExecutiveKpiCard } from '@/components/common/ExecutiveKpiCard';
import { CRMToolbar, crmStyles } from '@/components/common/CRMDesignSystem';
import { officialCosts } from '@/app/actions/whatsappOfficialOperations';
import { fastSnapshot, rememberSnapshot, readSnapshot, writeSnapshot } from '@/utils/whatsappOfficialCache';

const today = () => new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const number = value => Number(value).toLocaleString('en-IN',{maximumFractionDigits:8});
export default function WhatsappCampaignCosts({target,scope,isActive,scopeControls=null,allowWallet=false}) {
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
  const fetchData=React.useCallback(async (balance=false, force=false)=>{
    const id=++request.current;
    if (balance) setWallet(null);
    setBusy(true);
    try {
      let cached = null;
      if (!balance) {
        cached = fastSnapshot(key) || await readSnapshot(key);
        if (request.current !== id) return;
        if (cached?.rows && !report) {
          setReport({ key, rows: cached.rows, asOf: cached.asOf || Date.now(), version: cached.version });
        }
      }
      const result=await officialCosts({workspace,provider,from,to,wallet:balance,
        since: !balance && !force && cached?.version ? cached.version : null});
      if (request.current!==id) return;
      if (!result.success) {
        if(!balance) setReport(null);
        setWallet(null);
        setNote(result.error);
        return;
      }
      if (balance) setWallet(result.wallet);
      else if (result.unchanged && cached?.rows) {
        const next={key,rows:cached.rows,asOf:Date.now(),version:result.version || cached.version};
        setReport(next);
        rememberSnapshot(key,next);
      } else {
        const next={key,rows:result.rows,asOf:Date.now(),version:result.version || null};
        setReport(next);
        rememberSnapshot(key,next);
        await writeSnapshot(key,{version:next.version,asOf:next.asOf},(result.rows||[]).map(r=>({...r,key:r.campaign+'/'+r.unit})),true);
      }
      setNote('');
    } catch { if (request.current === id) setNote('Unable to refresh. Check your connection.'); }
    finally { if(request.current===id)setBusy(false); }
  },[workspace,provider,from,to,key,request,report]);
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
    <CRMToolbar style={{ display: 'flex', flexDirection: 'column', alignItems: 'stretch', gap: '0.65rem', padding: '12px 14px' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.5rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
          {scopeControls}
        </div>
        <div style={{ display: 'inline-flex', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem', marginLeft: 'auto' }}>
          {allowWallet && (
            <button
              type="button"
              className={crmStyles.button}
              disabled={busy}
              onClick={() => fetchData(true)}
              style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', height: '38px', padding: '0 0.85rem', border: '1px solid var(--border-light)', backgroundColor: 'var(--bg-surface)', color: 'var(--text-primary)', cursor: busy ? 'not-allowed' : 'pointer', whiteSpace: 'nowrap' }}
            >
              <Wallet size={14} />
              Check wallet
            </button>
          )}
          <button
            type="button"
            className={crmStyles.button}
            disabled={busy}
            onClick={() => fetchData(false, true)}
            style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', height: '38px', padding: '0 0.85rem', border: '1px solid var(--border-light)', backgroundColor: 'var(--bg-surface)', color: 'var(--text-primary)', cursor: busy ? 'not-allowed' : 'pointer', whiteSpace: 'nowrap' }}
          >
            <RefreshCw size={14} />
            Refresh
          </button>
        </div>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '0.55rem', paddingTop: '0.65rem', borderTop: '1px solid var(--border-light)' }}>
        <div style={{ position: 'relative', flex: '1 1 200px', minWidth: '170px', maxWidth: '300px' }}>
          <Search size={15} style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-secondary)', pointerEvents: 'none' }} />
          <input
            aria-label="Search campaigns"
            className={crmStyles.field}
            placeholder="Filter campaigns..."
            value={search}
            onChange={e => setSearch(e.target.value)}
            style={{ width: '100%', height: '38px', padding: '0 2rem 0 2.1rem', fontSize: '0.82rem', color: 'var(--text-primary)' }}
          />
          {search && (
            <button
              type="button"
              aria-label="Clear campaign filter"
              onClick={() => setSearch('')}
              style={{ position: 'absolute', right: '8px', top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-secondary)', padding: '2px', display: 'inline-flex', alignItems: 'center' }}
            >
              <X size={14} />
            </button>
          )}
        </div>

        <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', fontSize: '0.78rem', fontWeight: 600, color: 'var(--text-secondary)', whiteSpace: 'nowrap' }}>
          From
          <input
            type="date"
            className={crmStyles.field}
            value={from}
            onChange={e => setFrom(e.target.value)}
            style={{ height: '38px', padding: '0 0.6rem', fontSize: '0.82rem', color: 'var(--text-primary)' }}
          />
        </label>
        <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', fontSize: '0.78rem', fontWeight: 600, color: 'var(--text-secondary)', whiteSpace: 'nowrap' }}>
          To
          <input
            type="date"
            className={crmStyles.field}
            value={to}
            onChange={e => setTo(e.target.value)}
            style={{ height: '38px', padding: '0 0.6rem', fontSize: '0.82rem', color: 'var(--text-primary)' }}
          />
        </label>
      </div>
    </CRMToolbar>

    <section className="wao" aria-label="Campaign Costs">
      {allowWallet && (
        <div role="status" style={{
          display: 'flex',
          alignItems: 'center',
          gap: '0.5rem',
          padding: '0.6rem 0.85rem',
          borderRadius: '10px',
          border: '1px solid var(--border-light)',
          backgroundColor: 'var(--bg-primary)',
          fontSize: '0.82rem',
          color: 'var(--text-secondary)',
          marginBottom: '12px'
        }}>
          <Wallet size={15} style={{ flexShrink: 0, color: 'var(--accent-color)' }} />
          <span>
            <strong style={{ color: 'var(--text-primary)' }}>Account wallet</strong>
            {' · '}
            {wallet ? `${number(wallet.amount)} ${wallet.currency} · ${new Date(wallet.asOf).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} IST` :
              'Check the saved provider account balance across all campaigns.'}
          </span>
        </div>
      )}
      {note && <p role="alert">{note}</p>}
      {busy && <small role="status">{fastSnapshot(key)?.asOf ? 'Refreshing saved report…' : 'Loading report…'}</small>}
      {data && <>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5 my-3">
          {[
            ['attempts', Send, 'indigo'],
            ['accepted', CheckCircle2, 'blue'],
            ['delivered', CheckCheck, 'teal'],
            ['reads', Eye, 'emerald'],
            ['failed', XCircle, totals.failed > 0 ? 'rose' : 'slate'],
          ].map(([label, Icon, tone]) => (
            <ExecutiveKpiCard
              key={label}
              label={label}
              value={number(totals[label])}
              icon={Icon}
              tone={tone}
            />
          ))}
        </div>
        <p>Reported charge · <strong>{totals.credits == null ? 'Unavailable' : number(totals.credits) + ' credits'}</strong> · {totals.charged} of {totals.attempts} attempts with billing data</p>
        {totals.credits != null && <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap', fontSize: '0.84rem', marginBottom: '8px' }}>
          Estimate per credit (₹)
          <input type="number" min="0" step="any" value={rate} placeholder="Enter your rate" onChange={e => setRate(e.target.value)} />
          {estimate && <strong>Estimated ₹{number(totals.credits * Number(rate))}</strong>}
        </label>}
        <small>IST · Tracked campaign attempts only. Delivered includes read receipts. Charges can change after refunds.</small>
        {!rows.length && <p>No tracked campaigns in this period.</p>}
        <div className="wao-grid">{rows.map(row => <article key={row.campaign + '/' + row.unit}>
          <strong>{row.campaign}</strong>
          <small>{row.attempts} attempts · {row.accepted} accepted · {row.delivered} delivered · {row.reads} read · {row.failed} failed</small>
          <p>{row.amount == null ? 'Charge unavailable' : number(row.amount) + ' ' + row.unit}</p>
        </article>)}</div>
      </>}
    </section>
  </>;
}
