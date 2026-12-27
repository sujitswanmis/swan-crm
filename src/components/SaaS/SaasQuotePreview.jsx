'use client';

import React, { useState } from 'react';
import { Download, Calculator } from 'lucide-react';
import { PLAN_CYCLES, PLAN_FEATURES } from '@/config/saasPlanCatalog';
import { calculatePlanQuote, comparePlanQuotes, formatINR as inr } from '@/lib/saasPlanPricing';
import { verifyPlanQuote } from '@/app/actions/saasPlans';
import s from './SaasPlanManager.module.css';

const initial = { users: 20, branches: 10, months: 12, quantities: {}, gst: 0, newAccounts: 0, usage: 0, credit: 0, deal: null };
const valueOf = event => event.target.value === '' ? '' : Number(event.target.value);

function breakdown(quote) {
  return [
    ['Monthly recurring', quote.monthly], ['Full term before discount', quote.gross],
    ['Cycle saving', quote.discount], ['Full term after pricing', quote.term],
    ['Previous full-term charge', -quote.priorTerm],
    ['Recurring due now', quote.recurring], ['WhatsApp setup', quote.setup], ['Usage', quote.usage],
    ['Credit applied', -quote.credit], ['Tax preview', quote.tax], ['Estimated total', quote.total],
  ];
}

