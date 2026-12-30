'use client';

import React, { useState } from 'react';
import { X, Upload, FileSpreadsheet, AlertCircle, CheckCircle2, Loader2, Info } from 'lucide-react';
import { bulkImportEmployeesFast } from '@/app/actions/team';
import { TemplateDownloadButton, useDataPowers } from '@/components/common/TableDataActions';
import { downloadExcelTemplate } from '@/utils/excelTemplateBuilder';
import Papa from 'papaparse';

export default function BulkImportExportModal({
  isOpen,
  onClose,
  onImportComplete
}) {
  const [importFile, setImportFile] = useState(null);
  const [importing, setImporting] = useState(false);
  const [progress, setProgress] = useState({
    active: false,
    current: 0,
    total: 0,
    percentage: 0,
    currentName: '',
    createdCount: 0,
    updatedCount: 0,
    failCount: 0,
    complete: false,
    failReasons: []
  });

  const { canImport } = useDataPowers();
  if (!isOpen || !canImport) return null;

  const handleDownloadSample = async () => {
    if (!canImport) return;
    try {
      await downloadExcelTemplate({
        filename: 'employees_import_template.xlsx',
        sheetName: 'Employees',
        columns: [
          { header: 'Employee ID', key: 'emp_id', format: 'text', width: 16 },
          { header: 'Name', key: 'emp_name', required: true, width: 22 },
          { header: 'Department', key: 'emp_department', width: 18 },
          { header: 'Sub Department', key: 'emp_sub_department', width: 20 },
          { header: 'Designation', key: 'emp_designation', width: 20 },
          { header: 'Mobile', key: 'emp_mobile', format: 'text', width: 16 },
          { header: 'Alt Mobile', key: 'emp_alt_mobile', format: 'text', width: 16 },
          { header: 'Email', key: 'email', required: true, width: 28 },
          { header: 'Company', key: 'company', width: 22 },
          { header: 'Location Type', key: 'work_location_type', width: 18 },
          { header: 'Location Name', key: 'work_location_name', width: 18 },
          { header: 'Primary Reporting', key: 'primary_reporting_person', width: 26 },
          { header: 'Secondary Reporting', key: 'secondary_reporting_person', width: 26 },
          { header: 'HOD', key: 'hod_person', width: 26 },
          { header: 'Password', key: 'password', width: 16 }
        ],
        sampleRows: [
          {
            emp_id: 'EMP001',
            emp_name: 'John Doe',
            emp_department: 'Sales',
            emp_sub_department: 'Direct Sales',
            emp_designation: 'Sales Executive',
            emp_mobile: '9876543210',
            emp_alt_mobile: '',
            email: 'john@supujacreations.com',
            company: 'SuPuja Creations',
            work_location_type: 'Headquarters',
            work_location_name: 'Delhi Office',
            primary_reporting_person: 'manager@supujacreations.com',
            secondary_reporting_person: '',
            hod_person: 'hod@supujacreations.com',
            password: 'Pass@1234'
          },
          {
            emp_id: 'EMP002',
            emp_name: 'Jane Smith',
            emp_department: 'Human Resource',
            emp_sub_department: 'Talent Acquisition',
            emp_designation: 'HR Recruiter',
            emp_mobile: '9876543211',
            emp_alt_mobile: '',
            email: 'jane@supujacreations.com',
            company: 'SuPuja Creations',
            work_location_type: 'Headquarters',
            work_location_name: 'Delhi Office',
            primary_reporting_person: '',
            secondary_reporting_person: '',
            hod_person: '',
            password: 'Pass@1234'
          }
        ],
        instructions: [
          'Columns marked with * (Name, Email) are required for every row.',
          'Employee ID, Mobile, and Alt Mobile are formatted as text (@) so leading zeroes are preserved.',
          'Replace or remove the sample rows before uploading.'
        ]
      });
    } catch (err) {
      alert('Failed to download template: ' + (err?.message || 'Unknown error'));
    }
  };

  const handleFileChange = (e) => {
    if (e.target.files && e.target.files[0]) {
      setImportFile(e.target.files[0]);
    }
  };

  const runEmployeeRowsImport = async (rows) => {
    if (!rows || rows.length === 0) {
      alert("The uploaded file is empty or invalid.");
      setImporting(false);
      setProgress(prev => ({ ...prev, active: false }));
      return;
    }

    const validEmployees = rows.map(r => ({
      emp_id: r['Employee ID'] || r['emp_id'] || '',
      emp_name: r['Name'] || r['emp_name'] || '',
      emp_department: r['Department'] || r['emp_department'] || '',
      emp_sub_department: r['Sub Department'] || r['emp_sub_department'] || '',
      emp_designation: r['Designation'] || r['emp_designation'] || '',
      emp_mobile: r['Mobile'] || r['emp_mobile'] || '',
      emp_alt_mobile: r['Alt Mobile'] || r['emp_alt_mobile'] || '',
      email: r['Email'] || r['email'] || '',
      company: r['Company'] || r['company'] || 'SuPuja Creations',
      work_location_type: r['Location Type'] || r['work_location_type'] || 'Headquarters',
      work_location_name: r['Location Name'] || r['work_location_name'] || '',
      primary_reporting_person: r['Primary Reporting'] || r['primary_reporting_person'] || '',
      secondary_reporting_person: r['Secondary Reporting'] || r['secondary_reporting_person'] || '',
      hod_person: r['HOD'] || r['hod_person'] || '',
      password: r['Password'] || r['password'] || ''
    })).filter(e => e.email && e.emp_name);

    if (validEmployees.length === 0) {
      alert("No valid employee rows found. Each row requires at least a Name and Email.");
      setImporting(false);
      setProgress(prev => ({ ...prev, active: false }));
      return;
    }

    const batchSize = 10;
    let created = 0;
    let updated = 0;
    let failed = 0;
    const reasons = [];

    for (let i = 0; i < validEmployees.length; i += batchSize) {
      const batch = validEmployees.slice(i, i + batchSize);
      setProgress(prev => ({
        ...prev,
        current: i,
        total: validEmployees.length,
        percentage: Math.round((i / validEmployees.length) * 100),
        currentName: `Importing records ${i + 1} to ${Math.min(i + batchSize, validEmployees.length)}...`
      }));

      try {
        const res = await bulkImportEmployeesFast(batch);
        if (res.success) {
          created += res.createdCount || 0;
          updated += res.updatedCount || 0;
        } else {
          failed += batch.length;
          reasons.push(res.error || 'Batch import failed');
        }
      } catch (err) {
        failed += batch.length;
        reasons.push(err.message || 'Network error');
      }
    }

    setProgress({
      active: false,
      current: validEmployees.length,
      total: validEmployees.length,
      percentage: 100,
      currentName: 'Completed!',
      createdCount: created,
      updatedCount: updated,
      failCount: failed,
      complete: true,
      failReasons: reasons
    });
    setImporting(false);

    if (onImportComplete) {
      onImportComplete();
    }
  };

  const handleStartImport = async () => {
    if (!canImport || !importFile) return;

    const isCsv = /\.(csv)$/i.test(importFile.name);
    setImporting(true);
    setProgress({
      active: true,
      current: 0,
      total: 0,
      percentage: 0,
      currentName: isCsv ? 'Parsing CSV...' : 'Parsing Excel...',
      createdCount: 0,
      updatedCount: 0,
      failCount: 0,
      complete: false,
      failReasons: []
    });

    if (!isCsv) {
      try {
        const ExcelMod = await import('exceljs');
        const ExcelJS = ExcelMod.default || ExcelMod;
        const wb = new ExcelJS.Workbook();
        await wb.xlsx.load(await importFile.arrayBuffer());
        const ws = wb.worksheets.find((s) => s.name !== 'Instructions' && s.state === 'visible') || wb.worksheets[0];
        if (!ws) {
          alert('No worksheet found in the Excel file.');
          setImporting(false);
          setProgress(prev => ({ ...prev, active: false }));
          return;
        }
        const toCellText = (val) => {
          if (val === null || val === undefined) return '';
          if (val instanceof Date) return val.toISOString().slice(0, 10);
          if (typeof val === 'object') {
            if (Array.isArray(val.richText)) return val.richText.map((p) => p.text).join('').trim();
            if (val.text !== undefined) return String(val.text).trim();
            if (val.result !== undefined) return String(val.result).trim();
            return '';
          }
          return String(val).trim();
        };
        const headerMap = {};
        ws.getRow(1).eachCell((cell, colNumber) => {
          const cleaned = toCellText(cell.value).replace(/\s*\*$/, '').trim();
          if (cleaned) headerMap[colNumber] = cleaned;
        });
        const rows = [];
        ws.eachRow((row, rowNumber) => {
          if (rowNumber === 1) return;
          const obj = {};
          let hasValue = false;
          Object.entries(headerMap).forEach(([colNumber, header]) => {
            const text = toCellText(row.getCell(Number(colNumber)).value);
            if (text) hasValue = true;
            obj[header] = text;
          });
          if (hasValue) rows.push(obj);
        });
        await runEmployeeRowsImport(rows);
      } catch (err) {
        alert('Failed to parse Excel file: ' + (err?.message || 'Unknown error'));
        setImporting(false);
        setProgress(prev => ({ ...prev, active: false }));
      }
      return;
    }

    Papa.parse(importFile, {
      header: true,
      skipEmptyLines: true,
      transformHeader: (h) => String(h || '').replace(/\s*\*$/, '').trim(),
      complete: async (results) => {
        await runEmployeeRowsImport(results.data);
      },
      error: (err) => {
        alert("Failed to parse CSV: " + err.message);
        setImporting(false);
        setProgress(prev => ({ ...prev, active: false }));
      }
    });
  };

  return (
    <div className="crm-saas-modal-backdrop z-[1060]">
      <div className="crm-saas-modal w-full max-w-[560px] overflow-hidden p-0">
        {/* Header */}
        <div className="flex items-center justify-between border-0 border-b border-solid border-line bg-raised px-6 py-5">
          <div>
            <h3 className="m-0 flex items-center gap-2 text-[1.1rem] font-bold text-ink">
              <FileSpreadsheet size={20} className="shrink-0 text-emerald-600" />
              Bulk Import Users (Excel / CSV)
            </h3>
            <p className="m-0 mt-1 text-[0.8rem] text-muted">
              Quickly create or update multiple employee accounts using Excel (.xlsx) or CSV (.csv)
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="cursor-pointer rounded-md border-0 bg-transparent p-1.5 text-muted transition-colors hover:bg-surface hover:text-ink"
          >
            <X size={18} />
          </button>
        </div>

        {/* Content */}
        <div className="p-6">
          {/* Sample Download Banner */}
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-[10px] border border-solid border-line bg-raised px-4 py-3.5">
            <div className="flex items-center gap-2.5">
              <Info size={18} className="shrink-0 text-accent" />
              <div>
                <div className="text-[0.8rem] font-semibold text-ink">Need the Import Template?</div>
                <div className="text-[0.74rem] text-muted">Download formatted Excel (.xlsx) template with required headers</div>
              </div>
            </div>
            <TemplateDownloadButton label="Download Template (.xlsx)" onClick={handleDownloadSample} />
          </div>

          {/* Upload Area */}
          <div className="mb-5 rounded-xl border-2 border-dashed border-line-strong bg-raised/60 px-6 py-8 text-center">
            <Upload size={32} className="mx-auto mb-3 text-muted" />
            <div className="mb-1 text-[0.86rem] font-semibold text-ink">
              Select Excel (.xlsx) or CSV (.csv) File to Upload
            </div>
            <div className="mb-4 text-[0.75rem] text-muted">
              Supported formats: .xlsx, .xls, .csv (UTF-8 encoding)
            </div>

            <input
              type="file"
              accept=".xlsx,.xls,.csv"
              onChange={handleFileChange}
              id="csvFileInput"
              className="hidden border-0"
            />
            <label
              htmlFor="csvFileInput"
              className="inline-block cursor-pointer rounded-lg border border-solid border-line bg-surface px-5 py-2 text-[0.8rem] font-semibold text-ink transition-colors hover:bg-raised"
            >
              {importFile ? importFile.name : 'Choose File'}
            </label>
          </div>

          {/* Progress / Status */}
          {progress.active && (
            <div className="mb-5">
              <div className="mb-1.5 flex justify-between text-[0.78rem] text-muted tabular-nums">
                <span>{progress.currentName}</span>
                <span>{progress.percentage}%</span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-line">
                <div
                  className="h-full bg-emerald-600 transition-[width] duration-200 ease-out"
                  style={{ width: `${progress.percentage}%` }}
                />
              </div>
            </div>
          )}

          {progress.complete && (
            <div className="mb-5 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-solid border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-[0.8rem] text-emerald-600 tabular-nums">
              <div className="flex items-center gap-2">
                <CheckCircle2 size={18} className="shrink-0" />
                <span>Import Finished! Created: <strong>{progress.createdCount}</strong>, Updated: <strong>{progress.updatedCount}</strong></span>
              </div>
              {progress.failCount > 0 && (
                <span className="font-semibold text-red-600 tabular-nums">Failed: {progress.failCount}</span>
              )}
            </div>
          )}

          {/* Actions */}
          <div className="flex justify-end gap-3">
            <button
              type="button"
              onClick={onClose}
              className="crm-saas-btn-secondary cursor-pointer border border-solid border-line px-4 py-2 text-[0.82rem]"
            >
              Close
            </button>

            <button
              type="button"
              disabled={!importFile || importing}
              onClick={handleStartImport}
              className="flex cursor-pointer items-center gap-2 rounded-xl border-0 bg-emerald-600 px-5 py-2 text-[0.82rem] font-semibold text-white shadow-sm transition-colors hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {importing ? <Loader2 size={16} className="spin" /> : <Upload size={16} />}
              {importing ? 'Importing Records...' : 'Start Import'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
