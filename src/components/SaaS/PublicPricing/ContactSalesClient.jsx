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
      <main className={s.container} style={{ maxWidth: 680 }}>
        <section className={s.hero}>
          <h1>Contact Sales &amp; Enterprise Quotes</h1>
          <p>Need custom volume pricing, multi-branch setup, onboarding assistance or a live demo? Leave your details below.</p>
        </section>
        <form onSubmit={submit} className={s.card}>
          <input tabIndex={-1} autoComplete="off" style={{ display: 'none' }} value={form.honeypot} onChange={e => setForm({ ...form, honeypot: e.target.value })} />
          <label className={s.field}>Company Name<input required value={form.companyName} onChange={e => setForm({ ...form, companyName: e.target.value })} /></label>
          <label className={s.field}>Contact Person<input required value={form.contactName} onChange={e => setForm({ ...form, contactName: e.target.value })} /></label>
          <label className={s.field}>Official Email<input required type="email" value={form.contactEmail} onChange={e => setForm({ ...form, contactEmail: e.target.value })} /></label>
          <label className={s.field}>Phone / WhatsApp<input value={form.contactPhone} onChange={e => setForm({ ...form, contactPhone: e.target.value })} /></label>
          <div className={s.contactFields}>
            <label className={s.field}>Enquiry Type
              <select value={form.enquiryType} onChange={e => setForm({ ...form, enquiryType: e.target.value })}>
                <option value="ENTERPRISE">Enterprise Quote</option>
                <option value="CUSTOM_PLAN">Custom Plan</option>
                <option value="DEMO">Product Demo</option>
                <option value="CALLBACK">Callback Request</option>
              </select>
            </label>
            <label className={s.field}>Interested Plan
              <select value={form.planId} onChange={e => setForm({ ...form, planId: e.target.value })}>
                <option value="">Not sure yet</option>
                {(catalog.plans || []).map(p => <option key={p.id} value={p.id}>{p.name} (₹{p.rate})</option>)}
                <option value="custom">Custom / Hybrid</option>
              </select>
            </label>
          </div>
          <div className={s.contactFields}>
            <label className={s.field}>Users<input type="number" min="1" value={form.userCount} onChange={e => setForm({ ...form, userCount: Number(e.target.value) || 1 })} /></label>
            <label className={s.field}>Branches<input type="number" min="1" value={form.branchCount} onChange={e => setForm({ ...form, branchCount: Number(e.target.value) || 1 })} /></label>
          </div>
          <label className={s.field}>Requirements / Notes<textarea rows={4} value={form.notes} onChange={e => setForm({ ...form, notes: e.target.value })} /></label>
          <button type="submit" className={s.ctaPrimary} disabled={busy}>{busy ? 'Submitting…' : 'Submit Enquiry'}</button>
          {msg && <p role="status" className={s.note} style={{ background: '#dcfce7', borderColor: '#86efac', color: '#166534' }}>{msg}</p>}
          {error && <p role="alert" className={s.note}>{error}</p>}
        </form>
      </main>
    </div>
  );
}
