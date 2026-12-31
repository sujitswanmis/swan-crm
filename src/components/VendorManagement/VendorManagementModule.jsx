'use client';

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { Factory, RefreshCw, ExternalLink, AlertTriangle, CheckCircle2 } from 'lucide-react';
import { getVendorWorkspace } from '@/app/actions/vendorManagement';
import { getVendorPhase234Data } from '@/app/actions/vendorPhase234';
import { VENDOR_TABS } from '@/lib/vendorManagement';
import VendorDashboardTab from './tabs/VendorDashboardTab';
import MaterialsCatalogTab from './tabs/MaterialsCatalogTab';
import VendorsMasterTab from './tabs/VendorsMasterTab';
import RateCardsTab from './tabs/RateCardsTab';
import RequisitionsRfqTab from './tabs/RequisitionsRfqTab';
import PurchaseOrdersTab from './tabs/PurchaseOrdersTab';
import ApprovalsInboxTab from './tabs/ApprovalsInboxTab';
import GrnQcTab from './tabs/GrnQcTab';
import DebitNotesReturnsTab from './tabs/DebitNotesReturnsTab';
import InvoicesPaymentsTab from './tabs/InvoicesPaymentsTab';
import AnalyticsScorecardTab from './tabs/AnalyticsScorecardTab';
import NotificationsAuditTab from './tabs/NotificationsAuditTab';
import VendorSetupTab from './tabs/VendorSetupTab';
import styles from './VendorManagement.module.css';

const EMPTY_WS = {
  actor: {},
  tenantId: null,
  settings: {},
  materials: [],
  vendors: [],
  rateCards: [],
  purchaseOrders: [],
  approvals: [],
  dispatches: [],
  grnReceipts: [],
  invoices: [],
  stockLedger: [],
  notificationLogs: [],
  auditLogs: [],
  employees: [],
};

const EMPTY_P234 = {
  requisitions: [], rfqs: [], rfqQuotes: [], debitNotes: [], bankChangeRequests: [], reminderRuns: [],
};

