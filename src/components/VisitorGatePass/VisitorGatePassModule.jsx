'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import {
  AlertTriangle,
  ArrowLeftRight,
  BadgeCheck,
  Briefcase,
  Clock,
  History,
  LayoutDashboard,
  Package,
  RefreshCw,
  Settings2,
  ShieldCheck,
} from 'lucide-react';
import styles from './VisitorGatePass.module.css';
import { getVisitorGatePassWorkspace } from '@/app/actions/visitorGatePass';
import { getSubItemPermissions } from '@/utils/permissionUtils';
import WorkspaceSkeleton from '@/components/WorkspaceSkeleton';
import VisitorDashboardTab from './VisitorDashboardTab';
import SecurityDeskTab from './SecurityDeskTab';
import VisitorPassesTab from './VisitorPassesTab';
import EmployeePassesTab from './EmployeePassesTab';
import MaterialPassesTab from './MaterialPassesTab';
import RgpTrackerTab from './RgpTrackerTab';
import { AuditExportTab, MovementLogsTab } from './MovementAuditTabs';
import GateSetupTab from './GateSetupTab';

const VisitorPassModal = dynamic(() => import('./modals/VisitorPassModal'), { ssr: false });
const EmployeePassModal = dynamic(() => import('./modals/EmployeePassModal'), { ssr: false });
const MaterialPassModal = dynamic(() => import('./modals/MaterialPassModal'), { ssr: false });
const RgpReturnModal = dynamic(() => import('./modals/RgpReturnModal'), { ssr: false });
const QrPassPrintModal = dynamic(() => import('./modals/QrPassPrintModal'), { ssr: false });

const TABS = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'security_desk', label: 'Security Check-In / Out', icon: ShieldCheck },
  { id: 'visitor_passes', label: 'Visitor Passes', icon: BadgeCheck },
  { id: 'employee_passes', label: 'Employee Gate Pass', icon: Briefcase },
  { id: 'material_passes', label: 'Material Pass (RGP/NRGP)', icon: Package },
  { id: 'rgp_tracker', label: 'RGP Return Tracker', icon: Clock },
  { id: 'movement_logs', label: 'Gate Movement Logs', icon: ArrowLeftRight },
  { id: 'audit_export', label: 'Audit & Exports', icon: History },
  { id: 'setup', label: 'Gate Setup & Rules', icon: Settings2 },
];

