'use client';

import { MobileTableView, useComplianceView } from './ComplianceRecordTiles';

import styles from './ComplianceAssets.module.css';
import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  ShieldCheck,
  FileText,
  FileSpreadsheet,
  Bell,
  Laptop,
  ArrowRightLeft,
  Wrench,
  History,
  RefreshCw,
  AlertTriangle,
  Download,
  Upload,
  Receipt,
} from 'lucide-react';
import { getComplianceAssetsWorkspace, getComplianceAssetsDelta } from '@/app/actions/complianceAssets';
import { getSubItemPermissions } from '@/utils/permissionUtils';
import { formatISTDateTime } from '@/lib/complianceAssets';
import {
  readComplianceLocalSnapshot,
  saveComplianceLocalSnapshot,
  applyComplianceAssetsDelta,
} from '@/utils/complianceAssetsLocalDb';
import ComplianceDashboardTab from './ComplianceDashboardTab';
import ComplianceVaultTab from './ComplianceVaultTab';
import ContractsRenewalsTab from './ContractsRenewalsTab';
import MonthlyBillingTab from './MonthlyBillingTab';
import AlertsCalendarTab from './AlertsCalendarTab';
import AssetsRegisterTab from './AssetsRegisterTab';
import AssetCustodyTab from './AssetCustodyTab';
import MaintenanceLogsTab from './MaintenanceLogsTab';
import AssetHandoverModal from './AssetHandoverModal';
import AssetCustodyHistoryModal from './AssetCustodyHistoryModal';
import ComplianceExcelImportModal from './ComplianceExcelImportModal';
import { exportComplianceAndAssetsExcel, exportAuditTrailExcel } from './ComplianceAssetsExcelExport';
import StandardTablePagination from '@/components/common/StandardTablePagination';
import { ColumnResizer, useTableColumnResize } from '@/utils/tableColumnResize';
import { STICKY_TH_BASE_STYLE, useComplianceTablePagination } from './useComplianceTableState';

const AUDIT_DEFAULT_WIDTHS = {
  idx: 52,
  ts: 175,
  action: 165,
  actor: 175,
  entity: 140,
  summary: 320,
};
const AUDIT_MIN_WIDTHS = {
  idx: 45,
  ts: 130,
  action: 115,
  actor: 120,
  entity: 100,
  summary: 180,
};

const TABS = [
  { id: 'dashboard', label: '🛡️ Dashboard', icon: ShieldCheck },
  { id: 'compliance_vault', label: '📜 Licenses & Compliance', icon: FileText },
  { id: 'contracts_renewals', label: '📑 Contracts & Renewals', icon: FileSpreadsheet },
  { id: 'monthly_billing', label: '🧾 Monthly Bills', icon: Receipt },
  { id: 'alerts_calendar', label: '🔔 Alerts Calendar', icon: Bell },
  { id: 'assets_register', label: '💻 Company Assets', icon: Laptop },
  { id: 'asset_custody', label: '🤝 Issue & Custody', icon: ArrowRightLeft },
  { id: 'maintenance_logs', label: '🔧 Maintenance Logs', icon: Wrench },
  { id: 'audit_export', label: '📤 Audit & Exports', icon: History },
];

