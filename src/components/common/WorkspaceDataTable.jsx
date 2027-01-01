'use client';

import React, { useState } from 'react';
import StandardTablePagination from './StandardTablePagination';
import { useCRMPageSize } from './CRMDesignSystem';
import { ColumnResizer, useTableColumnResize } from '@/utils/tableColumnResize';
import MobileTableView from './MobileTableView';
import styles from './WorkspaceDataTable.module.css';

// Modal panels can stop clicks before they reach the CRM shell. Only mark a
// data row in this table, without activating a checkbox or an embedded action.
function markModalRow(event) {
  const { target, currentTarget } = event;
  if (event.defaultPrevented || target.closest('button, a, input, select, textarea, label, summary, [role="button"], [contenteditable]')) return;
  const row = target.closest('tbody > tr');
  if (!row || row.closest('table') !== currentTarget || !row.cells.length || row.cells[0].colSpan > 1) return;
  currentTarget.querySelector(':scope > tbody > tr[data-crm-row-highlight]')?.removeAttribute('data-crm-row-highlight');
  row.setAttribute('data-crm-row-highlight', '');
}

// Keep the caller's tbody, row keys and controls intact. The parent owns filtering
// and pagination so a layout switch never changes which records are selected.
export default function WorkspaceDataTable({ id, label, columns, children, view, viewId = id, compact = false }) {
  const defaults = Object.fromEntries(columns.map(([key, , width]) => [key, width]));
  const minimums = Object.fromEntries(columns.map(([key, , width, min]) => [key, min ?? Math.min(90, width)]));
  const { colWidths, handleResizeStart, resetColWidth, resizingCol } = useTableColumnResize(id, defaults, minimums);
  const widths = columns.map(([key, , width]) => Math.max(minimums[key], Number(colWidths[key]) || width));
  const table = (
    <table aria-label={label} data-column-resize-managed="true" className={styles.table}
      onClick={compact ? markModalRow : undefined}
      style={{ minWidth: widths.reduce((sum, width) => sum + width, 0) }}>
      <thead>
        <tr>
          {columns.map(([key, title, , , align], index) => {
            const last = index === columns.length - 1;
            return (
              <th scope="col" key={key} style={{ width: last ? undefined : widths[index], minWidth: minimums[key], textAlign: align }}>
                {title}
                {!last && <ColumnResizer colKey={key} isResizing={resizingCol === key}
                  onResizeStart={handleResizeStart} onReset={resetColWidth} />}
              </th>
            );
          })}
        </tr>
      </thead>
      {children}
    </table>
  );

  return (
    <div className={styles.viewport} data-compact={compact || undefined} role="region" aria-label={label} tabIndex={0}>
      {view ? <MobileTableView id={viewId} view={view} hideToggle>{table}</MobileTableView> : table}
    </div>
  );
}

export function PagedWorkspaceDataTable({ rows, children, empty, ...props }) {
  const [requested, setPage] = useState(1);
  const [size, setSize] = useCRMPageSize(setPage);
  const page = Math.min(requested, Math.max(1, Math.ceil(rows.length / size)));
  const start = (page - 1) * size;
  return (
    <div className="min-w-0 max-md:overflow-visible overflow-hidden rounded-xl border border-solid border-line">
      <WorkspaceDataTable {...props}>
        <tbody>
          {rows.length ? rows.slice(start, start + size).map((row, index) => children(row, start + index)) : (
            <tr><td colSpan={props.columns.length} className="p-5 text-center text-muted">{empty}</td></tr>
          )}
        </tbody>
      </WorkspaceDataTable>
      <StandardTablePagination currentPage={page} totalRecords={rows.length} pageSize={size}
        onPageChange={setPage} onPageSizeChange={setSize} />
    </div>
  );
}
