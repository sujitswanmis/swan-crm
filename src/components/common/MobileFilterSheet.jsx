'use client';

import React, { useEffect } from 'react';
import { RotateCcw, X } from 'lucide-react';

/**
 * MobileFilterSheet — reusable slide-up Bottom Sheet for mobile filters, date ranges & column controls.
 */
export default function MobileFilterSheet({
  open,
  onClose,
  title = 'Filters',
  onReset,
  onApply,
  resetLabel = 'Reset',
  applyLabel = 'Apply Filters',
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
      className="md:hidden fixed inset-0 z-[99980] flex flex-col justify-end bg-slate-950/55 backdrop-blur-xs"
      onClick={() => onClose?.()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        data-panel-dialog=""
        className="w-full max-w-full max-h-[85dvh] flex flex-col rounded-t-2xl border-0 border-t border-solid border-line bg-surface text-ink shadow-2xl overflow-hidden pb-[env(safe-area-inset-bottom,0px)]"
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
            aria-label="Close filters"
            className="w-8 h-8 rounded-lg border-0 bg-transparent text-muted hover:bg-raised hover:text-ink inline-flex items-center justify-center cursor-pointer"
          >
            <X size={17} aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto px-4 py-3 flex flex-col gap-3 text-[13.5px]">
          {children}
        </div>

        <div className="flex items-center gap-2 px-4 py-3 border-0 border-t border-solid border-line bg-canvas shrink-0">
          {typeof onReset === 'function' && (
            <button
              type="button"
              onClick={onReset}
              className="flex-1 h-10 px-3 rounded-xl border border-solid border-line-strong bg-surface text-ink text-[13.5px] font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer hover:bg-raised"
            >
              <RotateCcw size={14} aria-hidden="true" />
              {resetLabel}
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              onApply?.();
              onClose?.();
            }}
            className="flex-1 h-10 px-3 rounded-xl border-0 bg-accent text-white text-[13.5px] font-semibold inline-flex items-center justify-center cursor-pointer hover:bg-accent-hover"
          >
            {applyLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
