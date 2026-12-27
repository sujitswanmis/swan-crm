'use client';

import React, { useState, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { load } from '@cashfreepayments/cashfree-js';
import { CreditCard, RefreshCw, CheckCircle2, AlertCircle, X, Phone } from 'lucide-react';

const sdkCache = new Map();

async function getCashfreeSdk(mode) {
  const safeMode = mode === 'production' ? 'production' : 'sandbox';
  if (!sdkCache.has(safeMode)) {
    sdkCache.set(safeMode, load({ mode: safeMode }));
  }
  return sdkCache.get(safeMode);
}

/**
 * Reusable Cashfree PG v4 / 2025-01-01 Checkout Button (uses @cashfreepayments/cashfree-js).
 * Supports existing Proforma Invoices (`invoiceNumber`) or direct renewal (`purpose: 'RENEWAL'`).
 */
export default function CashfreeCheckoutButton({
  tenantId,
  checkoutId = null,
  invoiceNumber = null,
  purpose = null,
  overrideMonths = null,
  amount = null,
  label = null,
  size = 'md',
  variant = 'primary',
  fullWidth = false,
  disabled = false,
  reloadOnSuccess = false,
  onSuccess = null,
  onError = null,
  style = {},
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [statusNote, setStatusNote] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [activeOrderId, setActiveOrderId] = useState('');
  const [phonePromptOpen, setPhonePromptOpen] = useState(false);
  const [phoneInput, setPhoneInput] = useState('');
  const [paidInvoiceNo, setPaidInvoiceNo] = useState('');
  const inFlightRef = useRef(false);

  const verifyOrder = async (orderId, { retries = 1 } = {}) => {
    let lastRes = null;
    for (let attempt = 0; attempt <= retries; attempt += 1) {
      if (attempt > 0) {
        await new Promise(resolve => setTimeout(resolve, attempt === 1 ? 2000 : 3500));
      }
      const res = await fetch('/api/payments/cashfree/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ orderId, tenantId }),
      });
      const data = await res.json().catch(() => ({}));
      lastRes = data;
      if (data?.status === 'PAID') {
        setPaidInvoiceNo(data.paidInvoiceNumber || 'PAID');
        setStatusNote(`Payment confirmed! Invoice ${data.paidInvoiceNumber || ''} generated.`);
        setActiveOrderId('');
        setErrorMsg('');
        window.dispatchEvent(new CustomEvent('saas-billing-updated'));
        onSuccess?.(data);
        try { router.refresh(); } catch { /* ignore */ }
        if (reloadOnSuccess) {
          setTimeout(() => {
            if (typeof window !== 'undefined') window.location.reload();
          }, 1200);
        }
        return data;
      }
      if (data?.status === 'NEEDS_MANUAL_REVIEW') {
        setErrorMsg(data?.error || 'Payment received, pending Master Admin review.');
        setStatusNote('');
        onError?.(data?.error || 'Needs manual review');
        return data;
      }
      if (data?.status === 'FAILED' || data?.status === 'EXPIRED') {
        setErrorMsg(data?.message || 'Payment failed or expired. Please retry.');
        setStatusNote('');
        onError?.(data?.message || 'Payment failed');
        return data;
      }
    }
    setStatusNote(lastRes?.message || 'Payment pending confirmation. Click "Verify Status" after completing payment.');
    return lastRes;
  };

  const startCheckout = async (customerPhone = '') => {
    if (!tenantId) {
      const msg = 'Workspace ID missing. Please refresh and retry.';
      setErrorMsg(msg);
      onError?.(msg);
      return;
    }
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    setBusy(true);
    setErrorMsg('');
    setStatusNote('Creating secure Cashfree order...');
    try {
      const res = await fetch('/api/payments/cashfree/create-order', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tenantId,
          checkoutId: checkoutId || undefined,
          invoiceNumber: invoiceNumber || undefined,
          purpose: purpose || undefined,
          overrideMonths: overrideMonths || undefined,
          customerPhone: customerPhone || undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        if (data?.code === 'PHONE_REQUIRED') {
          setPhonePromptOpen(true);
          setStatusNote('');
          setErrorMsg('');
          return;
        }
        throw new Error(data?.error || 'Could not start Cashfree checkout.');
      }

      setPhonePromptOpen(false);
      setActiveOrderId(data.orderId);
      setStatusNote('Opening Cashfree checkout...');

      const cashfree = await getCashfreeSdk(data.checkoutMode);
      if (!cashfree || typeof cashfree.checkout !== 'function') {
        throw new Error('Cashfree SDK failed to load. Please check your internet connection.');
      }

      const result = await cashfree.checkout({
        paymentSessionId: data.paymentSessionId,
        redirectTarget: '_modal',
      });

      if (result?.error) {
        setStatusNote('');
        const msg = result.error?.message || 'Checkout was closed or encountered an error.';
        setErrorMsg(msg);
        // Still verify once in case the user paid via UPI before closing
        await verifyOrder(data.orderId, { retries: 0 }).catch(() => null);
        return;
      }

      if (result?.redirect) {
        setStatusNote('Redirecting to payment gateway...');
        return;
      }

      setStatusNote('Verifying payment with Cashfree...');
      await verifyOrder(data.orderId, { retries: 2 });
    } catch (err) {
      const msg = err?.message || 'Unable to process Cashfree payment.';
      setErrorMsg(msg);
      setStatusNote('');
      onError?.(msg);
    } finally {
      inFlightRef.current = false;
      setBusy(false);
    }
  };

  const handleManualVerify = async () => {
    if (!activeOrderId || inFlightRef.current) return;
    inFlightRef.current = true;
    setBusy(true);
    setErrorMsg('');
    setStatusNote('Checking latest status from Cashfree...');
    try {
      await verifyOrder(activeOrderId, { retries: 1 });
    } catch (err) {
      setErrorMsg(err?.message || 'Unable to check payment status.');
    } finally {
      inFlightRef.current = false;
      setBusy(false);
    }
  };

  const numericAmt = amount != null ? Number(amount) : null;
  const buttonText = label || (
    numericAmt != null && Number.isFinite(numericAmt) && numericAmt >= 1
      ? `Pay ₹${numericAmt.toLocaleString('en-IN')} Online`
      : 'Pay Online'
  );

  const isSm = size === 'sm';
  const variantClasses = variant === 'emerald'
    ? 'bg-emerald-600 hover:bg-emerald-700 text-white border border-solid border-emerald-700'
    : variant === 'light'
      ? 'bg-white hover:bg-blue-50 text-blue-900 border border-solid border-blue-200'
      : variant === 'amber'
        ? 'bg-amber-600 hover:bg-amber-700 text-white border border-solid border-amber-700'
        : 'bg-blue-600 hover:bg-blue-700 text-white border border-solid border-blue-700';

  if (paidInvoiceNo) {
    return (
      <span
        className={`inline-flex items-center gap-1.5 rounded-lg bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-solid border-emerald-500/30 font-bold tabular-nums ${
          isSm ? 'px-2.5 py-1 text-[11.5px]' : 'px-3.5 py-1.5 text-[13px]'
        }`}
      >
        <CheckCircle2 size={isSm ? 13 : 15} /> Paid ({paidInvoiceNo})
      </span>
    );
  }

  return (
    <div className={fullWidth ? 'flex flex-col gap-1.5 w-full' : 'inline-flex flex-col gap-1.5 w-auto'}>
      <div className={`inline-flex items-center gap-1.5 flex-wrap ${fullWidth ? 'w-full' : 'w-auto'}`}>
        <button
          type="button"
          onClick={() => startCheckout('')}
          disabled={disabled || busy}
          className={`inline-flex items-center justify-center gap-1.5 rounded-lg font-bold whitespace-nowrap tabular-nums transition-colors ${variantClasses} ${
            isSm ? 'px-2.5 py-1 text-[11.5px]' : 'px-3.5 py-2 text-[13px]'
          } ${fullWidth ? 'w-full' : 'w-auto'} ${
            disabled || busy ? 'cursor-not-allowed opacity-70' : 'cursor-pointer'
          }`}
          style={Object.keys(style).length ? style : undefined}
        >
          {busy ? <RefreshCw size={isSm ? 12 : 14} className="animate-spin" /> : <CreditCard size={isSm ? 12 : 14} />}
          <span>{busy ? 'Processing...' : buttonText}</span>
        </button>

        {activeOrderId && !busy && (
          <button
            type="button"
            onClick={handleManualVerify}
            className={`crm-saas-btn-secondary inline-flex items-center gap-1 rounded-lg border border-solid border-line-strong text-[11.5px] font-bold cursor-pointer ${
              isSm ? 'px-2 py-1' : 'px-3 py-1.5'
            }`}
          >
            <RefreshCw size={12} /> Verify Status
          </button>
        )}
      </div>

      {statusNote && (
        <span className="text-[11.5px] text-blue-600 dark:text-blue-400 font-semibold">
          {statusNote}
        </span>
      )}

      {errorMsg && (
        <span className="text-[11.5px] text-red-600 dark:text-red-400 font-semibold inline-flex items-center gap-1">
          <AlertCircle size={12} /> {errorMsg}
        </span>
      )}

      {phonePromptOpen && (
        <div
          onClick={() => setPhonePromptOpen(false)}
          className="crm-saas-modal-backdrop z-[1000010]"
        >
          <div
            onClick={e => e.stopPropagation()}
            className="crm-saas-modal w-full max-w-[380px] p-5"
          >
            <div className="flex justify-between items-center mb-2.5">
              <strong className="text-[15px] text-ink inline-flex items-center gap-1.5">
                <Phone size={16} className="text-blue-600 dark:text-blue-400" /> Enter Mobile Number
              </strong>
              <button
                type="button"
                onClick={() => setPhonePromptOpen(false)}
                className="bg-transparent border-0 cursor-pointer text-muted hover:text-ink p-1 rounded-md flex items-center justify-center transition-colors"
              >
                <X size={18} />
              </button>
            </div>
            <p className="m-0 mb-3 text-xs text-muted leading-relaxed">
              Cashfree requires a valid 10-digit Indian mobile number for payment receipt &amp; OTP verification.
            </p>
            <input
              type="tel"
              maxLength={10}
              value={phoneInput}
              onChange={e => setPhoneInput(e.target.value.replace(/\D/g, '').slice(0, 10))}
              placeholder="e.g. 9876543210"
              className="crm-saas-input w-full px-3 py-2 text-sm tabular-nums mb-3 border border-solid border-line-strong"
            />
            <button
              type="button"
              disabled={!/^[6-9]\d{9}$/.test(phoneInput) || busy}
              onClick={() => startCheckout(phoneInput)}
              className={`w-full py-2.5 rounded-lg border-0 bg-blue-600 hover:bg-blue-700 text-white font-bold text-[13.5px] transition-colors ${
                /^[6-9]\d{9}$/.test(phoneInput) && !busy ? 'cursor-pointer opacity-100' : 'cursor-not-allowed opacity-60'
              }`}
            >
              Continue to Cashfree Payment
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
