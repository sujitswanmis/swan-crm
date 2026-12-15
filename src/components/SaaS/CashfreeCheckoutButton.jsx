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
  const basePalette = variant === 'emerald'
    ? { bg: '#059669', color: '#ffffff', border: '1px solid #047857' }
    : variant === 'light'
      ? { bg: '#ffffff', color: '#1e3a8a', border: '1px solid #bfdbfe' }
      : variant === 'amber'
        ? { bg: '#d97706', color: '#ffffff', border: '1px solid #b45309' }
        : { bg: '#2563eb', color: '#ffffff', border: '1px solid #1d4ed8' };

  if (paidInvoiceNo) {
    return (
      <span
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: '0.35rem',
          padding: isSm ? '0.28rem 0.6rem' : '0.45rem 0.85rem',
          borderRadius: '7px',
          background: '#dcfce7',
          color: '#166534',
          border: '1px solid #86efac',
          fontSize: isSm ? '0.73rem' : '0.82rem',
          fontWeight: 700,
        }}
      >
        <CheckCircle2 size={isSm ? 13 : 15} /> Paid ({paidInvoiceNo})
      </span>
    );
  }

  return (
    <div style={{ display: fullWidth ? 'flex' : 'inline-flex', flexDirection: 'column', gap: '0.35rem', width: fullWidth ? '100%' : 'auto' }}>
      <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', flexWrap: 'wrap', width: fullWidth ? '100%' : 'auto' }}>
        <button
          type="button"
          onClick={() => startCheckout('')}
          disabled={disabled || busy}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '0.38rem',
            padding: isSm ? '0.3rem 0.62rem' : '0.5rem 0.95rem',
            borderRadius: '7px',
            background: basePalette.bg,
            color: basePalette.color,
            border: basePalette.border,
            fontSize: isSm ? '0.74rem' : '0.82rem',
            fontWeight: 700,
            cursor: disabled || busy ? 'not-allowed' : 'pointer',
            opacity: disabled || busy ? 0.7 : 1,
            width: fullWidth ? '100%' : 'auto',
            whiteSpace: 'nowrap',
            ...style,
          }}
        >
          {busy ? <RefreshCw size={isSm ? 12 : 14} className="animate-spin" /> : <CreditCard size={isSm ? 12 : 14} />}
          <span>{busy ? 'Processing...' : buttonText}</span>
        </button>

        {activeOrderId && !busy && (
          <button
            type="button"
            onClick={handleManualVerify}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.28rem',
              padding: isSm ? '0.28rem 0.55rem' : '0.45rem 0.75rem',
              borderRadius: '7px',
              background: '#f8fafc',
              color: '#334155',
              border: '1px solid #cbd5e1',
              fontSize: '0.73rem',
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            <RefreshCw size={12} /> Verify Status
          </button>
        )}
      </div>

      {statusNote && (
        <span style={{ fontSize: '0.72rem', color: '#1d4ed8', fontWeight: 600 }}>
          {statusNote}
        </span>
      )}

      {errorMsg && (
        <span style={{ fontSize: '0.72rem', color: '#dc2626', fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}>
          <AlertCircle size={12} /> {errorMsg}
        </span>
      )}

      {phonePromptOpen && (
        <div
          onClick={() => setPhonePromptOpen(false)}
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(15, 23, 42, 0.55)',
            zIndex: 1000010,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '1rem',
          }}
        >
          <div
            onClick={e => e.stopPropagation()}
            style={{
              background: '#ffffff',
              color: '#0f172a',
              borderRadius: '12px',
              width: '100%',
              maxWidth: '380px',
              padding: '1.25rem',
              boxShadow: '0 20px 40px rgba(0,0,0,0.25)',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.65rem' }}>
              <strong style={{ fontSize: '0.95rem', display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}>
                <Phone size={16} color="#2563eb" /> Enter Mobile Number
              </strong>
              <button
                type="button"
                onClick={() => setPhonePromptOpen(false)}
                style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#64748b' }}
              >
                <X size={18} />
              </button>
            </div>
            <p style={{ margin: '0 0 0.75rem 0', fontSize: '0.8rem', color: '#475569' }}>
              Cashfree requires a valid 10-digit Indian mobile number for payment receipt &amp; OTP verification.
            </p>
            <input
              type="tel"
              maxLength={10}
              value={phoneInput}
              onChange={e => setPhoneInput(e.target.value.replace(/\D/g, '').slice(0, 10))}
              placeholder="e.g. 9876543210"
              style={{
                width: '100%',
                padding: '0.55rem 0.75rem',
                borderRadius: '8px',
                border: '1px solid #cbd5e1',
                fontSize: '0.9rem',
                marginBottom: '0.75rem',
              }}
            />
            <button
              type="button"
              disabled={!/^[6-9]\d{9}$/.test(phoneInput) || busy}
              onClick={() => startCheckout(phoneInput)}
              style={{
                width: '100%',
                padding: '0.6rem',
                borderRadius: '8px',
                border: 'none',
                background: '#2563eb',
                color: '#ffffff',
                fontWeight: 700,
                fontSize: '0.85rem',
                cursor: /^[6-9]\d{9}$/.test(phoneInput) && !busy ? 'pointer' : 'not-allowed',
                opacity: /^[6-9]\d{9}$/.test(phoneInput) && !busy ? 1 : 0.6,
              }}
            >
              Continue to Cashfree Payment
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
