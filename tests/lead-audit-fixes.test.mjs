import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { createRequire } from 'node:module';

import {
  cleanContactFieldForSave,
  normalizeLeadRecord,
  LEAD_CONTACT_PHONE_FIELDS,
} from '../src/utils/dataSanitizer.js';
import {
  isCompleteLeadCache,
  mergeLeadCacheForDisplay,
} from '../src/utils/leadCachePolicy.js';
import {
  matchesLeadPreviewStage,
} from '../src/utils/offlineSync.js';

const require = createRequire(import.meta.url);
const swc = require('next/dist/build/swc');
await swc.loadBindings();

function loadModuleSource(relPath, extraExports = '') {
  const fullPath = new URL(`../${relPath}`, import.meta.url);
  return fs.readFileSync(fullPath, 'utf8') + extraExports;
}

function compileAndEval(relPath, extraExports = '', mocks = {}) {
  const code = swc.transformSync(loadModuleSource(relPath, extraExports), {
    filename: relPath,
    jsc: {
      parser: { syntax: 'ecmascript', jsx: true },
      target: 'es2022',
      transform: { react: { runtime: 'classic' } },
    },
    module: { type: 'commonjs' },
  }).code;
  const exports = {};
  vm.runInNewContext(code, {
    exports,
    module: { exports },
    console,
    Date,
    Intl,
    Math,
    Number,
    String,
    Array,
    Object,
    Set,
    Map,
    WeakMap,
    RegExp,
    JSON,
    URL,
    Promise,
    setTimeout,
    clearTimeout,
    process: { env: {} },
    require(id) {
      if (id in mocks) return mocks[id];
      return require(id);
    },
  });
  return exports;
}

test('Table 1: cleanContactFieldForSave & normalizeLeadRecord strip leading/trailing spaces across all phone fields', () => {
  assert.ok(LEAD_CONTACT_PHONE_FIELDS.includes('business_contact_1'));
  assert.ok(LEAD_CONTACT_PHONE_FIELDS.includes('cp1_mobile_1'));
  assert.ok(LEAD_CONTACT_PHONE_FIELDS.length >= 17);

  assert.equal(cleanContactFieldForSave(' 8873037370 '), '8873037370');
  assert.equal(cleanContactFieldForSave('+91 88730 37370'), '8873037370');
  assert.equal(cleanContactFieldForSave('08873037370'), '8873037370');
  assert.equal(cleanContactFieldForSave('8873037370, 9876543210'), '8873037370, 9876543210');

  const rec = normalizeLeadRecord({
    company: '  M. D. Steel-Patna  ',
    name: '  Rajesh  ',
    business_gst: '  10abcde1234f1z5  ',
    email: '  TEST@EXAMPLE.COM ',
    business_email_1: '  biz@example.com  ',
    phone: ' 09876543210 ',
    business_contact_1: ' 8873037370',
    cp1_mobile_1: ' +91 99887 76655 ',
  });

  assert.equal(rec.company, 'M. D. Steel-Patna');
  assert.equal(rec.name, 'Rajesh');
  assert.equal(rec.business_gst, '10ABCDE1234F1Z5');
  assert.equal(rec.business_contact_1, '8873037370');
  assert.equal(rec.phone, '9876543210');
  assert.equal(rec.cp1_mobile_1, '9988776655');
  assert.equal(rec.email, 'TEST@EXAMPLE.COM');
  assert.equal(rec.business_email_1, 'biz@example.com');
});

test('Table 1: duplicate checks in clientRegistrationSync, ClientRegistration, and LeadFormModal avoid space-sensitive .eq matching', () => {
  const syncSrc = loadModuleSource('src/app/actions/clientRegistrationSync.js');
  const regSrc = loadModuleSource('src/components/ClientRegistration.jsx');
  const modalSrc = loadModuleSource('src/components/LeadFormModal.jsx');

  assert.match(syncSrc, /CONTACT_PHONE_COLUMNS/);
  assert.match(syncSrc, /sanitizeContactFieldsOnPayload/);
  assert.match(syncSrc, /allowDuplicateOverride/);
  assert.match(syncSrc, /_skipServerDuplicateGuard/);
  assert.match(syncSrc, /_clientNoteLogged/);
  assert.match(syncSrc, /\.ilike\./);

  assert.match(regSrc, /runLiveDuplicateCheck/);
  assert.match(regSrc, /companyDuplicateInfo/);
  assert.match(regSrc, /Duplicate Blocked/);
  assert.match(regSrc, /\.ilike\./);

  assert.match(modalSrc, /allowDuplicateOverride|isRegistrationAdmin|userRole/);
  assert.match(modalSrc, /\.ilike\./);
  assert.match(modalSrc, /registration_deleted_at/);
});

