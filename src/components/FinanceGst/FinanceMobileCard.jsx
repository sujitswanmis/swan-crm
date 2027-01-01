'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  MoreHorizontal,
  RefreshCw,
  X,
} from 'lucide-react';
import styles from './FinanceGst.module.css';

const SHORT_TAB_LABELS = {
  dashboard: 'Dashboard',
  sales: 'Sales',
  notes: 'CR/DR Notes',
  purchases: 'Purchases',
  expenses: 'Expenses',
  payments: 'Payments',
  parties: 'Parties',
  bank_recon: 'Bank Recon',
  documents: 'Vault',
  ca_report: 'CA Report',
  setup: 'Setup',
};

/**
 * Codex-standard mobile snap tab strip for Billing & GST Book.
 * Hidden on desktop (>= 768px).
 */
export function FinanceMobileNav({
  tabs = [],
  activeTab,
  onSelectTab,
  onRefresh,
  syncState = 'idle',
}) {
  const stripRef = useRef(null);
  const activeBtnRef = useRef(null);

  useEffect(() => {
    const btn = activeBtnRef.current;
    if (btn && typeof btn.scrollIntoView === 'function') {
      btn.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' });
    }
  }, [activeTab]);

  const scrollStrip = (dir) => {
    const el = stripRef.current;
    if (!el) return;
    el.scrollBy({ left: dir * Math.max(160, el.clientWidth * 0.65), behavior: 'smooth' });
  };

  const busy = syncState === 'delta' || syncState === 'full';

  return (
    <nav className={styles.mobileNav} aria-label="Billing and GST sections">
      <button type="button" data-flat="true" aria-label="Scroll sections left" onClick={() => scrollStrip(-1)}>
        <ChevronLeft size={18} aria-hidden />
      </button>

      <div ref={stripRef} className={styles.tabStrip}>
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const isCurrent = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              ref={isCurrent ? activeBtnRef : null}
              type="button"
              data-flat="true"
              aria-current={isCurrent ? 'page' : undefined}
              onClick={() => onSelectTab?.(tab.id)}
            >
              {Icon && <Icon size={15} aria-hidden />}
              <span>{SHORT_TAB_LABELS[tab.id] || tab.label}</span>
            </button>
          );
        })}
      </div>

      <button type="button" data-flat="true" aria-label="Scroll sections right" onClick={() => scrollStrip(1)}>
        <ChevronRight size={18} aria-hidden />
      </button>

      {onRefresh && (
        <button
          type="button"
          data-flat="true"
          className={styles.refresh}
          aria-label="Sync Billing & GST data"
          disabled={busy}
          onClick={() => onRefresh()}
        >
          <RefreshCw size={16} className={busy ? 'animate-spin' : ''} aria-hidden />
          <span className={styles.syncDot} data-sync={busy ? 'busy' : 'ready'} aria-hidden />
        </button>
      )}
    </nav>
  );
}

function FinanceMoreDialog({ title, actions = [] }) {
  const dialogRef = useRef(null);
  if (!actions.length) return null;

  return (
    <>
      <button
        type="button"
        data-flat="true"
        data-icon-only="true"
        aria-haspopup="dialog"
        aria-label={`More actions for ${title}`}
        onClick={() => dialogRef.current?.showModal?.()}
      >
        <MoreHorizontal size={18} aria-hidden />
      </button>
      <dialog
        ref={dialogRef}
        className={styles.moreDialog}
        aria-label={`Actions for ${title}`}
        onClick={(e) => {
          if (e.target === e.currentTarget) dialogRef.current?.close?.();
        }}
      >
        <div>
          <header>
            <strong className="truncate">{title}</strong>
            <button type="button" data-flat="true" aria-label="Close actions" onClick={() => dialogRef.current?.close?.()}>
              <X size={18} aria-hidden />
            </button>
          </header>
          {actions.map((action) => {
            const Icon = action.icon;
            return (
              <button
                key={action.key || action.label}
                type="button"
                data-flat="true"
                data-danger={action.danger ? 'true' : undefined}
                disabled={action.disabled}
                className={styles.moreAction}
                onClick={(e) => {
                  dialogRef.current?.close?.();
                  action.onClick?.(e);
                }}
              >
                {Icon && <Icon size={17} aria-hidden />}
                <span>{action.label}</span>
              </button>
            );
          })}
        </div>
      </dialog>
    </>
  );
}

