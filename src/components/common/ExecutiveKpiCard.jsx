'use client';

import React from 'react';

/**
 * Static literal Tailwind v4 class strings so JIT keeps every gradient, border,
 * solid circular icon badge, value color, and active focus ring.
 */
export const KPI_TONES = {
  indigo: {
    gradient: 'from-indigo-500/[0.11] via-surface to-surface',
    border: 'border-indigo-500/25',
    iconBox: 'bg-indigo-600 text-white shadow-sm shadow-indigo-500/30',
    value: 'text-indigo-700 dark:text-indigo-300',
    ring: 'ring-2 ring-indigo-500/60',
  },
  emerald: {
    gradient: 'from-emerald-500/[0.11] via-surface to-surface',
    border: 'border-emerald-500/25',
    iconBox: 'bg-emerald-600 text-white shadow-sm shadow-emerald-500/30',
    value: 'text-emerald-700 dark:text-emerald-300',
    ring: 'ring-2 ring-emerald-500/60',
  },
  violet: {
    gradient: 'from-violet-500/[0.11] via-surface to-surface',
    border: 'border-violet-500/25',
    iconBox: 'bg-violet-600 text-white shadow-sm shadow-violet-500/30',
    value: 'text-violet-700 dark:text-violet-300',
    ring: 'ring-2 ring-violet-500/60',
  },
  amber: {
    gradient: 'from-amber-500/[0.11] via-surface to-surface',
    border: 'border-amber-500/25',
    iconBox: 'bg-amber-500 text-white shadow-sm shadow-amber-500/30',
    value: 'text-amber-700 dark:text-amber-300',
    ring: 'ring-2 ring-amber-500/60',
  },
  orange: {
    gradient: 'from-orange-500/[0.12] via-surface to-surface',
    border: 'border-orange-500/30',
    iconBox: 'bg-orange-500 text-white shadow-sm shadow-orange-500/30',
    value: 'text-orange-700 dark:text-orange-300',
    ring: 'ring-2 ring-orange-500/60',
  },
  rose: {
    gradient: 'from-rose-500/[0.12] via-surface to-surface',
    border: 'border-rose-500/30',
    iconBox: 'bg-rose-600 text-white shadow-sm shadow-rose-500/30',
    value: 'text-rose-700 dark:text-rose-300',
    ring: 'ring-2 ring-rose-500/60',
  },
  sky: {
    gradient: 'from-sky-500/[0.10] via-surface to-surface',
    border: 'border-sky-500/25',
    iconBox: 'bg-sky-600 text-white shadow-sm shadow-sky-500/30',
    value: 'text-sky-700 dark:text-sky-300',
    ring: 'ring-2 ring-sky-500/60',
  },
  blue: {
    gradient: 'from-blue-500/[0.11] via-surface to-surface',
    border: 'border-blue-500/25',
    iconBox: 'bg-blue-600 text-white shadow-sm shadow-blue-500/30',
    value: 'text-blue-700 dark:text-blue-300',
    ring: 'ring-2 ring-blue-500/60',
  },
  teal: {
    gradient: 'from-teal-500/[0.11] via-surface to-surface',
    border: 'border-teal-500/25',
    iconBox: 'bg-teal-600 text-white shadow-sm shadow-teal-500/30',
    value: 'text-teal-700 dark:text-teal-300',
    ring: 'ring-2 ring-teal-500/60',
  },
  slate: {
    gradient: 'from-slate-500/[0.10] via-surface to-surface',
    border: 'border-slate-400/30',
    iconBox: 'bg-slate-600 text-white shadow-sm shadow-slate-500/30',
    value: 'text-slate-700 dark:text-slate-200',
    ring: 'ring-2 ring-slate-500/60',
  },
};

const GRID_COLS_CLASS = {
  2: 'grid-cols-1 sm:grid-cols-2',
  3: 'grid-cols-1 sm:grid-cols-3',
  4: 'grid-cols-2 lg:grid-cols-4',
  5: 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-5',
  6: 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-6',
  7: 'grid-cols-2 sm:grid-cols-4 lg:grid-cols-7',
  8: 'grid-cols-2 sm:grid-cols-4 lg:grid-cols-8',
};

export function ExecutiveKpiGrid({ cols, className = '', children, ...props }) {
  const colsClass = GRID_COLS_CLASS[cols] || 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-6';
  return (
    <div {...props} className={`grid ${colsClass} gap-2.5 ${className}`.trim()}>
      {children}
    </div>
  );
}

export function ExecutiveKpiCard({
  label,
  value,
  valueSuffix,
  sub,
  icon: Icon,
  iconNode,
  tone = 'indigo',
  onClick,
  active = false,
  disabled = false,
  compact = false,
  title,
  className = '',
  children,
  ...props
}) {
  const t = KPI_TONES[tone] || KPI_TONES.indigo;
  const isClickable = typeof onClick === 'function';
  const Tag = isClickable ? 'button' : 'div';
  const hasIcon = Boolean(Icon || iconNode);

  const hasCustomWidth = /(?:^|\s)(?:[a-z]+:)*w-/.test(className || '');
  const rootClass = [
    'text-left bg-gradient-to-br border border-solid rounded-2xl shadow-sm flex flex-col min-w-0 transition-all',
    hasCustomWidth ? '' : 'w-full',
    t.gradient,
    t.border,
    compact ? 'px-2.5 py-2 gap-1' : 'px-3 py-2.5 gap-1.5',
    active ? `${t.ring} shadow-md` : '',
    isClickable
      ? 'cursor-pointer hover:shadow-md hover:-translate-y-[1px] disabled:opacity-60 disabled:cursor-not-allowed disabled:hover:translate-y-0 disabled:hover:shadow-sm'
      : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <Tag
      {...props}
      type={isClickable ? 'button' : undefined}
      disabled={isClickable ? disabled : undefined}
      onClick={isClickable ? onClick : undefined}
      aria-pressed={isClickable && active ? true : undefined}
      title={title}
      className={rootClass}
    >
      <div className="flex items-center justify-between gap-2 min-w-0">
        <span className="text-[10px] font-bold uppercase tracking-wider text-muted truncate">
          {label}
        </span>
        {hasIcon && (
          <span
            className={`${compact ? 'w-6 h-6' : 'w-7 h-7'} rounded-full inline-flex items-center justify-center shrink-0 ${t.iconBox}`}
            aria-hidden="true"
          >
            {Icon ? <Icon size={compact ? 13 : 14} strokeWidth={2.2} /> : iconNode}
          </span>
        )}
      </div>

      <div
        className={`${compact ? 'text-lg' : 'text-xl'} font-black tabular-nums leading-none tracking-tight ${t.value}`}
      >
        {value}
        {valueSuffix !== undefined && valueSuffix !== null && valueSuffix !== '' && (
          <span className="text-xs font-bold text-muted ml-1">{valueSuffix}</span>
        )}
      </div>

      {sub !== undefined && sub !== null && sub !== '' && (
        <div className="text-[10.5px] font-medium text-muted truncate">{sub}</div>
      )}

      {children}
    </Tag>
  );
}

export default ExecutiveKpiCard;
