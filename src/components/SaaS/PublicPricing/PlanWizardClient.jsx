'use client';

import React, { useEffect, useState } from 'react';
import { readOrder, signupPath } from '@/lib/saasCommercial';
import Link from 'next/link';
import { runPublicPlanRecommendation } from '@/app/actions/saasPublic';
import { PublicNav } from './PublicPricingClient';
import s from './PublicPricing.module.css';

const fmt = v => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 }).format(Number(v || 0));

const TOGGLES = [
  ['needsAttendance', 'Normal Attendance'],
  ['needsGeoAttendance', 'Geo Attendance (Radius)'],
  ['needsLiveTracking', 'Live GPS / Field Force'],
  ['needsCrm', 'Lead Management (CRM)'],
  ['needsCalling', 'Cloud Calling'],
  ['needsParty', 'Party Master'],
  ['needsOrders', 'Daily Order Follow-up'],
  ['needsComplaints', 'Complaint Management'],
  ['needsWhatsapp', 'WhatsApp Official'],
  ['needsRecruitment', 'Recruiter / ATS'],
  ['needsPayroll', 'Payroll & Salary'],
  ['needsCompliance', 'Compliance & Assets'],
  ['needsGst', 'Billing & GST Book'],
  ['needsAudit', 'Roles / Org Audit Logs'],
  ['needsAiChat', 'AI Chat & Knowledge Base'],
  ['needsAiVoice', 'AI Voice Call Center'],
];

const FEATURE_TO_TOGGLE_KEYS = {
  ATTENDANCE: ['needsAttendance'],
  GEO: ['needsGeoAttendance'],
  FIELD_FORCE: ['needsLiveTracking'],
  LEADS_ONLY: ['needsCrm'],
  CALLING_STANDALONE: ['needsCalling'],
  LEADS_WITH_CALLING: ['needsCrm', 'needsCalling'],
  PARTY_MASTER: ['needsParty'],
  DAILY_ORDER_FOLLOWUP: ['needsOrders'],
  COMPLAINT_MANAGEMENT: ['needsComplaints'],
  WHATSAPP_OFFICIAL: ['needsWhatsapp'],
  RECRUITER: ['needsRecruitment'],
  PAYROLL_SALARY: ['needsPayroll'],
  COMPLIANCE_ASSETS: ['needsCompliance'],
  FINANCE_GST: ['needsGst'],
  AUDIT: ['needsAudit'],
  AI_SUITE: ['needsAiChat'],
  AI_VOICE_CALL_CENTER: ['needsAiVoice'],
};

function applyQuantitiesToToggles(target, quantities = {}) {
  const extraRequired = [];
  const selectedCodes = Object.entries(quantities || {})
    .filter(([, v]) => Number(v) > 0)
    .map(([k]) => k);
  for (const code of selectedCodes) {
    const toggleKeys = FEATURE_TO_TOGGLE_KEYS[code];
    if (toggleKeys) {
      for (const tk of toggleKeys) target[tk] = true;
    } else {
      extraRequired.push(code);
    }
  }
  return { selectedCodes, extraRequired };
}

