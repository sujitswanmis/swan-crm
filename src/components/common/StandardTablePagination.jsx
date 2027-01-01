'use client';

import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  ALL_PAGE_SIZE,
  buildPageSizeOptions,
  computePageItems,
  estimatePageButtonWidth,
  getViewportDevice,
  normalizePageNavSettings,
  readStoredPageNavSettings,
  resolvePageNavForDevice,
} from '@/utils/pageNavigationConfig';

/**
 * Keeps a single visible pagination bar docked flush to the bottom edge of `.page-content`
 * even when a table has fewer rows than the viewport (e.g. 1, 5, or 10 rows).
 * Uses an in-flow spacer + native `sticky bottom-0` (zero scroll listeners, zero overlap).
 */
function useBottomDockGap(spacerRef, pagerRef, enabled) {
  const [dockGap, setDockGap] = useState(0);
  const appliedGapRef = useRef(0);

  useEffect(() => {
    if (!enabled || typeof window === 'undefined') {
      if (appliedGapRef.current !== 0) {
        appliedGapRef.current = 0;
        setDockGap(0);
      }
      return undefined;
    }

    let rafId = null;

    const resetGap = () => {
      if (appliedGapRef.current !== 0) {
        appliedGapRef.current = 0;
        setDockGap(0);
      }
    };

    const measure = () => {
      rafId = null;
      const el = pagerRef.current;
      const spacer = spacerRef.current;
      if (!el || !spacer || !el.isConnected || !spacer.isConnected) return;
      if (el.offsetParent === null) return; // Hidden keep-alive tab
      if (el.closest('[role="dialog"], .crm-saas-modal, .modal-content')) {
        resetGap();
        return;
      }

      const scrollRoot = el.closest('.page-content');
      if (!scrollRoot) {
        resetGap();
        return;
      }

      const scope = el.closest('[data-heading-source]') || scrollRoot;
      const visiblePagers = Array.from(scope.querySelectorAll('[data-crm-pager="true"]'))
        .filter(node => node.offsetParent !== null);
      if (visiblePagers.length !== 1 || visiblePagers[0] !== el) {
        resetGap();
        return;
      }

      // Measure using the un-sticky spacer element so results are invariant to
      // `position: sticky` clamping, `scrollTop`, and `KeepAliveTab`'s `h-full`.
      const rootRect = scrollRoot.getBoundingClientRect();
      const spacerRect = spacer.getBoundingClientRect();
      const padBottom = Number.parseFloat(window.getComputedStyle(scrollRoot).paddingBottom) || 0;
      const marginTop = Number.parseFloat(window.getComputedStyle(el).marginTop) || 0;

      const naturalTop = spacerRect.top + scrollRoot.scrollTop;
      const naturalBottom = naturalTop + marginTop + el.offsetHeight;
      const rootTargetBottom = rootRect.top + scrollRoot.clientHeight - padBottom - 2;
      const nextGap = Math.max(0, Math.floor(rootTargetBottom - naturalBottom));

      if (Math.abs(nextGap - appliedGapRef.current) >= 1) {
        appliedGapRef.current = nextGap;
        setDockGap(nextGap);
      }
    };

    const schedule = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(measure);
    };

    schedule();

    const el = pagerRef.current;
    const scrollRoot = el?.closest?.('.page-content') || null;
    const scope = el?.closest?.('[data-heading-source]') || scrollRoot;

    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(schedule) : null;
    if (ro) {
      if (scrollRoot) ro.observe(scrollRoot);
      if (scope && scope !== scrollRoot) ro.observe(scope);
      if (scope?.firstElementChild) ro.observe(scope.firstElementChild);
      if (el?.parentElement && el.parentElement !== scope && el.parentElement !== scrollRoot) {
        ro.observe(el.parentElement);
      }
    }

    const io = typeof IntersectionObserver !== 'undefined' && el
      ? new IntersectionObserver(() => schedule())
      : null;
    if (io && el) io.observe(el);

    const mo = typeof MutationObserver !== 'undefined' && scope
      ? new MutationObserver(schedule)
      : null;
    if (mo && scope) mo.observe(scope, { childList: true });

    window.addEventListener('resize', schedule);
    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      ro?.disconnect();
      io?.disconnect();
      mo?.disconnect();
      window.removeEventListener('resize', schedule);
    };
  }, [spacerRef, pagerRef, enabled]);

  return dockGap;
}

