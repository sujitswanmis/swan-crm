'use client';

import ExcelJS from 'exceljs';
import Papa from 'papaparse';
import { saveAs } from 'file-saver';
import {
  ASSET_CATEGORIES,
  COMMON_ACCESSORIES,
  CONTRACT_CATEGORIES,
  LICENSE_CATEGORIES,
  evaluateExpiryHealth,
  formatISTDateTime,
  getISTTodayISO,
  isContractKind,
  mergeCategoryLists,
} from '@/lib/complianceAssets';

const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

function styleHeader(row, fillHex = '1E3A8A') {
  row.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 10 };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: fillHex } };
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
  });
  row.height = 24;
}

function addStyledSheet(wb, name, columns, rows, headerHex = '1E3A8A') {
  const safeName = String(name || 'Sheet1').slice(0, 31).replace(/[\\/*?:[\]]/g, ' ');
  const ws = wb.addWorksheet(safeName);
  ws.columns = columns;
  styleHeader(ws.getRow(1), headerHex);
  for (const row of rows) {
    ws.addRow(row);
  }
  return ws;
}

async function saveWorkbook(wb, filename) {
  const buf = await wb.xlsx.writeBuffer();
  saveAs(new Blob([buf], { type: XLSX_MIME }), filename);
}

/* ============================================================================
 * PER-TAB EXCEL EXPORTS (All 8 Compliance & Assets Tabs)
 * ========================================================================== */

export async function exportComplianceVaultExcel({ items = [], mode = 'licenses' } = {}) {
  const wb = new ExcelJS.Workbook();
  const isContracts = mode === 'contracts';
  const todayIso = getISTTodayISO();
  wb.creator = 'SPC Workspace Compliance & Assets';
  wb.created = new Date();

  const cols = [
    { header: 'Record Kind', key: 'record_kind', width: 15 },
    { header: 'Category', key: 'category', width: 25 },
    { header: 'Title', key: 'title', width: 28 },
    { header: 'Ref / License No', key: 'reference_number', width: 20 },
    { header: isContracts ? 'Counterparty / Vendor' : 'Issuing Authority', key: 'party', width: 24 },
    { header: 'Branch', key: 'branch_name', width: 18 },
    { header: 'Issue Date', key: 'issue_date', width: 13 },
    { header: 'Expiry Date', key: 'expiry_date', width: 13 },
    { header: 'Health Status', key: 'health', width: 18 },
    { header: 'Workflow Status', key: 'workflow_status', width: 18 },
    { header: 'Renewal Frequency', key: 'renewal_frequency', width: 16 },
    { header: 'Notice Days', key: 'notice_period_days', width: 12 },
    { header: 'Auto Renew', key: 'auto_renew', width: 12 },
    ...(isContracts ? [{ header: 'Contract Value (INR)', key: 'contract_value', width: 18 }] : []),
    { header: 'Renewal Est (INR)', key: 'renewal_fee_estimate', width: 17 },
    { header: 'Owner Name', key: 'owner_name', width: 20 },
    { header: 'Owner Email', key: 'owner_email', width: 24 },
    { header: 'Updated By', key: 'updated_by_name', width: 20 },
    { header: 'Updated At (IST)', key: 'updated_at_ist', width: 22 },
    { header: 'Notes', key: 'notes', width: 28 },
  ];

  const rows = (items || []).map((it) => {
    const h = evaluateExpiryHealth(it.expiry_date, it.workflow_status, todayIso);
    return {
      record_kind: it.record_kind || (isContracts ? 'CONTRACT' : 'LICENSE'),
      category: it.category || '',
      title: it.title || '',
      reference_number: it.reference_number || '',
      party: isContracts ? (it.counterparty_name || it.issuing_authority || '') : (it.issuing_authority || it.counterparty_name || ''),
      branch_name: it.branch_name || 'Head Office',
      issue_date: it.issue_date || '',
      expiry_date: it.expiry_date || '',
      health: h.label,
      workflow_status: it.workflow_status || 'ACTIVE',
      renewal_frequency: it.renewal_frequency || 'ANNUAL',
      notice_period_days: Number(it.notice_period_days ?? 30),
      auto_renew: it.auto_renew ? 'YES' : 'NO',
      contract_value: Number(it.contract_value || 0),
      renewal_fee_estimate: Number(it.renewal_fee_estimate || 0),
      owner_name: it.owner_name || '',
      owner_email: it.owner_email || '',
      updated_by_name: it.updated_by_name || it.created_by_name || '',
      updated_at_ist: formatISTDateTime(it.updated_at || it.created_at),
      notes: it.notes || '',
    };
  });

  addStyledSheet(
    wb,
    isContracts ? 'Contracts & Renewals' : 'Licenses & Compliance',
    cols,
    rows,
    isContracts ? '4F46E5' : '0F766E'
  );
  await saveWorkbook(
    wb,
    `${isContracts ? 'Contracts-Renewals' : 'Licenses-Compliance'}-${todayIso}.xlsx`
  );
}

export async function exportAlertsCalendarExcel({ upcomingTimeline = [], alertLogs = [] } = {}) {
  const wb = new ExcelJS.Workbook();
  const todayIso = getISTTodayISO();
  wb.creator = 'SPC Workspace Compliance & Assets';

  addStyledSheet(
    wb,
    '90-Day Watchlist',
    [
      { header: 'Source Type', key: 'source', width: 15 },
      { header: 'Title / Asset', key: 'title', width: 30 },
      { header: 'Category', key: 'category', width: 24 },
      { header: 'Branch', key: 'branch', width: 18 },
      { header: 'Expiry Date', key: 'expiry', width: 14 },
      { header: 'Health Status', key: 'health', width: 18 },
      { header: 'Days Left', key: 'days', width: 12 },
      { header: 'Owner', key: 'owner', width: 22 },
      { header: 'Workflow Status', key: 'status', width: 18 },
    ],
    (upcomingTimeline || []).map((it) => ({
      source: it._isAsset ? 'Asset' : (it.record_kind || 'Compliance'),
      title: it.title || '',
      category: it.category || '',
      branch: it.branch_name || '',
      expiry: it.expiry_date || '',
      health: it.health?.label || '',
      days: it.health?.daysLeft ?? '',
      owner: it.owner_name || it.owner_email || 'Admin',
      status: it.workflow_status || '',
    })),
    'EA580C'
  );

  addStyledSheet(
    wb,
    'Sent Alert Logs',
    [
      { header: 'Sent At (IST)', key: 'sentAt', width: 22 },
      { header: 'Stage', key: 'stage', width: 15 },
      { header: 'Channel', key: 'channel', width: 12 },
      { header: 'Target Title', key: 'title', width: 28 },
      { header: 'Expiry Date', key: 'expiry', width: 14 },
      { header: 'Recipient', key: 'recipient', width: 22 },
      { header: 'Delivery Status', key: 'status', width: 14 },
      { header: 'Message Preview', key: 'preview', width: 42 },
    ],
    (alertLogs || []).map((a) => ({
      sentAt: formatISTDateTime(a.sent_at),
      stage: a.trigger_stage || '',
      channel: a.channel || 'IN_APP',
      title: a.target_title || '',
      expiry: a.expiry_date || '',
      recipient: a.recipient_name || a.recipient_email || '',
      status: a.delivery_status || '',
      preview: a.message_preview || '',
    })),
    'B45309'
  );

  await saveWorkbook(wb, `Compliance-Alerts-Calendar-${todayIso}.xlsx`);
}

export async function exportCompanyAssetsExcel({ assets = [] } = {}) {
  const wb = new ExcelJS.Workbook();
  const todayIso = getISTTodayISO();
  wb.creator = 'SPC Workspace Compliance & Assets';

  addStyledSheet(
    wb,
    'Company Assets Register',
    [
      { header: 'Asset Tag', key: 'tag', width: 14 },
      { header: 'Asset Name', key: 'name', width: 26 },
      { header: 'Category', key: 'cat', width: 24 },
      { header: 'Brand / Model', key: 'model', width: 20 },
      { header: 'Serial / IMEI', key: 'serial', width: 20 },
      { header: 'Vehicle Reg No', key: 'reg', width: 16 },
      { header: 'Branch', key: 'branch', width: 20 },
      { header: 'Location / Desk', key: 'loc', width: 18 },
      { header: 'Purchase Date', key: 'pdate', width: 13 },
      { header: 'Vendor', key: 'vendor', width: 20 },
      { header: 'Invoice No', key: 'inv', width: 16 },
      { header: 'Purchase Cost', key: 'cost', width: 15 },
      { header: 'Current Value', key: 'val', width: 15 },
      { header: 'Warranty Expiry', key: 'war', width: 14 },
      { header: 'Insurance Expiry', key: 'ins', width: 14 },
      { header: 'Next Service Due', key: 'svc', width: 14 },
      { header: 'Condition', key: 'cond', width: 12 },
      { header: 'Status', key: 'status', width: 13 },
      { header: 'Assigned Emp ID', key: 'empCode', width: 15 },
      { header: 'Assigned Employee', key: 'empName', width: 22 },
      { header: 'Dept', key: 'dept', width: 18 },
      { header: 'Issued Date', key: 'issuedAt', width: 14 },
      { header: 'Accessories', key: 'acc', width: 26 },
      { header: 'Acknowledged', key: 'ack', width: 14 },
      { header: 'Custom Fields', key: 'customFields', width: 32 },
      { header: 'Updated By', key: 'updBy', width: 20 },
      { header: 'Updated At (IST)', key: 'updAt', width: 22 },
      { header: 'Notes', key: 'notes', width: 28 },
    ],
    (assets || []).map((a) => ({
      tag: a.asset_tag || '',
      name: a.asset_name || '',
      cat: a.asset_category || '',
      model: a.brand_model || '',
      serial: a.serial_or_imei || '',
      reg: a.registration_no || '',
      branch: a.branch_name || 'Head Office',
      loc: a.location_label || '',
      pdate: a.purchase_date || '',
      vendor: a.vendor_name || '',
      inv: a.invoice_number || '',
      cost: Number(a.purchase_cost || 0),
      val: Number(a.current_value ?? a.purchase_cost ?? 0),
      war: a.warranty_expiry || '',
      ins: a.insurance_expiry || '',
      svc: a.next_service_due || '',
      cond: a.condition_grade || 'GOOD',
      status: a.status || 'AVAILABLE',
      empCode: a.assigned_emp_code || '',
      empName: a.assigned_emp_name || '',
      dept: a.assigned_department || '',
      issuedAt: a.assigned_at ? formatISTDateTime(a.assigned_at) : '',
      acc: Array.isArray(a.accessories_json) ? a.accessories_json.join(', ') : '',
      ack: a.acknowledged_at ? 'Yes' : a.status === 'ASSIGNED' ? 'Pending' : '—',
      customFields: a.custom_fields_json && typeof a.custom_fields_json === 'object'
        ? Object.entries(a.custom_fields_json).map(([k, v]) => `${k}: ${v}`).join('; ')
        : '',
      updBy: a.updated_by_name || a.created_by_name || '',
      updAt: formatISTDateTime(a.updated_at || a.created_at),
      notes: a.notes || '',
    })),
    '2563EB'
  );

  await saveWorkbook(wb, `Company-Assets-Register-${todayIso}.xlsx`);
}

export async function exportAssetCustodyExcel({
  holderGroups = [],
  assets = [],
  custodyLogs = [],
  myAssets = [],
  isSelfOnly = false,
} = {}) {
  const wb = new ExcelJS.Workbook();
  const todayIso = getISTTodayISO();
  wb.creator = 'SPC Workspace Compliance & Assets';

  if (isSelfOnly) {
    addStyledSheet(
      wb,
      'My Issued Assets',
      [
        { header: 'Asset Tag', key: 'tag', width: 14 },
        { header: 'Asset Name', key: 'name', width: 26 },
        { header: 'Category', key: 'cat', width: 22 },
        { header: 'Serial / IMEI', key: 'serial', width: 20 },
        { header: 'Condition', key: 'cond', width: 12 },
        { header: 'Accessories', key: 'acc', width: 26 },
        { header: 'Issued At (IST)', key: 'issuedAt', width: 22 },
        { header: 'Acknowledged At (IST)', key: 'ackAt', width: 22 },
      ],
      (myAssets || []).map((a) => ({
        tag: a.asset_tag || '',
        name: a.asset_name || '',
        cat: a.asset_category || '',
        serial: a.serial_or_imei || a.registration_no || '',
        cond: a.condition_grade || '',
        acc: Array.isArray(a.accessories_json) ? a.accessories_json.join(', ') : '',
        issuedAt: formatISTDateTime(a.assigned_at),
        ackAt: a.acknowledged_at ? formatISTDateTime(a.acknowledged_at) : 'Pending',
      })),
      '0F766E'
    );
    await saveWorkbook(wb, `My-Issued-Assets-${todayIso}.xlsx`);
    return;
  }

  addStyledSheet(
    wb,
    'Employee Holdings',
    [
      { header: 'Emp ID', key: 'empCode', width: 14 },
      { header: 'Employee Name', key: 'empName', width: 24 },
      { header: 'Department', key: 'dept', width: 20 },
      { header: 'Branch', key: 'branch', width: 18 },
      { header: 'Total Items', key: 'count', width: 12 },
      { header: 'Ack Count', key: 'ack', width: 12 },
      { header: 'Pending Ack', key: 'pending', width: 12 },
      { header: 'Total Value (INR)', key: 'val', width: 16 },
      { header: 'Asset Tags', key: 'tags', width: 34 },
      { header: 'Exit Alert', key: 'exit', width: 16 },
    ],
    (holderGroups || []).map((g) => {
      const list = g.assets || g.items || [];
      return {
        empCode: g.emp_code || '',
        empName: g.emp_name || '',
        dept: g.department || '',
        branch: g.branch_name || '',
        count: list.length,
        ack: g.ackedCount ?? g.ackCount ?? 0,
        pending: g.pendingAckCount ?? g.pendingCount ?? 0,
        val: Number(g.totalValue || 0),
        tags: list.map((i) => `${i.asset_tag} (${i.asset_name})`).join(', '),
        exit: g.hasExitAlert ? 'EXIT DUE' : 'Active',
      };
    }),
    '0F766E'
  );

  const assetById = new Map((assets || []).map((a) => [a.id, a]));
  addStyledSheet(
    wb,
    'Custody Handover Trail',
    [
      { header: 'Timestamp (IST)', key: 'ts', width: 22 },
      { header: 'Action', key: 'action', width: 14 },
      { header: 'Asset Tag', key: 'tag', width: 14 },
      { header: 'Asset Name', key: 'assetName', width: 24 },
      { header: 'Emp ID', key: 'empCode', width: 14 },
      { header: 'Employee Name', key: 'empName', width: 22 },
      { header: 'Department', key: 'dept', width: 18 },
      { header: 'Condition', key: 'cond', width: 12 },
      { header: 'Accessories', key: 'acc', width: 24 },
      { header: 'Processed By', key: 'actor', width: 20 },
      { header: 'Remarks', key: 'remarks', width: 28 },
    ],
    (custodyLogs || []).map((l) => {
      const a = assetById.get(l.asset_id);
      return {
        ts: formatISTDateTime(l.created_at),
        action: l.action_type || '',
        tag: a?.asset_tag || '',
        assetName: a?.asset_name || '',
        empCode: l.emp_code || '',
        empName: l.emp_name || '',
        dept: l.department || '',
        cond: l.condition_grade || '',
        acc: Array.isArray(l.accessories_json) ? l.accessories_json.join(', ') : '',
        actor: l.actor_name || '',
        remarks: l.remarks || '',
      };
    }),
    '1E3A8A'
  );

  await saveWorkbook(wb, `Asset-Custody-Report-${todayIso}.xlsx`);
}

export async function exportMaintenanceLogsExcel({ maintenanceLogs = [], assets = [] } = {}) {
  const wb = new ExcelJS.Workbook();
  const todayIso = getISTTodayISO();
  wb.creator = 'SPC Workspace Compliance & Assets';
  const assetById = new Map((assets || []).map((a) => [a.id, a]));

  addStyledSheet(
    wb,
    'Maintenance Logs',
    [
      { header: 'Asset Tag', key: 'tag', width: 14 },
      { header: 'Asset Name', key: 'name', width: 24 },
      { header: 'Service Date', key: 'date', width: 14 },
      { header: 'Service Type', key: 'type', width: 18 },
      { header: 'Vendor', key: 'vendor', width: 22 },
      { header: 'Cost (INR)', key: 'cost', width: 14 },
      { header: 'Odometer (km)', key: 'km', width: 14 },
      { header: 'Next Due Date', key: 'next', width: 14 },
      { header: 'Invoice Ref', key: 'inv', width: 18 },
      { header: 'Status', key: 'status', width: 14 },
      { header: 'Recorded By', key: 'recBy', width: 20 },
      { header: 'Logged At (IST)', key: 'recAt', width: 22 },
      { header: 'Notes', key: 'desc', width: 32 },
    ],
    (maintenanceLogs || []).map((m) => {
      const asset = assetById.get(m.asset_id);
      return {
        tag: asset?.asset_tag || '',
        name: asset?.asset_name || '',
        date: m.service_date || '',
        type: m.service_type || '',
        vendor: m.vendor_name || '',
        cost: Number(m.cost_amount || 0),
        km: m.odometer_km || '',
        next: m.next_due_date || '',
        inv: m.invoice_ref || '',
        status: m.status || '',
        recBy: m.recorded_by_name || '',
        recAt: formatISTDateTime(m.created_at),
        desc: m.description || '',
      };
    }),
    'B45309'
  );

  await saveWorkbook(wb, `Asset-Maintenance-Logs-${todayIso}.xlsx`);
}

export async function exportAuditTrailExcel({ auditLogs = [] } = {}) {
  const wb = new ExcelJS.Workbook();
  const todayIso = getISTTodayISO();
  wb.creator = 'SPC Workspace Compliance & Assets';

  addStyledSheet(
    wb,
    'Governance Audit Trail',
    [
      { header: 'Timestamp (IST)', key: 'ts', width: 22 },
      { header: 'Action', key: 'action', width: 24 },
      { header: 'Entity Type', key: 'entity', width: 22 },
      { header: 'Actor Name', key: 'actor', width: 22 },
      { header: 'Actor Role', key: 'role', width: 16 },
      { header: 'Summary', key: 'summary', width: 52 },
    ],
    (auditLogs || []).map((l) => ({
      ts: formatISTDateTime(l.created_at),
      action: l.action || '',
      entity: l.entity_type || '',
      actor: l.actor_name || '',
      role: l.actor_role || '',
      summary: l.summary || '',
    })),
    '334155'
  );

  await saveWorkbook(wb, `Compliance-Audit-Trail-${todayIso}.xlsx`);
}

function appendMonthlyBillingSheet(wb, billingAccounts = [], monthlyInvoices = []) {
  const accMap = new Map((billingAccounts || []).map((a) => [a.id, a]));
  addStyledSheet(
    wb,
    'Monthly Telecom Bills',
    [
      { header: 'Invoice ID', key: 'invoice_id', width: 20 },
      { header: 'Billable ID', key: 'billable_id', width: 16 },
      { header: 'Provider', key: 'provider_name', width: 16 },
      { header: 'Account Name', key: 'account_name', width: 26 },
      { header: 'Status', key: 'status', width: 14 },
      { header: 'Start Date', key: 'cycle_start_date', width: 14 },
      { header: 'End Date', key: 'cycle_end_date', width: 14 },
      { header: 'Due Date', key: 'due_date', width: 14 },
      { header: 'Amount (INR)', key: 'bill_amount', width: 15 },
      { header: 'Paid (INR)', key: 'paid_amount', width: 15 },
      { header: 'Outstanding (INR)', key: 'outstanding_amount', width: 16 },
      { header: 'Payment Date', key: 'payment_date', width: 14 },
      { header: 'Payment Mode', key: 'payment_mode', width: 15 },
      { header: 'UTR / Ref', key: 'payment_ref', width: 22 },
      { header: 'Payment history (date / amount / mode / reference)', key: 'payment_history', width: 52 },
      { header: 'Active SIMs', key: 'active_sim_count', width: 12 },
      { header: 'Updated By', key: 'updated_by_name', width: 20 },
      { header: 'Updated At (IST)', key: 'updated_at_ist', width: 22 },
    ],
    (monthlyInvoices || []).map((iv) => {
      const acc = accMap.get(iv.account_id);
      return {
        invoice_id: iv.invoice_id || '',
        billable_id: iv.billable_id || acc?.billable_id || '',
        provider_name: acc?.provider_name || iv.provider_name || '',
        account_name: acc?.account_name || iv.account_name || '',
        status: iv.effectiveStatus || iv.status || 'OUTSTANDING',
        cycle_start_date: iv.cycle_start_date || '',
        cycle_end_date: iv.cycle_end_date || '',
        due_date: iv.due_date || '',
        bill_amount: Number(iv.bill_amount || 0),
        paid_amount: Number(iv.paid_amount || 0),
        outstanding_amount: Number(iv.outstanding_amount || 0),
        payment_date: iv.payment_date || '',
        payment_mode: iv.payment_mode || '',
        payment_ref: iv.payment_ref || '',
        payment_history: (iv.payment_history || []).map(p =>
          [p.date, Number(p.amount).toFixed(2), p.mode, p.ref].filter(Boolean).join(' / ')).join(' | '),
        active_sim_count: iv.active_sim_count ?? '',
        updated_by_name: iv.updated_by_name || iv.created_by_name || '',
        updated_at_ist: formatISTDateTime(iv.updated_at || iv.created_at),
      };
    }),
    '0F766E'
  );
}

export async function exportMonthlyBillingExcel({ billingAccounts = [], monthlyInvoices = [] } = {}) {
  const wb = new ExcelJS.Workbook();
  const todayIso = getISTTodayISO();
  appendMonthlyBillingSheet(wb, billingAccounts, monthlyInvoices);
  await saveWorkbook(wb, `Monthly-Telecom-Bills-${todayIso}.xlsx`);
}

export async function exportComplianceAndAssetsExcel({
  items = [],
  assets = [],
  maintenanceLogs = [],
  custodyLogs = [],
  auditLogs = [],
  billingAccounts = [],
  monthlyInvoices = [],
}) {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'SPC Workspace Compliance & Assets';
  wb.created = new Date();
  const todayIso = getISTTodayISO();
  const assetById = new Map((assets || []).map((a) => [a.id, a]));

  addStyledSheet(
    wb,
    'Compliance & Contracts',
    [
      { header: 'Record Kind', key: 'kind', width: 15 },
      { header: 'Category', key: 'cat', width: 24 },
      { header: 'Title', key: 'title', width: 28 },
      { header: 'Ref / License No', key: 'ref', width: 20 },
      { header: 'Authority / Counterparty', key: 'party', width: 24 },
      { header: 'Branch', key: 'branch', width: 16 },
      { header: 'Issue Date', key: 'issue', width: 13 },
      { header: 'Expiry Date', key: 'expiry', width: 13 },
      { header: 'Health Status', key: 'health', width: 18 },
      { header: 'Contract Value (INR)', key: 'val', width: 18 },
      { header: 'Renewal Est (INR)', key: 'fee', width: 18 },
      { header: 'Owner', key: 'owner', width: 20 },
      { header: 'Updated By', key: 'updBy', width: 20 },
      { header: 'Updated At (IST)', key: 'updAt', width: 22 },
    ],
    (items || []).map((it) => {
      const h = evaluateExpiryHealth(it.expiry_date, it.workflow_status, todayIso);
      return {
        kind: it.record_kind,
        cat: it.category,
        title: it.title,
        ref: it.reference_number || '',
        party: it.counterparty_name || it.issuing_authority || '',
        branch: it.branch_name || '',
        issue: it.issue_date || '',
        expiry: it.expiry_date || '',
        health: h.label,
        val: Number(it.contract_value || 0),
        fee: Number(it.renewal_fee_estimate || 0),
        owner: it.owner_name || it.owner_email || '',
        updBy: it.updated_by_name || it.created_by_name || '',
        updAt: formatISTDateTime(it.updated_at || it.created_at),
      };
    }),
    '0F766E'
  );

  addStyledSheet(
    wb,
    'Company Assets Register',
    [
      { header: 'Asset Tag', key: 'tag', width: 14 },
      { header: 'Asset Name', key: 'name', width: 26 },
      { header: 'Category', key: 'cat', width: 22 },
      { header: 'Brand / Model', key: 'model', width: 20 },
      { header: 'Serial / IMEI', key: 'serial', width: 20 },
      { header: 'Vehicle Reg No', key: 'reg', width: 16 },
      { header: 'Branch', key: 'branch', width: 16 },
      { header: 'Purchase Cost', key: 'cost', width: 15 },
      { header: 'Current Value', key: 'val', width: 15 },
      { header: 'Warranty Expiry', key: 'war', width: 14 },
      { header: 'Insurance Expiry', key: 'ins', width: 14 },
      { header: 'Status', key: 'status', width: 13 },
      { header: 'Assigned Emp ID', key: 'empCode', width: 14 },
      { header: 'Assigned Employee', key: 'emp', width: 22 },
      { header: 'Dept', key: 'dept', width: 16 },
      { header: 'Acknowledged', key: 'ack', width: 14 },
      { header: 'Custom Fields', key: 'customFields', width: 32 },
      { header: 'Updated By', key: 'updBy', width: 20 },
      { header: 'Updated At (IST)', key: 'updAt', width: 22 },
    ],
    (assets || []).map((a) => ({
      tag: a.asset_tag,
      name: a.asset_name,
      cat: a.asset_category,
      model: a.brand_model || '',
      serial: a.serial_or_imei || '',
      reg: a.registration_no || '',
      branch: a.branch_name || '',
      cost: Number(a.purchase_cost || 0),
      val: Number(a.current_value || 0),
      war: a.warranty_expiry || '',
      ins: a.insurance_expiry || '',
      status: a.status,
      empCode: a.assigned_emp_code || '',
      emp: a.assigned_emp_name || '',
      dept: a.assigned_department || '',
      ack: a.acknowledged_at ? 'Yes' : a.status === 'ASSIGNED' ? 'Pending' : '—',
      customFields: a.custom_fields_json && typeof a.custom_fields_json === 'object'
        ? Object.entries(a.custom_fields_json).map(([k, v]) => `${k}: ${v}`).join('; ')
        : '',
      updBy: a.updated_by_name || a.created_by_name || '',
      updAt: formatISTDateTime(a.updated_at || a.created_at),
    })),
    '1E3A8A'
  );

  addStyledSheet(
    wb,
    'Custody & Handover Trail',
    [
      { header: 'Timestamp (IST)', key: 'ts', width: 22 },
      { header: 'Action', key: 'action', width: 14 },
      { header: 'Asset Tag', key: 'tag', width: 14 },
      { header: 'Emp ID', key: 'empCode', width: 14 },
      { header: 'Employee Name', key: 'empName', width: 22 },
      { header: 'Department', key: 'dept', width: 18 },
      { header: 'Condition', key: 'cond', width: 12 },
      { header: 'Accessories', key: 'acc', width: 24 },
      { header: 'Processed By', key: 'actor', width: 20 },
      { header: 'Remarks', key: 'remarks', width: 28 },
    ],
    (custodyLogs || []).map((l) => ({
      ts: formatISTDateTime(l.created_at),
      action: l.action_type || '',
      tag: assetById.get(l.asset_id)?.asset_tag || '',
      empCode: l.emp_code || '',
      empName: l.emp_name || '',
      dept: l.department || '',
      cond: l.condition_grade || '',
      acc: Array.isArray(l.accessories_json) ? l.accessories_json.join(', ') : '',
      actor: l.actor_name || '',
      remarks: l.remarks || '',
    })),
    '0F766E'
  );

  addStyledSheet(
    wb,
    'Maintenance Logs',
    [
      { header: 'Asset Tag', key: 'tag', width: 14 },
      { header: 'Service Date', key: 'date', width: 14 },
      { header: 'Service Type', key: 'type', width: 18 },
      { header: 'Vendor', key: 'vendor', width: 22 },
      { header: 'Cost (INR)', key: 'cost', width: 14 },
      { header: 'Odometer (km)', key: 'km', width: 14 },
      { header: 'Next Due Date', key: 'next', width: 14 },
      { header: 'Invoice Ref', key: 'inv', width: 18 },
      { header: 'Status', key: 'status', width: 14 },
      { header: 'Recorded By', key: 'recBy', width: 20 },
      { header: 'Logged At (IST)', key: 'recAt', width: 22 },
      { header: 'Notes', key: 'desc', width: 32 },
    ],
    (maintenanceLogs || []).map((m) => ({
      tag: assetById.get(m.asset_id)?.asset_tag || '',
      date: m.service_date || '',
      type: m.service_type,
      vendor: m.vendor_name || '',
      cost: Number(m.cost_amount || 0),
      km: m.odometer_km || '',
      next: m.next_due_date || '',
      inv: m.invoice_ref || '',
      status: m.status,
      recBy: m.recorded_by_name || '',
      recAt: formatISTDateTime(m.created_at),
      desc: m.description || '',
    })),
    'B45309'
  );

  addStyledSheet(
    wb,
    'Governance Audit Trail',
    [
      { header: 'Timestamp (IST)', key: 'ts', width: 22 },
      { header: 'Action', key: 'action', width: 22 },
      { header: 'Actor', key: 'actor', width: 22 },
      { header: 'Summary', key: 'summary', width: 52 },
    ],
    (auditLogs || []).map((l) => ({
      ts: formatISTDateTime(l.created_at),
      action: l.action || '',
      actor: l.actor_name || '',
      summary: l.summary || '',
    })),
    '334155'
  );

  appendMonthlyBillingSheet(wb, billingAccounts, monthlyInvoices);

  await saveWorkbook(wb, `Compliance-And-Assets-Register-${todayIso}.xlsx`);
}

/* ============================================================================
 * IMPORT SCHEMAS, SAMPLE TEMPLATES & EXCEL / CSV PARSER
 * ========================================================================== */

export const COMPLIANCE_IMPORT_SCHEMAS = {
  licenses: {
    key: 'licenses',
    label: 'Licenses & Compliance',
    sheetName: 'Licenses & Compliance',
    colorHex: '0F766E',
    defaultKind: 'LICENSE',
    columns: [
      { header: 'Record Kind', key: 'record_kind', width: 15, dropdownKey: 'licenseKinds', aliases: ['record kind', 'type', 'kind'] },
      { header: 'Category', key: 'category', width: 25, dropdownKey: 'licenseCategories', aliases: ['category'] },
      { header: 'Title', key: 'title', width: 28, required: true, aliases: ['title', 'title*', 'license name'] },
      { header: 'Ref / License No', key: 'reference_number', width: 20, aliases: ['ref / license no', 'ref', 'reference number', 'license no', 'ref no'] },
      { header: 'Issuing Authority', key: 'issuing_authority', width: 24, aliases: ['issuing authority', 'authority / counterparty', 'authority'] },
      { header: 'Branch', key: 'branch_name', width: 18, dropdownKey: 'branches', aliases: ['branch', 'branch name'] },
      { header: 'Issue Date', key: 'issue_date', width: 14, isDate: true, aliases: ['issue date'] },
      { header: 'Expiry Date', key: 'expiry_date', width: 14, isDate: true, aliases: ['expiry date'] },
      { header: 'Renewal Frequency', key: 'renewal_frequency', width: 16, dropdownKey: 'renewalFrequencies', aliases: ['renewal frequency', 'frequency'] },
      { header: 'Notice Days', key: 'notice_period_days', width: 12, aliases: ['notice days'] },
      { header: 'Auto Renew', key: 'auto_renew', width: 12, dropdownKey: 'yesNo', aliases: ['auto renew'] },
      { header: 'Renewal Est (INR)', key: 'renewal_fee_estimate', width: 16, aliases: ['renewal est (inr)', 'renewal est', 'fee'] },
      { header: 'Owner Emp ID', key: 'owner_emp_code', width: 14, dropdownKey: 'empCodes', aliases: ['owner emp id', 'emp id'] },
      { header: 'Owner Name', key: 'owner_name', width: 20, aliases: ['owner name', 'owner'] },
      { header: 'Owner Email', key: 'owner_email', width: 22, aliases: ['owner email'] },
      { header: 'Workflow Status', key: 'workflow_status', width: 18, dropdownKey: 'workflowStatuses', aliases: ['workflow status', 'status'] },
      { header: 'Notes', key: 'notes', width: 26, aliases: ['notes'] },
    ],
    sampleRow: {
      record_kind: 'LICENSE',
      category: LICENSE_CATEGORIES[0],
      title: 'GST Registration - Head Office',
      reference_number: '27AABCS1234F1Z5',
      issuing_authority: 'GST Council India',
      branch_name: 'Head Office',
      issue_date: '2026-04-01',
      expiry_date: '2027-03-31',
      renewal_frequency: 'ANNUAL',
      notice_period_days: 30,
      auto_renew: 'NO',
      renewal_fee_estimate: 5000,
      owner_emp_code: '50479',
      owner_name: '',
      owner_email: '',
      workflow_status: 'ACTIVE',
      notes: 'Annual compliance filing check',
    },
    guideRows: [
      ['Record Kind', 'LICENSE or VEHICLE_DOC'],
      ['Category', LICENSE_CATEGORIES.join(' | ')],
      ['Date Format', 'YYYY-MM-DD or DD-MM-YYYY (evaluated in IST)'],
      ['Renewal Frequency', 'MONTHLY | QUARTERLY | HALF_YEARLY | ANNUAL | BIENNIAL | TRIENNIAL | ONE_TIME | CUSTOM'],
      ['Upsert Rule', 'Matching Reference No (or Title + Branch) updates existing record; new ones are created.'],
    ],
  },
  contracts: {
    key: 'contracts',
    label: 'Contracts & Renewals',
    sheetName: 'Contracts & Renewals',
    colorHex: '4F46E5',
    defaultKind: 'CONTRACT',
    columns: [
      { header: 'Record Kind', key: 'record_kind', width: 15, dropdownKey: 'contractKinds', aliases: ['record kind', 'type', 'kind'] },
      { header: 'Category', key: 'category', width: 26, dropdownKey: 'contractCategories', aliases: ['category'] },
      { header: 'Title', key: 'title', width: 28, required: true, aliases: ['title', 'title*', 'contract title'] },
      { header: 'Ref / Contract No', key: 'reference_number', width: 20, aliases: ['ref / contract no', 'ref / license no', 'ref', 'reference number'] },
      { header: 'Counterparty / Vendor', key: 'counterparty_name', width: 24, aliases: ['counterparty / vendor', 'authority / counterparty', 'counterparty', 'vendor'] },
      { header: 'Branch', key: 'branch_name', width: 18, dropdownKey: 'branches', aliases: ['branch', 'branch name'] },
      { header: 'Issue Date', key: 'issue_date', width: 14, isDate: true, aliases: ['issue date', 'start date'] },
      { header: 'Expiry Date', key: 'expiry_date', width: 14, isDate: true, aliases: ['expiry date', 'end date'] },
      { header: 'Lock-in Date', key: 'lock_in_date', width: 14, isDate: true, aliases: ['lock-in date', 'lock in date'] },
      { header: 'Escalation Date', key: 'escalation_date', width: 14, isDate: true, aliases: ['escalation date'] },
      { header: 'Renewal Frequency', key: 'renewal_frequency', width: 16, dropdownKey: 'renewalFrequencies', aliases: ['renewal frequency', 'frequency'] },
      { header: 'Notice Days', key: 'notice_period_days', width: 12, aliases: ['notice days'] },
      { header: 'Auto Renew', key: 'auto_renew', width: 12, dropdownKey: 'yesNo', aliases: ['auto renew'] },
      { header: 'Contract Value (INR)', key: 'contract_value', width: 18, aliases: ['contract value (inr)', 'contract value'] },
      { header: 'Renewal Est (INR)', key: 'renewal_fee_estimate', width: 17, aliases: ['renewal est (inr)', 'renewal est'] },
      { header: 'Owner Emp ID', key: 'owner_emp_code', width: 14, dropdownKey: 'empCodes', aliases: ['owner emp id', 'emp id'] },
      { header: 'Owner Name', key: 'owner_name', width: 20, aliases: ['owner name', 'owner'] },
      { header: 'Workflow Status', key: 'workflow_status', width: 18, dropdownKey: 'workflowStatuses', aliases: ['workflow status', 'status'] },
      { header: 'Notes', key: 'notes', width: 26, aliases: ['notes'] },
    ],
    sampleRow: {
      record_kind: 'RENT_LEASE',
      category: CONTRACT_CATEGORIES[0],
      title: 'Warehouse Lease Agreement - Raian',
      reference_number: 'LEASE-RAIAN-2026',
      counterparty_name: 'ABC Industrial Estates',
      branch_name: 'Head Office',
      issue_date: '2026-01-01',
      expiry_date: '2027-01-01',
      lock_in_date: '2026-07-01',
      escalation_date: '',
      renewal_frequency: 'ANNUAL',
      notice_period_days: 60,
      auto_renew: 'NO',
      contract_value: 600000,
      renewal_fee_estimate: 630000,
      owner_emp_code: '50479',
      owner_name: '',
      workflow_status: 'ACTIVE',
      notes: '5% escalation on renewal',
    },
    guideRows: [
      ['Record Kind', 'CONTRACT | RENT_LEASE | INSURANCE | AMC | SUBSCRIPTION'],
      ['Category', CONTRACT_CATEGORIES.join(' | ')],
      ['Date Format', 'YYYY-MM-DD or DD-MM-YYYY (IST)'],
    ],
  },
  assets: {
    key: 'assets',
    label: 'Company Assets',
    sheetName: 'Company Assets Register',
    colorHex: '2563EB',
    columns: [
      { header: 'Asset Tag', key: 'asset_tag', width: 16, aliases: ['asset tag', 'tag'] },
      { header: 'Custom Tag Prefix', key: 'custom_tag_prefix', width: 18, aliases: ['custom tag prefix', 'tag prefix', 'branch code'] },
      { header: 'Asset Name', key: 'asset_name', width: 26, required: true, aliases: ['asset name', 'name'] },
      { header: 'Category', key: 'asset_category', width: 24, dropdownKey: 'assetCategories', aliases: ['category', 'asset category'] },
      { header: 'Brand / Model', key: 'brand_model', width: 20, aliases: ['brand / model', 'brand', 'model'] },
      { header: 'Serial / IMEI', key: 'serial_or_imei', width: 20, aliases: ['serial / imei', 'serial / imei / reg', 'serial', 'imei'] },
      { header: 'Vehicle Reg No', key: 'registration_no', width: 16, aliases: ['vehicle reg no', 'reg no'] },
      { header: 'Branch', key: 'branch_name', width: 18, dropdownKey: 'branches', aliases: ['branch', 'branch name'] },
      { header: 'Location / Desk', key: 'location_label', width: 18, aliases: ['location / desk', 'location', 'desk'] },
      { header: 'Purchase Date', key: 'purchase_date', width: 13, isDate: true, aliases: ['purchase date'] },
      { header: 'Vendor', key: 'vendor_name', width: 20, aliases: ['vendor', 'vendor name'] },
      { header: 'Invoice No', key: 'invoice_number', width: 16, aliases: ['invoice no', 'invoice number'] },
      { header: 'Purchase Cost', key: 'purchase_cost', width: 14, aliases: ['purchase cost', 'cost'] },
      { header: 'Current Value', key: 'current_value', width: 14, aliases: ['current value', 'value'] },
      { header: 'Warranty Expiry', key: 'warranty_expiry', width: 14, isDate: true, aliases: ['warranty expiry'] },
      { header: 'Insurance Expiry', key: 'insurance_expiry', width: 14, isDate: true, aliases: ['insurance expiry'] },
      { header: 'Next Service Due', key: 'next_service_due', width: 14, isDate: true, aliases: ['next service due', 'next due'] },
      { header: 'Condition', key: 'condition_grade', width: 12, dropdownKey: 'assetConditions', aliases: ['condition', 'condition grade'] },
      { header: 'Status', key: 'status', width: 13, dropdownKey: 'assetStatuses', aliases: ['status'] },
      { header: 'Assigned Emp ID', key: 'assigned_emp_code', width: 15, dropdownKey: 'empCodes', aliases: ['assigned emp id', 'emp id', 'emp code'] },
      { header: 'Assigned Employee', key: 'assigned_emp_name', width: 22, aliases: ['assigned employee', 'employee name'] },
      { header: 'Assigned Email', key: 'assigned_email', width: 22, aliases: ['assigned email', 'emp email'] },
      { header: 'Issued Date', key: 'assigned_at', width: 14, isDate: true, aliases: ['issued date', 'issue date', 'handover date', 'assigned date'] },
      { header: 'Accessories', key: 'accessories', width: 24, aliases: ['accessories'] },
      { header: 'Custom Fields', key: 'custom_fields', width: 32, aliases: ['custom fields', 'custom specs', 'extra fields'] },
      { header: 'Notes', key: 'notes', width: 26, aliases: ['notes'] },
    ],
    sampleRow: {
      asset_tag: '',
      custom_tag_prefix: '',
      asset_name: 'Dell Latitude 5440',
      asset_category: ASSET_CATEGORIES[0],
      brand_model: 'Dell 5440 i5 16GB',
      serial_or_imei: '5CG3192XYZ',
      registration_no: '',
      branch_name: 'New Swan Multitech Limited Raian',
      location_label: 'IT Bay 2',
      purchase_date: '2026-12-01',
      vendor_name: 'Dell India Partner',
      invoice_number: 'INV-2026-88',
      purchase_cost: 62000,
      current_value: 62000,
      warranty_expiry: '2029-12-01',
      insurance_expiry: '',
      next_service_due: '',
      condition_grade: 'NEW',
      status: 'ASSIGNED',
      assigned_emp_code: '50479',
      assigned_emp_name: '',
      assigned_email: '',
      assigned_at: '2026-12-01',
      accessories: 'Charger / Adapter, Laptop Bag / Sleeve',
      custom_fields: 'RAM: 16GB; Storage: 512GB SSD',
      notes: 'Leave Asset Tag blank to auto-generate {BRANCH_CODE}-AST-0001 (e.g. NSMLR-AST-0001)',
    },
    guideRows: [
      ['Asset Tag', 'Leave blank to auto-generate {BRANCH_CODE}-AST-0001 (e.g., NSMLR-AST-0001); provide existing Asset Tag to update'],
      ['Custom Tag Prefix', 'Optional custom prefix override when Asset Tag is blank (e.g. NSMLR-IT generates NSMLR-IT-AST-0001)'],
      ['Custom Fields', 'Optional extra key-value specs separated by semicolon, e.g. RAM: 16GB; Storage: 512GB SSD'],
      ['Category', ASSET_CATEGORIES.join(' | ')],
      ['Condition', 'NEW | GOOD | FAIR | DAMAGED'],
      ['Status', 'AVAILABLE | ASSIGNED | ACTIVE | INACTIVE | HOLD | SAFE_CUSTODY | IN_REPAIR | DEREGISTERED | RETIRED | LOST'],
      ['Assigned Emp ID', 'Optional Emp ID (e.g. 50479); automatically resolves employee & records custody log'],
      ['Accessories', COMMON_ACCESSORIES.join(', ')],
    ],
  },
  custody: {
    key: 'custody',
    label: 'Issue & Custody (Bulk Emp ID)',
    sheetName: 'Custody Import',
    colorHex: '0F766E',
    columns: [
      { header: 'Asset Tag', key: 'asset_tag', width: 16, required: true, dropdownKey: 'assetTags', aliases: ['asset tag', 'tag'] },
      { header: 'Action', key: 'action_type', width: 14, required: true, dropdownKey: 'custodyActions', aliases: ['action', 'action type'] },
      { header: 'Emp ID', key: 'emp_code', width: 15, dropdownKey: 'empCodes', aliases: ['emp id', 'assigned emp id', 'emp code'] },
      { header: 'Employee Name', key: 'emp_name', width: 22, aliases: ['employee name', 'emp name'] },
      { header: 'Emp Email', key: 'emp_email', width: 22, aliases: ['emp email', 'email'] },
      { header: 'Issued Date', key: 'issued_at', width: 14, isDate: true, aliases: ['issued date', 'issue date', 'handover date'] },
      { header: 'Condition', key: 'condition_grade', width: 12, dropdownKey: 'assetConditions', aliases: ['condition', 'condition grade'] },
      { header: 'Accessories', key: 'accessories', width: 28, aliases: ['accessories'] },
      { header: 'Next Status', key: 'next_status', width: 15, dropdownKey: 'returnNextStatuses', aliases: ['next status'] },
      { header: 'Remarks', key: 'remarks', width: 30, aliases: ['remarks', 'notes'] },
    ],
    sampleRow: {
      asset_tag: 'AST-0001',
      action_type: 'ISSUE',
      emp_code: '50479',
      emp_name: '',
      emp_email: '',
      issued_at: '2026-12-14',
      condition_grade: 'GOOD',
      accessories: 'SIM Card / Tray Pin',
      next_status: 'AVAILABLE',
      remarks: 'Issued via Excel bulk custody update',
    },
    guideRows: [
      ['Asset Tag', 'Existing Asset Tag (e.g., AST-0001)'],
      ['Action', 'ISSUE | TRANSFER | RETURN | RETIRE'],
      ['Emp ID', 'Required for ISSUE & TRANSFER (matches Employee ID from HRMS directory)'],
      ['Next Status', 'Used on RETURN: AVAILABLE | IN_REPAIR | SAFE_CUSTODY | HOLD | INACTIVE | DEREGISTERED'],
    ],
  },
  maintenance: {
    key: 'maintenance',
    label: 'Maintenance Logs',
    sheetName: 'Maintenance Logs',
    colorHex: 'B45309',
    columns: [
      { header: 'Asset Tag', key: 'asset_tag', width: 16, required: true, dropdownKey: 'assetTags', aliases: ['asset tag', 'tag'] },
      { header: 'Service Type', key: 'service_type', width: 20, dropdownKey: 'maintenanceTypes', aliases: ['service type', 'type'] },
      { header: 'Service Date', key: 'service_date', width: 14, isDate: true, aliases: ['service date', 'date'] },
      { header: 'Next Due Date', key: 'next_due_date', width: 14, isDate: true, aliases: ['next due date', 'next service due'] },
      { header: 'Vendor', key: 'vendor_name', width: 22, aliases: ['vendor', 'vendor name'] },
      { header: 'Odometer (km)', key: 'odometer_km', width: 14, aliases: ['odometer (km)', 'odometer'] },
      { header: 'Cost (INR)', key: 'cost_amount', width: 14, aliases: ['cost (inr)', 'cost'] },
      { header: 'Invoice Ref', key: 'invoice_ref', width: 18, aliases: ['invoice ref', 'invoice'] },
      { header: 'Status', key: 'status', width: 15, dropdownKey: 'maintenanceStatuses', aliases: ['status'] },
      { header: 'Notes', key: 'description', width: 32, aliases: ['notes', 'description'] },
    ],
    sampleRow: {
      asset_tag: 'AST-0001',
      service_type: 'PREVENTIVE',
      service_date: '2026-12-14',
      next_due_date: '2027-06-14',
      vendor_name: 'Authorised Service Center',
      odometer_km: '',
      cost_amount: 1500,
      invoice_ref: 'SRV-9012',
      status: 'COMPLETED',
      description: 'Routine 6-month service',
    },
    guideRows: [
      ['Asset Tag', 'Must match existing Asset Tag (e.g., AST-0001)'],
      ['Service Type', 'PREVENTIVE | REPAIR | AMC_VISIT | WARRANTY_CLAIM | INSURANCE_RENEWAL | VEHICLE_SERVICE'],
      ['Status', 'COMPLETED | SCHEDULED | IN_PROGRESS (IN_PROGRESS sets asset IN_REPAIR)'],
    ],
  },
  monthly_billing: {
    key: 'monthly_billing',
    label: 'Monthly Telecom / Utility Bills',
    sheetName: 'Monthly Telecom Bills',
    colorHex: '0F766E',
    columns: [
      { header: 'Invoice ID', key: 'invoice_id', width: 20, required: true, aliases: ['invoice id', 'invoice no', 'invoice'] },
      { header: 'Billable ID', key: 'billable_id', width: 16, required: true, aliases: ['billable id', 'account id', 'account no', 'billable'] },
      { header: 'Provider', key: 'provider_name', width: 16, aliases: ['provider', 'operator', 'vendor'] },
      { header: 'Account Name', key: 'account_name', width: 24, aliases: ['account name', 'company account'] },
      { header: 'Status', key: 'status', width: 14, dropdownKey: 'billingStatuses', aliases: ['status', 'payment status'] },
      { header: 'Start Date', key: 'cycle_start_date', width: 14, isDate: true, aliases: ['start date', 'cycle start', 'from date'] },
      { header: 'End Date', key: 'cycle_end_date', width: 14, isDate: true, aliases: ['end date', 'cycle end', 'to date'] },
      { header: 'Due Date', key: 'due_date', width: 14, isDate: true, aliases: ['due date', 'payment due date'] },
      { header: 'Amount', key: 'bill_amount', width: 15, required: true, isNumber: true, aliases: ['amount', 'bill amount', 'amount (inr)', 'total amount'] },
      { header: 'Paid', key: 'paid_amount', width: 15, isNumber: true, aliases: ['paid', 'paid (inr)', 'amount paid'] },
      { header: 'Outstanding', key: 'outstanding_amount', width: 15, isNumber: true, aliases: ['outstanding', 'outstanding amount', 'outstanding (inr)', 'balance'] },
      { header: 'Payment Date', key: 'payment_date', width: 14, isDate: true, aliases: ['payment date', 'paid date'] },
      { header: 'Payment Mode', key: 'payment_mode', width: 15, dropdownKey: 'billingModes', aliases: ['payment mode', 'mode'] },
      { header: 'UTR / Ref', key: 'payment_ref', width: 20, aliases: ['utr', 'utr / ref', 'payment ref', 'transaction id'] },
      { header: 'Remarks', key: 'remarks', width: 26, aliases: ['remarks', 'notes'] },
    ],
    sampleRow: {
      invoice_id: 'MF27031005384399',
      billable_id: '1221665183',
      provider_name: 'Airtel',
      account_name: 'Airtel Business Mobility',
      status: 'OUTSTANDING',
      cycle_start_date: '2026-11-05',
      cycle_end_date: '2026-12-04',
      due_date: '2026-12-24',
      bill_amount: 25174.13,
      outstanding_amount: 25174.13,
      payment_date: '',
      payment_mode: 'NEFT',
      payment_ref: '',
      remarks: 'Airtel monthly postpaid statement',
    },
    guideRows: [
      ['Invoice ID', 'Exact Invoice ID from Airtel/Vi/Jio portal (e.g. MF27031005384399)'],
      ['Billable ID', 'Account / Billable ID (e.g. 1221665183) — auto-creates account if new'],
      ['Start / End / Due Date', 'YYYY-MM-DD or DD MMM YYYY (e.g. 5 Nov 2026 auto-parses cleanly)'],
      ['Status', 'OUTSTANDING | PAID | PARTIAL | OVERDUE | DISPUTED'],
    ],
  },
};

function toExcelColumnLetter(colNum) {
  let n = colNum;
  let letters = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    letters = String.fromCharCode(65 + rem) + letters;
    n = Math.floor((n - 1) / 26);
  }
  return letters;
}

function buildDropdownCatalog({ branches = [], employees = [], assets = [], customCategories = {} } = {}) {
  const uniq = (arr) => Array.from(new Set(arr.map((v) => String(v || '').trim()).filter(Boolean)));
  const branchList = uniq([
    'Head Office',
    ...(branches || []).map((b) => b?.branch_name || b?.name || b?.location_name || b),
    ...(employees || []).map((e) => e?.branch_name),
    ...(assets || []).map((a) => a?.branch_name),
  ]);
  const empCodes = uniq((employees || []).map((e) => e?.emp_code));
  const assetTags = uniq((assets || []).map((a) => String(a?.asset_tag || '').toUpperCase()));

  return {
    licenseKinds: ['LICENSE', 'VEHICLE_DOC'],
    contractKinds: ['CONTRACT', 'RENT_LEASE', 'INSURANCE', 'AMC', 'SUBSCRIPTION'],
    licenseCategories: mergeCategoryLists(LICENSE_CATEGORIES, customCategories?.licenses || [], [], 'category', 'Other Statutory Compliance'),
    contractCategories: mergeCategoryLists(CONTRACT_CATEGORIES, customCategories?.contracts || [], [], 'category', 'Other Contract'),
    assetCategories: mergeCategoryLists(ASSET_CATEGORIES, customCategories?.assets || [], assets, 'asset_category', 'Other Company Asset'),
    branches: branchList.length > 0 ? branchList : ['Head Office'],
    renewalFrequencies: ['MONTHLY', 'QUARTERLY', 'HALF_YEARLY', 'ANNUAL', 'BIENNIAL', 'TRIENNIAL', 'ONE_TIME', 'CUSTOM'],
    yesNo: ['YES', 'NO'],
    workflowStatuses: ['ACTIVE', 'RENEWAL_IN_PROGRESS', 'SNOOZED', 'EXPIRED', 'ARCHIVED'],
    assetConditions: ['NEW', 'GOOD', 'FAIR', 'DAMAGED'],
    assetStatuses: ['AVAILABLE', 'ASSIGNED', 'ACTIVE', 'INACTIVE', 'HOLD', 'SAFE_CUSTODY', 'IN_REPAIR', 'DEREGISTERED', 'RETIRED', 'LOST'],
    custodyActions: ['ISSUE', 'TRANSFER', 'RETURN', 'RETIRE'],
    returnNextStatuses: ['AVAILABLE', 'IN_REPAIR', 'SAFE_CUSTODY', 'HOLD', 'INACTIVE', 'DEREGISTERED'],
    maintenanceTypes: ['PREVENTIVE', 'REPAIR', 'AMC_VISIT', 'WARRANTY_CLAIM', 'INSURANCE_RENEWAL', 'VEHICLE_SERVICE'],
    maintenanceStatuses: ['COMPLETED', 'SCHEDULED', 'IN_PROGRESS'],
    billingStatuses: ['OUTSTANDING', 'PAID', 'PARTIAL', 'OVERDUE', 'DISPUTED'],
    billingModes: ['NEFT', 'VAN', 'RTGS', 'UPI', 'AUTO_DEBIT', 'CORPORATE_CARD', 'CHEQUE'],
    empCodes,
    assetTags,
  };
}

function attachDropdownListsSheet(wb, catalog) {
  const wsLists = wb.addWorksheet('DropdownLists', { state: 'hidden' });
  const rangeMap = {};
  let colIdx = 1;

  for (const [key, values] of Object.entries(catalog)) {
    if (!Array.isArray(values) || values.length === 0) continue;
    const colLetter = toExcelColumnLetter(colIdx);
    wsLists.getCell(1, colIdx).value = key;
    values.forEach((val, idx) => {
      wsLists.getCell(idx + 2, colIdx).value = val;
    });
    rangeMap[key] = `DropdownLists!$${colLetter}$2:$${colLetter}$${values.length + 1}`;
    colIdx += 1;
  }
  return rangeMap;
}

function buildTemplateSheetWithDropdowns(wb, schema, dropdownRanges, context = {}) {
  const firstBranch = context.branches?.[0]?.branch_name || context.branches?.[0]?.name || 'Head Office';
  const firstEmpCode = (context.employees || []).find((e) => e.emp_code)?.emp_code || schema.sampleRow?.owner_emp_code || schema.sampleRow?.assigned_emp_code || schema.sampleRow?.emp_code || '';
  const firstAssetTag = (context.assets || []).find((a) => a.asset_tag)?.asset_tag || schema.sampleRow?.asset_tag || '';

  const sampleRow = { ...schema.sampleRow };
  if ('branch_name' in sampleRow && firstBranch) sampleRow.branch_name = firstBranch;
  if ('owner_emp_code' in sampleRow && firstEmpCode) sampleRow.owner_emp_code = firstEmpCode;
  if ('assigned_emp_code' in sampleRow && firstEmpCode) sampleRow.assigned_emp_code = firstEmpCode;
  if ('emp_code' in sampleRow && firstEmpCode) sampleRow.emp_code = firstEmpCode;
  if ('asset_tag' in sampleRow && schema.key !== 'assets' && firstAssetTag) sampleRow.asset_tag = firstAssetTag;

  const ws = addStyledSheet(
    wb,
    schema.sheetName,
    schema.columns.map((c) => ({ header: c.header, key: c.key, width: c.width })),
    [sampleRow],
    schema.colorHex
  );
  ws.views = [{ state: 'frozen', ySplit: 1 }];

  schema.columns.forEach((col, idx) => {
    if (!col.dropdownKey) return;
    const formulaRange = dropdownRanges[col.dropdownKey];
    if (!formulaRange) return;
    const colLetter = toExcelColumnLetter(idx + 1);
    ws.dataValidations.add(`${colLetter}2:${colLetter}500`, {
      type: 'list',
      allowBlank: true,
      formulae: [formulaRange],
      showErrorMessage: true,
      errorStyle: 'warning',
      errorTitle: 'Invalid Selection',
      error: `Select a valid option from the dropdown for ${col.header}.`,
    });
  });

  return ws;
}

export async function downloadImportTemplateExcel(
  datasetKey = 'assets',
  { branches = [], employees = [], assets = [], customCategories = {} } = {}
) {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'SPC Workspace Compliance & Assets';
  const catalog = buildDropdownCatalog({ branches, employees, assets, customCategories });
  const dropdownRanges = attachDropdownListsSheet(wb, catalog);

  const isMaster = datasetKey === 'master';
  const targetSchemas = isMaster
    ? [
        COMPLIANCE_IMPORT_SCHEMAS.licenses,
        COMPLIANCE_IMPORT_SCHEMAS.contracts,
        COMPLIANCE_IMPORT_SCHEMAS.assets,
        COMPLIANCE_IMPORT_SCHEMAS.custody,
        COMPLIANCE_IMPORT_SCHEMAS.maintenance,
      ]
    : [COMPLIANCE_IMPORT_SCHEMAS[datasetKey] || COMPLIANCE_IMPORT_SCHEMAS.assets];

  for (const sch of targetSchemas) {
    buildTemplateSheetWithDropdowns(wb, sch, dropdownRanges, { branches, employees, assets });
  }

  if ((employees || []).length > 0 || (assets || []).length > 0) {
    addStyledSheet(
      wb,
      'Reference Directory',
      [
        { header: 'Emp ID', key: 'empCode', width: 14 },
        { header: 'Employee Name', key: 'empName', width: 24 },
        { header: 'Department', key: 'dept', width: 20 },
        { header: 'Branch', key: 'branch', width: 20 },
        { header: 'Asset Tag', key: 'assetTag', width: 14 },
        { header: 'Asset Name', key: 'assetName', width: 26 },
        { header: 'Asset Status', key: 'assetStatus', width: 14 },
      ],
      Array.from({ length: Math.max((employees || []).length, (assets || []).length) }, (_, i) => {
        const emp = employees[i];
        const ast = assets[i];
        return {
          empCode: emp?.emp_code || '',
          empName: emp?.emp_name || '',
          dept: emp?.department || '',
          branch: emp?.branch_name || '',
          assetTag: ast?.asset_tag || '',
          assetName: ast?.asset_name || '',
          assetStatus: ast?.status || '',
        };
      }),
      '475569'
    );
  }

  const guideRows = isMaster
    ? Object.values(COMPLIANCE_IMPORT_SCHEMAS).flatMap((s) =>
        (s.guideRows || []).map(([field, guide]) => ({ field: `${s.label} · ${field}`, guide }))
      )
    : (targetSchemas[0].guideRows || []).map(([field, guide]) => ({ field, guide }));

  if (guideRows.length > 0) {
    addStyledSheet(
      wb,
      'Import Guide',
      [
        { header: 'Field', key: 'field', width: 32 },
        { header: 'Accepted Values / Format', key: 'guide', width: 72 },
      ],
      guideRows,
      '334155'
    );
  }

  const fileTag = isMaster ? 'master-multi-sheet' : targetSchemas[0].key;
  await saveWorkbook(wb, `Sample-Import-${fileTag}-${getISTTodayISO()}.xlsx`);
}

function extractCellValue(raw) {
  if (raw === null || raw === undefined) return '';
  if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
    try {
      return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(raw);
    } catch {
      return raw.toISOString().slice(0, 10);
    }
  }
  if (typeof raw === 'object') {
    if (Array.isArray(raw.richText)) return raw.richText.map((r) => r.text || '').join('').trim();
    if (raw.text !== undefined) return String(raw.text || '').trim();
    if (raw.result !== undefined) return extractCellValue(raw.result);
    if (raw.hyperlink && raw.text) return String(raw.text).trim();
  }
  return String(raw).trim();
}

function normalizeHeaderToken(h) {
  return String(h || '')
    .trim()
    .toLowerCase()
    .replace(/\*/g, '')
    .replace(/\s+/g, ' ');
}

const MONTH_TOKEN_MAP = {
  jan: '01', january: '01', feb: '02', february: '02', mar: '03', march: '03',
  apr: '04', april: '04', may: '05', jun: '06', june: '06', jul: '07', july: '07',
  aug: '08', august: '08', sep: '09', sept: '09', september: '09',
  oct: '10', october: '10', nov: '11', november: '11', dec: '12', december: '12',
};

function normalizeDateCell(val) {
  const str = extractCellValue(val);
  if (!str || str === '—' || str === '-') return '';
  if (/^\d{4}-\d{2}-\d{2}/.test(str)) return str.slice(0, 10);
  const dmy = str.match(/^(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})$/);
  if (dmy) {
    const [, dd, mm, yyyy] = dmy;
    return `${yyyy}-${mm.padStart(2, '0')}-${dd.padStart(2, '0')}`;
  }
  const dMonY = str.match(/^(\d{1,2})[\s-]+([A-Za-z]+)[\s-]+(\d{4})$/);
  if (dMonY) {
    const [, dd, monRaw, yyyy] = dMonY;
    const mm = MONTH_TOKEN_MAP[monRaw.toLowerCase()];
    if (mm) return `${yyyy}-${mm}-${dd.padStart(2, '0')}`;
  }
  const num = Number(str);
  if (Number.isFinite(num) && num > 25000 && num < 80000) {
    // Excel serial date
    const utcMs = Math.round((num - 25569) * 86400 * 1000);
    try {
      return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(utcMs));
    } catch {
      return new Date(utcMs).toISOString().slice(0, 10);
    }
  }
  return str;
}

