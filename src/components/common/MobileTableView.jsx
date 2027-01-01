'use client';

import React, { useState, useSyncExternalStore } from 'react';
import { Table, LayoutGrid } from 'lucide-react';
import ErrorBoundary from '@/components/ErrorBoundary';
import { isMobileLeadDevice } from '@/utils/leadPerformance';
import { readTableView, writeTableView } from '@/utils/tableViewPreferences';
import styles from './MobileTableView.module.css';

// Existing view IDs opt in only to the phone card presentation.
const mobileCardViews = new Set([
  'AiAdmin/AiAdminModule-1', 'AiAssistant/AiAssistantModule-1',
  'AiCallCenter/AiCallCenterModule-1', 'AiCallCenter/AiCallCenterModule-2',
  'AnalyticsDashboard-1', 'AnalyticsDashboard-2', 'AnalyticsDashboard-3',
  'AnalyticsDashboard-4', 'AnalyticsDashboard-5', 'AnalyticsDashboard-6',
  'AnalyticsDashboard-7', 'AnalyticsDashboard-8', 'AnalyticsDashboard-9',
  'Attendance/AttendanceModule-1', 'Attendance/AttendanceModule-2', 'Attendance/AttendanceModule-3',
  'Attendance/AttendanceModule-4', 'Attendance/AttendanceModule-5', 'Attendance/AttendanceModule-6',
  'Attendance/AttendanceModule-GeofenceMaster', 'Attendance/AttendanceModule-LeavePoliciesMaster',
  'Attendance/AttendanceModule-ShiftsMaster', 'hod_leave_applications_table', 'my_leave_applications_table',
  'team_leave_balances_roster', 'team_leave_history_audit',
  'CallCenter/CallAdminModule-1', 'CallCenter/CallAdminModule-2', 'CallCenter/CallAdminModule-3',
  'CallCenter/CallCenterModule-1',
  'Checklist/ChecklistModule-1', 'Checklist/ChecklistModule-2',
  'Checklist/ChecklistModule-3', 'Checklist/ChecklistModule-4',
  'ClientRegistration-drafts',
  'ClientReport-1', 'Delegation/DelegationTaskModule-1', 'Delegation/DelegationTaskModule-2',
  'EmailConfig-Automations-1', 'EmailConfig/EmailConfigModule-1',
  'LeadDashboard-1', 'LeadDashboard-2', 'LeadDashboard-3', 'LeadDashboard-4', 'LeadDashboard-5',
  'Location/LocationManagementModule-1', 'Location/LocationManagementModule-2',
  'Location/LocationManagementModule-3', 'Location/LocationManagementModule-4',
  'Party/PartyMasterDashboard-1', 'Party/PartyMasterDashboard-2', 'Party/PartyMasterModule-1',
  'Party/PartyMasterModule-2', 'Party/PartyMasterModule-3', 'Party/StageDataTable-1',
  'PublicUserManagement-1', 'Recruiter/RecruiterDashboard-1', 'Recruiter/RecruiterDashboard-2',
  'SaaS/pricing', 'SaaS/tenants', 'SaaS/billing', 'SaaS/requests', 'SaaS/trials-radar',
  'SaaS/trials-audit', 'SaaS/usage-quotas', 'SaaS/module-matrix', 'SaaS/invoice-v2',
  'SaaS/history', 'SaaS/impersonation',
  'SalesTargets-dashboard', 'SalesTargets-locations', 'SalesTargets-assignments', 'SalesTargets-targets',
  'Settings/ActiveSessionsConfig-1', 'Settings/ActiveSessionsConfig-2',
  'Settings/ActiveSessionsConfig-3', 'Settings/ActiveSessionsConfig-4', 'Settings/AuditLogsConfig-1',
  'Settings/SystemStatusHealth-1', 'Settings/SystemStatusHealth-PageFormsDoctor',
  'Settings/SystemStatusHealth-SchemaDoctor', 'Settings/SystemStatusHealth-SubmitLogsTable',
  'Settings/SystemStatusHealth-ToolsDoctor', 'settings_tenant_billing_view',
  'TeamManagement-1', 'UserManagement/tabs/PublicUsersTab-1', 'UserManagement/tabs/UserManageTab-1',
  'active_sessions_tab_view', 'audit_logs_tab_view',
  'WhatsappOfficial-1', 'WhatsappUnofficial/InstanceManagement-1',
  'WhatsappUnofficial/UserAuthorization-1', 'Workplace/LocationTerritoryModule-1',
]);

function subscribeViewport(callback) {
  window.addEventListener('resize', callback);
  return () => window.removeEventListener('resize', callback);
}

