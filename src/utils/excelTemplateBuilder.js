/**
 * Formatted .xlsx import template generator (powered by exceljs).
 * - Bold dark-slate header row with `*` marker for required columns
 * - Frozen top row & auto-fitted column widths
 * - Text format (`@`) automatically locked on phone/mobile/GST/PAN/PIN/code columns
 *   so Excel never converts Indian numbers into 9.87E+09 or strips leading zeroes.
 * - Optional Instructions worksheet.
 */

const TEXT_COLUMN_REGEX = /phone|mobile|whatsapp|contact|gst|pan|pin|zip|code|aadhaar|ifsc|account|serial|imei|tag/i;

function sanitizeSheetName(name = 'Template') {
  const cleaned = String(name || 'Template')
    .replace(/[\\/*?:[\]]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return (cleaned || 'Template').slice(0, 31);
}

function normalizeColumn(col, idx) {
  if (typeof col === 'string') {
    const rawHeader = col.trim();
    const isReq = rawHeader.endsWith('*');
    const cleanHeader = isReq ? rawHeader.slice(0, -1).trim() : rawHeader;
    const key = cleanHeader.toLowerCase().replace(/[^a-z0-9]+/g, '_') || `col_${idx}`;
    return {
      header: cleanHeader || `Column ${idx + 1}`,
      key,
      width: undefined,
      required: isReq,
      format: TEXT_COLUMN_REGEX.test(cleanHeader) ? 'text' : undefined
    };
  }
  const header = String(col?.header || col?.label || col?.key || `Column ${idx + 1}`).trim();
  const key = String(col?.key || header.toLowerCase().replace(/[^a-z0-9]+/g, '_') || `col_${idx}`);
  const required = Boolean(col?.required);
  const format =
    col?.format || (TEXT_COLUMN_REGEX.test(`${header} ${key}`) ? 'text' : undefined);
  return {
    header: header.replace(/\s*\*$/, '').trim() || `Column ${idx + 1}`,
    key,
    width: Number.isFinite(col?.width) ? col.width : undefined,
    required,
    format
  };
}

export async function buildExcelTemplateBuffer({
  sheetName = 'Template',
  columns = [],
  sampleRows = [],
  instructions = []
} = {}) {
  const ExcelJS = (await import('exceljs')).default;
  const wb = new ExcelJS.Workbook();
  wb.creator = 'SPC Workspace';
  wb.created = new Date();

  const normalizedCols = columns.map(normalizeColumn);
  const ws = wb.addWorksheet(sanitizeSheetName(sheetName), {
    views: [{ state: 'frozen', ySplit: 1 }]
  });

  ws.columns = normalizedCols.map((col) => {
    const displayHeader = col.required ? `${col.header} *` : col.header;
    let maxLen = displayHeader.length;
    for (const row of sampleRows) {
      const val = Array.isArray(row) ? row[normalizedCols.indexOf(col)] : row?.[col.key] ?? row?.[col.header];
      if (val !== undefined && val !== null) {
        maxLen = Math.max(maxLen, String(val).length);
      }
    }
    const width = Math.min(42, Math.max(col.width || 16, maxLen + 5));
    return {
      header: displayHeader,
      key: col.key,
      width,
      style: col.format === 'text' ? { numFmt: '@' } : undefined
    };
  });

  // Style header row
  const headerRow = ws.getRow(1);
  headerRow.height = 26;
  headerRow.eachCell((cell, colNumber) => {
    const colMeta = normalizedCols[colNumber - 1];
    cell.font = { bold: true, size: 11, color: { argb: 'FFFFFFFF' } };
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: colMeta?.required ? 'FF1E293B' : 'FF334155' }
    };
    cell.alignment = { vertical: 'middle', horizontal: 'left', wrapText: false };
    cell.border = {
      top: { style: 'thin', color: { argb: 'FF0F172A' } },
      bottom: { style: 'medium', color: { argb: 'FF0F172A' } },
      left: { style: 'thin', color: { argb: 'FF475569' } },
      right: { style: 'thin', color: { argb: 'FF475569' } }
    };
  });

  // Add subtle example sample rows
  sampleRows.forEach((rawRow) => {
    let rowValues;
    if (Array.isArray(rawRow)) {
      rowValues = rawRow.map((v, i) =>
        normalizedCols[i]?.format === 'text' && v !== null && v !== undefined ? String(v) : v
      );
    } else if (rawRow && typeof rawRow === 'object') {
      rowValues = {};
      for (const col of normalizedCols) {
        const val = rawRow[col.key] !== undefined ? rawRow[col.key] : rawRow[col.header];
        if (val !== undefined) {
          rowValues[col.key] = col.format === 'text' && val !== null ? String(val) : val;
        }
      }
    }
    if (!rowValues) return;
    const row = ws.addRow(rowValues);
    row.height = 21;
    row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
      if (normalizedCols[colNumber - 1]?.format === 'text') {
        cell.numFmt = '@';
      }
      cell.font = { italic: true, size: 10, color: { argb: 'FF475569' } };
      cell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FFF8FAFC' }
      };
      cell.alignment = { vertical: 'middle', horizontal: 'left' };
      cell.border = {
        bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        left: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        right: { style: 'thin', color: { argb: 'FFE2E8F0' } }
      };
    });
  });

  // Optional Instructions sheet
  if (Array.isArray(instructions) && instructions.length > 0) {
    const infoSheet = wb.addWorksheet('Instructions');
    infoSheet.columns = [
      { header: '#', key: 'idx', width: 6 },
      { header: 'Guideline', key: 'note', width: 80 }
    ];
    const hdr = infoSheet.getRow(1);
    hdr.height = 24;
    hdr.eachCell((cell) => {
      cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E293B' } };
      cell.alignment = { vertical: 'middle', horizontal: 'left' };
    });
    instructions.forEach((note, i) => {
      const r = infoSheet.addRow({ idx: i + 1, note: String(note || '') });
      r.getCell(2).alignment = { vertical: 'middle', horizontal: 'left', wrapText: true };
    });
  }

  return wb.xlsx.writeBuffer();
}

export async function downloadExcelTemplate({
  filename = 'template.xlsx',
  sheetName = 'Template',
  columns = [],
  sampleRows = [],
  instructions = []
} = {}) {
  const safeName = String(filename || 'template.xlsx').replace(/\.csv$/i, '.xlsx');
  const finalName = /\.xlsx$/i.test(safeName) ? safeName : `${safeName}.xlsx`;
  const buffer = await buildExcelTemplateBuffer({ sheetName, columns, sampleRows, instructions });
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = finalName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function escapeCsvCell(val) {
  if (val === null || val === undefined) return '';
  const str = String(val);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Download rows as an RFC-4180 UTF-8 CSV (with BOM for Excel compatibility with ₹/Unicode).
 */
export function downloadCsvRows({ filename = 'export.csv', headers = [], rows = [] } = {}) {
  const safeName = String(filename || 'export.csv').replace(/\.xlsx$/i, '.csv');
  const finalName = /\.csv$/i.test(safeName) ? safeName : `${safeName}.csv`;

  const normalizedHeaders = headers.map((h, i) =>
    typeof h === 'string' ? { header: h, key: null, idx: i } : { header: h?.header || h?.label || String(h?.key || ''), key: h?.key || null, idx: i }
  );

  const headerLine = normalizedHeaders.map((h) => escapeCsvCell(h.header)).join(',');
  const dataLines = (rows || []).map((row) =>
    normalizedHeaders
      .map((h) => {
        const val = Array.isArray(row) ? row[h.idx] : h.key ? row?.[h.key] : row?.[h.header];
        return escapeCsvCell(val);
      })
      .join(',')
  );

  const csvContent = '\uFEFF' + [headerLine, ...dataLines].join('\r\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = finalName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Download rows as a formatted Excel (.xlsx) workbook with bold frozen header row
 * and text-locked `@` format for phone/mobile/GST/PAN/PIN/code columns.
 */
export async function downloadExcelRows({
  filename = 'export.xlsx',
  sheetName = 'Export',
  headers = [],
  rows = []
} = {}) {
  const ExcelJS = (await import('exceljs')).default;
  const safeName = String(filename || 'export.xlsx').replace(/\.csv$/i, '.xlsx');
  const finalName = /\.xlsx$/i.test(safeName) ? safeName : `${safeName}.xlsx`;

  const normalizedHeaders = headers.map((h, i) => {
    const label = typeof h === 'string' ? h : String(h?.header || h?.label || h?.key || `Column ${i + 1}`);
    const key = typeof h === 'string' ? `col_${i}` : String(h?.key || `col_${i}`);
    const width = typeof h === 'object' && Number.isFinite(h?.width) ? h.width : undefined;
    const isText = TEXT_COLUMN_REGEX.test(`${label} ${key}`);
    return { header: label, key, width, isText, idx: i };
  });

  const wb = new ExcelJS.Workbook();
  wb.creator = 'SPC Workspace';
  wb.created = new Date();
  const ws = wb.addWorksheet(sanitizeSheetName(sheetName), {
    views: [{ state: 'frozen', ySplit: 1 }]
  });

  ws.columns = normalizedHeaders.map((h) => {
    let maxLen = h.header.length;
    const sampleSlice = (rows || []).slice(0, 200);
    for (const row of sampleSlice) {
      const val = Array.isArray(row) ? row[h.idx] : h.key && !Array.isArray(row) ? (row?.[h.key] ?? row?.[h.header]) : undefined;
      if (val !== null && val !== undefined) {
        maxLen = Math.max(maxLen, String(val).length);
      }
    }
    return {
      header: h.header,
      key: h.key,
      width: Math.min(44, Math.max(h.width || 12, maxLen + 3)),
      style: h.isText ? { numFmt: '@' } : undefined
    };
  });

  const headerRow = ws.getRow(1);
  headerRow.height = 24;
  headerRow.eachCell((cell) => {
    cell.font = { bold: true, size: 10.5, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E293B' } };
    cell.alignment = { vertical: 'middle', horizontal: 'left' };
  });

  for (const rawRow of rows || []) {
    const arr = normalizedHeaders.map((h) => {
      const val = Array.isArray(rawRow) ? rawRow[h.idx] : rawRow?.[h.key] ?? rawRow?.[h.header];
      if (val === null || val === undefined) return '';
      return h.isText ? String(val) : val;
    });
    const added = ws.addRow(arr);
    normalizedHeaders.forEach((h, i) => {
      if (h.isText) added.getCell(i + 1).numFmt = '@';
    });
  }

  const buffer = await wb.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = finalName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
