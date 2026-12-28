'use client';

import { SettingsGrid } from './Integrations/IntegrationTable';
import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  CreditCard,
  Calendar,
  Clock,
  RefreshCw,
  Receipt,
  Printer,
  X,
  Search,
  CheckCircle2,
  AlertTriangle,
  ShieldCheck,
  Users,
  Phone,
  Mail,
  UserPlus,
  Building2,
  Infinity as InfinityIcon
} from 'lucide-react';
import { getOwnTenantBillingSummary, cancelPendingSaasProforma, requestOwnRenewalProforma } from '@/app/actions/saasSubscription';
import { saasInvoiceTotals, resolveSaasInvoicePeriodAndDiscount, DEFAULT_SAAS_SELLER_PROFILE, normalizeSaasSellerProfile } from '@/lib/saasBilling';
import CashfreeCheckoutButton from '@/components/SaaS/CashfreeCheckoutButton';
import TenantSubscriptionCenter from '@/components/SaaS/TenantSubscriptionCenter';
import StandardTablePagination from '@/components/common/StandardTablePagination';
import MobileTableView, { TableViewToggle, useTableViewPreference } from '@/components/common/MobileTableView';
import { useTableColumnResize, ColumnResizer } from '@/utils/tableColumnResize';

const DEFAULT_BILLING_COL_WIDTHS = {
  invoice_no: 145,
  date_ist: 130,
  period: 155,
  description: 260,
  base_amt: 115,
  gst_amt: 105,
  total_amt: 120,
  payment_ref: 165,
  status: 110,
  action: 120
};

const MIN_BILLING_COL_WIDTHS = {
  invoice_no: 110,
  date_ist: 110,
  period: 120,
  description: 160,
  base_amt: 90,
  gst_amt: 85,
  total_amt: 95,
  payment_ref: 120,
  status: 90,
  action: 100
};

function formatISTDate(value) {
  if (!value) return 'N/A';
  try {
    return new Date(value).toLocaleDateString('en-IN', {
      timeZone: 'Asia/Kolkata',
      day: '2-digit',
      month: 'short',
      year: 'numeric'
    });
  } catch {
    return 'N/A';
  }
}

function formatISTDateTime(value) {
  if (!value) return 'N/A';
  try {
    return new Date(value).toLocaleString('en-IN', {
      timeZone: 'Asia/Kolkata',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true
    });
  } catch {
    return 'N/A';
  }
}

/**
 * TenantBillingConfig
 * Read-only subscription period, expiry countdown, quotas, and billing history for Tenant Admins inside Settings.
 */
export default function TenantBillingConfig(props) {
  const invoices = <BillingHistory {...props} />;
  if (props.isMasterAdmin || !props.tenantId) return invoices;
  return <TenantSubscriptionCenter key={props.tenantId} tenantId={props.tenantId}>{invoices}</TenantSubscriptionCenter>;
}

