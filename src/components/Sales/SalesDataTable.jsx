'use client';

import { useState } from 'react';
import { ColumnResizer, useTableColumnResize } from '@/utils/tableColumnResize';
import StandardTablePagination from '@/components/common/StandardTablePagination';
import styles from './SalesWorkspace.module.css';

export function initialPageSize() {
  try {
    const size = JSON.parse(localStorage.getItem('crmPageNavSettings') || '{}').defaultPageSize;
    if (size === 'All') return 100000;
    if (Number.isInteger(Number(size)) && Number(size) > 0) return Number(size);
  } catch {
    // Storage may be unavailable during server rendering or in private browsing.
  }
  return 25;
}

// Only rendered columns count. Hidden columns can still have saved widths.
export function tableWidth(columns, widths) {
  return columns.reduce((sum, [key]) => sum + widths[key], 0);
}

export function SalesTableHead({ columns, resize, minimums = {}, renderLabel }) {
  return (
    <thead>
      <tr>
        {columns.map(([key, label], index) => {
          const last = index === columns.length - 1;
          return (
            <th key={key} scope="col" style={{
              width: last ? undefined : resize.colWidths[key],
              minWidth: minimums[key] ?? 70
            }}>
              {renderLabel ? renderLabel(key, label) : label}
              {!last && (
                <ColumnResizer
                  colKey={key}
                  isResizing={resize.resizingCol === key}
                  onResizeStart={resize.handleResizeStart}
                  onReset={resize.resetColWidth}
                />
              )}
            </th>
          );
        })}
      </tr>
    </thead>
  );
}

// Read-only detail lists in the bulk registration audit.
export default function SalesDataTable({ columns, rows, storageKey, children }) {
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(initialPageSize);
  const defaults = Object.fromEntries(columns.map(([key, , width]) => [key, width]));
  const resize = useTableColumnResize(storageKey, defaults);
  const start = (page - 1) * size;
  return (
    <div className="min-w-0">
      <div className={styles.viewport} style={{ maxHeight: 300 }}>
        <table data-column-resize-managed="true" style={{
          tableLayout: 'fixed', width: '100%', minWidth: tableWidth(columns, resize.colWidths), borderCollapse: 'collapse'
        }}>
          <SalesTableHead columns={columns} resize={resize} />
          <tbody>{rows.slice(start, start + size).map((row, index) => children(row, start + index))}</tbody>
        </table>
      </div>
      <StandardTablePagination
        currentPage={page}
        totalRecords={rows.length}
        pageSize={size}
        onPageChange={setPage}
        onPageSizeChange={value => { setSize(value); setPage(1); }}
      />
    </div>
  );
}
