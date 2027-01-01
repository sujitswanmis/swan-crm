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
import styles from './PartyMaster.module.css';

const PARTY_MOBILE_TABS = [
  { id: 'dashboard', label: 'Dashboard' },
  { id: 'all_party_stage', label: 'All Stages', countKey: 'all' },
  { id: 's00', label: 'S00 Queue', countKey: 's00', alert: true },
  { id: 's01', label: 'S01 Create', countKey: 's01' },
  { id: 's02', label: 'S02 Dist', countKey: 's02' },
  { id: 's03', label: 'S03 Dealer', countKey: 's03' },
  { id: 's04', label: 'S04 Sub', countKey: 's04' },
  { id: 's05', label: 'S05 Comm', countKey: 's05' },
  { id: 's06', label: 'S06 Terr', countKey: 's06' },
  { id: 's07', label: 'S07 Team', countKey: 's07' },
  { id: 's08', label: 'S08 Active', countKey: 's08' },
  { id: 'report', label: 'Report' },
  { id: 'hierarchy_tree', label: 'Tree' },
];

/**
 * Codex-standard mobile snap tab strip with left/right arrows and live sync dot.
 * Hidden on desktop (>= 768px) via CSS.
 */
export function PartyMobileNav({
  activeTab,
  onSelectTab,
  counts = {},
  onRefresh,
  syncing = false,
  allowedTabIds = null,
}) {
  const stripRef = useRef(null);
  const activeBtnRef = useRef(null);

  const tabs = allowedTabIds
    ? PARTY_MOBILE_TABS.filter((t) => allowedTabIds.includes(t.id))
    : PARTY_MOBILE_TABS;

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

  const normalizedActive = activeTab === 'r03' ? 'report' : activeTab;

  return (
    <nav className={styles.mobileNav} aria-label="Party Master sections">
      <button
        type="button"
        data-flat="true"
        aria-label="Scroll sections left"
        onClick={() => scrollStrip(-1)}
      >
        <ChevronLeft size={18} aria-hidden />
      </button>

      <div ref={stripRef} className={styles.tabStrip}>
        {tabs.map((tab) => {
          const isCurrent = normalizedActive === tab.id;
          const count = tab.countKey ? counts?.[tab.countKey] : undefined;
          return (
            <button
              key={tab.id}
              ref={isCurrent ? activeBtnRef : null}
              type="button"
              data-flat="true"
              aria-current={isCurrent ? 'page' : undefined}
              onClick={() => onSelectTab?.(tab.id)}
            >
              <span className={styles.tabLabel}>{tab.label}</span>
              {typeof count === 'number' && (
                <span
                  className={`${styles.tabCount} ${
                    tab.alert && count > 0 ? styles.tabCountAlert : ''
                  }`}
                >
                  {count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      <button
        type="button"
        data-flat="true"
        aria-label="Scroll sections right"
        onClick={() => scrollStrip(1)}
      >
        <ChevronRight size={18} aria-hidden />
      </button>

      {onRefresh && (
        <button
          type="button"
          data-flat="true"
          className={styles.refresh}
          aria-label="Refresh Party Master data"
          disabled={syncing}
          onClick={() => onRefresh()}
        >
          <RefreshCw size={16} className={syncing ? 'animate-spin' : ''} aria-hidden />
          <span
            className={styles.syncDot}
            data-sync={syncing ? 'busy' : 'ready'}
            aria-hidden
          />
        </button>
      )}
    </nav>
  );
}

/**
 * Overflow actions dialog for secondary card actions (native <dialog> modal).
 */
function PartyMoreDialog({ title, actions = [] }) {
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
            <button
              type="button"
              data-flat="true"
              aria-label="Close actions"
              onClick={() => dialogRef.current?.close?.()}
            >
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
                <span className="flex flex-col items-start leading-tight">
                  <span>{action.label}</span>
                  {action.sublabel && (
                    <span className="text-[11px] font-normal text-muted">
                      {action.sublabel}
                    </span>
                  )}
                </span>
              </button>
            );
          })}
        </div>
      </dialog>
    </>
  );
}

/**
 * Single expandable Party Master mobile card (Codex gold standard).
 */
export function PartyMobileCard({
  title,
  badges = null,
  statusBadge = null,
  subtitle = null,
  metaLeft = null,
  metaRight = null,
  quickContent = null,
  primaryActions = [],
  moreActions = [],
  details = [],
  selected = false,
  checkbox = null,
  defaultExpanded = false,
}) {
  const [expanded, setExpanded] = useState(defaultExpanded);

  return (
    <li className={`${styles.record} ${selected ? styles.recordSelected : ''}`}>
      <div className="flex items-stretch">
        {checkbox && (
          <div className="pl-2.5 pt-3.5 shrink-0 flex items-start">{checkbox}</div>
        )}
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

          {subtitle && (
            <span className={`${styles.subtitle} ${!expanded ? styles.subtitleClamp : ''}`}>
              {subtitle}
            </span>
          )}

          {(metaLeft || metaRight) && (
            <span className={styles.recordMeta}>
              <span className="min-w-0 flex-1">{metaLeft}</span>
              {metaRight && <span className={styles.recordMetaValue}>{metaRight}</span>}
            </span>
          )}
        </button>
      </div>

      {quickContent && <div className="px-3 pb-2">{quickContent}</div>}

      {(primaryActions.length > 0 || moreActions.length > 0) && !expanded && (
        <div className={styles.cardPrimaryStrip}>
          {primaryActions.slice(0, 2).map((act) => {
            const Icon = act.icon;
            if (act.href) {
              return (
                <a
                  key={act.key || act.label}
                  href={act.href}
                  data-primary={act.primary ? 'true' : undefined}
                  aria-label={act.ariaLabel || act.label}
                >
                  {Icon && <Icon size={15} aria-hidden />}
                  <span>{act.label}</span>
                </a>
              );
            }
            return (
              <button
                key={act.key || act.label}
                type="button"
                data-flat="true"
                data-primary={act.primary ? 'true' : undefined}
                aria-label={act.ariaLabel || act.label}
                disabled={act.disabled}
                onClick={act.onClick}
              >
                {Icon && <Icon size={15} aria-hidden />}
                <span>{act.label}</span>
              </button>
            );
          })}
          <PartyMoreDialog title={String(title || 'Party')} actions={moreActions} />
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
                if (act.href) {
                  return (
                    <a
                      key={act.key || act.label}
                      href={act.href}
                      data-primary={act.primary ? 'true' : undefined}
                      aria-label={act.ariaLabel || act.label}
                    >
                      {Icon && <Icon size={15} aria-hidden />}
                      <span>{act.label}</span>
                    </a>
                  );
                }
                return (
                  <button
                    key={act.key || act.label}
                    type="button"
                    data-flat="true"
                    data-primary={act.primary ? 'true' : undefined}
                    data-danger={act.danger ? 'true' : undefined}
                    aria-label={act.ariaLabel || act.label}
                    disabled={act.disabled}
                    onClick={act.onClick}
                  >
                    {Icon && <Icon size={15} aria-hidden />}
                    <span>{act.label}</span>
                  </button>
                );
              })}
              <PartyMoreDialog title={String(title || 'Party')} actions={moreActions} />
            </div>
          )}
        </div>
      )}
    </li>
  );
}

/**
 * Container list wrapper for Party Master mobile cards.
 */
export function PartyMobileCardList({ id, cards = [], emptyState = null }) {
  if (!cards.length) {
    return (
      <div className={styles.emptyCards} data-table-view-id={id}>
        {emptyState || 'No channel partners found.'}
      </div>
    );
  }
  return (
    <ul className={styles.records} data-table-view-id={id}>
      {cards.map((card, index) => (
        <PartyMobileCard key={card.key || index} {...card} />
      ))}
    </ul>
  );
}
