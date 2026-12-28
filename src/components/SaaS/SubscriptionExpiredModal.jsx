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
  const isSuspended = Boolean(
    subscription?.is_suspended ||
    ['SUSPENDED', 'ARCHIVED', 'CANCELLED'].includes(String(subscription?.status || '').toUpperCase()) ||
    ['SUSPENDED', 'ARCHIVED', 'CANCELLED'].includes(String(subscription?.tenant_status || '').toUpperCase())
  );
  const effectiveExpired = Boolean(subscription?.is_expired || isSuspended || isLiveExpired);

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
      <div className="fixed top-0 inset-x-0 z-[999998] bg-gradient-to-r from-red-800 to-red-600 text-white px-5 py-2.5 flex items-center justify-between flex-wrap gap-3 text-[13px] shadow-md">
        <div className="flex items-center gap-2">
          <ShieldAlert size={16} className="shrink-0" />
          <span>
            {isSuspended ? (
              <><strong>Workspace Suspended:</strong> Only Billing &amp; Proforma Invoice access is open until access is restored.</>
            ) : (
              <><strong className="tabular-nums">Subscription Expired ({validUntilFormatted}):</strong> Only Billing &amp; Proforma Invoice access is open until payment confirmation.</>
            )}
          </span>
        </div>
        <button
          type="button"
          onClick={() => onExitBillingView?.()}
          className="bg-white hover:bg-red-50 text-red-800 border-0 rounded-md px-3 py-1 text-xs font-bold cursor-pointer transition"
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
      <div className="bg-surface border border-solid border-red-500/30 rounded-2xl w-full max-w-[520px] p-6 sm:p-10 text-center shadow-2xl">
        <div className="w-16 h-16 bg-red-500/10 text-red-600 dark:text-red-400 rounded-full flex items-center justify-center mx-auto mb-6">
          <Lock size={32} />
        </div>

        <h2 className="text-2xl font-bold text-ink mb-3 m-0">
          {isSuspended ? 'Workspace Suspended' : 'Subscription Expired'}
        </h2>
        <p className="text-muted text-sm leading-relaxed mb-6 mt-0">
          {isSuspended ? (
            <>
              The workspace for <strong className="text-ink">{tenantLabel || 'your organization'}</strong> is currently suspended. Your data is 100% safe and secure.{' '}
            </>
          ) : (
            <>
              {tenantLabel ? (
                <>The Workplace subscription for <strong className="text-ink">{tenantLabel}</strong></>
              ) : 'Your Workplace subscription'}{' '}
              expired on <strong className="text-ink">{validUntilFormatted}</strong>. Your data is 100% safe and secure.{' '}
            </>
          )}
          {canManageBilling
            ? 'Please open Billing & Proforma Invoice to renew your plan and restore access.'
            : 'Please contact your Workspace Administrator to renew your plan and restore access.'}
        </p>

        <div className="bg-canvas rounded-xl border border-solid border-line p-4 mb-6 text-left text-[13px]">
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
                className="bg-blue-600 hover:bg-blue-500 text-white border-0 rounded-xl py-3 px-4 font-semibold text-sm cursor-pointer flex items-center justify-center gap-2 shadow-sm transition"
              >
                <CreditCard size={18} /> <span>View Proforma Invoice &amp; Billing</span>
              </button>
            </>
          ) : (
            <div className="py-3 px-4 rounded-xl bg-red-500/10 border border-solid border-red-500/30 text-red-600 dark:text-red-400 text-[13px] font-semibold">
              Only your Workspace Administrator can renew the company subscription.
            </div>
          )}

          <form action="/auth/logout" method="POST" className="w-full">
            <button
              type="submit"
              className="w-full bg-canvas border border-solid border-line text-muted hover:text-ink rounded-xl py-3 font-medium text-sm cursor-pointer flex items-center justify-center gap-1.5 transition"
            >
              <LogOut size={16} /> <span>Logout</span>
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
