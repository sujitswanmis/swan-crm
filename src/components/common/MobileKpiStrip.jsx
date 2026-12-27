'use client';

import React from 'react';

/**
 * MobileKpiStrip — converts multi-row KPI grids into a single ~56px horizontally scrollable compact pill strip on mobile.
 */
export default function MobileKpiStrip({ items = [], className = '' }) {
  if (!items.length) return null;

  return (
    <div
      className={`md:hidden no-scrollbar flex items-stretch gap-2 overflow-x-auto whitespace-nowrap py-1 -mx-1 px-1 ${className}`.trim()}
      role="region"
      aria-label="Summary metrics"
    >
      {items.map((item, idx) => (
        <button
          key={item.key || item.label || idx}
          type="button"
          onClick={item.onClick}
          disabled={!item.onClick}
          className={`shrink-0 h-[54px] min-w-[96px] px-3 rounded-xl border border-solid inline-flex flex-col items-start justify-center gap-0.5 text-left tabular-nums transition-colors ${
            item.active
              ? 'border-accent bg-accent/10 text-accent'
              : 'border-line bg-surface text-ink'
          } ${item.onClick ? 'cursor-pointer hover:border-accent/50' : 'cursor-default'}`}
        >
          <span className="text-[11px] font-semibold text-muted leading-none truncate max-w-[140px]">
            {item.label}
          </span>
          <span className="text-[15px] font-extrabold leading-tight tabular-nums">
            {item.value ?? '—'}
          </span>
        </button>
      ))}
    </div>
  );
}
