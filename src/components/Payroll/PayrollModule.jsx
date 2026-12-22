'use client';

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  IndianRupee,
  Users,
  PlayCircle,
  Wallet,
  FileText,
  Landmark,
  Settings,
  RefreshCw,
  AlertTriangle,
  CalendarCheck,
  Award,
} from 'lucide-react';
import { getPayrollWorkspaceData } from '@/app/actions/payroll';
import { getSubItemPermissions } from '@/utils/permissionUtils';
import PayrollDashboardTab from './PayrollDashboardTab';
import PayrollAttendanceTab from './PayrollAttendanceTab';
import SalaryStructuresTab from './SalaryStructuresTab';
import PayrollRunWizardTab from './PayrollRunWizardTab';
import AdvancesLoansTab from './AdvancesLoansTab';
import GratuityLeaveEncashmentTab from './GratuityLeaveEncashmentTab';
import PayslipsTab from './PayslipsTab';
import BankStatutoryTab from './BankStatutoryTab';
import PayrollSetupTab from './PayrollSetupTab';
import PayslipPrintModal from './PayslipPrintModal';

const TABS = [
  { id: 'dashboard', label: '📊 Dashboard', icon: IndianRupee },
  { id: 'attendance_sync', label: '📅 Attendance & Approvals', icon: CalendarCheck },
  { id: 'structures', label: '💼 Salary & CTC', icon: Users },
  { id: 'run_payroll', label: '⚡ Monthly Payroll Run', icon: PlayCircle },
  { id: 'advances_loans', label: '💳 Advances & Loans', icon: Wallet },
  { id: 'gratuity_encashment', label: '🌴 Gratuity & Encashment', icon: Award },
  { id: 'payslips', label: '🧾 Payslips', icon: FileText },
  { id: 'bank_statutory', label: '🏦 Bank & Statutory', icon: Landmark },
  { id: 'setup', label: '⚙️ Payroll Setup', icon: Settings },
];

