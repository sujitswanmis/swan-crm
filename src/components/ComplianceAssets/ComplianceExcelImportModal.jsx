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

import { DetailGrid } from './ComplianceRecordTiles';
import { TemplateDownloadButton, useDataPowers } from '@/components/common/TableDataActions';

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
  allowedDatasets = [],
  branches = [],
  employees = [],
  assets = [],
  customCategories = { licenses: [], contracts: [], assets: [] },
  onClose,
  onImported,
  onToast,
}) {
  const options = DATASET_OPTIONS.filter(opt => opt.key === 'master' ? allowedDatasets.length === 6 : allowedDatasets.includes(opt.key));
  const { canImport } = useDataPowers();
  const [datasetKey, setDatasetKey] = useState(options.some(opt => opt.key === initialDataset) ? initialDataset : options[0]?.key);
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
    if (!canImport) return;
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
    if (!canImport || flatSummary.valid === 0) return;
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
    <div className="fixed inset-0 bg-slate-950/50 backdrop-blur-[2px] z-[1300] flex items-center justify-center p-4">
      <div className="bg-[var(--spc-view-surface,#fff)] text-[var(--spc-view-text,#0f172a)] border border-solid border-[var(--spc-view-border,#e2e8f0)] rounded-2xl w-full max-w-[840px] max-h-[90vh] overflow-y-auto p-6 shadow-2xl">
        <div className="flex justify-between items-center pb-4 mb-4 border-0 border-b border-solid border-[var(--spc-view-border,#e2e8f0)]">
          <div className="flex items-center gap-2.5">
            <span className="w-9 h-9 rounded-xl bg-teal-50 text-teal-700 inline-flex items-center justify-center shrink-0">
              <FileSpreadsheet size={18} />
            </span>
            <h3 className="m-0 text-base font-extrabold tracking-tight">Import Excel / CSV — Compliance &amp; Assets</h3>
          </div>
          <button type="button" onClick={onClose} className="w-8 h-8 rounded-lg inline-flex items-center justify-center bg-transparent hover:bg-[var(--spc-view-raised,#f1f5f9)] border-0 cursor-pointer text-[var(--spc-view-muted,#64748b)]"><X size={18} /></button>
        </div>

        <div className="grid grid-cols-[1fr_auto] gap-3 items-end mb-4">
          <div>
            <label className="block text-[11px] font-semibold text-[var(--spc-view-muted,#475569)] mb-1">Target Tab / Dataset</label>
            <select
              value={datasetKey}
              onChange={(e) => {
                setDatasetKey(e.target.value);
                setParsed(null);
                setParseErr('');
                setFileName('');
                setResultReport(null);
              }}
              className="w-full px-3 py-2 rounded-xl border border-solid border-[var(--spc-view-border,#cbd5e1)] text-[13px] bg-[var(--spc-view-surface,#fff)] text-[var(--spc-view-text,#0f172a)] focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
            >
              {options.map((opt) => (
                <option key={opt.key} value={opt.key}>{opt.label}</option>
              ))}
            </select>
          </div>
          <TemplateDownloadButton
            label="Sample Template (.xlsx)"
            onClick={() => downloadImportTemplateExcel(datasetKey, { branches, employees, assets, customCategories })}
          />
        </div>

        {!canImport && (
          <div className="p-3.5 rounded-xl bg-amber-50 border border-solid border-amber-200 text-amber-800 text-xs font-semibold mb-4">
            Bulk Import permission (Additional Powers) is disabled for your account. Contact an administrator to enable Data Import.
          </div>
        )}

        <div className="border-[1.5px] border-dashed border-[var(--spc-view-border,#cbd5e1)] rounded-2xl p-6 text-center bg-[var(--spc-view-raised,#f8fafc)]/70 mb-4">
          <div className="text-sm font-bold text-[var(--spc-view-text,#0f172a)] mb-1.5">
            {fileName ? `Selected: ${fileName}` : `Upload .xlsx or .csv for ${schema?.label || 'Master Multi-Sheet Workbook'}`}
          </div>
          <div className="text-xs text-[var(--spc-view-muted,#64748b)] mb-4">
            Dates evaluated in IST (YYYY-MM-DD or DD-MM-YYYY). Existing Reference No / Asset Tag rows update safely without duplicates.
          </div>
          <label className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold shadow-sm transition-colors ${!canImport ? 'opacity-50 pointer-events-none' : 'cursor-pointer'}`}>
            <Upload size={14} /> Choose Excel / CSV File
            <input type="file" disabled={!canImport} accept=".xlsx,.xls,.csv" className="hidden" onChange={handleFileChange} />
          </label>
        </div>

        {parseErr && (
          <div className="p-3.5 rounded-xl bg-red-50 border border-solid border-red-200 text-red-800 text-xs font-semibold mb-4">
            {parseErr}
          </div>
        )}

        {resultReport && (
          <div className="p-3.5 rounded-xl bg-emerald-50 border border-solid border-emerald-200 text-emerald-900 text-xs mb-4">
            <div className="flex items-center gap-1.5 font-bold mb-1">
              <CheckCircle2 size={15} /> Import Summary: {resultReport.created} Created · {resultReport.updated} Updated · {resultReport.skipped} Skipped
            </div>
            {resultReport.errors.length > 0 && (
              <ul className="mt-1.5 mb-0 pl-5 text-red-800 text-[11px]">
                {resultReport.errors.map((e, i) => <li key={i}>{e}</li>)}
              </ul>
            )}
          </div>
        )}

        {parsed && flatSummary.groups.length > 0 && (
          <div className="flex flex-col gap-3.5">
            <div className="flex justify-between items-center flex-wrap gap-2 px-3.5 py-2.5 rounded-xl bg-[var(--spc-view-raised,#f1f5f9)] border border-solid border-[var(--spc-view-border,#e2e8f0)] text-xs font-semibold tabular-nums">
              <span>Parsed Rows: {flatSummary.total} · Ready to Import: {flatSummary.valid}</span>
              {flatSummary.invalid > 0 && (
                <span className="text-red-700 inline-flex items-center gap-1">
                  <AlertTriangle size={13} /> {flatSummary.invalid} Invalid (will be skipped)
                </span>
              )}
            </div>

            {flatSummary.groups.map((grp) => {
              const cols = COMPLIANCE_IMPORT_SCHEMAS[grp.key]?.columns?.slice(0, 6) || [];
              return (
                <div key={grp.key}>
                  <DetailGrid key={fileName + grp.key} name={`preview-${grp.key}`}
                    title={`${grp.label} · ${grp.validRows.length} valid / ${grp.rows.length} total`}
                    rows={grp.rows} columns={[
                      { key: '_rowNumber', header: 'Row', width: 74 }, ...cols,
                      { key: '_errors', header: 'Validation', render: row => row._errors?.length ? row._errors.join(', ') : 'OK' },
                    ]} />
                </div>
              );
            })}
          </div>
        )}

        <div className="flex justify-end gap-2.5 mt-5 pt-4 border-0 border-t border-solid border-[var(--spc-view-border,#e2e8f0)]">
          <button type="button" onClick={onClose} className="px-4 py-2 rounded-xl border border-solid border-[var(--spc-view-border,#cbd5e1)] bg-[var(--spc-view-surface,#fff)] hover:bg-[var(--spc-view-raised,#f8fafc)] text-[var(--spc-view-text,#0f172a)] text-xs font-semibold cursor-pointer transition-colors">
            Close
          </button>
          <button
            type="button"
            disabled={!canImport || importing || flatSummary.valid === 0}
            onClick={handleRunImport}
            className={`px-4 py-2 rounded-xl border-0 bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold cursor-pointer shadow-sm transition-colors ${
              !canImport || importing || flatSummary.valid === 0 ? 'opacity-50 cursor-not-allowed' : 'opacity-100'
            }`}
          >
            {importing ? 'Importing...' : `Import ${flatSummary.valid} Valid Row(s)`}
          </button>
        </div>
      </div>
    </div>
  );
}
