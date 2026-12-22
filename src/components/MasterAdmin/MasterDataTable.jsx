'use client';

import React, { useState } from 'react';
import MobileTableView, { TableViewToggle, useTableViewPreference } from '@/components/common/MobileTableView';
import StandardTablePagination from '@/components/common/StandardTablePagination';
import { ColumnResizer, useTableColumnResize } from '@/utils/tableColumnResize';
import styles from './MasterSystem.module.css';

function defaultPageSize() {
  try {
    const value = JSON.parse(localStorage.getItem('crmPageNavSettings') || '{}').defaultPageSize;
    if (value === 'All') return 100000;
    if (Number.isInteger(Number(value)) && Number(value) > 0) return Number(value);
  } catch { /* Use the CRM default when browser storage is unavailable. */ }
  return 25;
}

// Each Master System grid supplies a single header row and its filtered body.
// Keep the original controls, cell content and row actions in the calling panel.
export default function MasterDataTable({
  id, children, storageKey, columnKeys, view, hideToggle = false,
  tiles = true, maxHeight, minWidths = [], widths = [], label = 'Records',
}) {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(defaultPageSize);
  const [preferredView, changeView] = useTableViewPreference(id);
  const layout = tiles ? view ?? preferredView : 'table';
  const table = React.Children.only(children);
  const sections = React.Children.toArray(table.props.children);
  const head = sections.find(section => section.type === 'thead');
  const headerRow = React.Children.only(head.props.children);
  const headers = React.Children.toArray(headerRow.props.children);
  const columns = headers.map((cell, index) => {
    const width = cell.props.style?.width;
    const pixels = typeof width === 'number' || /^\d+px$/.test(width) ? parseInt(width, 10) : 0;
    const initial = widths[index] || pixels || 168;
    return {
      key: columnKeys?.[index] ?? String(index),
      initial,
      min: minWidths[index] || Math.min(initial, 100),
    };
  });
  const resize = useTableColumnResize(
    storageKey ?? 'master-columns:' + id,
    Object.fromEntries(columns.map(c => [c.key, c.initial])),
    Object.fromEntries(columns.map(c => [c.key, c.min]))
  );
  const sizes = columns.map(({ key, initial, min }, index) =>
    index === columns.length - 1 ? initial : Math.max(min, Number(resize.colWidths[key]) || initial)
  );
  const body = sections.find(section => section.type === 'tbody');
  const rows = React.Children.toArray(body.props.children);
  const empty = rows.length === 1 && React.Children.toArray(rows[0].props.children)
    .some(cell => Number(cell.props?.colSpan) > 1);
  const total = empty ? 0 : rows.length;
  const currentPage = Math.min(page, Math.max(1, Math.ceil(total / pageSize)));
  const start = (currentPage - 1) * pageSize;
  const visibleRows = total ? rows.slice(start, start + pageSize) : rows;
  const renderedHeaders = headers.map((cell, index) => {
    const { key, min } = columns[index];
    const last = index === columns.length - 1;
    const style = {
      ...cell.props.style, position: 'sticky', top: 0, zIndex: 10,
      backgroundColor: cell.props.style?.backgroundColor || 'var(--bg-surface)',
      boxShadow: 'inset 0 -1px 0 var(--border-light)',
      width: last ? undefined : sizes[index], minWidth: last ? sizes[index] : min,
    };
    return React.cloneElement(cell, { key, scope: 'col', style }, cell.props.children,
      !last && <ColumnResizer colKey={key} isResizing={resize.resizingCol === key}
        onResizeStart={resize.handleResizeStart} onReset={resize.resetColWidth} />
    );
  });
  const grid = React.cloneElement(table, {
    'data-column-resize-managed': 'true',
    'aria-label': table.props['aria-label'] || label,
    style: { ...table.props.style, width: '100%', minWidth: sizes.reduce((a, b) => a + b, 0),
      tableLayout: 'fixed', borderCollapse: 'collapse' },
  }, sections.map(section => {
    if (section === head) return React.cloneElement(head, {
      style: { ...head.props.style, position: 'sticky', top: 0, zIndex: 10 },
    }, React.cloneElement(headerRow, {}, renderedHeaders));
    if (section === body) return React.cloneElement(body, {}, visibleRows);
    return section;
  }));

  return (
    <div className="w-full min-w-0">
      {tiles && !hideToggle && view == null && (
        <div className="flex items-center justify-between gap-3 flex-wrap mb-3">
          <span className="text-xs text-muted font-medium">{label} · {total}</span>
          <TableViewToggle view={layout} onChange={changeView} />
        </div>
      )}
      <div className={styles.viewport} style={{ maxHeight }} data-column-resize-managed="true"
        role="region" aria-label={label} tabIndex={0}>
        {tiles ? <MobileTableView id={id} view={layout} hideToggle>{grid}</MobileTableView> : grid}
      </div>
      <StandardTablePagination currentPage={currentPage} totalRecords={total} pageSize={pageSize}
        onPageChange={setPage} onPageSizeChange={size => { setPageSize(size); setPage(1); }} />
    </div>
  );
}