export default function PayrollModule({
  tenantId = null,
  userRole = '',
  moduleAccess = {},
  adminCompanyFilter = 'All',
  initialSubTab = 'dashboard',
  activeSubTab = null,
  onSubTabChange = null,
}) {
  const [subTab, setSubTab] = useState(activeSubTab || initialSubTab || 'dashboard');
  const [loading, setLoading] = useState(true);
  const [schemaPending, setSchemaPending] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [toast, setToast] = useState(null);

  const [workspace, setWorkspace] = useState({
    perms: { view: true, add: false, edit: false, manage: false, selfOnly: false },
    settings: {},
    templates: [],
    profiles: [],
    employees: [],
    loans: [],
    runs: [],
    auditLogs: [],
    myPayslips: [],
  });

  const [selectedRunId, setSelectedRunId] = useState(null);
  const [printSlip, setPrintSlip] = useState(null);

  useEffect(() => {
    if (activeSubTab && activeSubTab !== subTab) {
      setSubTab(activeSubTab);
    }
  }, [activeSubTab, subTab]);

  const showToast = useCallback((message, type = 'success') => {
    setToast({ message, type });
    setTimeout(() => setToast(null), 4000);
  }, []);

  const loadWorkspace = useCallback(async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const res = await getPayrollWorkspaceData({
        requestedTenantId: tenantId,
        branchFilter: adminCompanyFilter || 'All',
      });
      if (!res?.success) {
        setSchemaPending(Boolean(res?.schemaPending));
        setErrorMsg(res?.error || 'Could not load Payroll Workspace.');
        return;
      }
      setSchemaPending(false);
      setWorkspace(res);
      if (res.perms?.selfOnly) {
        setSubTab('payslips');
      }
    } catch (err) {
      setErrorMsg(err?.message || 'Unexpected error loading Payroll.');
    } finally {
      setLoading(false);
    }
  }, [tenantId, adminCompanyFilter]);

  useEffect(() => {
    loadWorkspace();
  }, [loadWorkspace]);

  const visibleTabs = useMemo(() => {
    if (workspace.perms?.selfOnly) {
      return TABS.filter((t) => t.id === 'payslips');
    }
    return TABS.filter((t) => {
      const p = getSubItemPermissions(moduleAccess, userRole, 'payroll', t.id);
      return p.view !== false;
    });
  }, [workspace.perms?.selfOnly, moduleAccess, userRole]);

  const handleChangeTab = (nextId) => {
    setSubTab(nextId);
    if (typeof onSubTabChange === 'function') onSubTabChange(nextId);
  };

  return (
    <div
      data-spc-module-theme
      style={{
        display: 'flex',
        flexDirection: 'column',
        minHeight: '100%',
        background: 'var(--spc-view-bg, #f8fafc)',
        color: 'var(--spc-view-ink, #0f172a)',
      }}
    >
      {/* Top Sub-Tab Navigation Bar */}
      <div
        role="navigation"
        aria-label="Payroll subpages"
        style={{
          display: 'flex',
          flexShrink: 0,
          minHeight: '54px',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 10,
          padding: '10px 18px',
          background: 'var(--spc-view-surface, #ffffff)',
          borderBottom: '1px solid var(--spc-view-border, #e2e8f0)',
          flexWrap: 'wrap',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          {visibleTabs.map((t) => {
            const isActive = subTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => handleChangeTab(t.id)}
                aria-current={isActive ? 'page' : undefined}
                style={{
                  flexShrink: 0,
                  padding: '7px 13px',
                  borderRadius: 8,
                  border: isActive ? '1px solid #0f766e' : '1px solid var(--spc-view-border, #cbd5e1)',
                  background: isActive ? '#f0fdfa' : 'var(--spc-view-surface, #ffffff)',
                  color: isActive ? '#0f766e' : 'var(--spc-view-muted, #475569)',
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

        <button
          type="button"
          onClick={loadWorkspace}
          disabled={loading}
          title="Refresh Payroll Workspace"
          style={{
            flexShrink: 0,
            display: 'inline-flex',
            alignItems: 'center',
            gap: 5,
            padding: '6px 11px',
            borderRadius: 8,
            border: '1px solid var(--spc-view-border, #cbd5e1)',
            background: 'transparent',
            color: 'var(--spc-view-ink, #334155)',
            fontSize: 12,
            fontWeight: 600,
            cursor: 'pointer',
          }}
        >
          <RefreshCw size={13} /> Refresh
        </button>
      </div>

      {/* Toast Notification */}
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

      {/* Main Content */}
      <div style={{ padding: 18, flex: 1 }}>
        {schemaPending ? (
          <div style={{ background: '#fffbeb', border: '1px solid #fde68a', borderRadius: 12, padding: 20, color: '#92400e' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 800, fontSize: 15, marginBottom: 6 }}>
              <AlertTriangle size={18} /> Payroll Database Migration Required
            </div>
            <div style={{ fontSize: 13 }}>
              {errorMsg} Run <code>migrations/72_payroll_core.sql</code> in Supabase SQL Editor and click <strong>Refresh</strong>.
            </div>
          </div>
        ) : errorMsg ? (
          <div style={{ background: '#fef2f2', border: '1px solid #fecaca', borderRadius: 12, padding: 16, color: '#991b1b', fontSize: 13 }}>
            {errorMsg}
          </div>
        ) : loading && workspace.runs.length === 0 && workspace.profiles.length === 0 ? (
          <div style={{ padding: 36, textAlign: 'center', color: 'var(--spc-view-muted, #64748b)', fontSize: 13 }}>
            Loading Payroll & Salary Management...
          </div>
        ) : (
          <>
            {subTab === 'dashboard' && (
              <PayrollDashboardTab
                runs={workspace.runs}
                profiles={workspace.profiles}
                employees={workspace.employees}
                loans={workspace.loans}
                auditLogs={workspace.auditLogs}
                onGoTab={handleChangeTab}
                onSelectRun={(r) => {
                  setSelectedRunId(r.id);
                  handleChangeTab('run_payroll');
                }}
              />
            )}

            {subTab === 'attendance_sync' && (
              <PayrollAttendanceTab
                tenantId={workspace.tenantId || tenantId}
                actor={workspace.actor}
                userRole={userRole}
                branchFilter={adminCompanyFilter || 'All'}
                canWrite={workspace.perms?.edit}
                onGoRunPayroll={() => handleChangeTab('run_payroll')}
                onToast={showToast}
              />
            )}

            {subTab === 'structures' && (
              <SalaryStructuresTab
                tenantId={workspace.tenantId || tenantId}
                branchFilter={adminCompanyFilter || 'All'}
                profiles={workspace.profiles}
                employees={workspace.employees}
                templates={workspace.templates}
                canWrite={workspace.perms?.edit}
                onReload={loadWorkspace}
                onToast={showToast}
              />
            )}

            {subTab === 'run_payroll' && (
              <PayrollRunWizardTab
                tenantId={workspace.tenantId || tenantId}
                branchFilter={adminCompanyFilter || 'All'}
                runs={workspace.runs}
                selectedRunId={selectedRunId}
                canWrite={workspace.perms?.edit}
                canManage={workspace.perms?.manage}
                onSelectRunId={setSelectedRunId}
                onReload={loadWorkspace}
                onGoAttendance={() => handleChangeTab('attendance_sync')}
                onOpenPayslip={(item, run) => setPrintSlip({ item, run })}
                onToast={showToast}
              />
            )}

            {subTab === 'advances_loans' && (
              <AdvancesLoansTab
                tenantId={workspace.tenantId || tenantId}
                loans={workspace.loans}
                employees={workspace.employees}
                profiles={workspace.profiles}
                canWrite={workspace.perms?.edit}
                onReload={loadWorkspace}
                onToast={showToast}
              />
            )}

            {subTab === 'gratuity_encashment' && (
              <GratuityLeaveEncashmentTab
                tenantId={workspace.tenantId || tenantId}
                branchFilter={adminCompanyFilter || 'All'}
                canWrite={workspace.perms?.edit}
                canManage={workspace.perms?.manage}
                onReloadPayroll={loadWorkspace}
                onToast={showToast}
              />
            )}

            {subTab === 'payslips' && (
              <PayslipsTab
                tenantId={workspace.tenantId || tenantId}
                runs={workspace.runs}
                myPayslips={workspace.myPayslips}
                isSelfOnly={workspace.perms?.selfOnly}
                canManage={workspace.perms?.manage}
                onOpenPayslip={(item, run) => setPrintSlip({ item, run })}
                onToast={showToast}
              />
            )}

            {subTab === 'bank_statutory' && (
              <BankStatutoryTab
                tenantId={workspace.tenantId || tenantId}
                runs={workspace.runs}
                settings={workspace.settings}
                onToast={showToast}
              />
            )}

            {subTab === 'setup' && (
              <PayrollSetupTab
                tenantId={workspace.tenantId || tenantId}
                settings={workspace.settings}
                canManage={workspace.perms?.manage}
                onReload={loadWorkspace}
                onToast={showToast}
              />
            )}
          </>
        )}
      </div>

      {/* Printable Statutory Payslip Modal */}
      {printSlip && (
        <PayslipPrintModal
          item={printSlip.item}
          run={printSlip.run}
          settings={workspace.settings}
          onClose={() => setPrintSlip(null)}
        />
      )}
    </div>
  );
}
