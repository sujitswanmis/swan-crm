'use client';

import React, { useMemo } from 'react';
import MobileTableView, { TableViewToggle, useTableViewPreference } from '@/components/common/MobileTableView';
import UniversalBranchSelect from '@/components/common/UniversalBranchSelect';
import StandardTablePagination from '@/components/common/StandardTablePagination';
import { formatBranchStandard } from '@/utils/branchAccess';
import { ColumnResizer, useTableColumnResize } from '@/utils/tableColumnResize';
import { STICKY_TH_BASE_STYLE, useComplianceTablePagination } from './useComplianceTableState';
import styles from './ComplianceAssets.module.css';

export function useComplianceView(name) {
  const id = `compliance-${name}`;
  const [view, setView] = useTableViewPreference(id);
  return {
    props: { id, view, hideToggle: true },
    toggle: <TableViewToggle view={view} onChange={setView} style={{ marginLeft: 'auto' }} />,
  };
}

export { MobileTableView };

export function branchLabel(value, branches) {
  const match = branches?.find(b => [b.name, b.branch_name, b.branch_code, b.custom_code].includes(value));
  const label = formatBranchStandard(match || value, branches);
  return /[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}/i.test(label) ? 'Branch unavailable' : label;
}

export function ComplianceBranch({ branches, value, onChange }) {
  if (!branches?.length) return <span>{branchLabel(value, branches) || 'No branches configured'}</span>;
  const code = b => b.custom_code || b.legacy_code || b.branch_code;
  const selected = branches.find(b => [b.name, b.branch_name, code(b), b.branch_code].includes(value));
  return <UniversalBranchSelect branches={branches} value={selected ? code(selected) : value}
    onChange={next => {
      const branch = branches.find(b => code(b) === next);
      if (branch) onChange(branch.branch_name || branch.name);
    }} required />;
}

// Compact detail lists (SIM mapping and spreadsheet validation) use the same controls as registers.
export function DetailGrid({ name, title, rows, columns }) {
  const layout = useComplianceView(name);
  const pagination = useComplianceTablePagination(rows, name);
  const [defaults, minimum] = useMemo(() => [
    Object.fromEntries(columns.map(c => [c.key, c.width || 160])),
    Object.fromEntries(columns.map(c => [c.key, 72])),
  ], [columns]);
  const resize = useTableColumnResize(`crm_comp_${name}_widths`, defaults, minimum);
  return <>
    <div className={styles.toolbar}><strong>{title}</strong>{layout.toggle}</div>
    <div style={{ maxHeight: '42vh', overflow: 'auto' }}>
      <MobileTableView {...layout.props}>
        <table data-column-resize-managed="true" style={{ width: '100%', tableLayout: 'fixed', minWidth: Object.values(resize.colWidths).reduce((a,b) => a + b, 0) }}>
          <thead><tr>{columns.map((c, idx) => {
            const isLast = idx === columns.length - 1;
            return (
              <th key={c.key} style={{ ...STICKY_TH_BASE_STYLE, padding: 8, ...(isLast ? {} : { width: resize.colWidths[c.key] }) }}>
                {c.header}
                {!isLast && (
                  <ColumnResizer colKey={c.key} isResizing={resize.resizingCol === c.key}
                    onResizeStart={resize.handleResizeStart} onReset={resize.resetColWidth} />
                )}
              </th>
            );
          })}</tr></thead>
          <tbody>{pagination.visibleRows.map((row, index) => <tr key={row.id || index}>
            {columns.map(c => <td key={c.key} style={{ padding: 8 }}>{c.render ? c.render(row) : String(row[c.key] ?? '—')}</td>)}
          </tr>)}</tbody>
        </table>
      </MobileTableView>
    </div>
    <StandardTablePagination {...pagination} />
  </>;
}
