'use client';

import React, { useMemo, useState } from 'react';
import { Upload, Download, X, CheckCircle2, AlertTriangle, FileSpreadsheet } from 'lucide-react';
import {
  importAssetCustodyBulk,
  importCompanyAssetsBulk,
  importComplianceItemsBulk,
  importMaintenanceLogsBulk,
  importMonthlyBillingBulk,
} from '@/app/actions/complianceAssets';
import {
  COMPLIANCE_IMPORT_SCHEMAS,
  downloadImportTemplateExcel,
  parseSpreadsheetImportFile,
} from './ComplianceAssetsExcelExport';

const DATASET_OPTIONS = [
  { key: 'licenses', label: 'Licenses & Compliance' },
  { key: 'contracts', label: 'Contracts & Renewals' },
  { key: 'monthly_billing', label: 'Monthly Telecom / Utility Bills' },
  { key: 'assets', label: 'Company Assets Register' },
  { key: 'custody', label: 'Issue & Custody (Bulk by Emp ID)' },
  { key: 'maintenance', label: 'Maintenance Logs' },
  { key: 'master', label: 'Master Multi-Sheet Workbook (.xlsx)' },
];

export default function ComplianceExcelImportModal({
  tenantId,
  initialDataset = 'assets',
  branches = [],
  employees = [],
  assets = [],
  customCategories = { licenses: [], contracts: [], assets: [] },
  onClose,
  onImported,
  onToast,
}) {
  const [datasetKey, setDatasetKey] = useState(initialDataset || 'assets');
  const [fileName, setFileName] = useState('');
  const [parsed, setParsed] = useState(null); // { isMaster, datasets }
  const [parseErr, setParseErr] = useState('');
  const [importing, setImporting] = useState(false);
  const [resultReport, setResultReport] = useState(null);

  const schema = COMPLIANCE_IMPORT_SCHEMAS[datasetKey] || null;

  const flatSummary = useMemo(() => {
    if (!parsed?.datasets) return { total: 0, valid: 0, invalid: 0, groups: [] };
    const groups = [];
    let total = 0;
    let valid = 0;
    let invalid = 0;
    for (const [k, rows] of Object.entries(parsed.datasets)) {
      if (!Array.isArray(rows) || rows.length === 0) continue;
      const vRows = rows.filter((r) => !r._errors || r._errors.length === 0);
      const iRows = rows.filter((r) => r._errors && r._errors.length > 0);
      total += rows.length;
      valid += vRows.length;
      invalid += iRows.length;
      groups.push({ key: k, label: COMPLIANCE_IMPORT_SCHEMAS[k]?.label || k, rows, validRows: vRows, invalidRows: iRows });
    }
    return { total, valid, invalid, groups };
  }, [parsed]);

  const handleFileChange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFileName(file.name);
    setParseErr('');
    setResultReport(null);
    try {
      const out = await parseSpreadsheetImportFile(file, datasetKey);
      const count = Object.values(out.datasets || {}).reduce((s, arr) => s + (arr?.length || 0), 0);
      if (count === 0) {
        setParseErr('No readable rows found. Download the Sample Template and verify column headers.');
        setParsed(null);
      } else {
        setParsed(out);
      }
    } catch (err) {
      setParseErr(err?.message || 'Could not parse Excel / CSV file.');
      setParsed(null);
    } finally {
      e.target.value = '';
    }
  };

  const handleRunImport = async () => {
    if (flatSummary.valid === 0) return;
    setImporting(true);
    setResultReport(null);
    try {
      let totalCreated = 0;
      let totalUpdated = 0;
      let totalSkipped = flatSummary.invalid;
      const allErrors = [];

      const ds = parsed.datasets || {};
      if (Array.isArray(ds.licenses) && ds.licenses.some((r) => !r._errors?.length)) {
        const res = await importComplianceItemsBulk({
          rows: ds.licenses.filter((r) => !r._errors?.length),
          defaultKind: 'LICENSE',
          requestedTenantId: tenantId,
        });
        if (!res.success) allErrors.push(res.error || 'Licenses import failed.');
        else {
          totalCreated += res.importedCount || 0;
          totalUpdated += res.updatedCount || 0;
          totalSkipped += res.skippedCount || 0;
          if (Array.isArray(res.errors)) allErrors.push(...res.errors);
        }
      }
      if (Array.isArray(ds.contracts) && ds.contracts.some((r) => !r._errors?.length)) {
        const res = await importComplianceItemsBulk({
          rows: ds.contracts.filter((r) => !r._errors?.length),
          defaultKind: 'CONTRACT',
          requestedTenantId: tenantId,
        });
        if (!res.success) allErrors.push(res.error || 'Contracts import failed.');
        else {
          totalCreated += res.importedCount || 0;
          totalUpdated += res.updatedCount || 0;
          totalSkipped += res.skippedCount || 0;
          if (Array.isArray(res.errors)) allErrors.push(...res.errors);
        }
      }
      if (Array.isArray(ds.assets) && ds.assets.some((r) => !r._errors?.length)) {
        const res = await importCompanyAssetsBulk({
          rows: ds.assets.filter((r) => !r._errors?.length),
          requestedTenantId: tenantId,
        });
        if (!res.success) allErrors.push(res.error || 'Assets import failed.');
        else {
          totalCreated += res.importedCount || 0;
          totalUpdated += res.updatedCount || 0;
          totalSkipped += res.skippedCount || 0;
          if (Array.isArray(res.errors)) allErrors.push(...res.errors);
        }
      }
      if (Array.isArray(ds.custody) && ds.custody.some((r) => !r._errors?.length)) {
        const res = await importAssetCustodyBulk({
          rows: ds.custody.filter((r) => !r._errors?.length),
          requestedTenantId: tenantId,
        });
        if (!res.success) allErrors.push(res.error || 'Custody import failed.');
        else {
          totalCreated += res.importedCount || 0;
          totalUpdated += res.updatedCount || 0;
          totalSkipped += res.skippedCount || 0;
          if (Array.isArray(res.errors)) allErrors.push(...res.errors);
        }
      }
      if (Array.isArray(ds.maintenance) && ds.maintenance.some((r) => !r._errors?.length)) {
        const res = await importMaintenanceLogsBulk({
          rows: ds.maintenance.filter((r) => !r._errors?.length),
          requestedTenantId: tenantId,
        });
        if (!res.success) allErrors.push(res.error || 'Maintenance import failed.');
        else {
          totalCreated += res.importedCount || 0;
          totalUpdated += res.updatedCount || 0;
          totalSkipped += res.skippedCount || 0;
          if (Array.isArray(res.errors)) allErrors.push(...res.errors);
        }
      }
      if (Array.isArray(ds.monthly_billing) && ds.monthly_billing.some((r) => !r._errors?.length)) {
        const res = await importMonthlyBillingBulk({
          rows: ds.monthly_billing.filter((r) => !r._errors?.length),
          requestedTenantId: tenantId,
        });
        if (!res.success) allErrors.push(res.error || 'Monthly billing import failed.');
        else {
          totalCreated += res.created || 0;
          totalUpdated += res.updated || 0;
          totalSkipped += res.skipped || 0;
          if (Array.isArray(res.errors)) allErrors.push(...res.errors);
        }
      }

      setResultReport({
        created: totalCreated,
        updated: totalUpdated,
        skipped: totalSkipped,
        errors: allErrors.slice(0, 20),
      });

      if (onToast) {
        onToast(`Excel Import complete: ${totalCreated} created, ${totalUpdated} updated, ${totalSkipped} skipped.`, 'success');
      }
      if (onImported) await onImported();
    } finally {
      setImporting(false);
    }
  };

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.58)', zIndex: 1300, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
      <div style={{ background: 'var(--spc-view-surface, #fff)', color: 'var(--spc-view-ink, #0f172a)', borderRadius: 14, width: '100%', maxWidth: 820, maxHeight: '90vh', overflowY: 'auto', padding: 20, boxShadow: '0 24px 60px rgba(0,0,0,0.35)' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <FileSpreadsheet size={18} color="#0f766e" />
            <h3 style={{ margin: 0, fontSize: 16, fontWeight: 800 }}>Import Excel / CSV — Compliance &amp; Assets</h3>
          </div>
          <button type="button" onClick={onClose} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#64748b' }}><X size={18} /></button>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: 10, alignItems: 'end', marginBottom: 14 }}>
          <div>
            <label style={{ display: 'block', fontSize: 11, fontWeight: 700, marginBottom: 4 }}>Target Tab / Dataset</label>
            <select
              value={datasetKey}
              onChange={(e) => {
                setDatasetKey(e.target.value);
                setParsed(null);
                setParseErr('');
                setFileName('');
                setResultReport(null);
              }}
              style={{ width: '100%', padding: '8px 10px', borderRadius: 8, border: '1px solid var(--spc-view-border, #cbd5e1)', fontSize: 13, background: 'var(--spc-view-surface, #fff)', color: 'var(--spc-view-ink, #0f172a)' }}
            >
              {DATASET_OPTIONS.map((opt) => (
                <option key={opt.key} value={opt.key}>{opt.label}</option>
              ))}
            </select>
          </div>
          <button
            type="button"
            onClick={() => downloadImportTemplateExcel(datasetKey, { branches, employees, assets, customCategories })}
            style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '9px 14px', borderRadius: 8, border: '1px solid #0f766e', background: '#f0fdfa', color: '#0f766e', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}
          >
            <Download size={14} /> Sample Template (.xlsx)
          </button>
        </div>

        <div style={{ border: '1.5px dashed #cbd5e1', borderRadius: 10, padding: 16, textAlign: 'center', background: 'var(--spc-view-bg, #f8fafc)', marginBottom: 14 }}>
          <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 6 }}>
            {fileName ? `Selected: ${fileName}` : `Upload .xlsx or .csv for ${schema?.label || 'Master Multi-Sheet Workbook'}`}
          </div>
          <div style={{ fontSize: 11, color: '#64748b', marginBottom: 10 }}>
            Dates evaluated in IST (YYYY-MM-DD or DD-MM-YYYY). Existing Reference No / Asset Tag rows update safely without duplicates.
          </div>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '8px 16px', borderRadius: 8, background: '#1e3a8a', color: '#fff', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>
            <Upload size={14} /> Choose Excel / CSV File
            <input type="file" accept=".xlsx,.xls,.csv" style={{ display: 'none' }} onChange={handleFileChange} />
          </label>
        </div>

        {parseErr && (
          <div style={{ padding: 12, borderRadius: 8, background: '#fef2f2', border: '1px solid #fecaca', color: '#991b1b', fontSize: 12, fontWeight: 600, marginBottom: 12 }}>
            {parseErr}
          </div>
        )}

        {resultReport && (
          <div style={{ padding: 12, borderRadius: 10, background: '#ecfdf5', border: '1px solid #a7f3d0', color: '#065f46', fontSize: 12, marginBottom: 12 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 800, marginBottom: 4 }}>
              <CheckCircle2 size={15} /> Import Summary: {resultReport.created} Created · {resultReport.updated} Updated · {resultReport.skipped} Skipped
            </div>
            {resultReport.errors.length > 0 && (
              <ul style={{ margin: '6px 0 0', paddingLeft: 18, color: '#991b1b', fontSize: 11 }}>
                {resultReport.errors.map((e, i) => <li key={i}>{e}</li>)}
              </ul>
            )}
          </div>
        )}

        {parsed && flatSummary.groups.length > 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, padding: '8px 12px', borderRadius: 8, background: '#f1f5f9', fontSize: 12, fontWeight: 700 }}>
              <span>Parsed Rows: {flatSummary.total} · Ready to Import: {flatSummary.valid}</span>
              {flatSummary.invalid > 0 && (
                <span style={{ color: '#b91c1c', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  <AlertTriangle size={13} /> {flatSummary.invalid} Invalid (will be skipped)
                </span>
              )}
            </div>

            {flatSummary.groups.map((grp) => {
              const cols = COMPLIANCE_IMPORT_SCHEMAS[grp.key]?.columns?.slice(0, 6) || [];
              return (
                <div key={grp.key} style={{ border: '1px solid var(--spc-view-border, #e2e8f0)', borderRadius: 10, overflow: 'hidden' }}>
                  <div style={{ padding: '8px 12px', background: '#f8fafc', fontWeight: 800, fontSize: 12, borderBottom: '1px solid var(--spc-view-border, #e2e8f0)' }}>
                    {grp.label} — {grp.validRows.length} valid / {grp.rows.length} total
                  </div>
                  <div style={{ maxHeight: 220, overflow: 'auto' }}>
                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 11 }}>
                      <thead>
                        <tr style={{ borderBottom: '1px solid var(--spc-view-border, #e2e8f0)', textAlign: 'left', color: '#64748b' }}>
                          <th style={{ padding: '6px 8px' }}>Row</th>
                          {cols.map((c) => <th key={c.key} style={{ padding: '6px 8px' }}>{c.header}</th>)}
                          <th style={{ padding: '6px 8px' }}>Validation</th>
                        </tr>
                      </thead>
                      <tbody>
                        {grp.rows.slice(0, 25).map((r) => {
                          const hasErr = r._errors && r._errors.length > 0;
                          return (
                            <tr key={r._rowNumber} style={{ borderBottom: '1px solid var(--spc-view-border, #e2e8f0)', background: hasErr ? '#fef2f2' : 'transparent' }}>
                              <td style={{ padding: '5px 8px', fontWeight: 700 }}>{r._rowNumber}</td>
                              {cols.map((c) => <td key={c.key} style={{ padding: '5px 8px' }}>{String(r[c.key] ?? '—').slice(0, 32)}</td>)}
                              <td style={{ padding: '5px 8px', fontWeight: 700, color: hasErr ? '#b91c1c' : '#15803d' }}>
                                {hasErr ? r._errors.join(', ') : 'OK'}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 16 }}>
          <button type="button" onClick={onClose} style={{ padding: '8px 14px', borderRadius: 8, border: '1px solid var(--spc-view-border, #cbd5e1)', background: 'transparent', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}>
            Close
          </button>
          <button
            type="button"
            disabled={importing || flatSummary.valid === 0}
            onClick={handleRunImport}
            style={{ padding: '8px 16px', borderRadius: 8, border: 'none', background: '#0f766e', color: '#fff', fontSize: 12, fontWeight: 700, cursor: 'pointer', opacity: importing || flatSummary.valid === 0 ? 0.5 : 1 }}
          >
            {importing ? 'Importing...' : `Import ${flatSummary.valid} Valid Row(s)`}
          </button>
        </div>
      </div>
    </div>
  );
}
