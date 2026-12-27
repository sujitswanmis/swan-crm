'use client';

import React from 'react';
import { MoreVertical, Plus, Search, SlidersHorizontal, X } from 'lucide-react';

/**
 * MobileActionBar — single compact (< 48px) non-sticky top toolbar for screens < 768px.
 * Desktop layouts (md: and above) remain untouched.
 */
export default function MobileActionBar({
  searchValue = '',
  onSearchChange,
  searchPlaceholder = 'Search…',
  activeFilterCount = 0,
  onOpenFilters,
  primaryLabel = '',
  onPrimaryAction,
  primaryIcon: PrimaryIcon = Plus,
  primaryDisabled = false,
  onOpenMore,
  className = '',
  children,
}) {
  return (
    <div
      className={`md:hidden flex items-center gap-1.5 w-full min-w-0 max-h-[48px] ${className}`.trim()}
    >
      {typeof onSearchChange === 'function' && (
        <div className="relative flex-1 min-w-0 flex items-center">
          <Search
            size={15}
            aria-hidden="true"
            className="absolute left-2.5 text-muted pointer-events-none shrink-0"
          />
          <input
            type="search"
            value={searchValue}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder={searchPlaceholder}
            aria-label={searchPlaceholder}
            className="w-full h-9 pl-8 pr-7 rounded-lg border border-solid border-line bg-surface text-ink text-[13.5px] font-medium placeholder:text-muted outline-none focus:border-accent box-border"
          />
          {searchValue && (
            <button
              type="button"
              onClick={() => onSearchChange('')}
              aria-label="Clear search"
              className="absolute right-1.5 w-6 h-6 rounded-md border-0 bg-transparent text-muted hover:text-ink flex items-center justify-center cursor-pointer"
            >
              <X size={14} aria-hidden="true" />
            </button>
          )}
        </div>
      )}

      {typeof onOpenFilters === 'function' && (
        <button
          type="button"
          onClick={onOpenFilters}
          aria-label={activeFilterCount > 0 ? `Open filters (${activeFilterCount} active)` : 'Open filters'}
          className={`relative shrink-0 h-9 min-w-[36px] px-2 rounded-lg border border-solid inline-flex items-center justify-center cursor-pointer transition-colors ${
            activeFilterCount > 0
              ? 'border-accent bg-accent/10 text-accent'
              : 'border-line bg-surface text-ink hover:bg-raised'
          }`}
        >
          <SlidersHorizontal size={16} aria-hidden="true" />
          {activeFilterCount > 0 && (
            <span className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-accent text-white text-[11px] font-bold flex items-center justify-center tabular-nums leading-none">
              {activeFilterCount}
            </span>
          )}
        </button>
      )}

      {children}

      {typeof onPrimaryAction === 'function' && (
        <button
          type="button"
          onClick={onPrimaryAction}
          disabled={primaryDisabled}
          aria-label={primaryLabel || 'Add new'}
          className="shrink-0 h-9 px-2.5 rounded-lg border-0 bg-accent text-white text-[13px] font-semibold inline-flex items-center gap-1 cursor-pointer hover:bg-accent-hover disabled:opacity-55 disabled:cursor-not-allowed whitespace-nowrap"
        >
          <PrimaryIcon size={15} aria-hidden="true" />
          {primaryLabel && <span>{primaryLabel}</span>}
        </button>
      )}

      {typeof onOpenMore === 'function' && (
        <button
          type="button"
          onClick={onOpenMore}
          aria-label="More actions"
          className="shrink-0 h-9 w-9 rounded-lg border border-solid border-line bg-surface text-ink hover:bg-raised inline-flex items-center justify-center cursor-pointer"
        >
          <MoreVertical size={16} aria-hidden="true" />
        </button>
      )}
    </div>
  );
}
