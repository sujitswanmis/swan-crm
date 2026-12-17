'use client';

import { groupBillingSims } from '@/lib/complianceAssets';
import { MobileTableView, useComplianceView, ComplianceBranch, branchLabel, DetailGrid } from './ComplianceRecordTiles';

import React, { useMemo, useState } from 'react';
import {
  BarChart3,
  CheckCircle2,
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
import { ColumnResizer, useTableColumnResize } from '@/utils/tableColumnResize';
import { STICKY_TH_BASE_STYLE, useComplianceTablePagination } from './useComplianceTableState';
import { exportMonthlyBillingExcel } from './ComplianceAssetsExcelExport';
import EmployeeSearchPicker from './EmployeeSearchPicker';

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

const inputStyle = {
  width: '100%',
  padding: '7px 10px',
  borderRadius: 8,
  border: '1px solid var(--spc-view-border, #cbd5e1)',
  fontSize: 13,
  background: 'var(--spc-view-surface, #fff)',
  color: 'var(--spc-view-ink, #0f172a)',
};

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
}) {
  const billsView = useComplianceView('bills');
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
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {billingSchemaPending && (
        <div style={{ padding: 14, borderRadius: 12, background: '#fffbeb', border: '1px solid #f59e0b', color: '#92400e', fontSize: 13 }}>
          <strong>Database Setup Required:</strong> Monthly Billing tables initialize karne ke liye Supabase SQL Editor me{' '}
          <code>migrations/77_compliance_monthly_billing.sql</code> run karein.
        </div>
      )}

      {/* Top KPI Cards */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 12 }}>
        <div style={{ background: 'var(--spc-view-surface, #fff)', border: '1px solid #fecaca', borderRadius: 12, padding: 14 }}>
          <div style={{ fontSize: 11, fontWeight: 700, color: '#b91c1c', textTransform: 'uppercase' }}>Total Outstanding Bills</div>
          <div style={{ fontSize: 22, fontWeight: 900, color: '#dc2626', marginTop: 4 }}>{formatINR(kpis.totalOutstanding, 2)}</div>
          <div style={{ fontSize: 11, color: '#64748b', marginTop: 2 }}>{kpis.unpaidCount} unpaid invoice(s)</div>
        </div>
        <div style={{ background: 'var(--spc-view-surface, #fff)', border: '1px solid #fed7aa', borderRadius: 12, padding: 14 }}>
          <div style={{ fontSize: 11, fontWeight: 700, color: '#c2410c', textTransform: 'uppercase' }}>Due / Overdue (≤ 7d)</div>
          <div style={{ fontSize: 22, fontWeight: 900, color: '#ea580c', marginTop: 4 }}>{formatINR(kpis.dueSoonAmt, 2)}</div>
          <div style={{ fontSize: 11, color: '#64748b', marginTop: 2 }}>{kpis.dueSoonCount} immediate action bill(s)</div>
        </div>
        <div style={{ background: 'var(--spc-view-surface, #fff)', border: '1px solid #bbf7d0', borderRadius: 12, padding: 14 }}>
          <div style={{ fontSize: 11, fontWeight: 700, color: '#047857', textTransform: 'uppercase' }}>Total Paid Recorded</div>
          <div style={{ fontSize: 22, fontWeight: 900, color: '#059669', marginTop: 4 }}>{formatINR(kpis.totalPaid, 2)}</div>
          <div style={{ fontSize: 11, color: '#64748b', marginTop: 2 }}>{filteredInvoices.length} total invoice cycle(s)</div>
        </div>
        <div style={{ background: 'var(--spc-view-surface, #fff)', border: '1px solid #c7d2fe', borderRadius: 12, padding: 14 }}>
          <div style={{ fontSize: 11, fontWeight: 700, color: '#3730a3', textTransform: 'uppercase' }}>Accounts &amp; Registered SIMs</div>
          <div style={{ fontSize: 22, fontWeight: 900, color: '#4f46e5', marginTop: 4 }}>
            {billingAccounts.length} <span style={{ fontSize: 13, fontWeight: 700 }}>{billingAccounts.length === 1 ? 'Account' : 'Accounts'} · {simIndex.total} SIMs</span>
          </div>
          <div style={{ fontSize: 11, color: '#64748b', marginTop: 2 }}>{simIndex.total - simIndex.unlinked.length} linked · <button type="button" disabled={!simIndex.unlinked.length}
            style={{ color: 'inherit', font: 'inherit', textDecoration: 'underline', cursor: 'pointer' }}
            onClick={() => setSimDrillAccount({ unlinked: true, account_name: 'Unlinked SIMs' })}>{simIndex.unlinked.length} unlinked</button></div>
        </div>
      </div>

      {/* Billing Accounts Master Strip */}
      <div style={{ background: 'var(--spc-view-surface, #fff)', border: '1px solid var(--spc-view-border, #e2e8f0)', borderRadius: 12, padding: 16 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: 10 }}>
          <div>
            <h3 style={{ margin: 0, fontSize: 14, fontWeight: 800 }}>Monthly Billing Accounts (Airtel / Vi / Jio / Utility)</h3>
            <div style={{ fontSize: 11, color: 'var(--spc-view-muted, #64748b)' }}>
              Billable ID wise master accounts — kisi card par click karke uska monthly ledger filter karein.
            </div>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {accountFilter !== 'ALL' && (
              <button
                type="button"
                onClick={() => setAccountFilter('ALL')}
                style={{ padding: '6px 11px', borderRadius: 8, border: '1px solid #cbd5e1', background: 'transparent', fontSize: 11, fontWeight: 700, cursor: 'pointer' }}
              >
                Show All Accounts
              </button>
            )}
            {canWrite && (
              <button
                type="button"
                onClick={openNewAccount}
                style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '7px 12px', borderRadius: 8, border: '1px solid #4f46e5', background: '#eef2ff', color: '#3730a3', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}
              >
                <Plus size={14} /> Add Billing Account
              </button>
            )}
          </div>
        </div>

        {accountSummaryList.length === 0 ? (
          <div style={{ padding: 18, border: '1px dashed var(--spc-view-border, #cbd5e1)', borderRadius: 10, fontSize: 12, color: '#64748b', textAlign: 'center' }}>
            No monthly billing account configured yet. Click <strong>Add Billing Account</strong> (e.g. Airtel Business · Billable ID 1221665183) or use <strong>Import Excel</strong> to auto-create from Airtel portal CSV/XLSX.
          </div>
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 10 }}>
            {accountSummaryList.map((acc) => {
              const selected = accountFilter === acc.id;
              return (
                <div
                  key={acc.id}
                  onClick={() => setAccountFilter(selected ? 'ALL' : acc.id)}
                  style={{
                    cursor: 'pointer',
                    padding: 12,
                    borderRadius: 10,
                    border: selected ? '2px solid #2563eb' : '1px solid var(--spc-view-border, #e2e8f0)',
                    background: selected ? '#eff6ff' : 'var(--spc-view-bg, #f8fafc)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 6,
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                    <div>
                      <div style={{ fontWeight: 800, fontSize: 13 }}>{acc.account_name}</div>
                      <div style={{ fontSize: 11, color: '#475569' }}>
                        <strong>{acc.provider_name}</strong> · Billable ID: <strong>{acc.billable_id}</strong>
                      </div>
                    </div>
                    <span
                      style={{
                        padding: '2px 8px',
                        borderRadius: 99,
                        fontSize: 10,
                        fontWeight: 800,
                        background: acc.totalOutstanding > 0 ? '#fef2f2' : '#ecfdf5',
                        color: acc.totalOutstanding > 0 ? '#dc2626' : '#047857',
                      }}
                    >
                      {acc.totalOutstanding > 0 ? `Outstanding ${formatINR(acc.totalOutstanding, 2)}` : 'All Clear'}
                    </span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 11, color: '#64748b' }}>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setSimDrillAccount(acc);
                      }}
                      title="View registered SIMs linked to this account"
                      style={{ display: 'inline-flex', alignItems: 'center', gap: 4, background: '#eef2ff', color: '#3730a3', border: '1px solid #c7d2fe', borderRadius: 99, padding: '2px 8px', fontSize: 11, fontWeight: 700, cursor: 'pointer' }}
                    >
                      <Smartphone size={11} /> {acc.linkedSimCount} Linked SIMs
                    </button>
                    <span>{acc.invoiceCount} Invoice(s) · {branchLabel(acc.branch_name, branches)}</span>
                  </div>
                  {canWrite && (
                    <div style={{ display: 'flex', gap: 6, marginTop: 2 }} onClick={(e) => e.stopPropagation()}>
                      <button
                        type="button"
                        onClick={() => openNewInvoice(acc.id)}
                        style={{ padding: '4px 9px', borderRadius: 6, border: 'none', background: '#0f766e', color: '#fff', fontSize: 11, fontWeight: 700, cursor: 'pointer' }}
                      >
                        + Log Next Bill
                      </button>
                      <button
                        type="button"
                        onClick={() => setAccountModal({ ...acc })}
                        style={{ padding: '4px 8px', borderRadius: 6, border: '1px solid #cbd5e1', background: '#fff', fontSize: 11, fontWeight: 600, cursor: 'pointer' }}
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        title="Archive Billing Account"
                        onClick={async () => {
                          if (typeof window !== 'undefined' && !window.confirm(`Archive account "${acc.account_name}" (${acc.billable_id}) and its bills?`)) return;
                          const res = await archiveComplianceRecord({ entityType: 'compliance_billing_accounts', recordId: acc.id, requestedTenantId: tenantId });
                          if (res.success) {
                            onToast(`Archived account "${acc.account_name}".`, 'success');
                            if (accountFilter === acc.id) setAccountFilter('ALL');
                            await onReload();
                          } else {
                            onToast(res.error || 'Could not archive account.', 'error');
                          }
                        }}
                        style={{ padding: '4px 7px', borderRadius: 6, border: '1px solid #fecaca', background: '#fef2f2', color: '#b91c1c', fontSize: 11, cursor: 'pointer' }}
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
        <div style={{ background: 'var(--spc-view-surface, #fff)', border: '1px solid var(--spc-view-border, #e2e8f0)', borderRadius: 12, padding: 16 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 13, fontWeight: 800 }}>
              <BarChart3 size={16} color="#4f46e5" /> Month-on-Month Spend Trend ({monthlySpendBars.list.length} Cycles)
            </div>
            <span style={{ fontSize: 11, color: '#64748b' }}>Green/Blue: Paid · Red Bar Tip: Outstanding</span>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: `repeat(${monthlySpendBars.list.length}, minmax(56px, 1fr))`, gap: 8, alignItems: 'end', padding: '8px 2px 4px', overflowX: 'auto', overflowY: 'hidden' }}>
            {monthlySpendBars.list.map((b) => {
              const pct = Math.max(12, Math.round((b.bill / monthlySpendBars.maxVal) * 84));
              return (
                <div key={b.ym} title={`${b.ym}: Bill ${formatINR(b.bill, 2)} · Due ${formatINR(b.outstanding, 2)}`} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 5 }}>
                  <div style={{ fontSize: 10, fontWeight: 700, color: b.outstanding > 0 ? '#dc2626' : '#0f172a', whiteSpace: 'nowrap', lineHeight: 1.2 }}>
                    ₹{b.bill >= 1000 ? `${(b.bill / 1000).toFixed(1)}k` : Math.round(b.bill)}
                  </div>
                  <div style={{ width: '100%', height: 86, display: 'flex', alignItems: 'flex-end', justifyContent: 'center' }}>
                    <div style={{ width: '100%', maxWidth: 38, height: pct, borderRadius: '6px 6px 2px 2px', background: b.outstanding > 0 ? 'linear-gradient(180deg, #ef4444 0%, #f59e0b 100%)' : 'linear-gradient(180deg, #4f46e5 0%, #0f766e 100%)' }} />
                  </div>
                  <div style={{ fontSize: 10, color: '#64748b', fontWeight: 600, whiteSpace: 'nowrap', lineHeight: 1.2 }}>{b.ym}</div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Monthly Invoices Ledger Table */}
      <div style={{ background: 'var(--spc-view-surface, #fff)', border: '1px solid var(--spc-view-border, #e2e8f0)', borderRadius: 12, padding: 16 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginBottom: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Receipt size={18} color="#0f766e" />
            <h3 style={{ margin: 0, fontSize: 15, fontWeight: 700 }}>
              Monthly Bills &amp; Invoices Ledger ({filteredInvoices.length})
            </h3>
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search Invoice ID, Billable ID, UTR..."
              style={{ ...inputStyle, width: 225 }}
            />
            <select value={accountFilter} onChange={(e) => setAccountFilter(e.target.value)} style={{ ...inputStyle, width: 185 }}>
              <option value="ALL">All Billing Accounts</option>
              {billingAccounts.map((a) => (
                <option key={a.id} value={a.id}>{a.account_name} ({a.billable_id})</option>
              ))}
            </select>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 12, fontWeight: 600, color: 'var(--spc-view-muted, #475569)' }}>
              Cycle from
              <input type="date" value={startDate} onChange={e => setStartDate(e.target.value)} style={{ ...inputStyle, width: 136 }} />
            </label>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 12, fontWeight: 600, color: 'var(--spc-view-muted, #475569)' }}>
              To
              <input type="date" min={startDate} value={endDate} onChange={e => setEndDate(e.target.value)} style={{ ...inputStyle, width: 136 }} />
            </label>
            <button
              type="button"
              onClick={() => {
                const year = Number(todayIso.slice(0,4)) - (Number(todayIso.slice(5,7)) < 4 ? 1 : 0);
                setStartDate(`${year}-04-01`); setEndDate(`${year + 1}-03-31`);
              }}
              style={{ padding: '7px 10px', borderRadius: 8, border: '1px solid var(--spc-view-border, #cbd5e1)', background: 'var(--spc-view-surface, #fff)', color: 'var(--spc-view-ink, #0f172a)', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}
            >
              Current FY
            </button>
            {(startDate || endDate) && (
              <button
                type="button"
                onClick={() => { setStartDate(''); setEndDate(''); }}
                style={{ padding: '7px 10px', borderRadius: 8, border: '1px solid #fecaca', background: '#fef2f2', color: '#b91c1c', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}
              >
                All dates
              </button>
            )}
            <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} style={{ ...inputStyle, width: 145 }}>
              <option value="ALL">All Statuses</option>
              <option value="OUTSTANDING">Outstanding</option>
              <option value="OVERDUE">Overdue</option>
              <option value="PARTIAL">Partial</option>
              <option value="PAID">Paid</option>
              <option value="DISPUTED">Disputed</option>
            </select>
            {canExport && filteredInvoices.length > 0 && (
              <button
                type="button"
                onClick={async () => {
                  await exportMonthlyBillingExcel({ billingAccounts, monthlyInvoices: filteredInvoices });
                  onToast(`Exported ${filteredInvoices.length} Monthly Bill row(s) to Excel.`, 'success');
                }}
                style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '8px 12px', borderRadius: 8, border: '1px solid var(--spc-view-border, #cbd5e1)', background: 'transparent', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}
              >
                <Download size={14} /> Export Excel
              </button>
            )}
            {canWrite && onOpenImport && (
              <button
                type="button"
                onClick={onOpenImport}
                style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '8px 12px', borderRadius: 8, border: '1px solid #0f766e', background: '#f0fdfa', color: '#0f766e', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}
              >
                <Upload size={14} /> Import Portal Sheet
              </button>
            )}
            {canWrite && (
              <button
                type="button"
                onClick={() => openNewInvoice()}
                style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '8px 14px', borderRadius: 8, border: 'none', background: '#0f766e', color: '#fff', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}
              >
                <Plus size={14} /> Log Monthly Bill
              </button>
            )}
            {billsView.toggle}
          </div>
        </div>

        {filteredInvoices.length === 0 ? (
          <div style={{ padding: 28, textAlign: 'center', color: 'var(--spc-view-muted, #64748b)', fontSize: 13 }}>
            {monthlyInvoices.length ? 'No records match these filters.' : 'No monthly invoices recorded yet.'} Click <strong>Log Monthly Bill</strong> or <strong>Import Portal Sheet</strong>.
          </div>
        ) : (
          <div style={{ border: '1px solid var(--spc-view-border, #e2e8f0)', borderRadius: 10, overflow: 'hidden' }}>
            <div style={billsView.props.view === 'tiles' ? { overflow: 'visible' } : { overflow: 'auto', maxHeight: 'calc(100vh - 340px)', minHeight: 200 }}>
              <MobileTableView {...billsView.props}>
              <table data-column-resize-managed="true" style={{ tableLayout: 'fixed', width: '100%', minWidth: totalTableMinWidth, borderCollapse: 'collapse', fontSize: 12 }}>
                <thead>
                  <tr style={{ textAlign: 'left', color: 'var(--spc-view-muted, #64748b)' }}>
                    <th style={{ ...STICKY_TH_BASE_STYLE, padding: '9px 10px', width: colWidths.invoice, minWidth: BILLING_MIN_WIDTHS.invoice }}>
                      Invoice ID
                      <ColumnResizer colKey="invoice" isResizing={resizingCol === 'invoice'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
                    </th>
                    <th style={{ ...STICKY_TH_BASE_STYLE, padding: '9px 10px', width: colWidths.billable, minWidth: BILLING_MIN_WIDTHS.billable }}>
                      Billable ID &amp; Account
                      <ColumnResizer colKey="billable" isResizing={resizingCol === 'billable'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
                    </th>
                    <th style={{ ...STICKY_TH_BASE_STYLE, padding: '9px 10px', width: colWidths.status, minWidth: BILLING_MIN_WIDTHS.status }}>
                      Status
                      <ColumnResizer colKey="status" isResizing={resizingCol === 'status'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
                    </th>
                    <th style={{ ...STICKY_TH_BASE_STYLE, padding: '9px 10px', width: colWidths.start, minWidth: BILLING_MIN_WIDTHS.start }}>
                      Start Date
                      <ColumnResizer colKey="start" isResizing={resizingCol === 'start'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
                    </th>
                    <th style={{ ...STICKY_TH_BASE_STYLE, padding: '9px 10px', width: colWidths.end, minWidth: BILLING_MIN_WIDTHS.end }}>
                      End Date
                      <ColumnResizer colKey="end" isResizing={resizingCol === 'end'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
                    </th>
                    <th style={{ ...STICKY_TH_BASE_STYLE, padding: '9px 10px', width: colWidths.due, minWidth: BILLING_MIN_WIDTHS.due }}>
                      Due Date
                      <ColumnResizer colKey="due" isResizing={resizingCol === 'due'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
                    </th>
                    <th style={{ ...STICKY_TH_BASE_STYLE, padding: '9px 10px', textAlign: 'right', width: colWidths.amount, minWidth: BILLING_MIN_WIDTHS.amount }}>
                      Amount
                      <ColumnResizer colKey="amount" isResizing={resizingCol === 'amount'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
                    </th>
                    <th style={{ ...STICKY_TH_BASE_STYLE, padding: '9px 10px', textAlign: 'right', width: colWidths.outstanding, minWidth: BILLING_MIN_WIDTHS.outstanding }}>
                      Outstanding
                      <ColumnResizer colKey="outstanding" isResizing={resizingCol === 'outstanding'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
                    </th>
                    <th style={{ ...STICKY_TH_BASE_STYLE, padding: '9px 10px', width: colWidths.payment, minWidth: BILLING_MIN_WIDTHS.payment }}>
                      Payment &amp; PDFs
                      <ColumnResizer colKey="payment" isResizing={resizingCol === 'payment'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
                    </th>
                    <th style={{ ...STICKY_TH_BASE_STYLE, padding: '9px 10px', width: colWidths.updated, minWidth: BILLING_MIN_WIDTHS.updated }}>
                      Updated By (IST)
                      <ColumnResizer colKey="updated" isResizing={resizingCol === 'updated'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
                    </th>
                    <th style={{ ...STICKY_TH_BASE_STYLE, padding: '9px 10px', textAlign: 'right', minWidth: BILLING_MIN_WIDTHS.actions }}>
                      Actions
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {pagedInvoices.map((iv) => {
                    const st = invoiceStatusStyle(iv.effectiveStatus);
                    const hasOut = Number(iv.outstanding_amount || 0) > 0 && iv.effectiveStatus !== 'PAID';
                    return (
                      <tr key={iv.id} style={{ borderBottom: '1px solid var(--spc-view-border, #e2e8f0)' }}>
                        <td style={{ padding: '9px 10px' }}>
                          <div style={{ fontWeight: 800, color: '#0f172a', fontFamily: 'monospace', fontSize: 12 }}>{iv.invoice_id}</div>
                          {iv.active_sim_count ? (
                            <div style={{ fontSize: 10, color: '#475569' }}>{iv.active_sim_count} Active SIMs</div>
                          ) : null}
                        </td>
                        <td style={{ padding: '9px 10px' }}>
                          <div style={{ fontWeight: 700 }}>{iv.billable_id}</div>
                          <div style={{ fontSize: 11, color: '#64748b' }}>{iv.provider_name} · {iv.account_name}</div>
                        </td>
                        <td style={{ padding: '9px 10px', whiteSpace: 'nowrap' }}>
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '2px 9px', borderRadius: 99, fontSize: 11, fontWeight: 700, background: st.bg, color: st.color, border: `1px solid ${st.border}` }}>
                            <span style={{ width: 6, height: 6, borderRadius: '50%', background: st.dot }} />
                            {st.label}
                          </span>
                        </td>
                        <td style={{ padding: '9px 10px', whiteSpace: 'nowrap' }}>{formatISTDate(iv.cycle_start_date)}</td>
                        <td style={{ padding: '9px 10px', whiteSpace: 'nowrap' }}>{formatISTDate(iv.cycle_end_date)}</td>
                        <td style={{ padding: '9px 10px', whiteSpace: 'nowrap' }}>
                          <div style={{ fontWeight: 700 }}>{formatISTDate(iv.due_date)}</div>
                          {hasOut && iv.daysLeft !== null && (
                            <div style={{ fontSize: 10, fontWeight: 700, color: iv.daysLeft < 0 ? '#dc2626' : iv.daysLeft <= 7 ? '#b45309' : '#64748b' }}>
                              {iv.daysLeft < 0 ? `Overdue ${Math.abs(iv.daysLeft)}d` : iv.daysLeft === 0 ? 'Due Today' : `${iv.daysLeft}d left`}
                            </div>
                          )}
                        </td>
                        <td style={{ padding: '9px 10px', textAlign: 'right', fontWeight: 800 }}>{formatINR(iv.bill_amount, 2)}</td>
                        <td style={{ padding: '9px 10px', textAlign: 'right', fontWeight: 800, color: hasOut ? '#dc2626' : '#047857' }}>
                          {formatINR(iv.outstanding_amount, 2)}
                        </td>
                        <td style={{ padding: '9px 10px', fontSize: 11 }}>
                          {iv.payment_history?.length > 0 && <details>
                            <summary style={{ cursor: 'pointer' }}>{iv.payment_history.length} payment entries</summary>
                            {iv.payment_history.map((p, i) => <div key={i} style={{ marginBlock: 6 }}>
                              <strong>{formatINR(p.amount, 2)}</strong> · {p.opening ? 'Opening balance' : p.mode} · {formatISTDate(p.date)} {p.ref}
                              {p.path && <button type="button" onClick={() => openDocument(p.path)}>Receipt</button>}
                            </div>)}
                          </details>}
                          {iv.payment_ref || iv.payment_date ? (
                            <div>
                              <span style={{ fontWeight: 700 }}>{iv.payment_mode || 'Paid'}</span>
                              {iv.payment_ref ? ` · ${iv.payment_ref}` : ''}
                              {iv.payment_date ? <div style={{ fontSize: 10, color: '#64748b' }}>{formatISTDate(iv.payment_date)}</div> : null}
                            </div>
                          ) : (
                            <span style={{ color: '#94a3b8' }}>—</span>
                          )}
                          <div style={{ display: 'flex', gap: 6, marginTop: 3, flexWrap: 'wrap' }}>
                            {iv.invoice_doc_path && (
                              <button type="button" onClick={() => openDocument(iv.invoice_doc_path)} style={{ display: 'inline-flex', alignItems: 'center', gap: 3, fontSize: 10, fontWeight: 700, color: '#2563eb', background: 'none', border: 'none', padding: 0, cursor: 'pointer', textDecoration: 'underline' }}>
                                <ExternalLink size={10} /> Invoice
                              </button>
                            )}
                            {iv.payment_doc_path && (
                              <button type="button" onClick={() => openDocument(iv.payment_doc_path)} style={{ display: 'inline-flex', alignItems: 'center', gap: 3, fontSize: 10, fontWeight: 700, color: '#047857', background: 'none', border: 'none', padding: 0, cursor: 'pointer', textDecoration: 'underline' }}>
                                <ExternalLink size={10} /> Receipt
                              </button>
                            )}
                          </div>
                        </td>
                        <td style={{ padding: '9px 10px', fontSize: 11 }}>
                          <div style={{ fontWeight: 600 }}>{iv.updated_by_name || iv.created_by_name || '—'}</div>
                          <div style={{ fontSize: 10, color: '#64748b' }}>{formatISTDateTime(iv.updated_at || iv.created_at)}</div>
                        </td>
                        <td style={{ padding: '9px 10px', textAlign: 'right', whiteSpace: 'nowrap' }}>
                          {canWrite && hasOut && (
                            <button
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
                              style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '4px 9px', borderRadius: 6, border: '1px solid #047857', background: '#ecfdf5', color: '#047857', fontSize: 11, fontWeight: 700, cursor: 'pointer', marginRight: 5 }}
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
                                style={{ padding: '4px 7px', borderRadius: 6, border: '1px solid #cbd5e1', background: 'transparent', cursor: 'pointer', marginRight: 5 }}
                              >
                                <Edit3 size={12} />
                              </button>
                              <button
                                type="button"
                                title="Archive Invoice"
                                onClick={async () => {
                                  if (typeof window !== 'undefined' && !window.confirm(`Archive invoice ${iv.invoice_id}?`)) return;
                                  const res = await archiveComplianceRecord({ entityType: 'compliance_monthly_invoices', recordId: iv.id, requestedTenantId: tenantId });
                                  if (res.success) {
                                    onToast(`Archived invoice ${iv.invoice_id}.`, 'success');
                                    await onReload();
                                  } else {
                                    onToast(res.error || 'Could not archive invoice.', 'error');
                                  }
                                }}
                                style={{ padding: '4px 7px', borderRadius: 6, border: '1px solid #fecaca', background: '#fef2f2', color: '#b91c1c', cursor: 'pointer' }}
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
            <StandardTablePagination
              currentPage={currentPage}
              totalRecords={totalRecords}
              pageSize={pageSize}
              onPageChange={onPageChange}
              onPageSizeChange={onPageSizeChange}
            />
          </div>
        )}
      </div>

      {/* Add / Edit Billing Account Modal */}
      {accountModal && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.55)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
          <form onSubmit={handleSaveAccount} style={{ background: 'var(--spc-view-surface, #fff)', color: 'var(--spc-view-ink, #0f172a)', borderRadius: 14, width: '100%', maxWidth: 640, maxHeight: '90vh', overflowY: 'auto', padding: 20 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <h3 style={{ margin: 0, fontSize: 16, fontWeight: 800 }}>{accountModal.id ? 'Edit Billing Account' : 'Add Monthly Billing Account'}</h3>
              <button type="button" onClick={() => setAccountModal(null)} style={{ background: 'none', border: 'none', cursor: 'pointer' }}><X size={18} /></button>
            </div>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 10 }}>
              {PROVIDER_PRESETS.map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setAccountModal((prev) => ({ ...prev, provider_name: p, linked_sim_provider: '' }))}
                  style={{ padding: '3px 9px', borderRadius: 99, fontSize: 11, fontWeight: 700, border: accountModal.provider_name === p ? '1px solid #4f46e5' : '1px solid #cbd5e1', background: accountModal.provider_name === p ? '#eef2ff' : 'transparent', color: accountModal.provider_name === p ? '#3730a3' : 'inherit', cursor: 'pointer' }}
                >
                  {p}
                </button>
              ))}
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 10 }}>
              <div>
                <label style={{ fontSize: 11, fontWeight: 700 }}>Account Display Name *</label>
                <input required value={accountModal.account_name} onChange={(e) => setAccountModal((p) => ({ ...p, account_name: e.target.value }))} placeholder="e.g. Airtel Business Mobility" style={inputStyle} />
              </div>
              <div>
                <label style={{ fontSize: 11, fontWeight: 700 }}>Billable ID / Account No *</label>
                <input required value={accountModal.billable_id} onChange={(e) => setAccountModal((p) => ({ ...p, billable_id: e.target.value }))} placeholder="e.g. 1221665183" style={inputStyle} />
              </div>
              <div>
                <label style={{ fontSize: 11, fontWeight: 700 }}>Provider</label>
                <input value={accountModal.provider_name} onChange={(e) => setAccountModal((p) => ({ ...p, provider_name: e.target.value }))} placeholder="Airtel / Vi / Jio" style={inputStyle} />
              </div>
              <div>
                <label style={{ fontSize: 11, fontWeight: 700 }}>Account Type</label>
                <select value={accountModal.account_type} onChange={(e) => setAccountModal((p) => ({ ...p, account_type: e.target.value }))} style={inputStyle}>
                  {ACCOUNT_TYPE_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
              </div>
              <div>
                <label style={{ fontSize: 11, fontWeight: 700 }}>Branch / Plant</label>
                <ComplianceBranch branches={branches} value={accountModal.branch_name}
                  onChange={name => setAccountModal(prev => ({ ...prev, branch_name: name }))} />
              </div>
              <div>
                <label style={{ fontSize: 11, fontWeight: 700 }}>Linked SIM Provider Keyword</label>
                <input value={accountModal.linked_sim_provider || ''} onChange={(e) => setAccountModal((p) => ({ ...p, linked_sim_provider: e.target.value }))} placeholder="e.g. Airtel / Jio / Vi" style={inputStyle} />
              </div>
              <div>
                <label style={{ fontSize: 11, fontWeight: 700 }}>Cycle Start Day (1-31)</label>
                <input type="number" min={1} max={31} value={accountModal.billing_cycle_day} onChange={(e) => setAccountModal((p) => ({ ...p, billing_cycle_day: Number(e.target.value) }))} style={inputStyle} />
              </div>
              <div>
                <label style={{ fontSize: 11, fontWeight: 700 }}>Due Offset Days After End</label>
                <input type="number" min={1} max={60} value={accountModal.due_day_offset} onChange={(e) => setAccountModal((p) => ({ ...p, due_day_offset: Number(e.target.value) }))} style={inputStyle} />
              </div>
              <div>
                <label style={{ fontSize: 11, fontWeight: 700 }}>Expected Budget (₹ / Month)</label>
                <input type="number" min={0} step="0.01" value={accountModal.expected_monthly_budget} onChange={(e) => setAccountModal((p) => ({ ...p, expected_monthly_budget: e.target.value }))} style={inputStyle} />
              </div>
              <div style={{ gridColumn: '1 / -1' }}>
                <EmployeeSearchPicker
                  label="Responsible Owner (Optional)"
                  employees={employees}
                  valueEmail={accountModal.owner_email || ''}
                  onChange={(emp) => setAccountModal((p) => ({ ...p, owner_user_id: emp?.user_id || null, owner_email: emp?.email || '', owner_name: emp?.emp_name || '' }))}
                />
              </div>
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 14 }}>
              <button type="button" onClick={() => setAccountModal(null)} style={{ padding: '8px 14px', borderRadius: 8, border: '1px solid #cbd5e1', background: 'transparent', cursor: 'pointer' }}>Cancel</button>
              <button type="submit" disabled={saving} style={{ padding: '8px 16px', borderRadius: 8, border: 'none', background: '#4f46e5', color: '#fff', fontWeight: 700, cursor: 'pointer' }}>
                {saving ? 'Saving...' : 'Save Account'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Log / Edit Monthly Bill Modal */}
      {invoiceModal && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.55)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
          <form onSubmit={handleSaveInvoice} style={{ background: 'var(--spc-view-surface, #fff)', color: 'var(--spc-view-ink, #0f172a)', borderRadius: 14, width: '100%', maxWidth: 680, maxHeight: '90vh', overflowY: 'auto', padding: 20 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <h3 style={{ margin: 0, fontSize: 16, fontWeight: 800 }}>{invoiceModal.id ? `Edit Bill — ${invoiceModal.invoice_id}` : 'Log New Monthly Bill'}</h3>
              <button type="button" onClick={() => setInvoiceModal(null)} style={{ background: 'none', border: 'none', cursor: 'pointer' }}><X size={18} /></button>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 10 }}>
              <div>
                <label style={{ fontSize: 11, fontWeight: 700 }}>Billing Account *</label>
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
                  style={inputStyle}
                >
                  <option value="">-- Select Account --</option>
                  {billingAccounts.map((a) => <option key={a.id} value={a.id}>{a.account_name} ({a.billable_id})</option>)}
                </select>
              </div>
              <div>
                <label style={{ fontSize: 11, fontWeight: 700 }}>Invoice ID *</label>
                <input required value={invoiceModal.invoice_id} onChange={(e) => setInvoiceModal((p) => ({ ...p, invoice_id: e.target.value }))} placeholder="e.g. MF27031005384399" style={inputStyle} />
              </div>
              <div>
                <label style={{ fontSize: 11, fontWeight: 700 }}>Billable ID</label>
                <input value={invoiceModal.billable_id} onChange={(e) => setInvoiceModal((p) => ({ ...p, billable_id: e.target.value }))} style={inputStyle} />
              </div>
              <div>
                <label style={{ fontSize: 11, fontWeight: 700 }}>Cycle Start Date (IST)</label>
                <input type="date" value={invoiceModal.cycle_start_date || ''} onChange={(e) => setInvoiceModal((p) => ({ ...p, cycle_start_date: e.target.value }))} style={inputStyle} />
              </div>
              <div>
                <label style={{ fontSize: 11, fontWeight: 700 }}>Cycle End Date (IST)</label>
                <input type="date" value={invoiceModal.cycle_end_date || ''} onChange={(e) => setInvoiceModal((p) => ({ ...p, cycle_end_date: e.target.value }))} style={inputStyle} />
              </div>
              <div>
                <label style={{ fontSize: 11, fontWeight: 700 }}>Due Date (IST)</label>
                <input type="date" value={invoiceModal.due_date || ''} onChange={(e) => setInvoiceModal((p) => ({ ...p, due_date: e.target.value }))} style={inputStyle} />
              </div>
              <div>
                <label style={{ fontSize: 11, fontWeight: 700 }}>Bill Amount (₹) *</label>
                <input type="number" min={0} step="0.01" required value={invoiceModal.bill_amount} onChange={(e) => setInvoiceModal((p) => ({ ...p, bill_amount: e.target.value }))} style={inputStyle} />
              </div>
              <div>
                <label style={{ fontSize: 11, fontWeight: 700 }}>Paid Amount (₹)</label>
                <input type="number" min={0} step="0.01" readOnly={Boolean(invoiceModal.id)} max={invoiceModal.bill_amount} value={invoiceModal.paid_amount} onChange={(e) => setInvoiceModal((p) => ({ ...p, paid_amount: e.target.value }))} style={inputStyle} />
              </div>
              <div>
                <label style={{ fontSize: 11, fontWeight: 700 }}>Active SIMs (Snapshot)</label>
                <input type="number" min={0} value={invoiceModal.active_sim_count ?? ''} onChange={(e) => setInvoiceModal((p) => ({ ...p, active_sim_count: e.target.value }))} placeholder="Auto from pool" style={inputStyle} />
              </div>
              <div style={{ gridColumn: '1 / -1', display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '8px 12px', borderRadius: 8, background: '#f8fafc', border: '1px solid #e2e8f0' }}>
                <span style={{ fontSize: 12 }}>
                  Invoice PDF: <strong>{invoiceModal.invoice_doc_name || 'Not uploaded'}</strong>
                </span>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '5px 11px', borderRadius: 7, border: '1px solid #cbd5e1', background: '#fff', fontSize: 11, fontWeight: 700, cursor: 'pointer' }}>
                  <Upload size={12} /> {uploading ? 'Uploading...' : 'Upload Invoice PDF'}
                  <input type="file" accept=".pdf,image/*" hidden onChange={(e) => handleUploadFile(e, 'invoice', 'invoice_doc')} />
                </label>
              </div>
              <div style={{ gridColumn: '1 / -1' }}>
                <label style={{ fontSize: 11, fontWeight: 700 }}>Remarks / Plan Changes</label>
                <textarea rows={2} value={invoiceModal.remarks || ''} onChange={(e) => setInvoiceModal((p) => ({ ...p, remarks: e.target.value }))} style={inputStyle} />
              </div>
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 14 }}>
              <button type="button" onClick={() => setInvoiceModal(null)} style={{ padding: '8px 14px', borderRadius: 8, border: '1px solid #cbd5e1', background: 'transparent', cursor: 'pointer' }}>Cancel</button>
              <button type="submit" disabled={saving || uploading} style={{ padding: '8px 16px', borderRadius: 8, border: 'none', background: '#0f766e', color: '#fff', fontWeight: 700, cursor: 'pointer' }}>
                {saving ? 'Saving...' : 'Save Monthly Bill'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Linked Corporate SIMs Drill-Down Modal */}
      {simDrillAccount && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.55)', zIndex: 1020, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
          <div style={{ background: 'var(--spc-view-surface, #fff)', color: 'var(--spc-view-ink, #0f172a)', borderRadius: 14, width: '100%', maxWidth: 680, maxHeight: '85vh', overflowY: 'auto', padding: 20 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
              <div>
                <h3 style={{ margin: 0, fontSize: 16, fontWeight: 800 }}>
                  Corporate SIMs — {simDrillAccount.account_name}
                </h3>
                <div style={{ fontSize: 11, color: '#64748b' }}>
                   {simDrillAccount.unlinked ? 'Set Billable ID in Company Assets → Custom Fields to link these SIMs.' :
                    `${simDrillAccount.provider_name} · Billable ID ${simDrillAccount.billable_id}`}
                </div>
              </div>
              <button type="button" onClick={() => setSimDrillAccount(null)} style={{ background: 'none', border: 'none', cursor: 'pointer' }}><X size={18} /></button>
            </div>
            {(() => {
              const matchedSims = simDrillAccount.unlinked ? simIndex.unlinked : simIndex.groups.get(simDrillAccount.id) || [];
              if (!matchedSims.length) return <p>No linked SIMs. Check the operator or set the Billable ID on the asset.</p>;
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
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.55)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
          <form onSubmit={handleConfirmPayment} style={{ background: 'var(--spc-view-surface, #fff)', color: 'var(--spc-view-ink, #0f172a)', borderRadius: 14, width: '100%', maxWidth: 480, padding: 20 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
              <h3 style={{ margin: 0, fontSize: 16, fontWeight: 800 }}>Pay / Record Bill Payment</h3>
              <button type="button" onClick={() => setPayModal(null)} style={{ background: 'none', border: 'none', cursor: 'pointer' }}><X size={18} /></button>
            </div>
            <div style={{ padding: '8px 12px', borderRadius: 8, background: '#f0fdfa', border: '1px solid #99f6e4', fontSize: 12, marginBottom: 12 }}>
              <strong>{payModal.invoice.invoice_id}</strong> ({payModal.invoice.provider_name} · {payModal.invoice.billable_id})
              <div style={{ marginTop: 2 }}>Outstanding: <strong style={{ color: '#dc2626' }}>{formatINR(payModal.invoice.outstanding_amount, 2)}</strong></div>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                <div>
                  <label style={{ fontSize: 11, fontWeight: 700 }}>Paid Amount Now (₹) *</label>
                  <input type="number" min={0.01} max={payModal.invoice.outstanding_amount} step="0.01" required value={payModal.paidAmountNow} onChange={(e) => setPayModal((p) => ({ ...p, paidAmountNow: e.target.value }))} style={inputStyle} />
                </div>
                <div>
                  <label style={{ fontSize: 11, fontWeight: 700 }}>Payment Date (IST) *</label>
                  <input type="date" required value={payModal.payment_date} onChange={(e) => setPayModal((p) => ({ ...p, payment_date: e.target.value }))} style={inputStyle} />
                </div>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                <div>
                  <label style={{ fontSize: 11, fontWeight: 700 }}>Payment Mode</label>
                  <select value={payModal.payment_mode} onChange={(e) => setPayModal((p) => ({ ...p, payment_mode: e.target.value }))} style={inputStyle}>
                    {PAYMENT_MODES.map((m) => <option key={m} value={m}>{m}</option>)}
                  </select>
                </div>
                <div>
                  <label style={{ fontSize: 11, fontWeight: 700 }}>UTR / Txn Reference</label>
                  <input value={payModal.payment_ref} onChange={(e) => setPayModal((p) => ({ ...p, payment_ref: e.target.value }))} placeholder="NEFT / UTR / Txn ID" style={inputStyle} />
                </div>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '8px 10px', borderRadius: 8, background: '#f8fafc', border: '1px solid #e2e8f0' }}>
                <span style={{ fontSize: 12 }}>Receipt: <strong>{payModal.payment_doc_name || 'Optional'}</strong></span>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '5px 10px', borderRadius: 7, border: '1px solid #cbd5e1', background: '#fff', fontSize: 11, fontWeight: 700, cursor: 'pointer' }}>
                  <Upload size={12} /> {uploading ? 'Uploading...' : 'Upload Receipt'}
                  <input type="file" accept=".pdf,image/*" hidden onChange={(e) => handleUploadFile(e, 'pay', 'payment_doc')} />
                </label>
              </div>
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 14 }}>
              <button type="button" onClick={() => setPayModal(null)} style={{ padding: '8px 14px', borderRadius: 8, border: '1px solid #cbd5e1', background: 'transparent', cursor: 'pointer' }}>Cancel</button>
              <button type="submit" disabled={saving || uploading} style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '8px 16px', borderRadius: 8, border: 'none', background: '#047857', color: '#fff', fontWeight: 700, cursor: 'pointer' }}>
                <CheckCircle2 size={14} /> {saving ? 'Saving...' : 'Confirm Payment'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