function CompactPager({ currentPage, totalPages, startRecord, endRecord, totalRecords,
  pageSize, options, pageJump, onPageChange, onPageSizeChange, className, style,
  showRecordRange = true, showPageJumpInput = true, stickyBottom = true,
  showFirstLast = false, paginationStyle = 'window', mobileTwoRowLayout = true,
  onLayoutReport = null, pagerRef = null }) {
  const [draft, setDraft] = useState(null);
  const [capacity, setCapacity] = useState(5);
  const pageStrip = useRef(null);
  const lastReportRef = useRef('');
  const invalid = draft !== null && (Number(draft) < 1 || Number(draft) > totalPages);
  const arrow = 'inline-flex items-center justify-center w-8 min-h-9 sm:min-h-10 shrink-0 border-0 bg-transparent text-accent rounded-full hover:bg-accent/10 disabled:opacity-30 disabled:cursor-default cursor-pointer motion-safe:active:scale-95';
  const miniArrow = 'inline-flex items-center justify-center w-7 min-h-9 sm:min-h-10 shrink-0 border-0 bg-transparent text-accent rounded-full hover:bg-accent/10 disabled:opacity-30 disabled:cursor-default cursor-pointer motion-safe:active:scale-95';

  // Estimate width from actual widest visible page number (prevents 5-digit reservation on pages 1-9)
  useEffect(() => {
    const strip = pageStrip.current;
    if (!strip) return;
    const measure = () => {
      const buttonWidth = estimatePageButtonWidth({ currentPage, totalPages, pageJump, paginationStyle });
      setCapacity(Math.max(1, Math.floor((strip.clientWidth + 4) / (buttonWidth + 4))));
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(strip);
    return () => observer.disconnect();
  }, [currentPage, totalPages, pageJump, paginationStyle, showRecordRange, showPageJumpInput, showFirstLast, mobileTwoRowLayout]);

  const layout = useMemo(
    () => computePageItems({ currentPage, totalPages, pageJump, capacity, paginationStyle }),
    [currentPage, totalPages, pageJump, capacity, paginationStyle]
  );

  useEffect(() => {
    if (!onLayoutReport || totalPages <= 1) return;
    const key = `${layout.visiblePageCount}-${layout.configuredPageCount}-${layout.autoFitted}-${capacity}`;
    if (lastReportRef.current === key) return;
    lastReportRef.current = key;
    onLayoutReport({
      visiblePageCount: layout.visiblePageCount,
      configuredPageCount: layout.configuredPageCount,
      autoFitted: layout.autoFitted,
      capacity,
    });
  }, [onLayoutReport, layout, capacity, totalPages]);

  const changePage = value => {
    const next = Number(value);
    if (Number.isInteger(next) && next >= 1 && next <= totalPages && next !== currentPage) onPageChange?.(next);
  };
  const positionClass = stickyBottom
    ? 'sticky bottom-0 z-20 shadow-[0_-4px_16px_rgba(15,23,42,0.08)]'
    : 'relative shadow-xs';
  const twoRow = mobileTwoRowLayout && totalPages > 1;
  return (
    <nav ref={pagerRef} data-crm-pager="true" aria-label="Pagination" style={style}
      className={`@container ${positionClass} flex flex-wrap min-w-0 items-center gap-x-2 gap-y-1.5 md:gap-3 px-2 md:px-3.5 py-1.5 md:py-2 pb-[max(0.375rem,env(safe-area-inset-bottom))] mt-2 rounded-2xl bg-surface md:bg-surface/95 md:backdrop-blur-md border border-solid border-line text-ink text-xs md:text-[13px] tabular-nums ${className}`}>
      {showRecordRange && (
        <span aria-live="polite" aria-atomic="true"
          className={`${twoRow ? '@max-[500px]:order-1 @max-[500px]:max-w-none' : 'max-w-[24%] @max-[430px]:w-14'} md:max-w-none md:min-w-[112px] shrink-0 px-0.5 leading-tight whitespace-nowrap`}>
          <strong className="text-accent font-extrabold">{startRecord.toLocaleString('en-IN')}–{endRecord.toLocaleString('en-IN')}</strong>{' '}<span className="text-muted">of {totalRecords.toLocaleString('en-IN')}</span>
          {totalPages > 1 && (
            <span aria-hidden="true" className="block h-[3px] mt-1 rounded-full bg-accent/15 overflow-hidden">
              <span className="block h-full rounded-full bg-accent" style={{ width: `${100 * currentPage / totalPages}%` }} />
            </span>
          )}
        </span>
      )}
      {onPageSizeChange && (
        <label className={`${twoRow ? '@max-[500px]:order-2 @max-[500px]:ml-auto' : ''} relative inline-flex min-w-10 min-h-9 md:min-h-9 items-center justify-center gap-1 px-2 md:px-2.5 rounded-xl font-bold hover:bg-raised focus-within:ring-2 focus-within:ring-accent shrink-0 whitespace-nowrap`}>
          <span aria-hidden="true" className="whitespace-nowrap">
            {pageSize === ALL_PAGE_SIZE ? 'All' : <>{pageSize} <span className="text-[11px] text-muted font-semibold">rows</span></>}
          </span>
          <svg aria-hidden="true" width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.6"><path d="M2 4l4 4 4-4" /></svg>
          <select aria-label="Rows per page" className="absolute inset-0 h-full w-full opacity-0 cursor-pointer" value={pageSize} onChange={event => {
            onPageSizeChange(Number(event.target.value));
            onPageChange?.(1);
          }}>
            {options.map(size => <option key={size} value={size}>{size === ALL_PAGE_SIZE ? 'All' : `${size} per page`}</option>)}
            {pageSize === ALL_PAGE_SIZE && !options.includes(ALL_PAGE_SIZE) && <option value={ALL_PAGE_SIZE}>All</option>}
          </select>
        </label>
      )}
      {totalPages > 1 && (
        <>
          <div className={`${twoRow ? '@max-[500px]:order-4 @max-[500px]:basis-full @max-[500px]:w-full' : ''} flex flex-1 min-w-[98px] md:mx-auto items-center rounded-full bg-accent/[0.07] ring-1 ring-inset ring-accent/10 py-0.5`}>
            {showFirstLast && totalPages > 2 && (
              <button type="button" className={miniArrow} aria-label="First page" title="First page" disabled={currentPage <= 1}
                onClick={() => changePage(1)}>
                <svg aria-hidden="true" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M11 3L6 8l5 5M5 3v10" /></svg>
              </button>
            )}
            <button type="button" className={arrow} aria-label="Previous page" disabled={currentPage <= 1}
              onClick={() => changePage(currentPage - 1)}>
              <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M10 3L5 8l5 5" /></svg>
            </button>
            <div ref={pageStrip} className="flex flex-1 min-w-0 items-center justify-center gap-1">
              {layout.items.map(item => {
                if (item.type === 'ellipsis') {
                  return (
                    <span key={item.key} aria-hidden="true" className="min-w-[16px] px-0.5 text-center text-xs font-bold text-muted select-none">
                      …
                    </span>
                  );
                }
                const page = item.page;
                return (
                  <button key={page} type="button" aria-label={`Page ${page}`}
                    aria-current={page === currentPage ? 'page' : undefined} onClick={() => changePage(page)}
                    className={`min-w-[34px] min-h-9 sm:min-h-10 px-1.5 rounded-full border-0 text-sm cursor-pointer whitespace-nowrap motion-safe:transition-colors ${
                      page === currentPage
                        ? 'bg-accent bg-linear-to-br from-white/15 via-transparent to-black/15 text-[var(--crm-theme-on-accent,#fff)] font-extrabold shadow-md shadow-accent/30 ring-2 ring-surface'
                        : 'bg-transparent text-ink font-semibold hover:bg-surface hover:text-accent'
                    }`}>
                    {page}
                  </button>
                );
              })}
            </div>
            <button type="button" className={arrow} aria-label="Next page" disabled={currentPage >= totalPages}
              onClick={() => changePage(currentPage + 1)}>
              <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M6 3l5 5-5 5" /></svg>
            </button>
            {showFirstLast && totalPages > 2 && (
              <button type="button" className={miniArrow} aria-label="Last page" title={`Last page (${totalPages})`} disabled={currentPage >= totalPages}
                onClick={() => changePage(totalPages)}>
                <svg aria-hidden="true" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M5 3l5 5-5 5M11 3v10" /></svg>
              </button>
            )}
          </div>
          {showPageJumpInput && (draft === null ? (
            <button type="button" aria-label="Page jump" title={`Page ${currentPage} of ${totalPages}`}
              className={`${twoRow ? '@max-[500px]:order-3' : ''} inline-flex min-h-9 sm:min-h-10 flex-col items-center justify-center rounded-xl border-0 bg-accent/10 text-accent px-2 leading-tight cursor-pointer hover:bg-accent/15 shrink-0`}
              onClick={() => setDraft(String(currentPage))}>
              <span className="text-[11px] font-semibold whitespace-nowrap">Page jump</span>
              <span className="text-xs font-bold whitespace-nowrap">{currentPage} / {totalPages}</span>
            </button>
          ) : (
            <div className={`${twoRow ? '@max-[500px]:order-3' : ''} flex items-center rounded-xl ring-1 ring-inset ring-accent shrink-0`}
              onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setDraft(null); }}>
              <input autoFocus aria-label="Jump to page" title={`Enter a page from 1 to ${totalPages}`}
                type="text" inputMode="numeric" enterKeyHint="go" value={draft} aria-invalid={invalid}
                className={`w-11 min-h-9 sm:min-h-10 rounded-xl text-center text-base font-semibold border-0 p-0 bg-transparent ${invalid ? 'ring-1 ring-red-500 text-red-600' : 'text-accent'}`}
                onFocus={event => event.target.select()}
                onChange={event => {
                  if (/^\d*$/.test(event.target.value)) setDraft(event.target.value);
                }}
                onKeyDown={event => {
                  if (event.key === 'Enter' || event.key === 'Escape') {
                    event.preventDefault();
                    if (event.key === 'Enter') {
                      if (invalid) return;
                      changePage(draft);
                    }
                    setDraft(null);
                  }
                }} />
              <span className="px-1 font-medium whitespace-nowrap text-muted @max-[430px]:hidden">/ {totalPages}</span>
              <button type="button" aria-label="Go to page" disabled={invalid}
                className="min-h-9 sm:min-h-10 min-w-9 px-1 rounded-r-xl border-0 bg-accent/10 text-accent hover:bg-accent/20 font-bold cursor-pointer disabled:opacity-40"
                onMouseDown={event => event.preventDefault()}
                onClick={() => { changePage(draft); setDraft(null); }}>
                Go
              </button>
            </div>
          ))}
        </>
      )}
    </nav>
  );
}

