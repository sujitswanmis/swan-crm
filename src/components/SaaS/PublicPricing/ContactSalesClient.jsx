'use client';

import React, { useState } from 'react';
import { PublicNav } from './PublicPricingClient';
import s from './PublicPricing.module.css';

export default function ContactSalesClient({ catalog }) {
  const [form, setForm] = useState({
    companyName: '', contactName: '', contactEmail: '', contactPhone: '',
    enquiryType: 'ENTERPRISE', planId: '', userCount: 25, branchCount: 5, notes: '', honeypot: '',
  });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    setMsg('');
    try {
      const res = await fetch('/api/public/saas-enquiry', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      });
      const data = await res.json();
      if (!res.ok || !data?.success) { setError(data?.error || 'Could not submit enquiry.'); return; }
      setMsg(data.message || 'Enquiry submitted.');
      setForm({ companyName: '', contactName: '', contactEmail: '', contactPhone: '', enquiryType: 'ENTERPRISE', planId: '', userCount: 25, branchCount: 5, notes: '', honeypot: '' });
    } catch {
      setError('Network error. Please retry.');
    } finally { setBusy(false); }
  }

  return (
    <div className={s.page}>
      <PublicNav />
      <main className={`${s.container} max-md:px-3! max-md:py-4! max-md:pb-10!`} style={{ maxWidth: 680 }}>
        <section className={`${s.hero} max-md:mb-4!`}>
          <h1 className="m-0 max-md:text-[22px]! max-md:leading-tight! max-md:mb-2!">Contact Sales &amp; Enterprise Quotes</h1>
          <p className="m-0 max-md:text-[13px]! max-md:leading-snug!">Need custom volume pricing, multi-branch setup, onboarding assistance or a live demo? Leave your details below.</p>
        </section>
        <form onSubmit={submit} className={`${s.card} max-md:p-3.5! max-md:gap-3!`}>
          <input tabIndex={-1} autoComplete="off" className="border-0" style={{ display: 'none' }} value={form.honeypot} onChange={e => setForm({ ...form, honeypot: e.target.value })} />
          <label className={`${s.field} w-full min-w-0`}>Company Name<input className="w-full min-w-0 box-border border border-solid border-slate-300" required value={form.companyName} onChange={e => setForm({ ...form, companyName: e.target.value })} /></label>
          <label className={`${s.field} w-full min-w-0`}>Contact Person<input className="w-full min-w-0 box-border border border-solid border-slate-300" required value={form.contactName} onChange={e => setForm({ ...form, contactName: e.target.value })} /></label>
          <label className={`${s.field} w-full min-w-0`}>Official Email<input className="w-full min-w-0 box-border border border-solid border-slate-300" required type="email" value={form.contactEmail} onChange={e => setForm({ ...form, contactEmail: e.target.value })} /></label>
          <label className={`${s.field} w-full min-w-0`}>Phone / WhatsApp<input className="w-full min-w-0 box-border border border-solid border-slate-300" value={form.contactPhone} onChange={e => setForm({ ...form, contactPhone: e.target.value })} /></label>
          <div className={`${s.contactFields} max-sm:grid-cols-1! max-sm:gap-2.5!`}>
            <label className={`${s.field} w-full min-w-0`}>Enquiry Type
              <select className="w-full min-w-0 box-border border border-solid border-slate-300" value={form.enquiryType} onChange={e => setForm({ ...form, enquiryType: e.target.value })}>
                <option value="ENTERPRISE">Enterprise Quote</option>
                <option value="CUSTOM_PLAN">Custom Plan</option>
                <option value="DEMO">Product Demo</option>
                <option value="CALLBACK">Callback Request</option>
              </select>
            </label>
            <label className={`${s.field} w-full min-w-0`}>Interested Plan
              <select className="w-full min-w-0 box-border border border-solid border-slate-300" value={form.planId} onChange={e => setForm({ ...form, planId: e.target.value })}>
                <option value="">Not sure yet</option>
                {(catalog.plans || []).map(p => <option key={p.id} value={p.id}>{p.name} (₹{p.rate})</option>)}
                <option value="custom">Custom / Hybrid</option>
              </select>
            </label>
          </div>
          <div className={`${s.contactFields} max-sm:grid-cols-1! max-sm:gap-2.5!`}>
            <label className={`${s.field} w-full min-w-0`}>Users<input className="w-full min-w-0 box-border border border-solid border-slate-300" type="number" min="1" value={form.userCount} onChange={e => setForm({ ...form, userCount: Number(e.target.value) || 1 })} /></label>
            <label className={`${s.field} w-full min-w-0`}>Branches<input className="w-full min-w-0 box-border border border-solid border-slate-300" type="number" min="1" value={form.branchCount} onChange={e => setForm({ ...form, branchCount: Number(e.target.value) || 1 })} /></label>
          </div>
          <label className={`${s.field} w-full min-w-0`}>Requirements / Notes<textarea className="w-full min-w-0 box-border border border-solid border-slate-300" rows={4} value={form.notes} onChange={e => setForm({ ...form, notes: e.target.value })} /></label>
          <button type="submit" className={`${s.ctaPrimary} w-full sm:w-auto border-0`} disabled={busy}>{busy ? 'Submitting…' : 'Submit Enquiry'}</button>
          {msg && <p role="status" className={`${s.note} m-0 max-md:text-[13px]`} style={{ background: '#dcfce7', borderColor: '#86efac', color: '#166534' }}>{msg}</p>}
          {error && <p role="alert" className={`${s.note} m-0 max-md:text-[13px]`}>{error}</p>}
        </form>
      </main>
    </div>
  );
}
