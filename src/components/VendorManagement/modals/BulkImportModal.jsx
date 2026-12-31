'use client';

import React, { useState } from 'react';
import { Download, Upload, X } from 'lucide-react';
import { BULK_IMPORT_SCHEMAS, downloadVendorExcelSheet, parseExcelUploadFile } from '@/lib/vendorExcelUtils';
import { bulkImportVendorEntities } from '@/app/actions/vendorPhase234';
import styles from '../VendorManagement.module.css';

export default function BulkImportModal({ entity = 'materials', tenantId, onDone, onClose, notify }) {
  const schema = BULK_IMPORT_SCHEMAS[entity] || BULK_IMPORT_SCHEMAS.materials;
  const [rows, setRows] = useState([]);
  const [busy, setBusy] = useState(false);

  const handleDownloadTemplate = async () => {
    await downloadVendorExcelSheet({
      filename: `${entity}_import_template.xlsx`,
      sheetName: schema.label,
      columns: schema.columns,
      rows: [schema.sample],
    });
  };

  const handleFile = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const parsed = await parseExcelUploadFile(file);
      setRows(parsed);
      notify(`Parsed ${parsed.length} row(s). Review & click Import.`);
    } catch (err) {
      notify(err?.message || 'Could not parse Excel file.', 'error');
    }
  };

  const handleImport = async () => {
    setBusy(true);
    const res = await bulkImportVendorEntities({ entity, rows }, tenantId);
    setBusy(false);
    if (!res?.success) return notify(res?.error || 'Import failed', 'error');
    notify(`Imported ${res.imported}/${res.total} row(s)!${res.errors?.length ? ` (${res.errors.length} skipped)` : ''}`, res.errors?.length ? 'warn' : 'ok');
    onDone();
  };

  return (
    <div className={styles.modalBackdrop} onClick={onClose}>
      <div className={styles.modalCard} style={{ width: 'min(640px, 96vw)' }} onClick={(e) => e.stopPropagation()}>
        <div className={styles.modalHeader}>
          <h3 className={styles.panelTitle}>Bulk Excel Import — {schema.label}</h3>
          <button type="button" className={styles.btn} onClick={onClose}><X size={14} /></button>
        </div>
        <div className={styles.modalBody} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <button type="button" className={styles.btn} style={{ alignSelf: 'flex-start' }} onClick={handleDownloadTemplate}>
            <Download size={14} /> Download Sample Template (.xlsx)
          </button>
          <input className={styles.input} type="file" accept=".xlsx" onChange={handleFile} />
          {rows.length > 0 && (
            <div style={{ fontSize: 12.5, background: '#f8fafc', padding: 10, borderRadius: 9, border: '1px solid #e2e8f0' }}>
              <strong>{rows.length} row(s) ready to upsert.</strong> Sample first row:
              <pre style={{ fontSize: 11, margin: '6px 0 0', overflowX: 'auto' }}>{JSON.stringify(rows[0], null, 2)}</pre>
            </div>
          )}
        </div>
        <div className={styles.modalFooter}>
          <button type="button" className={styles.btn} onClick={onClose}>Cancel</button>
          <button type="button" className={`${styles.btn} ${styles.btnPrimary}`} disabled={busy || rows.length === 0} onClick={handleImport}>
            <Upload size={14} /> {busy ? 'Importing...' : `Import ${rows.length} Row(s)`}
          </button>
        </div>
      </div>
    </div>
  );
}
