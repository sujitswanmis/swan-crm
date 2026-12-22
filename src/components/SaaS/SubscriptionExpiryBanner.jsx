'use client';

import React, { useState, useEffect } from 'react';
import { AlertTriangle, X, ArrowRight, ShieldAlert, UserPlus } from 'lucide-react';
import { SAAS_TIME_ZONE } from '@/lib/saasBilling';
import CashfreeCheckoutButton from '@/components/SaaS/CashfreeCheckoutButton';

const DAY_MS = 24 * 60 * 60 * 1000;
const expiryDateFormatter = new Intl.DateTimeFormat('en-IN', {
  timeZone: SAAS_TIME_ZONE,
  day: 'numeric',
  month: 'short',
  year: 'numeric'
});
const expiryTimeFormatter = new Intl.DateTimeFormat('en-IN', {
  timeZone: SAAS_TIME_ZONE,
  hour: 'numeric',
  minute: '2-digit',
  second: '2-digit',
  hour12: true
});

// Index by the rounded-up number of 24-hour periods until expiry, minus one.
const WARNING_STAGES = [
  {
    bg: '#991B1B',
    border: '#7f1d1d',
    color: '#ffffff',
    accent: '#ffffff',
    ctaText: '#991b1b',
    urgentIcon: true
  },
  {
    bg: '#EA580C',
    border: '#431407',
    color: '#1c1917',
    accent: '#431407',
    urgentIcon: true
  },
  {
    bg: '#FB923C',
    border: '#9a3412',
    color: '#431407',
    accent: '#7c2d12'
  },
  {
    bg: '#FCD34D',
    border: '#a16207',
    color: '#422006',
    accent: '#713f12'
  },
  {
    bg: '#FEF3C7',
    border: '#d97706',
    color: '#78350f',
    accent: '#92400e'
  },
  {
    bg: '#DBEAFE',
    border: '#60a5fa',
    color: '#1e3a8a',
    accent: '#1d4ed8'
  },
  {
    bg: '#CCFBF1',
    border: '#0f766e',
    color: '#134e4a',
    accent: '#115e59'
  }
];

/**
 * SubscriptionExpiryBanner
 * Warns from seven 24-hour periods before the saved subscription expiry.
 */
export default function SubscriptionExpiryBanner({ subscription, isMasterAdmin = false, canManageBilling = false }) {
  const [dismissed, setDismissed] = useState(false);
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
  if (
    nowMs === null ||
    !Number.isFinite(expiryMs) ||
    isMasterAdmin ||
    !subscription ||
    subscription.is_master_hq ||
    subscription.never_expires ||
    subscription.is_expired
  ) {
    return null;
  }

  const diffMs = expiryMs - nowMs;
  const canDismiss = diffMs > (canManageBilling ? 4 : 3) * DAY_MS;
  if (diffMs <= 0 || (dismissed && canDismiss)) {
    return null;
  }

  const theme = WARNING_STAGES[Math.ceil(diffMs / DAY_MS) - 1];
  if (!theme) return null;

  const totalMinutes = Math.max(1, Math.floor(diffMs / 60000));
  const days = Math.floor(totalMinutes / (24 * 60));
  const hours = Math.floor((totalMinutes % (24 * 60)) / 60);
  const minutes = totalMinutes % 60;

  const parts = [];
  if (days > 0) parts.push(`${days} ${days === 1 ? 'day' : 'days'}`);
  if (days > 0 || hours > 0) parts.push(`${hours} ${hours === 1 ? 'hour' : 'hours'}`);
  parts.push(`${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`);
  const countdownText = parts.join(' ');

  return (
    <div
      style={{
        background: theme.bg,
        borderBottomColor: theme.border,
        color: theme.color
      }}
      className="border-0 border-b border-solid px-4 sm:px-5 py-2.5 text-[13px] w-full shrink-0 flex items-center justify-between flex-wrap gap-3 relative z-50 shadow-xs"
    >
      <div className="flex items-center gap-2 flex-wrap">
        {theme.urgentIcon ? (
          <ShieldAlert size={18} style={{ color: theme.accent }} className="shrink-0" />
        ) : (
          <AlertTriangle size={18} style={{ color: theme.accent }} className="shrink-0" />
        )}
        <span>
          <strong>Subscription Alert:</strong> Your Workplace subscription expires in{' '}
          <strong className="underline tabular-nums">{countdownText}</strong>. Renew
          {diffMs <= DAY_MS && (
            <>
              {' '}by <strong className="tabular-nums">{expiryDateFormatter.format(expiryMs)} at {expiryTimeFormatter.format(expiryMs).toUpperCase()} IST</strong>
            </>
          )}{' '}
          to continue using Workplace.
        </span>
      </div>

      <div className="flex items-center gap-2 flex-wrap">
        {canManageBilling ? (
          <>
            {subscription?.tenant_id && (
              <CashfreeCheckoutButton
                tenantId={subscription.tenant_id}
                purpose="RENEWAL"
                label="Pay & Renew Online"
                size="sm"
                variant="emerald"
                reloadOnSuccess={true}
              />
            )}

            <button
              type="button"
              onClick={() => {
                window.dispatchEvent(new CustomEvent('open-addon-modal'));
              }}
              style={{
                color: theme.color,
                borderColor: theme.color
              }}
              className="bg-transparent border border-solid rounded-md px-2.5 py-1.5 text-xs font-bold cursor-pointer inline-flex items-center gap-1 hover:opacity-90 transition"
            >
              <UserPlus size={13} /> <span>Add Seats / Add-ons</span>
            </button>

            <button
              type="button"
              onClick={() => {
                window.dispatchEvent(new CustomEvent('open-saas-billing'));
              }}
              style={{
                backgroundColor: theme.accent,
                color: theme.ctaText || '#ffffff'
              }}
              className="border-0 rounded-md px-3 py-1.5 text-[13px] font-bold cursor-pointer inline-flex items-center gap-1 hover:opacity-90 transition"
            >
              <span>View Plan / Billing</span> <ArrowRight size={13} />
            </button>
          </>
        ) : (
          <span className="text-xs font-bold">
            Contact Workspace Admin to renew
          </span>
        )}

        {canDismiss && (
          <button
            type="button"
            onClick={() => setDismissed(true)}
            style={{ color: theme.color }}
            className="bg-transparent border-0 cursor-pointer p-1 flex items-center opacity-75 hover:opacity-100 transition"
            title="Dismiss for this session"
            aria-label="Dismiss subscription banner"
          >
            <X size={16} />
          </button>
        )}
      </div>
    </div>
  );
}
