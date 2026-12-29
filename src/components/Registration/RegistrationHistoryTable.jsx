'use client';

import { useMemo, useState } from 'react';
import { RotateCcw, Trash2, Loader2, X, AlertTriangle } from 'lucide-react';
import StandardTablePagination from '@/components/common/StandardTablePagination';
import MobileTableView, { TableViewToggle, useTableViewPreference } from '@/components/common/MobileTableView';
import UniversalFilterBar from '@/components/common/UniversalFilterBar';
import styles from '@/components/Sales/SalesWorkspace.module.css';
import { tableWidth } from '@/components/Sales/SalesDataTable';
import useTableColumnResize, { ColumnResizer } from '@/utils/tableColumnResize';
import { restoreArchivedLeadsBatch, permanentlyDeleteArchivedLeadsBatch } from '@/app/actions/leadEngine';

const widths = { select: 44, company: 280, contact: 230, location: 180, status: 220, actor: 180, date: 180, reason: 300, actions: 190 };
const cellClass = 'px-4 py-3 border-0 border-b border-solid border-line [overflow-wrap:anywhere] text-ink';

export default function RegistrationHistoryTable({
  view,
  rows = [],
  error = '',
  loading = false,
  onRetry,
  canRestore = false,
  canPermanentDelete = false,
  onRestored = null,
  onPurged = null
}) {
  const [search, setSearch] = useState('');
  const [viewMode, setViewMode] = useTableViewPreference(`RegistrationHistory-${view}`);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(() => {
    try {
      const size = JSON.parse(localStorage.getItem('crmPageNavSettings') || '{}').defaultPageSize;
      return size === 'All' ? 100000 : Math.max(1, Number(size) || 25);
    } catch { return 25; }
  });
  const [selectedIds, setSelectedIds] = useState([]);
  const [actionBusy, setActionBusy] = useState(false);
  const [actionMessage, setActionMessage] = useState(null);
  const [purgeTargetIds, setPurgeTargetIds] = useState([]);
  const [purgeConfirmText, setPurgeConfirmText] = useState('');
  const [purgeError, setPurgeError] = useState('');

  const resizing = useTableColumnResize(`crm_registration_${view}_widths`, widths, { select: 44 });
  const deleted = view === 'deleted';
  const showDeletedControls = deleted && (canRestore || canPermanentDelete);

  const columns = [
    ...(showDeletedControls ? [['select', '']] : []),
    ['company', 'Business / Lead Name'], ['contact', 'Contact Person & Phone'], ['location', 'City / State'],
    ...(deleted ? [['reason', 'Deletion Reason']] : [['status', 'Lead Status']]),
    ['actor', deleted ? 'Deleted By' : 'Submitted By'], ['date', deleted ? 'Deleted At (IST)' : 'Submitted At (IST)'],
    ...(showDeletedControls ? [['actions', 'Actions']] : []),
  ];

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    return rows.filter(row => !term || [row.company, row.name, row.phone, row.lead_ref_id, row.city_name, row.state_name,
      row.registration_delete_reason, row.registration_deleted_by, row.registration_submitted_by].some(value => String(value || '').toLowerCase().includes(term)));
  }, [rows, search]);

  const rowIdSet = useMemo(() => new Set(rows.map(r => r.id)), [rows]);
  const validSelectedIds = useMemo(() => selectedIds.filter(id => rowIdSet.has(id)), [selectedIds, rowIdSet]);
  const selectedIdSet = useMemo(() => new Set(validSelectedIds), [validSelectedIds]);

  const safePage = Math.min(page, Math.max(1, Math.ceil(filtered.length / pageSize)));
  const visible = filtered.slice((safePage - 1) * pageSize, safePage * pageSize);

  const isAllPageSelected = visible.length > 0 && visible.every(row => selectedIdSet.has(row.id));
  const isAllFilteredSelected = filtered.length > 0 && filtered.every(row => selectedIdSet.has(row.id));

  const toggleSelectRow = (id) => {
    setSelectedIds(prev => {
      const cleaned = prev.filter(x => rowIdSet.has(x));
      return cleaned.includes(id) ? cleaned.filter(x => x !== id) : [...cleaned, id];
    });
  };

  const toggleSelectPage = () => {
    setSelectedIds(prev => {
      const cleaned = prev.filter(x => rowIdSet.has(x));
      if (isAllPageSelected) {
        const visibleIds = new Set(visible.map(r => r.id));
        return cleaned.filter(id => !visibleIds.has(id));
      }
      return Array.from(new Set([...cleaned, ...visible.map(r => r.id)]));
    });
  };

  const selectAllFiltered = () => {
    setSelectedIds(filtered.map(r => r.id));
  };

  const handleRestore = async (ids) => {
    const targetIds = Array.from(new Set((ids || []).filter(Boolean)));
    if (!canRestore || targetIds.length === 0 || actionBusy) return;
    try {
      setActionBusy(true);
      setActionMessage(null);
      const res = await restoreArchivedLeadsBatch(targetIds);
      if (!res?.success) {
        setActionMessage({ type: 'error', text: res?.error || 'Could not restore selected leads.' });
        return;
      }
      const restoredIds = Array.isArray(res.restoredIds) ? res.restoredIds : [];
      const restoredSet = new Set(restoredIds);
      setSelectedIds(prev => prev.filter(id => !restoredSet.has(id)));
      setActionMessage({
        type: 'success',
        text: `Restored ${restoredIds.length} lead${restoredIds.length > 1 ? 's' : ''} from Lead Deleted.`
      });
      if (typeof onRestored === 'function') {
        await onRestored(Array.isArray(res.restoredRows) ? res.restoredRows : [], restoredIds);
      }
    } catch (err) {
      setActionMessage({ type: 'error', text: err?.message || 'Unexpected error while restoring leads.' });
    } finally {
      setActionBusy(false);
    }
  };

  const openPurgeModal = (ids) => {
    const targetIds = Array.from(new Set((ids || []).filter(Boolean)));
    if (!canPermanentDelete || targetIds.length === 0) return;
    setPurgeTargetIds(targetIds);
    setPurgeConfirmText('');
    setPurgeError('');
  };

  const confirmPermanentDelete = async () => {
    if (!canPermanentDelete || purgeTargetIds.length === 0 || actionBusy) return;
    if (purgeConfirmText.trim().toUpperCase() !== 'DELETE') {
      setPurgeError('Please type DELETE to confirm permanent deletion.');
      return;
    }
    try {
      setActionBusy(true);
      setPurgeError('');
      setActionMessage(null);
      const res = await permanentlyDeleteArchivedLeadsBatch(purgeTargetIds, purgeConfirmText.trim());
      if (!res?.success) {
        setPurgeError(res?.error || 'Could not permanently delete selected leads.');
        return;
      }
      const deletedIds = Array.isArray(res.deletedIds) ? res.deletedIds : [];
      const deletedSet = new Set(deletedIds);
      setSelectedIds(prev => prev.filter(id => !deletedSet.has(id)));
      setPurgeTargetIds([]);
      setPurgeConfirmText('');
      setActionMessage({
        type: 'success',
        text: `Permanently deleted ${deletedIds.length} lead${deletedIds.length > 1 ? 's' : ''} from Lead Deleted.`
      });
      if (typeof onPurged === 'function') {
        await onPurged(deletedIds);
      }
    } catch (err) {
      setPurgeError(err?.message || 'Unexpected error while permanently deleting leads.');
    } finally {
      setActionBusy(false);
    }
  };

  const value = (row, key) => {
    if (key === 'select') {
      return (
        <input
          type="checkbox"
          aria-label={`Select ${row.company || row.name || row.id}`}
          checked={selectedIdSet.has(row.id)}
          onChange={() => toggleSelectRow(row.id)}
          className="h-4 w-4 cursor-pointer accent-accent border-0"
        />
      );
    }
    if (key === 'company') return <><strong className="text-ink">{row.company || row.name || 'Unnamed Lead'}</strong>{row.lead_ref_id && <div className="text-xs text-muted tabular-nums">#{row.lead_ref_id}</div>}</>;
    if (key === 'contact') return <>{row.name || '—'}<div className="text-xs text-muted tabular-nums">{row.phone || '—'}</div></>;
    if (key === 'location') return [row.city_name, row.state_name].filter(Boolean).join(', ') || '—';
    if (key === 'status') return row.status || '—';
    if (key === 'reason') return row.registration_delete_reason || '—';
    if (key === 'actor') return (deleted ? row.registration_deleted_by : row.registration_submitted_by) || '—';
    if (key === 'actions') {
      return (
        <div className="flex flex-wrap items-center gap-1.5">
          {canRestore && (
            <button
              type="button"
              disabled={actionBusy}
              onClick={() => handleRestore([row.id])}
              title="Restore lead"
              className={`inline-flex items-center gap-1 rounded-md border border-solid border-emerald-500/40 bg-emerald-500/10 px-2 py-1 text-xs font-semibold text-emerald-700 dark:text-emerald-300 transition-colors hover:bg-emerald-500/20 ${actionBusy ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'}`}
            >
              <RotateCcw size={13} /> Restore
            </button>
          )}
          {canPermanentDelete && (
            <button
              type="button"
              disabled={actionBusy}
              onClick={() => openPurgeModal([row.id])}
              title="Delete permanently"
              className={`inline-flex items-center gap-1 rounded-md border border-solid border-red-600 bg-red-600 px-2 py-1 text-xs font-semibold text-white transition-colors hover:bg-red-700 ${actionBusy ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'}`}
            >
              <Trash2 size={13} /> Delete
            </button>
          )}
        </div>
      );
    }
    const date = deleted ? row.registration_deleted_at : row.registration_submitted_at;
    return <span className="tabular-nums">{date ? new Date(date).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'short', timeStyle: 'short' }) : '—'}</span>;
  };

  return <div>
    <UniversalFilterBar
      className="mb-2"
      searchValue={search}
      onSearchChange={val => { setSearch(val); setPage(1); }}
      searchPlaceholder="Search name, phone, lead number..."
      searchAriaLabel="Search registration history"
      filters={
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-raised border border-solid border-line text-xs font-semibold text-muted whitespace-nowrap tabular-nums">
          {deleted ? 'Deleted' : 'Submitted'}: <strong className="text-ink tabular-nums">{rows.length}</strong>
        </span>
      }
      actions={
        <div className="flex flex-wrap items-center gap-2">
          {showDeletedControls && validSelectedIds.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 rounded-lg border border-solid border-line bg-raised px-2.5 py-1">
              <span className="text-[0.8rem] font-semibold text-ink tabular-nums">
                {validSelectedIds.length} selected
              </span>
              {canRestore && (
                <button
                  type="button"
                  disabled={actionBusy}
                  onClick={() => handleRestore(validSelectedIds)}
                  className={`inline-flex items-center gap-1 rounded-md border-0 bg-emerald-600 px-2.5 py-1 text-xs font-semibold text-white tabular-nums transition-colors hover:bg-emerald-700 ${actionBusy ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'}`}
                >
                  {actionBusy ? <Loader2 size={13} className="animate-spin" /> : <RotateCcw size={13} />}
                  Restore ({validSelectedIds.length})
                </button>
              )}
              {canPermanentDelete && (
                <button
                  type="button"
                  disabled={actionBusy}
                  onClick={() => openPurgeModal(validSelectedIds)}
                  className={`inline-flex items-center gap-1 rounded-md border-0 bg-red-600 px-2.5 py-1 text-xs font-semibold text-white tabular-nums transition-colors hover:bg-red-700 ${actionBusy ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'}`}
                >
                  <Trash2 size={13} /> Delete Permanently ({validSelectedIds.length})
                </button>
              )}
              <button
                type="button"
                disabled={actionBusy}
                onClick={() => setSelectedIds([])}
                className="crm-saas-btn-secondary cursor-pointer px-2 py-1 text-xs font-semibold"
              >
                Clear
              </button>
            </div>
          )}
          <TableViewToggle view={viewMode} onChange={setViewMode} />
        </div>
      }
    />

    {actionMessage && (
      <div
        role={actionMessage.type === 'error' ? 'alert' : 'status'}
        className={`mb-3 flex items-center justify-between gap-3 rounded-lg border border-solid px-3 py-2 text-[0.84rem] font-semibold ${
          actionMessage.type === 'error'
            ? 'border-red-500/40 bg-red-500/10 text-red-700 dark:text-red-300'
            : 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
        }`}
      >
        <span>{actionMessage.text}</span>
        <button type="button" onClick={() => setActionMessage(null)} aria-label="Dismiss message" className="cursor-pointer border-0 bg-transparent p-0.5 text-current hover:opacity-75">
          <X size={15} />
        </button>
      </div>
    )}

    {showDeletedControls && isAllPageSelected && filtered.length > visible.length && (
      <div className="mb-2 rounded-lg border border-solid border-accent/30 bg-accent/10 px-4 py-2 text-center text-[0.84rem] text-ink">
        {isAllFilteredSelected ? (
          <span>
            All <strong className="tabular-nums">{filtered.length}</strong> deleted leads matching current search are selected.{' '}
            <button type="button" onClick={() => setSelectedIds([])} className="cursor-pointer border-0 bg-transparent font-bold text-accent underline hover:opacity-80">
              Clear selection
            </button>
          </span>
        ) : (
          <span>
            All <strong className="tabular-nums">{visible.length}</strong> deleted leads on this page are selected.{' '}
            <button type="button" onClick={selectAllFiltered} className="cursor-pointer border-0 bg-transparent font-bold text-accent underline hover:opacity-80">
              Select all {filtered.length} matching deleted leads
            </button>
          </span>
        )}
      </div>
    )}

    {error && <p role="alert" className="m-0 mb-2 text-sm text-red-600 dark:text-red-400">{error} <button type="button" onClick={onRetry} className="crm-saas-btn-secondary cursor-pointer px-2 py-1 text-xs">Retry</button></p>}
    {loading && <p role="status" className="m-0 mb-2 text-sm text-muted">Updating records…</p>}
    <div className={`${styles.viewport} max-h-[max(16rem,calc(100dvh-235px))]`}>
      <MobileTableView id={`RegistrationHistory-${view}`} hideToggle={true} view={viewMode}>
      <table data-column-resize-managed="true" className="w-full table-fixed border-collapse" style={{ minWidth: tableWidth(columns, resizing.colWidths) }}>
        <thead>
          <tr>
            {columns.map(([key, label], index) => {
              const last = index === columns.length - 1;
              return (
                <th key={key} scope="col" style={{
                  width: last ? undefined : resizing.colWidths[key],
                  minWidth: key === 'select' ? 44 : 70
                }}>
                  {key === 'select' ? (
                    <input
                      type="checkbox"
                      aria-label="Select all deleted leads on this page"
                      checked={isAllPageSelected}
                      onChange={toggleSelectPage}
                      className="h-4 w-4 cursor-pointer accent-accent border-0"
                    />
                  ) : label}
                  {!last && (
                    <ColumnResizer
                      colKey={key}
                      isResizing={resizing.resizingCol === key}
                      onResizeStart={resizing.handleResizeStart}
                      onReset={resizing.resetColWidth}
                    />
                  )}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>{visible.map(row => <tr key={row.id} className="transition-colors hover:bg-raised">{columns.map(([key]) => <td key={key} className={cellClass}>{value(row, key)}</td>)}</tr>)}</tbody>
      </table>
      </MobileTableView>
      {filtered.length === 0 && <p className="m-0 p-8 text-center text-muted">No {deleted ? 'deleted' : 'submitted'} leads found.</p>}
    </div>
    <StandardTablePagination currentPage={safePage} totalRecords={filtered.length} pageSize={pageSize} onPageChange={setPage} onPageSizeChange={size => { setPageSize(size); setPage(1); }} />

    {purgeTargetIds.length > 0 && (
      <div className={`crm-saas-modal-backdrop z-[9999] ${styles.backdrop}`}
        role="dialog"
        aria-modal="true"
        aria-label="Permanently delete archived leads"
        onClick={() => { if (!actionBusy) setPurgeTargetIds([]); }}
      >
        <div className={`crm-saas-modal w-full max-w-[460px] p-5 ${styles.dialog}`}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="mb-2 flex items-center justify-between gap-3">
            <h3 className="m-0 flex items-center gap-1.5 text-[1.05rem] font-bold text-red-600 dark:text-red-400 tabular-nums">
              <AlertTriangle size={18} /> Delete Permanently ({purgeTargetIds.length})
            </h3>
            <button
              type="button"
              disabled={actionBusy}
              onClick={() => setPurgeTargetIds([])}
              aria-label="Close permanent delete dialog"
              className={`border-0 bg-transparent p-1 text-muted hover:text-ink ${actionBusy ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'}`}
            >
              <X size={18} />
            </button>
          </div>
          <p className="m-0 mb-3.5 text-[0.85rem] leading-[1.45] text-muted">
            This will permanently delete <strong className="tabular-nums text-ink">{purgeTargetIds.length}</strong> archived lead{purgeTargetIds.length > 1 ? 's' : ''} and their notes from the database. An audit log snapshot will be saved, but <strong className="text-ink">this action cannot be undone</strong>.
          </p>
          <label htmlFor="purge-confirm-input" className="mb-1.5 block text-[0.8rem] font-semibold text-ink">
            Type <strong>DELETE</strong> to confirm
          </label>
          <input
            id="purge-confirm-input"
            type="text"
            autoComplete="off"
            disabled={actionBusy}
            value={purgeConfirmText}
            onChange={(e) => { setPurgeConfirmText(e.target.value); if (purgeError) setPurgeError(''); }}
            placeholder="DELETE"
            className="crm-saas-input box-border w-full bg-raised px-3 py-2 text-[0.88rem] font-semibold"
          />
          {purgeError && (
            <p role="alert" className="m-0 mt-2 text-[0.8rem] font-semibold text-red-600 dark:text-red-400">
              {purgeError}
            </p>
          )}
          <div className="mt-4 flex justify-end gap-2">
            <button
              type="button"
              disabled={actionBusy}
              onClick={() => setPurgeTargetIds([])}
              className={`crm-saas-btn-secondary px-3.5 py-2 text-[0.82rem] font-semibold ${actionBusy ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'}`}
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={actionBusy || purgeConfirmText.trim().toUpperCase() !== 'DELETE'}
              onClick={confirmPermanentDelete}
              className={`inline-flex items-center gap-1.5 rounded-lg border-0 px-4 py-2 text-[0.82rem] font-bold text-white tabular-nums transition-colors ${
                actionBusy || purgeConfirmText.trim().toUpperCase() !== 'DELETE'
                  ? 'cursor-not-allowed bg-red-400/70'
                  : 'cursor-pointer bg-red-700 hover:bg-red-800'
              }`}
            >
              {actionBusy ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />}
              {actionBusy ? 'Deleting...' : `Delete Forever (${purgeTargetIds.length})`}
            </button>
          </div>
        </div>
      </div>
    )}
  </div>;
}