test('Table 2: LeadProfilePanel defines isTransferStatus, clears followUpTimerRef on switch/unmount, and avoids space-splitting phone numbers', () => {
  const panelSrc = loadModuleSource('src/components/LeadProfilePanel.jsx');
  const teamSrc = loadModuleSource('src/app/actions/team.js');
  const wsSrc = loadModuleSource('src/app/actions/leadWorkSession.js');
  const reportSrc = loadModuleSource('src/components/ClientReport.jsx');

  assert.match(panelSrc, /const isTransferStatus =/);
  assert.match(panelSrc, /clearTimeout\(followUpTimerRef\.current\)/);
  assert.match(panelSrc, /if \(leadPhoneDigits\.size === 0\) return;/);
  assert.match(panelSrc, /formatIsoToDatetimeLocalIST/);
  assert.match(panelSrc, /parseDatetimeLocalISTToIso/);
  assert.match(panelSrc, /AI Voice Call/);
  assert.doesNotMatch(panelSrc, /split\(\/\[,;\|\s\/\]\+\/\)/);

  assert.match(teamSrc, /export async function getLeadCallHistory\(phoneNumbers = \[\], options = \{\}\)/);
  assert.match(teamSrc, /ai_call_logs/);
  assert.doesNotMatch(teamSrc, /split\(\/\[,;\|\s\/\]\+\/\)/);

  assert.match(wsSrc, /JSON\.stringify/);
  assert.match(wsSrc, /normalizeTenantCode/);

  assert.match(reportSrc, /userId = ''/);
  assert.match(reportSrc, /userCompany = ''/);
  assert.match(reportSrc, /stages = null/);
});

test('Table 2: LeadWorkSessionBar recognizes master_admin and tenant_admin roles', () => {
  const mod = compileAndEval('src/components/LeadWorkSessionBar.jsx', '', {
    react: require('react'),
    'lucide-react': new Proxy({}, { get: () => () => null }),
    '@/app/actions/leadWorkSession': {},
    '@/utils/offlineSync': { showSyncToast: () => {} },
    '@/utils/reportingHierarchy': { getReportingTeam: () => [] },
  });

  assert.equal(mod.isAdminOrSuperAdminRole('master_admin'), true);
  assert.equal(mod.isAdminOrSuperAdminRole('masteradmin'), true);
  assert.equal(mod.isAdminOrSuperAdminRole('tenant_admin'), true);
  assert.equal(mod.isAdminOrSuperAdminRole('Super Admin'), true);
  assert.equal(mod.isAdminOrSuperAdminRole('agent'), false);
});

test('Table 3: matchesLeadPreviewStage handles legacy Won/Lost/DRAFT consistently', () => {
  assert.equal(matchesLeadPreviewStage({ status: 'Won' }, '07 - Final Stage'), true);
  assert.equal(matchesLeadPreviewStage({ status: 'Lost' }, '07 - Final Stage'), true);
  assert.equal(matchesLeadPreviewStage({ status: 'Converted' }, '07 - Final Stage'), true);
  assert.equal(matchesLeadPreviewStage({ status: 'DRAFT' }, '01 - New Stage'), false);
  assert.equal(matchesLeadPreviewStage({ status: '1;01>New Stage>New Lead' }, '01 - New Stage'), true);
  assert.equal(matchesLeadPreviewStage({ status: '8;01>Transfer to Party>Pending Confirmation' }, '08 - Transfer to Party'), true);
});