export default function VisitorGatePassModule({
  tenantId = null,
  adminCompanyFilter = 'All',
  userRole = '',
  moduleAccess = {},
  branches = [],
  initialSubTab = 'dashboard',
  activeSubTab = null,
  onSubTabChange = null,
}) {
  const [subTab, setSubTab] = useState(activeSubTab || initialSubTab || 'dashboard');
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [schemaPending, setSchemaPending] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [toast, setToast] = useState(null);
  const [workspace, setWorkspace] = useState(null);

  // Modal state
  const [visitorModal, setVisitorModal] = useState(null); // { initial, defaultCheckIn }
  const [employeeModal, setEmployeeModal] = useState(null); // { initial }
  const [materialModal, setMaterialModal] = useState(null); // { initial, defaultPassType }
  const [returnModalPass, setReturnModalPass] = useState(null);
  const [printTarget, setPrintTarget] = useState(null); // { kind, pass }

  const onSubTabChangeRef = useRef(onSubTabChange);
  useEffect(() => {
    onSubTabChangeRef.current = onSubTabChange;
  }, [onSubTabChange]);

  const showToast = useCallback((message, type = 'success') => {
    setToast({ message, type });
    setTimeout(() => setToast(null), 4000);
  }, []);

  const loadWorkspace = useCallback(async ({ silent = false } = {}) => {
    if (!silent) setLoading(true);
    setSyncing(true);
    try {
      const res = await getVisitorGatePassWorkspace({ requestedTenantId: tenantId, branch: adminCompanyFilter });
      if (!res?.success) {
        setSchemaPending(Boolean(res?.schemaPending));
        setErrorMsg(res?.error || 'Could not load Visitor & Gate Pass.');
        setWorkspace(null);
        return;
      }
      setSchemaPending(false);
      setErrorMsg('');
      setWorkspace(res);
    } catch (err) {
      setErrorMsg(err?.message || 'Unexpected error.');
    } finally {
      setLoading(false);
      setSyncing(false);
    }
  }, [tenantId, adminCompanyFilter]);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await getVisitorGatePassWorkspace({ requestedTenantId: tenantId, branch: adminCompanyFilter });
        if (!active) return;
        if (!res?.success) {
          setSchemaPending(Boolean(res?.schemaPending));
          setErrorMsg(res?.error || 'Could not load Visitor & Gate Pass.');
          setWorkspace(null);
          return;
        }
        setSchemaPending(false);
        setErrorMsg('');
        setWorkspace(res);
      } catch (err) {
        if (active) setErrorMsg(err?.message || 'Unexpected error.');
      } finally {
        if (active) {
          setLoading(false);
          setSyncing(false);
        }
      }
    })();
    return () => {
      active = false;
    };
  }, [tenantId, adminCompanyFilter]);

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

  return (
    <div className={styles.workspace} style={{ display: 'flex', flexDirection: 'column', gap: 12, padding: '12px 14px' }}>
      {/* Header & Sub-tab Bar */}
      <div className={styles.card} style={{ padding: '12px 14px', display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div style={{ width: 38, height: 38, borderRadius: 10, background: 'rgba(79,70,229,0.12)', color: 'var(--accent-color, #4f46e5)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <ShieldCheck size={20} />
            </div>
            <div>
              <h1 style={{ margin: 0, fontSize: 17, fontWeight: 900 }}>Visitor &amp; Gate Pass (In / Out)</h1>
              <div style={{ fontSize: 11.5, color: 'var(--spc-view-muted, #64748b)' }}>
                QR Visitor Pass · Employee Gate Pass · Material Pass (RGP / NRGP) · Security Check-In
              </div>
            </div>
          </div>
          <button
            type="button"
            disabled={syncing}
            onClick={() => loadWorkspace({ silent: Boolean(workspace) })}
            style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '6px 12px', borderRadius: 8, border: '1px solid var(--spc-view-border, #cbd5e1)', background: 'transparent', color: 'inherit', fontSize: 12.5, fontWeight: 700, cursor: 'pointer' }}
          >
            <RefreshCw size={14} className={syncing ? 'animate-spin' : ''} /> Refresh
          </button>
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

      {/* Toast */}
      {toast && (
        <div
          style={{
            padding: '9px 14px',
            borderRadius: 10,
            fontSize: 12.5,
            fontWeight: 700,
            background: toast.type === 'error' ? '#fff1f2' : '#ecfdf5',
            border: `1px solid ${toast.type === 'error' ? '#fecdd3' : '#a7f3d0'}`,
            color: toast.type === 'error' ? '#be123c' : '#047857',
          }}
        >
          {toast.message}
        </div>
      )}

      {/* Schema Pending / Error Banner */}
      {errorMsg && (
        <div className={styles.card} style={{ padding: 18, borderColor: schemaPending ? '#fde68a' : '#fecdd3', background: schemaPending ? '#fffbeb' : '#fff1f2', color: schemaPending ? '#92400e' : '#be123c' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 800, fontSize: 14 }}>
            <AlertTriangle size={18} />
            {schemaPending ? 'Database Migration Pending' : 'Unable to Load Module'}
          </div>
          <div style={{ fontSize: 13, marginTop: 6 }}>{errorMsg}</div>
          {schemaPending && (
            <div style={{ fontSize: 12, marginTop: 8 }}>
              Run <code>migrations/92_visitor_gate_pass.sql</code> once in your Supabase SQL Editor, then click <strong>Refresh</strong>.
            </div>
          )}
        </div>
      )}

      {/* Tab Content */}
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
              canAddVisitor={Boolean(subTabsPerms.security_desk?.add || subTabsPerms.visitor_passes?.add)}
              canEditDesk={Boolean(subTabsPerms.security_desk?.edit)}
              onQuickWalkIn={() => setVisitorModal({ initial: null, defaultCheckIn: true })}
              onOpenRgpReturn={(pass) => setReturnModalPass(pass)}
              onDataChanged={() => loadWorkspace({ silent: true })}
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
              onPrint={(kind, pass) => setPrintTarget({ kind, pass })}
              onDataChanged={() => loadWorkspace({ silent: true })}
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
              onPrint={(kind, pass) => setPrintTarget({ kind, pass })}
              onDataChanged={() => loadWorkspace({ silent: true })}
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
              onPrint={(kind, pass) => setPrintTarget({ kind, pass })}
              onOpenReturn={(m) => setReturnModalPass(m)}
              onDataChanged={() => loadWorkspace({ silent: true })}
              onToast={showToast}
            />
          )}

          {activeTab === 'rgp_tracker' && (
            <RgpTrackerTab
              tenantId={tenantId}
              passes={workspace.materialPasses}
              perms={subTabsPerms.rgp_tracker || {}}
              onOpenReturn={(m) => setReturnModalPass(m)}
              onPrint={(kind, pass) => setPrintTarget({ kind, pass })}
              onDataChanged={() => loadWorkspace({ silent: true })}
              onToast={showToast}
            />
          )}

          {activeTab === 'movement_logs' && <MovementLogsTab logs={workspace.movementLogs} />}
          {activeTab === 'audit_export' && <AuditExportTab auditLogs={workspace.auditLogs} />}

          {activeTab === 'setup' && (
            <GateSetupTab
              tenantId={tenantId}
              settings={settings}
              branches={branches}
              canEdit={Boolean(subTabsPerms.setup?.edit)}
              onSaved={() => loadWorkspace({ silent: true })}
              onToast={showToast}
            />
          )}
        </>
      )}

      {/* Modals */}
      {visitorModal && (
        <VisitorPassModal
          initial={visitorModal.initial}
          defaultCheckIn={Boolean(visitorModal.defaultCheckIn)}
          tenantId={tenantId}
          settings={settings}
          branches={branches}
          employees={workspace?.employees || []}
          onClose={() => setVisitorModal(null)}
          onSaved={(pass) => {
            setVisitorModal(null);
            showToast(`Visitor pass ${pass.pass_code} saved.`);
            loadWorkspace({ silent: true });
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
            loadWorkspace({ silent: true });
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
            loadWorkspace({ silent: true });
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
            loadWorkspace({ silent: true });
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
    </div>
  );
}
