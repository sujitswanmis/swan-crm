'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import {
  AlertTriangle,
  ArrowLeftRight,
  BadgeCheck,
  Briefcase,
  Clock,
  CloudOff,
  Database,
  History,
  LayoutDashboard,
  Package,
  RefreshCw,
  Settings2,
  ShieldCheck,
  Zap,
} from 'lucide-react';
import styles from './VisitorGatePass.module.css';
import { getVisitorGatePassDelta, getVisitorGatePassWorkspace } from '@/app/actions/visitorGatePass';
import { getSubItemPermissions } from '@/utils/permissionUtils';
import {
  applyVgpDelta,
  buildVgpScopeKey,
  readVgpLocalSnapshot,
  saveVgpLocalSnapshot,
} from '@/utils/visitorGatePassLocalDb';
import WorkspaceSkeleton from '@/components/WorkspaceSkeleton';
import VisitorDashboardTab from './VisitorDashboardTab';
import SecurityDeskTab from './SecurityDeskTab';
import VisitorPassesTab from './VisitorPassesTab';
import EmployeePassesTab from './EmployeePassesTab';
import MaterialPassesTab from './MaterialPassesTab';
import RgpTrackerTab from './RgpTrackerTab';
import { AuditExportTab, MovementLogsTab } from './MovementAuditTabs';
import GateSetupTab from './GateSetupTab';
import { VgpMobileNav } from './VgpMobileCard';

const VisitorPassModal = dynamic(() => import('./modals/VisitorPassModal'), { ssr: false });
const EmployeePassModal = dynamic(() => import('./modals/EmployeePassModal'), { ssr: false });
const MaterialPassModal = dynamic(() => import('./modals/MaterialPassModal'), { ssr: false });
const RgpReturnModal = dynamic(() => import('./modals/RgpReturnModal'), { ssr: false });
const QrPassPrintModal = dynamic(() => import('./modals/QrPassPrintModal'), { ssr: false });
const PassDetailModal = dynamic(() => import('./modals/PassDetailModal'), { ssr: false });

const TABS = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'security_desk', label: 'Security Desk', icon: ShieldCheck },
  { id: 'visitor_passes', label: 'Visitors', icon: BadgeCheck },
  { id: 'employee_passes', label: 'Employee Pass', icon: Briefcase },
  { id: 'material_passes', label: 'RGP / NRGP', icon: Package },
  { id: 'rgp_tracker', label: 'RGP Returns', icon: Clock },
  { id: 'movement_logs', label: 'In/Out Logs', icon: ArrowLeftRight },
  { id: 'audit_export', label: 'Audit & Export', icon: History },
  { id: 'setup', label: 'Gate Setup', icon: Settings2 },
];

const MEMORY_CACHE = new Map();
const AUTO_SYNC_INTERVAL_MS = 60_000;