function download(quote, version, options) {
  const text = [
    'SPC Workspace    /    Quotation estimate', version, 'For review only. No payment or licence activation.',
    quote.name + '   ' + quote.cycle + '   ' + quote.users + ' users   ' + quote.branches + ' branches',
    'Term fraction: ' + (options.remaining ?? 1) + '/' + (options.days ?? 1) + '    GST preview: ' + options.gst + '%',
    options.deal === null ? 'Standard rates' : 'Negotiated term price, no additional cycle discount',
    '', ...quote.lines.map(line => line.label + '    ' + line.quantity + ' × ' + inr(line.rate) + '    ' + inr(line.amount)),
    '', ...breakdown(quote).map(([label, value]) => label + '    ' + inr(value)),
    '', 'Metered calls, messaging and AI are excluded unless entered under usage.',
  ].join('\r\n');
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
  link.download = 'SPC-Quote-' + options.planId + '-' + options.months + 'm.txt';
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

export default function SaasQuotePreview({ catalog, revision, selectedId }) {
  const [config, setConfig] = useState(initial);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const options = { ...config, planId: config.planId ?? selectedId };
  const update = patch => { setError(''); setConfig(old => ({ ...old, ...patch })); };
  const plan = catalog.plans.find(p => p.id === options.planId);
  let quote, problem, alternative;
  try {
    quote = calculatePlanQuote(catalog, options);
    alternative = comparePlanQuotes(catalog, options)[0];
  } catch (err) { problem = err.message; }

  async function exportQuote() {
    setBusy(true);
    try {
      if (!revision) return download(quote, 'Local pricing preview', options);
      const result = await verifyPlanQuote(revision, options);
      if (!result.success) return setError(result.error);
      if (JSON.stringify(result.quote) !== JSON.stringify(quote)) return setError('Quote changed. Refresh and retry.');
      download(result.quote, 'Verified catalog revision ' + revision, options);
    } catch { setError('Cannot verify this version. Check your connection and retry.'); }
    finally { setBusy(false); }
  }

  function number(key, label, min = 0) {
    return <label>{label}<input type="number" min={min} step={['deal','credit','usage','priorTerm'].includes(key) ? '0.01' : '1'}
      value={options[key] ?? ''} placeholder={key === 'deal' ? 'Use cycle price' : ''}
      onChange={event => update({ [key]: key === 'deal' && !event.target.value ? null : valueOf(event) })} /></label>;
  }

  return <section className={s.quote}>
    <div className={s.flex}><Calculator size={18}/><h3>Quote calculator</h3></div>
    <p>Choose a base plan and add selected seats for Hybrid. Choose Custom for individual modules.</p>
    <div className={s.fields}>
      <label>Base plan<select value={options.planId} onChange={event => update({ planId: event.target.value, quantities: {}, newAccounts: 0, deal: null })}>
        {catalog.plans.map(p => <option value={p.id} key={p.id} disabled={p.status !== 'active'}>{p.name}</option>)}
        <option value="custom">Custom</option>
      </select></label>
      <label>Billing cycle<select value={options.months} onChange={event => update({ months: valueOf(event), days: undefined, remaining: undefined, priorTerm: 0, deal: null })}>
        {PLAN_CYCLES.map(c => <option key={c.months} value={c.months}>{c.name} · {c.discount}% off</option>)}
      </select></label>
      {number('users', 'Users', 1)}{number('branches', 'Branches incl. HQ', 1)}
    </div>
    <details open={!plan || undefined}>
      <summary>Module and feature quantities</summary>
      <p>Count shared users only in Leads + Calling. Use separate groups for Basic and Full Analytics. Company controls accept 0 or 1.</p>
      <div className={s.fields}>
        {PLAN_FEATURES.map(({code, label, unit}) => {
          if (plan && plan.access[code] !== 'addon' && !options.quantities[code]) return null;
          return <label key={code}>{label} ({unit})<input type="number" min="0" max={unit === 'company' ? 1 : options.users}
            value={options.quantities[code] ?? 0} onChange={event => update({ quantities: { ...options.quantities, [code]: valueOf(event) } })} /></label>;
        })}
      </div>
    </details>
    <details><summary>Proration, usage, credit and tax</summary>
      <p>Use actual IST service days. Enter the negotiated amount for the whole recurring term. It replaces the standard discounted amount.</p>
      <div className={s.fields}>
        <label>Period<select value={options.days === undefined ? 'full' : 'partial'}
          onChange={event => update(event.target.value === 'full' ? { days: undefined, remaining: undefined, priorTerm: 0 } : { days: '', remaining: '', priorTerm: 0 })}>
          <option value="full">Full term</option><option value="partial">Remaining days</option></select></label>
        {options.days !== undefined && <>{number('days', 'Term days', 1)}{number('remaining', 'Days left', 1)}
          {number('priorTerm', 'Old discounted full term (₹)')}</>}
        {number('deal', 'Negotiated term (₹)')}{number('newAccounts', 'New WhatsApp accounts')}
        {number('usage', 'Usage (₹)')}{number('credit', 'Eligible credit (₹)')}
        <label>GST preview<select value={options.gst} onChange={event => update({ gst: valueOf(event) })}>
          <option value="0">Exclude tax</option><option value="18">Include 18%</option>
        </select></label>
      </div>
    </details>
    {problem && <p className={s.warning} role="alert">{problem}</p>}
    {quote && options.deal === null && <div>
      <h4>Recurring cost for a full term</h4>
      <p>All selected users, modules and branch packs. Setup, metered usage, credits and tax are separate.</p>
      <div className={s.cycles}>{PLAN_CYCLES.map(cycle => {
        const gross = quote.monthly * cycle.months;
        const saving = gross * cycle.discount / 100;
        return <div key={cycle.months}><span>{cycle.name} · {cycle.discount}% off</span>
          <b>{inr(gross - saving)}</b><span>Save {inr(saving)}</span></div>;
      })}</div>
    </div>}
    {quote && <div className={s.split}>
      <div><h4>Monthly items</h4>
        <p>{quote.included ?? 'Unlimited'} branches included · {quote.pack.mix} {quote.pack.amount ? 'extra pack' : ''}</p>
        {quote.lines.map(line => <div className={s.row} key={line.label}>
          <span>{line.label} · {line.quantity} × {inr(line.rate)}</span><b>{inr(line.amount)}</b></div>)}
        {alternative && <p className={s.notice}>Alternative covering selected features · {alternative.name} at {inr(alternative.total)}
          {alternative.total === quote.total ? ' (same cost)' : alternative.total < quote.total ? ' (save ' + inr(quote.total - alternative.total) + ')' : ' for the same term'}</p>}
        <p>Prices are estimates. Confirm employee assignments and module dependencies before sale. Metered services excluded unless entered.</p>
      </div>
      <div className={s.receipt}>
        <h4>{options.planId === 'custom' ? 'Custom' : quote.lines.length > 1 ? 'Hybrid' : 'Fixed'} · {quote.cycle}</h4>
        {breakdown(quote).map(([title, amount]) => <div className={s.row} key={title}><span>{title}</span><b>{inr(amount)}</b></div>)}
        <button type="button" className={s.primary} disabled={busy} onClick={exportQuote}><Download size={15}/> Download {revision ? 'verified quote' : 'preview'}</button>
        {error && <p role="alert">{error}</p>}
      </div>
    </div>}
  </section>;
}