export default function ComplianceAssetsModule({
  tenantId = null,
  adminCompanyFilter = 'All',
  userEmail = '',
  userRole = '',
  moduleAccess = {},
  branches = [],
  initialSubTab = 'dashboard',
  activeSubTab = null,
  onSubTabChange = null,
}) {
  const auditView = useComplianceView('audit');
  const [subTab, setSubTab] = useState(activeSubTab || initialSubTab || 'dashboard');
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [syncMode, setSyncMode] = useState('');
  const [hydratedFromLocal, setHydratedFromLocal] = useState(false);
  const [lastDeltaCount, setLastDeltaCount] = useState(0);
  const [schemaPending, setSchemaPending] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [toast, setToast] = useState(null);
  const [qrAsset, setQrAsset] = useState(null);
  const [historyAsset, setHistoryAsset] = useState(null);
  const [holderReceipt, setHolderReceipt] = useState(null);
  const [qrOptions, setQrOptions] = useState(null);
  const [qrAutoSign, setQrAutoSign] = useState(false);
  const [initialExitFilter] = useState(() =>
    typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('exitFilter') === '1'
  );
  const qrHandledRef = useRef(false);
  const [importDataset, setImportDataset] = useState(null);
  const [auditFrom, setAuditFrom] = useState('');
  const [auditTo, setAuditTo] = useState('');
  const [auditActor, setAuditActor] = useState('');
  const [auditSearch, setAuditSearch] = useState('');
  const [auditActionFilter, setAuditActionFilter] = useState('ALL');

  const [workspace, setWorkspace] = useState({
    perms: { view: true, add: false, edit: false, export: false, manage: false, selfOnly: false, subTabs: {} },
    items: [],
    renewals: [],
    alertLogs: [],
    assets: [],
    myAssets: [],
    custodyLogs: [],
    maintenanceLogs: [],
    auditLogs: [],
    employees: [],
    inactiveDirectory: {},
    exitClearanceAlerts: [],
    customCategories: { licenses: [], contracts: [], assets: [], byKind: {} },
    billingAccounts: [],
    monthlyInvoices: [],
    billingSchemaPending: false,
  });
  const workspaceRef = useRef(workspace);
  useEffect(() => {
    workspaceRef.current = workspace;
  }, [workspace]);
  const syncSeqRef = useRef(0);
  const lastAutoSyncAtRef = useRef(0);

  const userEmailHint = String(userEmail || moduleAccess?._userEmail || '').trim().toLowerCase();

  const onSubTabChangeRef = useRef(onSubTabChange);
  useEffect(() => {
    onSubTabChangeRef.current = onSubTabChange;
  }, [onSubTabChange]);

  const filteredAuditLogs = useMemo(() => {
    const q = auditSearch.trim().toLowerCase();
    const date = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' });
    return (workspace.auditLogs || []).filter((log) => {
      const day = log.created_at && (auditFrom || auditTo) ? date.format(new Date(log.created_at)) : '';
      if ((auditFrom && day < auditFrom) || (auditTo && day > auditTo) || (auditActor && log.actor_name !== auditActor)) return false;
      if (auditActionFilter !== 'ALL' && log.action !== auditActionFilter) return false;
      if (!q) return true;
      return (
        String(log.summary || '').toLowerCase().includes(q) ||
        String(log.actor_name || '').toLowerCase().includes(q) ||
        String(log.action || '').toLowerCase().includes(q) ||
        String(log.entity_type || '').toLowerCase().includes(q)
      );
    });
  }, [workspace.auditLogs, auditSearch, auditActionFilter, auditFrom, auditTo, auditActor]);

  const auditPag = useComplianceTablePagination(filteredAuditLogs, `audit|${auditFrom}|${auditTo}|${auditActor}|${auditSearch}|${auditActionFilter}`);
  const auditResize = useTableColumnResize(
    'crm_comp_audit_widths',
    AUDIT_DEFAULT_WIDTHS,
    AUDIT_MIN_WIDTHS
  );
  const auditTotalMinWidth = Object.values(auditResize.colWidths).reduce((sum, w) => sum + (Number(w) || 120), 0);

  const handleChangeTab = useCallback((nextId) => {
    setSubTab(nextId);
    if (typeof onSubTabChangeRef.current === 'function') onSubTabChangeRef.current(nextId);
  }, []);

  const showToast = useCallback((message, type = 'success') => {
    setToast({ message, type });
    setTimeout(() => setToast(null), 4000);
  }, []);

  const runFullSync = useCallback(async ({ silent = false } = {}) => {
    const seq = ++syncSeqRef.current;
    if (!silent) setLoading(true);
    setSyncing(true);
    try {
      const res = await getComplianceAssetsWorkspace({ requestedTenantId: tenantId, branch: adminCompanyFilter });
      if (seq !== syncSeqRef.current) return;
      if (!res?.success) {
        setSchemaPending(Boolean(res?.schemaPending));
        setErrorMsg(res?.error || 'Could not load Compliance & Assets.');
        return;
      }
      setSchemaPending(false);
      setErrorMsg('');
      setWorkspace(res);
      lastAutoSyncAtRef.current = Date.now();
      setSyncMode('full');
      if (res.allowDelta && adminCompanyFilter === 'All' && userEmailHint) saveComplianceLocalSnapshot(tenantId || 'default', userEmailHint, res, res.serverSyncedAt).catch(() => {});
      if (res.perms?.selfOnly && typeof onSubTabChangeRef.current === 'function') {
        onSubTabChangeRef.current('asset_custody');
      }
    } catch (err) {
      if (seq === syncSeqRef.current) setErrorMsg(err?.message || 'Unexpected error.');
    } finally {
      if (seq === syncSeqRef.current) {
        setLoading(false);
        setSyncing(false);
      }
    }
  }, [tenantId, userEmailHint, adminCompanyFilter]);

  const runDeltaOrFullSync = useCallback(async (baseState = null, { silent = false } = {}) => {
    const current = baseState || workspaceRef.current;
    const cursor = current?.serverSyncedAt;
    if (!cursor || !current.allowDelta || adminCompanyFilter !== 'All') {
      await runFullSync({ silent: silent || Boolean(current?.items?.length || current?.assets?.length) });
      return;
    }
    const seq = ++syncSeqRef.current;
    setSyncing(true);
    try {
      const deltaRes = await getComplianceAssetsDelta({ requestedTenantId: tenantId, since: cursor, viewerId: current.actor?.userId });
      if (seq !== syncSeqRef.current) return;
      if (deltaRes?.success && deltaRes.tenantId !== current.tenantId) {
        await runFullSync({ silent });
        return;
      }
      if (!deltaRes?.success) {
        if (deltaRes?.requiresFullSync) {
          await runFullSync({ silent: true });
          return;
        }
        setSchemaPending(Boolean(deltaRes?.schemaPending));
        setErrorMsg(deltaRes?.error || 'Delta sync failed.');
        return;
      }
      const baseNext = applyComplianceAssetsDelta(current, deltaRes);
      const mergeBillingRows = (prev = [], incoming = [], sortFn) => {
        if (!Array.isArray(incoming) || incoming.length === 0) return prev || [];
        const map = new Map((prev || []).map((r) => [r.id, r]));
        for (const r of incoming) {
          if (r?.id) map.set(r.id, { ...(map.get(r.id) || {}), ...r });
        }
        return Array.from(map.values())
          .filter((r) => !r.is_archived)
          .sort(sortFn);
      };
      const nextState = {
        ...baseNext,
        perms: deltaRes.perms,
        billingAccounts: mergeBillingRows(
          current.billingAccounts,
          deltaRes.billingAccounts,
          (a, b) => String(a.account_name || '').localeCompare(String(b.account_name || ''))
        ),
        monthlyInvoices: mergeBillingRows(
          current.monthlyInvoices,
          deltaRes.monthlyInvoices,
          (a, b) => Date.parse(b.due_date || b.created_at || 0) - Date.parse(a.due_date || a.created_at || 0)
        ),
        billingSchemaPending:
          deltaRes.billingSchemaPending !== undefined
            ? Boolean(deltaRes.billingSchemaPending)
            : Boolean(current.billingSchemaPending),
      };
      setSchemaPending(false);
      setErrorMsg('');
      setWorkspace(nextState);
      lastAutoSyncAtRef.current = Date.now();
      setLastDeltaCount(Number(deltaRes.changedCount || 0));
      setSyncMode('delta');
      saveComplianceLocalSnapshot(tenantId || 'default', userEmailHint, nextState, nextState.serverSyncedAt).catch(() => {});
    } catch {
      if (seq === syncSeqRef.current) await runFullSync({ silent: true });
    } finally {
      if (seq === syncSeqRef.current) {
        setLoading(false);
        setSyncing(false);
      }
    }
  }, [tenantId, userEmailHint, adminCompanyFilter, runFullSync]);

  const loadWorkspace = useCallback(async () => {
    setErrorMsg('');
    await runDeltaOrFullSync();
  }, [runDeltaOrFullSync]);

  useEffect(() => {
    if (qrHandledRef.current || loading) return;
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const signAssetTag = String(params.get('signAsset') || '').trim().toUpperCase();
    const signEmpCode = String(params.get('signEmp') || '').trim().toLowerCase();
    if (!signAssetTag && !signEmpCode) return undefined;

    const pool = Array.from(new Map([...workspace.assets, ...workspace.myAssets].map(a => [a.id, a])).values());
    if (pool.length === 0) return undefined;

    const timer = setTimeout(() => {
      if (qrHandledRef.current) return;
      if (signAssetTag) {
        const match = pool.find((a) => String(a.asset_tag || '').trim().toUpperCase() === signAssetTag);
        if (match) {
          qrHandledRef.current = true;
          setQrAutoSign(true);
          setQrAsset(match);
        }
        return;
      }

      if (signEmpCode) {
        const empItems = pool.filter(
          (a) =>
            a.status === 'ASSIGNED' &&
            (String(a.assigned_emp_code || '').trim().toLowerCase() === signEmpCode ||
              String(a.assigned_emp_name || '').trim().toLowerCase() === signEmpCode)
        );
        if (empItems.length > 0) {
          qrHandledRef.current = true;
          const first = empItems[0];
          setQrAutoSign(true);
          setHolderReceipt({
            emp_code: first.assigned_emp_code || '',
            emp_name: first.assigned_emp_name || 'Employee',
            department: first.assigned_department || 'General',
            branch_name: first.branch_name || 'Head Office',
            totalValue: empItems.reduce((s, x) => s + Number(x.current_value ?? x.purchase_cost ?? 0), 0),
            assets: empItems,
          });
        }
      }
    }, 0);
    return () => clearTimeout(timer);
  }, [loading, workspace.assets, workspace.myAssets]);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const cached = await readComplianceLocalSnapshot(tenantId || 'default', userEmailHint);
        if (active && cached?.data?.allowDelta && adminCompanyFilter === 'All') {
          // Do not render a cached workspace before server-side access is rechecked.
          setHydratedFromLocal(true);
          setSyncMode('local');
          await runDeltaOrFullSync(cached.data);
          return;
        }
      } catch {}
      if (active) {
        await runFullSync();
      }
    })();
    return () => { active = false; };
  }, [tenantId, userEmailHint, adminCompanyFilter, runDeltaOrFullSync, runFullSync]);

  // Auto incremental Delta Sync on tab focus / visibility return and active 25s interval
  useEffect(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') return undefined;
    const triggerBackgroundDelta = () => {
      if (document.visibilityState !== 'visible') return;
      if (adminCompanyFilter !== 'All') return;
      const cur = workspaceRef.current;
      if (!cur?.allowDelta || !cur?.serverSyncedAt) return;
      if (Date.now() - lastAutoSyncAtRef.current < 3500) return;
      runDeltaOrFullSync(cur, { silent: true });
    };
    const onFocusOrVis = () => triggerBackgroundDelta();
    window.addEventListener('focus', onFocusOrVis);
    document.addEventListener('visibilitychange', onFocusOrVis);
    const intervalId = window.setInterval(triggerBackgroundDelta, 25000);
    return () => {
      window.removeEventListener('focus', onFocusOrVis);
      document.removeEventListener('visibilitychange', onFocusOrVis);
      window.clearInterval(intervalId);
    };
  }, [adminCompanyFilter, runDeltaOrFullSync]);

  const liveQrAsset = useMemo(
    () => (qrAsset?.id ? workspace.assets.find((a) => a.id === qrAsset.id) || qrAsset : null),
    [qrAsset, workspace.assets]
  );
  const liveHistoryAsset = useMemo(
    () => (historyAsset?.id ? workspace.assets.find((a) => a.id === historyAsset.id) || historyAsset : null),
    [historyAsset, workspace.assets]
  );

  const visibleTabs = useMemo(() => {
    if (workspace.perms?.selfOnly) return TABS.filter((t) => t.id === 'asset_custody');
    const hasExplicitMonthly = Boolean(
      moduleAccess?.compliance_assets?.sub_items?.monthly_billing ||
        moduleAccess?.compliance_assets?.monthly_billing
    );
    return TABS.filter((t) => {
      if (t.id === 'monthly_billing' && !hasExplicitMonthly) {
        return (
          workspace.perms?.subTabs?.monthly_billing?.view ??
          getSubItemPermissions(moduleAccess, userRole, 'compliance_assets', 'contracts_renewals').view
        );
      }
      return (
        workspace.perms?.subTabs?.[t.id]?.view ??
        getSubItemPermissions(moduleAccess, userRole, 'compliance_assets', t.id).view
      );
    });
  }, [workspace.perms, moduleAccess, userRole]);

  const effectiveSubTab = useMemo(() => {
    if (workspace.perms?.selfOnly) return 'asset_custody';
    if (activeSubTab && visibleTabs.some((t) => t.id === activeSubTab)) return activeSubTab;
    if (visibleTabs.some((t) => t.id === subTab)) return subTab;
    return visibleTabs[0]?.id || subTab;
  }, [workspace.perms?.selfOnly, activeSubTab, subTab, visibleTabs]);

  const canWriteTab = useCallback((tabId) => {
    if (workspace.perms?.selfOnly) return false;
    if (workspace.perms?.subTabs?.[tabId]) return Boolean(workspace.perms.subTabs[tabId].write);
    const sp = getSubItemPermissions(moduleAccess, userRole, 'compliance_assets', tabId);
    return Boolean(workspace.perms?.edit && (sp.add || sp.edit));
  }, [workspace.perms, moduleAccess, userRole]);

  const canExport = Boolean(workspace.perms?.export !== false);
  const canMasterExport = Boolean(!workspace.perms?.selfOnly && canExport && workspace.perms?.subTabs?.audit_export?.view);
  const canExportSection = !workspace.perms?.selfOnly && canExport;
  const defaultBranch = branches.find(b => [b.branch_name, b.custom_code, b.branch_code, b.legacy_code, b.name].includes(adminCompanyFilter))
    || branches.find(b => b.is_active !== false);
  const branchName = defaultBranch?.branch_name || defaultBranch?.name || '';
  const allowedImportDatasets = Object.entries({
    licenses: 'compliance_vault',
    contracts: 'contracts_renewals',
    assets: 'assets_register',
    custody: 'asset_custody',
    maintenance: 'maintenance_logs',
    monthly_billing: 'monthly_billing',
  })
    .filter(([, tab]) => canWriteTab(tab))
    .map(([key]) => key);
  const canImportAny = !workspace.perms?.selfOnly && allowedImportDatasets.length > 0;
  const defaultImportDataset = allowedImportDatasets.length === 6 ? 'master' : (allowedImportDatasets[0] || 'master');

  const handleExportMaster = async () => {
    if (!canMasterExport) {
      showToast('You do not have permission to export Compliance & Assets data.', 'error');
      return;
    }
    try {
      const fresh = await getComplianceAssetsWorkspace({ requestedTenantId: tenantId, branch: adminCompanyFilter });
      if (!fresh.success || !fresh.perms?.export || !fresh.perms?.subTabs?.audit_export?.view) {
        showToast(fresh.error || 'Export access changed. Please refresh.', 'error');
        return;
      }
      await exportComplianceAndAssetsExcel({
        items: fresh.items,
        assets: fresh.perms.subTabs.assets_register?.view ? fresh.assets : [],
        maintenanceLogs: fresh.maintenanceLogs,
        custodyLogs: fresh.custodyLogs,
        auditLogs: fresh.auditLogs,
        billingAccounts: fresh.billingAccounts || [],
        monthlyInvoices: fresh.monthlyInvoices || [],
      });
      showToast('Downloaded Compliance & Assets Excel Workbook.', 'success');
    } catch {
      showToast('Could not download the workbook. Please try again.', 'error');
    }
  };

  return (
    <div
      className={styles.workspace}
      data-spc-module-theme
      style={{
        display: 'flex',
        flexDirection: 'column',
        minHeight: '100%',
        background: 'var(--spc-view-bg, #f8fafc)',
        color: 'var(--spc-view-ink, #0f172a)',
      }}
    >
      {/* Top Sub-Tab Bar */}
      <div
        role="navigation"
        aria-label="Compliance & Assets subpages"
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
          padding: '10px 16px',
          background: 'var(--spc-view-surface, #ffffff)',
          borderBottom: '1px solid var(--spc-view-border, #e2e8f0)',
          flexWrap: 'wrap',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap', flex: '1 1 680px', maxWidth: '100%', paddingBottom: 2 }}>
          {visibleTabs.map((t) => {
            const isActive = effectiveSubTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => handleChangeTab(t.id)}
                aria-current={isActive ? 'page' : undefined}
                style={{
                  flexShrink: 0,
                  padding: '6px 10px',
                  borderRadius: 8,
                  border: isActive ? '1px solid #4f46e5' : '1px solid var(--spc-view-border, #cbd5e1)',
                  background: isActive ? '#eef2ff' : 'var(--spc-view-surface, #ffffff)',
                  color: isActive ? '#3730a3' : 'var(--spc-view-muted, #475569)',
                  fontWeight: isActive ? 700 : 500,
                  fontSize: 12,
                  cursor: 'pointer',
                  whiteSpace: 'nowrap',
                }}
              >
                {t.label}
              </button>
            );
          })}
        </div>

        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, marginLeft: 'auto' }}>
          {syncMode && (
            <span
              title={
                workspace.serverSyncedAt
                  ? `Source: ${hydratedFromLocal ? 'IndexedDB LocalDB (0ms) + ' : ''}${syncMode === 'delta' ? `Delta Sync (+${lastDeltaCount} changes)` : 'Full Sync'} · Cursor: ${formatISTDateTime(workspace.serverSyncedAt)}`
                  : 'LocalDB'
              }
              style={{
                padding: '4px 8px',
                borderRadius: 99,
                fontSize: 10,
                fontWeight: 700,
                background: syncMode === 'delta' ? '#ecfdf5' : syncMode === 'local' ? '#eef2ff' : '#f1f5f9',
                color: syncMode === 'delta' ? '#047857' : syncMode === 'local' ? '#3730a3' : '#475569',
                border: `1px solid ${syncMode === 'delta' ? '#a7f3d0' : syncMode === 'local' ? '#c7d2fe' : '#cbd5e1'}`,
                whiteSpace: 'nowrap',
              }}
            >
              {syncing
                ? (hydratedFromLocal ? 'LocalDB · Delta Syncing...' : 'Syncing...')
                : syncMode === 'delta'
                  ? `${hydratedFromLocal ? 'LocalDB + ' : ''}Delta (+${lastDeltaCount})`
                  : syncMode === 'local'
                    ? 'Instant LocalDB'
                    : 'Full Synced'}
            </span>
          )}
          <button
            type="button"
            onClick={() => runFullSync()}
            disabled={loading || syncing}
            style={{
              flexShrink: 0,
              display: 'inline-flex',
              alignItems: 'center',
              gap: 5,
              padding: '6px 10px',
              borderRadius: 8,
              border: '1px solid var(--spc-view-border, #cbd5e1)',
              background: 'transparent',
              fontSize: 12,
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            <RefreshCw size={13} /> {syncing ? 'Syncing...' : 'Refresh'}
          </button>
        </div>
      </div>

      {toast && (
        <div
          role="status"
          style={{
            margin: '12px 18px 0',
            padding: '10px 14px',
            borderRadius: 10,
            background: toast.type === 'error' ? '#fef2f2' : '#ecfdf5',
            border: `1px solid ${toast.type === 'error' ? '#fecaca' : '#a7f3d0'}`,
            color: toast.type === 'error' ? '#991b1b' : '#065f46',
            fontSize: 13,
            fontWeight: 600,
          }}
        >
          {toast.message}
        </div>
      )}

      <div style={{ padding: 18, flex: 1 }}>
        {schemaPending ? (
          <div style={{ background: '#fffbeb', border: '1px solid #fde68a', borderRadius: 12, padding: 20, color: '#92400e' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 800, fontSize: 15, marginBottom: 6 }}>
              <AlertTriangle size={18} /> Database Migration Required
            </div>
            <div style={{ fontSize: 13 }}>
              {errorMsg} Run <code>migrations/73_compliance_assets_core.sql</code> in Supabase SQL Editor and click <strong>Refresh</strong>.
            </div>
          </div>
        ) : errorMsg ? (
          <div style={{ background: '#fef2f2', border: '1px solid #fecaca', borderRadius: 12, padding: 16, color: '#991b1b', fontSize: 13 }}>
            {errorMsg}
          </div>
        ) : loading ? (
          <div style={{ padding: 36, textAlign: 'center', color: 'var(--spc-view-muted, #64748b)', fontSize: 13 }}>
            Loading Compliance Vault & Company Assets...
          </div>
        ) : visibleTabs.length === 0 ? (
          <div style={{ padding: 36, textAlign: 'center', color: 'var(--spc-view-muted, #64748b)', fontSize: 13 }}>
            No Compliance & Assets sections are enabled for your role.
          </div>
        ) : (
          <>
            {effectiveSubTab === 'dashboard' && visibleTabs.some((t) => t.id === 'dashboard') && (
              <ComplianceDashboardTab
                availableTabs={visibleTabs.map(t => t.id)}
                branches={branches}
                items={workspace.items}
                assets={workspace.perms.subTabs.assets_register?.view ? workspace.assets : []}
                billingAccounts={workspace.billingAccounts || []}
                monthlyInvoices={workspace.monthlyInvoices || []}
                exitClearanceAlerts={workspace.exitClearanceAlerts}
                onGoTab={handleChangeTab}
                onExportExcel={canMasterExport ? handleExportMaster : null}
                onImportExcel={canImportAny ? () => setImportDataset(defaultImportDataset) : null}
              />
            )}

            {effectiveSubTab === 'compliance_vault' && visibleTabs.some((t) => t.id === 'compliance_vault') && (
              <ComplianceVaultTab
                defaultBranchName={branchName}
                draftOwner={workspace.actor?.userId}
                tenantId={workspace.tenantId || tenantId}
                mode="licenses"
                items={workspace.items}
                renewals={workspace.renewals}
                branches={branches}
                employees={workspace.employees}
                customCategories={workspace.customCategories?.licenses || []}
                customCategoriesByKind={workspace.customCategories?.byKind || {}}
                canWrite={canWriteTab('compliance_vault')}
                canExport={canExportSection}
                onOpenImport={canWriteTab('compliance_vault') ? () => setImportDataset('licenses') : null}
                onReload={loadWorkspace}
                onToast={showToast}
              />
            )}

            {effectiveSubTab === 'contracts_renewals' && visibleTabs.some((t) => t.id === 'contracts_renewals') && (
              <ContractsRenewalsTab
                defaultBranchName={branchName}
                draftOwner={workspace.actor?.userId}
                tenantId={workspace.tenantId || tenantId}
                items={workspace.items}
                renewals={workspace.renewals}
                branches={branches}
                employees={workspace.employees}
                customCategories={workspace.customCategories?.contracts || []}
                customCategoriesByKind={workspace.customCategories?.byKind || {}}
                canWrite={canWriteTab('contracts_renewals')}
                canExport={canExportSection}
                onOpenImport={canWriteTab('contracts_renewals') ? () => setImportDataset('contracts') : null}
                onReload={loadWorkspace}
                onToast={showToast}
              />
            )}

            {effectiveSubTab === 'monthly_billing' && visibleTabs.some((t) => t.id === 'monthly_billing') && (
              <MonthlyBillingTab
                defaultBranchName={branchName}
                tenantId={workspace.tenantId || tenantId}
                billingAccounts={workspace.billingAccounts || []}
                monthlyInvoices={workspace.monthlyInvoices || []}
                billingSchemaPending={Boolean(workspace.billingSchemaPending)}
                assets={workspace.assets}
                exitClearanceAlerts={workspace.exitClearanceAlerts}
                branches={branches}
                employees={workspace.employees}
                canWrite={canWriteTab('monthly_billing')}
                canExport={canExportSection}
                onOpenImport={canWriteTab('monthly_billing') ? () => setImportDataset('monthly_billing') : null}
                onReload={loadWorkspace}
                onToast={showToast}
              />
            )}

            {effectiveSubTab === 'alerts_calendar' && visibleTabs.some((t) => t.id === 'alerts_calendar') && (
              <AlertsCalendarTab
                tenantId={workspace.tenantId || tenantId}
                items={workspace.items}
                assets={workspace.perms.subTabs.assets_register?.view ? workspace.assets : []}
                monthlyInvoices={workspace.monthlyInvoices || []}
                alertLogs={workspace.alertLogs}
                canWrite={canWriteTab('alerts_calendar')}
                canExport={canExportSection}
                onOpenImport={
                  canWriteTab('compliance_vault') || canWriteTab('contracts_renewals')
                    ? () => setImportDataset('contracts')
                    : null
                }
                onGoTab={handleChangeTab}
                onReload={loadWorkspace}
                onToast={showToast}
              />
            )}

            {effectiveSubTab === 'assets_register' && visibleTabs.some((t) => t.id === 'assets_register') && (
              <AssetsRegisterTab
                defaultBranchName={branchName}
                draftOwner={workspace.actor?.userId}
                tenantId={workspace.tenantId || tenantId}
                assets={workspace.assets}
                exitClearanceAlerts={workspace.exitClearanceAlerts}
                branches={branches}
                employees={workspace.employees}
                customAssetCategories={workspace.customCategories?.assets || []}
                canWrite={canWriteTab('assets_register')}
                canExport={canExportSection}
                onOpenImport={canWriteTab('assets_register') ? () => setImportDataset('assets') : null}
                onReload={loadWorkspace}
                onOpenQr={setQrAsset}
                onOpenHistory={setHistoryAsset}
                onToast={showToast}
              />
            )}

            {effectiveSubTab === 'asset_custody' && visibleTabs.some((t) => t.id === 'asset_custody') && (
              <AssetCustodyTab
                tenantId={workspace.tenantId || tenantId}
                assets={workspace.assets}
                myAssets={workspace.myAssets}
                custodyLogs={workspace.custodyLogs}
                employees={workspace.employees}
                exitClearanceAlerts={workspace.exitClearanceAlerts}
                initialExitFilter={initialExitFilter}
                isSelfOnly={workspace.perms?.custodySelfOnly}
                canWrite={canWriteTab('asset_custody')}
                canExport={canExport}
                onOpenImport={canWriteTab('asset_custody') ? () => setImportDataset('custody') : null}
                onReload={loadWorkspace}
                onOpenQr={(assetObj, opts = null) => {
                  setQrAsset(assetObj);
                  setQrOptions(opts);
                  setQrAutoSign(Boolean(opts?.autoOpenSign));
                }}
                onOpenHistory={setHistoryAsset}
                onOpenHolderReceipt={(groupObj, opts = null) => {
                  setHolderReceipt(opts?.receiptMode ? { ...groupObj, receiptMode: opts.receiptMode } : groupObj);
                  setQrOptions(opts);
                  setQrAutoSign(Boolean(opts?.autoOpenSign));
                }}
                onToast={showToast}
              />
            )}

            {effectiveSubTab === 'maintenance_logs' && visibleTabs.some((t) => t.id === 'maintenance_logs') && (
              <MaintenanceLogsTab
                tenantId={workspace.tenantId || tenantId}
                assets={workspace.assets}
                maintenanceLogs={workspace.maintenanceLogs}
                canWrite={canWriteTab('maintenance_logs')}
                canExport={canExportSection}
                onOpenImport={canWriteTab('maintenance_logs') ? () => setImportDataset('maintenance') : null}
                onReload={loadWorkspace}
                onToast={showToast}
              />
            )}

            {effectiveSubTab === 'audit_export' && visibleTabs.some((t) => t.id === 'audit_export') && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                <div style={{ background: 'var(--spc-view-surface, #fff)', border: '1px solid var(--spc-view-border, #e2e8f0)', borderRadius: 12, padding: 16, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
                  <div>
                    <h3 style={{ margin: 0, fontSize: 15, fontWeight: 700 }}>Master Compliance & Assets Excel Pack</h3>
                    <div style={{ fontSize: 12, color: 'var(--spc-view-muted, #64748b)' }}>
                      6-Sheet Workbook: Compliance &amp; Contracts · Company Assets · Custody Trail · Maintenance Logs · Monthly Telecom Bills · Audit Trail
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    {canImportAny && (
                      <button
                        type="button"
                        onClick={() => setImportDataset('master')}
                        style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '8px 14px', borderRadius: 8, border: '1px solid #0f766e', background: '#f0fdfa', color: '#0f766e', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}
                      >
                        <Upload size={14} /> Import from Excel
                      </button>
                    )}
                    {canMasterExport && (
                      <button type="button" onClick={handleExportMaster} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '8px 14px', borderRadius: 8, border: 'none', background: '#0f766e', color: '#fff', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>
                        <Download size={14} /> Download Master Excel
                      </button>
                    )}
                  </div>
                </div>

                {(() => {
                  const actionBadgeStyle = (act = '') => {
                    const a = String(act).toUpperCase();
                    if (a.includes('RETURN') || a.includes('RETIRE')) return { bg: '#fef2f2', color: '#b91c1c' };
                    if (a.includes('ISSUE') || a.includes('SIGNATURE')) return { bg: '#f0fdfa', color: '#0f766e' };
                    if (a.includes('REGISTER') || a.includes('CREATE') || a.includes('RENEW')) return { bg: '#ecfdf5', color: '#047857' };
                    if (a.includes('IMPORT')) return { bg: '#eef2ff', color: '#3730a3' };
                    return { bg: '#eff6ff', color: '#1d4ed8' };
                  };
                  const pageStartIdx = (auditPag.currentPage - 1) * (auditPag.pageSize === 100000 ? 0 : auditPag.pageSize);

                  return (
                    <div style={{ background: 'var(--spc-view-surface, #fff)', border: '1px solid var(--spc-view-border, #e2e8f0)', borderRadius: 12, padding: 16 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
                        <h3 style={{ margin: 0, fontSize: 14, fontWeight: 700 }}>
                          Immutable Governance Audit Trail ({filteredAuditLogs.length}{(auditSearch || auditActionFilter !== 'ALL') ? ` / ${workspace.auditLogs.length}` : ''})
                        </h3>
                        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                          <input
                            type="text"
                            value={auditSearch}
                            onChange={(e) => setAuditSearch(e.target.value)}
                            placeholder="Search user, asset, summary..."
                            style={{ padding: '6px 10px', borderRadius: 8, border: '1px solid var(--spc-view-border, #cbd5e1)', fontSize: 12, width: 210, background: 'var(--spc-view-surface, #fff)', color: 'var(--spc-view-ink, #0f172a)' }}
                          />
                          <input
                            type="date"
                            title="Audit from (IST)"
                            value={auditFrom}
                            onChange={e => setAuditFrom(e.target.value)}
                            style={{ padding: '6px 10px', borderRadius: 8, border: '1px solid var(--spc-view-border, #cbd5e1)', fontSize: 12, background: 'var(--spc-view-surface, #fff)', color: 'var(--spc-view-ink, #0f172a)' }}
                          />
                          <input
                            type="date"
                            title="Audit to (IST)"
                            value={auditTo}
                            min={auditFrom}
                            onChange={e => setAuditTo(e.target.value)}
                            style={{ padding: '6px 10px', borderRadius: 8, border: '1px solid var(--spc-view-border, #cbd5e1)', fontSize: 12, background: 'var(--spc-view-surface, #fff)', color: 'var(--spc-view-ink, #0f172a)' }}
                          />
                          <select
                            aria-label="Audit employee"
                            value={auditActor}
                            onChange={e => setAuditActor(e.target.value)}
                            style={{ padding: '6px 10px', borderRadius: 8, border: '1px solid var(--spc-view-border, #cbd5e1)', fontSize: 12, background: 'var(--spc-view-surface, #fff)', color: 'var(--spc-view-ink, #0f172a)' }}
                          >
                            <option value="">All employees</option>
                            {[...new Set(workspace.auditLogs.map(row => row.actor_name).filter(Boolean))].sort().map(name => <option key={name}>{name}</option>)}
                          </select>
                    <select
                            value={auditActionFilter}
                            onChange={(e) => setAuditActionFilter(e.target.value)}
                            style={{ padding: '6px 10px', borderRadius: 8, border: '1px solid var(--spc-view-border, #cbd5e1)', fontSize: 12, background: 'var(--spc-view-surface, #fff)', color: 'var(--spc-view-ink, #0f172a)' }}
                          >
                            <option value="ALL">All Actions</option>
                            {Array.from(new Set(workspace.auditLogs.map((l) => l.action).filter(Boolean))).map((act) => (
                              <option key={act} value={act}>{act}</option>
                            ))}
                          </select>
                          {canMasterExport && (
                            <button
                              type="button"
                              onClick={async () => {
                                await exportAuditTrailExcel({ auditLogs: filteredAuditLogs });
                                showToast(`Downloaded ${filteredAuditLogs.length} Governance Audit Trail row(s).`, 'success');
                              }}
                              style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '6px 10px', borderRadius: 8, border: '1px solid var(--spc-view-border, #cbd5e1)', background: 'transparent', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}
                            >
                              <Download size={13} /> Export Audit Logs
                            </button>
                          )}
                          {auditView.toggle}
                        </div>
                      </div>

                      {filteredAuditLogs.length === 0 ? (
                        <div style={{ padding: 24, textAlign: 'center', fontSize: 12, color: '#64748b' }}>
                          No matching audit entries recorded yet.
                        </div>
                      ) : (
                        <div style={{ border: '1px solid var(--spc-view-border, #e2e8f0)', borderRadius: 10, overflow: 'hidden' }}>
                          <div style={auditView.props.view === 'tiles' ? { overflow: 'visible' } : { overflow: 'auto', maxHeight: 'calc(100vh - 340px)', minHeight: 200 }}>
                            <MobileTableView {...auditView.props}>
                            <table data-column-resize-managed="true" style={{ tableLayout: 'fixed', width: '100%', minWidth: auditTotalMinWidth, borderCollapse: 'collapse', fontSize: 12 }}>
                              <thead>
                                <tr style={{ textAlign: 'left', color: 'var(--spc-view-muted, #64748b)', fontSize: 11 }}>
                                  <th style={{ ...STICKY_TH_BASE_STYLE, padding: '9px 10px', width: auditResize.colWidths.idx, minWidth: AUDIT_MIN_WIDTHS.idx }}>
                                    #
                                    <ColumnResizer colKey="idx" isResizing={auditResize.resizingCol === 'idx'} onResizeStart={auditResize.handleResizeStart} onReset={auditResize.resetColWidth} />
                                  </th>
                                  <th style={{ ...STICKY_TH_BASE_STYLE, padding: '9px 10px', whiteSpace: 'nowrap', width: auditResize.colWidths.ts, minWidth: AUDIT_MIN_WIDTHS.ts }}>
                                    Timestamp (IST)
                                    <ColumnResizer colKey="ts" isResizing={auditResize.resizingCol === 'ts'} onResizeStart={auditResize.handleResizeStart} onReset={auditResize.resetColWidth} />
                                  </th>
                                  <th style={{ ...STICKY_TH_BASE_STYLE, padding: '9px 10px', width: auditResize.colWidths.action, minWidth: AUDIT_MIN_WIDTHS.action }}>
                                    Action
                                    <ColumnResizer colKey="action" isResizing={auditResize.resizingCol === 'action'} onResizeStart={auditResize.handleResizeStart} onReset={auditResize.resetColWidth} />
                                  </th>
                                  <th style={{ ...STICKY_TH_BASE_STYLE, padding: '9px 10px', width: auditResize.colWidths.actor, minWidth: AUDIT_MIN_WIDTHS.actor }}>
                                    Actor &amp; Role
                                    <ColumnResizer colKey="actor" isResizing={auditResize.resizingCol === 'actor'} onResizeStart={auditResize.handleResizeStart} onReset={auditResize.resetColWidth} />
                                  </th>
                                  <th style={{ ...STICKY_TH_BASE_STYLE, padding: '9px 10px', width: auditResize.colWidths.entity, minWidth: AUDIT_MIN_WIDTHS.entity }}>
                                    Entity
                                    <ColumnResizer colKey="entity" isResizing={auditResize.resizingCol === 'entity'} onResizeStart={auditResize.handleResizeStart} onReset={auditResize.resetColWidth} />
                                  </th>
                                  <th style={{ ...STICKY_TH_BASE_STYLE, padding: '9px 10px', minWidth: AUDIT_MIN_WIDTHS.summary }}>
                                    Summary / Details
                                  </th>
                                </tr>
                              </thead>
                              <tbody>
                                {auditPag.visibleRows.map((log, idx) => {
                                  const badge = actionBadgeStyle(log.action);
                                  const displaySummary =
                                    log.action === 'ADD_CUSTOM_CATEGORY'
                                      ? `Added custom category: "${log.summary || ''}"`
                                      : (log.summary || log.action);
                                  const displayEntity = String(log.entity_type || '—')
                                    .replace(/^custom_category_/, 'category:')
                                    .replace(/_/g, ' ');
                                  return (
                                    <tr key={log.id} style={{ borderBottom: '1px solid var(--spc-view-border, #e2e8f0)' }}>
                                      <td style={{ padding: '8px 10px', color: '#64748b', fontWeight: 600 }}>{pageStartIdx + idx + 1}</td>
                                      <td style={{ padding: '8px 10px', whiteSpace: 'nowrap', fontSize: 11, color: '#475569' }}>
                                        {formatISTDateTime(log.created_at)}
                                      </td>
                                      <td style={{ padding: '8px 10px', whiteSpace: 'nowrap' }}>
                                        <span style={{ padding: '2px 8px', borderRadius: 99, fontSize: 10, fontWeight: 700, background: badge.bg, color: badge.color }}>
                                          {log.action}
                                        </span>
                                      </td>
                                      <td style={{ padding: '8px 10px', whiteSpace: 'nowrap' }}>
                                        <div style={{ fontWeight: 700 }}>{log.actor_name || 'System'}</div>
                                        <div style={{ fontSize: 10, color: '#64748b' }}>{log.actor_role || '—'}</div>
                                      </td>
                                      <td style={{ padding: '8px 10px', fontSize: 11, color: '#475569', textTransform: 'capitalize', whiteSpace: 'nowrap' }}>
                                        {displayEntity}
                                      </td>
                                      <td style={{ padding: '8px 10px', fontWeight: 600 }}>
                                        {displaySummary}
                                      </td>
                                    </tr>
                                  );
                                })}
                              </tbody>
                            </table>
                            </MobileTableView>
                          </div>
                          <StandardTablePagination
                            currentPage={auditPag.currentPage}
                            totalRecords={auditPag.totalRecords}
                            pageSize={auditPag.pageSize}
                            onPageChange={auditPag.onPageChange}
                            onPageSizeChange={auditPag.onPageSizeChange}
                          />
                        </div>
                      )}
                    </div>
                  );
                })()}
              </div>
            )}
          </>
        )}
      </div>

      {(liveQrAsset || holderReceipt) && (
        <AssetHandoverModal
          key={`${qrOptions?.receiptMode || holderReceipt?.receiptMode || 'handover'}:${liveQrAsset?.id || holderReceipt?.emp_code || holderReceipt?.emp_name || 'receipt'}:${qrAutoSign ? 'sign' : 'view'}`}
          asset={liveQrAsset}
          holderGroup={holderReceipt}
          receiptMode={qrOptions?.receiptMode || holderReceipt?.receiptMode || ''}
          returnContext={qrOptions?.returnContext || null}
          tenantId={workspace.tenantId || tenantId}
          canIssuerSign={canWriteTab('asset_custody')}
          autoOpenSign={qrAutoSign}
          onSigned={loadWorkspace}
          onToast={showToast}
          onClose={() => {
            setQrAsset(null);
            setHolderReceipt(null);
            setQrOptions(null);
            setQrAutoSign(false);
          }}
        />
      )}

      {liveHistoryAsset && (
        <AssetCustodyHistoryModal
          asset={liveHistoryAsset}
          tenantId={workspace.tenantId || tenantId}
          initialLogs={workspace.custodyLogs}
          canExport={canExportSection}
          onClose={() => setHistoryAsset(null)}
        />
      )}

      {importDataset && (
        <ComplianceExcelImportModal
          tenantId={workspace.tenantId || tenantId}
          initialDataset={importDataset}
          allowedDatasets={allowedImportDatasets}
          branches={branches}
          employees={workspace.employees}
          assets={workspace.assets}
          customCategories={workspace.customCategories}
          onClose={() => setImportDataset(null)}
          onImported={loadWorkspace}
          onToast={showToast}
        />
      )}
    </div>
  );
}
