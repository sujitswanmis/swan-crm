'use client';

import React, { useEffect } from 'react';
import { X } from 'lucide-react';

/**
 * MobileMoreMenu — reusable bottom sheet holding secondary controls (Import, Export, Refresh, Settings, Columns).
 */
export default function MobileMoreMenu({
  open,
  onClose,
  title = 'More Actions',
  items = [],
  children,
}) {
  useEffect(() => {
    if (!open || typeof window === 'undefined') return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="md:hidden fixed inset-0 z-[99985] flex flex-col justify-end bg-slate-950/55 backdrop-blur-xs"
      onClick={() => onClose?.()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        data-panel-dialog=""
        className="w-full max-w-full max-h-[75dvh] flex flex-col rounded-t-2xl border-0 border-t border-solid border-line bg-surface text-ink shadow-2xl overflow-hidden pb-[env(safe-area-inset-bottom,0px)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex justify-center pt-2 pb-1 shrink-0" aria-hidden="true">
          <span className="w-10 h-1 rounded-full bg-line-strong" />
        </div>

        <div className="flex items-center justify-between gap-2 px-4 py-2 border-0 border-b border-solid border-line shrink-0">
          <h3 className="m-0 text-[15px] font-bold text-ink">{title}</h3>
          <button
            type="button"
            onClick={() => onClose?.()}
            aria-label="Close actions menu"
            className="w-8 h-8 rounded-lg border-0 bg-transparent text-muted hover:bg-raised hover:text-ink inline-flex items-center justify-center cursor-pointer"
          >
            <X size={17} aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto p-2 flex flex-col gap-1">
          {items.filter(Boolean).map((item, idx) => {
            const Icon = item.icon;
            return (
              <button
                key={item.key || item.label || idx}
                type="button"
                disabled={item.disabled}
                onClick={() => {
                  onClose?.();
                  item.onClick?.();
                }}
                className={`w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border-0 inline-flex items-center gap-3 text-left text-[14px] font-semibold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed transition-colors ${
                  item.danger
                    ? 'bg-transparent text-rose-600 dark:text-rose-400 hover:bg-rose-500/10'
                    : 'bg-transparent text-ink hover:bg-raised'
                }`}
              >
                {Icon && <Icon size={18} className={item.danger ? 'shrink-0' : 'shrink-0 text-accent'} aria-hidden="true" />}
                <span className="flex-1 min-w-0 truncate">{item.label}</span>
                {item.badge != null && (
                  <span className="shrink-0 px-2 py-0.5 rounded-full bg-raised border border-solid border-line text-[12px] font-bold text-muted tabular-nums">
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
          {children}
        </div>
      </div>
    </div>
  );
}
