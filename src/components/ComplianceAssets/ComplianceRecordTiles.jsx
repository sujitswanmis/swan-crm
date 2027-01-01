'use client';

import React, { useMemo } from 'react';
import StandardView, { getTileRows, TableViewToggle, useTableViewPreference } from '@/components/common/MobileTableView';
import { ChevronDown, MoreHorizontal, X } from 'lucide-react';
import UniversalBranchSelect from '@/components/common/UniversalBranchSelect';
import StandardTablePagination from '@/components/common/StandardTablePagination';
import { formatBranchStandard } from '@/utils/branchAccess';
import { ColumnResizer, useTableColumnResize } from '@/utils/tableColumnResize';
import { STICKY_TH_BASE_STYLE, useComplianceTablePagination } from './useComplianceTableState';
import styles from './ComplianceAssets.module.css';

export function useComplianceView(name) {
  const id = `compliance-${name}`;
  const [view, setView, mobile] = useTableViewPreference(id);
  return {
    compact: mobile && view === 'tiles',
    props: { id, view, hideToggle: true },
    toggle: <TableViewToggle view={view} onChange={setView} />,
  };
}

// The table already contains the permission-filtered controls and formatted details.
// Reuse those elements so mobile never has its own write paths.
function rowButtons(children) {
  return React.Children.toArray(children).flatMap(child => {
    if (child.type === React.Fragment) return rowButtons(child.props.children);
    return child.type === 'button' ? [child] : [];
  });
}

function RecordActions({ title, buttons }) {
  const dialog = React.useRef(null);
  const primary = buttons.filter(b => b.props['data-primary']);
  const more = buttons.filter(b => !b.props['data-primary']);
  return (
    <div className={styles.recordActions}>
      {primary}
      {more.length > 0 && (
        <>
          <button type="button" data-flat="true" aria-haspopup="dialog" aria-label={`More actions for ${title}`}
            onClick={() => dialog.current.showModal()}>
            <MoreHorizontal size={18} aria-hidden /> More
          </button>
          <dialog ref={dialog} className={styles.moreDialog} aria-label={`Actions for ${title}`}
            onClick={event => { if (event.target === event.currentTarget) dialog.current.close(); }}>
            <div>
              <header>
                <strong>{title}</strong>
                <button type="button" data-flat="true" aria-label="Close actions" onClick={() => dialog.current.close()}>
                  <X size={18} aria-hidden />
                </button>
              </header>
              {more.map(button => {
                const { title: label, onClick, children, ...props } = button.props;
                return (
                  <button {...props} key={label} data-flat="true" className={styles.moreAction}
                    onClick={event => { dialog.current.close(); onClick(event); }}>
                    {children}<span>{label}</span>
                  </button>
                );
              })}
            </div>
          </dialog>
        </>
      )}
    </div>
  );
}

function RecordCard({ summary, cells }) {
  const [expanded, setExpanded] = React.useState(false);
  const { title, subtitle, meta, value } = summary;
  const badge = cells.find(c => c.props['data-card-status'])?.props.children;
  const buttons = rowButtons(cells.find(c => c.props['data-card-actions'])?.props.children);
  const fields = cells.filter(c => c.props['data-detail']);
  return (
    <li className={styles.record}>
      <button type="button" data-flat="true" className={styles.recordSummary}
        aria-expanded={expanded} onClick={() => setExpanded(open => !open)}>
        <span className={styles.headline}>
          <strong>{title}</strong>
          {badge}
          <ChevronDown size={16} aria-hidden />
        </span>
        {subtitle && <span className={styles.subtitle}>{subtitle}</span>}
        <span className={styles.recordMeta}>
          <span>{meta}</span>
          {value && <strong>{value}</strong>}
        </span>
      </button>
      {expanded && (
        <div className={styles.recordBody}>
          <dl>
            {fields.map(({ props }) => (
              <div key={props['data-detail']} data-wide={props['data-wide']}>
                <dt>{props['data-detail']}</dt>
                <dd>{props.children}</dd>
              </div>
            ))}
          </dl>
          {buttons.length > 0 && <RecordActions title={title} buttons={buttons} />}
        </div>
      )}
    </li>
  );
}

export function MobileTableView({ cards, children, ...props }) {
  const rows = cards?.length ? getTileRows(children) : null;
  if (!rows || rows.length !== cards.length) return <StandardView {...props}>{children}</StandardView>;
  return (
    <ul className={styles.records} data-table-view-id={props.id}>
      {rows.map(({ row, cells }, index) => (
        <RecordCard key={row.key} summary={cards[index]} cells={cells} />
      ))}
    </ul>
  );
}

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
  return (
    <div className="rounded-2xl border border-solid border-[var(--spc-view-border,#e2e8f0)] bg-[var(--spc-view-surface,#fff)] overflow-hidden shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
      <div className={styles.toolbar}>
        <strong className="text-[13px] font-bold text-[var(--spc-view-text,#0f172a)]">{title}</strong>
        {layout.toggle}
      </div>
      <div className="max-h-[42vh] overflow-auto">
        <MobileTableView {...layout.props}>
          <table data-column-resize-managed="true" className="w-full table-fixed border-collapse text-xs" style={{ minWidth: Object.values(resize.colWidths).reduce((a,b) => a + b, 0) }}>
            <thead><tr className="bg-[var(--spc-view-raised,#f8fafc)] text-left text-[11px] font-semibold uppercase tracking-wider text-[var(--spc-view-muted,#64748b)]">{columns.map((c, idx) => {
              const isLast = idx === columns.length - 1;
              return (
                <th key={c.key} className="px-3 py-2.5" style={{ ...STICKY_TH_BASE_STYLE, ...(isLast ? {} : { width: resize.colWidths[c.key] }) }}>
                  {c.header}
                  {!isLast && (
                    <ColumnResizer colKey={c.key} isResizing={resize.resizingCol === c.key}
                      onResizeStart={resize.handleResizeStart} onReset={resize.resetColWidth} />
                  )}
                </th>
              );
            })}</tr></thead>
            <tbody>{pagination.visibleRows.map((row, index) => <tr key={row.id || index} className="border-0 border-b border-solid border-[var(--spc-view-border,#f1f5f9)] hover:bg-[var(--spc-view-info-bg,#f8fafc)] transition-colors">
              {columns.map(c => <td key={c.key} className="px-3 py-2.5 text-[var(--spc-view-text,#0f172a)]">{c.render ? c.render(row) : String(row[c.key] ?? '—')}</td>)}
            </tr>)}</tbody>
          </table>
        </MobileTableView>
      </div>
      <div className="border-0 border-t border-solid border-[var(--spc-view-border,#e2e8f0)] px-3 py-1.5">
        <StandardTablePagination {...pagination} />
      </div>
    </div>
  );
}
