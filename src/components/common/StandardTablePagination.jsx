'use client';

import React, { useState, useEffect, useMemo } from 'react';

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
  hasMore = false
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

  return (
    <div
      className={`flex items-center flex-wrap border-0 border-t border-solid border-line bg-canvas text-muted [[data-crm-tables]_&]:px-2.5 [[data-crm-tables]_&]:py-1.5 [[data-crm-tables]_&]:gap-1.5 ${
        isMobile ? 'static flex-col justify-center px-3 py-2.5 text-[13px] gap-2' : 'justify-between px-4 py-2.5 text-[13px] gap-2.5'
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
