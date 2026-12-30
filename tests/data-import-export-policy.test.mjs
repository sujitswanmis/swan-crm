import test from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import { canUserExportData, canUserImportData } from '../src/utils/permissionUtils.js';
import { buildExcelTemplateBuffer } from '../src/utils/excelTemplateBuilder.js';

test('Master Admin always has export and import data powers', () => {
  assert.equal(canUserExportData({ can_export_data: false }, 'masteradmin'), true);
  assert.equal(canUserImportData({ can_import_data: false }, 'masteradmin'), true);
  assert.equal(canUserExportData({}, 'user', 'supujacreations@gmail.com'), true);
  assert.equal(canUserImportData({}, 'user', 'supujacreations@gmail.com'), true);
});

test('Regular employees only get export/import when Additional Power is explicitly enabled', () => {
  assert.equal(canUserExportData({}, 'agent'), false);
  assert.equal(canUserImportData({}, 'agent'), false);
  assert.equal(canUserExportData({}, 'manager'), false);
  assert.equal(canUserImportData({}, 'hr'), false);

  assert.equal(canUserExportData({ can_export_data: true }, 'agent'), true);
  assert.equal(canUserImportData({ can_export_data: true }, 'agent'), false);

  assert.equal(canUserImportData({ can_import_data: true }, 'manager'), true);
  assert.equal(canUserExportData({ can_import_data: true }, 'manager'), false);
});

test('Explicit false revokes export/import even for Tenant Admin', () => {
  assert.equal(canUserExportData({}, 'admin'), true);
  assert.equal(canUserImportData({}, 'admin'), true);
  assert.equal(canUserExportData({ can_export_data: false }, 'admin'), false);
  assert.equal(canUserImportData({ can_import_data: false }, 'admin'), false);
});

test('Legacy combined can_import_export grants both when explicit flags are unset', () => {
  assert.equal(canUserExportData({ can_import_export: true }, 'agent'), true);
  assert.equal(canUserImportData({ can_import_export: true }, 'agent'), true);
  assert.equal(canUserExportData({ can_import_export: true, can_export_data: false }, 'agent'), false);
  assert.equal(canUserImportData({ can_import_export: true, can_import_data: false }, 'agent'), false);
});

test('buildExcelTemplateBuffer builds formatted .xlsx with required markers, text formats, and sample row', async () => {
  const buf = await buildExcelTemplateBuffer({
    sheetName: 'Leads Template',
    columns: [
      { header: 'Business Name', key: 'business_name', required: true },
      { header: 'Phone Number', key: 'phone', required: true },
      { header: 'GST Number', key: 'gst_no' },
      { header: 'City', key: 'city' }
    ],
    sampleRows: [
      {
        business_name: 'ABC Motors',
        phone: '9876543210',
        gst_no: '07AAAAA0000A1Z5',
        city: 'Delhi'
      }
    ],
    instructions: ['Columns marked with * are required.']
  });

  assert.ok(buf && buf.byteLength > 0);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf);

  const ws = wb.getWorksheet('Leads Template');
  assert.ok(ws, 'Main sheet missing');
  assert.equal(ws.getRow(1).getCell(1).value, 'Business Name *');
  assert.equal(ws.getRow(1).getCell(2).value, 'Phone Number *');
  assert.equal(ws.getRow(1).getCell(3).value, 'GST Number');
  assert.equal(ws.getRow(1).getCell(1).font.bold, true);

  // Text format lock on phone & GST
  assert.equal(ws.getRow(2).getCell(2).numFmt, '@');
  assert.equal(ws.getRow(2).getCell(2).value, '9876543210');
  assert.equal(ws.getRow(2).getCell(3).numFmt, '@');

  const info = wb.getWorksheet('Instructions');
  assert.ok(info, 'Instructions sheet missing');
  assert.equal(info.getRow(2).getCell(2).value, 'Columns marked with * are required.');
});
