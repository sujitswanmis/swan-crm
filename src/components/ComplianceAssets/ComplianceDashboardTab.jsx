'use client';

import { branchLabel } from './ComplianceRecordTiles';
import styles from './ComplianceAssets.module.css';

import React, { useMemo } from 'react';
import {
  ShieldCheck,
  AlertTriangle,
  Clock,
  Laptop,
  UserX,
  FileText,
  Calendar,
  Download,
  Upload,
  Receipt,
  ArrowRightLeft,
  Wrench,
} from 'lucide-react';
import {
  collectAssetExpiryAlerts,
  daysUntilIST,
  evaluateExpiryHealth,
  formatINR,
  formatISTDate,
  getISTTodayISO,
} from '@/lib/complianceAssets';

export default function ComplianceDashboardTab({
  items = [],
  assets = [],
  billingAccounts = [],
  monthlyInvoices = [],
  exitClearanceAlerts = [],
  availableTabs = [],
  branches = [],
  onGoTab,
  onExportExcel,
  onImportExcel,
  syncControls = null,
}) {
  const groupCounts = (rows, label) => {
    const counts = new Map();
    for (const row of rows) {
      const key = label(row) || 'Unspecified';
      counts.set(key, 1 + (counts.get(key) || 0));
    }
    return [...counts].sort((a,b) => b[1] - a[1]).map(([key, count]) => <p key={key}><span>{key}</span><strong>{count}</strong></p>);
  };
  const todayIso = useMemo(() => getISTTodayISO(), []);

  const stats = useMemo(() => {
    let upcoming60 = 0, healthy = 0;
    const dueSoon = [];
    for (const it of items) {
      const h = evaluateExpiryHealth(it.expiry_date, it.workflow_status, todayIso);
      if (h.tier === 'EXPIRED') { dueSoon.push({ ...it, health: h }); }
      else if (h.tier === 'CRITICAL') { dueSoon.push({ ...it, health: h }); }
      else if (h.tier === 'UPCOMING') { upcoming60 += 1; dueSoon.push({ ...it, health: h }); }
      else { healthy += 1; }
    }
    for (const ae of collectAssetExpiryAlerts(assets, todayIso)) {
      if (ae.health.tier === 'EXPIRED' || ae.health.tier === 'CRITICAL' || ae.health.tier === 'UPCOMING') {
        dueSoon.push(ae);
      }
    }
    const total = Math.max(1, items.length);
    const score = items.length === 0 ? null : Math.max(0, Math.round(((healthy + upcoming60) / total) * 100));

    const totalAssetVal = assets.reduce((s, a) => s + Number(a.current_value ?? a.purchase_cost ?? 0), 0);
    const assignedAssets = assets.filter((a) => a.status === 'ASSIGNED').length;
    const availableAssets = assets.filter((a) => a.status === 'AVAILABLE').length;
    const inRepairAssets = assets.filter((a) => a.status === 'IN_REPAIR').length;
    const simPoolOtherAssets = assets.filter((a) =>
      ['ACTIVE', 'HOLD', 'SAFE_CUSTODY', 'INACTIVE', 'DEREGISTERED'].includes(String(a.status || '').toUpperCase())
    ).length;

    let outstandingBillsTotal = 0;
    let unpaidBillsCount = 0;
    for (const inv of monthlyInvoices || []) {
      const outAmt = Number(inv.outstanding_amount || 0);
      if (outAmt > 0 && inv.status !== 'PAID') {
        outstandingBillsTotal += outAmt;
        unpaidBillsCount += 1;
        const dl = inv.due_date ? daysUntilIST(inv.due_date, todayIso) : null;
        if (dl !== null && dl <= 60) {
          dueSoon.push({
            id: `bill_${inv.id}`,
            title: `Monthly Bill: ${inv.invoice_id} (${formatINR(outAmt, 2)})`,
            category: `Billable ID ${inv.billable_id}`,
            branch_name: 'Monthly Billing',
            expiry_date: inv.due_date,
            _isMonthlyBill: true,
            health:
              dl < 0
                ? { tier: 'EXPIRED', label: `Overdue ${Math.abs(dl)}d`, daysLeft: dl, bg: '#fef2f2', color: '#b91c1c', border: '#fecaca' }
                : dl <= 7
                  ? { tier: 'CRITICAL', label: dl === 0 ? 'Due Today' : `Due in ${dl}d`, daysLeft: dl, bg: '#fff7ed', color: '#c2410c', border: '#fed7aa' }
                  : { tier: 'UPCOMING', label: `Due in ${dl}d`, daysLeft: dl, bg: '#fefce8', color: '#a16207', border: '#fef08a' },
          });
        }
      }
    }

    const sortedDueSoon = dueSoon.sort((a, b) => (a.health.daysLeft ?? 9999) - (b.health.daysLeft ?? 9999));

    return {
      expired: dueSoon.filter(it => it.health.daysLeft < 0).length,
      critical15: dueSoon.filter(it => it.health.daysLeft >= 0 && it.health.daysLeft <= 15).length,
      upcoming60: dueSoon.filter(it => it.health.daysLeft >= 0 && it.health.daysLeft <= 60).length,
      healthy,
      score,
      dueSoonTotal: sortedDueSoon.length,
      dueSoon: sortedDueSoon,
      totalAssetVal,
      assignedAssets,
      availableAssets,
      inRepairAssets,
      simPoolOtherAssets,
      outstandingBillsTotal,
      unpaidBillsCount,
    };
  }, [items, assets, monthlyInvoices, todayIso]);

  return (
    <div className="flex flex-col gap-2">
      {/* Compact Bar 1 */}
      <div className="crm-saas-card px-2.5 py-1.5 flex items-center justify-between flex-wrap gap-2">
        <div className="flex items-center gap-2 flex-wrap min-w-0">
          <span className="w-6 h-6 rounded-md bg-indigo-50 text-indigo-600 inline-flex items-center justify-center shrink-0">
            <ShieldCheck size={13} />
          </span>
          <span className="text-[13px] font-bold text-[var(--spc-view-text,#0f172a)] whitespace-nowrap">Compliance Dashboard</span>
          <span className="px-2 py-0.5 rounded-md border border-solid border-line bg-raised text-[11.5px] font-semibold text-ink tabular-nums whitespace-nowrap">
            {items.length} Docs · {assets.length} Assets
          </span>
          {stats.expired > 0 && (
            <span className="px-2 py-0.5 rounded-md border border-solid border-red-200 bg-red-50 text-red-700 text-[11.5px] font-semibold tabular-nums whitespace-nowrap">
              Expired: {stats.expired}
            </span>
          )}
        </div>
        {syncControls}
      </div>

      {/* Exit Clearance Radar Alert (High Priority Owner Governance) */}
      {exitClearanceAlerts.length > 0 && (
        <div className="bg-red-50/90 border border-solid border-red-200 rounded-xl px-3 py-2 text-red-900 shadow-sm">
          <div className="flex justify-between items-center flex-wrap gap-2">
            <div className="flex items-center gap-2 font-bold text-xs md:text-[13px]">
              <span className="w-6 h-6 rounded-lg bg-red-100 text-red-700 inline-flex items-center justify-center shrink-0">
                <UserX size={14} />
              </span>
              Exit Clearance Radar: {exitClearanceAlerts.length} Company Asset(s) Still Held by Inactive / Resigned Staff!
            </div>
            {availableTabs.includes('asset_custody') && (
              <button
                type="button"
                onClick={() => onGoTab('asset_custody')}
                className="px-3 py-1.5 rounded-lg border-0 bg-red-600 hover:bg-red-700 text-white text-xs font-semibold cursor-pointer shadow-sm transition-colors"
              >
                Recover Assets Now
              </button>
            )}
          </div>
          <div className="flex flex-wrap gap-1.5 mt-2">
            {exitClearanceAlerts.map(({ asset, employeeInfo }) => (
              <div key={asset.id} className="bg-white/95 border border-solid border-red-200/80 rounded-lg px-2.5 py-1 text-[11.5px] text-slate-800 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
                <strong className="text-red-800">{asset.asset_tag}</strong> ({asset.asset_name}) — held by <strong>{asset.assigned_emp_name}</strong> ({employeeInfo.emp_status})
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Traffic-Light KPI Grid */}
      <div className="grid grid-cols-2 gap-2 md:grid-cols-[repeat(auto-fit,minmax(175px,1fr))] md:gap-2.5 lux-stagger">
        <div className="bg-[var(--spc-view-surface,#fff)] border border-solid border-[var(--spc-view-border,#e2e8f0)] rounded-xl px-3 py-2 md:px-3.5 md:py-2.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] hover:shadow-md transition-all duration-150">
          <div className="flex justify-between items-center gap-1.5 mb-1">
            <span className="text-[10.5px] font-semibold uppercase tracking-wider leading-tight text-[var(--spc-view-muted,#64748b)]">Health Score</span>
            <span className={`w-6 h-6 shrink-0 rounded-lg inline-flex items-center justify-center ${stats.score >= 85 ? 'bg-emerald-50 text-emerald-600' : 'bg-amber-50 text-amber-600'}`}>
              <ShieldCheck size={14} />
            </span>
          </div>
          <div className={`text-[19px] md:text-[22px] leading-none font-extrabold tracking-tight tabular-nums ${stats.score >= 85 ? 'text-emerald-600' : 'text-amber-600'}`}>
            {stats.score === null ? '—' : `${stats.score}%`}
          </div>
          <div className="text-[11px] text-[var(--spc-view-muted,#64748b)] mt-1 tabular-nums">
            {items.length} tracked docs &amp; contracts
          </div>
        </div>

        <div className={`border border-solid rounded-xl px-3 py-2 md:px-3.5 md:py-2.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] hover:shadow-md transition-all duration-150 ${stats.expired > 0 ? 'bg-red-50/75 border-red-200' : 'bg-[var(--spc-view-surface,#fff)] border-[var(--spc-view-border,#e2e8f0)]'}`}>
          <div className="flex justify-between items-center gap-1.5 mb-1">
            <span className="text-[10.5px] font-bold uppercase tracking-wider leading-tight text-red-700">Expired / Overdue</span>
            <span className="w-6 h-6 shrink-0 rounded-lg bg-red-100/80 text-red-600 inline-flex items-center justify-center">
              <AlertTriangle size={14} />
            </span>
          </div>
          <div className="text-[19px] md:text-[22px] leading-none font-extrabold tracking-tight tabular-nums text-red-700">{stats.expired}</div>
          <div className="text-[11px] text-red-700/80 mt-1">Immediate renewal required</div>
        </div>

        <div className="bg-[var(--spc-view-surface,#fff)] border border-solid border-[var(--spc-view-border,#e2e8f0)] rounded-xl px-3 py-2 md:px-3.5 md:py-2.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] hover:shadow-md transition-all duration-150">
          <div className="flex justify-between items-center gap-1.5 mb-1">
            <span className="text-[10.5px] font-bold uppercase tracking-wider leading-tight text-orange-700">Expiring ≤ 15 / 60d</span>
            <span className="w-6 h-6 shrink-0 rounded-lg bg-orange-50 text-orange-600 inline-flex items-center justify-center">
              <Clock size={14} />
            </span>
          </div>
          <div className="text-[19px] md:text-[22px] leading-none font-extrabold tracking-tight tabular-nums text-orange-700">
            {stats.critical15} <span className="text-sm font-bold text-amber-600">/ {stats.upcoming60}</span>
          </div>
          <div className="text-[11px] text-[var(--spc-view-muted,#64748b)] mt-1">IST auto-alert active</div>
        </div>

        <div className="bg-[var(--spc-view-surface,#fff)] border border-solid border-[var(--spc-view-border,#e2e8f0)] rounded-xl px-3 py-2 md:px-3.5 md:py-2.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] hover:shadow-md transition-all duration-150">
          <div className="flex justify-between items-center gap-1.5 mb-1">
            <span className="text-[10.5px] font-semibold uppercase tracking-wider leading-tight text-[var(--spc-view-muted,#64748b)]">Asset Valuation</span>
            <span className="w-6 h-6 shrink-0 rounded-lg bg-blue-50 text-blue-600 inline-flex items-center justify-center">
              <Laptop size={14} />
            </span>
          </div>
          <div className="text-[16px] md:text-[18px] leading-tight font-extrabold tracking-tight tabular-nums break-words text-[var(--spc-view-text,#0f172a)]">{formatINR(stats.totalAssetVal)}</div>
          <div className="text-[11px] text-[var(--spc-view-muted,#64748b)] mt-1 tabular-nums">
            {stats.assignedAssets} Assigned · {stats.availableAssets} Pool · {stats.inRepairAssets} Repair{stats.simPoolOtherAssets > 0 ? ` · ${stats.simPoolOtherAssets} SIM/Hold` : ''}
          </div>
        </div>

        {availableTabs.includes('monthly_billing') && (
          <button
            type="button"
            onClick={() => onGoTab('monthly_billing')}
            className={`col-span-2 md:col-span-1 text-left cursor-pointer border border-solid rounded-xl px-3 py-2 md:px-3.5 md:py-2.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] hover:shadow-md transition-all duration-150 ${
              stats.outstandingBillsTotal > 0 ? 'bg-amber-50/70 border-amber-300' : 'bg-[var(--spc-view-surface,#fff)] border-[var(--spc-view-border,#e2e8f0)]'
            }`}
          >
            <div className="flex justify-between items-center gap-1.5 mb-1">
              <span className="text-[10.5px] font-bold uppercase tracking-wider leading-tight text-amber-800">Monthly Bills Due</span>
              <span className="w-6 h-6 shrink-0 rounded-lg bg-amber-100/90 text-amber-700 inline-flex items-center justify-center">
                <Receipt size={14} />
              </span>
            </div>
            <div className={`text-[16px] md:text-[18px] leading-tight font-extrabold tracking-tight tabular-nums break-words ${stats.outstandingBillsTotal > 0 ? 'text-red-700' : 'text-emerald-600'}`}>{formatINR(stats.outstandingBillsTotal, 2)}</div>
            <div className="text-[11px] text-[var(--spc-view-muted,#64748b)] mt-1 tabular-nums">
              {stats.unpaidBillsCount} unpaid · {billingAccounts.length} Account(s)
            </div>
          </button>
        )}
      </div>

      {/* Main Two-Column Owner Panel */}
      {(items.length > 0 || assets.length > 0) && <section className={styles.summary}>
        <details><summary>Documents and assets by branch</summary>
          {groupCounts([...items, ...assets], r => branchLabel(r.branch_name, branches))}
        </details>
        <details><summary>Records by category</summary>
          {groupCounts([...items, ...assets], r => r.category || r.asset_category)}
        </details>
      </section>}

      <div className="grid grid-cols-1 gap-2.5 md:grid-cols-[repeat(auto-fit,minmax(340px,1fr))] md:gap-3">
        {/* Upcoming Renewals Watchlist */}
        <div className="bg-[var(--spc-view-surface,#fff)] border border-solid border-[var(--spc-view-border,#e2e8f0)] rounded-xl p-3 shadow-[0_1px_2px_rgba(15,23,42,0.04)] flex flex-col">
          <div className="flex justify-between items-center pb-2.5 mb-2.5 border-0 border-b border-solid border-[var(--spc-view-border,#f1f5f9)]">
            <div className="flex items-center gap-2">
              <span className="w-7 h-7 rounded-lg bg-orange-50 text-orange-600 inline-flex items-center justify-center shrink-0">
                <Calendar size={14} />
              </span>
              <h3 className="m-0 text-[13.5px] font-bold text-[var(--spc-view-text,#0f172a)] tracking-tight">
                Upcoming &amp; Overdue Renewals (60d IST · {stats.dueSoonTotal})
              </h3>
            </div>
            {availableTabs.includes('alerts_calendar') && (
              <button
                type="button"
                onClick={() => onGoTab('alerts_calendar')}
                className="border border-solid border-[var(--spc-view-border,#cbd5e1)] bg-[var(--spc-view-surface,#fff)] hover:bg-[var(--spc-view-raised,#f8fafc)] text-[var(--spc-view-text,#0f172a)] rounded-lg px-2.5 py-1 text-[11.5px] font-semibold cursor-pointer transition-colors"
              >
                View Calendar
              </button>
            )}
          </div>

          {stats.dueSoon.length === 0 ? (
            <div className="p-6 text-center rounded-xl border border-dashed border-[var(--spc-view-border,#cbd5e1)] bg-[var(--spc-view-raised,#f8fafc)]/50 text-[var(--spc-view-muted,#64748b)] text-xs">
              No expired or upcoming renewals within the next 60 days.
            </div>
          ) : (
            <div className="flex flex-col gap-2 max-h-[55vh] overflow-auto pr-1">
              {stats.dueSoon.map((it) => (
                <div
                  key={it.id}
                  className="flex justify-between items-center gap-2.5 px-3 py-2 rounded-xl border border-solid transition-shadow hover:shadow-sm"
                  style={{
                    borderColor: it.health.border,
                    background: it.health.bg,
                  }}
                >
                  <div>
                    <div className="font-bold text-xs text-slate-900">{it.title}</div>
                    <div className="text-[11px] text-slate-600 mt-0.5 tabular-nums">
                      {it.category} · {it.branch_name} · Expiry {formatISTDate(it.expiry_date)}
                    </div>
                  </div>
                  <span className="px-2 py-0.5 rounded-full bg-white/80 text-[10.5px] font-extrabold whitespace-nowrap tabular-nums" style={{ color: it.health.color }}>
                    {it.health.label}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Quick Owner Actions & Exports */}
        <div className="bg-[var(--spc-view-surface,#fff)] border border-solid border-[var(--spc-view-border,#e2e8f0)] rounded-xl p-3 shadow-[0_1px_2px_rgba(15,23,42,0.04)] flex flex-col">
          <div className="pb-2.5 mb-2.5 border-0 border-b border-solid border-[var(--spc-view-border,#f1f5f9)]">
            <h3 className="m-0 text-[13.5px] font-bold text-[var(--spc-view-text,#0f172a)] tracking-tight">Quick Owner Controls</h3>
          </div>
          <div className="grid grid-cols-2 gap-2">
            {availableTabs.includes('compliance_vault') && (
              <button type="button" onClick={() => onGoTab('compliance_vault')} className="p-2.5 rounded-xl border border-solid border-[var(--spc-view-border,#e2e8f0)] bg-[var(--spc-view-raised,#f8fafc)]/60 hover:bg-[var(--spc-view-surface,#fff)] hover:border-teal-300 hover:shadow-sm text-left cursor-pointer transition-all duration-150">
                <span className="w-7 h-7 rounded-lg bg-teal-50 text-teal-700 inline-flex items-center justify-center"><FileText size={14} /></span>
                <div className="font-bold text-xs text-[var(--spc-view-text,#0f172a)] mt-1.5">Licenses &amp; Statutory</div>
                <div className="text-[11px] text-[var(--spc-view-muted,#64748b)] mt-0.5">GST, ISO, FSSAI, NOC, DSC</div>
              </button>
            )}
            {availableTabs.includes('contracts_renewals') && (
              <button type="button" onClick={() => onGoTab('contracts_renewals')} className="p-2.5 rounded-xl border border-solid border-[var(--spc-view-border,#e2e8f0)] bg-[var(--spc-view-raised,#f8fafc)]/60 hover:bg-[var(--spc-view-surface,#fff)] hover:border-indigo-300 hover:shadow-sm text-left cursor-pointer transition-all duration-150">
                <span className="w-7 h-7 rounded-lg bg-indigo-50 text-indigo-600 inline-flex items-center justify-center"><ShieldCheck size={14} /></span>
                <div className="font-bold text-xs text-[var(--spc-view-text,#0f172a)] mt-1.5">Contracts &amp; Rent</div>
                <div className="text-[11px] text-[var(--spc-view-muted,#64748b)] mt-0.5">Lease, Insurance, AMC, SaaS</div>
              </button>
            )}
            {availableTabs.includes('monthly_billing') && (
              <button type="button" onClick={() => onGoTab('monthly_billing')} className="p-2.5 rounded-xl border border-solid border-amber-200 bg-amber-50/70 hover:bg-amber-50 hover:border-amber-300 hover:shadow-sm text-left cursor-pointer transition-all duration-150">
                <span className="w-7 h-7 rounded-lg bg-amber-100 text-amber-700 inline-flex items-center justify-center"><Receipt size={14} /></span>
                <div className="font-bold text-xs mt-1.5 text-amber-900">Monthly Telecom Bills</div>
                <div className="text-[11px] text-amber-700 mt-0.5">Airtel / Vi / Jio / Utility</div>
              </button>
            )}
            {availableTabs.includes('assets_register') && (
              <button type="button" onClick={() => onGoTab('assets_register')} className="p-2.5 rounded-xl border border-solid border-[var(--spc-view-border,#e2e8f0)] bg-[var(--spc-view-raised,#f8fafc)]/60 hover:bg-[var(--spc-view-surface,#fff)] hover:border-blue-300 hover:shadow-sm text-left cursor-pointer transition-all duration-150">
                <span className="w-7 h-7 rounded-lg bg-blue-50 text-blue-600 inline-flex items-center justify-center"><Laptop size={14} /></span>
                <div className="font-bold text-xs text-[var(--spc-view-text,#0f172a)] mt-1.5">Company Assets</div>
                <div className="text-[11px] text-[var(--spc-view-muted,#64748b)] mt-0.5">QR Tags, Laptops, SIM, Fleet</div>
              </button>
            )}
            {availableTabs.includes('asset_custody') && (
              <button type="button" onClick={() => onGoTab('asset_custody')} className="p-2.5 rounded-xl border border-solid border-[var(--spc-view-border,#e2e8f0)] bg-[var(--spc-view-raised,#f8fafc)]/60 hover:bg-[var(--spc-view-surface,#fff)] hover:border-teal-300 hover:shadow-sm text-left cursor-pointer transition-all duration-150">
                <span className="w-7 h-7 rounded-lg bg-teal-50 text-teal-700 inline-flex items-center justify-center"><ArrowRightLeft size={14} /></span>
                <div className="font-bold text-xs text-[var(--spc-view-text,#0f172a)] mt-1.5">Issue &amp; Custody</div>
                <div className="text-[11px] text-[var(--spc-view-muted,#64748b)] mt-0.5">Employee Holdings &amp; QR Sign</div>
              </button>
            )}
            {availableTabs.includes('maintenance_logs') && (
              <button type="button" onClick={() => onGoTab('maintenance_logs')} className="p-2.5 rounded-xl border border-solid border-[var(--spc-view-border,#e2e8f0)] bg-[var(--spc-view-raised,#f8fafc)]/60 hover:bg-[var(--spc-view-surface,#fff)] hover:border-amber-300 hover:shadow-sm text-left cursor-pointer transition-all duration-150">
                <span className="w-7 h-7 rounded-lg bg-amber-50 text-amber-700 inline-flex items-center justify-center"><Wrench size={14} /></span>
                <div className="font-bold text-xs text-[var(--spc-view-text,#0f172a)] mt-1.5">Maintenance Logs</div>
                <div className="text-[11px] text-[var(--spc-view-muted,#64748b)] mt-0.5">Service, Repair &amp; AMC</div>
              </button>
            )}
            {onExportExcel && (
              <button type="button" onClick={onExportExcel} className="p-2.5 rounded-xl border border-solid border-teal-200 bg-teal-50/70 hover:bg-teal-50 hover:border-teal-300 hover:shadow-sm text-left cursor-pointer transition-all duration-150">
                <span className="w-7 h-7 rounded-lg bg-teal-100 text-teal-700 inline-flex items-center justify-center"><Download size={14} /></span>
                <div className="font-bold text-xs mt-1.5 text-teal-900">Export Master Excel</div>
                <div className="text-[11px] text-teal-700 mt-0.5">Compliance + Assets + Maint</div>
              </button>
            )}
            {onImportExcel && (
              <button type="button" onClick={onImportExcel} className="p-2.5 rounded-xl border border-solid border-blue-200 bg-blue-50/70 hover:bg-blue-50 hover:border-blue-300 hover:shadow-sm text-left cursor-pointer transition-all duration-150">
                <span className="w-7 h-7 rounded-lg bg-blue-100 text-blue-700 inline-flex items-center justify-center"><Upload size={14} /></span>
                <div className="font-bold text-xs mt-1.5 text-blue-900">Import from Excel</div>
                <div className="text-[11px] text-blue-700 mt-0.5">Bulk Upload + Sample Sheet</div>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