function normalizeNumericCell(val) {
  const str = extractCellValue(val);
  if (!str) return '';
  const cleaned = str.replace(/[₹,\s]/g, '').trim();
  const n = Number(cleaned);
  return Number.isFinite(n) ? String(n) : str;
}

function mapRawObjectsWithSchema(rawRows = [], schema) {
  const aliasToCol = new Map();
  for (const col of schema.columns) {
    aliasToCol.set(normalizeHeaderToken(col.header), col);
    aliasToCol.set(normalizeHeaderToken(col.key), col);
    for (const al of col.aliases || []) {
      aliasToCol.set(normalizeHeaderToken(al), col);
    }
  }

  return rawRows
    .map((obj, idx) => {
      const mapped = { _rowNumber: idx + 2, _errors: [] };
      let hasAnyValue = false;
      for (const [rawKey, rawVal] of Object.entries(obj || {})) {
        const col = aliasToCol.get(normalizeHeaderToken(rawKey));
        if (!col) continue;
        const val = col.isDate
          ? normalizeDateCell(rawVal)
          : col.isNumber
            ? normalizeNumericCell(rawVal)
            : extractCellValue(rawVal);
        if (val !== '') hasAnyValue = true;
        mapped[col.key] = val;
      }
      if (!hasAnyValue) return null;

      for (const col of schema.columns) {
        if (col.required && !String(mapped[col.key] || '').trim()) {
          mapped._errors.push(`Missing ${col.header}`);
        }
      }
      if (schema.key === 'custody') {
        const act = String(mapped.action_type || 'ISSUE').trim().toUpperCase();
        if ((act === 'ISSUE' || act === 'TRANSFER') && !mapped.emp_code && !mapped.emp_email && !mapped.emp_name) {
          mapped._errors.push('Emp ID or Email required');
        }
      }
      return mapped;
    })
    .filter(Boolean);
}