function subscribePreference(callback) {
  window.addEventListener('storage', callback);
  window.addEventListener('crm-table-view-change', callback);
  return () => {
    window.removeEventListener('storage', callback);
    window.removeEventListener('crm-table-view-change', callback);
  };
}

export function useTableViewPreference(id, { desktopKey } = {}) {
  const mobile = useSyncExternalStore(subscribeViewport, isMobileLeadDevice, () => false);
  const stored = useSyncExternalStore(subscribePreference, () => {
    try { return readTableView(id, mobile, window.localStorage, desktopKey); }
    catch (_error) { return mobile ? 'tiles' : 'table'; }
  }, () => 'table');
  const [override, setOverride] = useState(null);
  const identity = `${id}:${mobile}`;
  const view = override?.identity === identity ? override.value : stored;
  const setView = value => {
    if (!['table', 'tiles'].includes(value)) return;
    setOverride({ identity, value });
    try {
      writeTableView(id, mobile, value, window.localStorage, desktopKey);
      window.dispatchEvent(new Event('crm-table-view-change'));
    } catch (_error) {}
  };
  return [view, setView, mobile];
}

export function TableViewToggle({ view, onChange, style }) {
  return (
    <div
      role="group"
      aria-label="Data view"
      className="crm-saas-pill-track hidden md:inline-flex ml-auto select-none shrink-0"
      style={style}
    >
      {[['table', 'Table', Table], ['tiles', 'Tiles', LayoutGrid]].map(([mode, label, Icon]) => (
        <button
          type="button"
          key={mode}
          title={`${label} View`}
          aria-label={`${label} view`}
          aria-pressed={view === mode}
          onClick={() => onChange(mode)}
          className={`inline-flex items-center justify-center gap-1 border-0 rounded-lg px-2 py-1 text-xs sm:px-2.5 sm:py-1.5 sm:text-[13px] font-semibold cursor-pointer leading-tight whitespace-nowrap transition-all ${
            view === mode
              ? 'bg-surface text-ink shadow-xs'
              : 'bg-transparent text-muted hover:text-ink'
          }`}
        >
          <Icon size={15} aria-hidden="true" />
          <span>{label}</span>
        </button>
      ))}
    </div>
  );
}

function childNodes(children) {
  return React.Children.toArray(children).flatMap(child => React.isValidElement(child) && child.type === React.Fragment
    ? childNodes(child.props.children) : [child]);
}

function elementsOfType(children, type) {
  const result = [];
  for (const child of childNodes(children)) {
    if (!React.isValidElement(child)) continue;
    const tag = typeof child.type === 'string' ? child.type : child.props.node?.tagName;
    if (tag === type) result.push(child);
    else if (tag && !['table', 'td', 'th'].includes(tag)) result.push(...elementsOfType(child.props.children, type));
  }
  return result;
}

// Keep the original React cell contents and handlers. No DOM copying, hidden
// second table, new requests, or permission/action implementations are needed.
export function getTileRows(table) {
  if (!React.isValidElement(table) || table.type !== 'table') return null;
  const header = elementsOfType(table.props.children, 'thead')[0];
  const headerRows = header ? elementsOfType(header.props.children, 'tr') : [];
  const labels = headerRows.length ? childNodes(headerRows.at(-1).props.children)
    .filter(cell => React.isValidElement(cell) && ['th', 'td'].includes(typeof cell.type === 'string' ? cell.type : cell.props.node?.tagName)) : [];
  const sections = elementsOfType(table.props.children, 'tbody');
  const rows = sections.length ? sections.flatMap(section => elementsOfType(section.props.children, 'tr'))
    : elementsOfType(table.props.children, 'tr').filter(row => !headerRows.includes(row));
  // Custom row components cannot be safely invoked outside React. Preserve
  // their original table rather than dropping rows/actions.
  if (sections.some(section => childNodes(section.props.children).some(child =>
    React.isValidElement(child) && typeof child.type !== 'string' && child.type !== React.Fragment && !child.props.node?.tagName))) return null;
  if (!rows.length) return null;
  return rows.map(row => ({ row, cells: childNodes(row.props.children).filter(cell => React.isValidElement(cell) &&
    ['td', 'th'].includes(typeof cell.type === 'string' ? cell.type : cell.props.node?.tagName)), labels }));
}

function isResizer(element) {
  return element.props['data-column-resize-handle'] || element.props.style?.cursor === 'col-resize' ||
    (element.props.onResizeStart && element.props.onReset);
}

