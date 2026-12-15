'use client';

import React, { useState, useEffect } from 'react';
import { Lock, LogOut, CreditCard, ShieldAlert } from 'lucide-react';
import CashfreeCheckoutButton from '@/components/SaaS/CashfreeCheckoutButton';

/**
 * SubscriptionExpiredModal
 * Renders an unbypassable modal when a tenant's subscription validity period has expired.
 * Workspace Admins may temporarily view the Billing & Proforma page to complete payment.
 */
export default function SubscriptionExpiredModal({
  subscription,
  isMasterAdmin = false,
  canManageBilling = false,
  allowBillingView = false,
  onExitBillingView = null
}) {
  const [nowMs, setNowMs] = useState(null);

  useEffect(() => {
    const initialTimer = setTimeout(() => setNowMs(Date.now()), 0);
    const interval = setInterval(() => setNowMs(Date.now()), 10000);
    return () => {
      clearTimeout(initialTimer);
      clearInterval(interval);
    };
  }, []);

  const expiryMs = subscription?.valid_until ? new Date(subscription.valid_until).getTime() : NaN;
  const isLiveExpired = nowMs !== null && !Number.isNaN(expiryMs) && expiryMs <= nowMs;
  const effectiveExpired = Boolean(subscription?.is_expired || isLiveExpired);

  if (
    isMasterAdmin ||
    !subscription ||
    subscription.is_master_hq ||
    subscription.never_expires ||
    !effectiveExpired
  ) {
    return null;
  }

  const validUntilFormatted = subscription.valid_until
    ? new Date(subscription.valid_until).toLocaleDateString('en-IN', {
        timeZone: 'Asia/Kolkata',
        day: '2-digit',
        month: 'short',
        year: 'numeric'
      })
    : 'Recently';

  // Admin viewing /settings/subscription_billing to pay Proforma Invoice
  if (canManageBilling && allowBillingView) {
    return (
      <div
        style={{
          position: 'fixed',
          top: 0,
          left: 0,
          right: 0,
          zIndex: 999998,
          background: 'linear-gradient(90deg, #991b1b 0%, #dc2626 100%)',
          color: '#ffffff',
          padding: '0.55rem 1.25rem',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '0.75rem',
          fontSize: '0.82rem',
          boxShadow: '0 4px 12px rgba(0,0,0,0.2)'
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <ShieldAlert size={16} />
          <span>
            <strong>Subscription Expired ({validUntilFormatted}):</strong> Only Billing &amp; Proforma Invoice access is open until payment confirmation.
          </span>
        </div>
        <button
          type="button"
          onClick={() => onExitBillingView?.()}
          style={{
            backgroundColor: '#ffffff',
            color: '#991b1b',
            border: 'none',
            borderRadius: '6px',
            padding: '0.3rem 0.75rem',
            fontSize: '0.76rem',
            fontWeight: 700,
            cursor: 'pointer'
          }}
        >
          Back to Lock Screen
        </button>
      </div>
    );
  }

  const tenantCode = subscription.tenant_code?.trim().toUpperCase() || '';
  const tenantName = subscription.tenant_name?.trim();
  const tenantLabel = [/^TNT\d{5,}$/.test(tenantCode) ? tenantCode : null, tenantName].filter(Boolean).join(' — ');

  return (
    <div className="fixed inset-0 bg-slate-950/85 backdrop-blur-md z-[999999] flex items-center justify-center p-4 sm:p-6">
      <div className="bg-surface border border-red-500/30 rounded-2xl w-full max-w-[520px] p-6 sm:p-10 text-center shadow-2xl">
        <div className="w-16 h-16 bg-red-500/10 text-red-600 dark:text-red-400 rounded-full flex items-center justify-center mx-auto mb-6">
          <Lock size={32} />
        </div>

        <h2 className="text-2xl font-bold text-ink mb-3 m-0">
          Subscription Expired
        </h2>
        <p className="text-muted text-sm leading-relaxed mb-6 mt-0">
          {tenantLabel ? (
            <>The Workplace subscription for <strong className="text-ink">{tenantLabel}</strong></>
          ) : 'Your Workplace subscription'}{' '}
          expired on <strong className="text-ink">{validUntilFormatted}</strong>. Your data is 100% safe and secure.{' '}
          {canManageBilling
            ? 'Please open Billing & Proforma Invoice to renew your plan and restore access.'
            : 'Please contact your Workspace Administrator to renew your plan and restore access.'}
        </p>

        <div className="bg-canvas rounded-xl border border-line p-4 mb-6 text-left text-[13px]">
          <div className="flex justify-between mb-1.5">
            <span className="text-muted">Plan Name:</span>
            <strong className="text-ink">{subscription.plan_name || 'Standard Plan'}</strong>
          </div>
          <div className="flex justify-between mb-1.5">
            <span className="text-muted">Authorized Seats (Users):</span>
            <strong className="text-ink tabular-nums">{subscription.user_seat_limit || 1}</strong>
          </div>
          <div className="flex justify-between">
            <span className="text-muted">Expiration Date:</span>
            <strong className="text-red-600 dark:text-red-400 tabular-nums">{validUntilFormatted}</strong>
          </div>
        </div>

        <div className="flex flex-col gap-3">
          {canManageBilling ? (
            <>
              {subscription?.tenant_id && (
                <CashfreeCheckoutButton
                  tenantId={subscription.tenant_id}
                  purpose="RENEWAL"
                  label="Pay & Renew Online (Cashfree)"
                  variant="emerald"
                  fullWidth={true}
                  reloadOnSuccess={true}
                  style={{ padding: '0.8rem 1rem', borderRadius: '12px', fontSize: '0.88rem' }}
                />
              )}
              <button
                type="button"
                onClick={() => {
                  window.dispatchEvent(new CustomEvent('open-saas-billing'));
                }}
                className="bg-blue-600 hover:bg-blue-500 text-white rounded-xl py-3 px-4 font-semibold text-sm cursor-pointer flex items-center justify-center gap-2 shadow-sm transition"
              >
                <CreditCard size={18} /> <span>View Proforma Invoice &amp; Billing</span>
              </button>
            </>
          ) : (
            <div className="py-3 px-4 rounded-xl bg-red-500/10 border border-red-500/30 text-red-600 dark:text-red-400 text-[13px] font-semibold">
              Only your Workspace Administrator can renew the company subscription.
            </div>
          )}

          <form action="/auth/logout" method="POST" className="w-full">
            <button
              type="submit"
              className="w-full bg-canvas border border-line text-muted hover:text-ink rounded-xl py-3 font-medium text-sm cursor-pointer flex items-center justify-center gap-1.5 transition"
            >
              <LogOut size={16} /> <span>Logout</span>
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
