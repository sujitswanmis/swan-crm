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
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {/* Exit Clearance Radar Alert (High Priority Owner Governance) */}
      {exitClearanceAlerts.length > 0 && (
        <div style={{ background: '#fef2f2', border: '1.5px solid #fca5a5', borderRadius: 12, padding: 14, color: '#991b1b' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 800, fontSize: 14 }}>
              <UserX size={18} />
              Exit Clearance Radar: {exitClearanceAlerts.length} Company Asset(s) Still Held by Inactive / Resigned Staff!
            </div>
            {availableTabs.includes('asset_custody') && (
              <button
                type="button"
                onClick={() => onGoTab('asset_custody')}
                style={{ padding: '6px 12px', borderRadius: 8, border: 'none', background: '#dc2626', color: '#fff', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}
              >
                Recover Assets Now
              </button>
            )}
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 10 }}>
            {exitClearanceAlerts.map(({ asset, employeeInfo }) => (
              <div key={asset.id} style={{ background: '#ffffff', border: '1px solid #fecaca', borderRadius: 8, padding: '6px 10px', fontSize: 12 }}>
                <strong>{asset.asset_tag}</strong> ({asset.asset_name}) — held by <strong>{asset.assigned_emp_name}</strong> ({employeeInfo.emp_status})
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Traffic-Light KPI Grid */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 12 }}>
        <div style={{ background: 'var(--spc-view-surface, #fff)', border: '1px solid var(--spc-view-border, #e2e8f0)', borderRadius: 12, padding: 16 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
            <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--spc-view-muted, #64748b)' }}>Compliance Health Score</span>
            <ShieldCheck size={18} color={stats.score >= 85 ? '#059669' : '#d97706'} />
          </div>
          <div style={{ fontSize: 24, fontWeight: 900, color: stats.score >= 85 ? '#059669' : '#d97706' }}>{stats.score === null ? "—" : `${stats.score}%`}</div>
          <div style={{ fontSize: 11, color: 'var(--spc-view-muted, #64748b)', marginTop: 3 }}>
            {items.length} tracked documents & contracts
          </div>
        </div>

        <div style={{ background: stats.expired > 0 ? '#fef2f2' : 'var(--spc-view-surface, #fff)', border: `1px solid ${stats.expired > 0 ? '#fecaca' : 'var(--spc-view-border, #e2e8f0)'}`, borderRadius: 12, padding: 16 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
            <span style={{ fontSize: 12, fontWeight: 700, color: '#b91c1c' }}>Expired / Overdue</span>
            <AlertTriangle size={18} color="#dc2626" />
          </div>
          <div style={{ fontSize: 24, fontWeight: 900, color: '#b91c1c' }}>{stats.expired}</div>
          <div style={{ fontSize: 11, color: '#991b1b', marginTop: 3 }}>Immediate renewal required</div>
        </div>

        <div style={{ background: 'var(--spc-view-surface, #fff)', border: '1px solid var(--spc-view-border, #e2e8f0)', borderRadius: 12, padding: 16 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
            <span style={{ fontSize: 12, fontWeight: 700, color: '#c2410c' }}>Expiring ≤ 15 / 60 Days</span>
            <Clock size={18} color="#ea580c" />
          </div>
          <div style={{ fontSize: 24, fontWeight: 900, color: '#c2410c' }}>
            {stats.critical15} <span style={{ fontSize: 14, color: '#a16207' }}>/ {stats.upcoming60}</span>
          </div>
          <div style={{ fontSize: 11, color: 'var(--spc-view-muted, #64748b)', marginTop: 3 }}>IST auto-alert pipeline active</div>
        </div>

        <div style={{ background: 'var(--spc-view-surface, #fff)', border: '1px solid var(--spc-view-border, #e2e8f0)', borderRadius: 12, padding: 16 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
            <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--spc-view-muted, #64748b)' }}>Company Asset Valuation</span>
            <Laptop size={18} color="#2563eb" />
          </div>
          <div style={{ fontSize: 22, fontWeight: 800, color: 'var(--spc-view-ink, #0f172a)' }}>{formatINR(stats.totalAssetVal)}</div>
          <div style={{ fontSize: 11, color: 'var(--spc-view-muted, #64748b)', marginTop: 3 }}>
            {stats.assignedAssets} Assigned · {stats.availableAssets} Pool · {stats.inRepairAssets} Repair{stats.simPoolOtherAssets > 0 ? ` · ${stats.simPoolOtherAssets} SIM/Hold` : ''}
          </div>
        </div>

        {availableTabs.includes('monthly_billing') && (
          <button
            type="button"
            onClick={() => onGoTab('monthly_billing')}
            style={{ textAlign: 'left', cursor: 'pointer', background: stats.outstandingBillsTotal > 0 ? '#fffbeb' : 'var(--spc-view-surface, #fff)', border: `1px solid ${stats.outstandingBillsTotal > 0 ? '#fcd34d' : 'var(--spc-view-border, #e2e8f0)'}`, borderRadius: 12, padding: 16 }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
              <span style={{ fontSize: 12, fontWeight: 700, color: '#92400e' }}>Outstanding Monthly Bills</span>
              <Receipt size={18} color="#b45309" />
            </div>
            <div style={{ fontSize: 22, fontWeight: 900, color: stats.outstandingBillsTotal > 0 ? '#b91c1c' : '#059669' }}>{formatINR(stats.outstandingBillsTotal, 2)}</div>
            <div style={{ fontSize: 11, color: '#64748b', marginTop: 3 }}>
              {stats.unpaidBillsCount} unpaid · {billingAccounts.length} Billing Account(s)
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
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: 16 }}>
        {/* Upcoming Renewals Watchlist */}
        <div style={{ background: 'var(--spc-view-surface, #fff)', border: '1px solid var(--spc-view-border, #e2e8f0)', borderRadius: 12, padding: 16 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
              <Calendar size={16} color="#ea580c" />
              <h3 style={{ margin: 0, fontSize: 15, fontWeight: 700 }}>
                Upcoming & Overdue Renewals (60 Days IST{` · ${stats.dueSoonTotal}`})
              </h3>
            </div>
            {availableTabs.includes('alerts_calendar') && (
              <button
                type="button"
                onClick={() => onGoTab('alerts_calendar')}
                style={{ border: '1px solid var(--spc-view-border, #cbd5e1)', background: 'transparent', borderRadius: 7, padding: '4px 10px', fontSize: 11, fontWeight: 700, cursor: 'pointer' }}
              >
                View Calendar
              </button>
            )}
          </div>

          {stats.dueSoon.length === 0 ? (
            <div style={{ padding: 24, textAlign: 'center', color: 'var(--spc-view-muted, #64748b)', fontSize: 13 }}>
              No expired or upcoming renewals within the next 60 days.
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, maxHeight: '45vh', overflow: 'auto' }}>
              {stats.dueSoon.map((it) => (
                <div
                  key={it.id}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: 10,
                    padding: '9px 12px',
                    borderRadius: 9,
                    border: `1px solid ${it.health.border}`,
                    background: it.health.bg,
                  }}
                >
                  <div>
                    <div style={{ fontWeight: 700, fontSize: 13, color: '#0f172a' }}>{it.title}</div>
                    <div style={{ fontSize: 11, color: '#475569' }}>
                      {it.category} · {it.branch_name} · Expiry {formatISTDate(it.expiry_date)}
                    </div>
                  </div>
                  <span style={{ fontSize: 11, fontWeight: 800, color: it.health.color, whiteSpace: 'nowrap' }}>
                    {it.health.label}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Quick Owner Actions & Exports */}
        <div style={{ background: 'var(--spc-view-surface, #fff)', border: '1px solid var(--spc-view-border, #e2e8f0)', borderRadius: 12, padding: 16, display: 'flex', flexDirection: 'column', gap: 12 }}>
          <h3 style={{ margin: 0, fontSize: 15, fontWeight: 700 }}>Quick Owner Controls</h3>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            {availableTabs.includes('compliance_vault') && (
              <button type="button" onClick={() => onGoTab('compliance_vault')} style={{ padding: 12, borderRadius: 10, border: '1px solid var(--spc-view-border, #cbd5e1)', background: 'var(--spc-view-bg, #f8fafc)', textAlign: 'left', cursor: 'pointer' }}>
                <FileText size={16} color="#0f766e" />
                <div style={{ fontWeight: 700, fontSize: 13, marginTop: 6 }}>Licenses & Statutory</div>
                <div style={{ fontSize: 11, color: 'var(--spc-view-muted, #64748b)' }}>GST, ISO, FSSAI, NOC, DSC</div>
              </button>
            )}
            {availableTabs.includes('contracts_renewals') && (
              <button type="button" onClick={() => onGoTab('contracts_renewals')} style={{ padding: 12, borderRadius: 10, border: '1px solid var(--spc-view-border, #cbd5e1)', background: 'var(--spc-view-bg, #f8fafc)', textAlign: 'left', cursor: 'pointer' }}>
                <ShieldCheck size={16} color="#4f46e5" />
                <div style={{ fontWeight: 700, fontSize: 13, marginTop: 6 }}>Contracts & Rent</div>
                <div style={{ fontSize: 11, color: 'var(--spc-view-muted, #64748b)' }}>Lease, Insurance, AMC, SaaS</div>
              </button>
            )}
            {availableTabs.includes('monthly_billing') && (
              <button type="button" onClick={() => onGoTab('monthly_billing')} style={{ padding: 12, borderRadius: 10, border: '1px solid #f59e0b', background: '#fffbeb', textAlign: 'left', cursor: 'pointer' }}>
                <Receipt size={16} color="#b45309" />
                <div style={{ fontWeight: 700, fontSize: 13, marginTop: 6, color: '#92400e' }}>Monthly Telecom Bills</div>
                <div style={{ fontSize: 11, color: '#b45309' }}>Airtel / Vi / Jio / Utility</div>
              </button>
            )}
            {availableTabs.includes('assets_register') && (
              <button type="button" onClick={() => onGoTab('assets_register')} style={{ padding: 12, borderRadius: 10, border: '1px solid var(--spc-view-border, #cbd5e1)', background: 'var(--spc-view-bg, #f8fafc)', textAlign: 'left', cursor: 'pointer' }}>
                <Laptop size={16} color="#2563eb" />
                <div style={{ fontWeight: 700, fontSize: 13, marginTop: 6 }}>Company Assets</div>
                <div style={{ fontSize: 11, color: 'var(--spc-view-muted, #64748b)' }}>QR Tags, Laptops, SIM, Fleet</div>
              </button>
            )}
            {availableTabs.includes('asset_custody') && (
              <button type="button" onClick={() => onGoTab('asset_custody')} style={{ padding: 12, borderRadius: 10, border: '1px solid var(--spc-view-border, #cbd5e1)', background: 'var(--spc-view-bg, #f8fafc)', textAlign: 'left', cursor: 'pointer' }}>
                <ArrowRightLeft size={16} color="#0f766e" />
                <div style={{ fontWeight: 700, fontSize: 13, marginTop: 6 }}>Issue &amp; Custody</div>
                <div style={{ fontSize: 11, color: 'var(--spc-view-muted, #64748b)' }}>Employee Holdings &amp; QR Sign</div>
              </button>
            )}
            {availableTabs.includes('maintenance_logs') && (
              <button type="button" onClick={() => onGoTab('maintenance_logs')} style={{ padding: 12, borderRadius: 10, border: '1px solid var(--spc-view-border, #cbd5e1)', background: 'var(--spc-view-bg, #f8fafc)', textAlign: 'left', cursor: 'pointer' }}>
                <Wrench size={16} color="#b45309" />
                <div style={{ fontWeight: 700, fontSize: 13, marginTop: 6 }}>Maintenance Logs</div>
                <div style={{ fontSize: 11, color: 'var(--spc-view-muted, #64748b)' }}>Service, Repair &amp; AMC</div>
              </button>
            )}
            {onExportExcel && (
              <button type="button" onClick={onExportExcel} style={{ padding: 12, borderRadius: 10, border: '1px solid #0f766e', background: '#f0fdfa', textAlign: 'left', cursor: 'pointer' }}>
                <Download size={16} color="#0f766e" />
                <div style={{ fontWeight: 700, fontSize: 13, marginTop: 6, color: '#0f766e' }}>Export Master Excel</div>
                <div style={{ fontSize: 11, color: '#0f766e' }}>Compliance + Assets + Maint</div>
              </button>
            )}
            {onImportExcel && (
              <button type="button" onClick={onImportExcel} style={{ padding: 12, borderRadius: 10, border: '1px solid #1e3a8a', background: '#eff6ff', textAlign: 'left', cursor: 'pointer' }}>
                <Upload size={16} color="#1e3a8a" />
                <div style={{ fontWeight: 700, fontSize: 13, marginTop: 6, color: '#1e3a8a' }}>Import from Excel</div>
                <div style={{ fontSize: 11, color: '#1e3a8a' }}>Bulk Upload + Sample Sheet</div>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
