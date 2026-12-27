'use client';

import { recordPublicEvent } from '@/app/actions/saasPublic';
import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { publicOrder,signupPath } from '@/lib/saasCommercial';
import SaasPlanMatrix from '@/components/SaaS/SaasPlanMatrix';
import s from './PublicPricing.module.css';

const fmt = paise => new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  minimumFractionDigits: Number(paise || 0) % 100 === 0 ? 0 : 2,
}).format(Number(paise || 0) / 100);

export function PublicNav() {
  const [analytics,setAnalytics]=useState(false);
  const log=()=>{
    const event={'/pricing':'PRICING_VISIT','/compare-plans':'COMPARE_VIEW','/build-your-plan':'BUILD_PLAN_VIEW'}[location.pathname];
    if(event) recordPublicEvent(event,true).catch(()=>{});
  };
  useEffect(()=>{
    try {
      const ref=new URLSearchParams(location.search).get('ref');
      if(ref && /^[a-z0-9_-]{2,40}$/i.test(ref)) sessionStorage.setItem('saas-ref',ref);
      if(sessionStorage.getItem('saas-events')==='yes'){
        log();
        const timer=setTimeout(()=>setAnalytics(true),0);
        return ()=>clearTimeout(timer);
      }
    } catch { /* Session storage is optional. */ }
  },[]);
  return (
    <header className={s.nav}>
      <Link href="/pricing" className={s.brand}>SPC Workspace</Link>
      <nav className={s.links} aria-label="Public pricing navigation">
        <Link href="/pricing">Pricing</Link>
        <Link href="/compare-plans">Compare Plans</Link>
        <Link href="/build-your-plan">Build Your Plan</Link>
        <Link href="/contact-sales">Contact Sales</Link>
        <Link href="/login">Sign In</Link>
        <label><input type="checkbox" checked={analytics} onChange={e=>{
          const consent=e.target.checked;
          setAnalytics(consent);
          try{sessionStorage.setItem('saas-events',consent?'yes':'no');}catch{}
          if(consent) log();
        }}/> Share anonymous page views</label>
        <Link href="/workspace-signup" className={s.ctaPrimary}>Start Free Trial</Link>
      </nav>
    </header>
  );
}

export default function PublicPricingClient({ catalog }) {
  const [months, setMonths] = useState(12);
  const [users, setUsers] = useState(10);
  const [branches, setBranches] = useState(2);

  const plans = catalog.plans || [];
  const minRate = plans.length ? Math.min(...plans.map(p => Number(p.rate || 0))) : 99;
  const maxRate = plans.length ? Math.max(...plans.map(p => Number(p.rate || 0))) : 1199;
  const routerNav = path => { if (typeof window !== 'undefined') window.location.assign(path); };

  return (
    <div className={s.page}>
      <PublicNav />
      <main className={s.container}>
        <section className={s.hero}>
          <span className={s.pill}>{catalog.isPreview ? 'Published Preview' : `Published Revision #${catalog.revision}`}</span>
          <h1>Simple, transparent pricing from {fmt(minRate * 100)} to {fmt(maxRate * 100)}</h1>
          <p>Fixed plans, Custom per-module plans, or Hybrid bundles. Billing-cycle discounts calculated in exact integer paise.</p>
        </section>

        <section className={s.controls} aria-label="Pricing calculator controls">
          <label className={s.field}>Users
            <input type="number" min="1" max="10000" value={users} onChange={e => setUsers(Math.min(10000,Math.max(1,Math.floor(Number(e.target.value)||1))))} />
          </label>
          <label className={s.field}>Active branches incl. HQ
            <input type="number" min="1" max="1000" value={branches} onChange={e => setBranches(Math.min(1000,Math.max(1,Math.floor(Number(e.target.value)||1))))} />
          </label>
        </section>

        <SaasPlanMatrix
          catalog={catalog}
          defaultView="featured"
          months={months}
          onMonthsChange={setMonths}
          users={users}
          onBuildCustom={() => routerNav(`/build-your-plan?mode=custom&users=${users}&branches=${branches}&months=${months}`)}
          onConfigureHybrid={planId => routerNav(`/build-your-plan?plan=${planId}&users=${users}&branches=${branches}&months=${months}`)}
          getCardNote={(plan, activeCycle) => {
            const { quote } = publicOrder(catalog, { planId: plan.id, users, branches, months: activeCycle.months });
            return (
              <>
                Full {activeCycle.name} ({users} users): <b>{fmt(quote.recurring * 100)}</b>
                {quote.discount > 0 && <> · Save {fmt(quote.discount * 100)}</>}
                <br />{quote.pack.amount ? `Extra branches · ${quote.pack.mix} · ${fmt(quote.pack.amount * 100)}/mo before discount` : 'Branches included'} · before GST
              </>
            );
          }}
          renderCardFooter={(plan, { isPopular }) => {
            const input = { planId: plan.id, users, branches, months };
            return (
              <>
                <Link href={signupPath(input)} className={isPopular ? s.ctaPrimary : s.ctaSecondary}>Buy Now</Link>
                {plan.trial && <Link href={signupPath(input, 'trial')} className={s.ctaSecondary}>Start Free Trial</Link>}
                <Link href={`/build-your-plan?plan=${plan.id}&users=${users}&branches=${branches}&months=${months}`} className={s.ctaSecondary}>
                  Customize / Hybrid
                </Link>
              </>
            );
          }}
          renderMatrixCta={plan => {
            const input = { planId: plan.id, users, branches, months };
            return <Link href={signupPath(input)} className={s.ctaPrimary}>Choose {plan.name}</Link>;
          }}
        />

        <p className={s.note}>{catalog.usageDisclaimer} GST applicable as per invoice tax configuration.</p>

        <section className={s.section}>
          <h2>Additional Branch Packs (Recurring per Company)</h2>
          <p className={s.muted}>Branch charges apply per company and never multiply by user count. HQ counts as 1 active branch.</p>
          <div className={s.grid} style={{ marginTop: 12 }}>
            {Object.entries(catalog.packs || {}).map(([pack, price]) => (
              <div key={pack} className={s.card}>
                <h3>{pack === 'unlimited' ? 'Unlimited Branches' : `+${pack} Branch${pack === '1' ? '' : 'es'}`}</h3>
                <div className={s.price}>₹{price}<span className={s.muted}> / company / mo</span></div>
              </div>
            ))}
          </div>
        </section>

        <section className={s.section}>
          <h2>Frequently Asked Questions</h2>
          <div className={s.faq}>
            <details><summary>Can we mix a Fixed Plan with extra modules (Hybrid)?</summary><p>Yes. Choose any base plan and add individual modules, user licences or branch packs in Build Your Plan.</p></details>
            <details><summary>Are calling, WhatsApp and AI usage included?</summary><p>No. Software licences and metered provider consumption (calling minutes, Meta WhatsApp messages, AI tokens/voice, SMS) are billed separately.</p></details>
            <details><summary>Does Location Master require a paid module?</summary><p>Viewing Location Master and submitting location add requests are included in all plans; editing global locations is Master Admin only.</p></details>
            <details><summary>What happens to inactive branches?</summary><p>Inactive branches keep all historical data intact and do not count toward active branch capacity.</p></details>
          </div>
        </section>
      </main>
    </div>
  );
}