/**
 * StandardTablePagination
 * Standard CRM Table Pagination Component (PC / Tablet / Mobile aware)
 *
 * Features:
 * - Reads per-device settings (`pc`, `tablet`, `mobile`) from `localStorage.crmPageNavSettings`
 * - Backwards-compatible with legacy flat `{ pageNumberingJump, defaultPageSize, availablePageSizes }`
 * - Live updates on `crm_page_nav_updated`, `crm_config_updated`, and cross-tab `storage` events
 * - Preserves manual dropdown selection when unrelated `crm_config_updated` events fire
 * - Optional `configOverride` prop enables live WYSIWYG preview without storage side effects
 */
export default function StandardTablePagination({
  currentPage = 1,
  totalRecords = 0,
  pageSize = 25,
  onPageChange,
  onPageSizeChange,
  style = {},
  className = '',
  hasMore = false,
  compactMobile = true,
  configOverride = null,
  onLayoutReport = null,
}) {
  const [device, setDevice] = useState('pc');
  const [navSettings, setNavSettings] = useState(() => normalizePageNavSettings(null));
  const spacerRef = useRef(null);
  const pagerRef = useRef(null);
  const lastConfigDefaultRef = useRef(null);
  const onPageSizeChangeRef = useRef(onPageSizeChange);
  const pageSizeRef = useRef(pageSize);

  useEffect(() => {
    onPageSizeChangeRef.current = onPageSizeChange;
  }, [onPageSizeChange]);

  useEffect(() => {
    pageSizeRef.current = pageSize;
  }, [pageSize]);

  // Track viewport device breakpoint (`pc` >=1024, `tablet` 768-1023, `mobile` <768)
  useEffect(() => {
    if (configOverride || typeof window === 'undefined') return undefined;
    const syncDevice = () => setDevice(getViewportDevice());
    syncDevice();

    if (typeof window.matchMedia !== 'function') {
      window.addEventListener('resize', syncDevice);
      return () => window.removeEventListener('resize', syncDevice);
    }

    const mqMobile = window.matchMedia('(max-width: 767px)');
    const mqTablet = window.matchMedia('(max-width: 1023px)');
    const add = (mq, fn) => (mq.addEventListener ? mq.addEventListener('change', fn) : mq.addListener(fn));
    const rem = (mq, fn) => (mq.removeEventListener ? mq.removeEventListener('change', fn) : mq.removeListener(fn));
    add(mqMobile, syncDevice);
    add(mqTablet, syncDevice);
    return () => {
      rem(mqMobile, syncDevice);
      rem(mqTablet, syncDevice);
    };
  }, [configOverride]);

  // Load & subscribe to CRM page navigation settings (current tab + cross-tab storage)
  useEffect(() => {
    if (configOverride || typeof window === 'undefined') return undefined;

    const applySettings = (reason) => {
      const { hasStored, settings } = readStoredPageNavSettings();
      const activeDevice = getViewportDevice();
      const resolved = resolvePageNavForDevice(settings, activeDevice);
      setDevice(activeDevice);
      setNavSettings(settings);

      const nextDefault = resolved.defaultPageSizeNumber;
      const isInitialMount = lastConfigDefaultRef.current === null;
      const ruleChanged = !isInitialMount && nextDefault !== lastConfigDefaultRef.current;

      if (isInitialMount) {
        lastConfigDefaultRef.current = nextDefault;
        // Preserve existing behavior for legacy tables with hardcoded initial useState(20/25/50)
        if (hasStored && onPageSizeChangeRef.current && nextDefault !== pageSizeRef.current) {
          onPageSizeChangeRef.current(nextDefault);
        }
        return;
      }

      if (ruleChanged && (reason === 'nav_event' || reason === 'storage')) {
        lastConfigDefaultRef.current = nextDefault;
        if (onPageSizeChangeRef.current && nextDefault !== pageSizeRef.current) {
          onPageSizeChangeRef.current(nextDefault);
        }
      } else if (ruleChanged && reason === 'config_event') {
        lastConfigDefaultRef.current = nextDefault;
      }
    };

    applySettings('mount');

    const onNavEvent = () => applySettings('nav_event');
    const onConfigEvent = () => applySettings('config_event');
    const onStorage = (event) => {
      if (event.key === 'crmPageNavSettings' || event.key === 'crm_config') {
        applySettings('storage');
      }
    };

    window.addEventListener('crm_page_nav_updated', onNavEvent);
    window.addEventListener('crm_config_updated', onConfigEvent);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener('crm_page_nav_updated', onNavEvent);
      window.removeEventListener('crm_config_updated', onConfigEvent);
      window.removeEventListener('storage', onStorage);
    };
  }, [configOverride]);

  const resolvedConfig = useMemo(() => {
    if (configOverride) {
      const deviceKey = configOverride.device || device;
      const normalized = configOverride.devices
        ? normalizePageNavSettings(configOverride)
        : normalizePageNavSettings({ devices: { [deviceKey]: configOverride } });
      return resolvePageNavForDevice(normalized, deviceKey);
    }
    return resolvePageNavForDevice(navSettings, device);
  }, [configOverride, navSettings, device]);

  const isMobile = resolvedConfig.device === 'mobile';
  const totalPages = Math.max(1, Math.ceil(totalRecords / (pageSize === ALL_PAGE_SIZE ? (totalRecords || 1) : pageSize)));

  const startRecord = totalRecords === 0 ? 0 : (currentPage - 1) * pageSize + 1;
  const endRecord = Math.min(currentPage * pageSize, totalRecords);

  const optionsList = useMemo(
    () => buildPageSizeOptions(resolvedConfig.availablePageSizesArray, {
      allowAllOption: resolvedConfig.allowAllOption,
      currentPageSize: pageSize,
    }),
    [resolvedConfig.availablePageSizesArray, resolvedConfig.allowAllOption, pageSize]
  );

  // Legacy numbered pages calculation (used only when compactMobile={false})
  const pageNumbers = useMemo(() => {
    const pages = [];
    const effectivePageJump = resolvedConfig.pageJump;

    let startPage = Math.max(1, currentPage - effectivePageJump);
    let endPage = Math.min(totalPages, currentPage + effectivePageJump);

    if (currentPage <= effectivePageJump + 1) {
      endPage = Math.min(effectivePageJump * 2 + 1, totalPages);
    }
    if (currentPage >= totalPages - effectivePageJump) {
      startPage = Math.max(1, totalPages - effectivePageJump * 2);
    }

    for (let i = startPage; i <= endPage; i++) {
      pages.push(i);
    }
    return pages;
  }, [currentPage, totalPages, resolvedConfig.pageJump]);

  const dockGap = useBottomDockGap(spacerRef, pagerRef, Boolean(resolvedConfig.stickyBottom && !configOverride));

  if (compactMobile) {
    return (
      <>
        <div
          ref={spacerRef}
          aria-hidden="true"
          data-crm-pager-spacer="true"
          style={{ height: dockGap > 0 ? `${dockGap}px` : 0, flexShrink: 0, pointerEvents: 'none' }}
        />
        <CompactPager
          key={`${currentPage}-${pageSize}-${totalRecords}`}
          currentPage={currentPage}
          totalPages={totalPages}
          startRecord={startRecord}
          endRecord={endRecord}
          totalRecords={totalRecords}
          pageJump={resolvedConfig.pageJump}
          pageSize={pageSize}
          onPageChange={onPageChange}
          onPageSizeChange={onPageSizeChange}
          className={className}
          style={style}
          options={optionsList}
          showRecordRange={resolvedConfig.showRecordRange}
          showPageJumpInput={resolvedConfig.showPageJumpInput}
          stickyBottom={resolvedConfig.stickyBottom}
          showFirstLast={resolvedConfig.showFirstLast}
          paginationStyle={resolvedConfig.paginationStyle}
          mobileTwoRowLayout={resolvedConfig.mobileTwoRowLayout}
          onLayoutReport={onLayoutReport}
          pagerRef={pagerRef}
        />
      </>
    );
  }

  return (
    <>
      <div
        ref={spacerRef}
        aria-hidden="true"
        data-crm-pager-spacer="true"
        style={{ height: dockGap > 0 ? `${dockGap}px` : 0, flexShrink: 0, pointerEvents: 'none' }}
      />
      <div
        ref={pagerRef}
        data-crm-pager="true"
        className={`flex items-center flex-wrap border-0 border-t border-solid border-line bg-canvas text-muted [[data-crm-tables]_&]:px-2.5 [[data-crm-tables]_&]:py-1.5 [[data-crm-tables]_&]:gap-1.5 ${
        isMobile
          ? `${resolvedConfig.stickyBottom ? 'sticky bottom-0 z-20 bg-canvas/95 backdrop-blur-md shadow-[0_-4px_16px_rgba(15,23,42,0.08)]' : 'relative'} flex-col justify-center px-3 py-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))] text-[13px] gap-2`
          : `${resolvedConfig.stickyBottom ? 'sticky bottom-0 z-20 bg-canvas/95 backdrop-blur-md shadow-[0_-4px_16px_rgba(15,23,42,0.08)]' : 'relative'} justify-between px-4 py-2.5 text-[13px] gap-2.5`
      } ${className}`.trim()}
      style={style}
    >
      {/* Left: Record Range Summary & Page Size Selector */}
      <div className={`flex items-center flex-wrap ${isMobile ? 'w-full justify-between gap-2' : 'justify-start gap-3'}`}>
        {resolvedConfig.showRecordRange && (
          <span className="tabular-nums">
            {isMobile ? (
              <><strong className="text-ink font-semibold">{startRecord.toLocaleString('en-IN')}–{endRecord.toLocaleString('en-IN')}</strong> of <strong className="text-ink font-semibold">{totalRecords.toLocaleString('en-IN')}</strong></>
            ) : (
              <>Showing <strong className="text-ink font-semibold">{startRecord.toLocaleString('en-IN')}</strong> to <strong className="text-ink font-semibold">{endRecord.toLocaleString('en-IN')}</strong> of <strong className="text-ink font-semibold">{totalRecords.toLocaleString('en-IN')}</strong> records</>
            )}
          </span>
        )}

        {onPageSizeChange && (
          <select
            value={pageSize}
            onChange={e => {
              const newSize = Number(e.target.value);
              onPageSizeChange(newSize);
              if (onPageChange) onPageChange(1);
            }}
            className={`crm-saas-input border border-solid border-line-strong bg-surface text-ink rounded-lg cursor-pointer font-medium outline-none focus:border-accent ${
              isMobile ? 'px-2 py-1 min-h-[34px] text-xs' : 'px-2.5 py-1 text-[12.5px]'
            }`}
          >
            {optionsList.map(size => (
              <option key={size} value={size}>
                {size === ALL_PAGE_SIZE ? 'All' : `Show ${size}`}
              </option>
            ))}
            {pageSize === ALL_PAGE_SIZE && !optionsList.includes(ALL_PAGE_SIZE) && (
              <option value={ALL_PAGE_SIZE}>All</option>
            )}
          </select>
        )}
      </div>

      {/* Right: Previous, Numbered Page Pills, and Next Buttons */}
      <div className="flex items-center justify-center gap-1.5 flex-wrap">
        <button
          type="button"
          onClick={() => onPageChange && onPageChange(Math.max(1, currentPage - 1))}
          disabled={currentPage <= 1}
          className={`crm-saas-btn-secondary border border-solid border-line rounded-lg text-[12.5px] font-semibold transition-colors ${
            isMobile ? 'px-2.5 py-1.5 min-h-[34px]' : 'px-3 py-1'
          } ${currentPage <= 1 ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer hover:bg-raised'}`}
        >
          {isMobile ? 'Prev' : 'Previous'}
        </button>

        <div className="flex items-center gap-1 flex-wrap">
          {pageNumbers.map(i => {
            const isActive = currentPage === i;
            return (
              <button
                key={i}
                type="button"
                onClick={() => onPageChange && onPageChange(i)}
                className={`rounded-lg border border-solid text-[12.5px] tabular-nums cursor-pointer transition-colors ${
                  isMobile ? 'px-2.5 py-1.5 min-w-[34px] min-h-[34px]' : 'px-2.5 py-1 min-w-[30px]'
                } ${
                  isActive
                    ? 'border-accent bg-accent text-white font-bold shadow-xs'
                    : 'border-line bg-surface text-ink font-medium hover:bg-raised hover:border-line-strong'
                }`}
              >
                {i}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => onPageChange && onPageChange(Math.min(totalPages, currentPage + 1))}
          disabled={currentPage >= totalPages}
          className={`crm-saas-btn-secondary border border-solid border-line rounded-lg text-[12.5px] font-semibold transition-colors ${
            isMobile ? 'px-2.5 py-1.5 min-h-[34px]' : 'px-3 py-1'
          } ${currentPage >= totalPages ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer hover:bg-raised'}`}
        >
          Next
        </button>
      </div>
      </div>
    </>
  );
}
