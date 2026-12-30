'use client';

import styles from '@/components/Sales/SalesWorkspace.module.css';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { X, Upload } from 'lucide-react';
import { bulkImportEndCustomers, getEndCustomerTransferContext } from '@/app/actions/endCustomers';
import { downloadEndCustomerFile, parseEndCustomerFile, validateEndCustomerRows, IMPORT_BATCH_SIZE, MAX_IMPORT_ROWS } from '@/utils/endCustomerTransfer';
import useTableColumnResize, { ColumnResizer } from '@/utils/tableColumnResize';
import StandardTablePagination from '@/components/common/StandardTablePagination';
import MobileTableView from '@/components/common/MobileTableView';
import { TemplateDownloadButton, useDataPowers } from '@/components/common/TableDataActions';

const WIDTHS = { row: 65, status: 110, name: 180, mobile: 145, dealer: 230, product: 220, messages: 320 };
const COLUMNS = [['row', 'File Row'], ['status', 'Status'], ['name', 'Full Name'], ['mobile', 'Mobile 1'], ['dealer', 'Dealer'], ['product', 'Product Model'], ['messages', 'Validation / Result']];
const btnCls = 'crm-saas-btn-secondary border border-solid border-line-strong px-3 py-2 text-[0.82rem] inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed';
const stickyHeaderCls = 'sticky top-0 z-10 bg-surface shadow-[inset_0_-1px_0_var(--border-light)]';