export default function VisitorGatePassModule({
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
  const emailHint = String(userEmail || moduleAccess?._userEmail || '').trim().toLowerCase();
  const memScopeKey = adminCompanyFilter === 'All' && tenantId && tenantId !== 'default'
    ? buildVgpScopeKey(tenantId, emailHint)
    : null;
  const memCached = useMemo(() => (memScopeKey ? MEMORY_CACHE.get(memScopeKey) || null : null), [memScopeKey]);

  const [subTab, setSubTab] = useState(activeSubTab || initialSubTab || 'dashboard');
  const [loading, setLoading] = useState(!memCached);
  const [syncing, setSyncing] = useState(false);
  const [syncState, setSyncState] = useState(memCached ? 'local' : 'idle');
  const [lastDeltaCount, setLastDeltaCount] = useState(0);
  const [schemaPending, setSchemaPending] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [toast, setToast] = useState(null);
  const [workspace, setWorkspace] = useState(() => memCached);

  const [visitorModal, setVisitorModal] = useState(null);
  const [employeeModal, setEmployeeModal] = useState(null);
  const [materialModal, setMaterialModal] = useState(null);
  const [returnModalPass, setReturnModalPass] = useState(null);
  const [printTarget, setPrintTarget] = useState(null);
  const [detailTarget, setDetailTarget] = useState(null);

  const workspaceRef = useRef(workspace);
  useEffect(() => {
    workspaceRef.current = workspace;
  }, [workspace]);

  const syncSeqRef = useRef(0);
  const onSubTabChangeRef = useRef(onSubTabChange);
  useEffect(() => {
    onSubTabChangeRef.current = onSubTabChange;
  }, [onSubTabChange]);

  const showToast = useCallback((message, type = 'success') => {
    setToast({ message, type });
    setTimeout(() => setToast(null), 4000);
  }, []);

  const persistWorkspace = useCallback((data) => {
    if (!data || adminCompanyFilter !== 'All') return;
    const effTenant = data.tenantId || tenantId;
    const effEmail = String(data.actor?.email || emailHint || '').trim().toLowerCase();
    if (effTenant && effTenant !== 'default') {
      MEMORY_CACHE.set(buildVgpScopeKey(effTenant, emailHint), data);
      if (effEmail) MEMORY_CACHE.set(buildVgpScopeKey(effTenant, effEmail), data);
      saveVgpLocalSnapshot(effTenant, effEmail || emailHint, data, data.serverSyncedAt).catch(() => {});
    }
  }, [adminCompanyFilter, tenantId, emailHint]);

  const runFullSync = useCallback(async ({ silent = false } = {}) => {
    const seq = ++syncSeqRef.current;
    if (!silent) setLoading(true);
    setSyncing(true);
    setSyncState('syncing');
    try {
      const res = await getVisitorGatePassWorkspace({ requestedTenantId: tenantId, branch: adminCompanyFilter });
      if (seq !== syncSeqRef.current) return;
      if (!res?.success) {
        if (typeof navigator !== 'undefined' && !navigator.onLine && workspaceRef.current) {
          setSyncState('offline');
          return;
        }
        setSchemaPending(Boolean(res?.schemaPending));
        setErrorMsg(res?.error || 'Could not load Visitor & Gate Pass.');
        setWorkspace(null);
        return;
      }
      setSchemaPending(false);
      setErrorMsg('');
      setWorkspace(res);
      setLastDeltaCount(0);
      setSyncState('live');
      persistWorkspace(res);
    } catch (err) {
      if (seq !== syncSeqRef.current) return;
      if (workspaceRef.current) {
        setSyncState('offline');
      } else {
        setErrorMsg(err?.message || 'Unexpected error.');
      }
    } finally {
      if (seq === syncSeqRef.current) {
        setLoading(false);
        setSyncing(false);
      }
    }
  }, [tenantId, adminCompanyFilter, persistWorkspace]);

  const runDeltaSync = useCallback(async (baseState = null, { forceFullIfMissing = true } = {}) => {
    const current = baseState || workspaceRef.current;
    const cursor = current?.serverSyncedAt;
    if (!cursor || !current?.actor?.userId || adminCompanyFilter !== 'All') {
      if (forceFullIfMissing) await runFullSync({ silent: Boolean(current) });
      return;
    }
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setSyncState('offline');
      return;
    }
    const seq = ++syncSeqRef.current;
    setSyncing(true);
    try {
      const delta = await getVisitorGatePassDelta({
        requestedTenantId: tenantId,
        since: cursor,
        viewerId: current.actor.userId,
        branch: adminCompanyFilter,
      });
      if (seq !== syncSeqRef.current) return;
      if (!delta?.success) {
        if (delta?.requiresFullSync) {
          await runFullSync({ silent: true });
          return;
        }
        if (delta?.schemaPending) {
          setSchemaPending(true);
          setErrorMsg(delta.error || 'Database migration pending.');
        } else {
          setSyncState('offline');
        }
        return;
      }
      const { nextState, changedCount } = applyVgpDelta(current, delta);
      setSchemaPending(false);
      setErrorMsg('');
      setWorkspace(nextState);
      setLastDeltaCount(changedCount);
      setSyncState('live');
      persistWorkspace(nextState);
    } catch {
      if (seq === syncSeqRef.current) setSyncState('offline');
    } finally {
      if (seq === syncSeqRef.current) {
        setLoading(false);
        setSyncing(false);
      }
    }
  }, [tenantId, adminCompanyFilter, persistWorkspace, runFullSync]);

  // 0ms LocalDB hydration + background incremental delta sync
  useEffect(() => {
    let active = true;
    (async () => {
      let hydrated = workspaceRef.current;
      if (!hydrated && adminCompanyFilter === 'All' && tenantId && tenantId !== 'default') {
        const snap = await readVgpLocalSnapshot(tenantId, emailHint);
        if (active && snap?.data?.tenantId === tenantId) {
          hydrated = snap.data;
          setWorkspace(snap.data);
          setLoading(false);
          setSyncState('local');
        }
      }
      if (!active) return;
      if (hydrated?.serverSyncedAt && adminCompanyFilter === 'All') {
        await runDeltaSync(hydrated, { forceFullIfMissing: true });
      } else {
        await runFullSync({ silent: Boolean(hydrated) });
      }
    })();
    return () => {
      active = false;
    };
  }, [tenantId, adminCompanyFilter, emailHint, runDeltaSync, runFullSync]);

  // 60s silent background delta sync + focus/online sync
  useEffect(() => {
    const tick = () => {
      if (document.visibilityState === 'visible') {
        runDeltaSync(null, { forceFullIfMissing: false });
      }
    };
    const timer = setInterval(tick, AUTO_SYNC_INTERVAL_MS);
    const onOnline = () => runDeltaSync(null, { forceFullIfMissing: false });
    const onOffline = () => setSyncState('offline');
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    window.addEventListener('focus', tick);
    return () => {
      clearInterval(timer);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('focus', tick);
    };
  }, [runDeltaSync]);

  const effectiveSubTab = activeSubTab || subTab;

  const visibleTabs = useMemo(() => {
    return TABS.filter((t) => {
      const serverPerm = workspace?.perms?.subTabs?.[t.id];
      if (serverPerm) return serverPerm.view === true;
      return getSubItemPermissions(moduleAccess, userRole, 'visitor_gate_pass', t.id).view === true;
    });
  }, [workspace, moduleAccess, userRole]);

  const activeTab = useMemo(() => {
    if (visibleTabs.some((t) => t.id === effectiveSubTab)) return effectiveSubTab;
    return visibleTabs[0]?.id || 'dashboard';
  }, [visibleTabs, effectiveSubTab]);

  const handleTabChange = (nextId) => {
    setSubTab(nextId);
    if (typeof onSubTabChangeRef.current === 'function') onSubTabChangeRef.current(nextId);
  };

  if (loading && !workspace && !errorMsg) {
    return <WorkspaceSkeleton variant="table" />;
  }

  const subTabsPerms = workspace?.perms?.subTabs || {};
  const isManager = Boolean(workspace?.perms?.isManager);
  const settings = workspace?.settings || {};

  const renderSyncPill = () => {
    if (syncState === 'offline') {
      return <span className={`${styles.syncPill} ${styles.syncPillWarn}`}><CloudOff size={12} /> Offline Cache</span>;
    }
    if (syncState === 'local') {
      return <span className={styles.syncPill}><Database size={12} /> Instant Cache</span>;
    }
    if (syncing) {
      return <span className={styles.syncPill}><RefreshCw size={12} className="animate-spin" /> Syncing…</span>;
    }
    return (
      <span className={`${styles.syncPill} ${styles.syncPillLive}`} title="Encrypted LocalDB + incremental delta sync active">
        <Zap size={12} /> Live{lastDeltaCount > 0 ? ` (+${lastDeltaCount})` : ''}
      </span>
    );
  };

  return (
    <div className={styles.workspace}>
      <div className={styles.mobileHeaderTop}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
          <div style={{ width: 32, height: 32, borderRadius: 9, background: 'rgba(15,118,110,0.14)', color: 'var(--accent-color, #0f766e)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
            <ShieldCheck size={17} />
          </div>
          <h1 style={{ margin: 0, fontSize: 15, fontWeight: 900, lineHeight: 1.2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            Visitor &amp; Gate Pass
          </h1>
        </div>
        {renderSyncPill()}
      </div>

      <VgpMobileNav
        tabs={visibleTabs}
        activeTab={activeTab}
        onSelectTab={handleTabChange}
        onRefresh={() => runFullSync({ silent: Boolean(workspace) })}
        syncing={syncing}
        syncState={syncState}
      />

      <div className={`${styles.headerCard} ${styles.desktopHeaderBar}`}>
        <div className={styles.headerTop}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div style={{ width: 38, height: 38, borderRadius: 10, background: 'rgba(15,118,110,0.14)', color: 'var(--accent-color, #0f766e)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
              <ShieldCheck size={20} />
            </div>
            <div>
              <h1 style={{ margin: 0, fontSize: 16.5, fontWeight: 900, lineHeight: 1.2 }}>Visitor &amp; Gate Pass (In / Out)</h1>
              <div style={{ fontSize: 11.5, color: 'var(--spc-view-muted, #64748b)' }}>
                QR Visitor · Employee Pass · RGP / NRGP · Security Desk
              </div>
            </div>
          </div>
          <div className={styles.headerActions}>
            {renderSyncPill()}
            <button
              type="button"
              disabled={syncing}
              onClick={() => runFullSync({ silent: Boolean(workspace) })}
              className={styles.actionBtnSm}
              title="Full refresh from cloud"
            >
              <RefreshCw size={14} className={syncing ? 'animate-spin' : ''} />
              <span>Sync</span>
            </button>
          </div>
        </div>

        <div className={styles.tabBar} role="tablist">
          {visibleTabs.map((t) => {
            const Icon = t.icon;
            const active = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={active}
                className={`${styles.tabBtn} ${active ? styles.tabBtnActive : ''}`}
                onClick={() => handleTabChange(t.id)}
              >
                <Icon size={14} /> {t.label}
              </button>
            );
          })}
        </div>
      </div>

      {toast && (
        <div className={`${styles.badge} ${toast.type === 'error' ? styles.tone_rose : styles.tone_emerald}`} style={{ borderRadius: 10, padding: '9px 14px', fontSize: 12.5, whiteSpace: 'normal' }}>
          {toast.message}
        </div>
      )}

      {errorMsg && (
        <div className={styles.card} style={{ padding: 16, borderColor: schemaPending ? 'rgba(245,158,11,0.45)' : 'rgba(244,63,94,0.45)', background: schemaPending ? 'rgba(245,158,11,0.1)' : 'rgba(244,63,94,0.1)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 800, fontSize: 14 }}>
            <AlertTriangle size={18} />
            {schemaPending ? 'Database Migration Pending' : 'Unable to Load Module'}
          </div>
          <div style={{ fontSize: 13, marginTop: 6 }}>{errorMsg}</div>
        </div>
      )}

      {workspace && !errorMsg && (
        <>
          {activeTab === 'dashboard' && (
            <VisitorDashboardTab
              visitorPasses={workspace.visitorPasses}
              employeePasses={workspace.employeePasses}
              materialPasses={workspace.materialPasses}
              movementLogs={workspace.movementLogs}
              canAddVisitor={Boolean(subTabsPerms.visitor_passes?.add || subTabsPerms.security_desk?.add)}
              canAddEmployee={Boolean(subTabsPerms.employee_passes?.add)}
              canAddMaterial={Boolean(subTabsPerms.material_passes?.add)}
              onNavigate={handleTabChange}
              onQuickWalkIn={() => setVisitorModal({ initial: null, defaultCheckIn: true })}
              onNewEmployeePass={() => setEmployeeModal({ initial: null })}
              onNewMaterialPass={(pt) => setMaterialModal({ initial: null, defaultPassType: pt })}
              onOpenPrint={(kind, pass) => setPrintTarget({ kind, pass })}
            />
          )}

          {activeTab === 'security_desk' && (
            <SecurityDeskTab
              tenantId={tenantId}
              settings={settings}
              visitorPasses={workspace.visitorPasses}
              employeePasses={workspace.employeePasses}
              materialPasses={workspace.materialPasses}
              canAddVisitor={Boolean(subTabsPerms.security_desk?.add || subTabsPerms.visitor_passes?.add)}
              canEditDesk={Boolean(subTabsPerms.security_desk?.edit)}
              onQuickWalkIn={() => setVisitorModal({ initial: null, defaultCheckIn: true })}
              onOpenRgpReturn={(pass) => setReturnModalPass(pass)}
              onDataChanged={() => runDeltaSync(null, { forceFullIfMissing: true })}
              onToast={showToast}
            />
          )}

          {activeTab === 'visitor_passes' && (
            <VisitorPassesTab
              tenantId={tenantId}
              passes={workspace.visitorPasses}
              perms={subTabsPerms.visitor_passes || {}}
              isManager={isManager}
              onAdd={() => setVisitorModal({ initial: null, defaultCheckIn: false })}
              onEdit={(v) => setVisitorModal({ initial: v, defaultCheckIn: false })}
              onView={(v) => setDetailTarget({ kind: 'VISITOR', pass: v })}
              onPrint={(kind, pass) => setPrintTarget({ kind, pass })}
              onDataChanged={() => runDeltaSync(null, { forceFullIfMissing: true })}
              onToast={showToast}
            />
          )}

          {activeTab === 'employee_passes' && (
            <EmployeePassesTab
              tenantId={tenantId}
              passes={workspace.employeePasses}
              perms={subTabsPerms.employee_passes || {}}
              isManager={isManager}
              onAdd={() => setEmployeeModal({ initial: null })}
              onEdit={(e) => setEmployeeModal({ initial: e })}
              onView={(e) => setDetailTarget({ kind: 'EMPLOYEE', pass: e })}
              onPrint={(kind, pass) => setPrintTarget({ kind, pass })}
              onDataChanged={() => runDeltaSync(null, { forceFullIfMissing: true })}
              onToast={showToast}
            />
          )}

          {activeTab === 'material_passes' && (
            <MaterialPassesTab
              tenantId={tenantId}
              passes={workspace.materialPasses}
              perms={subTabsPerms.material_passes || {}}
              isManager={isManager}
              onAdd={(pt) => setMaterialModal({ initial: null, defaultPassType: pt })}
              onEdit={(m) => setMaterialModal({ initial: m, defaultPassType: m.pass_type })}
              onView={(m) => setDetailTarget({ kind: m.pass_type, pass: m })}
              onPrint={(kind, pass) => setPrintTarget({ kind, pass })}
              onOpenReturn={(m) => setReturnModalPass(m)}
              onDataChanged={() => runDeltaSync(null, { forceFullIfMissing: true })}
              onToast={showToast}
            />
          )}

          {activeTab === 'rgp_tracker' && (
            <RgpTrackerTab
              tenantId={tenantId}
              passes={workspace.materialPasses}
              perms={subTabsPerms.rgp_tracker || {}}
              onView={(m) => setDetailTarget({ kind: 'RGP', pass: m })}
              onOpenReturn={(m) => setReturnModalPass(m)}
              onPrint={(kind, pass) => setPrintTarget({ kind, pass })}
              onDataChanged={() => runDeltaSync(null, { forceFullIfMissing: true })}
              onToast={showToast}
            />
          )}

          {activeTab === 'movement_logs' && <MovementLogsTab logs={workspace.movementLogs} />}
          {activeTab === 'audit_export' && <AuditExportTab auditLogs={workspace.auditLogs} />}

          {activeTab === 'setup' && (
            <GateSetupTab
              key={settings?.updated_at || 'vgp-setup-default'}
              tenantId={tenantId}
              settings={settings}
              branches={branches}
              canEdit={Boolean(subTabsPerms.setup?.edit)}
              onSaved={() => runDeltaSync(null, { forceFullIfMissing: true })}
              onToast={showToast}
            />
          )}
        </>
      )}

      {visitorModal && (
        <VisitorPassModal
          initial={visitorModal.initial}
          defaultCheckIn={Boolean(visitorModal.defaultCheckIn)}
          tenantId={tenantId}
          settings={settings}
          branches={branches}
          employees={workspace?.employees || []}
          existingVisitors={workspace?.visitorPasses || []}
          onClose={() => setVisitorModal(null)}
          onSaved={(pass) => {
            setVisitorModal(null);
            showToast(`Visitor pass ${pass.pass_code} saved.`);
            runDeltaSync(null, { forceFullIfMissing: true });
            setPrintTarget({ kind: 'VISITOR', pass });
          }}
        />
      )}

      {employeeModal && (
        <EmployeePassModal
          initial={employeeModal.initial}
          tenantId={tenantId}
          settings={settings}
          branches={branches}
          employees={workspace?.employees || []}
          onClose={() => setEmployeeModal(null)}
          onSaved={(pass) => {
            setEmployeeModal(null);
            showToast(`Employee gate pass ${pass.pass_code} saved.`);
            runDeltaSync(null, { forceFullIfMissing: true });
            setPrintTarget({ kind: 'EMPLOYEE', pass });
          }}
        />
      )}

      {materialModal && (
        <MaterialPassModal
          initial={materialModal.initial}
          defaultPassType={materialModal.defaultPassType}
          tenantId={tenantId}
          settings={settings}
          branches={branches}
          onClose={() => setMaterialModal(null)}
          onSaved={(pass) => {
            setMaterialModal(null);
            showToast(`${pass.pass_type} pass ${pass.pass_code} saved.`);
            runDeltaSync(null, { forceFullIfMissing: true });
            setPrintTarget({ kind: pass.pass_type, pass });
          }}
        />
      )}

      {returnModalPass && (
        <RgpReturnModal
          pass={returnModalPass}
          tenantId={tenantId}
          settings={settings}
          onClose={() => setReturnModalPass(null)}
          onSaved={(pass, receipt) => {
            setReturnModalPass(null);
            showToast(`Return ${receipt?.return_receipt_no || ''} recorded for ${pass.pass_code}.`);
            runDeltaSync(null, { forceFullIfMissing: true });
          }}
        />
      )}

      {printTarget && (
        <QrPassPrintModal
          kind={printTarget.kind}
          pass={printTarget.pass}
          settings={settings}
          onClose={() => setPrintTarget(null)}
        />
      )}

      {detailTarget && (
        <PassDetailModal
          kind={detailTarget.kind}
          pass={detailTarget.pass}
          tenantId={tenantId}
          movementLogs={workspace?.movementLogs || []}
          auditLogs={workspace?.auditLogs || []}
          canDelete={Boolean(
            workspace?.perms?.delete ||
            subTabsPerms[
              detailTarget.kind === 'VISITOR'
                ? 'visitor_passes'
                : detailTarget.kind === 'EMPLOYEE'
                  ? 'employee_passes'
                  : 'material_passes'
            ]?.delete
          )}
          onClose={() => setDetailTarget(null)}
          onPrint={(k, p) => {
            setDetailTarget(null);
            setPrintTarget({ kind: k, pass: p });
          }}
          onArchived={(p) => {
            setDetailTarget(null);
            showToast(`Pass ${p.pass_code} archived.`);
            runDeltaSync(null, { forceFullIfMissing: true });
          }}
        />
      )}
    </div>
  );
}
