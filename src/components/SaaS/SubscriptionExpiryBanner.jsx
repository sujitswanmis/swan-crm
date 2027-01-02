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
    const interval = setInterval(() => setNowMs(Date.now()), 1000);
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

  const totalSeconds = Math.max(1, Math.floor(diffMs / 1000));
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const pad2 = (n) => String(n).padStart(2, '0');
  const timerUnits = [
    { unit: 'd', label: 'days', value: pad2(days) },
    { unit: 'h', label: 'hours', value: pad2(hours) },
    { unit: 'm', label: 'minutes', value: pad2(minutes) },
    { unit: 's', label: 'seconds', value: pad2(seconds) }
  ];

  return (
    <div
      data-hud-expiry-banner=""
      data-hud-stage={Math.ceil(diffMs / DAY_MS) - 1}
      style={{
        background: theme.bg,
        borderBottomColor: theme.border,
        color: theme.color
      }}
      className="border-0 border-b border-solid px-2.5 sm:px-4 py-1.5 text-xs w-full shrink-0 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-1.5 lg:gap-2 relative z-20 shadow-xs"
    >
      <div className="flex items-center justify-center lg:justify-start gap-1.5 sm:gap-2 flex-nowrap w-full lg:w-auto min-w-0">
        {theme.urgentIcon ? (
          <ShieldAlert size={15} style={{ color: theme.accent }} className="shrink-0" />
        ) : (
          <AlertTriangle size={15} style={{ color: theme.accent }} className="shrink-0" />
        )}
        <span className="inline-flex items-center justify-center lg:justify-start gap-1.5 flex-wrap sm:flex-nowrap min-w-0">
          <span className="whitespace-nowrap text-[11.5px] sm:text-xs">
            <strong><span className="hidden sm:inline">Subscription expires in</span><span className="sm:hidden">Expires in</span></strong>
          </span>
          <span
            role="timer"
            data-hud-timer=""
            aria-label={`${days} days ${hours} hours ${minutes} minutes ${seconds} seconds`}
            style={{
              background: 'rgba(15, 23, 42, 0.9)',
              boxShadow: '0 1px 4px rgba(0, 0, 0, 0.16), inset 0 1px 0 rgba(255, 255, 255, 0.12)'
            }}
            className="inline-flex items-center gap-[2px] px-1 py-[2px] rounded-md border border-solid border-white/15 align-middle select-none shrink-0"
          >
            {timerUnits.map((item, idx) => (
              <React.Fragment key={item.unit}>
                <span
                  title={item.label}
                  className="inline-flex items-baseline justify-center gap-[1px] min-w-[24px] h-[17px] px-1 rounded-[3px] bg-white/10"
                >
                  <span className="font-bold text-[10.5px] leading-none tracking-[-0.01em] text-white tabular-nums self-center">
                    {item.value}
                  </span>
                  <span className="font-semibold text-[7.5px] leading-none text-white/65 lowercase self-center">
                    {item.unit}
                  </span>
                </span>
                {idx < timerUnits.length - 1 && (
                  <span aria-hidden="true" className="text-[9px] font-bold leading-none text-white/45">
                    :
                  </span>
                )}
              </React.Fragment>
            ))}
          </span>
          {diffMs <= DAY_MS && (
            <span className="text-[11px] opacity-90 whitespace-nowrap tabular-nums">
              (by <strong>{expiryDateFormatter.format(expiryMs)}, {expiryTimeFormatter.format(expiryMs).toUpperCase()} IST</strong>)
            </span>
          )}
        </span>
      </div>

      <div data-hud-actions="" className="flex items-center justify-center lg:justify-end gap-1.5 flex-wrap sm:flex-nowrap w-full lg:w-auto shrink-0">
        {canManageBilling ? (
          <>
            {subscription?.tenant_id && (
              <span className="inline-flex shrink-0" data-hud-btn="renew">
                <CashfreeCheckoutButton
                  tenantId={subscription.tenant_id}
                  purpose="RENEWAL"
                  label="Renew Online"
                  size="sm"
                  variant="emerald"
                  reloadOnSuccess={true}
                  style={{ height: '28px', padding: '0 10px', fontSize: '12px', fontWeight: 600, lineHeight: 1, whiteSpace: 'nowrap' }}
                />
              </span>
            )}

            <button
              type="button"
              data-hud-btn="seats"
              onClick={() => {
                window.dispatchEvent(new CustomEvent('open-addon-modal'));
              }}
              style={{
                color: theme.color,
                borderColor: theme.color
              }}
              className="h-[28px] bg-transparent border border-solid rounded-md px-2.5 text-xs font-semibold leading-none whitespace-nowrap cursor-pointer inline-flex items-center gap-1 hover:opacity-85 transition"
            >
              <UserPlus size={12} /> <span>Add Seats</span>
            </button>

            <button
              type="button"
              data-hud-btn="billing"
              onClick={() => {
                window.dispatchEvent(new CustomEvent('open-saas-billing'));
              }}
              style={{
                backgroundColor: theme.accent,
                color: theme.ctaText || '#ffffff'
              }}
              className="h-[28px] border-0 rounded-md px-2.5 text-xs font-semibold leading-none whitespace-nowrap cursor-pointer inline-flex items-center gap-1 hover:opacity-90 transition"
            >
              <span>Billing</span> <ArrowRight size={12} />
            </button>
          </>
        ) : (
          <span className="text-xs font-semibold whitespace-nowrap">
            Contact Workspace Admin to renew
          </span>
        )}

        {canDismiss && (
          <button
            type="button"
            data-hud-btn="dismiss"
            onClick={() => setDismissed(true)}
            style={{ color: theme.color }}
            className="bg-transparent border-0 cursor-pointer p-1 flex items-center opacity-75 hover:opacity-100 transition shrink-0"
            title="Dismiss for this session"
            aria-label="Dismiss subscription banner"
          >
            <X size={15} />
          </button>
        )}
      </div>
    </div>
  );
}
