'use client';
import styles from './ComplianceAssets.module.css';
import { groupBillingSims } from '@/lib/complianceAssets';
import { MobileTableView, useComplianceView, ComplianceBranch, branchLabel, DetailGrid } from './ComplianceRecordTiles';
import UniversalFilterBar, { UFB_SELECT_CLASS, UFB_BTN_CLASS } from '@/components/common/UniversalFilterBar';

import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  Clock,
  CreditCard,
  Download,
  Edit3,
  ExternalLink,
  Plus,
  Receipt,
  Smartphone,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { ExecutiveKpiCard } from '@/components/common/ExecutiveKpiCard';
import {
  daysUntilIST,
  formatEmployeeDisplay,
  formatINR,
  formatISTDate,
  formatISTDateTime,
  getISTTodayISO,
} from '@/lib/complianceAssets';
import {
  archiveComplianceRecord,
  getComplianceAssetSignedUrl,
  recordMonthlyInvoicePayment,
  saveBillingAccount,
  saveMonthlyInvoice,
  uploadComplianceAssetDocument,
} from '@/app/actions/complianceAssets';
import StandardTablePagination from '@/components/common/StandardTablePagination';
import { ExportSplitButton, ImportActionButton, useDataPowers } from '@/components/common/TableDataActions';
import { downloadCsvRows } from '@/utils/excelTemplateBuilder';
import { ColumnResizer, useTableColumnResize } from '@/utils/tableColumnResize';
import { STICKY_TH_BASE_STYLE, useComplianceTablePagination } from './useComplianceTableState';
import EmployeeSearchPicker from './EmployeeSearchPicker';
import { crmConfirm } from '@/components/common/GlobalAlertDialog';

const PROVIDER_PRESETS = ['Airtel', 'Vi Business', 'Jio', 'BSNL', 'Tata Tele', 'Electricity Board', 'Internet Leased Line', 'Cloud / SaaS'];
const ACCOUNT_TYPE_OPTIONS = [
  { value: 'TELECOM_POSTPAID', label: 'Corporate Mobile / Postpaid CUG' },
  { value: 'INTERNET_LEASED_LINE', label: 'Internet / Leased Line / Fiber' },
  { value: 'ELECTRICITY_UTILITY', label: 'Electricity / Utility Bill' },
  { value: 'CLOUD_SAAS', label: 'Cloud / SaaS Monthly Bill' },
  { value: 'OTHER', label: 'Other Monthly Recurring Bill' },
];
const PAYMENT_MODES = ['NEFT', 'VAN', 'RTGS', 'UPI', 'AUTO_DEBIT', 'CORPORATE_CARD', 'CHEQUE'];

const BILLING_DEFAULT_WIDTHS = {
  invoice: 190,
  billable: 165,
  status: 120,
  start: 112,
  end: 112,
  due: 132,
  amount: 120,
  outstanding: 120,
  payment: 185,
  updated: 155,
  actions: 135,
};
const BILLING_MIN_WIDTHS = {
  invoice: 135,
  billable: 120,
  status: 95,
  start: 92,
  end: 92,
  due: 105,
  amount: 95,
  outstanding: 95,
  payment: 130,
  updated: 115,
  actions: 105,
};

const inputClass =
  'px-3 py-2 rounded-xl border border-solid border-[var(--spc-view-border,#cbd5e1)] text-[13px] bg-[var(--spc-view-surface,#fff)] text-[var(--spc-view-text,#0f172a)] transition-all duration-150 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 placeholder:text-[var(--spc-view-muted,#94a3b8)]';
const fullInputClass = `w-full ${inputClass}`;

function addDaysISTISO(isoStr, days) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(isoStr || '').slice(0, 10))) return '';
  const ms = Date.parse(`${String(isoStr).slice(0, 10)}T00:00:00+05:30`) + Number(days || 0) * 86400000;
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(ms));
}

function addMonthsISTISO(isoStr, months = 1) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(isoStr || '').slice(0, 10))) return '';
  const [y, m, d] = String(isoStr).slice(0, 10).split('-').map((n) => parseInt(n, 10));
  const last = new Date(Date.UTC(y, m + months, 0)).getUTCDate();
  const dt = new Date(Date.UTC(y, m - 1 + months, Math.min(last, d)));
  return dt.toISOString().slice(0, 10);
}

function invoiceStatusStyle(status = '') {
  const s = String(status).toUpperCase();
  if (s === 'PAID') return { bg: '#ecfdf5', color: '#047857', border: '#a7f3d0', dot: '#10b981', label: 'Paid' };
  if (s === 'OVERDUE') return { bg: '#fef2f2', color: '#b91c1c', border: '#fecaca', dot: '#ef4444', label: 'Overdue' };
  if (s === 'PARTIAL') return { bg: '#fffbeb', color: '#b45309', border: '#fde68a', dot: '#f59e0b', label: 'Partial' };
  if (s === 'DISPUTED') return { bg: '#eef2ff', color: '#3730a3', border: '#c7d2fe', dot: '#6366f1', label: 'Disputed' };
  return { bg: '#fef2f2', color: '#dc2626', border: '#fecaca', dot: '#ef4444', label: 'Outstanding' };
}

