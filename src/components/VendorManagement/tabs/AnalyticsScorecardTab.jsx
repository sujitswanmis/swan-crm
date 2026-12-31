'use client';

import React, { useMemo, useState } from 'react';
import { RefreshCw, Download, Sparkles } from 'lucide-react';
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, CartesianGrid } from 'recharts';
import { recomputeVendorScorecards, generateLowStockAutoPr } from '@/app/actions/vendorPhase234';
import { formatCurrencyINR } from '@/lib/vendorManagement';
import { buildLowStockPrSuggestions, computePayableAging, computeSpendAnalytics } from '@/lib/vendorPhase234';
import { downloadGstBookReadyPack } from '@/lib/vendorExcelUtils';
import styles from '../VendorManagement.module.css';

export default function AnalyticsScorecardTab({ ws, p234, tenantId, reload, notify }) {
  const [busy, setBusy] = useState(false);

  const spend = useMemo(() => computeSpendAnalytics({
    purchaseOrders: ws.purchaseOrders || [],
    vendors: ws.vendors || [],
    rfqs: p234?.rfqs || [],
    debitNotes: p234?.debitNotes || [],
  }), [ws.purchaseOrders, ws.vendors, p234]);

  const aging = useMemo(() => computePayableAging(ws.invoices || []), [ws.invoices]);
  const lowStockSuggestions = useMemo(() => buildLowStockPrSuggestions(ws.materials || [], ws.purchaseOrders || []), [ws.materials, ws.purchaseOrders]);

  const handleRecompute = async () => {
    setBusy(true);
    const res = await recomputeVendorScorecards(tenantId);
    setBusy(false);
    if (!res?.success) return notify(res?.error || 'Recompute failed', 'error');
    notify(`Updated scorecards for ${res.updated} vendor(s)!`);
    await reload();
  };

  const handleExportGst = async () => {
    await downloadGstBookReadyPack({
      invoices: ws.invoices || [],
      vendors: ws.vendors || [],
      purchaseOrders: ws.purchaseOrders || [],
      debitNotes: p234?.debitNotes || [],
    });
    notify('GST-Book-Ready Excel Pack downloaded!');
  };

  const handleAutoPr = async () => {
    setBusy(true);
    const res = await generateLowStockAutoPr(tenantId);
    setBusy(false);
    if (!res?.success) return notify(res?.error || 'No low-stock suggestions', 'warn');
    notify(`Auto-PR ${res.data.pr_number} generated!`);
    await reload();
  };

  const ratedVendors = useMemo(() => [...(ws.vendors || [])].sort((a, b) => Number(b.rating_score || 0) - Number(a.rating_score || 0)), [ws.vendors]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div className={styles.panel}>
        <div className={styles.panelHeader}>
          <h3 className={styles.panelTitle}>Spend, Savings & Payable Aging Intelligence</h3>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button type="button" className={styles.btn} onClick={handleExportGst}><Download size={14} /> GST-Book-Ready Export (.xlsx)</button>
            <button type="button" className={`${styles.btn} ${styles.btnPrimary}`} disabled={busy} onClick={handleRecompute}>
              <RefreshCw size={14} /> Recompute Vendor Scorecards
            </button>
          </div>
        </div>
        <div className={styles.panelBody}>
          <div className={styles.kpiGrid}>
            <div className={styles.kpiCard}><div className={styles.kpiLabel}>Total PO Spend</div><div className={styles.kpiValue} style={{ fontSize: 19 }}>{formatCurrencyINR(spend.totalSpend)}</div></div>
            <div className={styles.kpiCard}><div className={styles.kpiLabel}>RFQ Negotiation Savings</div><div className={styles.kpiValue} style={{ fontSize: 19, color: '#15803d' }}>{formatCurrencyINR(spend.totalSavings)}</div></div>
            <div className={styles.kpiCard}><div className={styles.kpiLabel}>Debit Note Recovery</div><div className={styles.kpiValue} style={{ fontSize: 19, color: '#0369a1' }}>{formatCurrencyINR(spend.totalDebitRecovery)}</div></div>
            <div className={styles.kpiCard}><div className={styles.kpiLabel}>Outstanding Payables</div><div className={styles.kpiValue} style={{ fontSize: 19, color: '#b45309' }}>{formatCurrencyINR(aging.totalOutstanding)}</div><div className={styles.kpiMeta}>{aging.overdueCount} overdue · {aging.msmeOverdueCount} MSME overdue</div></div>
          </div>

          <div className={styles.kpiGrid} style={{ marginTop: 12 }}>
            {Object.values(aging.buckets).map((b) => (
              <div key={b.label} className={styles.kpiCard} style={{ padding: 12 }}>
                <div className={styles.kpiLabel}>Aging {b.label}</div>
                <div style={{ fontWeight: 800, fontSize: 16, marginTop: 4 }}>{formatCurrencyINR(b.amount)}</div>
                <div className={styles.kpiMeta}>{b.count} unpaid bill(s)</div>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className={styles.twoCol}>
        <div className={styles.panel}>
          <div className={styles.panelHeader}><h3 className={styles.panelTitle}>Monthly Procurement Spend</h3></div>
          <div className={styles.panelBody} style={{ height: 260 }}>
            {spend.monthlySeries.length === 0 ? (
              <div className={styles.emptyState}>No PO spend data yet.</div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={spend.monthlySeries}>
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis dataKey="month" fontSize={11} />
                  <YAxis fontSize={11} />
                  <Tooltip formatter={(val) => formatCurrencyINR(val)} />
                  <Bar dataKey="amount" fill="#d97706" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        <div className={styles.panel}>
          <div className={styles.panelHeader}><h3 className={styles.panelTitle}>Top Vendors by Spend</h3></div>
          <div className={styles.panelBody} style={{ height: 260 }}>
            {spend.topVendors.length === 0 ? (
              <div className={styles.emptyState}>No vendor spend yet.</div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={spend.topVendors} layout="vertical">
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis type="number" fontSize={11} />
                  <YAxis type="category" dataKey="name" width={120} fontSize={11} />
                  <Tooltip formatter={(val) => formatCurrencyINR(val)} />
                  <Bar dataKey="amount" fill="#0f766e" radius={[0, 6, 6, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>
      </div>

      {/* Vendor Auto-Scorecard Table */}
      <div className={styles.panel}>
        <div className={styles.panelHeader}><h3 className={styles.panelTitle}>Vendor Performance Auto-Scorecard (0–5 ⭐)</h3></div>
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead><tr><th>Vendor</th><th>Score</th><th>On-Time Delivery</th><th>QC Pass %</th><th>Invoice Accuracy</th><th>RFQ Response</th><th>POs</th></tr></thead>
            <tbody>
              {ratedVendors.length === 0 ? (
                <tr><td colSpan={7} className={styles.emptyState}>No vendors yet.</td></tr>
              ) : ratedVendors.map((v) => (
                <tr key={v.id}>
                  <td><strong>{v.company_name}</strong><div style={{ fontSize: 11, color: '#64748b' }}>{v.vendor_code}</div></td>
                  <td><strong>{Number(v.rating_score || 0).toFixed(2)} ⭐</strong></td>
                  <td>{Number(v.score_otd_pct || 0).toFixed(1)}%</td>
                  <td>{Number(v.score_qc_pct || 0).toFixed(1)}%</td>
                  <td>{Number(v.score_invoice_acc_pct || 0).toFixed(1)}%</td>
                  <td>{Number(v.score_rfq_resp_hrs || 0) > 0 ? `${v.score_rfq_resp_hrs}h` : '-'}</td>
                  <td>{v.score_total_pos || 0}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Low-Stock Auto-PR Suggestions (MRP Bridge) */}
      <div className={styles.panel}>
        <div className={styles.panelHeader}>
          <h3 className={styles.panelTitle}>Low-Stock Auto-PR Suggestions / MRP Supply Bridge ({lowStockSuggestions.length})</h3>
          {lowStockSuggestions.some((s) => !s.has_open_po) && (
            <button type="button" className={`${styles.btn} ${styles.btnPrimary} ${styles.btnSm}`} disabled={busy} onClick={handleAutoPr}>
              <Sparkles size={12} /> Generate Auto-PR Now
            </button>
          )}
        </div>
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead><tr><th>Material</th><th>Current / Min</th><th>Suggested Order</th><th>Est. Value</th><th>Open PO?</th></tr></thead>
            <tbody>
              {lowStockSuggestions.length === 0 ? (
                <tr><td colSpan={5} className={styles.emptyState}>All tracked materials are above minimum stock level!</td></tr>
              ) : lowStockSuggestions.map((s) => (
                <tr key={s.material_id}>
                  <td><strong>{s.item_code}</strong> — {s.name}</td>
                  <td style={{ color: '#dc2626', fontWeight: 700 }}>{s.current_stock} / {s.min_stock_level} {s.uom}</td>
                  <td><strong>{s.suggested_qty} {s.uom}</strong></td>
                  <td>{formatCurrencyINR(s.estimated_total)}</td>
                  <td>{s.has_open_po ? <span className={styles.badge} style={{ background: '#dcfce7', color: '#166534' }}>PO Active</span> : <span className={styles.badge} style={{ background: '#fef3c7', color: '#92400e' }}>Reorder Needed</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