test('Table 3: LeadTable helpers (IST format, WhatsApp 91 prefix, CSV escaping, isLeadContentChanged) and crash guards', () => {
  const tableSrc = loadModuleSource('src/components/LeadTable.jsx');
  const crmSrc = loadModuleSource('src/components/CRMContainer.jsx');
  const permSrc = loadModuleSource('src/utils/permissionUtils.js');

  assert.match(tableSrc, /formatISTDateTimeDisplay/);
  assert.match(tableSrc, /formatWhatsAppPhone/);
  assert.match(tableSrc, /escapeCsvValue/);
  assert.doesNotMatch(tableSrc, /id:\s*'select'/);
  assert.doesNotMatch(tableSrc, /handleBulkAssign|handleBulkStageMove/);
  assert.match(tableSrc, /totalLeadsCount=\{navRowsForProfile\.length\}/);
  assert.doesNotMatch(tableSrc, /totalLeadsCount=\{filteredLeadRows\.length\}/);
  assert.doesNotMatch(tableSrc, /rowA\?\.getAllCells/);

  // Ensure openLeadFromTable is declared before useReactTable references it (no TDZ crash)
  const openDeclIdx = tableSrc.indexOf('const openLeadFromTable =');
  const openMetaIdx = tableSrc.indexOf('onOpenProfile: openLeadFromTable');
  assert.ok(openDeclIdx > -1 && openMetaIdx > -1 && openDeclIdx < openMetaIdx);

  // Ensure Tiles view S00 Transfer button no longer references info.table
  const tilesStartIdx = tableSrc.indexOf("viewMode === 'tiles'");
  assert.ok(tilesStartIdx > -1);
  const tilesSection = tableSrc.slice(tilesStartIdx);
  assert.doesNotMatch(tilesSection, /info\.table/);

  // Ensure status stage prefix regex includes 1;..7; (not just 2;..7;)
  assert.match(tableSrc, /\/\^\[1-7\];\/|\/\^\[1-8\];\//);

  // Ensure CRMContainer imports matchesLeadPreviewStage and filters DRAFT leads
  const importLine = crmSrc.split('\n').find(l => l.includes("from '@/utils/offlineSync'")) || '';
  assert.match(importLine, /\bmatchesLeadPreviewStage\b/);
  assert.match(crmSrc, /l\.status !== 'DRAFT'/);

  // Ensure permissionUtils does not blindly auto-grant Stage 08 to non-managers without Stage 07
  assert.match(permSrc, /07 - Final Stage|7 -/);

  // Verify pure helper logic via compiled exports
  const noop = () => null;
  const noopProxy = new Proxy(noop, {
    get: (_t, prop) => {
      if (prop === '__esModule') return true;
      if (prop === 'default') return noop;
      if (prop === 'then') return undefined;
      return noop;
    }
  });
  const helperMod = compileAndEval(
    'src/components/LeadTable.jsx',
    '\nexport { formatISTDateTimeDisplay, formatWhatsAppPhone, escapeCsvValue, isLeadContentChanged, getLeadStageDays, formatFollowUpDuration };',
    {
      react: require('react'),
      'next/dynamic': () => noop,
      'lucide-react': noopProxy,
      '@/components/common/MobileCopyId': noopProxy,
      '@tanstack/react-table': noopProxy,
      '@tanstack/react-virtual': { useVirtualizer: () => ({ getVirtualItems: () => [], getTotalSize: () => 0, measureElement: noop }) },
      './TableControls/ColumnSelectorModal': noopProxy,
      './TableControls/MultiColumnFilterModal': noopProxy,
      '@/components/ErrorBoundary': noopProxy,
      '@/utils/supabase/client': { createClient: () => ({}) },
      '@/app/actions/whatsapp': noopProxy,
      '@/app/actions/emailConfig': noopProxy,
      '@/app/actions/audit': noopProxy,
      '@/utils/offlineSync': noopProxy,
      '@/utils/dataSanitizer': {
        normalizeEmployeeName: (v) => v,
        normalizeStateName: (v) => v,
        normalizeDistrictName: (v) => v,
        normalizeCityName: (v) => v,
        cleanContactFieldForSave,
      },
      '@/components/common/MaskedPhoneDisplay': noopProxy,
      '@/app/api/plivo/phone-number': { normalizeIndianPhoneNumber: (v) => v },
      papaparse: { parse: noop },
      '@/app/actions/partyHandoff': noopProxy,
      '@/app/actions/leadEngine': { executeBulkAssignment: noop },
      '@/app/actions/userAlerts': noopProxy,
      '@/components/common/UniversalFilterBar': noopProxy,
      '@/components/common/MobileTableView': noopProxy,
      '@/utils/leadPerformance': {
        getLeadRuntimeProfile: () => ({ mobile: false }),
        getMobileLeadPage: (rows) => ({ rows, pagination: { pageIndex: 0, pageSize: 15 } }),
        createLeadRowReader: () => () => ({}),
      },
      '@/utils/reportingHierarchy': noopProxy,
      '@/app/actions/reportingLeadClaims': noopProxy,
      '@/app/actions/fieldTasks': noopProxy,
      '@/utils/branchAccess': noopProxy,
      '@/utils/leadMetaLocalDb': noopProxy,
      '@/utils/notificationDeepLink': noopProxy,
      './LeadTable.css': {},
    }
  );

  assert.equal(helperMod.formatWhatsAppPhone('8873037370'), '918873037370');
  assert.equal(helperMod.formatWhatsAppPhone('08873037370'), '918873037370');
  assert.equal(helperMod.formatWhatsAppPhone('918873037370'), '918873037370');
  assert.equal(helperMod.formatISTDateTimeDisplay('2026-12-16T09:30:00Z'), '16/12/2026 15:00');
  assert.equal(helperMod.escapeCsvValue('A, "B"'), '"A, ""B"""');
  assert.equal(helperMod.isLeadContentChanged({ id: '1', business_gst: 'OLD' }, { id: '1', business_gst: 'NEW' }), true);
  assert.equal(helperMod.isLeadContentChanged({ id: '1', phone: '9876543210' }, { id: '1', phone: '9876543210' }), false);
  assert.equal(helperMod.formatFollowUpDuration(0), '');
  assert.equal(helperMod.formatFollowUpDuration(45), '45 min');
  assert.equal(helperMod.formatFollowUpDuration(135), '2 hrs 15 min');
  assert.equal(helperMod.formatFollowUpDuration(1650), '1 day 3 hrs');
  assert.equal(helperMod.formatFollowUpDuration(46200), '1 month 2 days');
  assert.equal(helperMod.formatFollowUpDuration(46200, { full: true }), '1 month 2 days 2 hrs');
});

test('Table 4: leadCachePolicy handles clock skew & null updated_at safely', () => {
  const now = Date.parse('2026-12-16T10:00:00Z');
  const merged = mergeLeadCacheForDisplay(
    [{ id: '1', name: 'Local', updated_at: null }],
    [{ id: '1', name: 'Cloud', updated_at: '2026-12-16T09:59:00Z' }]
  );
  assert.equal(Array.isArray(merged), true);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].name, 'Cloud');

  const meta = {
    userId: 'u1',
    userCompany: 'COMP',
    userRole: 'agent',
    generation: 'gen1',
    count: 1,
    fullSyncedAt: new Date(now - 60_000).toISOString(),
    syncedAt: new Date(now + 120_000).toISOString(),
  };
  const leads = [{ id: '1', __cacheScope: 'u1', __cacheGeneration: 'gen1' }];
  assert.equal(isCompleteLeadCache(meta, leads, { userId: 'u1', userCompany: 'COMP', userRole: 'agent', now }), true);

  // Beyond 5-minute clock skew tolerance must still reject
  meta.syncedAt = new Date(now + 10 * 60_000).toISOString();
  assert.equal(isCompleteLeadCache(meta, leads, { userId: 'u1', userCompany: 'COMP', userRole: 'agent', now }), false);
});