export default function MonthlyBillingTab({
  tenantId,
  billingAccounts = [],
  monthlyInvoices = [],
  billingSchemaPending = false,
  assets = [],
  branches = [],
  defaultBranchName = '',
  employees = [],
  canWrite = false,
  canExport = false,
  onOpenImport = null,
  onReload,
  onToast,
  syncControls = null,
}) {
  const billsView = useComplianceView('bills');
  const { canExport: canExportPower, canImport: canImportPower } = useDataPowers({
    canExportOverride: canExport,
    canImportOverride: canWrite && Boolean(onOpenImport),
  });
  const [search, setSearch] = useState('');
  const [accountFilter, setAccountFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [accountModal, setAccountModal] = useState(null);
  const [invoiceModal, setInvoiceModal] = useState(null);
  const [payModal, setPayModal] = useState(null);
  const [simDrillAccount, setSimDrillAccount] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);

  const todayIso = useMemo(() => getISTTodayISO(), []);

  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const simIndex = useMemo(() => groupBillingSims(assets, billingAccounts), [assets, billingAccounts]);

  const accountById = useMemo(
    () => new Map((billingAccounts || []).map((a) => [a.id, a])),
    [billingAccounts]
  );

  const accountSummaryList = useMemo(() => {
    return (billingAccounts || []).map((acc) => {
      const accInvoices = (monthlyInvoices || []).filter((iv) => iv.account_id === acc.id);
      const totalOutstanding = accInvoices.reduce((s, iv) => s + Number(iv.outstanding_amount || 0), 0);
      const latestInv = accInvoices[0] || null;
      const linkedSimCount = (simIndex.groups.get(acc.id)?.length || 0);
      return {
        ...acc,
        invoiceCount: accInvoices.length,
        totalOutstanding,
        latestInv,
        linkedSimCount,
      };
    });
  }, [billingAccounts, monthlyInvoices, simIndex]);

  const enrichedInvoices = useMemo(() => {
    return (monthlyInvoices || []).map((iv) => {
      const acc = accountById.get(iv.account_id);
      const outAmt = Number(iv.outstanding_amount || 0);
      const dl = iv.due_date ? daysUntilIST(iv.due_date, todayIso) : null;
      const effectiveStatus =
        outAmt > 0 && dl !== null && dl < 0 && iv.status !== 'DISPUTED' && iv.status !== 'PAID'
          ? 'OVERDUE'
          : iv.status;
      return {
        ...iv,
        effectiveStatus,
        daysLeft: dl,
        account_name: acc?.account_name || `${acc?.provider_name || 'Account'} (${iv.billable_id})`,
        provider_name: acc?.provider_name || 'Telecom',
        branch_name: acc?.branch_name || 'Head Office',
      };
    });
  }, [monthlyInvoices, accountById, todayIso]);

  const filteredInvoices = useMemo(() => {
    const q = search.trim().toLowerCase();
    return enrichedInvoices.filter((iv) => {
      const day = iv.cycle_end_date || iv.due_date || iv.cycle_start_date || '';
      if ((startDate && day < startDate) || (endDate && (!day || day > endDate))) return false;
      if (accountFilter !== 'ALL' && iv.account_id !== accountFilter) return false;
      if (statusFilter !== 'ALL' && iv.effectiveStatus !== statusFilter) return false;
      if (!q) return true;
      return (
        String(iv.invoice_id || '').toLowerCase().includes(q) ||
        String(iv.billable_id || '').toLowerCase().includes(q) ||
        String(iv.account_name || '').toLowerCase().includes(q) ||
        String(iv.provider_name || '').toLowerCase().includes(q) ||
        String(iv.payment_ref || '').toLowerCase().includes(q) || iv.payment_history?.some(p => String(p.ref || '').toLowerCase().includes(q))
      );
    });
  }, [enrichedInvoices, search, accountFilter, statusFilter, startDate, endDate]);

  const handleExportBillingExcel = async () => {
    if (!canExportPower || filteredInvoices.length === 0) return;
    const { exportMonthlyBillingExcel } = await import('./ComplianceAssetsExcelExport');
    await exportMonthlyBillingExcel({ billingAccounts, monthlyInvoices: filteredInvoices });
    onToast(`Exported ${filteredInvoices.length} Monthly Bill row(s) to Excel.`, 'success');
  };

  const handleExportBillingCsv = () => {
    if (!canExportPower || filteredInvoices.length === 0) return;
    const headers = [
      { header: 'Invoice ID', key: 'invoice_id' },
      { header: 'Billable ID', key: 'billable_id' },
      { header: 'Provider', key: 'provider_name' },
      { header: 'Account Name', key: 'account_name' },
      { header: 'Status', key: 'status' },
      { header: 'Start Date', key: 'cycle_start_date' },
      { header: 'End Date', key: 'cycle_end_date' },
      { header: 'Due Date', key: 'due_date' },
      { header: 'Amount (INR)', key: 'bill_amount' },
      { header: 'Paid (INR)', key: 'paid_amount' },
      { header: 'Outstanding (INR)', key: 'outstanding_amount' },
      { header: 'Payment Date', key: 'payment_date' },
      { header: 'Payment Mode', key: 'payment_mode' },
      { header: 'UTR / Ref', key: 'payment_ref' },
      { header: 'Payment history (date / amount / mode / reference)', key: 'payment_history' },
      { header: 'Active SIMs', key: 'active_sim_count' },
      { header: 'Updated By', key: 'updated_by_name' },
      { header: 'Updated At (IST)', key: 'updated_at_ist' },
    ];
    const rows = (filteredInvoices || []).map((iv) => {
      const acc = accountById.get(iv.account_id);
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
        payment_history: (iv.payment_history || []).map((p) =>
          [p.date, Number(p.amount).toFixed(2), p.mode, p.ref].filter(Boolean).join(' / ')
        ).join(' | '),
        active_sim_count: iv.active_sim_count ?? '',
        updated_by_name: iv.updated_by_name || iv.created_by_name || '',
        updated_at_ist: formatISTDateTime(iv.updated_at || iv.created_at),
      };
    });
    downloadCsvRows({ filename: `Monthly-Telecom-Bills-${todayIso}.csv`, headers, rows });
    onToast(`Exported ${filteredInvoices.length} Monthly Bill row(s) to CSV.`, 'success');
  };

  const kpis = useMemo(() => {
    let totalOutstanding = 0;
    let totalPaid = 0;
    let dueSoonCount = 0;
    let dueSoonAmt = 0;
    let unpaidCount = 0;
    for (const iv of filteredInvoices) {
      totalPaid += Number(iv.paid_amount || 0);
      const outAmt = Number(iv.outstanding_amount || 0);
      if (outAmt > 0 && iv.effectiveStatus !== 'PAID') {
        totalOutstanding += outAmt;
        unpaidCount += 1;
        if (iv.daysLeft !== null && iv.daysLeft <= 7) {
          dueSoonCount += 1;
          dueSoonAmt += outAmt;
        }
      }
    }
    return { totalOutstanding, totalPaid, dueSoonCount, dueSoonAmt, unpaidCount };
  }, [filteredInvoices]);

  const monthlySpendBars = useMemo(() => {
    const buckets = new Map();
    for (const iv of filteredInvoices) {
      if (accountFilter !== 'ALL' && iv.account_id !== accountFilter) continue;
      const refDate = String(iv.cycle_end_date || iv.cycle_start_date || iv.due_date || '').slice(0, 7);
      if (!/^\d{4}-\d{2}$/.test(refDate)) continue;
      if (!buckets.has(refDate)) buckets.set(refDate, { ym: refDate, bill: 0, outstanding: 0, count: 0 });
      const b = buckets.get(refDate);
      b.bill += Number(iv.bill_amount || 0);
      b.outstanding += Number(iv.outstanding_amount || 0);
      b.count += 1;
    }
    const list = Array.from(buckets.values()).sort((a, b) => a.ym.localeCompare(b.ym)).slice(-12);
    const maxVal = Math.max(1, ...list.map((x) => x.bill));
    return { list, maxVal };
  }, [filteredInvoices, accountFilter]);

  const chartRef = React.useRef(null);
  const latestCycle = monthlySpendBars.list.at(-1)?.ym;
  React.useEffect(() => {
    const chart = chartRef.current;
    if (chart) chart.scrollLeft = chart.scrollWidth;
  }, [latestCycle, accountFilter, monthlySpendBars.list.length]);


  const {
    currentPage,
    pageSize,
    totalRecords,
    visibleRows: pagedInvoices,
    onPageChange,
    onPageSizeChange,
  } = useComplianceTablePagination(
    filteredInvoices,
    `monthly_bill|${startDate}|${endDate}|${search}|${accountFilter}|${statusFilter}`
  );
  const { colWidths, resizingCol, handleResizeStart, resetColWidth } = useTableColumnResize(
    'crm_comp_monthly_billing_widths',
    BILLING_DEFAULT_WIDTHS,
    BILLING_MIN_WIDTHS
  );
  const totalTableMinWidth = Object.values(colWidths).reduce((sum, w) => sum + (Number(w) || 110), 0);

  const openNewAccount = () => {
    setAccountModal({
      account_name: '',
      provider_name: 'Airtel',
      billable_id: '',
      account_type: 'TELECOM_POSTPAID',
      branch_name: defaultBranchName,
      linked_sim_provider: '',
      billing_cycle_day: 5,
      due_day_offset: 19,
      expected_monthly_budget: 0,
      owner_user_id: null,
      owner_email: '',
      owner_name: '',
      status: 'ACTIVE',
      notes: '',
    });
  };

  const suggestInvoiceDefaults = (accId) => {
    const acc = accountById.get(accId);
    const prev = (monthlyInvoices || []).find((iv) => iv.account_id === accId);
    let startIso = '';
    let endIso = '';
    let dueIso = '';
    if (prev?.cycle_start_date) {
      startIso = prev.cycle_end_date ? addDaysISTISO(prev.cycle_end_date, 1) : addMonthsISTISO(prev.cycle_start_date, 1);
      const nextMonth = addMonthsISTISO(startIso, 1).slice(0, 7);
      const [year, month] = nextMonth.split('-').map(Number);
      const nextDay = Math.min(Number(acc.billing_cycle_day || 1), new Date(Date.UTC(year, month, 0)).getUTCDate());
      endIso = addDaysISTISO(`${nextMonth}-${String(nextDay).padStart(2, '0')}`, -1);
      dueIso = prev.due_date ? addMonthsISTISO(prev.due_date, 1) : addDaysISTISO(endIso, Number(acc?.due_day_offset || 19));
    } else {
      const todayParts = todayIso.split('-');
      const dayStr = String(Math.min(new Date(Date.UTC(Number(todayParts[0]), Number(todayParts[1]), 0)).getUTCDate(), Number(acc?.billing_cycle_day || 5))).padStart(2, '0');
      startIso = `${todayParts[0]}-${todayParts[1]}-${dayStr}`;
      endIso = addDaysISTISO(addMonthsISTISO(startIso, 1), -1);
      dueIso = addDaysISTISO(endIso, Number(acc?.due_day_offset || 19));
    }
    const simCount = acc ? (simIndex.groups.get(acc.id)?.length || 0) : 0;
    return {
      account_id: accId || '',
      billable_id: acc?.billable_id || '',
      invoice_id: '',
      status: 'OUTSTANDING',
      cycle_start_date: startIso,
      cycle_end_date: endIso,
      due_date: dueIso,
      bill_amount: prev?.bill_amount || acc?.expected_monthly_budget || 0,
      paid_amount: 0,
      payment_date: '',
      payment_mode: 'NEFT',
      payment_ref: '',
      invoice_doc_path: '',
      invoice_doc_name: '',
      payment_doc_path: '',
      payment_doc_name: '',
      active_sim_count: simCount || '',
      remarks: '',
    };
  };

  const openNewInvoice = (preselectedAccId = null) => {
    const targetAccId = preselectedAccId || (accountFilter !== 'ALL' ? accountFilter : billingAccounts[0]?.id || '');
    if (!targetAccId) {
      onToast('Pehle Billing Account (jaise Airtel Billable ID) add karein.', 'info');
      openNewAccount();
      return;
    }
    setInvoiceModal(suggestInvoiceDefaults(targetAccId));
  };

  const handleUploadFile = async (e, targetMode, fieldPrefix) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('folder', 'monthly-bills');
      if (tenantId) fd.append('tenantId', tenantId);
      const res = await uploadComplianceAssetDocument(fd);
      if (res.success) {
        if (targetMode === 'invoice') {
          setInvoiceModal((p) => ({
            ...p,
            [`${fieldPrefix}_path`]: res.path,
            [`${fieldPrefix}_name`]: res.fileName,
          }));
        } else if (targetMode === 'pay') {
          setPayModal((p) => ({
            ...p,
            payment_doc_path: res.path,
            payment_doc_name: res.fileName,
          }));
        }
        onToast(`Uploaded ${res.fileName}`, 'success');
      } else {
        onToast(res.error || 'Upload failed.', 'error');
      }
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  };

  const handleSaveAccount = async (e) => {
    e.preventDefault();
    if (!accountModal) return;
    if (!accountModal.branch_name) return onToast('Choose a branch first.', 'error');
    setSaving(true);
    try {
      const res = await saveBillingAccount(accountModal, tenantId);
      if (res.success) {
        onToast(`Saved Billing Account "${res.account.account_name}" (${res.account.billable_id})`, 'success');
        setAccountModal(null);
        await onReload();
      } else {
        onToast(res.error || 'Could not save billing account.', 'error');
      }
    } finally {
      setSaving(false);
    }
  };

  const handleSaveInvoice = async (e) => {
    e.preventDefault();
    if (!invoiceModal) return;
    setSaving(true);
    try {
      const res = await saveMonthlyInvoice(invoiceModal, tenantId);
      if (res.success) {
        onToast(`Saved Monthly Bill ${res.invoice.invoice_id} (${res.invoice.status})`, 'success');
        setInvoiceModal(null);
        await onReload();
      } else {
        onToast(res.error || 'Could not save monthly invoice.', 'error');
      }
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmPayment = async (e) => {
    e.preventDefault();
    if (!payModal) return;
    setSaving(true);
    try {
      const res = await recordMonthlyInvoicePayment({
        invoiceRecordId: payModal.invoice.id,
        expectedUpdatedAt: payModal.invoice.updated_at,
        paidAmountNow: payModal.paidAmountNow,
        paymentDate: payModal.payment_date,
        paymentMode: payModal.payment_mode,
        paymentRef: payModal.payment_ref,
        paymentDocPath: payModal.payment_doc_path || null,
        paymentDocName: payModal.payment_doc_name || null,
        remarks: payModal.remarks,
        requestedTenantId: tenantId,
      });
      if (res.success) {
        onToast(`Payment recorded for ${res.invoice.invoice_id} -> ${res.invoice.status}`, 'success');
        setPayModal(null);
        await onReload();
      } else {
        onToast(res.error || 'Could not record payment.', 'error');
      }
    } finally {
      setSaving(false);
    }
  };

  const openDocument = async (path) => {
    if (!path) return;
    const res = await getComplianceAssetSignedUrl(path, tenantId);
    if (res.success && res.url) window.open(res.url, '_blank', 'noopener,noreferrer');
    else onToast(res.error || 'Cannot open document.', 'error');
  };

  return (
    <div className="flex flex-col gap-5">
      {billingSchemaPending && (
        <div className="p-4 rounded-2xl bg-amber-50 border border-solid border-amber-200 text-amber-900 text-[13px] shadow-sm">
          <strong>Database Setup Required:</strong> Monthly Billing tables initialize karne ke liye Supabase SQL Editor me{' '}
          <code className="px-1.5 py-0.5 rounded bg-amber-100 text-xs">migrations/77_compliance_monthly_billing.sql</code> run karein.
        </div>
      )}

      {/* Top KPI Cards */}
      <div className={`${styles.billMetrics} grid-cols-2 gap-2 md:grid-cols-4 md:gap-2.5`}>
        <ExecutiveKpiCard
          label="Outstanding Bills"
          value={formatINR(kpis.totalOutstanding, 2)}
          sub={`${kpis.unpaidCount} unpaid invoice(s)`}
          icon={AlertTriangle}
          tone="rose"
        />
        <ExecutiveKpiCard
          label="Due / Overdue (≤ 7d)"
          value={formatINR(kpis.dueSoonAmt, 2)}
          sub={`${kpis.dueSoonCount} immediate bill(s)`}
          icon={Clock}
          tone="orange"
        />
        <ExecutiveKpiCard
          label="Total Paid Recorded"
          value={formatINR(kpis.totalPaid, 2)}
          sub={`${filteredInvoices.length} invoice cycle(s)`}
          icon={CheckCircle2}
          tone="emerald"
        />
        <ExecutiveKpiCard
          label="Accounts & SIMs"
          value={billingAccounts.length}
          valueSuffix={`${billingAccounts.length === 1 ? 'Account' : 'Accounts'} · ${simIndex.total} SIMs`}
          icon={Smartphone}
          tone="indigo"
        >
          <div className="text-[10.5px] font-medium text-muted truncate tabular-nums">
            {simIndex.total - simIndex.unlinked.length} linked ·{' '}
            <button
              type="button"
              disabled={!simIndex.unlinked.length}
              className="text-indigo-600 dark:text-indigo-300 font-semibold underline cursor-pointer bg-transparent border-0 p-0 disabled:text-inherit disabled:no-underline disabled:cursor-default"
              onClick={() => setSimDrillAccount({ unlinked: true, account_name: 'Unlinked SIMs' })}
            >
              {simIndex.unlinked.length} unlinked
            </button>
          </div>
        </ExecutiveKpiCard>
      </div>

      {/* Billing Accounts Master Strip */}
      <div className="crm-saas-card p-2.5 md:p-3">
        <div className="flex justify-between items-center flex-wrap gap-2 pb-2 mb-2.5 border-0 border-b border-solid border-[var(--spc-view-border,#f1f5f9)]">
          <h3 className="m-0 text-[13.5px] font-bold text-[var(--spc-view-text,#0f172a)] tracking-tight">Monthly Billing Accounts (Airtel / Vi / Jio / Utility)</h3>
          <div className="flex gap-1.5 flex-wrap">
            {accountFilter !== 'ALL' && (
              <button
                type="button"
                onClick={() => setAccountFilter('ALL')}
                className="h-7 px-2.5 rounded-lg border border-solid border-[var(--spc-view-border,#cbd5e1)] bg-[var(--spc-view-surface,#fff)] hover:bg-[var(--spc-view-raised,#f8fafc)] text-[var(--spc-view-text,#0f172a)] text-[11.5px] font-semibold cursor-pointer transition-colors"
              >
                Show All Accounts
              </button>
            )}
            {canWrite && (
              <button
                type="button"
                onClick={openNewAccount}
                className="h-7 inline-flex items-center gap-1 px-2.5 rounded-lg border border-solid border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-[11.5px] font-semibold cursor-pointer transition-colors"
              >
                <Plus size={13} /> Add Billing Account
              </button>
            )}
          </div>
        </div>

        {accountSummaryList.length === 0 ? (
          <div className="p-5 border border-dashed border-[var(--spc-view-border,#cbd5e1)] bg-[var(--spc-view-raised,#f8fafc)]/50 rounded-xl text-xs text-[var(--spc-view-muted,#64748b)] text-center">
            No monthly billing account configured yet. Click <strong>Add Billing Account</strong> (e.g. Airtel Business · Billable ID 1221665183) or use <strong>Import Excel</strong> to auto-create from Airtel portal CSV/XLSX.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-[repeat(auto-fit,minmax(260px,1fr))] gap-2">
            {accountSummaryList.map((acc) => {
              const selected = accountFilter === acc.id;
              return (
                <div
                  key={acc.id}
                  onClick={() => setAccountFilter(selected ? 'ALL' : acc.id)}
                  className={`cursor-pointer p-2.5 rounded-xl border-solid flex flex-col gap-1.5 transition-all duration-150 ${
                    selected
                      ? 'border-2 border-indigo-600 bg-[var(--spc-view-info-bg,#eff6ff)] shadow-sm'
                      : 'border border-[var(--spc-view-border,#e2e8f0)] bg-[var(--spc-view-raised,#f8fafc)]/70 hover:bg-[var(--spc-view-surface,#fff)] hover:shadow-sm'
                  }`}
                >
                  <div className="flex justify-between items-start gap-2">
                    <div>
                      <div className="font-bold text-[13px] text-[var(--spc-view-text,#0f172a)]">{acc.account_name}</div>
                      <div className="text-[11px] text-[var(--spc-view-muted,#475569)] mt-0.5 tabular-nums">
                        <strong>{acc.provider_name}</strong> · Billable ID: <strong>{acc.billable_id}</strong>
                      </div>
                    </div>
                    <span
                      className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold tabular-nums whitespace-nowrap ${
                        acc.totalOutstanding > 0 ? 'bg-red-50 text-red-700 border border-solid border-red-200' : 'bg-emerald-50 text-emerald-700 border border-solid border-emerald-200'
                      }`}
                    >
                      {acc.totalOutstanding > 0 ? `Outstanding ${formatINR(acc.totalOutstanding, 2)}` : 'All Clear'}
                    </span>
                  </div>
                  <div className="flex justify-between items-center text-[11px] text-[var(--spc-view-muted,#64748b)]">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setSimDrillAccount(acc);
                      }}
                      title="View registered SIMs linked to this account"
                      className="inline-flex items-center gap-1 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-solid border-indigo-200 rounded-full px-2.5 py-0.5 text-[11px] font-semibold cursor-pointer transition-colors"
                    >
                      <Smartphone size={11} /> {acc.linkedSimCount} Linked SIMs
                    </button>
                    <span className="tabular-nums">{acc.invoiceCount} Invoice(s) · {branchLabel(acc.branch_name, branches)}</span>
                  </div>
                  {canWrite && (
                    <div className="flex gap-1.5 mt-1 pt-2 border-0 border-t border-solid border-[var(--spc-view-border,#e2e8f0)]" onClick={(e) => e.stopPropagation()}>
                      <button
                        type="button"
                        onClick={() => openNewInvoice(acc.id)}
                        className="px-2.5 py-1 rounded-lg border-0 bg-teal-700 hover:bg-teal-800 text-white text-[11px] font-semibold cursor-pointer transition-colors"
                      >
                        + Log Next Bill
                      </button>
                      <button
                        type="button"
                        onClick={() => setAccountModal({ ...acc })}
                        className="px-2.5 py-1 rounded-lg border border-solid border-[var(--spc-view-border,#cbd5e1)] bg-[var(--spc-view-surface,#fff)] hover:bg-[var(--spc-view-raised,#f8fafc)] text-[var(--spc-view-text,#0f172a)] text-[11px] font-semibold cursor-pointer transition-colors"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        title="Archive Billing Account"
                        onClick={async () => {
                          if (typeof window !== 'undefined' && !(await crmConfirm(`Archive account "${acc.account_name}" (${acc.billable_id}) and its bills?`))) return;
                          const res = await archiveComplianceRecord({ entityType: 'compliance_billing_accounts', recordId: acc.id, requestedTenantId: tenantId });
                          if (res.success) {
                            onToast(`Archived account "${acc.account_name}".`, 'success');
                            if (accountFilter === acc.id) setAccountFilter('ALL');
                            await onReload();
                          } else {
                            onToast(res.error || 'Could not archive account.', 'error');
                          }
                        }}
                        className="px-2 py-1 rounded-lg border border-solid border-red-200 bg-red-50 hover:bg-red-100 text-red-700 text-[11px] cursor-pointer ml-auto transition-colors"
                      >
                        <Trash2 size={11} />
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Month-on-Month Spend Comparison Chart */}
      {monthlySpendBars.list.length > 0 && (
        <div className="bg-[var(--spc-view-surface,#fff)] border border-solid border-[var(--spc-view-border,#e2e8f0)] rounded-2xl p-3.5 md:p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <div className="flex justify-between items-center flex-wrap gap-2 pb-3 mb-3 border-0 border-b border-solid border-[var(--spc-view-border,#f1f5f9)]">
            <div className="flex items-center gap-2 text-sm font-bold text-[var(--spc-view-text,#0f172a)]">
              <span className="w-7 h-7 rounded-lg bg-indigo-50 text-indigo-600 inline-flex items-center justify-center"><BarChart3 size={15} /></span>
              <span className="md:hidden">Monthly spend ({monthlySpendBars.list.length} cycles)</span>
              <span className="hidden md:inline">Month-on-Month Spend Trend ({monthlySpendBars.list.length} Cycles)</span>
            </div>
            <span className="inline-flex gap-3 text-[11px] text-muted">
              <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-indigo-600" />Paid</span>
              <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-orange-500" />Outstanding</span>
            </span>
          </div>
          <div
            className={styles.spendChart} aria-label="Monthly spend by billing cycle" role="group" tabIndex={0}
            ref={chartRef}
          >
            {monthlySpendBars.list.map((b) => {
              const pct = Math.max(12, Math.round((b.bill / monthlySpendBars.maxVal) * 84));
              return (
                <div key={b.ym} title={`${b.ym}: Bill ${formatINR(b.bill, 2)} · Due ${formatINR(b.outstanding, 2)}`} className="flex flex-col items-center gap-1.5">
                  <div className={`text-[10px] font-bold whitespace-nowrap leading-[1.2] tabular-nums ${b.outstanding > 0 ? 'text-red-600' : 'text-[var(--spc-view-text,#0f172a)]'}`}>
                    ₹{b.bill >= 1000 ? `${(b.bill / 1000).toFixed(1)}k` : Math.round(b.bill)}
                  </div>
                  <div className="w-full h-[88px] flex items-end justify-center border-0 border-b border-solid border-[var(--spc-view-border,#e2e8f0)] pb-0.5">
                    <div
                      className="w-full max-w-[36px] rounded-[8px_8px_2px_2px] transition-opacity hover:opacity-90"
                      style={{ height: pct, background: b.outstanding > 0 ? 'linear-gradient(180deg, #ef4444 0%, #f59e0b 100%)' : 'linear-gradient(180deg, #4f46e5 0%, #0f766e 100%)' }}
                    />
                  </div>
                  <div className="text-[10px] text-[var(--spc-view-muted,#64748b)] font-semibold whitespace-nowrap leading-[1.2] tabular-nums">{b.ym}</div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Monthly Invoices Ledger: Bar 1 + Single-line Embedded Filters */}
      <div className={`${billsView.compact ? styles.pageHeading : ''} crm-saas-card px-2.5 py-1.5 flex items-center justify-between gap-2 flex-wrap`}>
        <div className="flex items-center gap-2 min-w-0">
          <span className="w-6 h-6 rounded-md bg-teal-50 text-teal-700 inline-flex items-center justify-center shrink-0">
            <Receipt size={13} />
          </span>
          <span className="text-[13px] font-bold text-[var(--spc-view-text,#0f172a)] whitespace-nowrap">
            {billsView.compact ? 'Invoices' : 'Monthly Invoices Ledger'}
          </span>
          <span className="px-2 py-0.5 rounded-md border border-solid border-line bg-raised text-[11.5px] font-semibold text-ink tabular-nums whitespace-nowrap">
            {filteredInvoices.length}
          </span>
        </div>
        <div className="flex items-center gap-1.5 flex-wrap ml-auto">
          {syncControls}
          <div className="hidden md:inline-flex items-center gap-1.5">
            <ExportSplitButton
              size="xs"
              label="Export"
              allowExport={canExport}
              disabled={filteredInvoices.length === 0}
              filteredCount={filteredInvoices.length}
              totalCount={monthlyInvoices.length}
              onExportExcel={handleExportBillingExcel}
              onExportCsv={handleExportBillingCsv}
            />
            <ImportActionButton
              size="xs"
              allowImport={canWrite && Boolean(onOpenImport)}
              label="Import"
              onClick={onOpenImport}
            />
            {billsView.toggle}
          </div>
          {canWrite && (
            <button
              type="button"
              onClick={() => openNewInvoice()}
              className="h-8 inline-flex items-center gap-1.5 px-3 rounded-lg border-0 bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold cursor-pointer shadow-sm transition-colors whitespace-nowrap"
            >
              <Plus size={13} />
              <span className="hidden md:inline">Log Monthly Bill</span>
              <span className="md:hidden">Log</span>
            </button>
          )}
        </div>
      </div>

      <div className={`${billsView.compact ? styles.listPanel : ''} crm-saas-card p-2 flex flex-col gap-2`}>
        <UniversalFilterBar
          variant="embedded"
          searchValue={search}
          onSearchChange={setSearch}
          searchPlaceholder={billsView.compact ? 'Search invoices' : 'Search Invoice ID, Billable ID, UTR...'}
          searchAriaLabel="Search monthly invoices"
          filterSheetTitle="Billing Filters"
          moreMenuTitle="Billing Actions"
          activeFilterCount={
            (accountFilter !== 'ALL' ? 1 : 0) +
            (statusFilter !== 'ALL' ? 1 : 0) +
            (startDate || endDate ? 1 : 0)
          }
          onReset={() => { setSearch(''); setAccountFilter('ALL'); setStatusFilter('ALL'); setStartDate(''); setEndDate(''); }}
          filters={
            <>
              <select aria-label="Billing account" value={accountFilter} onChange={(e) => setAccountFilter(e.target.value)} className={UFB_SELECT_CLASS}>
                <option value="ALL">All Billing Accounts</option>
                {billingAccounts.map((a) => (
                  <option key={a.id} value={a.id}>{a.account_name} ({a.billable_id})</option>
                ))}
              </select>
              <select aria-label="Invoice status" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className={UFB_SELECT_CLASS}>
                <option value="ALL">All Statuses</option>
                <option value="OUTSTANDING">Outstanding</option>
                <option value="OVERDUE">Overdue</option>
                <option value="PARTIAL">Partial</option>
                <option value="PAID">Paid</option>
                <option value="DISPUTED">Disputed</option>
              </select>
            </>
          }
          moreFilters={
            <>
              <label className="flex flex-col gap-1 text-xs font-semibold text-muted">
                Cycle from
                <input type="date" value={startDate} onChange={e => setStartDate(e.target.value)} className={`${UFB_SELECT_CLASS} w-full`} />
              </label>
              <label className="flex flex-col gap-1 text-xs font-semibold text-muted">
                To
                <input type="date" min={startDate} value={endDate} onChange={e => setEndDate(e.target.value)} className={`${UFB_SELECT_CLASS} w-full`} />
              </label>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const year = Number(todayIso.slice(0,4)) - (Number(todayIso.slice(5,7)) < 4 ? 1 : 0);
                    setStartDate(`${year}-04-01`); setEndDate(`${year + 1}-03-31`);
                  }}
                  className={`${UFB_BTN_CLASS} flex-1 justify-center`}
                >
                  Current FY
                </button>
                {(startDate || endDate) && (
                  <button
                    type="button"
                    onClick={() => { setStartDate(''); setEndDate(''); }}
                    className="flex-1 h-9 px-3 rounded-lg border border-solid border-red-200 bg-red-50 hover:bg-red-100 text-red-700 text-xs font-semibold cursor-pointer transition-colors"
                  >
                    All dates
                  </button>
                )}
              </div>
            </>
          }
          mobileMoreItems={[
            ...(canExportPower && filteredInvoices.length > 0 ? [{
              key: 'export_excel',
              label: 'Export Excel',
              icon: Download,
              onClick: handleExportBillingExcel
            }] : []),
            ...(canImportPower ? [{
              key: 'import_portal',
              label: 'Import Portal Sheet',
              icon: Upload,
              onClick: onOpenImport
            }] : [])
          ]}
        />

        {filteredInvoices.length === 0 ? (
          <div className="p-6 text-center rounded-xl border border-dashed border-[var(--spc-view-border,#cbd5e1)] bg-[var(--spc-view-raised,#f8fafc)]/50 text-[var(--spc-view-muted,#64748b)] text-xs">
            {monthlyInvoices.length ? 'No records match these filters.' : 'No monthly invoices recorded yet.'} Click <strong>Log Monthly Bill</strong> or <strong>Import Portal Sheet</strong>.
          </div>
        ) : (
          <div className={`${billsView.compact ? styles.listFrame : ''} border border-solid border-[var(--spc-view-border,#e2e8f0)] rounded-xl overflow-hidden`}>
            <div className={billsView.props.view === 'tiles' ? 'overflow-visible' : 'overflow-auto max-h-[calc(100vh-250px)] min-h-[180px]'}>
              <MobileTableView {...billsView.props}
                cards={billsView.compact && pagedInvoices.map(iv => ({
                  title: iv.invoice_id,
                  subtitle: [iv.provider_name, iv.account_name, iv.billable_id].filter(Boolean).join(' · '),
                  meta: `Due · ${formatISTDate(iv.due_date)}`,
                  value: Number(iv.outstanding_amount) > 0 && iv.effectiveStatus !== 'PAID'
                    ? `${formatINR(iv.outstanding_amount, 2)} due` : formatINR(iv.bill_amount, 2),
                }))}
              >
              <table data-column-resize-managed="true" className="table-fixed w-full border-collapse text-xs" style={{ minWidth: totalTableMinWidth }}>
                <thead>
                  <tr className="bg-[var(--spc-view-raised,#f8fafc)] text-left text-[11px] font-semibold uppercase tracking-wider text-[var(--spc-view-muted,#64748b)]">
                    <th className="px-3 py-2.5" style={{ ...STICKY_TH_BASE_STYLE, width: colWidths.invoice, minWidth: BILLING_MIN_WIDTHS.invoice }}>
                      Invoice ID
                      <ColumnResizer colKey="invoice" isResizing={resizingCol === 'invoice'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
                    </th>
                    <th className="px-3 py-2.5" style={{ ...STICKY_TH_BASE_STYLE, width: colWidths.billable, minWidth: BILLING_MIN_WIDTHS.billable }}>
                      Billable ID &amp; Account
                      <ColumnResizer colKey="billable" isResizing={resizingCol === 'billable'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
                    </th>
                    <th className="px-3 py-2.5" style={{ ...STICKY_TH_BASE_STYLE, width: colWidths.status, minWidth: BILLING_MIN_WIDTHS.status }}>
                      Status
                      <ColumnResizer colKey="status" isResizing={resizingCol === 'status'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
                    </th>
                    <th className="px-3 py-2.5" style={{ ...STICKY_TH_BASE_STYLE, width: colWidths.start, minWidth: BILLING_MIN_WIDTHS.start }}>
                      Start Date
                      <ColumnResizer colKey="start" isResizing={resizingCol === 'start'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
                    </th>
                    <th className="px-3 py-2.5" style={{ ...STICKY_TH_BASE_STYLE, width: colWidths.end, minWidth: BILLING_MIN_WIDTHS.end }}>
                      End Date
                      <ColumnResizer colKey="end" isResizing={resizingCol === 'end'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
                    </th>
                    <th className="px-3 py-2.5" style={{ ...STICKY_TH_BASE_STYLE, width: colWidths.due, minWidth: BILLING_MIN_WIDTHS.due }}>
                      Due Date
                      <ColumnResizer colKey="due" isResizing={resizingCol === 'due'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
                    </th>
                    <th className="px-3 py-2.5 text-right" style={{ ...STICKY_TH_BASE_STYLE, width: colWidths.amount, minWidth: BILLING_MIN_WIDTHS.amount }}>
                      Amount
                      <ColumnResizer colKey="amount" isResizing={resizingCol === 'amount'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
                    </th>
                    <th className="px-3 py-2.5 text-right" style={{ ...STICKY_TH_BASE_STYLE, width: colWidths.outstanding, minWidth: BILLING_MIN_WIDTHS.outstanding }}>
                      Outstanding
                      <ColumnResizer colKey="outstanding" isResizing={resizingCol === 'outstanding'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
                    </th>
                    <th className="px-3 py-2.5" style={{ ...STICKY_TH_BASE_STYLE, width: colWidths.payment, minWidth: BILLING_MIN_WIDTHS.payment }}>
                      Payment &amp; PDFs
                      <ColumnResizer colKey="payment" isResizing={resizingCol === 'payment'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
                    </th>
                    <th className="px-3 py-2.5" style={{ ...STICKY_TH_BASE_STYLE, width: colWidths.updated, minWidth: BILLING_MIN_WIDTHS.updated }}>
                      Updated By (IST)
                      <ColumnResizer colKey="updated" isResizing={resizingCol === 'updated'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
                    </th>
                    <th className="px-3 py-2.5 text-right" style={{ ...STICKY_TH_BASE_STYLE, minWidth: BILLING_MIN_WIDTHS.actions }}>
                      Actions
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {pagedInvoices.map((iv) => {
                    const st = invoiceStatusStyle(iv.effectiveStatus);
                    const hasOut = Number(iv.outstanding_amount || 0) > 0 && iv.effectiveStatus !== 'PAID';
                    return (
                      <tr key={iv.id} className="border-0 border-b border-solid border-[var(--spc-view-border,#f1f5f9)] hover:bg-[var(--spc-view-info-bg,#f8fafc)] transition-colors">
                        <td data-detail="Invoice" className="px-3 py-2.5">
                          <div className="font-bold text-[var(--spc-view-text,#0f172a)] font-mono text-xs">{iv.invoice_id}</div>
                          {iv.active_sim_count ? (
                            <div className="text-[10px] text-[var(--spc-view-muted,#475569)] mt-0.5 tabular-nums">{iv.active_sim_count} Active SIMs</div>
                          ) : null}
                        </td>
                        <td data-detail="Account" className="px-3 py-2.5">
                          <div className="font-semibold text-[var(--spc-view-text,#0f172a)] tabular-nums">{iv.billable_id}</div>
                          <div className="text-[11px] text-[var(--spc-view-muted,#64748b)] mt-0.5">{iv.provider_name} · {iv.account_name}</div>
                        </td>
                        <td data-card-status="true" className="px-3 py-2.5 whitespace-nowrap">
                          <span
                            className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold border border-solid"
                            style={{ background: st.bg, color: st.color, borderColor: st.border }}
                          >
                            <span className="w-1.5 h-1.5 rounded-full" style={{ background: st.dot }} />
                            {st.label}
                          </span>
                        </td>
                        <td data-detail="Cycle start" className="px-3 py-2.5 whitespace-nowrap tabular-nums">{formatISTDate(iv.cycle_start_date)}</td>
                        <td data-detail="Cycle end" className="px-3 py-2.5 whitespace-nowrap tabular-nums">{formatISTDate(iv.cycle_end_date)}</td>
                        <td data-detail="Due date" className="px-3 py-2.5 whitespace-nowrap tabular-nums">
                          <div className="font-semibold text-[var(--spc-view-text,#0f172a)]">{formatISTDate(iv.due_date)}</div>
                          {hasOut && iv.daysLeft !== null && (
                            <div className={`text-[10px] font-bold mt-0.5 ${iv.daysLeft < 0 ? 'text-red-600' : iv.daysLeft <= 7 ? 'text-amber-700' : 'text-[var(--spc-view-muted,#64748b)]'}`}>
                              {iv.daysLeft < 0 ? `Overdue ${Math.abs(iv.daysLeft)}d` : iv.daysLeft === 0 ? 'Due Today' : `${iv.daysLeft}d left`}
                            </div>
                          )}
                        </td>
                        <td data-detail="Amount" className="px-3 py-2.5 text-right font-bold tabular-nums">{formatINR(iv.bill_amount, 2)}</td>
                        <td data-detail="Outstanding" className={`px-3 py-2.5 text-right font-bold tabular-nums ${hasOut ? 'text-red-600' : 'text-emerald-700'}`}>
                          {formatINR(iv.outstanding_amount, 2)}
                        </td>
                        <td data-detail="Payments & PDFs" data-wide="true" className="px-3 py-2.5 text-[11px]">
                          {iv.payment_history?.length > 0 && <details>
                            <summary className="cursor-pointer font-semibold text-indigo-600">{iv.payment_history.length} payment entries</summary>
                            {iv.payment_history.map((p, i) => <div key={i} className="my-1.5 text-[11px]">
                              <strong>{formatINR(p.amount, 2)}</strong> · {p.opening ? 'Opening balance' : p.mode} · {formatISTDate(p.date)} {p.ref}
                              {p.path && <button type="button" onClick={() => openDocument(p.path)} className="ml-1 text-indigo-600 underline bg-transparent border-0 p-0 cursor-pointer">Receipt</button>}
                            </div>)}
                          </details>}
                          {iv.payment_ref || iv.payment_date ? (
                            <div>
                              <span className="font-semibold">{iv.payment_mode || 'Paid'}</span>
                              {iv.payment_ref ? ` · ${iv.payment_ref}` : ''}
                              {iv.payment_date ? <div className="text-[10px] text-[var(--spc-view-muted,#64748b)] tabular-nums">{formatISTDate(iv.payment_date)}</div> : null}
                            </div>
                          ) : (
                            <span className="text-[var(--spc-view-muted,#94a3b8)]">—</span>
                          )}
                          <div className="flex gap-2 mt-1 flex-wrap">
                            {iv.invoice_doc_path && (
                              <button type="button" onClick={() => openDocument(iv.invoice_doc_path)} className="inline-flex items-center gap-1 text-[10px] font-semibold text-indigo-600 hover:text-indigo-800 bg-transparent border-0 p-0 cursor-pointer underline">
                                <ExternalLink size={10} /> Invoice
                              </button>
                            )}
                            {iv.payment_doc_path && (
                              <button type="button" onClick={() => openDocument(iv.payment_doc_path)} className="inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-700 hover:text-emerald-900 bg-transparent border-0 p-0 cursor-pointer underline">
                                <ExternalLink size={10} /> Receipt
                              </button>
                            )}
                          </div>
                        </td>
                        <td data-detail="Updated (IST)" className="px-3 py-2.5 text-[11px]">
                          <div className="font-semibold text-[var(--spc-view-text,#0f172a)]">{iv.updated_by_name || iv.created_by_name || '—'}</div>
                          <div className="text-[10px] text-[var(--spc-view-muted,#64748b)] tabular-nums">{formatISTDateTime(iv.updated_at || iv.created_at)}</div>
                        </td>
                        <td data-card-actions="true" className="px-3 py-2.5 text-right whitespace-nowrap">
                          {canWrite && hasOut && (
                            <button data-primary="true"
                              type="button"
                              onClick={() =>
                                setPayModal({
                                  invoice: iv,
                                  paidAmountNow: Number(iv.outstanding_amount || 0),
                                  payment_date: todayIso,
                                  payment_mode: 'NEFT',
                                  payment_ref: '',
                                  payment_doc_path: '',
                                  payment_doc_name: '',
                                  remarks: '',
                                })
                              }
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-solid border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 text-[11px] font-semibold cursor-pointer mr-1.5 transition-colors"
                            >
                              <CreditCard size={11} /> Pay
                            </button>
                          )}
                          {canWrite && (
                            <>
                              <button
                                type="button"
                                onClick={() => setInvoiceModal({ ...iv })}
                                title="Edit Invoice"
                                className="px-2 py-1 rounded-lg border border-solid border-[var(--spc-view-border,#cbd5e1)] bg-[var(--spc-view-surface,#fff)] hover:bg-[var(--spc-view-raised,#f8fafc)] text-[var(--spc-view-text,#0f172a)] cursor-pointer mr-1.5 transition-colors"
                              >
                                <Edit3 size={12} />
                              </button>
                              <button data-danger="true"
                                type="button"
                                title="Archive Invoice"
                                onClick={async () => {
                                  if (typeof window !== 'undefined' && !(await crmConfirm(`Archive invoice ${iv.invoice_id}?`))) return;
                                  const res = await archiveComplianceRecord({ entityType: 'compliance_monthly_invoices', recordId: iv.id, requestedTenantId: tenantId });
                                  if (res.success) {
                                    onToast(`Archived invoice ${iv.invoice_id}.`, 'success');
                                    await onReload();
                                  } else {
                                    onToast(res.error || 'Could not archive invoice.', 'error');
                                  }
                                }}
                                className="px-2 py-1 rounded-lg border border-solid border-red-200 bg-red-50 hover:bg-red-100 text-red-700 cursor-pointer transition-colors"
                              >
                                <Trash2 size={12} />
                              </button>
                            </>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              </MobileTableView>
            </div>
            <div className="border-0 border-t border-solid border-[var(--spc-view-border,#e2e8f0)] px-3 py-1">
              <StandardTablePagination
                currentPage={currentPage}
                totalRecords={totalRecords}
                pageSize={pageSize}
                onPageChange={onPageChange}
                onPageSizeChange={onPageSizeChange}
              />
            </div>
          </div>
        )}
      </div>

      {/* Add / Edit Billing Account Modal */}
      {accountModal && (
        <div className="fixed inset-0 bg-slate-950/50 backdrop-blur-[2px] z-[1000] flex items-center justify-center p-2.5 md:p-4">
          <form onSubmit={handleSaveAccount} className="bg-[var(--spc-view-surface,#fff)] text-[var(--spc-view-text,#0f172a)] border border-solid border-[var(--spc-view-border,#e2e8f0)] rounded-2xl shadow-2xl w-full max-w-[660px] max-h-[90vh] overflow-y-auto p-4 md:p-6">
            <div className="flex justify-between items-center pb-3.5 mb-4 border-0 border-b border-solid border-[var(--spc-view-border,#e2e8f0)]">
              <h3 className="m-0 text-base font-extrabold tracking-tight">{accountModal.id ? 'Edit Billing Account' : 'Add Monthly Billing Account'}</h3>
              <button type="button" onClick={() => setAccountModal(null)} className="w-8 h-8 rounded-lg inline-flex items-center justify-center bg-transparent hover:bg-[var(--spc-view-raised,#f1f5f9)] text-[var(--spc-view-muted,#64748b)] border-0 cursor-pointer"><X size={18} /></button>
            </div>
            <div className="flex gap-1.5 flex-wrap mb-4">
              {PROVIDER_PRESETS.map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setAccountModal((prev) => ({ ...prev, provider_name: p, linked_sim_provider: '' }))}
                  className={`px-3 py-1 rounded-full text-[11px] font-semibold border border-solid cursor-pointer transition-colors ${
                    accountModal.provider_name === p
                      ? 'border-indigo-500 bg-indigo-50 text-indigo-700'
                      : 'border-[var(--spc-view-border,#cbd5e1)] bg-[var(--spc-view-surface,#fff)] hover:bg-[var(--spc-view-raised,#f8fafc)] text-[var(--spc-view-muted,#475569)]'
                  }`}
                >
                  {p}
                </button>
              ))}
            </div>
            <div className="grid grid-cols-[repeat(auto-fit,minmax(190px,1fr))] gap-3.5">
              <div>
                <label className="block text-[11px] font-semibold text-[var(--spc-view-muted,#475569)] mb-1">Account Display Name *</label>
                <input required value={accountModal.account_name} onChange={(e) => setAccountModal((p) => ({ ...p, account_name: e.target.value }))} placeholder="e.g. Airtel Business Mobility" className={fullInputClass} />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[var(--spc-view-muted,#475569)] mb-1">Billable ID / Account No *</label>
                <input required value={accountModal.billable_id} onChange={(e) => setAccountModal((p) => ({ ...p, billable_id: e.target.value }))} placeholder="e.g. 1221665183" className={fullInputClass} />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[var(--spc-view-muted,#475569)] mb-1">Provider</label>
                <input value={accountModal.provider_name} onChange={(e) => setAccountModal((p) => ({ ...p, provider_name: e.target.value }))} placeholder="Airtel / Vi / Jio" className={fullInputClass} />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[var(--spc-view-muted,#475569)] mb-1">Account Type</label>
                <select value={accountModal.account_type} onChange={(e) => setAccountModal((p) => ({ ...p, account_type: e.target.value }))} className={fullInputClass}>
                  {ACCOUNT_TYPE_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[var(--spc-view-muted,#475569)] mb-1">Branch / Plant</label>
                <ComplianceBranch branches={branches} value={accountModal.branch_name}
                  onChange={name => setAccountModal(prev => ({ ...prev, branch_name: name }))} />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[var(--spc-view-muted,#475569)] mb-1">Linked SIM Provider Keyword</label>
                <input value={accountModal.linked_sim_provider || ''} onChange={(e) => setAccountModal((p) => ({ ...p, linked_sim_provider: e.target.value }))} placeholder="e.g. Airtel / Jio / Vi" className={fullInputClass} />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[var(--spc-view-muted,#475569)] mb-1">Cycle Start Day (1-31)</label>
                <input type="number" min={1} max={31} value={accountModal.billing_cycle_day} onChange={(e) => setAccountModal((p) => ({ ...p, billing_cycle_day: Number(e.target.value) }))} className={fullInputClass} />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[var(--spc-view-muted,#475569)] mb-1">Due Offset Days After End</label>
                <input type="number" min={1} max={60} value={accountModal.due_day_offset} onChange={(e) => setAccountModal((p) => ({ ...p, due_day_offset: Number(e.target.value) }))} className={fullInputClass} />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[var(--spc-view-muted,#475569)] mb-1">Expected Budget (₹ / Month)</label>
                <input type="number" min={0} step="0.01" value={accountModal.expected_monthly_budget} onChange={(e) => setAccountModal((p) => ({ ...p, expected_monthly_budget: e.target.value }))} className={fullInputClass} />
              </div>
              <div className="col-span-full">
                <EmployeeSearchPicker
                  label="Responsible Owner (Optional)"
                  employees={employees}
                  valueEmail={accountModal.owner_email || ''}
                  onChange={(emp) => setAccountModal((p) => ({ ...p, owner_user_id: emp?.user_id || null, owner_email: emp?.email || '', owner_name: emp?.emp_name || '' }))}
                />
              </div>
            </div>
            <div className="flex justify-end gap-2.5 mt-5 pt-3.5 border-0 border-t border-solid border-[var(--spc-view-border,#e2e8f0)]">
              <button type="button" onClick={() => setAccountModal(null)} className="px-4 py-2 rounded-xl border border-solid border-[var(--spc-view-border,#cbd5e1)] bg-[var(--spc-view-surface,#fff)] hover:bg-[var(--spc-view-raised,#f8fafc)] text-[var(--spc-view-text,#0f172a)] text-xs font-semibold cursor-pointer">Cancel</button>
              <button type="submit" disabled={saving} className="px-4 py-2 rounded-xl border-0 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold cursor-pointer shadow-sm transition-colors">
                {saving ? 'Saving...' : 'Save Account'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Log / Edit Monthly Bill Modal */}
      {invoiceModal && (
        <div className="fixed inset-0 bg-slate-950/50 backdrop-blur-[2px] z-[1000] flex items-center justify-center p-2.5 md:p-4">
          <form onSubmit={handleSaveInvoice} className="bg-[var(--spc-view-surface,#fff)] text-[var(--spc-view-text,#0f172a)] border border-solid border-[var(--spc-view-border,#e2e8f0)] rounded-2xl shadow-2xl w-full max-w-[700px] max-h-[90vh] overflow-y-auto p-4 md:p-6">
            <div className="flex justify-between items-center pb-3.5 mb-4 border-0 border-b border-solid border-[var(--spc-view-border,#e2e8f0)]">
              <h3 className="m-0 text-base font-extrabold tracking-tight">{invoiceModal.id ? `Edit Bill — ${invoiceModal.invoice_id}` : 'Log New Monthly Bill'}</h3>
              <button type="button" onClick={() => setInvoiceModal(null)} className="w-8 h-8 rounded-lg inline-flex items-center justify-center bg-transparent hover:bg-[var(--spc-view-raised,#f1f5f9)] text-[var(--spc-view-muted,#64748b)] border-0 cursor-pointer"><X size={18} /></button>
            </div>
            <div className="grid grid-cols-[repeat(auto-fit,minmax(190px,1fr))] gap-3.5">
              <div>
                <label className="block text-[11px] font-semibold text-[var(--spc-view-muted,#475569)] mb-1">Billing Account *</label>
                <select
                  required
                  value={invoiceModal.account_id}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    if (!invoiceModal.id) setInvoiceModal(suggestInvoiceDefaults(nextId));
                    else {
                      const acc = accountById.get(nextId);
                      setInvoiceModal((p) => ({ ...p, account_id: nextId, billable_id: acc?.billable_id || p.billable_id }));
                    }
                  }}
                  className={fullInputClass}
                >
                  <option value="">-- Select Account --</option>
                  {billingAccounts.map((a) => <option key={a.id} value={a.id}>{a.account_name} ({a.billable_id})</option>)}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[var(--spc-view-muted,#475569)] mb-1">Invoice ID *</label>
                <input required value={invoiceModal.invoice_id} onChange={(e) => setInvoiceModal((p) => ({ ...p, invoice_id: e.target.value }))} placeholder="e.g. MF27031005384399" className={fullInputClass} />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[var(--spc-view-muted,#475569)] mb-1">Billable ID</label>
                <input value={invoiceModal.billable_id} onChange={(e) => setInvoiceModal((p) => ({ ...p, billable_id: e.target.value }))} className={fullInputClass} />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[var(--spc-view-muted,#475569)] mb-1">Cycle Start Date (IST)</label>
                <input type="date" value={invoiceModal.cycle_start_date || ''} onChange={(e) => setInvoiceModal((p) => ({ ...p, cycle_start_date: e.target.value }))} className={fullInputClass} />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[var(--spc-view-muted,#475569)] mb-1">Cycle End Date (IST)</label>
                <input type="date" value={invoiceModal.cycle_end_date || ''} onChange={(e) => setInvoiceModal((p) => ({ ...p, cycle_end_date: e.target.value }))} className={fullInputClass} />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[var(--spc-view-muted,#475569)] mb-1">Due Date (IST)</label>
                <input type="date" value={invoiceModal.due_date || ''} onChange={(e) => setInvoiceModal((p) => ({ ...p, due_date: e.target.value }))} className={fullInputClass} />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[var(--spc-view-muted,#475569)] mb-1">Bill Amount (₹) *</label>
                <input type="number" min={0} step="0.01" required value={invoiceModal.bill_amount} onChange={(e) => setInvoiceModal((p) => ({ ...p, bill_amount: e.target.value }))} className={fullInputClass} />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[var(--spc-view-muted,#475569)] mb-1">Paid Amount (₹)</label>
                <input type="number" min={0} step="0.01" readOnly={Boolean(invoiceModal.id)} max={invoiceModal.bill_amount} value={invoiceModal.paid_amount} onChange={(e) => setInvoiceModal((p) => ({ ...p, paid_amount: e.target.value }))} className={fullInputClass} />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[var(--spc-view-muted,#475569)] mb-1">Active SIMs (Snapshot)</label>
                <input type="number" min={0} value={invoiceModal.active_sim_count ?? ''} onChange={(e) => setInvoiceModal((p) => ({ ...p, active_sim_count: e.target.value }))} placeholder="Auto from pool" className={fullInputClass} />
              </div>
              <div className="col-span-full flex justify-between items-center px-3.5 py-2.5 rounded-xl bg-[var(--spc-view-raised,#f8fafc)] border border-dashed border-[var(--spc-view-border,#cbd5e1)]">
                <span className="text-xs">
                  Invoice PDF: <strong className="text-[var(--spc-view-text,#0f172a)]">{invoiceModal.invoice_doc_name || 'Not uploaded'}</strong>
                </span>
                <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-solid border-[var(--spc-view-border,#cbd5e1)] bg-[var(--spc-view-surface,#fff)] hover:bg-[var(--spc-view-raised,#f1f5f9)] text-xs font-semibold cursor-pointer transition-colors">
                  <Upload size={12} /> {uploading ? 'Uploading...' : 'Upload Invoice PDF'}
                  <input type="file" accept=".pdf,image/*" hidden onChange={(e) => handleUploadFile(e, 'invoice', 'invoice_doc')} />
                </label>
              </div>
              <div className="col-span-full">
                <label className="block text-[11px] font-semibold text-[var(--spc-view-muted,#475569)] mb-1">Remarks / Plan Changes</label>
                <textarea rows={2} value={invoiceModal.remarks || ''} onChange={(e) => setInvoiceModal((p) => ({ ...p, remarks: e.target.value }))} className={fullInputClass} />
              </div>
            </div>
            <div className="flex justify-end gap-2.5 mt-5 pt-3.5 border-0 border-t border-solid border-[var(--spc-view-border,#e2e8f0)]">
              <button type="button" onClick={() => setInvoiceModal(null)} className="px-4 py-2 rounded-xl border border-solid border-[var(--spc-view-border,#cbd5e1)] bg-[var(--spc-view-surface,#fff)] hover:bg-[var(--spc-view-raised,#f8fafc)] text-[var(--spc-view-text,#0f172a)] text-xs font-semibold cursor-pointer">Cancel</button>
              <button type="submit" disabled={saving || uploading} className="px-4 py-2 rounded-xl border-0 bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold cursor-pointer shadow-sm transition-colors">
                {saving ? 'Saving...' : 'Save Monthly Bill'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Linked Corporate SIMs Drill-Down Modal */}
      {simDrillAccount && (
        <div className="fixed inset-0 bg-slate-950/50 backdrop-blur-[2px] z-[1020] flex items-center justify-center p-4">
          <div className="bg-[var(--spc-view-surface,#fff)] text-[var(--spc-view-text,#0f172a)] border border-solid border-[var(--spc-view-border,#e2e8f0)] rounded-2xl shadow-2xl w-full max-w-[720px] max-h-[85vh] overflow-y-auto p-6">
            <div className="flex justify-between items-center pb-3.5 mb-4 border-0 border-b border-solid border-[var(--spc-view-border,#e2e8f0)]">
              <div>
                <h3 className="m-0 text-base font-extrabold tracking-tight">
                  Corporate SIMs — {simDrillAccount.account_name}
                </h3>
                <div className="text-xs text-[var(--spc-view-muted,#64748b)] mt-0.5">
                   {simDrillAccount.unlinked ? 'Set Billable ID in Company Assets → Custom Fields to link these SIMs.' :
                    `${simDrillAccount.provider_name} · Billable ID ${simDrillAccount.billable_id}`}
                </div>
              </div>
              <button type="button" onClick={() => setSimDrillAccount(null)} className="w-8 h-8 rounded-lg inline-flex items-center justify-center bg-transparent hover:bg-[var(--spc-view-raised,#f1f5f9)] text-[var(--spc-view-muted,#64748b)] border-0 cursor-pointer"><X size={18} /></button>
            </div>
            {(() => {
              const matchedSims = simDrillAccount.unlinked ? simIndex.unlinked : simIndex.groups.get(simDrillAccount.id) || [];
              if (!matchedSims.length) return <p className="text-xs text-[var(--spc-view-muted,#64748b)]">No linked SIMs. Check the operator or set the Billable ID on the asset.</p>;
              return <DetailGrid name="sim-links" title={`${matchedSims.length} connections`} rows={matchedSims}
                columns={[
                  { key: 'asset_tag', header: 'Asset & plan', render: s => `${s.asset_tag} · ${s.asset_name}` },
                  { key: 'serial_or_imei', header: 'Mobile / ICCID' },
                  { key: 'assigned_emp_name', header: 'Holder', render: s => s.assigned_emp_name ? formatEmployeeDisplay(s.assigned_emp_name, s.assigned_emp_code, 'name_code') : '—' },
                  { key: 'status', header: 'Status' },
                ]} />;
            })()}
          </div>
        </div>
      )}

      {/* 1-Click Pay / Mark Paid Modal */}
      {payModal && (
        <div className="fixed inset-0 bg-slate-950/50 backdrop-blur-[2px] z-[1000] flex items-center justify-center p-4">
          <form onSubmit={handleConfirmPayment} className="bg-[var(--spc-view-surface,#fff)] text-[var(--spc-view-text,#0f172a)] border border-solid border-[var(--spc-view-border,#e2e8f0)] rounded-2xl shadow-2xl w-full max-w-[500px] p-6">
            <div className="flex justify-between items-center pb-3.5 mb-4 border-0 border-b border-solid border-[var(--spc-view-border,#e2e8f0)]">
              <h3 className="m-0 text-base font-extrabold tracking-tight">Pay / Record Bill Payment</h3>
              <button type="button" onClick={() => setPayModal(null)} className="w-8 h-8 rounded-lg inline-flex items-center justify-center bg-transparent hover:bg-[var(--spc-view-raised,#f1f5f9)] text-[var(--spc-view-muted,#64748b)] border-0 cursor-pointer"><X size={18} /></button>
            </div>
            <div className="px-3.5 py-2.5 rounded-xl bg-teal-50/80 border border-solid border-teal-200 text-xs mb-4">
              <strong className="text-slate-900">{payModal.invoice.invoice_id}</strong> <span className="text-slate-600">({payModal.invoice.provider_name} · {payModal.invoice.billable_id})</span>
              <div className="mt-1 text-slate-700">Outstanding: <strong className="text-red-600 tabular-nums">{formatINR(payModal.invoice.outstanding_amount, 2)}</strong></div>
            </div>
            <div className="flex flex-col gap-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-[var(--spc-view-muted,#475569)] mb-1">Paid Amount Now (₹) *</label>
                  <input type="number" min={0.01} max={payModal.invoice.outstanding_amount} step="0.01" required value={payModal.paidAmountNow} onChange={(e) => setPayModal((p) => ({ ...p, paidAmountNow: e.target.value }))} className={fullInputClass} />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[var(--spc-view-muted,#475569)] mb-1">Payment Date (IST) *</label>
                  <input type="date" required value={payModal.payment_date} onChange={(e) => setPayModal((p) => ({ ...p, payment_date: e.target.value }))} className={fullInputClass} />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-[var(--spc-view-muted,#475569)] mb-1">Payment Mode</label>
                  <select value={payModal.payment_mode} onChange={(e) => setPayModal((p) => ({ ...p, payment_mode: e.target.value }))} className={fullInputClass}>
                    {PAYMENT_MODES.map((m) => <option key={m} value={m}>{m}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[var(--spc-view-muted,#475569)] mb-1">UTR / Txn Reference</label>
                  <input value={payModal.payment_ref} onChange={(e) => setPayModal((p) => ({ ...p, payment_ref: e.target.value }))} placeholder="NEFT / UTR / Txn ID" className={fullInputClass} />
                </div>
              </div>
              <div className="flex justify-between items-center px-3 py-2.5 rounded-xl bg-[var(--spc-view-raised,#f8fafc)] border border-dashed border-[var(--spc-view-border,#cbd5e1)]">
                <span className="text-xs">Receipt: <strong>{payModal.payment_doc_name || 'Optional'}</strong></span>
                <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-solid border-[var(--spc-view-border,#cbd5e1)] bg-[var(--spc-view-surface,#fff)] hover:bg-[var(--spc-view-raised,#f1f5f9)] text-xs font-semibold cursor-pointer transition-colors">
                  <Upload size={12} /> {uploading ? 'Uploading...' : 'Upload Receipt'}
                  <input type="file" accept=".pdf,image/*" hidden onChange={(e) => handleUploadFile(e, 'pay', 'payment_doc')} />
                </label>
              </div>
            </div>
            <div className="flex justify-end gap-2.5 mt-5 pt-3.5 border-0 border-t border-solid border-[var(--spc-view-border,#e2e8f0)]">
              <button type="button" onClick={() => setPayModal(null)} className="px-4 py-2 rounded-xl border border-solid border-[var(--spc-view-border,#cbd5e1)] bg-[var(--spc-view-surface,#fff)] hover:bg-[var(--spc-view-raised,#f8fafc)] text-[var(--spc-view-text,#0f172a)] text-xs font-semibold cursor-pointer">Cancel</button>
              <button type="submit" disabled={saving || uploading} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border-0 bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold cursor-pointer shadow-sm transition-colors">
                <CheckCircle2 size={14} /> {saving ? 'Saving...' : 'Confirm Payment'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
