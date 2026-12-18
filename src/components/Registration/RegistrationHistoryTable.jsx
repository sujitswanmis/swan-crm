'use client';

import { useMemo, useState } from 'react';
import { RotateCcw, Trash2, Loader2, X, AlertTriangle } from 'lucide-react';
import StandardTablePagination from '@/components/common/StandardTablePagination';
import useTableColumnResize, { ColumnResizer } from '@/utils/tableColumnResize';
import { restoreArchivedLeadsBatch, permanentlyDeleteArchivedLeadsBatch } from '@/app/actions/leadEngine';

const widths = { select: 44, company: 280, contact: 230, location: 180, status: 220, actor: 180, date: 180, reason: 300, actions: 190 };
const cell = { padding: '0.75rem 1rem', borderBottom: '1px solid var(--border-light)', overflowWrap: 'anywhere' };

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

  const resizing = useTableColumnResize(`crm_registration_${view}_widths`, widths);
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
          style={{ width: 16, height: 16, cursor: 'pointer' }}
        />
      );
    }
    if (key === 'company') return <><strong>{row.company || row.name || 'Unnamed Lead'}</strong>{row.lead_ref_id && <div>#{row.lead_ref_id}</div>}</>;
    if (key === 'contact') return <>{row.name || '—'}<div>{row.phone || '—'}</div></>;
    if (key === 'location') return [row.city_name, row.state_name].filter(Boolean).join(', ') || '—';
    if (key === 'status') return row.status || '—';
    if (key === 'reason') return row.registration_delete_reason || '—';
    if (key === 'actor') return (deleted ? row.registration_deleted_by : row.registration_submitted_by) || '—';
    if (key === 'actions') {
      return (
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
          {canRestore && (
            <button
              type="button"
              disabled={actionBusy}
              onClick={() => handleRestore([row.id])}
              title="Restore lead"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.25rem',
                padding: '0.28rem 0.55rem',
                fontSize: '0.75rem',
                fontWeight: 600,
                borderRadius: 6,
                border: '1px solid #059669',
                background: 'var(--bg-surface)',
                color: '#047857',
                cursor: actionBusy ? 'not-allowed' : 'pointer'
              }}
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
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.25rem',
                padding: '0.28rem 0.55rem',
                fontSize: '0.75rem',
                fontWeight: 600,
                borderRadius: 6,
                border: '1px solid #dc2626',
                background: '#dc2626',
                color: '#ffffff',
                cursor: actionBusy ? 'not-allowed' : 'pointer'
              }}
            >
              <Trash2 size={13} /> Delete
            </button>
          )}
        </div>
      );
    }
    const date = deleted ? row.registration_deleted_at : row.registration_submitted_at;
    return date ? new Date(date).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'short', timeStyle: 'short' }) : '—';
  };

  return <div>
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap', marginBottom: '0.85rem' }}>
      <h3 style={{ margin: 0 }}>{deleted ? 'Lead Deleted' : 'Lead Submitted'} ({rows.length})</h3>
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
        {showDeletedControls && validSelectedIds.length > 0 && (
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap', padding: '0.3rem 0.6rem', borderRadius: 8, border: '1px solid var(--border-light)', background: 'var(--bg-primary)' }}>
            <span style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--text-primary)' }}>
              {validSelectedIds.length} selected
            </span>
            {canRestore && (
              <button
                type="button"
                disabled={actionBusy}
                onClick={() => handleRestore(validSelectedIds)}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.3rem',
                  padding: '0.32rem 0.65rem',
                  fontSize: '0.78rem',
                  fontWeight: 600,
                  borderRadius: 6,
                  border: 'none',
                  background: '#059669',
                  color: '#ffffff',
                  cursor: actionBusy ? 'not-allowed' : 'pointer'
                }}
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
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.3rem',
                  padding: '0.32rem 0.65rem',
                  fontSize: '0.78rem',
                  fontWeight: 600,
                  borderRadius: 6,
                  border: 'none',
                  background: '#dc2626',
                  color: '#ffffff',
                  cursor: actionBusy ? 'not-allowed' : 'pointer'
                }}
              >
                <Trash2 size={13} /> Delete Permanently ({validSelectedIds.length})
              </button>
            )}
            <button
              type="button"
              disabled={actionBusy}
              onClick={() => setSelectedIds([])}
              style={{
                padding: '0.3rem 0.5rem',
                fontSize: '0.75rem',
                fontWeight: 600,
                borderRadius: 6,
                border: '1px solid var(--border-light)',
                background: 'var(--bg-surface)',
                color: 'var(--text-secondary)',
                cursor: 'pointer'
              }}
            >
              Clear
            </button>
          </div>
        )}
        <input aria-label="Search registration history" placeholder="Search name, phone, lead number..." value={search} onChange={event => { setSearch(event.target.value); setPage(1); }} style={{ padding: '0.5rem', border: '1px solid var(--border-light)', borderRadius: 6, background: 'var(--bg-surface)', color: 'var(--text-primary)' }} />
      </div>
    </div>

    {actionMessage && (
      <div
        role={actionMessage.type === 'error' ? 'alert' : 'status'}
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '0.75rem',
          padding: '0.55rem 0.8rem',
          marginBottom: '0.75rem',
          borderRadius: 8,
          fontSize: '0.84rem',
          fontWeight: 600,
          border: `1px solid ${actionMessage.type === 'error' ? '#fca5a5' : '#6ee7b7'}`,
          backgroundColor: actionMessage.type === 'error' ? '#fef2f2' : '#ecfdf5',
          color: actionMessage.type === 'error' ? '#991b1b' : '#065f46'
        }}
      >
        <span>{actionMessage.text}</span>
        <button type="button" onClick={() => setActionMessage(null)} aria-label="Dismiss message" style={{ background: 'transparent', border: 'none', color: 'inherit', cursor: 'pointer', padding: 2 }}>
          <X size={15} />
        </button>
      </div>
    )}

    {showDeletedControls && isAllPageSelected && filtered.length > visible.length && (
      <div style={{ padding: '0.5rem 1rem', marginBottom: '0.5rem', borderRadius: 8, border: '1px solid var(--border-light)', background: 'var(--th-filtered-bg, var(--bg-primary))', textAlign: 'center', fontSize: '0.84rem', color: 'var(--text-primary)' }}>
        {isAllFilteredSelected ? (
          <span>
            All <strong>{filtered.length}</strong> deleted leads matching current search are selected.{' '}
            <button type="button" onClick={() => setSelectedIds([])} style={{ background: 'transparent', border: 'none', color: 'var(--accent-color, #2563eb)', fontWeight: 700, cursor: 'pointer', textDecoration: 'underline' }}>
              Clear selection
            </button>
          </span>
        ) : (
          <span>
            All <strong>{visible.length}</strong> deleted leads on this page are selected.{' '}
            <button type="button" onClick={selectAllFiltered} style={{ background: 'transparent', border: 'none', color: 'var(--accent-color, #2563eb)', fontWeight: 700, cursor: 'pointer', textDecoration: 'underline' }}>
              Select all {filtered.length} matching deleted leads
            </button>
          </span>
        )}
      </div>
    )}

    {error && <p role="alert">{error} <button type="button" onClick={onRetry}>Retry</button></p>}
    {loading && <p role="status">Updating records…</p>}
    <div style={{ overflow: 'auto', maxHeight: 'calc(100vh - 350px)', minHeight: 380, border: '1px solid var(--border-light)', borderRadius: 8 }}>
      <table style={{ tableLayout: 'fixed', borderCollapse: 'separate', borderSpacing: 0, width: columns.reduce((sum, [key]) => sum + (resizing.colWidths[key] || widths[key] || 150), 0), minWidth: '100%', textAlign: 'left', fontSize: '0.88rem' }}>
        <thead style={{ position: 'sticky', top: 0, zIndex: 10, backgroundColor: 'var(--bg-surface)' }}><tr>{columns.map(([key, label]) => <th key={key} style={{ ...cell, position: 'sticky', top: 0, zIndex: 10, width: resizing.colWidths[key] || widths[key] || 150, backgroundColor: 'var(--bg-surface)', boxShadow: 'inset 0 -1px 0 var(--border-light)' }}>
          {key === 'select' ? (
            <input
              type="checkbox"
              aria-label="Select all deleted leads on this page"
              checked={isAllPageSelected}
              onChange={toggleSelectPage}
              style={{ width: 16, height: 16, cursor: 'pointer' }}
            />
          ) : (
            <>
              {label}
              <ColumnResizer colKey={key} isResizing={resizing.resizingCol === key} onResizeStart={resizing.handleResizeStart} onReset={resizing.resetColWidth} />
            </>
          )}
        </th>)}</tr></thead>
        <tbody>{visible.map(row => <tr key={row.id}>{columns.map(([key]) => <td key={key} style={cell}>{value(row, key)}</td>)}</tr>)}</tbody>
      </table>
      {filtered.length === 0 && <p style={{ padding: '2rem', textAlign: 'center' }}>No {deleted ? 'deleted' : 'submitted'} leads found.</p>}
    </div>
    <StandardTablePagination currentPage={safePage} totalRecords={filtered.length} pageSize={pageSize} onPageChange={setPage} onPageSizeChange={size => { setPageSize(size); setPage(1); }} />

    {purgeTargetIds.length > 0 && (
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Permanently delete archived leads"
        style={{
          position: 'fixed',
          inset: 0,
          zIndex: 9999,
          backgroundColor: 'rgba(15, 23, 42, 0.58)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '1rem'
        }}
        onClick={() => { if (!actionBusy) setPurgeTargetIds([]); }}
      >
        <div
          onClick={(e) => e.stopPropagation()}
          style={{
            width: '100%',
            maxWidth: '460px',
            backgroundColor: 'var(--bg-surface, #ffffff)',
            color: 'var(--text-primary, #0f172a)',
            border: '1px solid var(--border-light, #e2e8f0)',
            borderRadius: '12px',
            padding: '1.25rem',
            boxShadow: '0 20px 50px rgba(0, 0, 0, 0.25)'
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.75rem', marginBottom: '0.5rem' }}>
            <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 700, color: '#dc2626', display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
              <AlertTriangle size={18} /> Delete Permanently ({purgeTargetIds.length})
            </h3>
            <button
              type="button"
              disabled={actionBusy}
              onClick={() => setPurgeTargetIds([])}
              aria-label="Close permanent delete dialog"
              style={{ background: 'transparent', border: 'none', color: 'var(--text-secondary)', cursor: actionBusy ? 'not-allowed' : 'pointer', padding: '0.2rem' }}
            >
              <X size={18} />
            </button>
          </div>
          <p style={{ margin: '0 0 0.85rem 0', fontSize: '0.85rem', color: 'var(--text-secondary, #475569)', lineHeight: 1.45 }}>
            This will permanently delete <strong>{purgeTargetIds.length}</strong> archived lead{purgeTargetIds.length > 1 ? 's' : ''} and their notes from the database. An audit log snapshot will be saved, but <strong>this action cannot be undone</strong>.
          </p>
          <label htmlFor="purge-confirm-input" style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600, marginBottom: '0.35rem', color: 'var(--text-primary, #0f172a)' }}>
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
            style={{
              width: '100%',
              boxSizing: 'border-box',
              padding: '0.55rem 0.75rem',
              borderRadius: 8,
              border: '1px solid var(--border-light, #cbd5e1)',
              backgroundColor: 'var(--bg-primary, #f8fafc)',
              color: 'var(--text-primary, #0f172a)',
              fontSize: '0.88rem',
              fontWeight: 600
            }}
          />
          {purgeError && (
            <p role="alert" style={{ margin: '0.5rem 0 0 0', fontSize: '0.8rem', color: '#dc2626', fontWeight: 600 }}>
              {purgeError}
            </p>
          )}
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem', marginTop: '1rem' }}>
            <button
              type="button"
              disabled={actionBusy}
              onClick={() => setPurgeTargetIds([])}
              style={{
                padding: '0.5rem 0.9rem',
                borderRadius: 8,
                border: '1px solid var(--border-light, #cbd5e1)',
                backgroundColor: 'var(--bg-surface, #ffffff)',
                color: 'var(--text-primary, #0f172a)',
                fontSize: '0.82rem',
                fontWeight: 600,
                cursor: actionBusy ? 'not-allowed' : 'pointer'
              }}
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={actionBusy || purgeConfirmText.trim().toUpperCase() !== 'DELETE'}
              onClick={confirmPermanentDelete}
              style={{
                padding: '0.5rem 0.95rem',
                borderRadius: 8,
                border: 'none',
                backgroundColor: actionBusy || purgeConfirmText.trim().toUpperCase() !== 'DELETE' ? '#fca5a5' : '#b91c1c',
                color: '#ffffff',
                fontSize: '0.82rem',
                fontWeight: 700,
                cursor: actionBusy || purgeConfirmText.trim().toUpperCase() !== 'DELETE' ? 'not-allowed' : 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.35rem'
              }}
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
