'use client';

import React, { useState, useEffect, useMemo } from 'react';

function CompactPager({ currentPage, totalPages, startRecord, endRecord, totalRecords,
  pageSize, options, pageJump, onPageChange, onPageSizeChange, className, style }) {
  const [draft, setDraft] = useState(null);
  const [capacity, setCapacity] = useState(3);
  const pageStrip = React.useRef(null);
  const invalid = draft !== null && (Number(draft) < 1 || Number(draft) > totalPages);
  const arrow = 'inline-flex items-center justify-center w-8 min-h-10 shrink-0 border-0 bg-transparent text-accent rounded-full hover:bg-accent/10 disabled:opacity-30 disabled:cursor-default cursor-pointer motion-safe:active:scale-95';

  // Fit complete buttons in the space left by the range, size and jump controls.
  useEffect(() => {
    const strip = pageStrip.current;
    if (!strip) return;
    const measure = () => {
      const buttonWidth = Math.max(34, String(totalPages).length * 10 + 10);
      setCapacity(Math.max(1, Math.floor((strip.clientWidth + 4) / (buttonWidth + 4))));
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(strip);
    return () => observer.disconnect();
  }, [totalPages]);

  const count = Math.min(totalPages, capacity, 2 * Math.max(1, Math.floor(pageJump) || 3) + 1);
  const first = Math.max(1, Math.min(currentPage - Math.floor(count / 2), totalPages - count + 1));
  const changePage = value => {
    const next = Number(value);
    if (Number.isInteger(next) && next >= 1 && next <= totalPages && next !== currentPage) onPageChange?.(next);
  };
  return (
    <nav aria-label="Pagination" style={style}
      className={`@container sticky bottom-0 z-20 flex flex-wrap min-w-0 items-center gap-1 md:gap-3 px-1.5 md:px-3.5 py-1.5 md:py-2 pb-[max(0.375rem,env(safe-area-inset-bottom))] mt-2 rounded-2xl bg-surface md:bg-surface/95 md:backdrop-blur-md border border-solid border-line text-ink text-xs md:text-[13px] tabular-nums shadow-[0_-4px_16px_rgba(15,23,42,0.08)] ${className}`}>
      <span aria-live="polite" aria-atomic="true" className="max-w-[24%] @max-[430px]:w-14 md:max-w-none md:min-w-[112px] shrink-0 px-0.5 leading-tight [overflow-wrap:anywhere]">
        <strong className="text-accent font-extrabold">{startRecord.toLocaleString('en-IN')}–{endRecord.toLocaleString('en-IN')}</strong>{' '}<span className="text-muted">of {totalRecords.toLocaleString('en-IN')}</span>
        {totalPages > 1 && (
          <span aria-hidden="true" className="block h-[3px] mt-1.5 rounded-full bg-accent/15 overflow-hidden">
            <span className="block h-full rounded-full bg-accent" style={{ width: `${100 * currentPage / totalPages}%` }} />
          </span>
        )}
      </span>
      {onPageSizeChange && (
        <label className="relative inline-flex min-w-10 min-h-10 md:min-h-9 items-center justify-center gap-1 px-1.5 md:px-2.5 rounded-xl font-bold hover:bg-raised focus-within:ring-2 focus-within:ring-accent shrink-0">
          <span aria-hidden="true">{pageSize === 100000 ? 'All' : <>{pageSize} <span className="text-[11px] text-muted @max-[410px]:block leading-tight">rows</span></>}</span>
          <svg aria-hidden="true" width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.6"><path d="M2 4l4 4 4-4" /></svg>
          <select aria-label="Rows per page" className="absolute inset-0 h-full w-full opacity-0 cursor-pointer" value={pageSize} onChange={event => {
            onPageSizeChange(Number(event.target.value));
            onPageChange?.(1);
          }}>
            {options.map(size => <option key={size} value={size}>{size === 100000 ? 'All' : `${size} per page`}</option>)}
            {pageSize === 100000 && !options.includes(100000) && <option value={100000}>All</option>}
          </select>
        </label>
      )}
      {totalPages > 1 && (
        <>
          <div className="flex flex-1 min-w-[98px] md:max-w-[460px] md:mx-auto items-center rounded-full bg-accent/[0.07] ring-1 ring-inset ring-accent/10 py-0.5">
            <button type="button" className={arrow} aria-label="Previous page" disabled={currentPage <= 1}
              onClick={() => changePage(currentPage - 1)}>
              <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M10 3L5 8l5 5" /></svg>
            </button>
            <div ref={pageStrip} className="flex flex-1 min-w-0 items-center justify-center gap-1">
              {Array.from({ length: count }, (_, offset) => {
                const page = first + offset;
                return (
                  <button key={page} type="button" aria-label={`Page ${page}`}
                    aria-current={page === currentPage ? 'page' : undefined} onClick={() => changePage(page)}
                    className={`min-w-[34px] min-h-10 px-1 rounded-full border-0 text-sm cursor-pointer motion-safe:transition-colors ${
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
          </div>
          {draft === null ? (
            <button type="button" aria-label="Page jump" title={`Page ${currentPage} of ${totalPages}`}
              className="inline-flex min-h-10 flex-col items-center justify-center rounded-xl border-0 bg-accent/10 text-accent px-1.5 leading-tight cursor-pointer hover:bg-accent/15"
              onClick={() => setDraft(String(currentPage))}>
              <span className="text-[11px] font-semibold whitespace-nowrap">Page jump</span>
              <span className="text-xs font-bold">{currentPage} / {totalPages}</span>
            </button>
          ) : (
            <div className="flex items-center rounded-xl ring-1 ring-inset ring-accent"
              onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setDraft(null); }}>
              <input autoFocus aria-label="Jump to page" title={`Enter a page from 1 to ${totalPages}`}
                type="text" inputMode="numeric" enterKeyHint="go" value={draft} aria-invalid={invalid}
                className={`w-11 min-h-10 rounded-xl text-center text-base font-semibold border-0 p-0 bg-transparent ${invalid ? 'ring-1 ring-red-500 text-red-600' : 'text-accent'}`}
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
                className="min-h-10 min-w-9 px-1 rounded-r-xl border-0 bg-accent/10 text-accent hover:bg-accent/20 font-bold cursor-pointer disabled:opacity-40"
                onMouseDown={event => event.preventDefault()}
                onClick={() => { changePage(draft); setDraft(null); }}>
                Go
              </button>
            </div>
          )}
        </>
      )}
    </nav>
  );
}

/**
 * StandardTablePagination
 * Standard CRM Table Pagination Component (Lead Data Pattern)
 * 
 * Features:
 * - Reads settings from localStorage (`crmPageNavSettings`) synced with CRM Settings > Page Navigation
 * - Dynamically updates on `crm_page_nav_updated` and `crm_config_updated` window events
 * - Provides dynamic page sizes dropdown (e.g. Show 10, Show 15, Show 20, Show 50, Show 100, All)
 * - Record counter: "Showing X to Y of Z records"
 * - Previous & Next buttons
 * - Numbered page pills with dynamic pageNumberingJump (active page highlighted in accent color)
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
  compactMobile = true
}) {
  const [pageJump, setPageJump] = useState(() => {
    let jump = 3;
    if (typeof window !== 'undefined') {
      try {
        const settings = JSON.parse(localStorage.getItem('crmPageNavSettings') || '{}');
        if (settings.pageNumberingJump) jump = Number(settings.pageNumberingJump);
      } catch (e) {}
    }
    return jump;
  });

  const [availablePageSizes, setAvailablePageSizes] = useState(() => {
    let sizes = [3, 5, 10, 15, 20, 50, 100, 500, 1000];
    if (typeof window !== 'undefined') {
      try {
        const settings = JSON.parse(localStorage.getItem('crmPageNavSettings') || '{}');
        if (settings.availablePageSizes) {
          const parsed = settings.availablePageSizes.split(',').map(s => parseInt(s.trim(), 10)).filter(n => !isNaN(n));
          if (parsed.length > 0) sizes = parsed;
        }
      } catch (e) {}
    }
    return sizes;
  });

  const [isMobile, setIsMobile] = useState(false);

  useEffect(() => {
    const checkMobile = () => {
      setIsMobile(typeof window !== 'undefined' && window.innerWidth < 768);
    };
    checkMobile();
    window.addEventListener('resize', checkMobile);
    return () => window.removeEventListener('resize', checkMobile);
  }, []);

  // Listen to CRM page navigation settings updates
  useEffect(() => {
    const handleNavUpdate = () => {
      try {
        const cached = localStorage.getItem('crmPageNavSettings');
        if (cached) {
          const settings = JSON.parse(cached);
          if (settings.pageNumberingJump) {
            setPageJump(Number(settings.pageNumberingJump));
          }
          if (settings.availablePageSizes) {
            const parsed = settings.availablePageSizes.split(',').map(s => parseInt(s.trim(), 10)).filter(n => !isNaN(n));
            if (parsed.length > 0) setAvailablePageSizes(parsed);
          }
          if (settings.defaultPageSize !== undefined && onPageSizeChange) {
            const defSize = settings.defaultPageSize === 'All' ? 100000 : parseInt(settings.defaultPageSize, 10);
            if (defSize && defSize !== pageSize) {
              onPageSizeChange(defSize);
            }
          }
        }
      } catch (e) {}
    };

    handleNavUpdate();
    window.addEventListener('crm_page_nav_updated', handleNavUpdate);
    window.addEventListener('crm_config_updated', handleNavUpdate);
    return () => {
      window.removeEventListener('crm_page_nav_updated', handleNavUpdate);
      window.removeEventListener('crm_config_updated', handleNavUpdate);
    };
  }, []);

  const totalPages = Math.max(1, Math.ceil(totalRecords / (pageSize === 100000 ? (totalRecords || 1) : pageSize)));

  const startRecord = totalRecords === 0 ? 0 : (currentPage - 1) * pageSize + 1;
  const endRecord = Math.min(currentPage * pageSize, totalRecords);

  // Dropdown options
  const optionsList = useMemo(() => {
    const optionsSet = new Set(availablePageSizes.filter(size => !isMobile || size <= 100));
    if (pageSize !== 100000 && !isNaN(pageSize)) optionsSet.add(pageSize);
    const sorted = Array.from(optionsSet).sort((a, b) => a - b);
    if (!isMobile) sorted.push(100000); // 100000 represents 'All'
    return sorted;
  }, [availablePageSizes, isMobile, pageSize]);

  // Numbered pages calculation based on pageJump (Lead Data pattern)
  const pageNumbers = useMemo(() => {
    const pages = [];
    const effectivePageJump = isMobile ? 1 : pageJump;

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
  }, [currentPage, totalPages, isMobile, pageJump]);

  if (compactMobile) {
    return <CompactPager key={`${currentPage}-${pageSize}-${totalRecords}`} {...{ currentPage, totalPages, startRecord, endRecord, totalRecords, pageJump,
      pageSize, onPageChange, onPageSizeChange, className, style }} options={optionsList} />;
  }

  return (
    <div
      className={`flex items-center flex-wrap border-0 border-t border-solid border-line bg-canvas text-muted [[data-crm-tables]_&]:px-2.5 [[data-crm-tables]_&]:py-1.5 [[data-crm-tables]_&]:gap-1.5 ${
        isMobile ? 'sticky bottom-0 z-20 bg-canvas/95 backdrop-blur-md flex-col justify-center px-3 py-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))] text-[13px] gap-2 shadow-[0_-4px_16px_rgba(15,23,42,0.08)]' : 'justify-between px-4 py-2.5 text-[13px] gap-2.5'
      } ${className}`.trim()}
      style={style}
    >
      {/* Left: Record Range Summary & Page Size Selector */}
      <div className={`flex items-center flex-wrap ${isMobile ? 'w-full justify-between gap-2' : 'justify-start gap-3'}`}>
        <span className="tabular-nums">
          {isMobile ? (
            <><strong className="text-ink font-semibold">{startRecord}–{endRecord}</strong> of <strong className="text-ink font-semibold">{totalRecords}</strong></>
          ) : (
            <>Showing <strong className="text-ink font-semibold">{startRecord}</strong> to <strong className="text-ink font-semibold">{endRecord}</strong> of <strong className="text-ink font-semibold">{totalRecords}</strong> records</>
          )}
        </span>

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
                {size === 100000 ? 'All' : `Show ${size}`}
              </option>
            ))}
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
  );
}