export default function VendorManagementModule({
  tenantId = null,
  initialSubTab = 'dashboard',
  activeSubTab = null,
  onSubTabChange = null,
}) {
  const [subTab, setSubTab] = useState(activeSubTab || initialSubTab || 'dashboard');
  const [loading, setLoading] = useState(true);
  const [schemaPending, setSchemaPending] = useState(false);
  const [p234SchemaPending, setP234SchemaPending] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [toast, setToast] = useState(null);
  const [ws, setWs] = useState(EMPTY_WS);
  const [p234, setP234] = useState(EMPTY_P234);

  useEffect(() => {
    if (activeSubTab && activeSubTab !== subTab) {
      setSubTab(activeSubTab);
    }
  }, [activeSubTab, subTab]);

  const notify = useCallback((text, kind = 'ok') => {
    setToast({ text, kind, id: Date.now() });
    setTimeout(() => {
      setToast((prev) => (prev && prev.text === text ? null : prev));
    }, 4500);
  }, []);

  const loadWorkspace = useCallback(async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const [res, extRes] = await Promise.all([
        getVendorWorkspace(tenantId),
        getVendorPhase234Data(tenantId),
      ]);
      if (!res?.success) {
        if (res?.schemaPending) {
          setSchemaPending(true);
        }
        setErrorMsg(res?.error || 'Unable to load Vendor Management workspace.');
      } else {
        setSchemaPending(false);
        setWs(res.data || EMPTY_WS);
      }
      if (extRes?.success) {
        setP234SchemaPending(false);
        setP234(extRes.data || EMPTY_P234);
      } else if (extRes?.schemaPending) {
        setP234SchemaPending(true);
        setP234(EMPTY_P234);
      }
    } catch (err) {
      setErrorMsg(err?.message || 'Unexpected error while loading Vendor Management.');
    } finally {
      setLoading(false);
    }
  }, [tenantId]);

  useEffect(() => {
    loadWorkspace();
  }, [loadWorkspace]);

  const switchTab = useCallback((id) => {
    setSubTab(id);
    if (typeof onSubTabChange === 'function') onSubTabChange(id);
  }, [onSubTabChange]);

  const pendingApprovalsCount = useMemo(
    () => (ws.approvals || []).filter((a) => a.status === 'PENDING').length,
    [ws.approvals]
  );

  const sharedProps = {
    ws,
    p234,
    tenantId: ws.tenantId || tenantId,
    reload: loadWorkspace,
    notify,
    switchTab,
  };

  return (
    <div className={styles.workspace}>
      <div className={styles.headerBar}>
        <div className={styles.titleGroup}>
          <div className={styles.titleIcon}>
            <Factory size={20} />
          </div>
          <div>
            <h1 className={styles.title}>Vendor Management & Procurement</h1>
            <p className={styles.subtitle}>
              Goods & Services · Multi-Level Slab Approval · Full Vendor Portal · GRN/QC · 3-Way Match
            </p>
          </div>
        </div>
        <div className={styles.headerActions}>
          <a
            href="/vendor-portal"
            target="_blank"
            rel="noopener noreferrer"
            className={styles.btn}
            title="Open standalone Vendor Portal Login"
          >
            <ExternalLink size={14} /> Open Vendor Portal
          </a>
          <button type="button" className={styles.btn} onClick={loadWorkspace} disabled={loading}>
            <RefreshCw size={14} /> {loading ? 'Loading...' : 'Refresh'}
          </button>
        </div>
      </div>

      {toast && (
        <div className={`${styles.banner} ${toast.kind === 'error' ? styles.bannerError : toast.kind === 'warn' ? styles.bannerWarn : styles.bannerOk}`}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
            {toast.kind === 'error' ? <AlertTriangle size={16} /> : <CheckCircle2 size={16} />}
            {toast.text}
          </span>
          <button type="button" className={`${styles.btn} ${styles.btnSm}`} onClick={() => setToast(null)}>Dismiss</button>
        </div>
      )}

      {schemaPending && (
        <div className={`${styles.banner} ${styles.bannerWarn}`}>
          <div>
            <strong>Database Setup Required:</strong> Run <code>migrations/91_vendor_management.sql</code> in Supabase SQL Editor, then click Refresh.
          </div>
          <button type="button" className={`${styles.btn} ${styles.btnPrimary} ${styles.btnSm}`} onClick={loadWorkspace}>
            Retry After SQL
          </button>
        </div>
      )}

      {!schemaPending && p234SchemaPending && (
        <div className={`${styles.banner} ${styles.bannerWarn}`}>
          <span><strong>Phase 2–4 SQL Pending:</strong> Run <code>migrations/92_vendor_management_phase234.sql</code> in Supabase SQL Editor to enable PR/RFQ, Debit Notes, Scorecard & Reminders.</span>
        </div>
      )}

      {errorMsg && !schemaPending && (
        <div className={`${styles.banner} ${styles.bannerError}`}>
          <span>{errorMsg}</span>
        </div>
      )}

      <div className={styles.tabBar} role="tablist">
        {VENDOR_TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={subTab === t.id}
            className={`${styles.tabBtn} ${subTab === t.id ? styles.tabBtnActive : ''}`}
            onClick={() => switchTab(t.id)}
          >
            {t.label}
            {t.id === 'approvals' && pendingApprovalsCount > 0 && (
              <span className={styles.tabBadge}>{pendingApprovalsCount}</span>
            )}
          </button>
        ))}
      </div>

      {subTab === 'dashboard' && <VendorDashboardTab {...sharedProps} />}
      {subTab === 'materials' && <MaterialsCatalogTab {...sharedProps} />}
      {subTab === 'vendors' && <VendorsMasterTab {...sharedProps} />}
      {subTab === 'rate_cards' && <RateCardsTab {...sharedProps} />}
      {subTab === 'requisitions_rfq' && <RequisitionsRfqTab {...sharedProps} />}
      {subTab === 'purchase_orders' && <PurchaseOrdersTab {...sharedProps} />}
      {subTab === 'approvals' && <ApprovalsInboxTab {...sharedProps} />}
      {subTab === 'grn_qc' && <GrnQcTab {...sharedProps} />}
      {subTab === 'debit_notes' && <DebitNotesReturnsTab {...sharedProps} />}
      {subTab === 'invoices_payments' && <InvoicesPaymentsTab {...sharedProps} />}
      {subTab === 'analytics_scorecard' && <AnalyticsScorecardTab {...sharedProps} />}
      {subTab === 'notifications_audit' && <NotificationsAuditTab {...sharedProps} />}
      {subTab === 'setup' && <VendorSetupTab {...sharedProps} />}
    </div>
  );
}
