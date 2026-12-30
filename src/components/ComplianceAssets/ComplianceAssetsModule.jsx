'use client';

import { MobileTableView, useComplianceView } from './ComplianceRecordTiles';

import styles from './ComplianceAssets.module.css';
import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import dynamic from 'next/dynamic';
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
  buildComplianceScopeKey,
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
const AssetHandoverModal = dynamic(() => import('./AssetHandoverModal'), { ssr: false });
const AssetCustodyHistoryModal = dynamic(() => import('./AssetCustodyHistoryModal'), { ssr: false });
const ComplianceExcelImportModal = dynamic(() => import('./ComplianceExcelImportModal'), { ssr: false });
import StandardTablePagination from '@/components/common/StandardTablePagination';
import WorkspaceSkeleton from '@/components/WorkspaceSkeleton';
import UniversalFilterBar, { UFB_SELECT_CLASS, UFB_BTN_CLASS } from '@/components/common/UniversalFilterBar';
import { ExportSplitButton, ImportActionButton, useDataPowers } from '@/components/common/TableDataActions';
import { downloadCsvRows } from '@/utils/excelTemplateBuilder';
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

const MEMORY_SNAPSHOTS = new Map();
const EMPTY_WORKSPACE = {
  perms: { view: false, add: false, edit: false, export: false, manage: false, selfOnly: false, subTabs: {} },
  items: [], renewals: [], alertLogs: [], assets: [], myAssets: [], custodyLogs: [],
  maintenanceLogs: [], auditLogs: [], employees: [], inactiveDirectory: {},
  exitClearanceAlerts: [], customCategories: { licenses: [], contracts: [], assets: [], byKind: {} },
  billingAccounts: [], monthlyInvoices: [], billingSchemaPending: false,
};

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
  const userEmailHint = String(userEmail || moduleAccess?._userEmail || '').trim().toLowerCase();
  const memKey =
    adminCompanyFilter === 'All' && tenantId && tenantId !== 'default' && userEmailHint
      ? buildComplianceScopeKey(tenantId, userEmailHint)
      : null;
  const cachedMem = memKey ? MEMORY_SNAPSHOTS.get(memKey) || null : null;
  const validMem =
    cachedMem?.allowDelta &&
    cachedMem?.perms &&
    cachedMem.tenantId === tenantId &&
    String(cachedMem?.actor?.email || '').trim().toLowerCase() === userEmailHint
      ? cachedMem
      : null;

  const auditView = useComplianceView('audit');
  const [subTab, setSubTab] = useState(activeSubTab || initialSubTab || 'dashboard');
  const [loading, setLoading] = useState(!validMem);
  const [syncing, setSyncing] = useState(false);
  const [syncMode, setSyncMode] = useState(validMem ? 'local' : '');
  const [hydratedFromLocal, setHydratedFromLocal] = useState(Boolean(validMem));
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

  const [workspace, setWorkspace] = useState(() => validMem || {
    ...EMPTY_WORKSPACE,
    perms: { ...EMPTY_WORKSPACE.perms, view: true },
  });
  const workspaceRef = useRef(workspace);
  useEffect(() => {
    workspaceRef.current = workspace;
  }, [workspace]);
  const syncSeqRef = useRef(0);
  const lastAutoSyncAtRef = useRef(0);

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
        if (memKey) MEMORY_SNAPSHOTS.delete(memKey);
        setWorkspace(EMPTY_WORKSPACE);
        setSchemaPending(Boolean(res?.schemaPending));
        setErrorMsg(res?.error || 'Could not load Compliance & Assets.');
        return;
      }
      setSchemaPending(false);
      setErrorMsg('');
      setWorkspace(res);
      lastAutoSyncAtRef.current = Date.now();
      setSyncMode('full');
      if (res.allowDelta && adminCompanyFilter === 'All' && userEmailHint) {
        MEMORY_SNAPSHOTS.set(buildComplianceScopeKey(res.tenantId || tenantId, res.actor?.email || userEmailHint), res);
        saveComplianceLocalSnapshot(tenantId || 'default', userEmailHint, res, res.serverSyncedAt).catch(() => {});
      }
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
        if (memKey) MEMORY_SNAPSHOTS.delete(memKey);
        setWorkspace(EMPTY_WORKSPACE);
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
      if (nextState.allowDelta && adminCompanyFilter === 'All' && userEmailHint) {
        MEMORY_SNAPSHOTS.set(buildComplianceScopeKey(nextState.tenantId || tenantId, nextState.actor?.email || userEmailHint), nextState);
      }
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
      if (memKey) {
        const mem = MEMORY_SNAPSHOTS.get(memKey);
        if (
          mem?.allowDelta &&
          mem?.perms &&
          mem.tenantId === tenantId &&
          String(mem?.actor?.email || '').trim().toLowerCase() === userEmailHint
        ) {
          setWorkspace(mem);
          setSchemaPending(false);
          setLoading(false);
          setHydratedFromLocal(true);
          setSyncMode('local');
          await runDeltaOrFullSync(mem, { silent: true });
          return;
        }
      }
      try {
        const cached = await readComplianceLocalSnapshot(tenantId || 'default', userEmailHint);
        if (active && cached?.data?.allowDelta && cached?.data?.perms && adminCompanyFilter === 'All') {
          if (memKey) MEMORY_SNAPSHOTS.set(memKey, cached.data);
          setWorkspace(cached.data);
          setSchemaPending(false);
          setLoading(false);
          setHydratedFromLocal(true);
          setSyncMode('local');
          await runDeltaOrFullSync(cached.data, { silent: true });
          return;
        }
        if (typeof process !== 'undefined' && process.env?.NODE_ENV !== 'production' && active) {
          console.debug('[ComplianceLocalDB] fallback -> runFullSync', {
            hasCached: Boolean(cached?.data),
            allowDelta: cached?.data?.allowDelta,
            hasPerms: Boolean(cached?.data?.perms),
            adminCompanyFilter,
          });
        }
      } catch {}
      if (active) {
        await runFullSync();
      }
    })();
    return () => { active = false; };
  }, [tenantId, userEmailHint, adminCompanyFilter, memKey, runDeltaOrFullSync, runFullSync]);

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

  const { canExport: canExportPower, canImport: canImportPower } = useDataPowers({ moduleAccess, userRole });
  const canExport = Boolean(workspace.perms?.export !== false && canExportPower);
  const canMasterExport = Boolean(!workspace.perms?.selfOnly && canExport && canExportPower && workspace.perms?.subTabs?.audit_export?.view);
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
  const canImportAny = !workspace.perms?.selfOnly && canImportPower && allowedImportDatasets.length > 0;
  const defaultImportDataset = allowedImportDatasets.length === 6 ? 'master' : (allowedImportDatasets[0] || 'master');

  const handleExportMaster = async () => {
    if (!canMasterExport || !canExportPower) {
      showToast('You do not have permission to export Compliance & Assets data.', 'error');
      return;
    }
    try {
      const fresh = await getComplianceAssetsWorkspace({ requestedTenantId: tenantId, branch: adminCompanyFilter });
      if (!fresh.success || !fresh.perms?.export || !fresh.perms?.subTabs?.audit_export?.view) {
        showToast(fresh.error || 'Export access changed. Please refresh.', 'error');
        return;
      }
      const { exportComplianceAndAssetsExcel } = await import('./ComplianceAssetsExcelExport');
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

  const handleExportAuditExcel = async () => {
    if (!canMasterExport || !canExportPower) {
      showToast('You do not have permission to export audit logs.', 'error');
      return;
    }
    const { exportAuditTrailExcel } = await import('./ComplianceAssetsExcelExport');
    await exportAuditTrailExcel({ auditLogs: filteredAuditLogs });
    showToast(`Downloaded ${filteredAuditLogs.length} Governance Audit Trail row(s).`, 'success');
  };

  const handleExportAuditCsv = () => {
    if (!canMasterExport || !canExportPower) {
      showToast('You do not have permission to export audit logs.', 'error');
      return;
    }
    const todayIso = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
    downloadCsvRows({
      filename: `Compliance-Audit-Trail-${todayIso}.csv`,
      headers: ['Timestamp (IST)', 'Action', 'Entity Type', 'Actor Name', 'Actor Role', 'Summary'],
      rows: filteredAuditLogs.map((l) => [
        formatISTDateTime(l.created_at),
        l.action || '',
        l.entity_type || '',
        l.actor_name || '',
        l.actor_role || '',
        l.summary || '',
      ]),
    });
    showToast(`Downloaded ${filteredAuditLogs.length} Governance Audit Trail row(s).`, 'success');
  };

  const syncControls = (
    <div className="hidden md:inline-flex items-center gap-1.5 shrink-0">
      {syncMode && (
        <span
          title={
            workspace.serverSyncedAt
              ? `Source: ${hydratedFromLocal ? 'IndexedDB LocalDB (0ms) + ' : ''}${syncMode === 'delta' ? `Delta Sync (+${lastDeltaCount} changes)` : 'Full Sync'} · Cursor: ${formatISTDateTime(workspace.serverSyncedAt)}`
              : 'LocalDB'
          }
          className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-semibold border border-solid whitespace-nowrap ${
            syncMode === 'delta'
              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
              : syncMode === 'local'
                ? 'bg-indigo-50 text-indigo-700 border-indigo-200'
                : 'bg-[var(--spc-view-raised,#f1f5f9)] text-[var(--spc-view-muted,#475569)] border-[var(--spc-view-border,#cbd5e1)]'
          }`}
        >
          <span
            className={`w-1.5 h-1.5 rounded-full ${
              syncing
                ? 'bg-amber-500 animate-pulse'
                : syncMode === 'delta'
                  ? 'bg-emerald-500'
                  : syncMode === 'local'
                    ? 'bg-indigo-500'
                    : 'bg-slate-400'
            }`}
          />
          {syncing
            ? (hydratedFromLocal ? 'LocalDB · Syncing...' : 'Syncing...')
            : syncMode === 'delta'
              ? `${hydratedFromLocal ? 'LocalDB + ' : ''}Delta (+${lastDeltaCount})`
              : syncMode === 'local'
                ? 'LocalDB'
                : 'Synced'}
        </span>
      )}
      <button
        type="button"
        onClick={() => runFullSync()}
        disabled={loading || syncing}
        className="shrink-0 h-8 inline-flex items-center gap-1 px-2.5 rounded-lg border border-solid border-[var(--spc-view-border,#cbd5e1)] bg-[var(--spc-view-surface,#ffffff)] hover:bg-[var(--spc-view-raised,#f8fafc)] text-[var(--spc-view-text,#0f172a)] text-[11.5px] font-semibold cursor-pointer shadow-[0_1px_2px_rgba(15,23,42,0.03)] transition-all duration-150 disabled:opacity-60 whitespace-nowrap"
      >
        <RefreshCw size={12} className={syncing ? 'animate-spin' : ''} /> {syncing ? 'Syncing...' : 'Refresh'}
      </button>
    </div>
  );

  return (
    <div
      className={`${styles.workspace} flex flex-col min-h-full bg-[var(--spc-view-canvas,#f8fafc)] text-[var(--spc-view-text,#0f172a)]`}
      data-spc-module-theme
    >
      {/* Mobile Sub-Tab Bar (Desktop uses left sidebar + inline syncControls in each tab's Bar 1) */}
      <div
        role="navigation"
        aria-label="Compliance & Assets subpages"
        className="flex md:hidden items-center justify-between gap-2 px-2.5 py-1.5 bg-[var(--spc-view-surface,#ffffff)] border-0 border-b border-solid border-[var(--spc-view-border,#e2e8f0)] shadow-[0_1px_2px_rgba(15,23,42,0.03)] flex-wrap"
      >
        <div className="flex md:hidden items-center gap-1 flex-nowrap overflow-x-auto whitespace-nowrap no-scrollbar p-1 rounded-xl bg-[var(--spc-view-raised,#f1f5f9)] border border-solid border-[var(--spc-view-border,#e2e8f0)] w-full max-w-full">
          {visibleTabs.map((t) => {
            const isActive = effectiveSubTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => handleChangeTab(t.id)}
                aria-current={isActive ? 'page' : undefined}
                className={`shrink-0 px-2.5 py-1 rounded-lg border border-solid text-[11.5px] cursor-pointer whitespace-nowrap transition-all duration-150 ${
                  isActive
                    ? 'border-[var(--spc-view-border,#e2e8f0)] bg-[var(--spc-view-surface,#ffffff)] text-indigo-600 font-bold shadow-[0_1px_3px_rgba(15,23,42,0.08)]'
                    : 'border-transparent bg-transparent text-[var(--spc-view-muted,#64748b)] hover:text-[var(--spc-view-text,#0f172a)] hover:bg-[var(--spc-view-surface,#ffffff)]/60 font-medium'
                }`}
              >
                {t.label}
              </button>
            );
          })}
        </div>

        <div className="inline-flex items-center gap-2 ml-auto w-full md:w-auto justify-end">
          {syncMode && (
            <span
              title={
                workspace.serverSyncedAt
                  ? `Source: ${hydratedFromLocal ? 'IndexedDB LocalDB (0ms) + ' : ''}${syncMode === 'delta' ? `Delta Sync (+${lastDeltaCount} changes)` : 'Full Sync'} · Cursor: ${formatISTDateTime(workspace.serverSyncedAt)}`
                  : 'LocalDB'
              }
              className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-semibold border border-solid whitespace-nowrap ${
                syncMode === 'delta'
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                  : syncMode === 'local'
                    ? 'bg-indigo-50 text-indigo-700 border-indigo-200'
                    : 'bg-[var(--spc-view-raised,#f1f5f9)] text-[var(--spc-view-muted,#475569)] border-[var(--spc-view-border,#cbd5e1)]'
              }`}
            >
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  syncing
                    ? 'bg-amber-500 animate-pulse'
                    : syncMode === 'delta'
                      ? 'bg-emerald-500'
                      : syncMode === 'local'
                        ? 'bg-indigo-500'
                        : 'bg-slate-400'
                }`}
              />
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
            className="shrink-0 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-solid border-[var(--spc-view-border,#cbd5e1)] bg-[var(--spc-view-surface,#ffffff)] hover:bg-[var(--spc-view-raised,#f8fafc)] text-[var(--spc-view-text,#0f172a)] text-[11.5px] font-semibold cursor-pointer shadow-[0_1px_2px_rgba(15,23,42,0.03)] transition-all duration-150 disabled:opacity-60"
          >
            <RefreshCw size={12} className={syncing ? 'animate-spin' : ''} /> {syncing ? 'Syncing...' : 'Refresh'}
          </button>
        </div>
      </div>

      {toast && (
        <div
          role="status"
          className={`mx-2.5 md:mx-3 mt-2 mb-0 px-3 py-2 rounded-xl border border-solid text-xs font-semibold shadow-sm flex items-center gap-2 ${
            toast.type === 'error'
              ? 'bg-red-50 border-red-200 text-red-800'
              : 'bg-emerald-50 border-emerald-200 text-emerald-800'
          }`}
        >
          {toast.message}
        </div>
      )}

      <div className="p-2 flex-1 w-full">
        {schemaPending ? (
          <div className="bg-amber-50 border border-solid border-amber-200 rounded-2xl p-6 text-amber-900 shadow-sm">
            <div className="flex items-center gap-2 font-extrabold text-[15px] mb-1.5">
              <AlertTriangle size={18} /> Database Migration Required
            </div>
            <div className="text-[13px] leading-relaxed">
              {errorMsg} Run <code className="px-1.5 py-0.5 rounded bg-amber-100/80 text-xs">migrations/73_compliance_assets_core.sql</code> in Supabase SQL Editor and click <strong>Refresh</strong>.
            </div>
          </div>
        ) : errorMsg ? (
          <div className="bg-red-50 border border-solid border-red-200 rounded-2xl p-5 text-red-800 text-[13px] shadow-sm">
            {errorMsg}
          </div>
        ) : loading ? (
          <WorkspaceSkeleton variant="table" />
        ) : visibleTabs.length === 0 ? (
          <div className="bg-[var(--spc-view-surface,#fff)] border border-solid border-[var(--spc-view-border,#e2e8f0)] rounded-2xl p-12 text-center text-[var(--spc-view-muted,#64748b)] text-[13px] shadow-sm">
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
                onExportExcel={canMasterExport && canExportPower ? handleExportMaster : null}
                onImportExcel={canImportAny && canImportPower ? () => setImportDataset(defaultImportDataset) : null}
                syncControls={syncControls}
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
                syncControls={syncControls}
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
                syncControls={syncControls}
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
                syncControls={syncControls}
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
                syncControls={syncControls}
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
                syncControls={syncControls}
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
                syncControls={syncControls}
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
                syncControls={syncControls}
              />
            )}

            {effectiveSubTab === 'audit_export' && visibleTabs.some((t) => t.id === 'audit_export') && (() => {
              const actionBadgeStyle = (act = '') => {
                const a = String(act).toUpperCase();
                if (a.includes('RETURN') || a.includes('RETIRE')) return { bg: '#fef2f2', color: '#b91c1c' };
                if (a.includes('ISSUE') || a.includes('SIGNATURE')) return { bg: '#f0fdfa', color: '#0f766e' };
                if (a.includes('REGISTER') || a.includes('CREATE') || a.includes('RENEW')) return { bg: '#ecfdf5', color: '#047857' };
                if (a.includes('IMPORT')) return { bg: '#eef2ff', color: '#3730a3' };
                return { bg: '#eff6ff', color: '#1d4ed8' };
              };
              const pageStartIdx = (auditPag.currentPage - 1) * (auditPag.pageSize === 100000 ? 0 : auditPag.pageSize);
              const auditFilterCount =
                (auditActor ? 1 : 0) +
                (auditActionFilter !== 'ALL' ? 1 : 0) +
                (auditFrom || auditTo ? 1 : 0);
              const auditDateCount = auditFrom || auditTo ? 1 : 0;

              return (
                <div className="flex flex-col gap-2">
                  {/* Compact Bar 1 */}
                  <div className="crm-saas-card px-2.5 py-1.5 flex items-center justify-between flex-wrap gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="w-6 h-6 rounded-md bg-indigo-50 text-indigo-600 inline-flex items-center justify-center shrink-0">
                        <History size={13} />
                      </span>
                      <span className="text-[13px] font-bold text-[var(--spc-view-text,#0f172a)] whitespace-nowrap">Audit Trail &amp; Master Pack</span>
                      <span className="px-2 py-0.5 rounded-md border border-solid border-line bg-raised text-[11.5px] font-semibold text-ink tabular-nums whitespace-nowrap">
                        {filteredAuditLogs.length}{(auditSearch || auditFilterCount > 0) ? ` / ${workspace.auditLogs.length}` : ''}
                      </span>
                    </div>
                    <div className="hidden md:flex items-center gap-1.5 flex-wrap">
                      {syncControls}
                      {canMasterExport && canExportPower && (
                        <ExportSplitButton
                          onExportExcel={handleExportAuditExcel}
                          onExportCsv={handleExportAuditCsv}
                          filteredCount={filteredAuditLogs.length}
                          label="Export"
                          size="xs"
                          allowExport={canMasterExport && canExportPower}
                        />
                      )}
                      {canImportAny && (
                        <ImportActionButton
                          label="Import"
                          size="xs"
                          allowImport={canImportAny}
                          onClick={() => setImportDataset('master')}
                        />
                      )}
                      {auditView.toggle}
                      {canMasterExport && canExportPower && (
                        <button
                          type="button"
                          onClick={handleExportMaster}
                          className="h-8 inline-flex items-center gap-1.5 px-3 rounded-lg border-0 bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold cursor-pointer shadow-sm transition-colors whitespace-nowrap"
                          title="6-Sheet Workbook: Compliance & Contracts · Company Assets · Custody Trail · Maintenance Logs · Monthly Telecom Bills · Audit Trail"
                        >
                          <Download size={13} /> Master Excel
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Bar 2: Embedded Filters + Table */}
                  <div className="crm-saas-card p-2.5 flex flex-col gap-2">
                    <UniversalFilterBar
                      variant="embedded"
                      searchValue={auditSearch}
                      onSearchChange={setAuditSearch}
                      searchPlaceholder="Search user, asset, summary..."
                      searchAriaLabel="Search audit trail"
                      filterSheetTitle="Audit Filters"
                      moreMenuTitle="Audit & Master Actions"
                      activeFilterCount={auditFilterCount}
                      moreFilterCount={auditDateCount}
                      onReset={() => {
                        setAuditSearch('');
                        setAuditFrom('');
                        setAuditTo('');
                        setAuditActor('');
                        setAuditActionFilter('ALL');
                      }}
                      filters={
                        <>
                          <select aria-label="Audit employee" value={auditActor} onChange={(e) => setAuditActor(e.target.value)} className={UFB_SELECT_CLASS}>
                            <option value="">All employees</option>
                            {[...new Set(workspace.auditLogs.map((row) => row.actor_name).filter(Boolean))].sort().map((name) => (
                              <option key={name}>{name}</option>
                            ))}
                          </select>
                          <select aria-label="Audit action" value={auditActionFilter} onChange={(e) => setAuditActionFilter(e.target.value)} className={UFB_SELECT_CLASS}>
                            <option value="ALL">All Actions</option>
                            {Array.from(new Set(workspace.auditLogs.map((l) => l.action).filter(Boolean))).map((act) => (
                              <option key={act} value={act}>{act}</option>
                            ))}
                          </select>
                        </>
                      }
                      moreFilters={
                        <>
                          <label className="flex flex-col gap-1 text-xs font-semibold text-muted">
                            From (IST)
                            <input type="date" title="Audit from (IST)" value={auditFrom} onChange={(e) => setAuditFrom(e.target.value)} className={`${UFB_SELECT_CLASS} w-full`} />
                          </label>
                          <label className="flex flex-col gap-1 text-xs font-semibold text-muted">
                            To (IST)
                            <input type="date" title="Audit to (IST)" value={auditTo} min={auditFrom} onChange={(e) => setAuditTo(e.target.value)} className={`${UFB_SELECT_CLASS} w-full`} />
                          </label>
                        </>
                      }
                      mobileMoreItems={[
                        ...(canImportAny && canImportPower ? [{ key: 'import_master', label: 'Import from Excel', icon: Upload, onClick: () => setImportDataset('master') }] : []),
                        ...(canMasterExport && canExportPower ? [{
                          key: 'export_audit_excel',
                          label: 'Export Audit Excel',
                          icon: FileSpreadsheet,
                          onClick: handleExportAuditExcel,
                        }] : []),
                        ...(canMasterExport && canExportPower ? [{
                          key: 'export_audit_csv',
                          label: 'Export Audit CSV',
                          icon: Download,
                          onClick: handleExportAuditCsv,
                        }] : []),
                        ...(canMasterExport && canExportPower ? [{ key: 'export_master', label: 'Download Master Excel', icon: Download, onClick: handleExportMaster }] : []),
                      ]}
                    />

                    {filteredAuditLogs.length === 0 ? (
                      <div className="p-6 text-center rounded-xl border border-dashed border-[var(--spc-view-border,#cbd5e1)] bg-[var(--spc-view-raised,#f8fafc)]/50 text-xs text-[var(--spc-view-muted,#64748b)]">
                        No matching audit entries recorded yet.
                      </div>
                    ) : (
                      <div className="border border-solid border-[var(--spc-view-border,#e2e8f0)] rounded-xl overflow-hidden">
                        <div className={auditView.props.view === 'tiles' ? 'overflow-visible' : 'overflow-auto max-h-[calc(100vh-245px)] min-h-[180px]'}>
                            <MobileTableView {...auditView.props}>
                            <table data-column-resize-managed="true" className="table-fixed w-full border-collapse text-xs" style={{ minWidth: auditTotalMinWidth }}>
                              <thead>
                                <tr className="bg-[var(--spc-view-raised,#f8fafc)] text-left text-[var(--spc-view-muted,#64748b)] text-[11px] font-semibold uppercase tracking-wider">
                                  <th className="px-3 py-2.5" style={{ ...STICKY_TH_BASE_STYLE, width: auditResize.colWidths.idx, minWidth: AUDIT_MIN_WIDTHS.idx }}>
                                    #
                                    <ColumnResizer colKey="idx" isResizing={auditResize.resizingCol === 'idx'} onResizeStart={auditResize.handleResizeStart} onReset={auditResize.resetColWidth} />
                                  </th>
                                  <th className="px-3 py-2.5 whitespace-nowrap" style={{ ...STICKY_TH_BASE_STYLE, width: auditResize.colWidths.ts, minWidth: AUDIT_MIN_WIDTHS.ts }}>
                                    Timestamp (IST)
                                    <ColumnResizer colKey="ts" isResizing={auditResize.resizingCol === 'ts'} onResizeStart={auditResize.handleResizeStart} onReset={auditResize.resetColWidth} />
                                  </th>
                                  <th className="px-3 py-2.5" style={{ ...STICKY_TH_BASE_STYLE, width: auditResize.colWidths.action, minWidth: AUDIT_MIN_WIDTHS.action }}>
                                    Action
                                    <ColumnResizer colKey="action" isResizing={auditResize.resizingCol === 'action'} onResizeStart={auditResize.handleResizeStart} onReset={auditResize.resetColWidth} />
                                  </th>
                                  <th className="px-3 py-2.5" style={{ ...STICKY_TH_BASE_STYLE, width: auditResize.colWidths.actor, minWidth: AUDIT_MIN_WIDTHS.actor }}>
                                    Actor &amp; Role
                                    <ColumnResizer colKey="actor" isResizing={auditResize.resizingCol === 'actor'} onResizeStart={auditResize.handleResizeStart} onReset={auditResize.resetColWidth} />
                                  </th>
                                  <th className="px-3 py-2.5" style={{ ...STICKY_TH_BASE_STYLE, width: auditResize.colWidths.entity, minWidth: AUDIT_MIN_WIDTHS.entity }}>
                                    Entity
                                    <ColumnResizer colKey="entity" isResizing={auditResize.resizingCol === 'entity'} onResizeStart={auditResize.handleResizeStart} onReset={auditResize.resetColWidth} />
                                  </th>
                                  <th className="px-3 py-2.5" style={{ ...STICKY_TH_BASE_STYLE, minWidth: AUDIT_MIN_WIDTHS.summary }}>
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
                                    <tr key={log.id} className="border-0 border-b border-solid border-[var(--spc-view-border,#f1f5f9)] hover:bg-[var(--spc-view-info-bg,#f8fafc)] transition-colors">
                                      <td className="px-3 py-2.5 text-[var(--spc-view-muted,#64748b)] font-semibold tabular-nums">{pageStartIdx + idx + 1}</td>
                                      <td className="px-3 py-2.5 whitespace-nowrap text-[11px] text-[var(--spc-view-muted,#475569)] tabular-nums">
                                        {formatISTDateTime(log.created_at)}
                                      </td>
                                      <td className="px-3 py-2.5 whitespace-nowrap">
                                        <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold tracking-wide" style={{ background: badge.bg, color: badge.color }}>
                                          {log.action}
                                        </span>
                                      </td>
                                      <td className="px-3 py-2.5 whitespace-nowrap">
                                        <div className="font-semibold text-[var(--spc-view-text,#0f172a)]">{log.actor_name || 'System'}</div>
                                        <div className="text-[11px] text-[var(--spc-view-muted,#64748b)]">{log.actor_role || '—'}</div>
                                      </td>
                                      <td className="px-3 py-2.5 text-[11px] text-[var(--spc-view-muted,#475569)] capitalize whitespace-nowrap">
                                        {displayEntity}
                                      </td>
                                      <td className="px-3 py-2.5 font-medium text-[var(--spc-view-text,#0f172a)]">
                                        {displaySummary}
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
                              currentPage={auditPag.currentPage}
                              totalRecords={auditPag.totalRecords}
                              pageSize={auditPag.pageSize}
                              onPageChange={auditPag.onPageChange}
                              onPageSizeChange={auditPag.onPageSizeChange}
                            />
                          </div>
                        </div>
                    )}
                  </div>
                </div>
              );
            })()}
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
