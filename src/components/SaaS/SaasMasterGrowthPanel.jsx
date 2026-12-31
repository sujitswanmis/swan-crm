'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { TrendingUp, BarChart3, Building2, Users, Wallet, Receipt, Percent, RotateCcw } from 'lucide-react';
import { ExecutiveKpiCard } from '@/components/common/ExecutiveKpiCard';
import { ExportSplitButton, useDataPowers } from '@/components/common/TableDataActions';
import { listMasterCoupons, saveMasterCoupon } from '@/app/actions/saasCoupons';
import { listMasterSalesPipeline, updateSalesEnquiryStage, updateMasterTrialPolicy, createShareableSalesQuotation } from '@/app/actions/saasSales';
import { getMasterReferralOverview, updateMasterReferralSettings, saveMasterPartner, createMasterReferralCode, reviewCommission } from '@/app/actions/saasReferrals';
import { getMasterSaasAnalytics } from '@/app/actions/saasAnalytics';
import s from './TenantSubscriptionCenter.module.css';
import { crmPrompt } from '@/components/common/GlobalAlertDialog';

const fmt = paise => new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  minimumFractionDigits: Number(paise || 0) % 100 === 0 ? 0 : 2,
}).format(Number(paise || 0) / 100);

export default function SaasMasterGrowthPanel() {
  const { canExport } = useDataPowers();
  const [tab, setTab] = useState('analytics');
  const [metrics, setMetrics] = useState(null);
  const [coupons, setCoupons] = useState([]);
  const [sales, setSales] = useState({ enquiries: [], quotes: [], trialPolicy: null, trials: [] });
  const [referrals, setReferrals] = useState({ settings: { program_enabled: false }, partners: [], codes: [], commissions: [] });
  const [couponDraft, setCouponDraft] = useState({ code: '', display_name: '', coupon_type: 'PERCENT', discount_percent: 10, min_users: 1 });
  const [filters, setFilters] = useState({ startDate: '', endDate: '', planId: '', cycleMonths: '' });
  const [quoteOut, setQuoteOut] = useState(null);
  const [trialDraft, setTrialDraft] = useState(null);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async (overrideFilters = null) => {
    setError('');
    try {
      const activeF = overrideFilters || filters;
      const [aRes, cRes, sRes, rRes] = await Promise.all([
        getMasterSaasAnalytics({
          startDate: activeF.startDate || null,
          endDate: activeF.endDate || null,
          planId: activeF.planId || '',
          cycleMonths: activeF.cycleMonths ? Number(activeF.cycleMonths) : null,
        }),
        listMasterCoupons(),
        listMasterSalesPipeline(),
        getMasterReferralOverview(),
      ]);
      const failed=[aRes,cRes,sRes,rRes].find(r=>!r?.success);
      if(failed) setError(failed.error || 'Incomplete growth data.');
      if (aRes?.success) setMetrics(aRes.metrics);
      if (cRes?.success) setCoupons(cRes.coupons || []);
      if (sRes?.success) {
        setSales(sRes);
        if (sRes.trialPolicy) setTrialDraft(sRes.trialPolicy);
      }
      if (rRes?.success) setReferrals(rRes);
    } catch (err) {
      setError(err?.message || 'Unable to load M4 growth panel.');
    }
  }, [filters]);

  useEffect(() => {
    const timer = setTimeout(() => { void load(); }, 0);
    return () => clearTimeout(timer);
  }, [load]);

  function exportAnalyticsCsv() {
    if (!canExport || !metrics) return;
    const rows = [
      ['Metric', 'Value'],
      ['MRR (INR)', (metrics.mrrPaise / 100).toFixed(2)],
      ['ARR (INR)', (metrics.arrPaise / 100).toFixed(2)],
      ['ARPA (INR)', (metrics.arpaPaise / 100).toFixed(2)],
      ['ARPU (INR)', (metrics.arpuPaise / 100).toFixed(2)],
      ['Paid Tenants', metrics.paidTenantCount],
      ['Purchased Seats', metrics.totalSeatsPurchased],
      ['Collected Revenue (INR)', (metrics.collectedPaise / 100).toFixed(2)],
      ['GST Liability (INR)', (metrics.gstLiabilityPaise / 100).toFixed(2)],
      ['Discounts Given (INR)', (metrics.discountPaise / 100).toFixed(2)],
      ['Refunds & Credit Notes (INR)', (metrics.refundedPaise / 100).toFixed(2)],
    ];
    const csv = rows.map(r => r.map(v => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\r\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    a.download = `SPC-SaaS-Analytics-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  async function exportAnalyticsExcel() {
    if (!canExport || !metrics) return;
    const rows = [
      ['MRR (INR)', (metrics.mrrPaise / 100).toFixed(2)],
      ['ARR (INR)', (metrics.arrPaise / 100).toFixed(2)],
      ['ARPA (INR)', (metrics.arpaPaise / 100).toFixed(2)],
      ['ARPU (INR)', (metrics.arpuPaise / 100).toFixed(2)],
      ['Paid Tenants', metrics.paidTenantCount],
      ['Purchased Seats', metrics.totalSeatsPurchased],
      ['Collected Revenue (INR)', (metrics.collectedPaise / 100).toFixed(2)],
      ['GST Liability (INR)', (metrics.gstLiabilityPaise / 100).toFixed(2)],
      ['Discounts Given (INR)', (metrics.discountPaise / 100).toFixed(2)],
      ['Refunds & Credit Notes (INR)', (metrics.refundedPaise / 100).toFixed(2)],
    ];
    const ExcelJS = (await import('exceljs')).default;
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('SaaS Analytics', { views: [{ state: 'frozen', ySplit: 1 }] });
    sheet.columns = [
      { header: 'Metric', key: 'metric', width: 32 },
      { header: 'Value', key: 'value', width: 20 }
    ];
    const headerRow = sheet.getRow(1);
    headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    headerRow.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E293B' } };
    headerRow.height = 24;
    rows.forEach(([metric, value]) => sheet.addRow({ metric, value }));
    const buffer = await workbook.xlsx.writeBuffer();
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
    a.download = `SPC-SaaS-Analytics-${new Date().toISOString().slice(0, 10)}.xlsx`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  async function submitCoupon(e) {
    e.preventDefault();
    setBusy(true);
    setNotice('');
    try {
      const res = await saveMasterCoupon(couponDraft);
      setNotice(res?.success ? res.message : res?.error);
      if (res?.success) {
        setCouponDraft({ code: '', display_name: '', coupon_type: 'PERCENT', discount_percent: 10, min_users: 1 });
        await load();
      }
    } finally { setBusy(false); }
  }

  async function moveEnquiry(enquiryId, stage) {
    setBusy(true);
    try {
      const res = await updateSalesEnquiryStage({ enquiryId, stage });
      if (res?.success) await load();
      else setError(res?.error);
    } finally { setBusy(false); }
  }

  async function saveTrial() {
    if (!trialDraft) return;
    setBusy(true);
    try {
      const res = await updateMasterTrialPolicy(trialDraft);
      setNotice(res?.success ? res.message : res?.error);
      if (res?.success) await load();
    } finally { setBusy(false); }
  }

  async function toggleReferrals() {
    setBusy(true);
    try {
      const res = await updateMasterReferralSettings({
        ...referrals.settings,
        program_enabled: !referrals.settings?.program_enabled,
      });
      setNotice(res?.success ? res.message : res?.error);
      if (res?.success) await load();
    } finally { setBusy(false); }
  }

  return (
    <section className={s.center} aria-label="M4 Growth, Offers, Sales & Analytics">
      <div className={s.line}>
        <h3>M4 Public Growth, Coupons, Trials, Sales &amp; SaaS Analytics</h3>
        <button type="button" onClick={load}>Refresh</button>
      </div>
      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}

      <nav className={s.row}>
        {[
          ['analytics', 'SaaS Analytics'],
          ['coupons', `Coupons (${coupons.length})`],
          ['sales', `Sales Enquiries (${sales.enquiries?.length || 0})`],
          ['trials', 'Trial Policy'],
          ['referrals', 'Referrals (Off by default)'],
        ].map(([id, label]) => (
          <button key={id} type="button" aria-pressed={tab === id} onClick={() => setTab(id)}>{label}</button>
        ))}
      </nav>

      {tab === 'analytics' && metrics && (
        <div className={s.stack}>
          <div className={s.row}>
            <label>From<input type="date" value={filters.startDate} onChange={e => setFilters({ ...filters, startDate: e.target.value })} /></label>
            <label>To<input type="date" value={filters.endDate} onChange={e => setFilters({ ...filters, endDate: e.target.value })} /></label>
            <label>Plan ID<input placeholder="e.g. pro" value={filters.planId} onChange={e => setFilters({ ...filters, planId: e.target.value.trim().toLowerCase() })} /></label>
            <label>Cycle<select value={filters.cycleMonths} onChange={e => setFilters({ ...filters, cycleMonths: e.target.value })}><option value="">All</option><option value="1">1m</option><option value="3">3m</option><option value="6">6m</option><option value="12">12m</option></select></label>
            <button type="button" onClick={() => load(filters)}>Apply Filters</button>
            <ExportSplitButton
              onExportExcel={exportAnalyticsExcel}
              onExportCsv={exportAnalyticsCsv}
              disabled={!metrics}
            />
          </div>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
            <ExecutiveKpiCard label="Normalized MRR" value={fmt(metrics.mrrPaise)} icon={TrendingUp} tone="emerald" />
            <ExecutiveKpiCard label="ARR (MRR × 12)" value={fmt(metrics.arrPaise)} icon={BarChart3} tone="teal" />
            <ExecutiveKpiCard label="ARPA (Paid Tenants)" value={fmt(metrics.arpaPaise)} sub={`${metrics.paidTenantCount} paid workspace(s)`} icon={Building2} tone="indigo" />
            <ExecutiveKpiCard label="ARPU (Seats Purchased)" value={fmt(metrics.arpuPaise)} sub={`${metrics.totalSeatsPurchased} seat(s)`} icon={Users} tone="sky" />
            <ExecutiveKpiCard label="Collected Revenue (incl. GST)" value={fmt(metrics.collectedPaise)} icon={Wallet} tone="emerald" />
            <ExecutiveKpiCard label="GST Liability" value={fmt(metrics.gstLiabilityPaise)} icon={Receipt} tone="blue" />
            <ExecutiveKpiCard label="Discounts Given" value={fmt(metrics.discountPaise)} icon={Percent} tone="amber" />
            <ExecutiveKpiCard label="Refunds / Credit Notes" value={fmt(metrics.refundedPaise)} icon={RotateCcw} tone="rose" />
          </div>
          <div className={s.line}>
            <small>Plan mix: {Object.entries(metrics.planDistribution || {}).map(([k, v]) => `${k}:${v}`).join(' · ') || 'None'}</small>
            <small>Funnel: {Object.entries(metrics.funnelCounts || {}).map(([k, v]) => `${k}:${v}`).join(' · ') || 'No events'}</small>
          </div>
          <small>{metrics.methodologyNote} Dates apply to transactions and events in IST. Recurring metrics use current active terms.</small>
        </div>
      )}

      {tab === 'coupons' && (
        <div className={s.stack}>
          <form onSubmit={submitCoupon} className={s.card}>
            <h4>Create / Update Coupon (Cycle Discount Applies First · No Stacking Default)</h4>
            <div className={s.row}>
              <label>Code<input required value={couponDraft.code} onChange={e => setCouponDraft({ ...couponDraft, code: e.target.value.toUpperCase() })} /></label>
              <label>Name<input required value={couponDraft.display_name} onChange={e => setCouponDraft({ ...couponDraft, display_name: e.target.value })} /></label>
              <label>Type<select value={couponDraft.coupon_type} onChange={e => setCouponDraft({ ...couponDraft, discount_rupees:0,bonus_months:0,bonus_users:0,bonus_branches:0,coupon_type: e.target.value })}>
                <option value="PERCENT">Percent Off</option>
                <option value="FIXED_PAISE">Fixed Amount</option>
                <option value="FIRST_PURCHASE">First Purchase</option>
                <option value="RENEWAL">Renewal</option>
                <option value="FREE_MONTHS">Bonus months</option><option value="FREE_USERS">Bonus users</option><option value="FREE_BRANCHES">Bonus branches</option>
                <option value="SETUP_WAIVER">Setup Waiver</option>
              </select></label>
              {couponDraft.coupon_type==='FIXED_PAISE' ?
                <label>Amount (₹)<input required type="number" min="0.01" step="0.01" value={couponDraft.discount_rupees||''} onChange={e=>setCouponDraft({...couponDraft,discount_rupees:e.target.value})}/></label> :
                couponDraft.coupon_type.startsWith('FREE_') ?
                <label>Bonus quantity<input required type="number" min="1" value={couponDraft['bonus_'+couponDraft.coupon_type.slice(5).toLowerCase()]||''}
                  onChange={e=>setCouponDraft({...couponDraft,['bonus_'+couponDraft.coupon_type.slice(5).toLowerCase()]:Number(e.target.value)})}/></label> :
                couponDraft.coupon_type!=='SETUP_WAIVER' && <label>Percent %<input required type="number" min="0.01" max="100" step="0.01" value={couponDraft.discount_percent} onChange={e=>setCouponDraft({...couponDraft,discount_percent:Number(e.target.value)})}/></label>}
              <label>Total uses<input type="number" min="1" placeholder="Unlimited" value={couponDraft.total_redemption_limit||''} onChange={e=>setCouponDraft({...couponDraft,total_redemption_limit:e.target.value})}/></label>
              <label>Uses per tenant<input type="number" min="1" value={couponDraft.per_tenant_limit||1} onChange={e=>setCouponDraft({...couponDraft,per_tenant_limit:e.target.value})}/></label>
              <label>Min Users<input type="number" min="1" value={couponDraft.min_users} onChange={e => setCouponDraft({ ...couponDraft, min_users: Number(e.target.value) })} /></label>
            </div>
            <button type="submit" className={s.primary} disabled={busy}>Save Coupon</button>
          </form>
          {coupons.map(c => (
            <div key={c.id} className={s.line}>
              <span><b>{c.code}</b> · {c.display_name} ({c.coupon_type})</span>
              <small>{c.is_active ? 'Active' : 'Inactive'} · {c.discount_percent}% / {fmt(c.discount_paise)}</small>
            </div>
          ))}
        </div>
      )}

      {tab === 'sales' && (
        <div className={s.stack}>
          <form className={s.card} onSubmit={async e => {
            e.preventDefault();
            const form=e.currentTarget;
            const d = Object.fromEntries(new FormData(form));
            setBusy(true);
            try {
              const res = await createShareableSalesQuotation({
                enquiryId: d.enquiryId || null,
                selection: { planId: d.planId, users: Number(d.users), months: Number(d.months),branches:Number(d.branches) },
                sanitizedSummary: { company: d.company, state:d.state },
                validDays: Number(d.validDays || 7),
              });
              if (res?.success) { setQuoteOut(res); setNotice(`Shareable quote ${res.quotation.quote_code} created.`); }
              else setError(res?.error);
            } finally { setBusy(false); }
          }}>
            <h4>Create Expiring Shareable Quotation Link</h4>
            <div className={s.row}>
              <label>Company<input name="company" required /></label>
              <label>Enquiry<select name="enquiryId"><option value="">Standalone quote</option>{sales.enquiries.map(item=><option key={item.id} value={item.id}>{item.enquiry_code} · {item.company_name}</option>)}</select></label>
              <label>Plan ID<input name="planId" defaultValue="pro" required /></label>
              <label>Users<input name="users" type="number" min="1" defaultValue={10} required /></label>
              <label>Months<select name="months" defaultValue="12"><option value="1">1</option><option value="3">3</option><option value="6">6</option><option value="12">12</option></select></label>
              <label>Branches incl. HQ<input name="branches" type="number" min="1" defaultValue={1} required/></label>
              <label>Place of supply<input name="state" required placeholder="State name"/></label>
              <label>Valid Days<input name="validDays" type="number" min="1" max="90" defaultValue={7} /></label>
            </div>
            <button type="submit" className={s.primary} disabled={busy}>Generate Shareable Link</button>
            {quoteOut?.sharePath && <p><a href={quoteOut.sharePath} target="_blank" rel="noreferrer">View quotation · {quoteOut.quotation.quote_code}</a> <button type="button" onClick={()=>navigator.clipboard.writeText(location.origin+quoteOut.sharePath).then(()=>setNotice('Quote link copied.'),()=>setError('Copy link from the quotation.'))}>Copy link</button></p>}
          </form>
          {sales.quotes.map(q=><div key={q.id} className={s.line}><b>{q.quote_code} · v{q.version_number}</b><span>{fmt(q.total_paise)} · {q.status}</span></div>)}
          {(sales.enquiries || []).map(enq => (
            <article key={enq.id} className={s.card}>
              <div className={s.line}><b>{enq.enquiry_code} · {enq.company_name}</b><span>{enq.stage}</span></div>
              <small>{enq.contact_name} · {enq.contact_email} · {enq.enquiry_type} · {enq.user_count || '—'} users</small>
              <div className={s.row}>
                {['CONTACTED', 'DEMO_SCHEDULED', 'QUOTATION_SENT', 'CONVERTED', 'LOST'].map(st => (
                  <button key={st} type="button" disabled={busy || enq.stage === st} onClick={() => moveEnquiry(enq.id, st)}>{st}</button>
                ))}
              </div>
            </article>
          ))}
          {!sales.enquiries?.length && <small>No Contact Sales enquiries recorded yet.</small>}
        </div>
      )}

      {tab === 'trials' && trialDraft && (
        <article className={s.card}>
          <h4>Free Trial Policy (No Auto-Charge · Zero Data Deletion)</h4>
          <div className={s.row}>
            <label><input type="checkbox" checked={trialDraft.trial_enabled !== false} onChange={e => setTrialDraft({ ...trialDraft, trial_enabled: e.target.checked })} /> Trial Enabled</label>
            <label>Duration (days)<input type="number" min="1" max="90" value={trialDraft.duration_days ?? 3} onChange={e => setTrialDraft({ ...trialDraft, duration_days: Number(e.target.value) })} /></label>
            <label>Max Users<input type="number" min="1" max="500" value={trialDraft.max_users ?? 3} onChange={e => setTrialDraft({ ...trialDraft, max_users: Number(e.target.value) })} /></label>
            <label>Max Branches<input type="number" min="1" max="100" value={trialDraft.max_branches ?? 1} onChange={e => setTrialDraft({ ...trialDraft, max_branches: Number(e.target.value) })} /></label>
            <label>Extension limit (days)<input type="number" min="0" max="60" value={trialDraft.max_extension_days} onChange={e=>setTrialDraft({...trialDraft,max_extension_days:Number(e.target.value)})}/></label>
            <label>Conversion coupon<input value={trialDraft.conversion_coupon_code||''} onChange={e=>setTrialDraft({...trialDraft,conversion_coupon_code:e.target.value})}/></label>
          </div>
          <button type="button" className={s.primary} disabled={busy} onClick={saveTrial}>Save Trial Policy</button>
          {sales.trials.map(t=><p key={t.id}>{t.plan_id} · {t.max_users} seats · {t.status}</p>)}
        </article>
      )}

      {tab === 'referrals' && (
        <div className={s.stack}>
          <article className={s.card}>
            <div className={s.line}>
              <h4>Partner &amp; Referral Program</h4>
              <span>{referrals.settings?.program_enabled ? 'Enabled' : 'Disabled (Commercial approval pending)'}</span>
            </div>
            <small>Zero automated money payouts. Enable only after commercial sign-off.</small>
            <button type="button" disabled={busy} onClick={toggleReferrals}>
              {referrals.settings?.program_enabled ? 'Disable Referral Program' : 'Enable Referral Program'}
            </button>
          </article>
          <form className={s.card} onSubmit={async e => {
            e.preventDefault();
            const form=e.currentTarget;
            const d = Object.fromEntries(new FormData(form));
            setBusy(true);
            try {
              const res = await saveMasterPartner(d);
              setNotice(res?.success ? res.message : res?.error);
              if (res?.success) { form.reset(); await load(); }
            } finally { setBusy(false); }
          }}>
            <h4>Add / Update Partner</h4>
            <div className={s.row}>
              <label>Code<input name="partnerCode" required /></label>
              <label>Name<input name="partnerName" required /></label>
              <label>Email<input name="contactEmail" type="email" required /></label>
              <label>Commission %<input name="commissionPercent" type="number" min="0" max="50" step="0.5" defaultValue={10} /></label>
            </div>
            <button type="submit" disabled={busy}>Save Partner</button>
          </form>
          <form className={s.card} onSubmit={async e => {
            e.preventDefault();
            const form=e.currentTarget;
            const d = Object.fromEntries(new FormData(form));
            setBusy(true);
            try {
              const res = await createMasterReferralCode({ code: d.code, partnerId: d.partnerId, isActive: d.isActive === 'on' });
              setNotice(res?.success ? res.message : res?.error);
              if (res?.success) { form.reset(); await load(); }
            } finally { setBusy(false); }
          }}>
            <h4>Create Referral Code</h4>
            <div className={s.row}>
              <label>Code<input name="code" required /></label>
              <label>Partner<select name="partnerId" required><option value="">Select partner</option>{(referrals.partners || []).map(p => <option key={p.id} value={p.id}>{p.partner_code} — {p.partner_name}</option>)}</select></label>
              <label><input name="isActive" type="checkbox" /> Active</label>
            </div>
            <button type="submit" disabled={busy}>Save Referral Code</button>
          </form>
          {(referrals.codes || []).map(c => <div key={c.code} className={s.line}><span><b>{c.code}</b> <a href={'/pricing?ref='+encodeURIComponent(c.code)}>Referral link</a></span><small>{c.is_active ? 'Active' : 'Inactive'}</small></div>)}
          <h4>Commission review</h4>
          <small>Record confirmed payouts only. No bank transfer is initiated.</small>
          {referrals.commissions.map(c=><article key={c.id} className={s.card}>
            <b>{c.referral_code} · {fmt(c.commission_paise)} · {c.status}</b>
            <small>{c.notes} {c.paid_reference}</small>
            <div className={s.row}>{(c.status==='PENDING'?['APPROVED','REVERSED']:c.status==='APPROVED'?['PAID','REVERSED']:c.status==='FRAUD_REVIEW'?['REVERSED']:[]).map(action=>
              <button key={action} disabled={busy} onClick={async()=>{
                const reference=action==='APPROVED'?'':(await crmPrompt(action==='PAID'?'Confirmed bank transfer reference':'Reversal reason or recovery reference'));
                if(reference===null) return;
                setBusy(true);
                try{const res=await reviewCommission({id:c.id,action,reference});if(res.success){setNotice(res.message);await load();}else setError(res.error);}
                finally{setBusy(false);}
              }}>{action==='PAID'?'Record payout':action==='APPROVED'?'Approve':'Reverse'}</button>)}</div>
          </article>)}
        </div>
      )}
    </section>
  );
}
