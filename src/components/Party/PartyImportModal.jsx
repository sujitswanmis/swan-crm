'use client';

import styles from './PartyMaster.module.css';

import React, { useState, useRef, useMemo } from 'react';
import {
  Upload, Download, X, CheckCircle2, AlertTriangle, Check,
  Clock, ShieldCheck, FileSpreadsheet, RefreshCw, AlertCircle, Search
} from 'lucide-react';
import Papa from 'papaparse';
import { bulkImportPartyMaster, checkPartyAndLeadDuplicates } from '@/app/actions/partyMaster';
import { getSalesTargetLocations } from '@/app/actions/salesTargetLocations';
import { ALL_INDIAN_STATES, INDIAN_STATE_DISTRICTS } from '@/config/indianStateDistricts';
import { PRODUCT_GROUPS } from '@/config/productCatalog';
import { PartyTable } from './PartyMasterDashboard';
import StandardTablePagination from '@/components/common/StandardTablePagination';

export default function PartyImportModal({
  isOpen,
  onClose,
  onImportSuccess,
  existingParties = [],
  tenantId = null,
  userName = ''
}) {
  const [importMode, setImportMode] = useState('FULL'); // 'FULL' (S01 to S08) | 'S01_ONLY'
  const [file, setFile] = useState(null);
  const [parsedRows, setParsedRows] = useState([]);
  const [validationSummary, setValidationSummary] = useState(null);
  const [isValidating, setIsValidating] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [importProgress, setImportProgress] = useState(null); // { active, percentage, current, total, created, skipped, logs, complete }
  const [previewFilter, setPreviewFilter] = useState('ALL'); // 'ALL' | 'VALID' | 'ISSUES'
  const [searchQuery, setSearchQuery] = useState('');
  const [pageSize, setPageSize] = useState(() => {
    if (typeof window !== 'undefined') {
      try {
        const s = JSON.parse(localStorage.getItem('crmPageNavSettings') || '{}');
        if (s.defaultPageSize) return s.defaultPageSize === 'All' ? 100000 : parseInt(s.defaultPageSize, 10) || 25;
      } catch (e) {}
    }
    return 25;
  });
  const [currentPage, setCurrentPage] = useState(1);

  const fileInputRef = useRef(null);

  // Generate and download Excel (.xlsx) template with real dropdowns from Location Master
  const handleDownloadTemplate = async () => {
    try {
      const ExcelJS = (await import('exceljs')).default;
      const { saveAs } = await import('file-saver');

      const isFull = importMode === 'FULL';
      const workbook = new ExcelJS.Workbook();
      const sheet = workbook.addWorksheet(isFull ? 'Full Onboarding S01-S08' : 'Party Master S01');

      // Create hidden Lookups sheet to store Location Master and enum lists (bypasses Excel 255 char formula limits)
      const lookupSheet = workbook.addWorksheet('Lookups');
      lookupSheet.state = 'hidden';

      const partyTiers = ['Distributor', 'Dealer', 'Sub-Dealer'];
      const operatingCompanies = ['NSMLR', 'NSTLP'];
      const constitutionTypes = ['PROPRIETORSHIP', 'PARTNERSHIP', 'PVT_LTD', 'LTD', 'LLP'];
      const locationStates = ALL_INDIAN_STATES && ALL_INDIAN_STATES.length > 0 ? ALL_INDIAN_STATES : ['Punjab', 'Haryana', 'Uttar Pradesh', 'Rajasthan'];
      const locationDistricts = Array.from(new Set(Object.values(INDIAN_STATE_DISTRICTS || {}).flat())).filter(Boolean).sort();
      const billingRoutes = ['DIRECT_COMPANY_BILLING', 'DEALER_BILLED', 'DISTRIBUTOR_BILLED'];
      const productCategories = [
        'Rotavator',
        'Hydraulic Reversible MB Plough',
        'Mounted Disc Plough',
        'Laser Land Leveller',
        'Super Seeder',
        'Roto Seeder',
        'Happy Seeder',
        'Zero Till Seed Drill',
        'Mulcher',
        'Straw Reaper',
        'Square Baler',
        'Fertilizer Spreader',
        'Disc Harrow',
        'Cultivator',
        'Sub Soiler',
        'Genuine Swan Blades, Gearbox & Spares'
      ];
      const securityModes = ['Cheque', 'NEFT/RTGS', 'DD', 'Bank Guarantee', 'Cash'];

      // Populate Column A: Party Tiers
      lookupSheet.getCell('A1').value = 'Party Tiers';
      partyTiers.forEach((tier, i) => { lookupSheet.getCell(`A${i + 2}`).value = tier; });

      // Populate Column B: Operating Companies
      lookupSheet.getCell('B1').value = 'Operating Companies';
      operatingCompanies.forEach((comp, i) => { lookupSheet.getCell(`B${i + 2}`).value = comp; });

      // Populate Column C: Constitution Types
      lookupSheet.getCell('C1').value = 'Constitution Types';
      constitutionTypes.forEach((ctype, i) => { lookupSheet.getCell(`C${i + 2}`).value = ctype; });

      // Populate Column D: Location States (From Central Location Master)
      lookupSheet.getCell('D1').value = 'States';
      locationStates.forEach((st, i) => { lookupSheet.getCell(`D${i + 2}`).value = st; });

      // Populate Column E: Location Districts (From Central Location Master)
      lookupSheet.getCell('E1').value = 'Districts';
      locationDistricts.forEach((dist, i) => { lookupSheet.getCell(`E${i + 2}`).value = dist; });

      // Populate Column F: Billing Routes
      lookupSheet.getCell('F1').value = 'Billing Routes';
      billingRoutes.forEach((route, i) => { lookupSheet.getCell(`F${i + 2}`).value = route; });

      // Populate Column G: Product Categories
      lookupSheet.getCell('G1').value = 'Product Categories';
      productCategories.forEach((cat, i) => { lookupSheet.getCell(`G${i + 2}`).value = cat; });

      // Populate Column H: Security Modes
      lookupSheet.getCell('H1').value = 'Security Modes';
      securityModes.forEach((mode, i) => { lookupSheet.getCell(`H${i + 2}`).value = mode; });

      // Populate Column I: Master Location Names (Sales Target Locations)
      let masterLocationNames = [];
      try {
        const locRes = await getSalesTargetLocations({ tenantId: tenantId || undefined });
        if (locRes?.locations?.length > 0) {
          masterLocationNames = Array.from(new Set(locRes.locations.map(l => l.location_name).filter(Boolean))).sort();
        }
      } catch (_) {}
      lookupSheet.getCell('I1').value = 'Location Names';
      if (masterLocationNames.length > 0) {
        masterLocationNames.forEach((ln, i) => { lookupSheet.getCell(`I${i + 2}`).value = ln; });
      }

      // Define Names for Universal Excel Dropdowns
      workbook.definedNames.add(`Lookups!$A$2:$A$${partyTiers.length + 1}`, 'PartyTiers');
      workbook.definedNames.add(`Lookups!$B$2:$B$${operatingCompanies.length + 1}`, 'OperatingCompanies');
      workbook.definedNames.add(`Lookups!$C$2:$C$${constitutionTypes.length + 1}`, 'ConstitutionTypes');
      workbook.definedNames.add(`Lookups!$D$2:$D$${locationStates.length + 1}`, 'LocationStates');
      workbook.definedNames.add(`Lookups!$E$2:$E$${locationDistricts.length + 1}`, 'LocationDistricts');
      workbook.definedNames.add(`Lookups!$F$2:$F$${billingRoutes.length + 1}`, 'BillingRoutes');
      workbook.definedNames.add(`Lookups!$G$2:$G$${productCategories.length + 1}`, 'ProductCategories');
      workbook.definedNames.add(`Lookups!$H$2:$H$${securityModes.length + 1}`, 'SecurityModes');
      if (masterLocationNames.length > 0) {
        workbook.definedNames.add(`Lookups!$I$2:$I$${masterLocationNames.length + 1}`, 'LocationNames');
      }

      // Define Complete S01 Headers (Firm Details + 22 Communication Channels) = 44 Columns
      const s01Headers = [
        // 1. Basic Firm Details & Location (14)
        'firm_name',
        'legal_name',
        'party_type',
        'our_company',
        'constitution_type',
        'gstin',
        'pan',
        'state_name',
        'district_name',
        'location_name',
        'tehsil',
        'block_name',
        'pincode',
        'address',

        // 2. Official Business Communication Channels (8)
        'biz_contact_no_1',
        'biz_contact_no_2',
        'biz_alt_no_1',
        'biz_alt_no_2',
        'biz_email_1',
        'biz_email_2',
        'biz_alt_email_1',
        'biz_alt_email_2',

        // 3. Contact Person 1 (Primary Key Official / Director / Proprietor) (7)
        'contact_person_name_1',
        'contact_mobile_1_1',
        'contact_mobile_1_2',
        'contact_alt_mobile_1_1',
        'contact_alt_mobile_1_2',
        'contact_email_1_2',
        'contact_alt_email_1_1',

        // 4. Contact Person 2 (Secondary / Accounts) (7)
        'contact_person_name_2',
        'contact_mobile_2_1',
        'contact_mobile_2_2',
        'contact_alt_mobile_2_1',
        'contact_alt_mobile_2_2',
        'contact_email_2_2',
        'contact_alt_email_2_1',

        // 5. Contact Person 3 (Additional Key Official) (8)
        'contact_person_name_3',
        'contact_mobile_3_1',
        'contact_mobile_3_2',
        'contact_alt_mobile_3_1',
        'contact_alt_mobile_3_2',
        'contact_email_3_1',
        'contact_email_3_2',
        'contact_alt_email_3_1'
      ];

      // Define Full Scope Headers (S01 + Commercial Terms + Activation) = 49 Columns
      const fullHeaders = [
        ...s01Headers,
        'billing_route',
        'product_category',
        'security_deposit',
        'security_mode',
        'parent_distributor_or_dealer'
      ];

      const activeHeaders = isFull ? fullHeaders : s01Headers;
      sheet.addRow(activeHeaders);

      // Header Row Styling
      const headerRow = sheet.getRow(1);
      headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 9 };
      headerRow.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: isFull ? 'FF0F766E' : 'FF0284C7' } // Teal for Full, Sky for S01
      };
      headerRow.height = 25;

      // Realistic Sample Rows tailored to selected scope
      const fullSampleRows = [
        [
          'Majha Agro Implements Hub',
          'Majha Agro Implements Hub Pvt Ltd',
          'Distributor',
          'NSMLR',
          'PVT_LTD',
          '03AAAAA0000A1Z5',
          'ABCDE1234F',
          'Punjab',
          'Amritsar',
          'Rayya',
          'Baba Bakala',
          'Rayya',
          '143201',
          'Shop 12 GT Road Rayya',
          '9876543210',
          '0183250001',
          '',
          '',
          'orders@majhaagro.com',
          'accounts@majhaagro.com',
          '',
          '',
          'Gurpreet Singh',
          '9876543210',
          '9876543211',
          '',
          '',
          'gurpreet@majhaagro.com',
          '',
          'Harman Singh',
          '9876543212',
          '',
          '',
          '',
          'harman@majhaagro.com',
          '',
          'Baljinder Singh',
          '9876543213',
          '',
          '',
          '',
          'baljinder@majhaagro.com',
          '',
          '',
          'DIRECT_COMPANY_BILLING',
          'Rotavator',
          '100000',
          'Cheque',
          ''
        ],
        [
          'Doaba Tractors & Farm Machines',
          'Doaba Tractors & Farm Machines',
          'Dealer',
          'NSMLR',
          'PARTNERSHIP',
          '03BBBBB0000B1Z6',
          'BCDEF2345G',
          'Punjab',
          'Jalandhar',
          'Nakodar',
          'Nakodar',
          'Nakodar',
          '144001',
          'Near Old Bus Stand Nakodar Road',
          '9812345678',
          '0181240002',
          '',
          '',
          'doaba@tractors.com',
          '',
          '',
          '',
          'Harpreet Singh',
          '9812345678',
          '',
          '',
          '',
          'harpreet@tractors.com',
          '',
          'Manjit Kaur',
          '9812345679',
          '',
          '',
          '',
          '',
          '',
          '',
          '',
          '',
          '',
          '',
          '',
          '',
          '',
          'DIRECT_COMPANY_BILLING',
          'Super Seeder',
          '50000',
          'Cheque',
          'Majha Agro Implements Hub'
        ],
        [
          'Malwa Kisan Seva Center',
          'Malwa Kisan Seva Center',
          'Sub-Dealer',
          'NSTLP',
          'PROPRIETORSHIP',
          '',
          '',
          'Punjab',
          'Ludhiana',
          'Khanna',
          'Khanna',
          'Khanna',
          '141401',
          'Main Chowk GT Road Khanna',
          '9823456789',
          '',
          '',
          '',
          'malwa@kisan.com',
          '',
          '',
          '',
          'Jaswinder Singh',
          '9823456789',
          '',
          '',
          '',
          'jaswinder@kisan.com',
          '',
          '',
          '',
          '',
          '',
          '',
          '',
          '',
          '',
          '',
          '',
          '',
          '',
          '',
          '',
          '',
          'DEALER_BILLED',
          'Rotavator',
          '25000',
          'Cheque',
          'Doaba Tractors & Farm Machines'
        ]
      ];

      const s01SampleRows = fullSampleRows.map(row => row.slice(0, 44));
      const sampleData = isFull ? fullSampleRows : s01SampleRows;

      sampleData.forEach(row => {
        sheet.addRow(row);
      });

      // Set column widths
      sheet.columns.forEach((col, i) => {
        const headerName = activeHeaders[i];
        if (headerName === 'address' || headerName === 'parent_distributor_or_dealer' || headerName.includes('email')) {
          col.width = 28;
        } else if (headerName.includes('firm_name') || headerName.includes('legal_name') || headerName.includes('contact_person_name')) {
          col.width = 25;
        } else if (headerName.includes('mobile') || headerName.includes('contact_no') || headerName.includes('gstin') || headerName === 'billing_route' || headerName === 'product_category') {
          col.width = 20;
        } else {
          col.width = 16;
        }
      });

      // Apply Excel Data Validations (Dropdowns) across rows 2 to 1000
      // Col C: Party Tier
      sheet.dataValidations.add('C2:C1000', {
        type: 'list',
        allowBlank: true,
        formulae: ['=PartyTiers'],
        showErrorMessage: true,
        errorTitle: 'Invalid Tier',
        error: 'Please pick Distributor, Dealer, or Sub-Dealer from dropdown.'
      });

      // Col D: Operating Company
      sheet.dataValidations.add('D2:D1000', {
        type: 'list',
        allowBlank: true,
        formulae: ['=OperatingCompanies'],
        showErrorMessage: true,
        errorTitle: 'Invalid Company',
        error: 'Please pick NSMLR or NSTL from dropdown.'
      });

      // Col E: Constitution Type
      sheet.dataValidations.add('E2:E1000', {
        type: 'list',
        allowBlank: true,
        formulae: ['=ConstitutionTypes'],
        showErrorMessage: true,
        errorTitle: 'Invalid Constitution',
        error: 'Please pick PROPRIETORSHIP, PARTNERSHIP, PVT_LTD, LTD, or LLP.'
      });

      // Col H: State (from Location Master)
      sheet.dataValidations.add('H2:H1000', {
        type: 'list',
        allowBlank: true,
        formulae: ['=LocationStates'],
        showErrorMessage: true,
        errorTitle: 'Invalid State',
        error: 'Please select a valid Indian State from Location Master dropdown.'
      });

      // Col I: District (from Location Master)
      sheet.dataValidations.add('I2:I1000', {
        type: 'list',
        allowBlank: true,
        formulae: ['=LocationDistricts'],
        showErrorMessage: true,
        errorTitle: 'Invalid District',
        error: 'Please select a valid District from Location Master dropdown.'
      });

      // Col J: Location Name (from Sales Target Location Master, non-blocking)
      if (masterLocationNames.length > 0) {
        sheet.dataValidations.add('J2:J1000', {
          type: 'list',
          allowBlank: true,
          formulae: ['=LocationNames'],
          errorStyle: 'information'
        });
      }

      if (isFull) {
        // Col AS (Column 45): Billing Route
        sheet.dataValidations.add('AS2:AS1000', {
          type: 'list',
          allowBlank: true,
          formulae: ['=BillingRoutes'],
          showErrorMessage: true,
          errorTitle: 'Invalid Billing Route',
          error: 'Please choose DIRECT_COMPANY_BILLING, DEALER_BILLED, or DISTRIBUTOR_BILLED.'
        });

        // Col AT (Column 46): Product Category
        sheet.dataValidations.add('AT2:AT1000', {
          type: 'list',
          allowBlank: true,
          formulae: ['=ProductCategories'],
          showErrorMessage: true,
          errorTitle: 'Invalid Product Category',
          error: 'Please select an authorized implement category from dropdown.'
        });

        // Col AV (Column 48): Security Mode
        sheet.dataValidations.add('AV2:AV1000', {
          type: 'list',
          allowBlank: true,
          formulae: ['=SecurityModes'],
          showErrorMessage: true,
          errorTitle: 'Invalid Security Mode',
          error: 'Please choose Cheque, NEFT/RTGS, DD, Bank Guarantee, or Cash.'
        });
      }

      const buffer = await workbook.xlsx.writeBuffer();
      const fileName = isFull
        ? 'Swan_Party_Master_Full_S01_to_S08_Template.xlsx'
        : 'Swan_Party_Master_Only_S01_Template.xlsx';

      saveAs(new Blob([buffer]), fileName);
    } catch (err) {
      console.error('Error generating Excel template:', err);
      alert('Could not generate Excel template: ' + err.message);
    }
  };

  // Parse and validate uploaded file (supports BOTH .xlsx and .csv)
  const handleFileChange = async (e) => {
    const selectedFile = e.target.files?.[0];
    if (!selectedFile) return;

    const lowerName = selectedFile.name.toLowerCase();
    const isXlsx = lowerName.endsWith('.xlsx') || lowerName.endsWith('.xls');
    const isCsv = lowerName.endsWith('.csv');

    if (!isXlsx && !isCsv) {
      alert('Please upload a valid Excel (.xlsx, .xls) or CSV (.csv) file.');
      return;
    }

    setFile(selectedFile);
    setValidationSummary(null);
    setParsedRows([]);
    setPreviewFilter('ALL');
    setSearchQuery('');
    setCurrentPage(1);
    setIsValidating(true);

    try {
      if (isXlsx) {
        const ExcelJS = (await import('exceljs')).default;
        const workbook = new ExcelJS.Workbook();
        const arrayBuffer = await selectedFile.arrayBuffer();
        await workbook.xlsx.load(arrayBuffer);
        const worksheet = workbook.worksheets[0];

        const worksheetHeaders = [];
        worksheet.getRow(1).eachCell((cell, colNumber) => {
          const val = cell.value ? String(cell.value).trim().toLowerCase().replace(/[\s/-]+/g, '_') : '';
          worksheetHeaders[colNumber] = val;
        });

        const rawData = [];
        worksheet.eachRow((row, rowNumber) => {
          if (rowNumber === 1) return; // skip header row
          const rowData = {};
          row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
            const header = worksheetHeaders[colNumber];
            if (header) {
              let val = cell.value;
              if (val instanceof Date) {
                val = val.toISOString().split('T')[0];
              } else if (val && typeof val === 'object' && val.text) {
                val = val.text;
              } else if (val && typeof val === 'object' && val.result !== undefined) {
                val = val.result;
              }
              rowData[header] = val !== null && val !== undefined ? String(val).trim() : '';
            }
          });
          if (Object.values(rowData).some(v => v !== '')) {
            rawData.push(rowData);
          }
        });

        await validateAndPrepareRows(rawData);
      } else {
        // CSV Parsing via PapaParse
        Papa.parse(selectedFile, {
          header: true,
          skipEmptyLines: true,
          transformHeader: (h) => h.trim().toLowerCase().replace(/[\s/-]+/g, '_'),
          complete: async (results) => {
            const rawData = results.data || [];
            await validateAndPrepareRows(rawData);
            setIsValidating(false);
          },
          error: (err) => {
            alert('Failed to read CSV: ' + err.message);
            setIsValidating(false);
          }
        });
      }
    } catch (err) {
      console.error('File reading error:', err);
      alert('Error parsing uploaded file: ' + err.message);
    } finally {
      if (isXlsx) {
        setIsValidating(false);
      }
    }
  };

  const validateAndPrepareRows = async (rows) => {
    // 1. Collect phones and GSTINs from the file
    const rawPhones = rows.map(r =>
      r.biz_contact_no_1 || r.contact_mobile_1_1 || r.primary_mobile || r.mobile || r.phone || ''
    );
    const rawGSTINs = rows.map(r =>
      r.gstin || r.gst_no || r['gstin'] || ''
    );

    // 2. Query both Party Master and Leads tables in Supabase in real-time
    let partyDuplicates = {};
    let leadDuplicates = {};
    let gstinDuplicates = {};

    try {
      const res = await checkPartyAndLeadDuplicates(rawPhones, tenantId, rawGSTINs);
      partyDuplicates = res?.partyDuplicates || {};
      leadDuplicates = res?.leadDuplicates || {};
      gstinDuplicates = res?.gstinDuplicates || {};
    } catch (err) {
      console.error('Error checking duplicate parties and leads:', err);
    }

    // 3. Fallback supplement with existing parties in client memory (props)
    (existingParties || []).forEach(p => {
      const ph = String(p.primary_mobile || p.contact_mobile_1_1 || p.biz_contact_no_1 || '').replace(/\D/g, '').slice(-10);
      if (ph && !partyDuplicates[ph]) {
        partyDuplicates[ph] = {
          partyId: p.id,
          partyCode: p.party_universal_code || p.party_code || 'Party Master',
          firmName: p.firm_name
        };
      }
      const g = String(p.gstin || '').trim().toUpperCase();
      if (g && !gstinDuplicates[g]) {
        gstinDuplicates[g] = {
          partyId: p.id,
          partyCode: p.party_universal_code || p.party_code || 'Party Master',
          firmName: p.firm_name
        };
      }
    });

    const seenMobilesInBatch = new Map(); // mobile -> rowIdx
    const seenGSTINsInBatch = new Map(); // gstin -> rowIdx
    const validated = [];
    let validCount = 0;
    let errorCount = 0;

    rows.forEach((row, idx) => {
      const rowIdx = idx + 1;
      const firmName = (row.firm_name || row.company || row.firm || '').trim();
      const rawMobile = (row.biz_contact_no_1 || row.contact_mobile_1_1 || row.primary_mobile || row.mobile || row.phone || '').trim();
      const cleanMobile = rawMobile.replace(/\D/g, '').slice(-10);
      const gstin = (row.gstin || row.gst_no || '').trim().toUpperCase();
      const contactPerson = (row.contact_person_name_1 || row.contact_person || row.owner_name || firmName).trim();
      const state = (row.state_name || row.state || 'Punjab').trim();
      const district = (row.district_name || row.district || '').trim();

      const issues = [];
      let partyMatch = null;
      let leadMatch = null;
      let fileDupRow = null;

      if (!firmName) {
        issues.push('Missing Firm Name');
      }

      if (!cleanMobile || cleanMobile.length < 10) {
        issues.push('Invalid 10-digit Mobile');
      } else {
        // Party Master check
        if (partyDuplicates[cleanMobile]) {
          partyMatch = partyDuplicates[cleanMobile];
        }
        // Lead Data check
        if (leadDuplicates[cleanMobile]) {
          leadMatch = leadDuplicates[cleanMobile];
        }
        // In-file duplicate check
        if (seenMobilesInBatch.has(cleanMobile)) {
          fileDupRow = seenMobilesInBatch.get(cleanMobile);
          issues.push(`Duplicate mobile ${cleanMobile} in file (already at Row #${fileDupRow})`);
        } else {
          seenMobilesInBatch.set(cleanMobile, rowIdx);
        }
      }

      // GSTIN check
      if (gstin && gstin.length >= 10) {
        if (gstinDuplicates[gstin] && !partyMatch) {
          partyMatch = gstinDuplicates[gstin];
        }
        if (seenGSTINsInBatch.has(gstin)) {
          issues.push(`Duplicate GSTIN ${gstin} in file (already at Row #${seenGSTINsInBatch.get(gstin)})`);
        } else {
          seenGSTINsInBatch.set(gstin, rowIdx);
        }
      }

      // Add descriptive duplicate issue messages with IDs
      if (partyMatch && leadMatch) {
        issues.push(`Already in Party Master [${partyMatch.partyCode}] (${partyMatch.firmName}) • Also in Leads [Ref #${leadMatch.leadRefId}] (${leadMatch.status})`);
      } else if (partyMatch) {
        issues.push(`Already in Party Master: [${partyMatch.partyCode}] ${partyMatch.firmName}`);
      } else if (leadMatch) {
        issues.push(`Active in Lead Data: [Ref #${leadMatch.leadRefId}] ${leadMatch.company || leadMatch.name} (${leadMatch.status})`);
      }

      if (!state) {
        issues.push('Missing State');
      }

      const isValid = issues.length === 0;
      if (isValid) validCount++;
      else errorCount++;

      validated.push({
        _rowIdx: rowIdx,
        _isValid: isValid,
        _issues: issues,
        _partyMatch: partyMatch,
        _leadMatch: leadMatch,
        _fileDupRow: fileDupRow,
        ...row,
        firm_name: firmName,
        primary_mobile: cleanMobile || rawMobile,
        contact_person: contactPerson,
        state_name: state,
        district_name: district
      });
    });

    setParsedRows(validated);
    setValidationSummary({
      total: rows.length,
      valid: validCount,
      invalid: errorCount
    });
  };

  // Start processing import via fast chunked server action batches (Real-time live progress)
  const handleStartImport = async () => {
    const validToImport = parsedRows.filter(r => r._isValid);
    if (validToImport.length === 0) {
      alert('No valid records to import. Please check validation issues.');
      return;
    }

    const totalRecords = validToImport.length;
    const CHUNK_SIZE = 25;
    const totalChunks = Math.ceil(totalRecords / CHUNK_SIZE);

    setIsProcessing(true);
    setImportProgress({
      active: true,
      percentage: 5,
      current: 0,
      total: totalRecords,
      created: 0,
      skipped: 0,
      logs: [
        `Starting import of ${totalRecords} records in ${importMode === 'FULL' ? 'Full S01–S08' : 'S01-Only'} mode...`,
        `Divided into ${totalChunks} fast real-time batches (${CHUNK_SIZE} records per batch).`
      ],
      complete: false
    });

    let totalImported = 0;
    let totalSkipped = 0;
    const allErrors = [];

    try {
      for (let chunkIdx = 0; chunkIdx < totalChunks; chunkIdx++) {
        const start = chunkIdx * CHUNK_SIZE;
        const end = Math.min(start + CHUNK_SIZE, totalRecords);
        const batch = validToImport.slice(start, end);

        setImportProgress(prev => ({
          ...prev,
          logs: [
            ...prev.logs,
            `⏳ Batch ${chunkIdx + 1} of ${totalChunks}: Processing records ${start + 1} to ${end}...`
          ]
        }));

        const res = await bulkImportPartyMaster(batch, importMode, tenantId, userName || 'Bulk Import Admin');

        if (res && res.success) {
          totalImported += res.imported || 0;
          totalSkipped += res.skipped || 0;
          if (res.errors && res.errors.length) {
            allErrors.push(...res.errors);
          }
          const pct = Math.min(Math.round(((chunkIdx + 1) / totalChunks) * 100), 98);
          setImportProgress(prev => ({
            ...prev,
            percentage: pct,
            current: totalImported,
            created: totalImported,
            skipped: totalSkipped,
            logs: [
              ...prev.logs,
              `✓ Batch ${chunkIdx + 1}/${totalChunks} Complete: +${res.imported} created${res.skipped > 0 ? ` (${res.skipped} skipped)` : ''}. Progress: ${totalImported}/${totalRecords}`
            ]
          }));
        } else {
          const errDetail = res?.error || 'Batch import failed';
          allErrors.push(`Batch ${chunkIdx + 1} Error: ${errDetail}`);
          setImportProgress(prev => ({
            ...prev,
            logs: [
              ...prev.logs,
              `⚠️ Batch ${chunkIdx + 1} notice: ${errDetail}`
            ]
          }));
        }
      }

      // All batches successfully processed
      const summaryLogs = [
        `✅ All ${totalChunks} Batches Completed!`,
        `🎉 Successfully Created: ${totalImported} Channel Partners`,
        totalSkipped > 0 ? `⚠️ Skipped / Duplicates: ${totalSkipped}` : null,
        ...allErrors.slice(0, 5)
      ].filter(Boolean);

      setImportProgress({
        active: false,
        percentage: 100,
        current: totalImported,
        total: totalRecords,
        created: totalImported,
        skipped: totalSkipped,
        logs: summaryLogs,
        complete: true
      });

      if (typeof onImportSuccess === 'function') {
        onImportSuccess();
      }
    } catch (err) {
      console.error('Bulk import error:', err);
      setImportProgress(prev => ({
        ...prev,
        active: false,
        complete: true,
        percentage: 100,
        logs: [...prev.logs, `❌ Network / Execution Error: ${err.message}`]
      }));
    } finally {
      setIsProcessing(false);
    }
  };

  const handleReset = () => {
    setFile(null);
    setParsedRows([]);
    setValidationSummary(null);
    setImportProgress(null);
    setPreviewFilter('ALL');
    setSearchQuery('');
    setCurrentPage(1);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  // Download rejected / invalid rows with exact issue reasons as CSV
  const handleDownloadIssuesReport = async () => {
    try {
      const invalidRows = parsedRows.filter(r => !r._isValid);
      if (invalidRows.length === 0) return;
      const { saveAs } = await import('file-saver');
      const exportData = invalidRows.map(r => ({
        'Row Number': r._rowIdx,
        'Firm Name': r.firm_name || '',
        'Party Tier': r.party_type || 'Dealer',
        'Mobile': r.primary_mobile || '',
        'Existing Party Code in Party Master': r._partyMatch?.partyCode || '',
        'Existing Party Firm Name': r._partyMatch?.firmName || '',
        'Existing Lead Ref ID': r._leadMatch?.leadRefId || '',
        'Existing Lead Customer/Company': r._leadMatch ? (r._leadMatch.company || r._leadMatch.name) : '',
        'Existing Lead Stage': r._leadMatch?.status || '',
        'Contact Person': r.contact_person || '',
        'State': r.state_name || '',
        'District': r.district_name || '',
        'Reason for Issue': (r._issues || []).join('; ')
      }));
      const csv = Papa.unparse(exportData);
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      saveAs(blob, `Party_Import_Issues_${new Date().toISOString().split('T')[0]}.csv`);
    } catch (err) {
      console.error('Error exporting issues:', err);
      alert('Could not export issues report: ' + err.message);
    }
  };

  // Structured breakdown of issue rows for quick inspection
  const issueBreakdown = useMemo(() => {
    const invalidRows = parsedRows.filter(r => !r._isValid);
    return invalidRows.map(r => ({
      rowIdx: r._rowIdx,
      firmName: r.firm_name || 'Unnamed Firm',
      mobile: r.primary_mobile || 'No Mobile',
      tier: r.party_type || 'Dealer',
      location: r.district_name ? `${r.district_name}, ${r.state_name}` : (r.state_name || 'N/A'),
      issues: r._issues || [],
      partyMatch: r._partyMatch || null,
      leadMatch: r._leadMatch || null,
      fileDupRow: r._fileDupRow || null
    }));
  }, [parsedRows]);

  // Filtered rows based on tabs and search query
  const filteredRows = useMemo(() => {
    let list = parsedRows;
    if (previewFilter === 'VALID') {
      list = list.filter(r => r._isValid);
    } else if (previewFilter === 'ISSUES') {
      list = list.filter(r => !r._isValid);
    }

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      list = list.filter(r =>
        (r.firm_name && r.firm_name.toLowerCase().includes(q)) ||
        (r.primary_mobile && String(r.primary_mobile).includes(q)) ||
        (r.contact_person && r.contact_person.toLowerCase().includes(q)) ||
        (r.district_name && r.district_name.toLowerCase().includes(q)) ||
        (r.state_name && r.state_name.toLowerCase().includes(q)) ||
        (r._issues && r._issues.some(issue => issue.toLowerCase().includes(q)))
      );
    }

    return list;
  }, [parsedRows, previewFilter, searchQuery]);

  // Pagination calculation
  const totalPages = pageSize === 'ALL' ? 1 : Math.ceil(filteredRows.length / pageSize) || 1;
  const safeCurrentPage = Math.min(Math.max(currentPage, 1), totalPages);

  const displayedRows = useMemo(() => {
    if (pageSize === 'ALL') return filteredRows;
    const start = (safeCurrentPage - 1) * pageSize;
    return filteredRows.slice(start, start + pageSize);
  }, [filteredRows, safeCurrentPage, pageSize]);

  if (!isOpen) return null;

  return (
    <div className={`${styles.dialog} crm-saas-modal-backdrop fixed inset-0 z-[1000] flex items-center justify-center p-2`}>
      <div className="crm-saas-modal w-full max-w-[1020px] max-h-[calc(100dvh-16px)] flex flex-col overflow-hidden rounded-2xl border border-solid border-line-strong bg-surface text-ink shadow-2xl">
        {/* Modal Header */}
        <div className="px-4 py-3 border-0 border-b border-solid border-line flex items-center justify-between gap-2 bg-canvas">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 shrink-0 rounded-xl bg-emerald-500/15 border border-solid border-emerald-500/25 flex items-center justify-center text-emerald-600 dark:text-emerald-400">
              <Upload size={18} />
            </div>
            <div>
              <h3 className="m-0 text-base font-extrabold text-ink tracking-tight">
                Bulk Import Party Master
              </h3>
              <p className="m-0 mt-0.5 text-xs text-muted">
                Upload CSV to onboard Channel Partners (Distributors, Dealers, Sub-Dealers)
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close party import"
            disabled={isProcessing}
            className="w-8 h-8 inline-flex items-center justify-center bg-transparent hover:bg-red-500/10 hover:text-red-500 border-0 text-muted disabled:cursor-not-allowed cursor-pointer rounded-lg transition-colors"
          >
            <X size={18} />
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-3 overflow-y-auto flex-1 flex flex-col gap-2.5">
          
          {/* If import in progress or complete */}
          {importProgress ? (
            <div className="flex flex-col gap-2.5">
              <div className="crm-saas-card bg-canvas border border-solid border-line rounded-xl p-4 text-center">
                <div className="text-base font-bold text-ink mb-2.5">
                  {importProgress.complete ? '🎉 Import Completed!' : '⏳ Importing Channel Partners...'}
                </div>

                {/* Progress bar */}
                <div className="w-full h-2 bg-line rounded-full overflow-hidden mb-3">
                  <div
                    className={`h-full transition-[width] duration-300 ease-out rounded-full ${
                      importProgress.complete ? 'bg-emerald-500' : 'bg-sky-500'
                    }`}
                    style={{ width: `${importProgress.percentage}%` }}
                  />
                </div>

                {/* Stats */}
                <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,160px),1fr))] gap-2.5 mt-2">
                  <div className="bg-sky-500/10 border border-solid border-sky-500/25 p-2.5 rounded-xl">
                    <div className="text-xl font-extrabold text-sky-600 dark:text-sky-400 tabular-nums">{importProgress.total}</div>
                    <div className="text-xs text-muted">Total Valid</div>
                  </div>
                  <div className="bg-emerald-500/10 border border-solid border-emerald-500/25 p-2.5 rounded-xl">
                    <div className="text-xl font-extrabold text-emerald-600 dark:text-emerald-400 tabular-nums">{importProgress.created}</div>
                    <div className="text-xs text-muted">Successfully Created</div>
                  </div>
                  <div className="bg-amber-500/10 border border-solid border-amber-500/25 p-2.5 rounded-xl">
                    <div className="text-xl font-extrabold text-amber-600 dark:text-amber-400 tabular-nums">{importProgress.skipped}</div>
                    <div className="text-xs text-muted">Skipped / Duplicates</div>
                  </div>
                </div>
              </div>

              {/* Logs */}
              <div className="bg-slate-950 border border-solid border-slate-800 rounded-xl px-3.5 py-3 max-h-[160px] overflow-y-auto font-mono text-xs text-slate-200 tabular-nums">
                <div className="font-bold text-slate-400 mb-1.5 text-[11px]">
                  Import Logs &amp; Audit Stream:
                </div>
                {importProgress.logs.map((log, i) => (
                  <div key={i} className="py-0.5">{log}</div>
                ))}
              </div>

              {importProgress.complete && (
                <div className="flex justify-end gap-2 mt-2">
                  <button
                    type="button"
                    onClick={onClose}
                    className="px-5 py-2.5 bg-gradient-to-br from-emerald-500 to-emerald-600 hover:from-emerald-400 hover:to-emerald-500 border-0 rounded-xl text-white font-bold cursor-pointer text-xs shadow-sm transition-all"
                  >
                    Done &amp; View Partners
                  </button>
                </div>
              )}
            </div>
          ) : (
            <>
              {/* 1. Import Mode Selector */}
              <div className="crm-saas-card bg-canvas border border-solid border-line rounded-xl p-3">
                <div className="text-xs font-bold text-ink mb-2.5">
                  1. Select Onboarding Scope:
                </div>
                <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,280px),1fr))] gap-2.5">
                  
                  {/* Mode Option A: FULL S01-S08 */}
                  <label
                    onClick={() => setImportMode('FULL')}
                    className={`rounded-xl border border-solid p-3 cursor-pointer flex items-start gap-2.5 transition-all ${
                      importMode === 'FULL'
                        ? 'border-emerald-500 bg-emerald-500/10 shadow-sm'
                        : 'border-line-strong bg-surface hover:bg-raised'
                    }`}
                  >
                    <input
                      type="radio"
                      name="importMode"
                      checked={importMode === 'FULL'}
                      onChange={() => setImportMode('FULL')}
                      className="mt-0.5 border border-solid border-line-strong accent-emerald-500"
                    />
                    <div>
                      <div className={`text-sm font-bold ${importMode === 'FULL' ? 'text-emerald-600 dark:text-emerald-400' : 'text-ink'}`}>
                        🟢 Full S01–S08 Onboarding (Recommended)
                      </div>
                      <div className="text-xs text-muted mt-0.5 leading-snug">
                        Imports full firm identity, billing mode, product category &amp; security terms. Automatically qualifies partner for S08 Activation!
                      </div>
                    </div>
                  </label>

                  {/* Mode Option B: S01 ONLY */}
                  <label
                    onClick={() => setImportMode('S01_ONLY')}
                    className={`rounded-xl border border-solid p-3 cursor-pointer flex items-start gap-2.5 transition-all ${
                      importMode === 'S01_ONLY'
                        ? 'border-sky-500 bg-sky-500/10 shadow-sm'
                        : 'border-line-strong bg-surface hover:bg-raised'
                    }`}
                  >
                    <input
                      type="radio"
                      name="importMode"
                      checked={importMode === 'S01_ONLY'}
                      onChange={() => setImportMode('S01_ONLY')}
                      className="mt-0.5 border border-solid border-line-strong accent-sky-500"
                    />
                    <div>
                      <div className={`text-sm font-bold ${importMode === 'S01_ONLY' ? 'text-sky-600 dark:text-sky-400' : 'text-ink'}`}>
                        🟡 Only S01 Master Registration
                      </div>
                      <div className="text-xs text-muted mt-0.5 leading-snug">
                        Creates basic party record with Firm Name &amp; Contacts. Subsequent stages (S02–S08) will be verified manually via CRM modal.
                      </div>
                    </div>
                  </label>

                </div>
              </div>

              {/* 2. Download Template Box */}
              <div className="bg-sky-500/8 border border-dashed border-sky-500/35 rounded-xl p-3 flex items-center justify-between flex-wrap gap-2.5">
                <div className="flex items-center gap-2.5">
                  <FileSpreadsheet size={22} className="text-sky-600 dark:text-sky-400 shrink-0" />
                  <div>
                    <div className="text-xs font-bold text-ink">
                      {importMode === 'FULL' ? 'Full S01–S08 Excel Template' : 'Only S01 Registration Excel Template'}
                    </div>
                    <div className="text-[11px] text-muted">
                      Includes Location Master dropdowns for State, District &amp; Location Name, plus Party Tier, Company, Billing Route &amp; Products.
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleDownloadTemplate}
                  className={`px-3.5 py-2 rounded-lg border border-solid font-bold text-xs cursor-pointer inline-flex items-center gap-1.5 transition-colors ${
                    importMode === 'FULL'
                      ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/25'
                      : 'bg-sky-500/15 border-sky-500/40 text-sky-700 dark:text-sky-300 hover:bg-sky-500/25'
                  }`}
                >
                  <Download size={14} /> {importMode === 'FULL' ? 'Download Full S01–S08 Template (.xlsx)' : 'Download Only S01 Template (.xlsx)'}
                </button>
              </div>

              {/* 3. File Upload Area */}
              <div
                className="bg-canvas hover:bg-raised border-2 border-dashed border-line-strong hover:border-emerald-500/50 rounded-xl p-4 text-center cursor-pointer relative transition-colors"
                onClick={() => fileInputRef.current?.click()}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".xlsx, .xls, .csv"
                  onChange={handleFileChange}
                  className="hidden border-0"
                />

                <Upload size={28} className="text-emerald-500 mx-auto mb-2" />

                {isValidating ? (
                  <div className="flex flex-col items-center gap-1.5 py-2">
                    <RefreshCw size={24} className="animate-spin text-sky-500" />
                    <div className="text-sm font-bold text-sky-600 dark:text-sky-400">
                      Cross-Checking Duplicates Across Party Master &amp; Leads...
                    </div>
                    <div className="text-xs text-muted">
                      Inspecting mobile numbers &amp; GSTINs against live database in real time
                    </div>
                  </div>
                ) : file ? (
                  <div>
                    <div className="text-sm font-bold text-emerald-600 dark:text-emerald-400">
                      Selected: {file.name}
                    </div>
                    <div className="text-xs text-muted mt-0.5 tabular-nums">
                      Size: {(file.size / 1024).toFixed(1)} KB • Click to change file
                    </div>
                  </div>
                ) : (
                  <div>
                    <div className="text-sm font-bold text-ink">
                      Click to choose or drag &amp; drop Excel or CSV file
                    </div>
                    <div className="text-xs text-muted mt-1">
                      Supports Excel (`.xlsx`, `.xls`) with dropdowns and comma-separated `.csv`
                    </div>
                  </div>
                )}
              </div>

              {/* 4. Pre-Flight Validation Preview */}
              {validationSummary && (
                <div className="flex flex-col gap-2.5">
                  {/* Top Bar: Title & Filter Badges */}
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <div className="text-sm font-extrabold text-ink tabular-nums">
                      Pre-Import Validation Preview ({validationSummary.total} Total Rows):
                    </div>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => { setPreviewFilter('VALID'); setCurrentPage(1); }}
                        className={`text-xs font-bold px-2.5 py-1 rounded-md border border-solid cursor-pointer tabular-nums transition-colors ${
                          previewFilter === 'VALID'
                            ? 'bg-emerald-500/25 border-emerald-500 text-emerald-700 dark:text-emerald-300'
                            : 'bg-emerald-500/12 border-emerald-500/30 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-500/20'
                        }`}
                        title="Click to view only valid rows"
                      >
                        ✓ {validationSummary.valid} Valid Rows
                      </button>
                      {validationSummary.invalid > 0 && (
                        <button
                          type="button"
                          onClick={() => { setPreviewFilter('ISSUES'); setCurrentPage(1); }}
                          className={`text-xs font-bold px-2.5 py-1 rounded-md border border-solid cursor-pointer tabular-nums transition-colors ${
                            previewFilter === 'ISSUES'
                              ? 'bg-red-500/25 border-red-500 text-red-700 dark:text-red-300'
                              : 'bg-red-500/12 border-red-500/30 text-red-600 dark:text-red-400 hover:bg-red-500/20'
                          }`}
                          title="Click to view only rows with issues"
                        >
                          ⚠️ {validationSummary.invalid} With Issues
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Dedicated Issues Breakdown Box */}
                  {validationSummary.invalid > 0 && (
                    <div className="bg-red-500/8 border border-solid border-red-500/30 rounded-xl p-3">
                      <div className="flex items-center justify-between flex-wrap gap-2 mb-2.5">
                        <div className="flex items-center gap-2">
                          <AlertTriangle size={18} className="text-red-500 shrink-0" />
                          <span className="text-xs font-extrabold text-red-600 dark:text-red-400 tabular-nums">
                            {validationSummary.invalid} Rows Have Issues (Skipped on Import)
                          </span>
                        </div>
                        <div className="flex gap-2 items-center">
                          <button
                            type="button"
                            onClick={() => {
                              setPreviewFilter(previewFilter === 'ISSUES' ? 'ALL' : 'ISSUES');
                              setCurrentPage(1);
                            }}
                            className={`px-2.5 py-1 border border-solid border-red-500 rounded-md text-xs font-bold cursor-pointer tabular-nums transition-colors ${
                              previewFilter === 'ISSUES'
                                ? 'bg-red-600 text-white hover:bg-red-700'
                                : 'bg-red-500/15 text-red-700 dark:text-red-300 hover:bg-red-500/25'
                            }`}
                          >
                            {previewFilter === 'ISSUES' ? 'Show All Rows in Table' : `🔍 Show Only ${validationSummary.invalid} Issues in Table`}
                          </button>
                          <button
                            type="button"
                            onClick={handleDownloadIssuesReport}
                            className="crm-saas-btn-secondary px-2.5 py-1 bg-surface border border-solid border-line-strong text-ink rounded-md text-xs font-semibold cursor-pointer inline-flex items-center gap-1.5"
                            title="Download Excel/CSV of rejected rows with issue reasons"
                          >
                            <Download size={13} /> Download Issues (.csv)
                          </button>
                        </div>
                      </div>

                      {/* Detailed Issue Rows List */}
                      <div className="max-h-[125px] overflow-y-auto flex flex-col gap-1.5 pr-1">
                        {issueBreakdown.map((item, idx) => (
                          <div
                            key={idx}
                            onClick={() => {
                              setPreviewFilter('ISSUES');
                              setSearchQuery(item.firmName !== 'Unnamed Firm' ? item.firmName : item.mobile);
                              setCurrentPage(1);
                            }}
                            className="flex items-center justify-between bg-surface hover:bg-raised px-2.5 py-1.5 rounded-lg text-xs border-0 border-l-[3px] border-solid border-red-500 cursor-pointer gap-2 flex-wrap transition-colors"
                            title="Click to filter this row in preview table"
                          >
                            <div className="flex items-center gap-2 overflow-hidden text-ellipsis whitespace-nowrap flex-1 min-w-0">
                              <span className="font-extrabold text-red-600 dark:text-red-400 tabular-nums">Row #{item.rowIdx}:</span>
                              <span className="font-bold text-ink">{item.firmName}</span>
                              <span className="text-muted font-mono tabular-nums">({item.mobile})</span>
                              <span className="text-muted text-[11px]">• {item.location}</span>
                            </div>

                            <div className="flex items-center gap-1.5 flex-wrap justify-end">
                              {item.partyMatch && (
                                <span className="bg-sky-500/15 border border-solid border-sky-500/40 text-sky-700 dark:text-sky-300 px-1.5 py-0.5 rounded font-extrabold text-[11px] inline-flex items-center gap-1 tabular-nums">
                                  🏢 Party ID: {item.partyMatch.partyCode}
                                </span>
                              )}
                              {item.leadMatch && (
                                <span className="bg-amber-500/15 border border-solid border-amber-500/40 text-amber-700 dark:text-amber-300 px-1.5 py-0.5 rounded font-extrabold text-[11px] inline-flex items-center gap-1 tabular-nums">
                                  🎯 Lead ID: #{item.leadMatch.leadRefId}
                                </span>
                              )}
                              <div className="text-red-600 dark:text-red-400 font-semibold">
                                {item.issues.join(' • ')}
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Filter Pills & Quick Search Bar */}
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <div className="flex gap-1.5 items-center flex-wrap">
                      <button
                        type="button"
                        onClick={() => { setPreviewFilter('ALL'); setCurrentPage(1); }}
                        className={`px-2.5 py-1 rounded-md text-xs font-bold cursor-pointer border border-solid tabular-nums transition-colors ${
                          previewFilter === 'ALL'
                            ? 'border-sky-500 bg-sky-500/15 text-sky-700 dark:text-sky-300'
                            : 'border-line-strong bg-surface text-muted hover:text-ink hover:bg-raised'
                        }`}
                      >
                        All Records ({validationSummary.total})
                      </button>
                      <button
                        type="button"
                        onClick={() => { setPreviewFilter('VALID'); setCurrentPage(1); }}
                        className={`px-2.5 py-1 rounded-md text-xs font-bold cursor-pointer border border-solid tabular-nums transition-colors ${
                          previewFilter === 'VALID'
                            ? 'border-emerald-500 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                            : 'border-line-strong bg-surface text-muted hover:text-ink hover:bg-raised'
                        }`}
                      >
                        ✓ Valid Only ({validationSummary.valid})
                      </button>
                      {validationSummary.invalid > 0 && (
                        <button
                          type="button"
                          onClick={() => { setPreviewFilter('ISSUES'); setCurrentPage(1); }}
                          className={`px-2.5 py-1 rounded-md text-xs font-bold cursor-pointer border border-solid tabular-nums transition-colors ${
                            previewFilter === 'ISSUES'
                              ? 'border-red-500 bg-red-500/20 text-red-700 dark:text-red-300'
                              : 'border-red-500/30 bg-red-500/8 text-red-600 dark:text-red-400 hover:bg-red-500/15'
                          }`}
                        >
                          ⚠️ Issues Only ({validationSummary.invalid})
                        </button>
                      )}
                    </div>

                    {/* Quick Search */}
                    <div className="relative flex items-center">
                      <input
                        type="text"
                        placeholder="Search firm, mobile, location name..."
                        value={searchQuery}
                        onChange={(e) => { setSearchQuery(e.target.value); setCurrentPage(1); }}
                        className="crm-saas-input py-1.5 pl-7 pr-6 bg-canvas border border-solid border-line-strong rounded-lg text-ink text-xs w-full sm:w-[220px]"
                      />
                      <Search size={13} className="absolute left-2.5 text-muted pointer-events-none" />
                      {searchQuery && (
                        <X
                          size={13}
                          className="absolute right-2 text-muted hover:text-ink cursor-pointer"
                          onClick={() => { setSearchQuery(''); setCurrentPage(1); }}
                        />
                      )}
                    </div>
                  </div>

                  {/* Preview Table with Frozen Header & Full Data Scrolling */}
                  <PartyTable id="Party/ImportPreview" widths={{ serialNo: 48, firm: 175, tier: 115, mobile: 120, contact: 144, location: 148, status: 210 }}>
                    {grid => <table data-column-resize-managed="true" className="w-full border-separate border-spacing-0 text-xs text-left" style={{ minWidth: grid.minWidth }}>
                      {grid.columns}
                      <thead className="sticky top-0 z-10 bg-raised">
                        <tr className="bg-raised text-muted border-0 border-b border-solid border-line">
                          <th className="py-2 px-3 sticky top-0 bg-raised border-0 border-b border-solid border-line">#{grid.handle('serialNo')}</th>
                          <th className="py-2 px-3 sticky top-0 bg-raised border-0 border-b border-solid border-line">Firm Name{grid.handle('firm')}</th>
                          <th className="py-2 px-3 sticky top-0 bg-raised border-0 border-b border-solid border-line">Tier{grid.handle('tier')}</th>
                          <th className="py-2 px-3 sticky top-0 bg-raised border-0 border-b border-solid border-line">Mobile{grid.handle('mobile')}</th>
                          <th className="py-2 px-3 sticky top-0 bg-raised border-0 border-b border-solid border-line">Contact Person{grid.handle('contact')}</th>
                          <th className="py-2 px-3 sticky top-0 bg-raised border-0 border-b border-solid border-line">Location{grid.handle('location')}</th>
                          <th className="py-2 px-3 sticky top-0 bg-raised border-0 border-b border-solid border-line">Status &amp; Validation Reason{grid.handle('status')}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {displayedRows.length === 0 ? (
                          <tr>
                            <td colSpan={7} className="p-8 text-center text-muted">
                              No records found matching current filter or search criteria.
                            </td>
                          </tr>
                        ) : (
                          displayedRows.map((r, i) => (
                            <tr
                              key={r._rowIdx || i}
                              className={r._isValid ? 'bg-transparent hover:bg-raised/60' : 'bg-red-500/8 hover:bg-red-500/12'}
                            >
                              <td className="py-2 px-3 text-muted border-0 border-b border-solid border-line tabular-nums">{r._rowIdx}</td>
                              <td className="py-2 px-3 font-semibold text-ink border-0 border-b border-solid border-line">{r.firm_name || '-'}</td>
                              <td className="py-2 px-3 text-muted border-0 border-b border-solid border-line">{r.party_type || 'Dealer'}</td>
                              <td className="py-2 px-3 font-mono text-ink border-0 border-b border-solid border-line tabular-nums">{r.primary_mobile || '-'}</td>
                              <td className="py-2 px-3 text-muted border-0 border-b border-solid border-line">{r.contact_person || '-'}</td>
                              <td className="py-2 px-3 text-muted border-0 border-b border-solid border-line">
                                {r.district_name ? `${r.district_name}, ${r.state_name}` : r.state_name}
                              </td>
                              <td className="py-2 px-3 border-0 border-b border-solid border-line">
                                {r._isValid ? (
                                  <span className="text-emerald-600 dark:text-emerald-400 font-bold text-xs">
                                    ✓ Valid &amp; Ready
                                  </span>
                                ) : (
                                  <div className="flex flex-col gap-1">
                                    {(r._partyMatch || r._leadMatch) && (
                                      <div className="flex items-center gap-1.5 flex-wrap">
                                        {r._partyMatch && (
                                          <span className="bg-sky-500/15 border border-solid border-sky-500/40 text-sky-700 dark:text-sky-300 px-1.5 py-0.5 rounded font-extrabold text-[11px] inline-flex items-center gap-1 tabular-nums">
                                            🏢 {r._partyMatch.partyCode}
                                          </span>
                                        )}
                                        {r._leadMatch && (
                                          <span className="bg-amber-500/15 border border-solid border-amber-500/40 text-amber-700 dark:text-amber-300 px-1.5 py-0.5 rounded font-extrabold text-[11px] inline-flex items-center gap-1 tabular-nums">
                                            🎯 Lead #{r._leadMatch.leadRefId}
                                          </span>
                                        )}
                                      </div>
                                    )}
                                    <span className="text-red-600 dark:text-red-400 font-bold text-xs">
                                      ⚠️ {r._issues[0]}
                                    </span>
                                    {r._issues.length > 1 && (
                                      <span className="text-red-500 dark:text-red-300 text-[11px]">
                                        +{r._issues.length - 1} more: {r._issues.slice(1).join(', ')}
                                      </span>
                                    )}
                                  </div>
                                )}
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>}
                  </PartyTable>

                  {/* Pagination & Full Data Controls */}
                  <StandardTablePagination
                    currentPage={safeCurrentPage}
                    totalRecords={filteredRows.length}
                    pageSize={pageSize === 'ALL' ? 100000 : Number(pageSize)}
                    onPageChange={setCurrentPage}
                    onPageSizeChange={(newSize) => {
                      setPageSize(newSize);
                      setCurrentPage(1);
                    }}
                    className="mt-1.5 rounded-lg"
                  />
                </div>
              )}

              {/* Action Buttons */}
              <div className="flex justify-between items-center pt-3 border-0 border-t border-solid border-line">
                <button
                  type="button"
                  onClick={handleReset}
                  disabled={!file || isProcessing}
                  className="px-3.5 py-2 bg-transparent hover:bg-raised border border-solid border-line-strong text-muted hover:text-ink rounded-lg text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer transition-colors"
                >
                  Clear Selection
                </button>

                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={onClose}
                    disabled={isProcessing}
                    className="crm-saas-btn-secondary px-4 py-2 bg-surface border border-solid border-line-strong text-ink rounded-lg text-xs font-semibold cursor-pointer disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    Cancel
                  </button>

                  <button
                    type="button"
                    onClick={handleStartImport}
                    disabled={!validationSummary || validationSummary.valid === 0 || isProcessing}
                    className={`px-5 py-2 border-0 rounded-lg text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-md tabular-nums transition-all ${
                      (!validationSummary || validationSummary.valid === 0 || isProcessing)
                        ? 'bg-emerald-500/40 cursor-not-allowed'
                        : 'bg-gradient-to-br from-emerald-500 to-emerald-600 hover:from-emerald-400 hover:to-emerald-500 cursor-pointer'
                    }`}
                  >
                    {isProcessing ? (
                      <>
                        <RefreshCw size={14} className="animate-spin" /> Processing...
                      </>
                    ) : (
                      <>
                        <Check size={15} /> Start Import ({validationSummary?.valid || 0} Records)
                      </>
                    )}
                  </button>
                </div>
              </div>
            </>
          )}

        </div>
      </div>
    </div>
  );
}