function labelText(children) {
  return childNodes(children).map(child => {
    if (typeof child === 'string' || typeof child === 'number') return String(child);
    if (!React.isValidElement(child) || isResizer(child) ||
      ['button', 'input', 'select', 'svg'].includes(child.type) || child.props.style?.position === 'absolute') return '';
    return labelText(child.props.children);
  }).join(' ').trim();
}

function containsControl(children) {
  return childNodes(children).some(child => React.isValidElement(child) && !isResizer(child) &&
    (['button', 'input', 'select', 'textarea', 'a'].includes(child.type) || child.props.onClick ||
      child.props.onChange || containsControl(child.props.children)));
}

function withoutResizers(children) {
  return childNodes(children).filter(child => !React.isValidElement(child) || !isResizer(child))
    .map(child => React.isValidElement(child) && child.props.children !== undefined
      ? React.cloneElement(child, undefined, withoutResizers(child.props.children)) : child);
}

export function getTileSections({ cells, labels }, summaryKeys = []) {
  const fields = cells.map((cell, index) => ({ cell, index,
    label: labels[index] ? labelText(labels[index].props.children) : `Field ${index + 1}`,
    key: String(cell.key || '').split('$').at(-1) }));
  const actions = fields.filter(field => /^(actions?|options?|controls?|select|profile)$/i.test(field.label) ||
    (!field.label && containsControl(field.cell.props.children)));
  const data = fields.filter(field => !actions.includes(field));
  const preferred = [];
  const seenKeys = new Set();
  for (const key of summaryKeys) {
    const found = data.find(field => field.key === key && !seenKeys.has(field.key));
    if (found) {
      preferred.push(found);
      seenKeys.add(found.key);
    }
  }
  const summary = [...preferred, ...data.filter(field => !preferred.includes(field))].slice(0, 6);
  return { actions, summary, remaining: data.filter(field => !summary.includes(field)) };
}

const cardTitleLabel = /^(?:user\s*\/\s*employee|employee|user|company|customer|party|task|template|agent|candidate|branch|location|tenant|member|contact|project|campaign|rule|plan)?\s*(?:name|title|subject)$/i;
const cardEntityLabel = /^(?:user\s*\/\s*employee|employee|user|company|customer|party|task|template|agent|candidate|branch|location|tenant|member)$/i;
const cardStatusLabel = /^(?:(?:current|task|account|call|approval|payment|attendance|leave) )?status$/i;

function isEmptyFieldValue(children) {
  const nodes = childNodes(children);
  if (!nodes.length) return true;
  return nodes.every(child => {
    if (child == null || typeof child === 'boolean') return true;
    if (typeof child === 'string' || typeof child === 'number') {
      const text = String(child).trim();
      return text === '' || /^[-–—]+$/.test(text) || /^(n\/a|null|undefined|none)$/i.test(text);
    }
    if (React.isValidElement(child) && !isResizer(child)) {
      if (['button', 'input', 'select', 'textarea', 'a', 'img', 'svg'].includes(child.type) || child.props.onClick || child.props.onChange) {
        return false;
      }
      return isEmptyFieldValue(child.props.children);
    }
    return false;
  });
}

function getMobileTileSections({ actions, summary, remaining }, keepSummaryOrder = false) {
  const fields = [...summary, ...remaining];
  const namedFields = fields.filter(({ cell }) => !(cell.props.colSpan > 1) && cell.props.children != null && cell.props.children !== '');
  const heading = namedFields.find(({ label }) => cardTitleLabel.test(label)) || namedFields.find(({ label }) => cardEntityLabel.test(label));
  const status = namedFields.find(({ label }) => cardStatusLabel.test(label));
  if (keepSummaryOrder) {
    const pinnedSummary = summary.filter(field => field !== heading && field !== status).slice(0, 4);
    const pinnedRemaining = fields.filter(field => field !== heading && field !== status && !pinnedSummary.includes(field));
    return { actions, heading, status, summary: pinnedSummary, remaining: pinnedRemaining };
  }
  const detailFields = fields.filter(field => field !== heading && field !== status);
  const nonEmptyDetails = detailFields.filter(field => !isEmptyFieldValue(field.cell.props.children));
  const emptyDetails = detailFields.filter(field => isEmptyFieldValue(field.cell.props.children));
  const summaryCount = Math.max(0, Math.min(4, summary.length - Number(Boolean(heading)) - Number(Boolean(status))));
  const compactSummary = nonEmptyDetails.slice(0, summaryCount);
  const compactRemaining = [...nonEmptyDetails.slice(summaryCount), ...emptyDetails];
  return { actions, heading, status, summary: compactSummary, remaining: compactRemaining };
}

