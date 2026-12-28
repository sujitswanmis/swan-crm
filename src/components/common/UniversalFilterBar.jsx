'use client';

import React, { useEffect, useRef, useState } from 'react';
import { MoreVertical, Plus, RotateCcw, Search, SlidersHorizontal, X } from 'lucide-react';
import MobileFilterSheet from './MobileFilterSheet';
import MobileMoreMenu from './MobileMoreMenu';

/**
 * Shared Tailwind v4 classes for consistent 36px (h-9) controls inside UniversalFilterBar.
 * Preflight is disabled in globals.css, so borders are always declared explicitly.
 */
export const UFB_SELECT_CLASS =
  'crm-saas-input h-9 px-2.5 rounded-lg border border-solid border-line bg-canvas text-ink text-[13px] outline-none focus:border-accent cursor-pointer box-border';

export const UFB_BTN_CLASS =
  'h-9 px-3 rounded-lg border border-solid border-line bg-surface hover:bg-raised text-ink text-[13px] font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 transition-colors';

function useIsMobileViewport() {
  const [isMobile, setIsMobile] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return undefined;
    const mq = window.matchMedia('(max-width: 767px)');
    const sync = () => setIsMobile(mq.matches);
    sync();
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', sync);
      return () => mq.removeEventListener('change', sync);
    }
    mq.addListener(sync);
    return () => mq.removeListener(sync);
  }, []);

  return isMobile;
}

/**
 * UniversalFilterBar — global standardized search, filter, reset, actions, view-toggle,
 * primary CTA, and optional quick-chips bar across desktop and mobile (< 768px).
 *
 * Slot order (Desktop):
 *   Far Left     → Search input (with clear × and optional `/` shortcut)
 *   Center-Left  → Primary inline filters → More Filters popover → Reset (when active)
 *   Far Right    → Secondary actions → Table|Tiles view toggle → Primary + Add CTA
 *
 * Mobile (< 768px):
 *   Compact single row: [Search] [Filters (N)] [Primary +] [⋮ More]
 *   Filters open in MobileFilterSheet; actions open in MobileMoreMenu.
 */
