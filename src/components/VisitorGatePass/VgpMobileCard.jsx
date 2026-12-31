'use client';

import React from 'react';
import { LayoutGrid, Table } from 'lucide-react';
import { useTableViewPreference } from '@/components/common/MobileTableView';
import { getStatusMeta } from '@/lib/visitorGatePass';
import styles from './VisitorGatePass.module.css';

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
