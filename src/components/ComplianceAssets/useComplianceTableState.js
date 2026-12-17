'use client';

import { useEffect, useCallback, useMemo, useRef, useState } from 'react';

export function readDefaultCompliancePageSize(fallback = 25) {
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = JSON.parse(localStorage.getItem('crmPageNavSettings') || '{}')?.defaultPageSize;
    if (raw === 'All') return 100000;
    const size = Number(raw);
    if (Number.isFinite(size) && size > 0) return size;
  } catch {}
  return fallback;
}

/**
 * Shared Config-Master-synced table pagination state for Compliance & Assets tables.
 * Uses `{ filterKey, value }` tuple state so changing filters/tabs resets page to 1 without extra effects.
 */
export function useComplianceTablePagination(rows = [], filterKey = '', defaultFallback = 25) {
  const [page, setPage] = useState({ filterKey, value: 1 });
  const [pageSize, setPageSize] = useState(() => readDefaultCompliancePageSize(defaultFallback));
  const filterKeyRef = useRef(filterKey);

  useEffect(() => {
    filterKeyRef.current = filterKey;
  }, [filterKey]);

  useEffect(() => {
    const refresh = () => {
      setPageSize(readDefaultCompliancePageSize(defaultFallback));
      setPage({ filterKey: filterKeyRef.current, value: 1 });
    };
    window.addEventListener('crm_page_nav_updated', refresh);
    window.addEventListener('crm_config_updated', refresh);
    return () => {
      window.removeEventListener('crm_page_nav_updated', refresh);
      window.removeEventListener('crm_config_updated', refresh);
    };
  }, [defaultFallback]);

  const totalRecords = Array.isArray(rows) ? rows.length : 0;
  const effectiveSize = pageSize === 100000 ? Math.max(1, totalRecords || 1) : Math.max(1, Number(pageSize) || 25);
  const totalPages = Math.max(1, Math.ceil(totalRecords / effectiveSize));
  const currentPage = Math.min(page.filterKey === filterKey ? page.value : 1, totalPages);

  const visibleRows = useMemo(() => {
    if (!Array.isArray(rows) || rows.length === 0) return [];
    if (pageSize === 100000) return rows;
    const start = (currentPage - 1) * pageSize;
    return rows.slice(start, start + pageSize);
  }, [rows, currentPage, pageSize]);

  const onPageChange = useCallback(
    (nextPage) => setPage({ filterKey, value: Math.max(1, Number(nextPage) || 1) }),
    [filterKey]
  );

  const onPageSizeChange = useCallback(
    (nextSize) => {
      const parsed = nextSize === 'All' ? 100000 : Number(nextSize);
      setPageSize(Number.isFinite(parsed) && parsed > 0 ? parsed : defaultFallback);
      setPage({ filterKey, value: 1 });
    },
    [filterKey, defaultFallback]
  );

  return {
    currentPage,
    pageSize,
    totalRecords,
    visibleRows,
    onPageChange,
    onPageSizeChange,
  };
}

export const STICKY_TH_BASE_STYLE = {
  position: 'sticky',
  top: 0,
  zIndex: 10,
  backgroundColor: 'var(--bg-surface, var(--spc-view-bg, #f8fafc))',
  boxShadow: 'inset 0 -1px 0 var(--border-light, #e2e8f0)',
  userSelect: 'none',
};