export default function ImportEndCustomersModal({ salesView = false, format, tenantId, customers = [], onClose, onImported }) {
  const { canImport: hasImportPower } = useDataPowers();
  const [context, setContext] = useState(null);
  const [loading, setLoading] = useState(true);
  const [rows, setRows] = useState([]);
  const [fileName, setFileName] = useState('');
  const [error, setError] = useState('');
  const [warning, setWarning] = useState('');
  const [busy, setBusy] = useState(false);
  const [importing, setImporting] = useState(false);
  const [progress, setProgress] = useState(null);
  const [filter, setFilter] = useState('all');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(() => {
    if (typeof window !== 'undefined') {
      try {
        const s = JSON.parse(localStorage.getItem('crmPageNavSettings') || '{}');
        if (s.defaultPageSize) return s.defaultPageSize === 'All' ? 100000 : parseInt(s.defaultPageSize, 10) || 25;
      } catch (e) {}
    }
    return 25;
  });
  const alive = useRef(true);
  const importInFlight = useRef(false);
  const importedCount = useRef(0);
  const { colWidths, resizingCol, handleResizeStart, resetColWidth } = useTableColumnResize('end_customer_import_preview_widths', WIDTHS, { row: 60, status: 90, name: 110, mobile: 110, dealer: 110, product: 110, messages: 150 });
  const resetWidth = salesView ? resetColWidth : undefined;

  useEffect(() => {
    alive.current = true;
    async function loadContext() {
      try {
        const result = await getEndCustomerTransferContext(tenantId);
        if (!alive.current) return;
        if (!result.success) throw new Error(result.error);
        setContext(result);
      } catch (err) { if (alive.current) setError(err.message || 'Import options could not be loaded.'); }
      finally { if (alive.current) setLoading(false); }
    }
    loadContext();
    return () => { alive.current = false; };
  }, [tenantId]);

  const visibleRows = useMemo(() => rows.filter(row => filter === 'all' || row.status === filter), [rows, filter]);
  const totalPages = Math.max(1, Math.ceil(visibleRows.length / pageSize));
  const currentPage = Math.min(page, totalPages);
  const pageRows = visibleRows.slice((currentPage - 1) * pageSize, currentPage * pageSize);
  const candidates = rows.filter(row => row.status === 'ready' || row.status === 'failed');
  const counts = rows.reduce((result, row) => ({ ...result, [row.status]: (result[row.status] || 0) + 1 }), {});

  const close = () => {
    if (importInFlight.current || busy) return;
    if (importedCount.current) onImported();
    onClose();
  };

  const effectiveCanImport = Boolean(hasImportPower && context?.canImport);

  const readFile = async event => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || !context || !effectiveCanImport || importing || busy) return;
    setBusy(true); setError(''); setWarning(''); setRows([]); setProgress(null); setPage(1); setFilter('all'); setFileName(file.name);
    try {
      const detectedFormat = /\.(csv)$/i.test(file.name) ? 'csv' : 'xlsx';
      const parsed = await parseEndCustomerFile(file, detectedFormat);
      if (alive.current) setRows(validateEndCustomerRows(parsed, { ...context, existingCustomers: customers }));
    } catch (err) { if (alive.current) setError(err.message || 'File could not be read.'); }
    finally { if (alive.current) setBusy(false); }
  };

  const downloadTemplate = async () => {
    if (!hasImportPower || !context || busy || importing) return;
    setBusy(true); setError('');
    try { await downloadEndCustomerFile('xlsx', [], { ...context, template: true }); }
    catch (err) { setError(err.message || 'Template could not be downloaded.'); }
    finally { if (alive.current) setBusy(false); }
  };

  const startImport = async () => {
    if (!candidates.length || !effectiveCanImport || importInFlight.current || busy) return;
    importInFlight.current = true;
    setImporting(true); setError(''); setWarning(''); setFilter('all'); setPage(1);
    let completed = 0;
    let imported = 0;
    setProgress({ completed, total: candidates.length, imported });
    try {
      for (let offset = 0; offset < candidates.length; offset += IMPORT_BATCH_SIZE) {
        if (!alive.current) break;
        const batch = candidates.slice(offset, offset + IMPORT_BATCH_SIZE);
        let response;
        try {
          response = await bulkImportEndCustomers(batch.map(row => ({ ...row.data, _rowNumber: row.rowNumber })), tenantId);
          if (!response?.success) throw new Error(response?.error || 'Import failed.');
        } catch (err) {
          if (alive.current) {
            const failed = new Set(batch.map(row => row.rowNumber));
            setRows(current => current.map(row => failed.has(row.rowNumber) ? { ...row, status: 'failed', messages: [err.message] } : row));
          }
          throw err;
        }
        imported += response.imported || 0;
        importedCount.current += response.imported || 0;
        completed += batch.length;
        if (!alive.current) break;
        const results = new Map(response.results.map(row => [row.rowNumber, row]));
        setRows(current => current.map(row => results.has(row.rowNumber) ? { ...row, ...results.get(row.rowNumber) } : row));
        if (response.warning) setWarning(response.warning);
        setProgress({ completed, total: candidates.length, imported });
      }
    } catch (err) { if (alive.current) setError(`${err.message} Completed rows are retained. Retry rechecks duplicates.`); }
    finally { importInFlight.current = false; if (alive.current) setImporting(false); }
  };

  return (
    <div className={salesView ? `crm-saas-modal-backdrop z-[10000] p-3 sm:p-5 ${styles.backdrop}` : 'crm-saas-modal-backdrop z-[10000] p-3 sm:p-5'} role="dialog" aria-modal="true" aria-labelledby="end-customer-import-title">
      <div
        className={salesView ? `crm-saas-modal w-[min(1180px,100%)] max-h-[94vh] overflow-auto p-5 ${styles.dialog} ${styles.importPanel}` : 'crm-saas-modal w-[min(1180px,100%)] max-h-[94vh] overflow-auto p-5'}
        style={{ maxWidth: 'min(1180px, 100%)' }}
      >
        <div className="flex justify-between items-center gap-4">
          <div>
            <h2 id="end-customer-import-title" className="m-0 text-[1.15rem] font-bold text-ink">Import End Customers</h2>
            <p className="my-1.5 text-muted text-[0.82rem]">Download the Excel template, fill customer details, then upload an Excel (.xlsx / .xls) or CSV (.csv) file to review before importing.</p>
          </div>
          <button type="button" aria-label="Close import" disabled={importing || busy} onClick={close} className={btnCls}><X size={18} /></button>
        </div>
        <div className="flex flex-wrap items-center gap-3 my-4">
          <TemplateDownloadButton label="Download Template (.xlsx)" onClick={downloadTemplate} disabled={loading || busy || importing || !context} />
          <label className={`${btnCls} ${loading || busy || importing || !effectiveCanImport ? 'opacity-50 cursor-not-allowed' : ''}`}>
            <Upload size={15} />Choose Excel (.xlsx / .xls) or CSV File
            <input aria-label="Upload Excel or CSV file" type="file" accept=".xlsx,.xls,.csv" onChange={readFile} disabled={loading || busy || importing || !effectiveCanImport} className="w-full sm:max-w-[230px] border-0 bg-transparent text-xs" />
          </label>
          {fileName && <span className="text-[0.8rem] break-words text-ink">{fileName}</span>}
        </div>
        <p className="m-0 mb-2 text-muted text-[0.8rem] tabular-nums">Required: Full Name, Mobile 1, Product Model. Maximum {MAX_IMPORT_ROWS} rows / 5 MB. Dealer and product selections must match this workspace. Dates use IST.</p>
        {loading && <p role="status" className="m-0 my-1.5 text-muted text-sm">Loading master lists…</p>}
        {busy && <p role="status" className="m-0 my-1.5 text-muted text-sm">Preparing file…</p>}
        {!hasImportPower && <p role="alert" className="m-0 my-1.5 text-amber-500 text-sm">You do not have permission to import end customers.</p>}
        {hasImportPower && context && !context.canImport && <p role="alert" className="m-0 my-1.5 text-amber-500 text-sm">You can download templates, but do not have permission to add end customers.</p>}
        {error && <p role="alert" className="m-0 my-1.5 text-red-500 text-sm break-words">{error}</p>}
        {warning && <p role="status" className="m-0 my-1.5 text-muted text-sm">{warning}</p>}
        {progress && <div aria-live="polite" className="mb-3">
          <progress value={progress.completed} max={progress.total} className="w-full" />
          <span className="text-[0.8rem] text-muted tabular-nums">Processed {progress.completed} of {progress.total} · Imported {progress.imported}</span>
        </div>}
        {rows.length > 0 && <>
          <div className="flex justify-between items-center gap-3 flex-wrap my-3">
            <span className="text-[0.82rem] text-ink tabular-nums">{rows.length} rows · {counts.ready || 0} ready · {counts.invalid || 0} invalid · {counts.duplicate || 0} duplicate · {counts.imported || 0} imported{counts.failed ? ` · ${counts.failed} failed` : ''}</span>
            <label className="text-[0.82rem] text-muted flex items-center gap-2">Show: <select aria-label="Filter import rows" value={filter} onChange={event => { setFilter(event.target.value); setPage(1); }} className="crm-saas-input border border-solid border-line-strong px-2 py-1 text-[0.82rem]">
              {['all', 'ready', 'invalid', 'duplicate', 'imported', 'failed'].map(value => <option key={value} value={value}>{value[0].toUpperCase() + value.slice(1)}</option>)}
            </select></label>
          </div>
          <div className={salesView ? styles.viewport : 'overflow-auto max-h-[calc(100vh-430px)] min-h-[260px] sm:min-h-[380px] border border-solid border-line rounded-lg'}>
            <MobileTableView id="Orders/ImportEndCustomers-1" hideToggle={false}>
            <table data-column-resize-managed={salesView ? "true" : undefined} className="w-full table-fixed border-separate border-spacing-0 text-left text-[0.8rem]" style={{ minWidth: Object.values(colWidths).reduce((sum, width) => sum + width, 0) }}>
              <thead className={stickyHeaderCls}><tr>{COLUMNS.map(([key, label], index) => <th key={key} className={`${stickyHeaderCls} p-2.5 text-muted font-semibold`} style={{ width: salesView && index === COLUMNS.length - 1 ? undefined : colWidths[key], minWidth: salesView ? 60 : undefined }}>
                {label}{(!salesView || index < COLUMNS.length - 1) && <ColumnResizer colKey={key} onResizeStart={handleResizeStart} onReset={resetWidth} isResizing={resizingCol === key} />}
              </th>)}</tr></thead>
              <tbody>{pageRows.map(row => <tr key={row.rowNumber} className="hover:bg-raised/60 transition-colors">
                {[row.rowNumber, row.status, row.data.full_name, row.data.mobile_1,
                  [row.data.linked_party_name, row.data.linked_party_code].filter(Boolean).join(' · '), row.data.product_name,
                  row.messages.join('; ') || (row.status === 'imported' ? 'Saved successfully' : 'Ready to import')
                ].map((value, i) => <td key={COLUMNS[i][0]} className={`p-2.5 border-0 border-b border-solid border-line align-top break-words ${i === 0 || i === 3 ? 'tabular-nums' : ''} ${i === 1 && ['invalid', 'failed'].includes(row.status) ? 'text-red-500 font-semibold' : 'text-ink'}`}>{value}</td>)}
              </tr>)}{!pageRows.length && <tr><td colSpan={COLUMNS.length} className="p-8 text-center text-muted">No rows match this filter.</td></tr>}</tbody>
            </table>
            </MobileTableView>
          </div>
          <StandardTablePagination
            currentPage={currentPage}
            totalRecords={visibleRows.length}
            pageSize={pageSize === 'All' ? 100000 : Number(pageSize)}
            onPageChange={setPage}
            onPageSizeChange={(newSize) => {
              setPageSize(newSize);
              setPage(1);
            }}
            style={{ marginTop: '0.75rem', borderRadius: '8px' }}
          />
        </>}
        <div className="flex justify-end gap-2.5 mt-5">
          <button type="button" onClick={close} disabled={importing || busy} className={btnCls}>{importedCount.current ? 'Done' : 'Cancel'}</button>
          <button type="button" onClick={startImport} disabled={loading || busy || importing || !effectiveCanImport || !candidates.length} className="crm-saas-btn-primary border-0 px-3.5 py-2 text-[0.82rem] inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed tabular-nums">
            {importing ? 'Importing…' : `Import ${candidates.length} Valid Record${candidates.length === 1 ? '' : 's'}`}
          </button>
        </div>
      </div>
    </div>
  );
}