export function FinanceExpandableCard({
  title,
  badges = null,
  statusBadge = null,
  subtitle = null,
  metaLeft = null,
  metaRight = null,
  details = [],
  primaryActions = [],
  moreActions = [],
}) {
  const [expanded, setExpanded] = useState(false);

  return (
    <li className={styles.record}>
      <button
        type="button"
        data-flat="true"
        className={styles.recordSummary}
        aria-expanded={expanded}
        onClick={() => setExpanded((prev) => !prev)}
      >
        <span className={styles.headline}>
          <span className={styles.headlineMain}>
            <strong>{title}</strong>
            {badges && <span className={styles.badgesRow}>{badges}</span>}
          </span>
          <span className={styles.headlineRight}>
            {statusBadge}
            <ChevronDown size={16} className={styles.headlineChevron} aria-hidden />
          </span>
        </span>
        {subtitle && <span className={styles.subtitle}>{subtitle}</span>}
        {(metaLeft || metaRight) && (
          <span className={styles.recordMeta}>
            <span>{metaLeft}</span>
            {metaRight && <span className={styles.recordMetaValue}>{metaRight}</span>}
          </span>
        )}
      </button>

      {!expanded && (primaryActions.length > 0 || moreActions.length > 0) && (
        <div className={styles.cardPrimaryStrip}>
          {primaryActions.slice(0, 2).map((act) => {
            const Icon = act.icon;
            return (
              <button
                key={act.key || act.label}
                type="button"
                data-flat="true"
                disabled={act.disabled}
                data-primary={act.tone === 'primary' ? 'true' : undefined}
                data-success={act.tone === 'success' ? 'true' : undefined}
                data-danger={act.tone === 'danger' ? 'true' : undefined}
                onClick={act.onClick}
              >
                {Icon && <Icon size={15} aria-hidden />}
                <span>{act.label}</span>
              </button>
            );
          })}
          <FinanceMoreDialog title={String(title || 'Record')} actions={moreActions} />
        </div>
      )}

      {expanded && (
        <div className={styles.recordBody}>
          {details.length > 0 && (
            <dl>
              {details
                .filter((d) => d && d.value !== undefined && d.value !== null && d.value !== '')
                .map((d) => (
                  <div key={d.label} data-wide={d.wide ? 'true' : undefined}>
                    <dt>{d.label}</dt>
                    <dd>{d.value}</dd>
                  </div>
                ))}
            </dl>
          )}
          {(primaryActions.length > 0 || moreActions.length > 0) && (
            <div className={styles.recordActions}>
              {primaryActions.map((act) => {
                const Icon = act.icon;
                return (
                  <button
                    key={act.key || act.label}
                    type="button"
                    data-flat="true"
                    disabled={act.disabled}
                    data-primary={act.tone === 'primary' ? 'true' : undefined}
                    data-success={act.tone === 'success' ? 'true' : undefined}
                    data-danger={act.tone === 'danger' ? 'true' : undefined}
                    onClick={act.onClick}
                  >
                    {Icon && <Icon size={15} aria-hidden />}
                    <span>{act.label}</span>
                  </button>
                );
              })}
              <FinanceMoreDialog title={String(title || 'Record')} actions={moreActions} />
            </div>
          )}
        </div>
      )}
    </li>
  );
}

export function FinanceCardList({ items = [], emptyText = 'No records found.' }) {
  if (!items.length) return <div className={styles.emptyState}>{emptyText}</div>;
  return (
    <ul className={styles.records}>
      {items.map((item, idx) => (
        <FinanceExpandableCard key={item.key || idx} {...item} />
      ))}
    </ul>
  );
}