function TileFields({ fields, prefix = 'sum', emphasis }) {
  return (
    <>
      {fields.map(({ cell, index, label }, fieldIdx) => {
        const dynamicCellStyle = (cell.props.style?.color || cell.props.style?.fontWeight)
          ? {
              ...(cell.props.style?.color ? { color: cell.props.style.color } : {}),
              ...(cell.props.style?.fontWeight ? { fontWeight: cell.props.style.fontWeight } : {})
            }
          : undefined;
        return (
          <div
            key={`tile-${prefix}-${index}-${cell.key || fieldIdx}`}
            data-tile-field
            data-tile-emphasis={emphasis}
            className="grid grid-cols-[minmax(80px,36%)_minmax(0,1fr)] items-start gap-2 py-1 min-w-0"
          >
            {!(cell.props.colSpan > 1) && (
              <span className="text-[11.5px] leading-[1.4] font-medium text-muted [overflow-wrap:anywhere]">
                {label}
              </span>
            )}
            <div
              {...interactionProps(cell.props)}
              className={`min-w-0 [overflow-wrap:anywhere] ${cell.props.colSpan > 1 ? 'col-span-full' : ''}`}
              style={dynamicCellStyle}
            >
              {cell.props.children}
            </div>
          </div>
        );
      })}
    </>
  );
}

function isMeaningfulActionContent(children) {
  return childNodes(children).some(child => {
    if (child == null || typeof child === 'boolean') return false;
    if (typeof child === 'string' || typeof child === 'number') {
      const text = String(child).trim();
      return text !== '' && !/^[-–—]+$/.test(text) && !/^n\/a$/i.test(text);
    }
    if (!React.isValidElement(child) || isResizer(child)) return false;
    if (['button', 'input', 'select', 'textarea', 'a', 'img'].includes(child.type) || child.props.onClick || child.props.onChange) {
      return true;
    }
    return isMeaningfulActionContent(child.props.children);
  });
}

function interactionProps(props) {
  return Object.fromEntries(Object.entries(props).filter(([key]) =>
    /^on[A-Z]|^data-|^aria-/.test(key) || ['id', 'title', 'tabIndex', 'role'].includes(key)));
}