export default function UniversalFilterBar({
  searchValue = '',
  onSearchChange,
  searchPlaceholder = 'Search…',
  searchAriaLabel,
  enableShortcut = true,
  filters = null,
  moreFilters = null,
  moreFilterCount,
  activeFilterCount = 0,
  onReset,
  showResetAlways = false,
  resetLabel = 'Reset',
  actions = null,
  mobileMoreItems = null,
  viewToggle = null,
  primaryAction = null,
  chips = null,
  chipsClassName = '',
  chipsOverflowVisible = false,
  modals = null,
  variant = 'card',
  filterSheetTitle = 'Filters',
  moreMenuTitle = 'Actions',
  className = '',
  searchClassName = '',
}) {
  const isMobile = useIsMobileViewport();
  const [filterSheetOpen, setFilterSheetOpen] = useState(false);
  const [morePopoverOpen, setMorePopoverOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);

  const searchInputRef = useRef(null);
  const morePopoverRef = useRef(null);

  const hasSearch = typeof onSearchChange === 'function';
  const hasFilters = Boolean(filters) || Boolean(moreFilters);
  const hasReset = typeof onReset === 'function';
  const hasCustomMobileMore = Array.isArray(mobileMoreItems) && mobileMoreItems.length > 0;
  const hasMobileMore = hasCustomMobileMore || Boolean(actions);
  const resolvedMoreCount = moreFilterCount !== undefined ? moreFilterCount : activeFilterCount;
  const resolvedAriaLabel = searchAriaLabel || searchPlaceholder;

  // Global `/` keyboard shortcut focuses this bar's visible search input
  useEffect(() => {
    if (!enableShortcut || !hasSearch || typeof window === 'undefined') return undefined;
    const onKeyDown = (event) => {
      if (event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey) return;
      const target = event.target;
      if (target) {
        const tag = target.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable) return;
      }
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;
      const input = searchInputRef.current;
      if (!input || input.offsetParent === null) return;
      event.preventDefault();
      input.focus();
      input.select?.();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [enableShortcut, hasSearch]);

  // Close desktop "More Filters" popover on outside click / Escape
  useEffect(() => {
    if (!morePopoverOpen || typeof window === 'undefined') return undefined;
    const onPointerDown = (event) => {
      if (morePopoverRef.current && !morePopoverRef.current.contains(event.target)) {
        setMorePopoverOpen(false);
      }
    };
    const onKey = (event) => {
      if (event.key === 'Escape') setMorePopoverOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [morePopoverOpen]);

  const isPrimaryConfig =
    primaryAction && typeof primaryAction === 'object' && !React.isValidElement(primaryAction);

  const renderPrimaryDesktop = () => {
    if (!primaryAction) return null;
    if (!isPrimaryConfig) return primaryAction;
    const Icon = primaryAction.icon || Plus;
    return (
      <button
        type="button"
        onClick={primaryAction.onClick}
        disabled={primaryAction.disabled}
        title={primaryAction.title || primaryAction.label}
        className={`crm-saas-btn-primary h-9 px-3.5 rounded-lg border-0 ${
          primaryAction.className && /\bbg-/.test(primaryAction.className) ? '' : 'bg-accent hover:bg-accent-hover'
        } text-white text-[13px] font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 transition-colors disabled:opacity-55 disabled:cursor-not-allowed ${
          primaryAction.className || ''
        }`.replace(/\s+/g, ' ').trim()}
      >
        <Icon size={15} aria-hidden="true" />
        <span>{primaryAction.label}</span>
      </button>
    );
  };

  const renderPrimaryMobile = () => {
    if (!primaryAction) return null;
    if (!isPrimaryConfig) return primaryAction;
    const Icon = primaryAction.icon || Plus;
    const label = primaryAction.mobileLabel ?? primaryAction.label;
    return (
      <button
        type="button"
        onClick={primaryAction.onClick}
        disabled={primaryAction.disabled}
        aria-label={primaryAction.title || primaryAction.label || 'Add new'}
        className={`shrink-0 h-9 px-2.5 rounded-lg border-0 ${
          primaryAction.className && /\bbg-/.test(primaryAction.className) ? '' : 'bg-accent hover:bg-accent-hover'
        } text-white text-[13px] font-semibold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap disabled:opacity-55 disabled:cursor-not-allowed ${
          primaryAction.className || ''
        }`.replace(/\s+/g, ' ').trim()}
      >
        <Icon size={15} aria-hidden="true" />
        {label && <span>{label}</span>}
      </button>
    );
  };

  const rootClass =
    variant === 'embedded'
      ? `relative w-full min-w-0 ${className}`.trim()
      : `relative w-full min-w-0 crm-saas-card rounded-xl border border-solid border-line bg-surface mb-3 ${className}`.trim();

  return (
    <div data-universal-filter-bar="" className={rootClass}>
      {!isMobile ? (
        <div
          className={`flex flex-wrap items-center gap-2 px-3 py-2 ${
            variant === 'embedded' ? 'border-0 border-b border-solid border-line' : ''
          }`.trim()}
        >
          {/* Slot 1 (Far Left): Search */}
          {hasSearch && (
            <div
              className={`relative min-w-[200px] flex-1 sm:flex-[0_1_270px] lg:flex-[0_1_300px] ${searchClassName}`.trim()}
            >
              <Search
                size={14}
                aria-hidden="true"
                className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted pointer-events-none"
              />
              <input
                ref={searchInputRef}
                type="text"
                value={searchValue}
                onChange={(e) => onSearchChange(e.target.value)}
                placeholder={searchPlaceholder}
                aria-label={resolvedAriaLabel}
                className="crm-saas-input w-full h-9 pl-8 pr-8 rounded-lg border border-solid border-line bg-canvas text-ink text-[13px] placeholder:text-muted outline-none focus:border-accent box-border"
              />
              {searchValue ? (
                <button
                  type="button"
                  onClick={() => onSearchChange('')}
                  aria-label="Clear search"
                  title="Clear search"
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 w-6 h-6 rounded-md border-0 bg-transparent text-muted hover:text-ink hover:bg-raised inline-flex items-center justify-center cursor-pointer"
                >
                  <X size={13} aria-hidden="true" />
                </button>
              ) : (
                enableShortcut && (
                  <kbd
                    aria-hidden="true"
                    className="hidden lg:inline-flex items-center justify-center absolute right-2 top-1/2 -translate-y-1/2 px-1.5 py-0.5 text-[10px] font-bold text-muted bg-raised border border-solid border-line rounded pointer-events-none leading-none"
                  >
                    /
                  </kbd>
                )
              )}
            </div>
          )}

          {/* Slot 2 (Center-Left): Inline Filters + More Filters Popover + Reset */}
          {(hasFilters || hasReset) && (
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              {filters}

              {moreFilters && (
                <div ref={morePopoverRef} className="relative shrink-0">
                  <button
                    type="button"
                    aria-expanded={morePopoverOpen}
                    onClick={() => setMorePopoverOpen((prev) => !prev)}
                    className={`${UFB_BTN_CLASS} ${
                      resolvedMoreCount > 0 ? 'border-accent/50 bg-accent/10 text-accent' : ''
                    }`.trim()}
                  >
                    <SlidersHorizontal size={14} aria-hidden="true" />
                    <span>Filters</span>
                    {resolvedMoreCount > 0 && (
                      <span className="px-1.5 py-0.5 rounded-full bg-accent text-white text-[11px] font-bold leading-none tabular-nums">
                        {resolvedMoreCount}
                      </span>
                    )}
                  </button>

                  {morePopoverOpen && (
                    <div
                      role="region"
                      aria-label={filterSheetTitle}
                      className="crm-saas-card absolute left-0 top-[calc(100%+6px)] z-[99970] w-[min(320px,calc(100vw-24px))] rounded-xl border border-solid border-line bg-surface p-3 shadow-2xl flex flex-col gap-2.5 [&>*]:w-full [&_select]:w-full"
                    >
                      {moreFilters}
                    </div>
                  )}
                </div>
              )}

              {hasReset && (activeFilterCount > 0 || showResetAlways) && (
                <button
                  type="button"
                  onClick={onReset}
                  title="Reset all active filters"
                  className={`h-9 px-2.5 rounded-lg border border-solid text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
                    activeFilterCount > 0
                      ? 'bg-red-500/12 text-red-600 dark:text-red-400 border-red-500/35 hover:bg-red-500/20'
                      : 'bg-transparent text-muted border-line hover:bg-raised hover:text-ink'
                  }`}
                >
                  <RotateCcw size={13} aria-hidden="true" />
                  <span>{resetLabel}</span>
                  {activeFilterCount > 0 && <span className="tabular-nums">({activeFilterCount})</span>}
                </button>
              )}
            </div>
          )}

          {/* Slot 3 (Far Right): Secondary Actions + View Toggle + Primary CTA */}
          {(actions || viewToggle || primaryAction) && (
            <div className="flex flex-wrap items-center gap-2 md:ml-auto shrink-0">
              {actions}
              {viewToggle && <div className="hidden md:inline-flex shrink-0">{viewToggle}</div>}
              {renderPrimaryDesktop()}
            </div>
          )}
        </div>
      ) : (
        /* Mobile (< 768px): Single Compact Row */
        <>
          <div
            className={`flex items-center gap-1.5 w-full min-w-0 px-2.5 py-2 ${
              variant === 'embedded' ? 'border-0 border-b border-solid border-line' : ''
            }`.trim()}
          >
            {hasSearch && (
              <div className="relative flex-1 min-w-0 flex items-center">
                <Search
                  size={15}
                  aria-hidden="true"
                  className="absolute left-2.5 text-muted pointer-events-none shrink-0"
                />
                <input
                  ref={searchInputRef}
                  type="search"
                  value={searchValue}
                  onChange={(e) => onSearchChange(e.target.value)}
                  placeholder={searchPlaceholder}
                  aria-label={resolvedAriaLabel}
                  className="crm-saas-input w-full h-9 pl-8 pr-7 rounded-lg border border-solid border-line bg-canvas text-ink text-[13.5px] font-medium placeholder:text-muted outline-none focus:border-accent box-border"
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

            {hasFilters && (
              <button
                type="button"
                onClick={() => setFilterSheetOpen(true)}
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

            {renderPrimaryMobile()}

            {hasMobileMore && (
              <button
                type="button"
                onClick={() => setMoreOpen(true)}
                aria-label="More actions"
                className="shrink-0 h-9 w-9 rounded-lg border border-solid border-line bg-surface text-ink hover:bg-raised inline-flex items-center justify-center cursor-pointer"
              >
                <MoreVertical size={16} aria-hidden="true" />
              </button>
            )}
          </div>

          {hasFilters && (
            <MobileFilterSheet
              open={filterSheetOpen}
              onClose={() => setFilterSheetOpen(false)}
              title={filterSheetTitle}
              onReset={hasReset ? onReset : undefined}
            >
              <div className="flex flex-col gap-2.5 [&>*]:w-full [&_select]:w-full">
                {filters}
                {moreFilters}
              </div>
            </MobileFilterSheet>
          )}

          {hasMobileMore && (
            <MobileMoreMenu
              open={moreOpen}
              onClose={() => setMoreOpen(false)}
              title={moreMenuTitle}
              items={hasCustomMobileMore ? mobileMoreItems : []}
            >
              {!hasCustomMobileMore && actions ? (
                <div className="flex flex-col gap-2 p-2 [&>button]:w-full [&>button]:justify-start">
                  {actions}
                </div>
              ) : null}
            </MobileMoreMenu>
          )}
        </>
      )}

      {/* Row 2 (Optional): Quick / Stage Filter Chips */}
      {chips && (
        <div
          className={`${chipsOverflowVisible ? 'overflow-visible' : 'no-scrollbar overflow-x-auto'} ${chipsClassName}`.trim()}
        >
          {chips}
        </div>
      )}

      {/* Always-mounted modals / hidden inputs */}
      {modals}
    </div>
  );
}
