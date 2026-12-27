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
    <header className={`${s.nav} max-md:px-3! max-md:py-2.5! max-md:gap-2!`}>
      <Link href="/pricing" className={`${s.brand} max-md:text-[15px]! shrink-0`}>SPC Workspace</Link>
      <nav className={`${s.links} max-md:w-full max-md:flex-nowrap! max-md:overflow-x-auto max-md:whitespace-nowrap no-scrollbar max-md:gap-3! max-md:text-xs! max-md:pb-0.5 md:flex-wrap`} aria-label="Public pricing navigation">
        <Link href="/pricing" className="shrink-0">Pricing</Link>
        <Link href="/compare-plans" className="shrink-0">Compare Plans</Link>
        <Link href="/build-your-plan" className="shrink-0">Build Your Plan</Link>
        <Link href="/contact-sales" className="shrink-0">Contact Sales</Link>
        <Link href="/login" className="shrink-0">Sign In</Link>
        <label className="shrink-0 inline-flex items-center gap-1.5"><input type="checkbox" className="border border-solid border-slate-300" checked={analytics} onChange={e=>{
          const consent=e.target.checked;
          setAnalytics(consent);
          try{sessionStorage.setItem('saas-events',consent?'yes':'no');}catch{}
          if(consent) log();
        }}/> Share anonymous page views</label>
        <Link href="/workspace-signup" className={`${s.ctaPrimary} shrink-0 max-md:py-1.5! max-md:px-3! max-md:text-xs!`}>Start Free Trial</Link>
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
      <main className={`${s.container} max-md:px-3! max-md:py-4! max-md:pb-10!`}>
        <style dangerouslySetInnerHTML={{ __html: `
          @media (max-width: 767.98px) {
            .pub-matrix-wrap { width: 100%; min-width: 0; }
            .pub-matrix-wrap [role="group"] { flex-wrap: nowrap !important; overflow-x: auto !important; white-space: nowrap; scrollbar-width: none; max-width: 100%; }
            .pub-matrix-wrap [role="group"]::-webkit-scrollbar { display: none; }
            .pub-matrix-wrap [role="group"] > button { flex: 0 0 auto !important; white-space: nowrap !important; }
            .pub-matrix-wrap [class*="controlsRight"] { width: 100%; }
            .pub-matrix-wrap [class*="controlsRight"] > * { width: 100%; min-width: 0; }
            .pub-matrix-wrap [class*="featuredCard"] { min-width: 0; padding: 14px 12px 12px; }
            .pub-matrix-wrap table button, .pub-matrix-wrap table a { white-space: normal; word-break: break-word; line-height: 1.2; padding: 6px 4px; box-sizing: border-box; max-width: 100%; }
          }
        ` }} />
        <section className={`${s.hero} max-md:mb-4!`}>
          <span className={`${s.pill} max-md:mb-2! max-md:text-[11px]!`}>{catalog.isPreview ? 'Published Preview' : `Published Revision #${catalog.revision}`}</span>
          <h1 className="m-0 max-md:text-[22px]! max-md:leading-tight! max-md:mb-2!">Simple, transparent pricing from {fmt(minRate * 100)} to {fmt(maxRate * 100)}</h1>
          <p className="m-0 max-md:text-[13px]! max-md:leading-snug!">Fixed plans, Custom per-module plans, or Hybrid bundles. Billing-cycle discounts calculated in exact integer paise.</p>
        </section>

        <section className={`${s.controls} max-md:flex-col! max-md:items-stretch! max-md:p-3! max-md:gap-2.5! max-md:mb-4!`} aria-label="Pricing calculator controls">
          <label className={`${s.field} w-full sm:w-auto min-w-0`}>Users
            <input className="w-full sm:w-auto min-w-0 border border-solid border-slate-300 box-border" type="number" min="1" max="10000" value={users} onChange={e => setUsers(Math.min(10000,Math.max(1,Math.floor(Number(e.target.value)||1))))} />
          </label>
          <label className={`${s.field} w-full sm:w-auto min-w-0`}>Active branches incl. HQ
            <input className="w-full sm:w-auto min-w-0 border border-solid border-slate-300 box-border" type="number" min="1" max="1000" value={branches} onChange={e => setBranches(Math.min(1000,Math.max(1,Math.floor(Number(e.target.value)||1))))} />
          </label>
        </section>

        <div className="pub-matrix-wrap">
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
        </div>

        <p className={`${s.note} m-0 max-md:text-xs! max-md:px-3! max-md:py-2.5!`}>{catalog.usageDisclaimer} GST applicable as per invoice tax configuration.</p>

        <section className={`${s.section} max-md:mt-6!`}>
          <h2 className="m-0 max-md:text-[16px]! max-md:mb-1!">Additional Branch Packs (Recurring per Company)</h2>
          <p className={`${s.muted} m-0 max-md:text-xs!`}>Branch charges apply per company and never multiply by user count. HQ counts as 1 active branch.</p>
          <div className={`${s.grid} max-md:grid-cols-2! max-md:gap-2!`} style={{ marginTop: 12 }}>
            {Object.entries(catalog.packs || {}).map(([pack, price]) => (
              <div key={pack} className={`${s.card} max-md:p-3! max-md:gap-1!`}>
                <h3 className="m-0 max-md:text-[13px]!">{pack === 'unlimited' ? 'Unlimited Branches' : `+${pack} Branch${pack === '1' ? '' : 'es'}`}</h3>
                <div className={`${s.price} max-md:text-[18px]!`}>₹{price}<span className={`${s.muted} max-md:text-[11px]!`}> / company / mo</span></div>
              </div>
            ))}
          </div>
        </section>

        <section className={`${s.section} max-md:mt-6!`}>
          <h2 className="m-0 max-md:text-[16px]! max-md:mb-2!">Frequently Asked Questions</h2>
          <div className={s.faq}>
            <details className="max-md:p-3!"><summary className="max-md:text-[13px]">Can we mix a Fixed Plan with extra modules (Hybrid)?</summary><p className="m-0 max-md:text-[13px] max-md:mt-1.5">Yes. Choose any base plan and add individual modules, user licences or branch packs in Build Your Plan.</p></details>
            <details className="max-md:p-3!"><summary className="max-md:text-[13px]">Are calling, WhatsApp and AI usage included?</summary><p className="m-0 max-md:text-[13px] max-md:mt-1.5">No. Software licences and metered provider consumption (calling minutes, Meta WhatsApp messages, AI tokens/voice, SMS) are billed separately.</p></details>
            <details className="max-md:p-3!"><summary className="max-md:text-[13px]">Does Location Master require a paid module?</summary><p className="m-0 max-md:text-[13px] max-md:mt-1.5">Viewing Location Master and submitting location add requests are included in all plans; editing global locations is Master Admin only.</p></details>
            <details className="max-md:p-3!"><summary className="max-md:text-[13px]">What happens to inactive branches?</summary><p className="m-0 max-md:text-[13px] max-md:mt-1.5">Inactive branches keep all historical data intact and do not count toward active branch capacity.</p></details>
          </div>
        </section>
      </main>
    </div>
  );
}