function BillingHistory({ tenantId = null, userCompany = '', isMasterAdmin = false }) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [tenantInfo, setTenantInfo] = useState(null);
  const [subscription, setSubscription] = useState(null);
  const [invoices, setInvoices] = useState([]);
  const [sellerProfile, setSellerProfile] = useState(DEFAULT_SAAS_SELLER_PROFILE);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('ACTIVE');
  const [currentPage, setCurrentPage] = useState(1);
  const [selectedInvoice, setSelectedInvoice] = useState(null);
  const [selectedModuleUsage, setSelectedModuleUsage] = useState(null);
  const [moduleUserSearch, setModuleUserSearch] = useState('');
  const [moduleRoleFilter, setModuleRoleFilter] = useState('ALL');
  const [cancellingInv, setCancellingInv] = useState(null);
  const [selectedCycleMonths, setSelectedCycleMonths] = useState(12);
  const [generatingRenewalPi, setGeneratingRenewalPi] = useState(false);
  const [cfVerifyBanner, setCfVerifyBanner] = useState(null);
  const [tableView, setTableView] = useTableViewPreference('settings_tenant_billing_view');
  const [assignedView, setAssignedView] = useTableViewPreference('settings_tenant_assigned_users');

  const [pageSize, setPageSize] = useState(() => {
    if (typeof window !== 'undefined') {
      try {
        const settings = JSON.parse(localStorage.getItem('crmPageNavSettings') || '{}');
        if (settings.defaultPageSize) {
          if (settings.defaultPageSize === 'All') return 100000;
          return parseInt(settings.defaultPageSize, 10) || 15;
        }
      } catch { /* ignore */ }
    }
    return 15;
  });

  const {
    colWidths,
    resizingCol,
    handleResizeStart,
    resetColWidth,
    getTotalTableWidth
  } = useTableColumnResize(
    'settings_tenant_billing_cols_v1',
    DEFAULT_BILLING_COL_WIDTHS,
    MIN_BILLING_COL_WIDTHS
  );

  const loadBilling = useCallback(async ({ showSpinner = true } = {}) => {
    if (showSpinner) {
      setLoading(true);
      setError('');
    }
    try {
      const res = await getOwnTenantBillingSummary(tenantId);
      if (!res?.success) {
        throw new Error(res?.error || 'Could not load subscription & billing details.');
      }
      setTenantInfo(res.tenant);
      setSubscription(res.subscription);
      setInvoices(Array.isArray(res.invoices) ? res.invoices : []);
      if (res.seller_profile) setSellerProfile(normalizeSaasSellerProfile(res.seller_profile));
      setError('');
    } catch (err) {
      setError(err.message || 'Unable to load billing summary.');
    } finally {
      setLoading(false);
    }
  }, [tenantId]);

  useEffect(() => {
    let active = true;
    getOwnTenantBillingSummary(tenantId)
      .then(res => {
        if (!active) return;
        if (!res?.success) {
          throw new Error(res?.error || 'Could not load subscription & billing details.');
        }
        setTenantInfo(res.tenant);
        setSubscription(res.subscription);
        setInvoices(Array.isArray(res.invoices) ? res.invoices : []);
        if (res.seller_profile) setSellerProfile(normalizeSaasSellerProfile(res.seller_profile));
        setError('');
      })
      .catch(err => {
        if (!active) return;
        setError(err.message || 'Unable to load billing summary.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [tenantId]);

  useEffect(() => {
    const handleBillingUpdated = () => {
      loadBilling({ showSpinner: false });
    };
    const openPendingRenewal = () => {
      try { sessionStorage.removeItem('open_saas_renewal_modal'); } catch { /* ignore */ }
      const pendingRenewal = invoices.find(inv =>
        String(inv.status || '').toUpperCase() === 'PENDING' &&
        (inv.category === 'RENEWAL_PROFORMA' || inv.operation === 'RENEWAL_PROFORMA')
      );
      if (pendingRenewal) {
        setSelectedInvoice(pendingRenewal);
      }
    };
    window.addEventListener('saas-billing-updated', handleBillingUpdated);
    window.addEventListener('open-renewal-proforma-modal', openPendingRenewal);
    return () => {
      window.removeEventListener('saas-billing-updated', handleBillingUpdated);
      window.removeEventListener('open-renewal-proforma-modal', openPendingRenewal);
    };
  }, [loadBilling, invoices]);

  useEffect(() => {
    if (loading || !invoices.length) return;
    let shouldOpen = false;
    try {
      shouldOpen = sessionStorage.getItem('open_saas_renewal_modal') === '1';
      if (shouldOpen) sessionStorage.removeItem('open_saas_renewal_modal');
    } catch { /* ignore */ }
    if (!shouldOpen) return;
    const pendingRenewal = invoices.find(inv =>
      String(inv.status || '').toUpperCase() === 'PENDING' &&
      (inv.category === 'RENEWAL_PROFORMA' || inv.operation === 'RENEWAL_PROFORMA')
    );
    if (pendingRenewal) {
      const t = setTimeout(() => setSelectedInvoice(pendingRenewal), 0);
      return () => clearTimeout(t);
    }
  }, [loading, invoices]);

  const filteredInvoices = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return invoices.filter(inv => {
      const st = String(inv.status || '').toUpperCase();
      const isVoidOrCancelled = st === 'VOID' || st === 'CANCELLED';
      if (statusFilter === 'ACTIVE' && isVoidOrCancelled) return false;
      if (statusFilter === 'PAID' && st !== 'PAID') return false;
      if (statusFilter === 'PENDING' && st !== 'PENDING') return false;
      if (statusFilter === 'VOID' && !isVoidOrCancelled) return false;
      if (!q) return true;
      return (
        String(inv.invoice_number || '').toLowerCase().includes(q) ||
        String(inv.description || '').toLowerCase().includes(q) ||
        String(inv.transaction_id || '').toLowerCase().includes(q) ||
        String(inv.payment_mode || '').toLowerCase().includes(q)
      );
    });
  }, [invoices, searchQuery, statusFilter]);

  // Handle Cashfree return_url callback (`?cf_order_id=...`)
  useEffect(() => {
    if (typeof window === 'undefined' || !tenantId) return;
    const params = new URLSearchParams(window.location.search);
    const cfOrderId = params.get('cf_order_id');
    if (!cfOrderId) return;
    let active = true;
    setCfVerifyBanner({ tone: 'info', text: `Verifying Cashfree payment (${cfOrderId})...` });
    fetch('/api/payments/cashfree/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ orderId: cfOrderId, tenantId }),
    })
      .then(r => r.json().catch(() => ({})))
      .then(data => {
        if (!active) return;
        if (data?.status === 'PAID') {
          setCfVerifyBanner({
            tone: 'success',
            text: `Payment confirmed! Tax Invoice ${data.paidInvoiceNumber || ''} generated and subscription activated.`,
          });
          loadBilling({ showSpinner: false });
          window.dispatchEvent(new CustomEvent('saas-billing-updated'));
          setTimeout(() => { window.location.reload(); }, 1500);
        } else if (data?.status === 'NEEDS_MANUAL_REVIEW') {
          setCfVerifyBanner({ tone: 'warn', text: data.error || 'Payment received, pending Master Admin reconciliation.' });
        } else {
          setCfVerifyBanner({ tone: 'warn', text: data?.message || data?.error || 'Payment awaiting confirmation.' });
        }
        params.delete('cf_order_id');
        const nextUrl = `${window.location.pathname}${params.toString() ? `?${params.toString()}` : ''}`;
        window.history.replaceState(null, '', nextUrl);
      })
      .catch(err => {
        if (active) setCfVerifyBanner({ tone: 'error', text: err?.message || 'Unable to verify Cashfree return status.' });
      });
    return () => { active = false; };
  }, [tenantId, loadBilling]);

  const handlePrepareCycleRenewal = async (monthsVal) => {
    if (!tenantId || generatingRenewalPi) return;
    setGeneratingRenewalPi(true);
    setError('');
    try {
      const res = await requestOwnRenewalProforma(tenantId, monthsVal);
      if (!res?.success) throw new Error(res?.error || 'Could not generate renewal quote.');
      await loadBilling({ showSpinner: false });
      if (res.invoice) {
        setSelectedInvoice(res.invoice);
      }
      window.dispatchEvent(new CustomEvent('saas-billing-updated'));
    } catch (err) {
      setError(err?.message || 'Unable to prepare renewal proforma.');
    } finally {
      setGeneratingRenewalPi(false);
    }
  };

  const handleCancelProforma = async (invNo) => {
    if (!invNo || cancellingInv) return;
    setCancellingInv(invNo);
    setError('');
    try {
      const res = await cancelPendingSaasProforma(tenantId, invNo, 'Cancelled by Workspace Admin');
      if (!res?.success) throw new Error(res?.error || 'Could not cancel proforma.');
      await loadBilling({ showSpinner: false });
      window.dispatchEvent(new CustomEvent('saas-billing-updated'));
    } catch (err) {
      setError(err.message || 'Could not cancel proforma.');
    } finally {
      setCancellingInv(null);
    }
  };

  const handlePrintInvoice = (inv) => {
    if (!inv || typeof window === 'undefined') return;
    const esc = (v) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const totals = saasInvoiceTotals(inv.amount, inv.gst_type || 'IGST', inv);
    const invMeta = resolveSaasInvoicePeriodAndDiscount(inv, subscription);
    const items = Array.isArray(inv.line_items) ? inv.line_items : [];
    const statusUpper = String(inv.status || '').toUpperCase();
    const isPaid = statusUpper === 'PAID';
    const docLabel = isPaid ? 'TAX INVOICE / PAYMENT RECEIPT' : 'PROFORMA INVOICE';
    const rowsHtml = items.length > 0
      ? items.map((li, idx) => `
          <tr style="background:${idx % 2 === 1 ? '#f8fafc' : '#ffffff'};">
            <td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;">
              <div style="font-weight:700;color:#0f172a;">${esc(li.display_name || li.module_key)}</div>
              <div style="font-size:11px;color:#64748b;margin-top:2px;">
                ${li.days_remaining
                  ? `${esc(li.days_remaining)}/30 days prorated`
                  : `${esc(li.months || 12)} mo${li.discount_percent ? ` (-${esc(li.discount_percent)}% disc)` : ''}`}
              </div>
            </td>
            <td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;text-align:center;font-weight:700;color:#2563eb;">${esc(li.seats)}</td>
            <td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;text-align:right;">&#8377;${Number(li.rate_per_user || 0).toLocaleString('en-IN')}</td>
            <td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;text-align:right;font-weight:700;">&#8377;${Number(li.net_amount || 0).toLocaleString('en-IN')}</td>
          </tr>`).join('')
      : `<tr>
          <td colspan="3" style="padding:10px;border-bottom:1px solid #e2e8f0;font-weight:600;">${esc(inv.description || inv.category)}</td>
          <td style="padding:10px;border-bottom:1px solid #e2e8f0;text-align:right;font-weight:700;">&#8377;${Number(totals.amount ?? inv.amount ?? 0).toLocaleString('en-IN')}</td>
        </tr>`;

    const html = `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${esc(inv.invoice_number)} — ${esc(docLabel)}</title>
  <style>
    @page { size: A4 portrait; margin: 12mm; }
    * { box-sizing: border-box; }
    body { margin: 0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: #111827; background: #fff; font-size: 12.5px; line-height: 1.45; }
    .sheet { width: 100%; max-width: 780px; margin: 0 auto; }
    .hdr { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #2563eb; padding-bottom: 12px; margin-bottom: 14px; }
    .cards { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-bottom: 14px; }
    .card { background: #f9fafb; border: 1px solid #e5e7eb; border-radius: 8px; padding: 10px 12px; }
    table { width: 100%; border-collapse: collapse; border: 1px solid #e5e7eb; }
    thead { display: table-header-group; }
    tr { page-break-inside: avoid; break-inside: avoid; }
    th { background: #f1f5f9; padding: 8px 10px; font-size: 11px; text-transform: uppercase; letter-spacing: 0.03em; color: #475569; border-bottom: 1px solid #cbd5e1; }
    .footer-grid { display: grid; grid-template-columns: 1.1fr 0.9fr; gap: 12px; margin-top: 14px; page-break-inside: avoid; break-inside: avoid; }
  </style>
</head>
<body>
  <div class="sheet">
    <div class="hdr">
      <div>
        <div style="font-size:18px;font-weight:800;color:#1e1b4b;">${esc(sellerProfile.company_name)}</div>
        <div style="font-size:11px;color:#64748b;">${esc(sellerProfile.tagline)}</div>
        ${(sellerProfile.cin_pan || sellerProfile.gstin) ? `<div style="font-size:11px;color:#475569;">${[sellerProfile.cin_pan ? `CIN/PAN: ${esc(sellerProfile.cin_pan)}` : '', sellerProfile.gstin ? `GSTIN: ${esc(sellerProfile.gstin)}` : ''].filter(Boolean).join(' | ')}</div>` : ''}
        ${sellerProfile.address ? `<div style="font-size:11px;color:#475569;">${esc(sellerProfile.address)}</div>` : ''}
        ${(sellerProfile.support_email || sellerProfile.support_phone) ? `<div style="font-size:11px;color:#475569;">${[sellerProfile.support_email ? esc(sellerProfile.support_email) : '', sellerProfile.support_phone ? esc(sellerProfile.support_phone) : ''].filter(Boolean).join(' • ')}</div>` : ''}
      </div>
      <div style="text-align:right;">
        <span style="display:inline-block;padding:4px 10px;border-radius:6px;font-size:11px;font-weight:800;background:${isPaid ? '#d1fae5' : '#fef3c7'};color:${isPaid ? '#065f46' : '#92400e'};border:1px solid ${isPaid ? '#6ee7b7' : '#fde68a'};">${esc(docLabel)}</span>
        <div style="font-size:14px;font-weight:800;margin-top:6px;">#${esc(inv.invoice_number)}</div>
        <div style="font-size:11px;color:#64748b;">Issued: ${esc(formatISTDateTime(inv.created_at))} IST</div>
      </div>
    </div>

    <div class="cards">
      <div class="card">
        <div style="font-size:10px;font-weight:700;color:#6b7280;text-transform:uppercase;margin-bottom:4px;">Billed To</div>
        <div style="font-weight:700;font-size:13px;">${esc(tenantInfo?.name || userCompany)}</div>
        <div style="font-family:monospace;color:#3730a3;font-size:11.5px;">Code: ${esc(tenantInfo?.tenant_code)}</div>
        ${tenantInfo?.gstin ? `<div style="font-size:11.5px;">GSTIN: ${esc(tenantInfo.gstin)}</div>` : ''}
      </div>
      <div class="card">
        <div style="font-size:10px;font-weight:700;color:#6b7280;text-transform:uppercase;margin-bottom:4px;">Subscription &amp; Payment</div>
        <div>Plan: <strong>${esc(subscription?.plan_name)}</strong></div>
        <div>Subscription Start: <strong>${esc(invMeta.startDate ? formatISTDate(invMeta.startDate) : '—')}</strong></div>
        <div>Subscription End: <strong>${esc(invMeta.endDate ? formatISTDate(invMeta.endDate) : '—')}</strong></div>
        <div>Status: <strong>${esc(statusUpper)}</strong> • Mode: <strong>${esc(inv.payment_mode || '—')}</strong></div>
        ${inv.transaction_id ? `<div>Ref: <strong>${esc(inv.transaction_id)}</strong></div>` : ''}
      </div>
    </div>

    <div style="background:#f8fafc;border:1px solid #e5e7eb;border-bottom:none;border-radius:8px 8px 0 0;padding:8px 10px;">
      <div style="font-weight:700;color:#0f172a;">${esc(inv.description || inv.category)}</div>
      ${inv.pricing_basis ? `<div style="font-size:11px;font-weight:600;color:#4338ca;margin-top:2px;">Basis: ${esc(inv.pricing_basis)}</div>` : ''}
    </div>

    <table>
      <thead>
        <tr>
          <th style="text-align:left;">Module / Item</th>
          <th style="text-align:center;width:70px;">Users</th>
          <th style="text-align:right;width:100px;">Rate/u/mo</th>
          <th style="text-align:right;width:120px;">Amount</th>
        </tr>
      </thead>
      <tbody>${rowsHtml}</tbody>
    </table>

    <div class="footer-grid">
      <div class="card" style="font-size:11.5px;">
        <div style="font-weight:700;color:#374151;margin-bottom:4px;">BANK TRANSFER / UPI DETAILS:</div>
        ${(sellerProfile.account_name || sellerProfile.bank_name || sellerProfile.account_number || sellerProfile.ifsc_code || sellerProfile.upi_vpa) ? `
          ${sellerProfile.account_name ? `<div>Account Name: <strong>${esc(sellerProfile.account_name)}</strong></div>` : ''}
          ${sellerProfile.bank_name ? `<div>Bank Name: <strong>${esc(sellerProfile.bank_name)}</strong></div>` : ''}
          ${(sellerProfile.account_number || sellerProfile.ifsc_code) ? `<div>${sellerProfile.account_number ? `Account No: <strong>${esc(sellerProfile.account_number)}</strong>` : ''}${sellerProfile.account_number && sellerProfile.ifsc_code ? ' • ' : ''}${sellerProfile.ifsc_code ? `IFSC: <strong>${esc(sellerProfile.ifsc_code)}</strong>` : ''}</div>` : ''}
          ${sellerProfile.upi_vpa ? `<div>UPI VPA: <strong>${esc(sellerProfile.upi_vpa)}</strong></div>` : ''}
        ` : `<div style="color:#64748b;">Bank / UPI details not configured yet. Contact ${esc(sellerProfile.company_name)} Admin for payment instructions.</div>`}
      </div>
      <div class="card" style="background:#fff;">
        <div style="display:flex;justify-content:space-between;padding:3px 0;color:#4b5563;">
          <span>Gross Price (List Total)</span>
          <span>&#8377;${Number(invMeta.grossAmount ?? totals.amount ?? inv.amount ?? 0).toLocaleString('en-IN')}</span>
        </div>
        <div style="display:flex;justify-content:space-between;padding:3px 0;color:${invMeta.discountAmount > 0 ? '#059669' : '#64748b'};font-weight:${invMeta.discountAmount > 0 ? '700' : '500'};">
          <span>Discount (${esc(invMeta.discountPercent || 0)}%)</span>
          <span>- &#8377;${Number(invMeta.discountAmount || 0).toLocaleString('en-IN')}</span>
        </div>
        <div style="display:flex;justify-content:space-between;padding:3px 0;border-top:1px dashed #e5e7eb;margin-top:2px;padding-top:4px;">
          <span>Taxable Base Amount</span>
          <strong>&#8377;${Number(totals.amount ?? inv.amount ?? 0).toLocaleString('en-IN')}</strong>
        </div>
        <div style="display:flex;justify-content:space-between;padding:3px 0;color:#64748b;">
          <span>GST (${esc(inv.gst_type || 'IGST')})</span>
          <span>&#8377;${Number(totals.tax_amount ?? 0).toLocaleString('en-IN')}</span>
        </div>
        <div style="display:flex;justify-content:space-between;padding:6px 0 0;margin-top:6px;border-top:2px solid #111827;font-size:14px;font-weight:800;color:#1e3a8a;">
          <span>Total Payable</span>
          <span>&#8377;${Number(totals.total_payable ?? inv.amount ?? 0).toLocaleString('en-IN')}</span>
        </div>
      </div>
    </div>
  </div>
</body>
</html>`;

    const printWin = window.open('', '_blank', 'width=920,height=1050');
    if (printWin) {
      printWin.document.open();
      printWin.document.write(html);
      printWin.document.close();
      printWin.focus();
      setTimeout(() => {
        try { printWin.print(); } catch { /* ignore */ }
      }, 250);
    } else {
      window.print();
    }
  };

  const paginatedInvoices = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return filteredInvoices.slice(start, start + pageSize);
  }, [filteredInvoices, currentPage, pageSize]);

  const statusMeta = useMemo(() => {
    if (subscription?.never_expires || subscription?.is_master_hq || isMasterAdmin) {
      return { label: 'ACTIVE • MASTER HQ', cls: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30' };
    }
    if (subscription?.is_expired || subscription?.status === 'EXPIRED') {
      return { label: 'EXPIRED', cls: 'bg-red-500/15 text-red-700 dark:text-red-300 border-red-500/30' };
    }
    if (subscription?.is_expiring_soon || subscription?.status === 'EXPIRING_SOON') {
      return { label: 'EXPIRING SOON', cls: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30' };
    }
    if (subscription?.status === 'TRIAL') {
      return { label: 'TRIAL', cls: 'bg-blue-500/15 text-blue-700 dark:text-blue-300 border-blue-500/30' };
    }
    return { label: subscription?.status || 'ACTIVE', cls: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30' };
  }, [subscription, isMasterAdmin]);

  if (loading) {
    return (
      <div className="p-6 md:p-10 text-center text-muted">
        <RefreshCw size={26} className="animate-spin mb-2.5 opacity-70 mx-auto" />
        <div className="text-sm font-medium">Loading plan period &amp; billing history...</div>
      </div>
    );
  }

  return (
    <div data-settings-page="" className="min-w-0 w-full flex flex-col gap-3.5 md:gap-5 p-0">
      {/* Header Row */}
      <div data-panel-toolbar="" className="flex justify-between items-center flex-wrap gap-3">
        <div>
          <div className="flex items-center gap-2.5 flex-wrap">
            <h2 className="m-0 text-base md:text-xl font-bold text-ink flex items-center gap-2">
              <CreditCard size={20} className="text-blue-600 dark:text-blue-400" />
              Plan, Validity &amp; Billing History
            </h2>
            {tenantInfo?.tenant_code && (
              <span className="text-xs font-bold font-mono bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border border-solid border-indigo-500/30 px-2 py-0.5 rounded-md">
                {tenantInfo.tenant_code}
              </span>
            )}
            <span className={`text-[0.72rem] font-bold border border-solid px-2.5 py-0.5 rounded-full ${statusMeta.cls}`}>
              {statusMeta.label}
            </span>
          </div>
          <p className="hidden md:block mt-1 mb-0 text-[0.84rem] text-muted">
            Workspace: <strong className="text-ink">{tenantInfo?.name || userCompany || 'Organization'}</strong> • Active subscription period, expiry countdown (IST), quotas &amp; GST invoices
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {!subscription?.never_expires && !isMasterAdmin && (
            <button
              className="crm-saas-btn-primary border-0 inline-flex items-center gap-1.5 px-3.5 py-2 text-[0.82rem] font-semibold cursor-pointer"
              type="button"
              onClick={() => window.dispatchEvent(new CustomEvent('open-addon-modal'))}
            >
              <UserPlus size={15} /> Request Seats / Add-ons
            </button>
          )}
          <button
            type="button"
            onClick={loadBilling}
            className="crm-saas-btn-secondary border border-solid border-line-strong inline-flex items-center gap-1.5 px-3.5 py-2 text-[0.82rem] font-semibold cursor-pointer"
          >
            <RefreshCw size={14} /> Refresh
          </button>
        </div>
      </div>

      {cfVerifyBanner && (
        <div
          data-panel-toolbar=""
          className={`px-4 py-3.5 rounded-xl border border-solid text-[0.85rem] font-semibold flex items-center justify-between gap-2 ${
            cfVerifyBanner.tone === 'success'
              ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
              : cfVerifyBanner.tone === 'error'
                ? 'bg-red-500/15 border-red-500/30 text-red-700 dark:text-red-300'
                : cfVerifyBanner.tone === 'warn'
                  ? 'bg-amber-500/15 border-amber-500/30 text-amber-700 dark:text-amber-300'
                  : 'bg-blue-500/15 border-blue-500/30 text-blue-700 dark:text-blue-300'
          }`}
        >
          <span className="inline-flex items-center gap-2">
            {cfVerifyBanner.tone === 'success' ? <CheckCircle2 size={16} /> : <AlertTriangle size={16} />}
            {cfVerifyBanner.text}
          </span>
          <button
            type="button"
            onClick={() => setCfVerifyBanner(null)}
            className="bg-transparent border-0 cursor-pointer text-current p-0.5 flex items-center"
          >
            <X size={15} />
          </button>
        </div>
      )}

      {error && (
        <div className="px-4 py-3.5 rounded-xl bg-red-500/15 border border-solid border-red-500/30 text-red-700 dark:text-red-300 text-[0.85rem] flex items-center gap-2">
          <AlertTriangle size={16} className="shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* KPI Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 md:gap-3.5">
        <div className="crm-saas-card p-2.5 md:p-4">
          <div className="text-[0.72rem] font-bold uppercase text-muted flex items-center gap-1.5">
            <ShieldCheck size={14} className="text-blue-600 dark:text-blue-400" /> Current Plan &amp; Cycle
          </div>
          <div className="text-[0.95rem] md:text-[1.1rem] font-extrabold text-ink mt-1 md:mt-1.5">
            {subscription?.plan_name || 'Standard Plan'}
          </div>
          <div className="text-[0.72rem] md:text-[0.78rem] text-muted mt-1">
            Billing Cycle: <strong className="text-ink">{subscription?.billing_cycle || 'YEARLY'}</strong>
          </div>
        </div>

        <div className="crm-saas-card p-2.5 md:p-4">
          <div className="text-[0.72rem] font-bold uppercase text-muted flex items-center gap-1.5">
            <Calendar size={14} className="text-emerald-600 dark:text-emerald-400" /> Plan Period (IST)
          </div>
          <div className="text-[0.82rem] md:text-[0.95rem] font-bold text-ink mt-1 md:mt-1.5 tabular-nums">
            {subscription?.never_expires ? (
              <span className="text-emerald-600 dark:text-emerald-400 inline-flex items-center gap-1.5">
                <InfinityIcon size={16} /> Lifetime (Master HQ)
              </span>
            ) : (
              `${formatISTDate(subscription?.start_date)} → ${formatISTDate(subscription?.valid_until)}`
            )}
          </div>
          <div className="text-[0.72rem] md:text-[0.78rem] text-muted mt-1 tabular-nums">
            {subscription?.never_expires
              ? 'Permanent platform owner license'
              : `Expires on: ${formatISTDate(subscription?.valid_until)}`}
          </div>
        </div>

        <div className="crm-saas-card p-2.5 md:p-4">
          <div className="text-[0.72rem] font-bold uppercase text-muted flex items-center gap-1.5">
            <Clock size={14} className={subscription?.is_expired ? 'text-red-600 dark:text-red-400' : subscription?.is_expiring_soon ? 'text-amber-600 dark:text-amber-400' : 'text-emerald-600 dark:text-emerald-400'} />
            Expiry Countdown
          </div>
          <div className={`text-[0.95rem] md:text-[1.15rem] font-extrabold mt-1 md:mt-1.5 tabular-nums ${
            subscription?.never_expires
              ? 'text-emerald-600 dark:text-emerald-400'
              : subscription?.is_expired
                ? 'text-red-600 dark:text-red-400'
                : subscription?.is_expiring_soon
                  ? 'text-amber-600 dark:text-amber-400'
                  : 'text-ink'
          }`}>
            {subscription?.never_expires
              ? 'Never Expires'
              : subscription?.is_expired
                ? 'Expired'
                : subscription?.days_remaining != null
                  ? `${subscription.days_remaining} Day${subscription.days_remaining === 1 ? '' : 's'} Left`
                  : 'Active'}
          </div>
          <div className="text-[0.72rem] md:text-[0.78rem] text-muted mt-1">
            {subscription?.never_expires
              ? 'Auto-exempt from expiry lock'
              : subscription?.is_expiring_soon
                ? 'Renew before expiry to avoid lock'
                : 'Workspace running normally'}
          </div>
        </div>

        <div className="crm-saas-card p-2.5 md:p-4">
          <div className="text-[0.72rem] font-bold uppercase text-muted flex items-center gap-1.5">
            <Users size={14} className="text-indigo-500" /> Seats &amp; Quotas
          </div>
          <div className="text-[0.95rem] md:text-[1.1rem] font-extrabold text-ink mt-1 md:mt-1.5 tabular-nums">
            {subscription?.active_users_count ?? 0} / {subscription?.user_seat_limit ?? 0} Users
          </div>
          <div className="text-[0.72rem] md:text-[0.76rem] text-muted mt-1 flex gap-2 md:gap-3 flex-wrap tabular-nums">
            <span className="inline-flex items-center gap-1">
              <Phone size={12} /> {subscription?.calling_seats_limit || 5} Calling ({subscription?.calling_mode === 'byoc' ? 'BYOC' : 'Managed'})
            </span>
            <span className="inline-flex items-center gap-1">
              <Mail size={12} /> SMTP: {subscription?.smtp_accounts_limit || 1}
            </span>
          </div>
        </div>
      </div>

      {/* Self-Serve Renewal / Trial Conversion Bar */}
      {!subscription?.never_expires && !isMasterAdmin && (() => {
        const isTrial = String(subscription?.status || '').toUpperCase() === 'TRIAL' || String(subscription?.billing_cycle || '').startsWith('TRIAL_');
        const pendingRenewal = invoices.find(inv =>
          String(inv.status || '').toUpperCase() === 'PENDING' &&
          (inv.category === 'RENEWAL_PROFORMA' || inv.operation === 'RENEWAL_PROFORMA')
        );
        const pendingRenewalTotals = pendingRenewal
          ? saasInvoiceTotals(pendingRenewal.amount, pendingRenewal.gst_type || 'IGST', pendingRenewal)
          : null;
        if (!isTrial && !subscription?.is_expired && !subscription?.is_expiring_soon && !pendingRenewal) {
          return null;
        }
        return (
          <div
            data-panel-toolbar=""
            className={`rounded-xl border border-solid px-3 py-3 md:px-4 md:py-3.5 flex items-center justify-between flex-wrap gap-3 md:gap-3.5 ${
              subscription?.is_expired
                ? 'bg-red-500/10 border-red-500/30'
                : isTrial
                  ? 'bg-blue-500/10 border-blue-500/30'
                  : 'bg-amber-500/10 border-amber-500/30'
            }`}
          >
            <div>
              <div className={`text-[0.84rem] font-extrabold flex items-center gap-1.5 ${
                subscription?.is_expired
                  ? 'text-red-700 dark:text-red-300'
                  : isTrial
                    ? 'text-blue-700 dark:text-blue-300'
                    : 'text-amber-700 dark:text-amber-300'
              }`}>
                <CreditCard size={16} />
                {subscription?.is_expired
                  ? 'Subscription Expired — Renew Online to Restore Access'
                  : isTrial
                    ? `Free Trial Active (${subscription?.days_remaining ?? 0} Day${subscription?.days_remaining === 1 ? '' : 's'} Left) — Upgrade to Paid Plan`
                    : `Renewal Due Soon (${subscription?.days_remaining ?? 0} Day${subscription?.days_remaining === 1 ? '' : 's'} Left)`}
              </div>
              <div className="text-[0.76rem] text-muted mt-0.5 tabular-nums">
                {pendingRenewal
                  ? `Pending Proforma #${pendingRenewal.invoice_number} (${pendingRenewal.months_added || 12} mo) • Payable ₹${Number(pendingRenewalTotals?.total_payable || 0).toLocaleString('en-IN')} incl. GST`
                  : 'Choose a billing cycle to generate your Proforma Invoice and pay securely via Cashfree.'}
              </div>
            </div>

            <div className="flex items-center gap-2 flex-wrap w-full sm:w-auto">
              <select
                className="crm-saas-input w-full sm:w-auto min-w-0 px-2.5 py-1.5 text-[0.78rem] font-semibold"
                value={selectedCycleMonths}
                onChange={e => setSelectedCycleMonths(Number(e.target.value))}
              >
                <option value={1}>Monthly (1 Month)</option>
                <option value={3}>Quarterly (3 Months)</option>
                <option value={6}>Half-Yearly (6 Months)</option>
                <option value={12}>Yearly (12 Months)</option>
              </select>

              <button
                type="button"
                disabled={generatingRenewalPi}
                onClick={() => handlePrepareCycleRenewal(selectedCycleMonths)}
                className="px-3 py-1.5 rounded-lg border border-solid border-blue-500/40 bg-surface text-blue-600 dark:text-blue-400 hover:bg-blue-500/10 text-[0.78rem] font-bold cursor-pointer disabled:cursor-not-allowed disabled:opacity-60 transition-colors"
              >
                {generatingRenewalPi ? 'Preparing...' : 'Update Cycle Quote'}
              </button>

              {pendingRenewal && Number(pendingRenewalTotals?.total_payable || 0) >= 1 ? (
                <CashfreeCheckoutButton
                  tenantId={tenantId}
                  invoiceNumber={pendingRenewal.invoice_number}
                  amount={Number(pendingRenewalTotals.total_payable)}
                  label={`Pay ₹${Number(pendingRenewalTotals.total_payable).toLocaleString('en-IN')} Online`}
                  size="sm"
                  variant="emerald"
                  reloadOnSuccess={true}
                />
              ) : (
                <CashfreeCheckoutButton
                  tenantId={tenantId}
                  purpose="RENEWAL"
                  overrideMonths={selectedCycleMonths}
                  label="Pay & Renew Online"
                  size="sm"
                  variant="emerald"
                  reloadOnSuccess={true}
                />
              )}
            </div>
          </div>
        );
      })()}

      {/* Enabled Modules */}
      {(() => {
        const rawMods = subscription?.enabled_modules || [];
        const hasCombo = rawMods.some(m => m.process_code === 'LEADS_WITH_CALLING');
        const billableMods = hasCombo
          ? rawMods.filter(m => m.process_code !== 'LEADS_ONLY' && m.process_code !== 'CALLING_STANDALONE')
          : rawMods;
        return (
          <div className="crm-saas-card p-3 md:p-4">
            <div data-panel-toolbar="" className="flex justify-between items-center flex-wrap gap-2 mb-3">
              <div className="text-[0.82rem] font-bold text-ink flex items-center gap-1.5 tabular-nums">
                <Building2 size={15} className="text-blue-600 dark:text-blue-400" />
                Active Business Modules ({billableMods.length})
              </div>
              <span className="text-[0.73rem] text-muted">
                Used / Licensed seats • Click any module to view assigned users
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-2.5">
              {billableMods.map(mod => {
                const used = Number(mod.used_seats ?? 0);
                const licensed = Number(mod.licensed_seats || 0);
                const pct = licensed > 0 ? Math.min(100, Math.round((used / licensed) * 100)) : 0;
                const isOver = licensed > 0 && used > licensed;
                const isFull = licensed > 0 && used === licensed;
                const isWarn = !isOver && !isFull && pct >= 80;
                const tone = isOver
                  ? {
                      card: 'bg-red-500/10 border-red-500/30',
                      badge: 'bg-red-500/20 text-red-700 dark:text-red-300',
                      bar: 'bg-red-600',
                      tagCls: 'text-red-700 dark:text-red-300',
                      tag: `Over (+${used - licensed})`
                    }
                  : isFull
                    ? {
                        card: 'bg-orange-500/10 border-orange-500/30',
                        badge: 'bg-orange-500/20 text-orange-700 dark:text-orange-300',
                        bar: 'bg-orange-600',
                        tagCls: 'text-orange-700 dark:text-orange-300',
                        tag: 'FULL'
                      }
                    : isWarn
                      ? {
                          card: 'bg-amber-500/10 border-amber-500/30',
                          badge: 'bg-amber-500/20 text-amber-700 dark:text-amber-300',
                          bar: 'bg-amber-500',
                          tagCls: 'text-amber-700 dark:text-amber-300',
                          tag: `${pct}%`
                        }
                      : mod.has_custom_seats
                        ? {
                            card: 'bg-indigo-500/10 border-indigo-500/25',
                            badge: 'bg-indigo-500/20 text-indigo-700 dark:text-indigo-300',
                            bar: 'bg-blue-600',
                            tagCls: 'text-indigo-700 dark:text-indigo-300',
                            tag: `${pct}%`
                          }
                        : {
                            card: 'bg-raised border-line',
                            badge: 'bg-slate-500/15 text-ink',
                            bar: 'bg-blue-600',
                            tagCls: 'text-muted',
                            tag: `${pct}%`
                          };

                return (
                  <button
                    key={mod.process_code}
                    type="button"
                    onClick={() => {
                      setModuleUserSearch('');
                      setModuleRoleFilter('ALL');
                      setSelectedModuleUsage(mod);
                    }}
                    title={`Click to view ${used} user(s) with ${mod.display_name || mod.process_code} access`}
                    className={`crm-saas-card-interactive text-left border border-solid rounded-lg px-3 py-2.5 cursor-pointer flex flex-col gap-1.5 ${tone.card}`}
                  >
                    <div data-panel-toolbar="" className="flex justify-between items-start gap-1.5">
                      <span className="text-[0.77rem] font-bold text-ink leading-tight">
                        {mod.display_name || mod.process_code}
                      </span>
                      <span className={`text-[0.7rem] font-extrabold px-1.5 py-0.5 rounded-full whitespace-nowrap shrink-0 tabular-nums ${tone.badge}`}>
                        {licensed > 0 ? `${used} / ${licensed}u` : `${used}u`}
                      </span>
                    </div>
                    <div className="h-[5px] w-full bg-slate-400/25 rounded-full overflow-hidden">
                      <div className={`h-full rounded-full ${tone.bar}`} style={{ width: `${pct}%` }} />
                    </div>
                    <div className="flex justify-between items-center text-[0.68rem] text-muted tabular-nums">
                      <span>{mod.staff_used_seats ?? 0} Staff • {mod.admin_used_seats ?? 0} Admin</span>
                      <span className={`font-bold ${tone.tagCls}`}>{tone.tag}</span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        );
      })()}

      {/* Billing & Invoices Ledger */}
      <div className="crm-saas-card p-3 md:p-5">
        <div data-panel-toolbar="" className="flex justify-between items-center flex-wrap gap-3 mb-3.5">
          <div>
            <h3 className="m-0 text-[0.95rem] md:text-base font-bold text-ink flex items-center gap-2 tabular-nums">
              <Receipt size={17} className="text-indigo-500" />
              Billing &amp; Invoices History ({filteredInvoices.length})
            </h3>
          </div>

          <div className="flex items-center gap-2 flex-wrap w-full md:w-auto">
            <div className="relative w-full sm:w-60 min-w-0">
              <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted pointer-events-none" />
              <input
                className="crm-saas-input w-full py-1.5 pr-7 pl-8 text-[0.8rem]"
                type="text"
                value={searchQuery}
                onChange={e => { setSearchQuery(e.target.value); setCurrentPage(1); }}
                placeholder="Search invoice #, UTR, desc..."
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => { setSearchQuery(''); setCurrentPage(1); }}
                  className="absolute right-2 top-1/2 -translate-y-1/2 bg-transparent border-0 cursor-pointer text-muted hover:text-ink p-0 flex items-center"
                >
                  <X size={13} />
                </button>
              )}
            </div>

            <div className="flex items-center gap-1.5 flex-nowrap overflow-x-auto whitespace-nowrap no-scrollbar max-w-full w-full md:w-auto md:flex-wrap">
              {['ALL', 'ACTIVE', 'PAID', 'PENDING', 'VOID'].map(st => (
                <button
                  key={st}
                  type="button"
                  onClick={() => { setStatusFilter(st); setCurrentPage(1); }}
                  className={`shrink-0 px-3 py-1.5 rounded-full border border-solid text-[0.76rem] cursor-pointer transition-colors ${
                    statusFilter === st
                      ? 'border-blue-600 bg-blue-500/15 text-blue-600 dark:text-blue-400 font-bold'
                      : 'border-line bg-surface text-muted hover:text-ink font-medium'
                  }`}
                >
                  {st === 'ALL' ? 'All' : st === 'ACTIVE' ? 'Active' : st === 'PAID' ? 'Paid' : st === 'PENDING' ? 'Pending' : 'Void / Cancelled'}
                </button>
              ))}
            </div>

            <TableViewToggle view={tableView} onChange={setTableView} style={{ marginLeft: 0 }} />
          </div>
        </div>

        <div className="border border-solid border-line rounded-xl overflow-hidden">
          <div className="overflow-auto max-h-[60dvh]">
            <MobileTableView id="settings_tenant_billing_view" view={tableView} hideToggle={true}>
              <table data-column-resize-managed="true" style={{ width: '100%', minWidth: `${getTotalTableWidth()}px`, tableLayout: 'fixed', borderCollapse: 'collapse', textAlign: 'left', fontSize: '0.82rem' }}>
                <thead>
                  <tr className="sticky top-0 z-10 bg-raised border-0 border-b border-solid border-line text-muted text-[0.73rem] uppercase">
                    {[
                      ['invoice_no', 'Invoice #'],
                      ['date_ist', 'Date (IST)'],
                      ['period', 'Period / Added'],
                      ['description', 'Description'],
                      ['base_amt', 'Base Amount'],
                      ['gst_amt', 'GST Tax'],
                      ['total_amt', 'Total Payable'],
                      ['payment_ref', 'Payment & Ref'],
                      ['status', 'Status'],
                      ['action', 'Action']
                    ].map(([key, label]) => (
                      <th key={key} className="sticky top-0 z-10 px-3.5 py-3 bg-raised border-0 border-b border-solid border-line" style={{ width: key === 'action' ? undefined : colWidths[key], minWidth: key === 'action' ? 110 : undefined }}>
                        <div className="flex items-center w-full">{label}</div>
                        {key !== 'action' && <ColumnResizer colKey={key} isResizing={resizingCol === key} onResizeStart={handleResizeStart} onReset={resetColWidth} />}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {paginatedInvoices.length === 0 ? (
                    <tr>
                      <td colSpan={10} className="py-10 px-4 text-center text-muted">
                        No billing records or invoices found for this workspace yet.
                      </td>
                    </tr>
                  ) : (
                    paginatedInvoices.map(inv => {
                      const totals = saasInvoiceTotals(inv.amount, inv.gst_type || 'IGST', inv);
                      const invMeta = resolveSaasInvoicePeriodAndDiscount(inv, subscription);
                      const statusUpper = String(inv.status || '').toUpperCase();
                      const isPaid = statusUpper === 'PAID';
                      const isVoid = statusUpper === 'VOID' || statusUpper === 'CANCELLED';
                      const isPending = statusUpper === 'PENDING';
                      const isLog = ['TRIAL_LOG', 'LOGGED', 'COMPLETED'].includes(statusUpper);
                      const periodText = invMeta.startDate && invMeta.endDate
                        ? `${formatISTDate(invMeta.startDate)} → ${formatISTDate(invMeta.endDate)}`
                        : inv.additional_seats > 0
                          ? `+${inv.additional_seats} Seat${inv.additional_seats > 1 ? 's' : ''}${inv.total_seats ? ` (Total ${inv.total_seats})` : ''}`
                          : inv.requested_users
                            ? `${inv.requested_users} User${inv.requested_users > 1 ? 's' : ''}`
                            : inv.days_added > 0
                              ? `+${inv.days_added} Day${inv.days_added > 1 ? 's' : ''}`
                              : inv.months_added > 0
                                ? `+${inv.months_added} Month${inv.months_added > 1 ? 's' : ''}`
                                : inv.new_seats
                                  ? `${inv.new_seats} Seats`
                                  : 'Standard';
                      return (
                        <tr key={inv.invoice_number} className={`border-0 border-b border-solid border-line hover:bg-raised/60 transition-colors ${isVoid ? 'opacity-65' : ''}`}>
                          <td className={`px-3.5 py-2.5 font-bold font-mono tabular-nums ${isVoid ? 'text-red-600 dark:text-red-400' : 'text-indigo-600 dark:text-indigo-400'}`}>
                            {inv.invoice_number}
                          </td>
                          <td className="px-3.5 py-2.5 text-muted tabular-nums">
                            {formatISTDateTime(inv.created_at)}
                          </td>
                          <td className="px-3.5 py-2.5 font-semibold text-ink tabular-nums">
                            {periodText}
                          </td>
                          <td className="px-3.5 py-2.5 break-words text-ink">
                            {inv.description || inv.category}
                            {isVoid && inv.void_reason && (
                              <div className="text-[0.7rem] text-red-600 dark:text-red-400 mt-0.5">{inv.void_reason}</div>
                            )}
                          </td>
                          <td className="px-3.5 py-2.5 font-mono tabular-nums text-ink">
                            ₹{Number(totals.amount ?? inv.amount ?? 0).toLocaleString('en-IN')}
                          </td>
                          <td className="px-3.5 py-2.5 font-mono tabular-nums text-muted">
                            ₹{Number(totals.tax_amount ?? 0).toLocaleString('en-IN')}
                            <div className="text-[0.68rem]">{inv.gst_type}</div>
                          </td>
                          <td className="px-3.5 py-2.5 font-bold font-mono tabular-nums text-ink">
                            ₹{Number(totals.total_payable ?? inv.amount ?? 0).toLocaleString('en-IN')}
                          </td>
                          <td className="px-3.5 py-2.5 text-[0.76rem] text-ink">
                            <div>{inv.payment_mode || '—'}</div>
                            {inv.transaction_id && <div className="text-muted font-mono tabular-nums">{inv.transaction_id}</div>}
                          </td>
                          <td className="px-3.5 py-2.5">
                            <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[0.72rem] font-bold border border-solid ${
                              isVoid
                                ? 'bg-red-500/15 text-red-700 dark:text-red-300 border-red-500/30'
                                : isPaid
                                  ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                                  : isLog
                                    ? 'bg-slate-500/15 text-muted border-line-strong'
                                    : 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30'
                            }`}>
                              {isPaid ? <CheckCircle2 size={11} /> : <Clock size={11} />}
                              {isVoid ? statusUpper : isLog ? (statusUpper === 'TRIAL_LOG' ? 'TRIAL' : 'LOGGED') : (inv.status || 'PAID')}
                            </span>
                          </td>
                          <td className="px-3.5 py-2.5">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <button
                                type="button"
                                onClick={() => setSelectedInvoice(inv)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-solid border-indigo-500/30 bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-500/20 text-xs font-semibold cursor-pointer transition-colors"
                              >
                                <Printer size={12} /> View / Print
                              </button>
                              {isPending && Number(totals.total_payable || 0) >= 1 && !isMasterAdmin && (
                                <CashfreeCheckoutButton
                                  tenantId={tenantId}
                                  invoiceNumber={inv.invoice_number}
                                  amount={Number(totals.total_payable)}
                                  label="Pay Online"
                                  size="sm"
                                  variant="emerald"
                                  reloadOnSuccess={true}
                                />
                              )}
                              {isPending && (
                                <button
                                  type="button"
                                  disabled={cancellingInv === inv.invoice_number}
                                  onClick={() => handleCancelProforma(inv.invoice_number)}
                                  className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-solid border-red-500/30 bg-red-500/10 text-red-700 dark:text-red-300 hover:bg-red-500/20 text-[0.73rem] font-semibold cursor-pointer disabled:cursor-not-allowed disabled:opacity-60 transition-colors"
                                  title="Cancel this pending proforma request"
                                >
                                  <X size={12} /> {cancellingInv === inv.invoice_number ? '...' : 'Cancel'}
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </MobileTableView>
          </div>

          <StandardTablePagination
            currentPage={currentPage}
            totalRecords={filteredInvoices.length}
            pageSize={pageSize}
            onPageChange={setCurrentPage}
            onPageSizeChange={(size) => { setPageSize(size); setCurrentPage(1); }}
          />
        </div>
      </div>

      {/* Module Users Breakdown Modal */}
      {selectedModuleUsage && (() => {
        const allAssigned = Array.isArray(selectedModuleUsage.assigned_users) ? selectedModuleUsage.assigned_users : [];
        const q = moduleUserSearch.trim().toLowerCase();
        const filteredAssigned = allAssigned.filter(u => {
          if (moduleRoleFilter === 'STAFF' && u.is_admin) return false;
          if (moduleRoleFilter === 'ADMIN' && !u.is_admin) return false;
          if (!q) return true;
          return (
            String(u.emp_name || '').toLowerCase().includes(q) ||
            String(u.email || '').toLowerCase().includes(q) ||
            String(u.emp_id || '').toLowerCase().includes(q) ||
            String(u.role || '').toLowerCase().includes(q)
          );
        });
        const used = Number(selectedModuleUsage.used_seats ?? allAssigned.length);
        const licensed = Number(selectedModuleUsage.licensed_seats || 0);
        const isOver = licensed > 0 && used > licensed;

        return (
          <div
            onClick={() => setSelectedModuleUsage(null)}
            className="crm-saas-modal-backdrop z-[9998]"
          >
            <div
              data-panel-dialog=""
              className="crm-saas-modal w-full max-w-[680px] max-h-[88vh] flex flex-col overflow-hidden"
              onClick={e => e.stopPropagation()}
            >
              <div data-panel-toolbar="" className="px-3 py-3 md:px-5 md:py-4 border-0 border-b border-solid border-line flex justify-between items-start gap-3">
                <div>
                  <div className="text-[0.7rem] font-extrabold text-blue-600 dark:text-blue-400 uppercase tracking-wide">
                    Module Seat Usage Breakdown
                  </div>
                  <h3 className="m-0 mt-0.5 text-[1.05rem] font-extrabold text-ink">
                    {selectedModuleUsage.display_name || selectedModuleUsage.process_code}
                  </h3>
                  <div className="mt-1.5 flex gap-2 flex-wrap items-center text-[0.76rem] tabular-nums">
                    <span className={`font-extrabold px-2 py-0.5 rounded-full ${
                      isOver
                        ? 'bg-red-500/15 text-red-700 dark:text-red-300'
                        : 'bg-blue-500/15 text-blue-700 dark:text-blue-300'
                    }`}>
                      {used} / {licensed} Users Used
                    </span>
                    <span className="text-muted">
                      <strong className="text-ink">{selectedModuleUsage.staff_used_seats ?? 0}</strong> Assigned Staff • <strong className="text-ink">{selectedModuleUsage.admin_used_seats ?? 0}</strong> Admin (Auto Access)
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedModuleUsage(null)}
                  className="bg-transparent border-0 cursor-pointer text-muted hover:text-ink p-1 rounded-lg flex items-center"
                >
                  <X size={20} />
                </button>
              </div>

              <div data-panel-toolbar="" className="px-3 py-2.5 md:px-5 md:py-3 border-0 border-b border-solid border-line bg-raised flex gap-2 flex-wrap items-center justify-between">
                <div className="relative w-full sm:w-auto flex-1 min-w-0 sm:min-w-[220px]">
                  <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted pointer-events-none" />
                  <input
                    className="crm-saas-input w-full py-1.5 pr-3 pl-8 text-[0.8rem]"
                    type="text"
                    value={moduleUserSearch}
                    onChange={e => setModuleUserSearch(e.target.value)}
                    placeholder="Search employee name, ID, email or role..."
                  />
                </div>
                <div className="flex gap-1.5 flex-nowrap overflow-x-auto whitespace-nowrap no-scrollbar max-w-full md:flex-wrap">
                  {[
                    { id: 'ALL', label: `All (${allAssigned.length})` },
                    { id: 'STAFF', label: `Staff (${selectedModuleUsage.staff_used_seats ?? 0})` },
                    { id: 'ADMIN', label: `Admins (${selectedModuleUsage.admin_used_seats ?? 0})` }
                  ].map(tab => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setModuleRoleFilter(tab.id)}
                      className={`shrink-0 px-2.5 py-1.5 rounded-lg border border-solid text-[0.74rem] font-bold cursor-pointer transition-colors tabular-nums ${
                        moduleRoleFilter === tab.id
                          ? 'border-blue-600 bg-blue-600 text-white'
                          : 'border-line-strong bg-surface text-ink hover:bg-raised'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
                <TableViewToggle view={assignedView} onChange={setAssignedView} style={{ display: 'inline-flex' }} />
              </div>

              <SettingsGrid id="assigned_users" widths={{ seq: 55, employee: 180, email: 220, role: 130, access: 145 }}
                rows={filteredAssigned} filters={[moduleUserSearch, moduleRoleFilter]}>
                {(grid, mapRows) => (<>
                {filteredAssigned.length === 0 ? (
                  <div className="p-8 text-center text-muted text-[0.84rem]">
                    No active users match your filter for this module.
                  </div>
                ) : (
                  <MobileTableView id="settings_tenant_assigned_users" view={assignedView} hideToggle>
                    <table data-column-resize-managed="true" style={{ width: '100%', minWidth: grid.minWidth, tableLayout: 'fixed', borderCollapse: 'collapse', textAlign: 'left', fontSize: '0.8rem' }}>
                      <thead>
                        <tr className="border-0 border-b border-solid border-line text-muted text-left">
                          <th className="py-2 px-1.5 font-bold" style={grid.column('seq')}>#{grid.handle('seq')}</th>
                          <th className="py-2 px-1.5 font-bold" style={grid.column('employee')}>Employee{grid.handle('employee')}</th>
                          <th className="py-2 px-1.5 font-bold" style={grid.column('email')}>Email / ID{grid.handle('email')}</th>
                          <th className="py-2 px-1.5 font-bold" style={grid.column('role')}>Role{grid.handle('role')}</th>
                          <th className="py-2 px-1.5 font-bold text-right" style={grid.column('access')}>Access Type</th>
                        </tr>
                      </thead>
                      <tbody>
                        {mapRows((u, idx) => (
                          <tr key={u.user_id || `${u.email}-${idx}`} className="border-0 border-b border-solid border-line hover:bg-raised/60">
                            <td className="py-2 px-1.5 text-muted text-[0.74rem] tabular-nums">{idx + 1}</td>
                            <td className="py-2 px-1.5 font-bold text-ink">{u.emp_name}</td>
                            <td className="py-2 px-1.5 text-muted text-xs">
                              {u.email || '—'}{u.emp_id ? ` (${u.emp_id})` : ''}
                            </td>
                            <td className="py-2 px-1.5 capitalize text-ink text-[0.76rem]">{u.role || 'staff'}</td>
                            <td className="py-2 px-1.5 text-right">
                              <span className={`inline-block px-2 py-0.5 rounded-full text-[0.68rem] font-bold ${
                                u.is_admin
                                  ? 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300'
                                  : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                              }`}>
                                {u.is_admin ? 'Admin (Auto)' : 'Assigned Staff'}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </MobileTableView>
                )}
              </>  )}
              </SettingsGrid>

              <div data-panel-toolbar="" className="px-3 py-2.5 md:px-5 md:py-3 border-0 border-t border-solid border-line flex justify-between items-center gap-2 flex-wrap bg-raised">
                <span className="text-[0.73rem] text-muted tabular-nums">
                  Showing {filteredAssigned.length} of {allAssigned.length} active user(s)
                </span>
                <div className="flex gap-2">
                  {!subscription?.never_expires && !isMasterAdmin && (
                    <button
                      className="crm-saas-btn-primary border-0 inline-flex items-center gap-1.5 px-3.5 py-1.5 text-[0.78rem] font-semibold cursor-pointer"
                      type="button"
                      onClick={() => {
                        setSelectedModuleUsage(null);
                        window.dispatchEvent(new CustomEvent('open-addon-modal'));
                      }}
                    >
                      <UserPlus size={14} /> Add More Seats
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setSelectedModuleUsage(null)}
                    className="crm-saas-btn-secondary border border-solid border-line-strong px-3.5 py-1.5 text-[0.78rem] font-semibold cursor-pointer"
                  >
                    Close
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Printable Invoice Modal */}
      {selectedInvoice && (
        <div className="tenant-invoice-print-backdrop crm-saas-modal-backdrop z-[9999]">
          <style>{`
            @media print {
              body * { visibility: hidden !important; }
              .tenant-invoice-print-backdrop, .tenant-invoice-print-backdrop * { visibility: visible !important; }
              .tenant-invoice-print-backdrop { position: static !important; background: #fff !important; padding: 0 !important; }
              .tenant-invoice-print-card { max-width: 100% !important; max-height: none !important; overflow: visible !important; box-shadow: none !important; padding: 0 !important; }
              .tenant-invoice-print-scroll [data-settings-viewport] { max-height: none !important; overflow: visible !important; }
                .tenant-invoice-print-scroll table { min-width: 0 !important; table-layout: auto !important; }
                .tenant-invoice-print-scroll th { width: auto !important; min-width: 0 !important; }
                .tenant-invoice-print-scroll { max-height: none !important; overflow: visible !important; }
              .tenant-invoice-no-print { display: none !important; }
            }
          `}</style>
          <div className="tenant-invoice-print-card bg-white rounded-xl w-full max-w-[640px] max-h-[92vh] overflow-y-auto p-3.5 md:p-7 shadow-2xl text-slate-900">
            <div className="flex justify-between items-start border-0 border-b border-solid border-slate-200 pb-4 mb-4">
              <div>
                <div className="text-xs font-bold text-blue-600 uppercase">
                  {String(selectedInvoice.status || '').toUpperCase() === 'PAID' ? 'Tax Invoice / Payment Receipt' : 'Proforma Invoice'}
                </div>
                <h3 className="m-0 mt-0.5 text-[1.15rem] font-extrabold text-slate-900 tabular-nums">
                  {selectedInvoice.invoice_number}
                </h3>
                <div className="text-[0.78rem] text-slate-500 mt-0.5 tabular-nums">
                  Issued: {formatISTDateTime(selectedInvoice.created_at)} IST
                </div>
              </div>
              <button
                type="button"
                className="tenant-invoice-no-print bg-transparent border-0 cursor-pointer text-slate-500 hover:text-slate-900 p-1 flex items-center"
                onClick={() => setSelectedInvoice(null)}
              >
                <X size={20} />
              </button>
            </div>

            {(() => {
              const invMeta = resolveSaasInvoicePeriodAndDiscount(selectedInvoice, subscription);
              const totals = saasInvoiceTotals(selectedInvoice.amount, selectedInvoice.gst_type || 'IGST', selectedInvoice);
              const items = Array.isArray(selectedInvoice.line_items) ? selectedInvoice.line_items : [];
              return (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-5 text-[0.82rem]">
                    <div className="bg-slate-50 p-3 rounded-lg border border-solid border-slate-200">
                      <div className="text-[0.7rem] text-slate-500 font-bold uppercase">Billed To</div>
                      <div className="font-bold mt-0.5 text-slate-900">{tenantInfo?.name || userCompany}</div>
                      <div className="font-mono text-[0.76rem] text-indigo-800">Code: {tenantInfo?.tenant_code}</div>
                      {tenantInfo?.gstin && <div className="text-[0.76rem] mt-0.5 tabular-nums">GSTIN: {tenantInfo.gstin}</div>}
                    </div>
                    <div className="bg-slate-50 p-3 rounded-lg border border-solid border-slate-200">
                      <div className="text-[0.7rem] text-slate-500 font-bold uppercase">Subscription &amp; Payment</div>
                      <div className="mt-0.5">Plan: <strong>{subscription?.plan_name}</strong></div>
                      <div className="tabular-nums">Subscription Start: <strong>{invMeta.startDate ? formatISTDate(invMeta.startDate) : '—'}</strong></div>
                      <div className="tabular-nums">Subscription End: <strong>{invMeta.endDate ? formatISTDate(invMeta.endDate) : '—'}</strong></div>
                      <div>Mode: <strong>{selectedInvoice.payment_mode || '—'}</strong></div>
                      {selectedInvoice.transaction_id && <div className="tabular-nums">Ref: <strong>{selectedInvoice.transaction_id}</strong></div>}
                    </div>
                  </div>

                  <div className="border border-solid border-slate-200 rounded-lg overflow-hidden mb-5 text-[0.84rem]">
                    <div className="p-3 bg-slate-50 border-0 border-b border-solid border-slate-200 font-bold">
                      {selectedInvoice.description || selectedInvoice.category}
                      {selectedInvoice.pricing_basis && (
                        <div className="text-[0.74rem] font-semibold text-indigo-700 mt-1">
                          Basis: {selectedInvoice.pricing_basis}
                        </div>
                      )}
                    </div>
                    {items.length > 0 && (
                      <div className="tenant-invoice-print-scroll"><SettingsGrid id="invoice_items" widths={{ item: 190, users: 78, rate: 88, amount: 98 }}
                        printable rows={items}>
                        {(grid, mapRows) => (
                        <table data-column-resize-managed="true" style={{ width: '100%', minWidth: grid.minWidth, tableLayout: 'fixed', borderCollapse: 'collapse', textAlign: 'left', fontSize: '0.76rem' }}>
                          <thead>
                            <tr className="bg-slate-50 border-0 border-b border-solid border-slate-200 text-slate-600">
                              <th className="py-2 px-3 text-left" style={grid.column('item')}>Module / Item{grid.handle('item')}</th>
                              <th className="py-2 px-2 text-center" style={grid.column('users')}>Users{grid.handle('users')}</th>
                              <th className="py-2 px-2 text-right" style={grid.column('rate')}>Rate{grid.handle('rate')}</th>
                              <th className="py-2 px-3 text-right" style={grid.column('amount')}>Amount</th>
                            </tr>
                          </thead>
                          <tbody>
                            {mapRows((li, i) => (
                              <tr key={li.module_key || i} className="border-0 border-b border-solid border-slate-100">
                                <td className="py-2 px-3 font-semibold text-slate-800">
                                  {li.display_name || li.module_key}
                                  <div className="text-[0.68rem] text-slate-500 font-normal">
                                    {li.days_remaining
                                      ? `${li.days_remaining}/30 days prorated`
                                      : `${li.months || 12} mo${li.discount_percent ? ` (-${li.discount_percent}% disc)` : ''}`}
                                  </div>
                                </td>
                                <td className="py-2 px-2 text-center font-bold text-blue-600 tabular-nums">{li.seats}</td>
                                <td className="py-2 px-2 text-right tabular-nums">₹{Number(li.rate_per_user || 0).toLocaleString('en-IN')}</td>
                                <td className="py-2 px-3 text-right font-bold tabular-nums">₹{Number(li.net_amount || 0).toLocaleString('en-IN')}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                        )}
                      </SettingsGrid></div>
                    )}
                    <div className="p-3 flex flex-col gap-1.5 tabular-nums">
                      <div className="flex justify-between text-slate-600">
                        <span>Gross Price (List Total)</span>
                        <span>₹{Number(invMeta.grossAmount ?? totals.amount ?? selectedInvoice.amount ?? 0).toLocaleString('en-IN')}</span>
                      </div>
                      <div className={`flex justify-between ${invMeta.discountAmount > 0 ? 'text-emerald-600 font-bold' : 'text-slate-500 font-medium'}`}>
                        <span>Discount ({invMeta.discountPercent || 0}%)</span>
                        <span>- ₹{Number(invMeta.discountAmount || 0).toLocaleString('en-IN')}</span>
                      </div>
                      <div className="flex justify-between border-0 border-t border-dashed border-slate-200 pt-1.5">
                        <span>Taxable Base Amount</span>
                        <strong>₹{Number(totals.amount ?? selectedInvoice.amount ?? 0).toLocaleString('en-IN')}</strong>
                      </div>
                      <div className="flex justify-between text-slate-500">
                        <span>GST ({selectedInvoice.gst_type || 'IGST'})</span>
                        <span>₹{Number(totals.tax_amount ?? 0).toLocaleString('en-IN')}</span>
                      </div>
                      <div className="flex justify-between border-0 border-t border-solid border-slate-200 pt-2 text-[0.95rem] font-extrabold">
                        <span>Total Payable</span>
                        <span className="text-blue-600">₹{Number(totals.total_payable ?? selectedInvoice.amount ?? 0).toLocaleString('en-IN')}</span>
                      </div>
                    </div>
                  </div>
                </>
              );
            })()}

            {/* Master Seller & Receiving Bank Details */}
            <div className="bg-slate-50 border border-solid border-slate-200 rounded-lg p-3 mb-4 text-[0.77rem] text-slate-700">
              <div className="flex justify-between items-center flex-wrap gap-1.5 mb-1.5">
                <span className="font-extrabold text-slate-900 uppercase text-[0.7rem]">
                  Issued By &amp; Payment Bank / UPI Details
                </span>
                <span className="font-bold text-indigo-950">
                  {sellerProfile.company_name}{sellerProfile.gstin ? ` • GSTIN: ${sellerProfile.gstin}` : ''}
                </span>
              </div>
              {(sellerProfile.account_name || sellerProfile.bank_name || sellerProfile.account_number || sellerProfile.ifsc_code || sellerProfile.upi_vpa) ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-3 gap-y-1 tabular-nums">
                  {sellerProfile.account_name && <div>Account Name: <strong>{sellerProfile.account_name}</strong></div>}
                  {sellerProfile.bank_name && <div>Bank: <strong>{sellerProfile.bank_name}</strong></div>}
                  {sellerProfile.account_number && <div>A/c No: <strong>{sellerProfile.account_number}</strong></div>}
                  {sellerProfile.ifsc_code && <div>IFSC: <strong>{sellerProfile.ifsc_code}</strong></div>}
                  {sellerProfile.upi_vpa && <div>UPI VPA: <strong>{sellerProfile.upi_vpa}</strong></div>}
                </div>
              ) : (
                <div className="text-slate-500">
                  Bank / UPI details not configured yet. Please contact {sellerProfile.company_name} Admin for payment transfer details.
                </div>
              )}
            </div>

            <div className="tenant-invoice-no-print flex justify-end items-center flex-wrap gap-2">
              {String(selectedInvoice.status || '').toUpperCase() === 'PENDING' && !isMasterAdmin && (() => {
                const modalTotals = saasInvoiceTotals(selectedInvoice.amount, selectedInvoice.gst_type || 'IGST', selectedInvoice);
                const payable = Number(modalTotals.total_payable || 0);
                if (payable < 1) return null;
                return (
                  <CashfreeCheckoutButton
                    tenantId={tenantId}
                    invoiceNumber={selectedInvoice.invoice_number}
                    amount={payable}
                    label={`Pay ₹${payable.toLocaleString('en-IN')} Online (Cashfree)`}
                    variant="emerald"
                    reloadOnSuccess={true}
                  />
                );
              })()}
              <button
                type="button"
                onClick={() => handlePrintInvoice(selectedInvoice)}
                className="crm-saas-btn-primary border-0 inline-flex items-center gap-1.5 px-4 py-2 text-[0.82rem] font-semibold cursor-pointer"
              >
                <Printer size={14} /> Print / Save PDF
              </button>
              <button
                type="button"
                onClick={() => setSelectedInvoice(null)}
                className="bg-slate-100 text-slate-700 hover:bg-slate-200 border border-solid border-slate-300 rounded-lg px-3.5 py-2 text-[0.82rem] font-semibold cursor-pointer transition-colors"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
