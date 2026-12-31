'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  getMasterBillingCockpit,
  verifyManualCheckoutPayment,
  recordExternalRefund,
  initiateCashfreeGatewayRefund,
  syncMasterCashfreeSettlements,
  addMasterCreditAdjustment,
  overrideMasterLifecycleStatus,
} from '@/app/actions/saasCheckout';
import { updateSaasTaxConfig } from '@/app/actions/saasInvoices';
import { getMasterLifecyclePolicy, updateMasterLifecyclePolicy } from '@/app/actions/saasLifecycle';
import { listMasterUsageRates, updateMasterUsageRate } from '@/app/actions/saasUsageBilling';
import s from './TenantSubscriptionCenter.module.css';
import { crmConfirm } from '@/components/common/GlobalAlertDialog';

const fmt = paise => new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  minimumFractionDigits: Number(paise || 0) % 100 === 0 ? 0 : 2,
}).format(Number(paise || 0) / 100);

export default function SaasMasterBillingControl() {
  const [tab, setTab] = useState('checkouts');
  const [cockpit, setCockpit] = useState(null);
  const [policy, setPolicy] = useState(null);
  const [rates, setRates] = useState([]);
  const [taxDraft, setTaxDraft] = useState(null);
  const [manual, setManual] = useState({ checkoutId: '', paymentMode: 'UPI', paymentReference: '', paidAmountRupees: '', reason: '' });
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setError('');
    try {
      const [cRes, pRes, rRes] = await Promise.all([
        getMasterBillingCockpit(),
        getMasterLifecyclePolicy(),
        listMasterUsageRates(),
      ]);
      if (cRes?.success) {
        setCockpit(cRes);
        if (cRes.taxConfig) setTaxDraft(cRes.taxConfig);
      } else {
        setError(cRes?.error || 'Could not load Master billing cockpit.');
      }
      if (pRes?.success) setPolicy(pRes.policy);
      if (rRes?.success) setRates(rRes.rates || []);
    } catch (err) {
      setError(err?.message || 'Unable to load Master billing data.');
    }
  }, []);

  useEffect(() => {
    const timer=setTimeout(load,0);
    return ()=>clearTimeout(timer);
  }, [load]);

  async function handleManualVerify(e) {
    e.preventDefault();
    if (!(await crmConfirm('Verify this offline payment and atomically activate the subscription & immutable Tax Invoice?'))) return;
    setBusy(true);
    setNotice('');
    setError('');
    try {
      const res = await verifyManualCheckoutPayment(manual);
      if (!res?.success) { setError(res?.error || 'Verification failed.'); return; }
      setNotice(res.message);
      setManual({ checkoutId: '', paymentMode: 'UPI', paymentReference: '', paidAmountRupees: '', reason: '' });
      await load();
    } finally { setBusy(false); }
  }

  async function saveTax() {
    if (!taxDraft || !(await crmConfirm('Save updated GST & seller legal profile?'))) return;
    setBusy(true);
    setNotice('');
    try {
      const res = await updateSaasTaxConfig(taxDraft);
      setNotice(res?.success ? res.message : res?.error);
      if (res?.success) await load();
    } finally { setBusy(false); }
  }

  async function savePolicy() {
    if (!policy) return;
    setBusy(true);
    setNotice('');
    try {
      const res = await updateMasterLifecyclePolicy(policy);
      setNotice(res?.success ? res.message : res?.error);
      if (res?.success) await load();
    } finally { setBusy(false); }
  }

  async function toggleRate(rate, nextEnabled) {
    setBusy(true);
    setNotice('');
    try {
      const res = await updateMasterUsageRate({
        serviceCode: rate.service_code,
        includedMonthlyQuota: rate.included_monthly_quota,
        providerCostRupees: Number(rate.provider_cost_paise || 0) / 100,
        sellingPriceRupees: Number(rate.selling_price_paise || 0) / 100,
        isEnabled: nextEnabled,
        notes: rate.notes || '',
      });
      setNotice(res?.success ? res.message : res?.error);
      if (res?.success) await load();
    } finally { setBusy(false); }
  }

  return (
    <section className={s.center} aria-label="Master Admin M3 Billing Control">
      <div className={s.line}>
        <h3>M3 Billing, Cashfree, GST &amp; Lifecycle Control</h3>
        <button type="button" onClick={load}>Refresh</button>
      </div>
      {cockpit?.migrationPending && <p role="alert">Migrations 83 &amp; 84 are pending in Supabase. Existing legacy billing continues safely.</p>}
      {cockpit?.readiness && (
        <article className={s.card} aria-label="Checkout readiness">
          <h4>Checkout readiness</h4>
          <p>{cockpit.readiness.catalogError ? 'Could not verify the current catalog.' :
            cockpit.readiness.revision ? `Published pricing · revision ${cockpit.readiness.revision}` :
              'Preview only · No published pricing is active. Orders are blocked.'}</p>
          <p>{cockpit.readiness.taxIssue || (cockpit.taxConfig?.gst_enabled
            ? 'GST seller fields complete' : 'GST disabled in seller settings')}</p>
          <p>Cashfree · {cockpit.readiness.gatewayMode} · {cockpit.readiness.gatewayConfigured
            ? 'Keys present. Payment and webhook verification still required.' : 'Payment keys missing'}</p>
        </article>
      )}
      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}

      <nav className={s.row}>
        {[
          ['checkouts', 'Checkouts'],
          ['manual', 'Manual Verify'],
          ['refunds','Refunds & credits'],
          ['scheduled','Scheduled'],
          ['docs', 'GST Docs'],
          ['webhooks', 'Orders & Webhooks'],
          ['tax', 'GST Config'],
          ['lifecycle', 'Lifecycle Policy'],
          ['usage', 'Usage Rates'],
        ].map(([id, label]) => (
          <button key={id} type="button" aria-pressed={tab === id} onClick={() => setTab(id)}>{label}</button>
        ))}
      </nav>

      {tab === 'checkouts' && (
        <div className={s.stack}>
          {(cockpit?.checkouts || []).map(c => (
            <article key={c.id} className={s.card}>
              <div className={s.line}><b>{c.purchase_kind} · {c.status}</b><b>{fmt(c.total_paise)}</b></div>
              <small>ID: {c.id} · Tenant: {c.tenant_id} {c.paid_reference ? `· Ref: ${c.paid_reference}` : ''}</small>
              {c.activation_error && <p role="alert">{c.activation_error}</p>}
            </article>
          ))}
          {!cockpit?.checkouts?.length && <small>No M3 checkouts recorded yet.</small>}
        </div>
      )}

      {tab === 'refunds' && <article className={s.card}>
        <h4>Record an external bank refund</h4>
        <small>Use only for completed transfers. This creates a credit note and refund record. No funds are sent.</small>
        <form className={s.stack} onSubmit={async event=>{
          event.preventDefault();
          const form=event.currentTarget;
          const details=Object.fromEntries(new FormData(form));
          if (!(await crmConfirm('Record completed bank refund of ₹'+details.amount+' for '+details.checkoutId+'?'))) return;
          setBusy(true);
          try {
            const res=await recordExternalRefund(details);
            if (!res.success) {setError(res.error);return;}
            setNotice(res.message);
            form.reset();
            await load();
          } catch {setError('Check refund history before retrying.');}
          finally { setBusy(false); }
        }}>
          <label>Paid checkout ID<input name="checkoutId" required/></label>
          <label>Bank reference<input name="reference" required minLength={4}/></label>
          <label>Amount in INR<input name="amount" type="number" min="0.01" step="0.01" required/></label>
          <label>Reason<input name="reason" minLength={5} maxLength={300} required/></label>
          <button disabled={busy} type="submit">Record refund</button>
        </form>
        {(cockpit?.refunds || []).map(r=><div key={r.id} className={s.line}>
          <span>{r.refund_id} · {r.status}</span><b>{fmt(r.refund_amount_paise)}</b>
        </div>)}
        <hr />
        <h4>Initiate Cashfree Gateway Refund</h4>
        <small>Requires configured Cashfree credentials and explicit confirmation.</small>
        <form className={s.stack} onSubmit={async event=>{
          event.preventDefault();
          const form=event.currentTarget;
          const details=Object.fromEntries(new FormData(form));
          if (!(await crmConfirm('Request live Cashfree refund of ₹'+details.refundAmountRupees+' on '+details.merchantOrderId+'?'))) return;
          setBusy(true);
          try {
            const key='saas-refund:'+details.merchantOrderId;
            const requestId=sessionStorage.getItem(key) || crypto.randomUUID();
            sessionStorage.setItem(key,requestId);
            const res=await initiateCashfreeGatewayRefund({...details,requestId});
            if (!res.success) {setError(res.error);return;}
            sessionStorage.removeItem(key);
            setNotice(res.message);form.reset();await load();
          } finally {setBusy(false);}
        }}>
          <label>Merchant order ID<input name="merchantOrderId" required/></label>
          <label>Amount (₹)<input name="refundAmountRupees" type="number" min="1" step="0.01" required/></label>
          <label>Reason<input name="reason" minLength={5} required/></label>
          <button disabled={busy} type="submit">Request Gateway Refund</button>
        </form>
        <hr />
        <h4>Manual Credit Ledger Adjustment</h4>
        <form className={s.stack} onSubmit={async event=>{
          event.preventDefault();
          const form=event.currentTarget;
          const details=Object.fromEntries(new FormData(form));
          if (!(await crmConfirm('Post credit adjustment of ₹'+details.amountRupees+' to tenant '+details.tenantId+'?'))) return;
          setBusy(true);
          try {
            const res=await addMasterCreditAdjustment(details);
            if (!res.success) {setError(res.error);return;}
            setNotice(res.message);form.reset();await load();
          } finally {setBusy(false);}
        }}>
          <label>Tenant UUID<input name="tenantId" required/></label>
          <label>Type<select name="entryType"><option value="MANUAL_ADJUSTMENT">Manual</option><option value="REFUND_CREDIT">Refund Credit</option><option value="PRORATION_CREDIT">Proration</option><option value="EXPIRY_WRITEOFF">Expiry Write-off</option></select></label>
          <label>Amount (₹, negative to debit)<input name="amountRupees" type="number" step="0.01" required/></label>
          <label>Reference ID<input name="sourceRef" minLength={3} required/></label>
          <label>Audit Reason<input name="reason" minLength={5} required/></label>
          <button disabled={busy} type="submit">Post Credit Entry</button>
        </form>
        {(cockpit?.credits || []).slice(0,20).map(c=><div key={c.id} className={s.line}>
          <span>{c.entry_type} · {c.source_ref} · {c.reason}</span><b>{c.amount_paise>0?'+':''}{fmt(c.amount_paise)}</b>
        </div>)}
      </article>}

      {tab === 'scheduled' && (
        <div className={s.stack}>
          <h4>Scheduled Renewals &amp; Downgrades ({cockpit?.scheduledChanges?.length || 0})</h4>
          {(cockpit?.scheduledChanges || []).map(sc=><article key={sc.id} className={s.card}>
            <div className={s.line}><b>{sc.change_kind} · {sc.status}</b><small>{sc.effective_at}</small></div>
            <small>Tenant: {sc.tenant_id} {sc.resolution_note ? `· ${sc.resolution_note}` : ''}</small>
          </article>)}
          {!cockpit?.scheduledChanges?.length && <small>No scheduled changes queued.</small>}
        </div>
      )}

      {tab === 'manual' && (
        <form onSubmit={handleManualVerify} className={s.card}>
          <h4>Manual Offline Payment Verification</h4>
          <div className={s.row}>
            <label>Checkout UUID<input required value={manual.checkoutId} onChange={e => setManual({ ...manual, checkoutId: e.target.value })} /></label>
            <label>Mode<select value={manual.paymentMode} onChange={e => setManual({ ...manual, paymentMode: e.target.value })}>
              {['UPI', 'NEFT', 'RTGS', 'BANK_TRANSFER', 'CHEQUE', 'CASH'].map(m => <option key={m} value={m}>{m}</option>)}
            </select></label>
            <label>UTR / Ref #<input required value={manual.paymentReference} onChange={e => setManual({ ...manual, paymentReference: e.target.value })} /></label>
            <label>Amount (₹)<input required type="number" step="0.01" min="1" value={manual.paidAmountRupees} onChange={e => setManual({ ...manual, paidAmountRupees: e.target.value })} /></label>
            <label>Audit Reason<input required minLength={5} value={manual.reason} onChange={e => setManual({ ...manual, reason: e.target.value })} /></label>
          </div>
          <button type="submit" className={s.primary} disabled={busy}>Verify &amp; Activate Subscription</button>
        </form>
      )}

      {tab === 'docs' && (
        <div className={s.stack}>
          {(cockpit?.documents || []).map(d => (
            <article key={d.id} className={s.card}>
              <div className={s.line}><b>{d.doc_number} · {d.doc_type}</b><span>{d.status} · {fmt(d.total_paise)}</span></div>
              <small>FY {d.fy_code} · Tenant {d.tenant_id} {d.payment_reference ? `· ${d.payment_reference}` : ''}</small>
              <a href={`/api/saas/invoices/${d.id}/pdf`} target="_blank" rel="noopener noreferrer">Open Printable / PDF</a>
            </article>
          ))}
          {!cockpit?.documents?.length && <small>No M3 documents issued yet.</small>}
        </div>
      )}

      {tab === 'webhooks' && (
        <div className={s.stack}>
          <div className={s.line}>
            <h4>Gateway Orders ({cockpit?.orders?.length || 0})</h4>
            <button type="button" disabled={busy} onClick={async()=>{
              setBusy(true);
              try {
                const res=await syncMasterCashfreeSettlements();
                if (!res.success) setError(res.error); else {setNotice(res.message);await load();}
              } finally {setBusy(false);}
            }}>Sync Cashfree Settlements</button>
          </div>
          {(cockpit?.orders || []).slice(0, 30).map(o => (
            <article key={o.id} className={s.card}>
              <div className={s.line}><b>{o.merchant_order_id} · {o.status}</b><span>{o.environment} · ₹{o.amount}</span></div>
              <small>{o.purpose} · Webhook verified: {o.webhook_verified ? 'Yes' : 'No'} {o.settlement_error ? `· ${o.settlement_error}` : ''}</small>
            </article>
          ))}
          <h4>Settlement reconciliation</h4>
          {(cockpit?.settlements||[]).map(row=><article key={row.id} className={s.card}>
            <b>{row.cf_settlement_id} · {row.status}</b>
            <small>Gross {fmt(row.gross_amount_paise)} · Fees {fmt(row.service_charge_paise)} · Tax {fmt(row.service_tax_paise)} · Adjustment {fmt(row.adjustment_paise)}</small>
            <span>Net {fmt(row.net_settled_paise)} · UTR {row.settlement_utr||'pending'}</span>
            {row.reconciliation_note && <small>{row.reconciliation_note}</small>}
          </article>)}
          <h4>Append-Only Webhook Events ({cockpit?.webhooks?.length || 0})</h4>
          {(cockpit?.webhooks || []).slice(0, 30).map(w => (
            <div key={w.id} className={s.line}>
              <span>{w.event_type} · {w.merchant_order_id}</span>
              <small>{w.processing_status} · Sig: {w.signature_valid ? 'Valid' : 'Invalid'}</small>
            </div>
          ))}
        </div>
      )}

      {tab === 'tax' && taxDraft && (
        <article className={s.card}>
          <h4>Seller Legal &amp; GST Configuration</h4>
          <div className={s.row}>
            <label><input type="checkbox" checked={taxDraft.gst_enabled === true} onChange={e => setTaxDraft({ ...taxDraft, gst_enabled: e.target.checked })} /> GST Enabled</label>
            <label>GST Rate %<input type="number" step="0.01" value={taxDraft.default_gst_rate ?? 18} onChange={e => setTaxDraft({ ...taxDraft, default_gst_rate: Number(e.target.value) })} /></label>
            <label>HSN/SAC<input value={taxDraft.default_hsn_sac || ''} onChange={e => setTaxDraft({ ...taxDraft, default_hsn_sac: e.target.value })} /></label>
            <label>Seller legal name<input value={taxDraft.seller_legal_name || ''} onChange={e=>setTaxDraft({...taxDraft,seller_legal_name:e.target.value})}/></label>
            <label>Registered address<input value={taxDraft.seller_address || ''} onChange={e=>setTaxDraft({...taxDraft,seller_address:e.target.value})}/></label>
            <label>Seller GSTIN<input value={taxDraft.seller_gstin || ''} onChange={e => setTaxDraft({ ...taxDraft, seller_gstin: e.target.value.toUpperCase() })} /></label>
            <label>State Code<input maxLength={2} value={taxDraft.seller_state_code || ''} onChange={e => setTaxDraft({ ...taxDraft, seller_state_code: e.target.value })} /></label>
            <label>Invoice Prefix<input maxLength={10} value={taxDraft.invoice_prefix || 'SPC'} onChange={e => setTaxDraft({ ...taxDraft, invoice_prefix: e.target.value })} /></label>
          </div>
          <button type="button" className={s.primary} disabled={busy} onClick={saveTax}>Save GST Configuration</button>
        </article>
      )}

      {tab === 'lifecycle' && policy && (
        <article className={s.card}>
          <h4>Lifecycle &amp; Reminder Policy</h4>
          <div className={s.row}>
            <label><input type="checkbox" checked={policy.reminder_notifications_enabled===true} onChange={e=>setPolicy({...policy,reminder_notifications_enabled:e.target.checked})}/> In-app renewal reminders</label>
            <label>Grace Period (days)<input type="number" min="0" max="90" value={policy.grace_period_days ?? 7} onChange={e => setPolicy({ ...policy, grace_period_days: Number(e.target.value) })} /></label>
            <label>Renewal notice (days before)<input type="number" min="1" max="60" value={policy.auto_generate_renewal_days_before ?? 7} onChange={e => setPolicy({ ...policy, auto_generate_renewal_days_before: Number(e.target.value) })} /></label>
            <label>Max Temp Extension (days)<input type="number" min="1" max="90" value={policy.max_temp_extension_days ?? 15} onChange={e => setPolicy({ ...policy, max_temp_extension_days: Number(e.target.value) })} /></label>
          </div>
          <button type="button" className={s.primary} disabled={busy} onClick={savePolicy}>Save Lifecycle Policy</button>
          <hr />
          <h4>Tenant Lifecycle Override (Extend / Suspend / Reactivate)</h4>
          <form className={s.row} onSubmit={async event=>{
            event.preventDefault();
            const form=event.currentTarget;
            const details=Object.fromEntries(new FormData(form));
            if (!(await crmConfirm('Apply '+details.status+' override to '+details.tenantId+'?'))) return;
            setBusy(true);
            try {
              const res=await overrideMasterLifecycleStatus(details);
              if (!res.success) setError(res.error); else {setNotice(res.message);form.reset();await load();}
            } finally {setBusy(false);}
          }}>
            <label>Tenant UUID<input name="tenantId" required/></label>
            <label>Action<select name="status"><option value="ACTIVE">Extend / Active</option><option value="SUSPENDED">Suspend</option><option value="CANCELLED">Cancel</option><option value="REACTIVATED">Reactivate</option></select></label>
            <label>Extend Days<input name="extendDays" type="number" min="0" max="90" defaultValue={0}/></label>
            <label>Audit Reason<input name="reason" minLength={5} required/></label>
            <button type="submit" disabled={busy}>Apply Override</button>
          </form>
        </article>
      )}

      {tab === 'usage' && (
        <div className={s.stack}>
          {rates.map(r => (
            <article key={r.service_code} className={s.card}>
              <div className={s.line}>
                <b>{r.display_name} ({r.unit_label})</b>
                <span>{r.is_enabled ? `Enabled · ${fmt(r.selling_price_paise)}` : 'Disabled (Pending approval)'}</span>
              </div>
              <small>{r.notes}</small>
              <div className={s.row}>
                <button type="button" disabled={busy || (!r.is_enabled && !(r.selling_price_paise > 0))} onClick={() => toggleRate(r, !r.is_enabled)}>
                  {r.is_enabled ? 'Disable billing' : 'Enable (requires price > ₹0)'}
                </button>
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