test('Table 4: partyHandoff removes non-existent leads.last_status, checks update errors, enforces tenant/write guards, and drops hardcoded Swan defaults', () => {
  const src = loadModuleSource('src/app/actions/partyHandoff.js');
  assert.doesNotMatch(src, /last_status\s*:/);
  assert.doesNotMatch(src, /'NSMLR'|'Punjab'|'Rotavator'|'0000000000'/);
  assert.match(src, /contact_email_1_1:\s*lead\.email \|\| lead\.cp1_email_1 \|\| null/);
  assert.match(src, /contact_alt_email_1_1:\s*lead\.cp1_alt_email_1 \|\| null/);
  assert.match(src, /const \{ error: freezeErr \} = await adminClient/);
  assert.match(src, /const \{ error: revertLeadErr \} = await adminClient/);
  assert.match(src, /assertPartyTransferWriteAccess/);
  assert.match(src, /assertLeadTenantScope/);
  assert.match(src, /requireAdminOrPartyWrite:\s*true/);
});

test('Table 4: leadEngine enforces tenant/branch scope, allowlisted sorting, and excludes DRAFT leads', () => {
  const src = loadModuleSource('src/app/actions/leadEngine.js');
  assert.match(src, /getUserBranchAccess/);
  assert.match(src, /ALLOWED_LEAD_SORT_COLUMNS/);
  assert.match(src, /sanitizeSearchToken/);
  assert.match(src, /\.neq\('status',\s*'DRAFT'\)/);
});
