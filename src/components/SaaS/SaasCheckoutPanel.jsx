'use client';

import React, { useEffect, useRef, useState } from 'react';
import CashfreeCheckoutButton from './CashfreeCheckoutButton';
import { createServerCheckout, confirmFundedCheckout } from '@/app/actions/saasCheckout';
import s from './TenantSubscriptionCenter.module.css';

const fmt = paise => new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  minimumFractionDigits: Number(paise || 0) % 100 === 0 ? 0 : 2,
}).format(Number(paise || 0) / 100);

export default function SaasCheckoutPanel({ tenantId, selection, onClose, onPaid }) {
  const attempt=useRef(null);
  const panel=useRef(null);
  useEffect(()=>{panel.current?.scrollIntoView({block:'start'});},[]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [applyCredit, setApplyCredit] = useState(false);
  const [couponCode, setCouponCode] = useState(selection?.couponCode || '');
  const [buyerGstin, setBuyerGstin] = useState('');
  const [buyerState, setBuyerState] = useState('');
  const [checkoutData, setCheckoutData] = useState(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  async function generateCheckout() {
    if (busy || !tenantId || !selection) return;
    setBusy(true);
    setError('');
    try {
      const snapshot=JSON.stringify([selection,applyCredit,couponCode,buyerGstin,buyerState]);
      if (!attempt.current || attempt.current.snapshot!==snapshot || checkoutData) {
        attempt.current={snapshot,id:crypto.randomUUID()};
      }
      setCheckoutData(null);
      const res = await createServerCheckout({
        idempotencyKey:attempt.current.id,
        tenantId,
        selection: { ...selection, applyCredit, couponCode: couponCode.trim().toUpperCase() },
        buyerOverrides: { gstin: buyerGstin, state: buyerState },
      });
      if (!res?.success) {
        setError(res?.error || 'Could not generate checkout quotation.');
        return;
      }
      setCheckoutData(res);
    } catch (err) {
      setError(err?.message || 'Unable to reach checkout server.');
    } finally {
      setBusy(false);
    }
  }

  const chk = checkoutData?.checkout || null;
  const brk = chk?.breakdown_json || null;
  const expiresMs = chk?.expires_at ? Date.parse(chk.expires_at) : 0;
  const secondsLeft = expiresMs ? Math.max(0, Math.floor((expiresMs - nowMs) / 1000)) : 0;
  const expired = Boolean(chk && secondsLeft <= 0);

  return (
    <article ref={panel} className={s.card} aria-label="Checkout summary">
      <div className={s.line}>
        <h3>Review payment</h3>
        {onClose && <button type="button" onClick={onClose}>Close</button>}
      </div>
      <p>Prices, GST, credits and validity are recalculated on the server in integer paise.</p>

      <fieldset className={s.row} disabled={busy} onChange={()=>setCheckoutData(null)}>
        <label>Buyer GSTIN (optional)
          <input maxLength={15} placeholder="22AAAAA0000A1Z5" value={buyerGstin}
            onChange={e => setBuyerGstin(e.target.value.toUpperCase())} />
        </label>
        <label>Place of Supply State
          <input maxLength={60} placeholder="e.g. Punjab, Maharashtra" value={buyerState}
            onChange={e => setBuyerState(e.target.value)} />
        </label>
        {selection.purchaseKind!=='WALLET_TOPUP' && <label>Coupon code (optional)
          <input maxLength={40} placeholder="e.g. WELCOME20" value={couponCode}
            onChange={e => setCouponCode(e.target.value.toUpperCase())} />
        </label>}
        {selection.purchaseKind!=='WALLET_TOPUP' && <label><input type="checkbox" checked={applyCredit} onChange={e => setApplyCredit(e.target.checked)} /> Apply eligible credit balance</label>}
      </fieldset>

      <div className={s.row}>
        <button type="button" className={s.primary} disabled={busy} onClick={generateCheckout}>
          {busy ? 'Calculating…' : chk ? 'Refresh server quote' : 'Generate checkout quotation'}
        </button>
      </div>

      {error && <p role="alert">{error}</p>}

      {chk && brk && (
        <div className={s.stack}>
          <div className={s.line}>
            <b>{chk.purchase_kind} · Rev #{chk.catalog_revision}</b>
            <small>{expired ? 'Quote expired — refresh before paying' : `Valid for ${Math.floor(secondsLeft / 60)}m ${secondsLeft % 60}s`}</small>
          </div>
          {checkoutData?.quotationNumber && (
            <small>Quotation: {checkoutData.quotationNumber} · Proforma: {checkoutData.proformaNumber}</small>
          )}
          {chk.purchase_kind!=='WALLET_TOPUP' && <b>{brk.name} · {brk.users} users · {brk.branches} branches · {brk.cycle}</b>}
          {chk.purchase_kind!=='WALLET_TOPUP' && <span>Effective {new Date(chk.term_start_ist).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'})} IST until {new Date(chk.term_end_ist).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'})} IST</span>}
          {(brk.lines || []).map((line, i) => (
            <div key={i} className={s.line}>
              <span>{line.quantity} × {line.label} ({line.hsn_sac || '998314'})</span>
              <b>{fmt(line.amountPaise)}</b>
            </div>
          ))}
          <div className={s.line}><span>Subtotal</span><b>{fmt(chk.subtotal_paise)}</b></div>
          {chk.discount_paise > 0 && <div className={s.line}><span>Cycle and promotional discounts</span><b>-{fmt(chk.discount_paise)}</b></div>}
          {brk.priorTermPaise>0 && <span>Prior paid term {fmt(brk.priorTermPaise)} · {brk.remainingDays}/{brk.termDays} days remaining</span>}
          {brk.recurringPaise>0 && <div className={s.line}><span>Recurring charge before coupon and credit</span><b>{fmt(brk.recurringPaise)}</b></div>}
          {chk.setup_paise>0 && <div className={s.line}><span>One-time setup</span><b>{fmt(chk.setup_paise)}</b></div>}
          {chk.credit_paise > 0 && <div className={s.line}><span>Credit Applied</span><b>-{fmt(chk.credit_paise)}</b></div>}
          <div className={s.line}><span>Taxable Value</span><b>{fmt(chk.taxable_paise)}</b></div>
          {chk.gst_mode === 'CGST_SGST' && (
            <>
              <div className={s.line}><span>CGST</span><b>{fmt(chk.cgst_paise)}</b></div>
              <div className={s.line}><span>SGST</span><b>{fmt(chk.sgst_paise)}</b></div>
            </>
          )}
          {chk.gst_mode === 'IGST' && <div className={s.line}><span>IGST</span><b>{fmt(chk.igst_paise)}</b></div>}
          {chk.round_off_paise !== 0 && <div className={s.line}><span>Round Off</span><b>{fmt(chk.round_off_paise)}</b></div>}
          <div className={s.line}><strong>Grand Total Payable</strong><strong>{fmt(chk.total_paise)}</strong></div>

          {!expired && chk.total_paise >= 100 && (
            <CashfreeCheckoutButton
              tenantId={tenantId}
              checkoutId={chk.id}
              amount={chk.total_paise / 100}
              label={`Pay ${fmt(chk.total_paise)} via Cashfree`}
              fullWidth
              onSuccess={res => onPaid?.(res)}
              onError={msg => setError(msg)}
            />
          )}
          {expired && <p role="alert">Quotation expired. Click &ldquo;Refresh server quote&rdquo; to lock updated pricing.</p>}
          {!expired && chk.total_paise === 0 && <button type="button" disabled={busy} onClick={async()=>{
            setBusy(true);
            try {
              const result=await confirmFundedCheckout({tenantId,checkoutId:chk.id});
              if(!result.success) setError(result.error);
              else {setCheckoutData(null);onPaid?.(result);}
            } finally {setBusy(false);}
          }}>Confirm ₹0 order with credits or discount</button>}
        </div>
      )}
    </article>
  );
}
