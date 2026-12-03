'use client';

import React, { useState, useEffect } from 'react';
import { AlertTriangle, X, ArrowRight, ShieldAlert, UserPlus } from 'lucide-react';
import { saasDateKey } from '@/lib/saasBilling';

const DAY_MS = 24 * 60 * 60 * 1000;

// Index by the number of IST calendar days until expiry.
const WARNING_STAGES = [
  {
    stage: 'Aaj expire hoga · 0 din',
    bg: '#991B1B',
    border: '#7f1d1d',
    color: '#ffffff',
    accent: '#ffffff',
    ctaText: '#991b1b',
    badgeBg: '#fee2e2',
    badgeColor: '#7f1d1d',
    urgentIcon: true,
    solid: true
  },
  {
    stage: '1 din baaki',
    bg: '#DC2626',
    border: '#991b1b',
    color: '#ffffff',
    accent: '#ffffff',
    ctaText: '#991b1b',
    badgeBg: '#fee2e2',
    badgeColor: '#7f1d1d',
    urgentIcon: true,
    solid: true
  },
  {
    stage: '2 din baaki',
    bg: '#EA580C',
    border: '#431407',
    color: '#1c1917',
    accent: '#431407',
    badgeBg: '#ffedd5',
    badgeColor: '#7c2d12',
    urgentIcon: true
  },
  {
    stage: '3 din baaki',
    bg: '#FB923C',
    border: '#9a3412',
    color: '#431407',
    accent: '#7c2d12',
    badgeBg: '#ffedd5',
    badgeColor: '#7c2d12'
  },
  {
    stage: '4 din baaki',
    bg: '#FCD34D',
    border: '#a16207',
    color: '#422006',
    accent: '#713f12',
    badgeBg: '#fef3c7',
    badgeColor: '#713f12'
  },
  {
    stage: '5 din baaki',
    bg: '#FEF3C7',
    border: '#d97706',
    color: '#78350f',
    accent: '#92400e',
    badgeBg: '#fffbeb',
    badgeColor: '#78350f'
  },
  {
    stage: '6 din baaki',
    bg: '#DBEAFE',
    border: '#60a5fa',
    color: '#1e3a8a',
    accent: '#1d4ed8',
    badgeBg: '#eff6ff',
    badgeColor: '#1e40af'
  }
];

/**
 * SubscriptionExpiryBanner
 * Warns from six IST calendar days before the saved subscription expiry.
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
  const isFinalHour = diffMs < 60 * 60 * 1000;
  if (diffMs <= 0 || (dismissed && !isFinalHour)) {
    return null;
  }

  const todayStartMs = Date.parse(`${saasDateKey(nowMs)}T00:00:00+05:30`);
  const expiryDayStartMs = Date.parse(`${saasDateKey(expiryMs)}T00:00:00+05:30`);
  const daysRemaining = (expiryDayStartMs - todayStartMs) / DAY_MS;
  const theme = WARNING_STAGES[daysRemaining];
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
        borderBottom: `1px solid ${theme.border}`,
        color: theme.color,
        padding: '0.6rem 1.25rem',
        fontSize: '0.84rem',
        width: '100%',
        flexShrink: 0,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        flexWrap: 'wrap',
        gap: '0.75rem',
        zIndex: 50,
        position: 'relative',
        boxShadow: '0 1px 3px rgba(0,0,0,0.06)'
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem', flexWrap: 'wrap' }}>
        {theme.urgentIcon ? (
          <ShieldAlert size={18} style={{ color: theme.solid ? '#ffffff' : theme.accent, flexShrink: 0 }} />
        ) : (
          <AlertTriangle size={18} style={{ color: theme.accent, flexShrink: 0 }} />
        )}
        <span
          style={{
            fontSize: '0.68rem',
            fontWeight: 800,
            letterSpacing: '0.04em',
            padding: '0.14rem 0.5rem',
            borderRadius: '999px',
            backgroundColor: theme.badgeBg,
            color: theme.badgeColor,
            border: theme.solid ? '1px solid rgba(255,255,255,0.35)' : `1px solid ${theme.border}`,
            whiteSpace: 'nowrap'
          }}
        >
          {theme.stage}
        </span>
        <span>
          <strong>Subscription Alert:</strong> Your plan expires in{' '}
          <strong style={{ textDecoration: 'underline' }}>{countdownText}</strong>. Please renew in advance to ensure uninterrupted calling, leads, and services.
        </span>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
        {canManageBilling ? (
          <>
            <button
              type="button"
              onClick={() => {
                window.dispatchEvent(new CustomEvent('open-addon-modal'));
              }}
              style={{
                backgroundColor: theme.solid ? 'transparent' : '#ffffff',
                color: theme.solid ? '#ffffff' : theme.color,
                border: theme.solid ? '1px solid rgba(255,255,255,0.45)' : `1px solid ${theme.border}`,
                borderRadius: '6px',
                padding: '0.35rem 0.65rem',
                fontSize: '0.78rem',
                fontWeight: 700,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.3rem'
              }}
            >
              <UserPlus size={13} /> Add Seats / Add-ons
            </button>

            <button
              type="button"
              onClick={() => {
                window.dispatchEvent(new CustomEvent('open-saas-billing'));
              }}
              style={{
                backgroundColor: theme.accent,
                color: theme.ctaText || '#ffffff',
                border: 'none',
                borderRadius: '6px',
                padding: '0.35rem 0.8rem',
                fontSize: '0.8rem',
                fontWeight: 700,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.3rem',
                transition: 'opacity 0.15s ease'
              }}
              onMouseOver={(e) => (e.currentTarget.style.opacity = '0.9')}
              onMouseOut={(e) => (e.currentTarget.style.opacity = '1')}
            >
              Renew Now <ArrowRight size={13} />
            </button>
          </>
        ) : (
          <span
            style={{
              fontSize: '0.75rem',
              fontWeight: 700,
              padding: '0.26rem 0.65rem',
              borderRadius: '999px',
              backgroundColor: theme.badgeBg,
              color: theme.badgeColor,
              border: theme.solid ? '1px solid rgba(255,255,255,0.35)' : `1px solid ${theme.border}`
            }}
          >
            Contact Workspace Admin to renew
          </span>
        )}

        {!isFinalHour && (
          <button
            type="button"
            onClick={() => setDismissed(true)}
            style={{
              background: 'transparent',
              border: 'none',
              color: theme.color,
              cursor: 'pointer',
              padding: '0.2rem',
              display: 'flex',
              alignItems: 'center',
              opacity: 0.75
            }}
            title="Dismiss for this session"
          >
            <X size={16} />
          </button>
        )}
      </div>
    </div>
  );
}