export default function PlanWizardClient({
  catalog,
  embedded = false,
  initialMode = '',
  initialPlanId = '',
  initialMonths = 12,
  initialUsers = null,
  initialBranches = null,
  initialQuantities = null,
  onSelectOrder = null,
}) {
  const buildInitialAnswers = () => {
    const baseAnswers = {
      businessType: 'Distribution / Dealer Network',
      expectedGrowth: 'MODERATE',
      employees: Number(initialUsers) >= 1 ? Math.floor(Number(initialUsers)) : 15,
      branches: Number(initialBranches) >= 1 ? Math.floor(Number(initialBranches)) : 3,
      months: [1, 3, 6, 12].includes(Number(initialMonths)) ? Number(initialMonths) : 12,
      needsCrm: false,
      needsAttendance: false,
      needsCalling: false,
      requiredFeatures: [],
      baseName: '',
    };
    const { selectedCodes, extraRequired } = applyQuantitiesToToggles(baseAnswers, initialQuantities);
    if (!embedded && initialMode !== 'custom' && selectedCodes.length === 0 && !initialPlanId) {
      baseAnswers.needsCrm = true;
      baseAnswers.needsAttendance = true;
    }
    if (embedded && initialPlanId && initialPlanId !== 'custom') {
      const base = catalog?.plans?.find(p => p.id === initialPlanId);
      if (base) {
        baseAnswers.baseName = base.name;
        baseAnswers.requiredFeatures = [
          ...new Set([
            ...extraRequired,
            ...Object.keys(base.access || {}).filter(key => base.access[key] === 'included'),
          ]),
        ];
      } else {
        baseAnswers.requiredFeatures = extraRequired;
      }
    } else {
      baseAnswers.requiredFeatures = extraRequired;
    }
    return baseAnswers;
  };
  const [answers, setAnswers] = useState(buildInitialAnswers);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (embedded) return;
    const params = new URLSearchParams(location.search);
    const modeParam = params.get('mode');
    const monthsParam = Number(params.get('months'));
    const validMonths = [1, 3, 6, 12].includes(monthsParam) ? monthsParam : null;
    const planParam = params.get('plan');
    if (!planParam && modeParam === 'custom') {
      const timer = setTimeout(() => setAnswers(a => ({
        ...a,
        ...(validMonths ? { months: validMonths } : {}),
        needsCrm: false,
        needsAttendance: false,
        requiredFeatures: [],
        baseName: '',
      })), 0);
      return () => clearTimeout(timer);
    }
    if (!planParam) {
      if (validMonths) {
        const timer = setTimeout(() => setAnswers(a => ({ ...a, months: validMonths })), 0);
        return () => clearTimeout(timer);
      }
      return;
    }
    try {
      const input = readOrder(params);
      const base = catalog.plans.find(p => p.id === input.planId);
      if (!base) return;
      const baseIncluded = Object.keys(base.access || {}).filter(key => base.access[key] === 'included');
      const timer = setTimeout(() => setAnswers(a => {
        const next = {
          ...a,
          employees: input.users,
          branches: input.branches,
          months: input.months,
          needsCrm: false,
          needsAttendance: false,
          baseName: base.name,
        };
        const { extraRequired } = applyQuantitiesToToggles(next, input.quantities);
        next.requiredFeatures = [...new Set([...baseIncluded, ...extraRequired])];
        return next;
      }), 0);
      return () => clearTimeout(timer);
    } catch { /* Keep the editable defaults for invalid links. */ }
  }, [catalog, embedded]);

  async function calculate(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const res = await runPublicPlanRecommendation(answers);
      if (!res?.success) { setError(res?.error || 'Could not compute recommendation.'); return; }
      setResult(res.recommendation);
    } finally { setBusy(false); }
  }

  const content = (
    <>
      {!embedded && (
        <section className={`${s.hero} max-md:mb-4!`}>
          <h1 className="m-0 max-md:text-[22px]! max-md:leading-tight! max-md:mb-2!">Build Your Plan — Smart Recommendation</h1>
          <p className="m-0 max-md:text-[13px]! max-md:leading-snug!">Select your team size, branches and required modules. We compare Fixed, Custom and Hybrid options without silently dropping any required feature.</p>
        </section>
      )}

      <form onChange={()=>setResult(null)} onSubmit={calculate} className={`${s.card} max-md:p-3.5! max-md:gap-3!`}>
        <div className="grid grid-cols-1 sm:flex sm:flex-wrap gap-3 sm:gap-3.5">
          <label className={`${s.field} w-full sm:w-auto min-w-0`}>Business Type
            <select className="w-full sm:w-auto min-w-0 box-border border border-solid border-slate-300" value={answers.businessType} onChange={e => setAnswers({ ...answers, businessType: e.target.value })}>
              <option>Distribution / Dealer Network</option>
              <option>Manufacturing</option>
              <option>Services / Agency</option>
              <option>Retail / Multi-branch</option>
              <option>Sales / Call Center</option>
            </select>
          </label>
          <label className={`${s.field} w-full sm:w-auto min-w-0`}>Expected 12m Growth
            <select className="w-full sm:w-auto min-w-0 box-border border border-solid border-slate-300" value={answers.expectedGrowth} onChange={e => setAnswers({ ...answers, expectedGrowth: e.target.value })}>
              <option value="STEADY">Steady</option>
              <option value="MODERATE">Moderate (2x)</option>
              <option value="HIGH">High (3x+)</option>
            </select>
          </label>
          <label className={`${s.field} w-full sm:w-auto min-w-0`}>Employees
            <input className="w-full sm:w-auto min-w-0 box-border border border-solid border-slate-300" type="number" min="1" max="10000" value={answers.employees} onChange={e => setAnswers({ ...answers, employees: Math.max(1, Number(e.target.value) || 1) })} />
          </label>
          <label className={`${s.field} w-full sm:w-auto min-w-0`}>Branches incl. HQ
            <input className="w-full sm:w-auto min-w-0 box-border border border-solid border-slate-300" type="number" min="1" max="1000" value={answers.branches} onChange={e => setAnswers({ ...answers, branches: Math.max(1, Number(e.target.value) || 1) })} />
          </label>
          <label className={`${s.field} w-full sm:w-auto min-w-0`}>Billing Cycle
            <select className="w-full sm:w-auto min-w-0 box-border border border-solid border-slate-300" value={answers.months} onChange={e => setAnswers({ ...answers, months: Number(e.target.value) })}>
              {(catalog.cycles || []).map(c => <option key={c.months} value={c.months}>{c.name} ({c.discount}% off)</option>)}
            </select>
          </label>
        </div>
        <div className={`${s.grid} max-md:grid-cols-1! max-md:gap-2!`}>
          {answers.baseName && <p className="m-0 max-md:text-[13px]">Keeping all features from {answers.baseName}. <button type="button" className="border border-solid border-slate-300 bg-slate-100 rounded px-2 py-0.5 text-xs cursor-pointer" onClick={()=>setAnswers({...answers,requiredFeatures:[],baseName:''})}>Clear base</button></p>}
          {TOGGLES.map(([key, label]) => (
            <label key={key} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, fontWeight: 600 }}>
              <input className="border border-solid border-slate-300 shrink-0" type="checkbox" checked={Boolean(answers[key])} onChange={e => setAnswers({ ...answers, [key]: e.target.checked })} />
              {label}
            </label>
          ))}
        </div>
        <button type="submit" className={`${s.ctaPrimary} w-full sm:w-auto border-0`} disabled={busy}>
          {busy ? 'Analyzing plans…' : 'Calculate Best Fixed / Custom / Hybrid'}
        </button>
      </form>

      {error && <p role="alert" className={`${s.note} m-0 max-md:text-[13px]`}>{error}</p>}

      {result && (
        <section className={`${s.section} max-md:mt-6!`}>
          <p className={`${s.note} m-0 max-md:text-xs! max-md:px-3! max-md:py-2.5!`}>{result.reason}</p>
          <div className={`${s.grid} max-md:grid-cols-1! max-md:gap-2.5!`}>
            {[
              ['Lowest Eligible Option', result.lowestEligible],
              ['Recommended Growth', result.recommendedGrowth],
              ['Best Fixed Plan', result.bestFixed],
              ['Best Hybrid Option', result.bestHybrid],
              ['Custom Per-Module', result.bestCustom],
            ].filter(([, v]) => Boolean(v)).map(([title, item]) => (
              <article key={title} className={`${s.card} ${item === result.lowestEligible ? s.featured : ''} max-md:p-3.5! max-md:gap-2!`}>
                <span className={s.pill} style={{ margin: 0 }}>{title}</span>
                <h3 className="m-0 max-md:text-[15px]!">{item.quote.name} ({item.mode})</h3>
                <div className={`${s.price} max-md:text-[22px]!`}>{fmt(item.quote.total)}</div>
                <p className={`${s.muted} m-0 max-md:text-xs!`}>{item.quote.cycle} incl. 18% GST preview · {item.quote.pack?.mix || 'Included branches'}</p>
                {onSelectOrder ? (
                  <button
                    type="button"
                    className={`${s.ctaPrimary} w-full sm:w-auto border-0`}
                    onClick={() => onSelectOrder({
                      planId: item.planId,
                      users: item.quote.users,
                      branches: item.quote.branches,
                      months: result.inputs.months,
                      quantities: item.quantities || {},
                    })}
                  >
                    Use This Plan
                  </button>
                ) : (
                  <Link href={signupPath({planId:item.planId,users:item.quote.users,branches:item.quote.branches,months:result.inputs.months,quantities:item.quantities||{}})} className={`${s.ctaPrimary} w-full sm:w-auto`}>
                    Select &amp; Sign Up
                  </Link>
                )}
              </article>
            ))}
          </div>
        </section>
      )}
    </>
  );

  if (embedded) return <div>{content}</div>;

  return (
    <div className={s.page}>
      <PublicNav />
      <main className={`${s.container} max-md:px-3! max-md:py-4! max-md:pb-10!`}>{content}</main>
    </div>
  );
}