export default function MobileTableView({ id: propId, tableId, children, view: controlledView, hideToggle = false, summaryKeys = [], keepSummaryOrder = false }) {
  const id = propId || tableId || 'table-view-default';
  const [savedView, setView, mobile] = useTableViewPreference(id);
  const view = controlledView === 'table' || controlledView === 'tiles' ? controlledView : savedView;
  const [page, setPage] = useState({ id, index: 0 });
  const [expandedRows, setExpandedRows] = useState(() => new Set());
  const table = React.Children.toArray(children).find(child => React.isValidElement(child) && child.type === 'table');
  let tiles = null;
  if (view === 'tiles') {
    try { tiles = getTileRows(table); } catch (_error) {}
  }
  const mobileCards = mobile && tiles && mobileCardViews.has(id);
  const pageCount = Math.max(1, Math.ceil((tiles?.length || 0) / 25));
  const pageIndex = Math.min(page.id === id ? page.index : 0, pageCount - 1);
  return (
    <ErrorBoundary key={`${id}:${view}`} fallback={children}>
      <div
        data-table-view-id={id}
        className={`min-w-0 w-full ${mobileCards ? styles.mobileCards : ''}`.trim()}
      >
        {!hideToggle && (
          <div className="hidden md:flex justify-end items-center px-1.5 py-1 mb-1.5">
            <TableViewToggle view={view} onChange={setView} />
          </div>
        )}
        {tiles ? <>
          {tiles[0].labels.some(label => containsControl(label.props.children)) && (
            <details
              className={`mx-2 my-1 text-xs text-muted ${mobileCards ? styles.controls : ''}`.trim()}
            >
              <summary className="cursor-pointer py-1.5 font-medium hover:text-ink transition-colors">
                Column controls &amp; selection
              </summary>
              <div className="flex flex-wrap gap-2.5 py-2">
                {tiles[0].labels.filter(label => containsControl(label.props.children)).map((label, index) => (
                  <div
                    {...interactionProps(label.props)}
                    key={label.key || `col-ctrl-${index}`}
                    className="relative min-w-[100px] max-w-full"
                  >
                    {withoutResizers(label.props.children)}
                  </div>
                ))}
              </div>
            </details>
          )}
          <div
            className={`grid items-start gap-2.5 p-2 ${
              mobile
                ? 'grid-cols-[minmax(0,1fr)]'
                : 'grid-cols-[repeat(auto-fill,minmax(min(100%,260px),1fr))]'
            } ${mobileCards ? styles.grid : ''}`.trim()}
          >
            {tiles.slice(pageIndex * 25, (pageIndex + 1) * 25).map((tile, index) => {
              const { row } = tile;
              const sections = getTileSections(tile, summaryKeys);
              const { actions: rawActions, heading, status, summary, remaining } = mobileCards ? getMobileTileSections(sections, keepSummaryOrder) : sections;
              const actions = mobileCards
                ? rawActions.filter(({ cell }) => isMeaningfulActionContent(cell.props.children))
                : rawActions;
              const rowKey = `${id}:${row.key || pageIndex * 25 + index}`;
              const expanded = expandedRows.has(rowKey);
              const dynamicRowStyle = (
                row.props.style?.backgroundColor ||
                row.props.style?.color ||
                row.props.style?.opacity !== undefined ||
                row.props.style?.pointerEvents
              )
                ? {
                    ...(row.props.style?.backgroundColor ? { background: row.props.style.backgroundColor } : {}),
                    ...(row.props.style?.color ? { color: row.props.style.color } : {}),
                    ...(row.props.style?.opacity !== undefined ? { opacity: row.props.style.opacity } : {}),
                    ...(row.props.style?.pointerEvents ? { pointerEvents: row.props.style.pointerEvents } : {})
                  }
                : undefined;
              return (
                <article
                  {...interactionProps(row.props)}
                  key={row.key || `tile-row-${pageIndex * 25 + index}`}
                  aria-label={`Record ${pageIndex * 25 + index + 1}`}
                  className={`crm-saas-card rounded-xl px-2.5 py-2 text-[13px] leading-[1.35] bg-surface text-ink min-w-0 ${mobileCards ? styles.card : ''}`.trim()}
                  style={dynamicRowStyle}
                >
                  {(heading || status) && (
                    <header key="mobile-card-header" className={styles.cardHeader}>
                      {heading && <TileFields fields={[heading]} prefix="title" emphasis="title" />}
                      {status && <TileFields fields={[status]} prefix="status" emphasis="status" />}
                    </header>
                  )}
                  {actions.length > 0 && (
                    <div
                      key="mobile-row-actions"
                      className={`flex items-center justify-between gap-2 pb-1.5 mb-1 border-0 border-b border-solid border-line ${mobileCards ? styles.actions : ''}`.trim()}
                    >
                      {actions.map(({ cell, index: cellIndex }) => (
                        <div {...interactionProps(cell.props)} key={`action-${cell.key || cellIndex}`}>
                          {cell.props.children}
                        </div>
                      ))}
                    </div>
                  )}
                  <div key="mobile-fields-grid" className={mobileCards ? styles.fieldsGrid : ''}>
                    <TileFields key="mobile-summary-fields" fields={summary} prefix="sum" />
                    {expanded && <TileFields key="mobile-remaining-fields" fields={remaining} prefix="rem" />}
                  </div>
                  {remaining.length > 0 && (
                    <button
                      key="mobile-expand-btn"
                      type="button"
                      aria-expanded={expanded}
                      className={`mt-1 py-1 border-0 bg-transparent cursor-pointer text-accent hover:text-accent-hover text-[13px] font-semibold transition-colors ${mobileCards ? styles.expand : ''}`.trim()}
                      onClick={event => {
                        event.stopPropagation();
                        setExpandedRows(current => {
                          const next = new Set(current);
                          if (next.has(rowKey)) next.delete(rowKey); else next.add(rowKey);
                          return next;
                        });
                      }}
                    >
                      {expanded ? 'Less Info ▴' : `More Info (${remaining.length}) ▾`}
                    </button>
                  )}
                </article>
              );
            })}
          </div>
          {pageCount > 1 && (
            <div className={`flex items-center justify-center gap-2.5 p-2.5 ${mobileCards ? styles.pagination : ''}`.trim()}>
              <button
                type="button"
                disabled={pageIndex === 0}
                onClick={() => setPage({ id, index: pageIndex - 1 })}
                className="crm-saas-btn-secondary border border-solid border-line px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                Previous tiles
              </button>
              <span className="text-xs font-semibold text-muted tabular-nums">
                {pageIndex + 1} / {pageCount}
              </span>
              <button
                type="button"
                disabled={pageIndex + 1 >= pageCount}
                onClick={() => setPage({ id, index: pageIndex + 1 })}
                className="crm-saas-btn-secondary border border-solid border-line px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                Next tiles
              </button>
            </div>
          )}
        </> : children}
      </div>
    </ErrorBoundary>
  );
}