function worksheetToObjects(ws) {
  if (!ws || ws.rowCount < 2) return [];
  const headerRow = ws.getRow(1);
  const headers = [];
  headerRow.eachCell({ includeEmpty: true }, (cell, colNumber) => {
    headers[colNumber] = extractCellValue(cell.value);
  });

  const list = [];
  for (let r = 2; r <= ws.rowCount; r += 1) {
    const row = ws.getRow(r);
    const obj = {};
    let nonEmpty = false;
    headers.forEach((h, colIdx) => {
      if (!h) return;
      const val = row.getCell(colIdx).value;
      if (val !== null && val !== undefined && extractCellValue(val) !== '') {
        nonEmpty = true;
      }
      obj[h] = val;
    });
    if (nonEmpty) list.push(obj);
  }
  return list;
}

export async function parseSpreadsheetImportFile(file, datasetKey = 'assets') {
  if (!file) throw new Error('No file selected.');
  const fileName = String(file.name || '').toLowerCase();

  if (fileName.endsWith('.csv')) {
    if (datasetKey === 'master') {
      throw new Error('Master Multi-Sheet import requires an .xlsx workbook. Choose a specific tab dataset for CSV.');
    }
    const text = await file.text();
    const parsed = Papa.parse(text, { header: true, skipEmptyLines: true });
    const schema = COMPLIANCE_IMPORT_SCHEMAS[datasetKey] || COMPLIANCE_IMPORT_SCHEMAS.assets;
    return {
      isMaster: false,
      datasets: {
        [schema.key]: mapRawObjectsWithSchema(parsed.data || [], schema),
      },
    };
  }

  const buffer = await file.arrayBuffer();
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer);

  if (datasetKey !== 'master') {
    const schema = COMPLIANCE_IMPORT_SCHEMAS[datasetKey] || COMPLIANCE_IMPORT_SCHEMAS.assets;
    const preferredSheet =
      wb.worksheets.find((ws) => ws.name.toLowerCase() === schema.sheetName.toLowerCase()) ||
      wb.worksheets.find((ws) => {
        const nm = ws.name.toLowerCase();
        return !nm.includes('guide') && !nm.includes('dropdown') && !nm.includes('directory');
      }) ||
      wb.worksheets[0];
    if (!preferredSheet) throw new Error('Workbook has no readable worksheet.');
    const rawObjects = worksheetToObjects(preferredSheet);
    return {
      isMaster: false,
      datasets: {
        [schema.key]: mapRawObjectsWithSchema(rawObjects, schema),
      },
    };
  }

  // Master Multi-Sheet auto-detection
  const datasets = {
    licenses: [],
    contracts: [],
    monthly_billing: [],
    assets: [],
    custody: [],
    maintenance: [],
  };

  for (const ws of wb.worksheets) {
    const sName = String(ws.name || '').toLowerCase();
    if (sName.includes('guide') || sName.includes('audit') || sName.includes('dropdown') || sName.includes('directory')) continue;
    const rawObjects = worksheetToObjects(ws);
    if (rawObjects.length === 0) continue;

    if (sName.includes('bill') || sName.includes('telecom') || sName.includes('invoice') || sName.includes('utility')) {
      datasets.monthly_billing.push(...mapRawObjectsWithSchema(rawObjects, COMPLIANCE_IMPORT_SCHEMAS.monthly_billing));
    } else if (sName.includes('asset') && !sName.includes('custody') && !sName.includes('maint')) {
      datasets.assets.push(...mapRawObjectsWithSchema(rawObjects, COMPLIANCE_IMPORT_SCHEMAS.assets));
    } else if (sName.includes('maint')) {
      datasets.maintenance.push(...mapRawObjectsWithSchema(rawObjects, COMPLIANCE_IMPORT_SCHEMAS.maintenance));
    } else if (sName.includes('custody')) {
      datasets.custody.push(...mapRawObjectsWithSchema(rawObjects, COMPLIANCE_IMPORT_SCHEMAS.custody));
    } else if (sName.includes('contract') && !sName.includes('compliance')) {
      datasets.contracts.push(...mapRawObjectsWithSchema(rawObjects, COMPLIANCE_IMPORT_SCHEMAS.contracts));
    } else if (sName.includes('license')) {
      datasets.licenses.push(...mapRawObjectsWithSchema(rawObjects, COMPLIANCE_IMPORT_SCHEMAS.licenses));
    } else if (sName.includes('compliance')) {
      for (const obj of rawObjects) {
        const kind = String(obj['Record Kind'] || obj['Type'] || 'LICENSE').trim().toUpperCase();
        if (isContractKind(kind)) {
          datasets.contracts.push(...mapRawObjectsWithSchema([obj], COMPLIANCE_IMPORT_SCHEMAS.contracts));
        } else {
          datasets.licenses.push(...mapRawObjectsWithSchema([obj], COMPLIANCE_IMPORT_SCHEMAS.licenses));
        }
      }
    }
  }

  return { isMaster: true, datasets };
}
