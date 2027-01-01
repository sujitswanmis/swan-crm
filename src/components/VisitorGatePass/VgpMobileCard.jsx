'use client';

import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronLeft, ChevronRight, LayoutGrid, MoreHorizontal, RefreshCw, Table, X } from 'lucide-react';
import { useTableViewPreference } from '@/components/common/MobileTableView';
import { getStatusMeta } from '@/lib/visitorGatePass';
import styles from './VisitorGatePass.module.css';

/**
 * Codex-standard mobile snap tab strip with left/right arrows and live sync dot.
 */
export function VgpMobileNav({
  tabs = [],
  activeTab,
  onSelectTab,
  onRefresh,
  syncing = false,
  syncState = 'live',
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

  return (
    <nav className={styles.mobileNav} aria-label="Visitor Gate Pass sections">
      <button type="button" aria-label="Scroll sections left" onClick={() => scrollStrip(-1)}>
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
              aria-current={isCurrent ? 'page' : undefined}
              onClick={() => onSelectTab?.(tab.id)}
            >
              {Icon && <Icon size={15} aria-hidden />}
              <span>{tab.shortLabel || tab.label}</span>
            </button>
          );
        })}
      </div>

      <button type="button" aria-label="Scroll sections right" onClick={() => scrollStrip(1)}>
        <ChevronRight size={18} aria-hidden />
      </button>

      {onRefresh && (
        <button
          type="button"
          className={styles.refresh}
          aria-label="Sync Gate Pass data"
          disabled={syncing}
          onClick={() => onRefresh()}
        >
          <RefreshCw size={16} className={syncing ? 'animate-spin' : ''} aria-hidden />
          <span
            className={styles.syncDot}
            data-sync={syncing ? 'syncing' : syncState}
            aria-hidden
          />
        </button>
      )}
    </nav>
  );
}

function VgpMoreDialog({ title, actions = [] }) {
  const dialogRef = useRef(null);
  if (!actions.length) return null;

  return (
    <>
      <button
        type="button"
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
            <button type="button" aria-label="Close actions" onClick={() => dialogRef.current?.close?.()}>
              <X size={18} aria-hidden />
            </button>
          </header>
          {actions.map((action) => {
            const Icon = action.icon;
            return (
              <button
                key={action.key || action.label}
                type="button"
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

export function VgpExpandableCard({
  title,
  badges = null,
  statusBadge = null,
  subtitle = null,
  metaLeft = null,
  metaRight = null,
  details = [],
  primaryActions = [],
  moreActions = [],
  overdue = false,
}) {
  const [expanded, setExpanded] = useState(false);

  return (
    <li className={`${styles.record} ${overdue ? styles.recordOverdue : ''}`}>
      <button
        type="button"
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
          <VgpMoreDialog title={String(title || 'Pass')} actions={moreActions} />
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
              <VgpMoreDialog title={String(title || 'Pass')} actions={moreActions} />
            </div>
          )}
        </div>
      )}
    </li>
  );
}

export function VgpCardList({ items = [], emptyText = 'No records found.' }) {
  if (!items.length) return <div className={styles.emptyBox}>{emptyText}</div>;
  return (
    <ul className={styles.records}>
      {items.map((item, idx) => (
        <VgpExpandableCard key={item.key || idx} {...item} />
      ))}
    </ul>
  );
}

export function useVgpView(tabKey) {
  const id = `vgp-${tabKey}`;
  const [view, setView, isMobile] = useTableViewPreference(id);
  const toggle = (
    <div role="group" aria-label="View mode" className={styles.viewToggle}>
      {[['table', 'Table', Table], ['tiles', 'Cards', LayoutGrid]].map(([mode, label, Icon]) => (
        <button
          key={mode}
          type="button"
          onClick={() => setView(mode)}
          aria-pressed={view === mode}
          title={`${label} view`}
          className={`${styles.viewToggleBtn} ${view === mode ? styles.viewToggleBtnActive : ''}`}
        >
          <Icon size={14} />
          <span>{label}</span>
        </button>
      ))}
    </div>
  );
  return { view, setView, isMobile, toggle };
}

export function StatusBadge({ status, labelOverride = '', toneOverride = '' }) {
  const meta = getStatusMeta(status);
  const tone = toneOverride || meta.tone || 'slate';
  return (
    <span className={`${styles.badge} ${styles[`tone_${tone}`] || styles.tone_slate}`}>
      {labelOverride || meta.label}
    </span>
  );
}

export function VgpCard({ children, overdue = false }) {
  return (
    <div className={`${styles.mobileCard} ${overdue ? styles.mobileCardOverdue : ''}`}>
      {children}
    </div>
  );
}

export function VgpCardField({ label, value }) {
  return (
    <div className={styles.mobileCardField}>
      <span className={styles.mobileCardFieldLabel}>{label}</span>
      <span className={styles.mobileCardFieldVal}>{value || '—'}</span>
    </div>
  );
}

export function DateRangeFilters({ fromDate, toDate, onFromChange, onToChange }) {
  return (
    <>
      <input
        type="date"
        aria-label="From date"
        title="From date"
        className={styles.filterDate}
        value={fromDate}
        onChange={(e) => onFromChange(e.target.value)}
      />
      <input
        type="date"
        aria-label="To date"
        title="To date"
        className={styles.filterDate}
        value={toDate}
        onChange={(e) => onToChange(e.target.value)}
      />
    </>
  );
}
