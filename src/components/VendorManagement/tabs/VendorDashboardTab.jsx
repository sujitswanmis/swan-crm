'use client';

import React, { useMemo } from 'react';
import { formatCurrencyINR, WORKFLOW_STATUS_META, MATCH_STATUS_META } from '@/lib/vendorManagement';
import styles from '../VendorManagement.module.css';

export default function VendorDashboardTab({ ws, switchTab }) {
  const stats = useMemo(() => {
    const vendors = ws.vendors || [];
    const materials = ws.materials || [];
    const pos = ws.purchaseOrders || [];
    const invoices = ws.invoices || [];
    const approvals = ws.approvals || [];

    const today = new Date().toISOString().slice(0, 10);
    const activeVendors = vendors.filter((v) => v.onboarding_stage === 'S03').length;
    const portalEnabled = vendors.filter((v) => v.portal_enabled).length;
    const lowStock = materials.filter((m) => m.track_stock && Number(m.min_stock_level) > 0 && Number(m.current_stock) <= Number(m.min_stock_level));
    const pendingApprovals = approvals.filter((a) => a.status === 'PENDING').length;
    const openPos = pos.filter((p) => !['COMPLETED', 'CANCELLED', 'REJECTED'].includes(p.workflow_status));
    const overduePos = openPos.filter((p) => p.expected_delivery_date && p.expected_delivery_date < today);
    const totalPoValue = pos.filter((p) => !['CANCELLED', 'REJECTED'].includes(p.workflow_status)).reduce((s, p) => s + Number(p.grand_total || 0), 0);
    const heldInvoices = invoices.filter((i) => i.payment_hold || i.payment_status === 'ON_HOLD');
    const unpaidTotal = invoices.filter((i) => i.payment_status !== 'PAID').reduce((s, i) => s + Math.max(0, Number(i.total_amount || 0) - Number(i.paid_amount || 0)), 0);
    const msmeAlert = invoices.filter((i) => i.payment_status !== 'PAID' && i.msme_due_date && i.msme_due_date <= new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10));

    return {
      totalVendors: vendors.length,
      activeVendors,
      portalEnabled,
      totalMaterials: materials.length,
      lowStock,
      pendingApprovals,
      openPos: openPos.length,
      overduePos,
      totalPoValue,
      heldInvoices,
      unpaidTotal,
      msmeAlert,
      recentPos: pos.slice(0, 6),
    };
  }, [ws]);

  const vendorMap = useMemo(() => Object.fromEntries((ws.vendors || []).map((v) => [v.id, v])), [ws.vendors]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div className={styles.kpiGrid}>
        <div className={styles.kpiCard} style={{ cursor: 'pointer' }} onClick={() => switchTab('vendors')}>
          <div className={styles.kpiLabel}>Approved Vendors</div>
          <div className={styles.kpiValue}>{stats.activeVendors} <span style={{ fontSize: 13, color: '#64748b', fontWeight: 600 }}>/ {stats.totalVendors}</span></div>
          <div className={styles.kpiMeta}>{stats.portalEnabled} with Portal Login active</div>
        </div>
        <div className={styles.kpiCard} style={{ cursor: 'pointer' }} onClick={() => switchTab('materials')}>
          <div className={styles.kpiLabel}>Materials & Services</div>
          <div className={styles.kpiValue}>{stats.totalMaterials}</div>
          <div className={styles.kpiMeta} style={{ color: stats.lowStock.length > 0 ? '#dc2626' : undefined }}>
            {stats.lowStock.length} low-stock alert(s)
          </div>
        </div>
        <div className={styles.kpiCard} style={{ cursor: 'pointer' }} onClick={() => switchTab('approvals')}>
          <div className={styles.kpiLabel}>Pending Approvals</div>
          <div className={styles.kpiValue} style={{ color: stats.pendingApprovals > 0 ? '#b45309' : undefined }}>{stats.pendingApprovals}</div>
          <div className={styles.kpiMeta}>Multi-level slab inbox</div>
        </div>
        <div className={styles.kpiCard} style={{ cursor: 'pointer' }} onClick={() => switchTab('purchase_orders')}>
          <div className={styles.kpiLabel}>Total PO Value</div>
          <div className={styles.kpiValue} style={{ fontSize: 19 }}>{formatCurrencyINR(stats.totalPoValue)}</div>
          <div className={styles.kpiMeta}>{stats.openPos} open · {stats.overduePos.length} overdue</div>
        </div>
        <div className={styles.kpiCard} style={{ cursor: 'pointer' }} onClick={() => switchTab('invoices_payments')}>
          <div className={styles.kpiLabel}>Pending Payables</div>
          <div className={styles.kpiValue} style={{ fontSize: 19 }}>{formatCurrencyINR(stats.unpaidTotal)}</div>
          <div className={styles.kpiMeta} style={{ color: (stats.heldInvoices.length + stats.msmeAlert.length) > 0 ? '#dc2626' : undefined }}>
            {stats.heldInvoices.length} hold · {stats.msmeAlert.length} MSME due ≤7d
          </div>
        </div>
      </div>

      <div className={styles.twoCol}>
        <div className={styles.panel}>
          <div className={styles.panelHeader}>
            <h3 className={styles.panelTitle}>Recent Purchase Orders</h3>
            <button type="button" className={`${styles.btn} ${styles.btnSm}`} onClick={() => switchTab('purchase_orders')}>View All</button>
          </div>
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>PO #</th>
                  <th>Vendor</th>
                  <th>Type</th>
                  <th>Total</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {stats.recentPos.length === 0 ? (
                  <tr><td colSpan={5} className={styles.emptyState}>No Purchase Orders yet. Create your first PO!</td></tr>
                ) : stats.recentPos.map((po) => {
                  const meta = WORKFLOW_STATUS_META[po.workflow_status] || WORKFLOW_STATUS_META.DRAFT;
                  return (
                    <tr key={po.id}>
                      <td><strong>{po.po_number}</strong></td>
                      <td>{vendorMap[po.vendor_id]?.company_name || '-'}</td>
                      <td>{po.order_type}</td>
                      <td>{formatCurrencyINR(po.grand_total)}</td>
                      <td><span className={styles.badge} style={{ color: meta.color, background: meta.bg }}>{meta.label}</span></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        <div className={styles.panel}>
          <div className={styles.panelHeader}>
            <h3 className={styles.panelTitle}>Action Alerts</h3>
          </div>
          <div className={styles.panelBody} style={{ display: 'flex', flexDirection: 'column', gap: 10, fontSize: 13 }}>
            {stats.lowStock.length === 0 && stats.overduePos.length === 0 && stats.heldInvoices.length === 0 && stats.msmeAlert.length === 0 ? (
              <div className={styles.emptyState}>All clear! No urgent procurement alerts right now.</div>
            ) : (
              <>
                {stats.lowStock.slice(0, 4).map((m) => (
                  <div key={m.id} className={`${styles.banner} ${styles.bannerWarn}`} style={{ padding: '8px 12px' }}>
                    <span><strong>Low Stock:</strong> {m.item_code} — {m.name} ({m.current_stock} / min {m.min_stock_level} {m.uom})</span>
                  </div>
                ))}
                {stats.overduePos.slice(0, 4).map((p) => (
                  <div key={p.id} className={`${styles.banner} ${styles.bannerError}`} style={{ padding: '8px 12px' }}>
                    <span><strong>Overdue PO:</strong> {p.po_number} (Due {p.expected_delivery_date}) — {vendorMap[p.vendor_id]?.company_name || ''}</span>
                  </div>
                ))}
                {stats.heldInvoices.slice(0, 4).map((inv) => {
                  const mm = MATCH_STATUS_META[inv.match_status] || MATCH_STATUS_META.PENDING;
                  return (
                    <div key={inv.id} className={`${styles.banner} ${styles.bannerError}`} style={{ padding: '8px 12px' }}>
                      <span><strong>Payment Hold:</strong> {inv.invoice_number} — {mm.label}</span>
                    </div>
                  );
                })}
                {stats.msmeAlert.slice(0, 3).map((inv) => (
                  <div key={`msme-${inv.id}`} className={`${styles.banner} ${styles.bannerWarn}`} style={{ padding: '8px 12px' }}>
                    <span><strong>MSME 45d Due:</strong> {inv.invoice_number} due on {inv.msme_due_date}</span>
                  </div>
                ))}
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
