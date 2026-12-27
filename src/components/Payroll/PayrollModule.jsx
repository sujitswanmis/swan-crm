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
      className="flex min-h-full flex-col bg-canvas text-ink"
    >
      {/* Top Sub-Tab Navigation Bar */}
      <div
        role="navigation"
        aria-label="Payroll subpages"
        className="flex min-h-[48px] md:min-h-[54px] shrink-0 flex-nowrap md:flex-wrap items-center justify-between gap-2 md:gap-2.5 border-0 border-b border-solid border-line bg-surface px-3 md:px-[18px] py-2 md:py-2.5"
      >
        <div className="flex min-w-0 flex-1 flex-nowrap overflow-x-auto whitespace-nowrap no-scrollbar md:flex-wrap items-center gap-1.5">
          {visibleTabs.map((t) => {
            const isActive = subTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => handleChangeTab(t.id)}
                aria-current={isActive ? 'page' : undefined}
                className={`shrink-0 cursor-pointer whitespace-nowrap rounded-lg border border-solid px-[13px] py-[7px] text-xs transition-colors ${
                  isActive
                    ? 'border-teal-700 bg-teal-500/12 font-bold text-teal-700 dark:border-teal-400 dark:text-teal-300'
                    : 'border-line-strong bg-surface font-medium text-muted hover:bg-raised hover:text-ink'
                }`}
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
          className="inline-flex shrink-0 cursor-pointer items-center gap-[5px] rounded-lg border border-solid border-line-strong bg-transparent px-[11px] py-1.5 text-xs font-semibold text-ink transition-colors hover:bg-raised disabled:cursor-not-allowed disabled:opacity-60"
        >
          <RefreshCw size={13} /> Refresh
        </button>
      </div>

      {/* Toast Notification */}
      {toast && (
        <div
          role="status"
          className={`mx-[18px] mt-3 rounded-[10px] border border-solid px-3.5 py-2.5 text-[13px] font-semibold ${
            toast.type === 'error'
              ? 'border-red-500/30 bg-red-500/12 text-red-700 dark:text-red-300'
              : 'border-emerald-500/30 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
          }`}
        >
          {toast.message}
        </div>
      )}

      {/* Main Content */}
      <div className="min-w-0 flex-1 p-2.5 md:p-[18px]">
        {schemaPending ? (
          <div className="rounded-xl border border-solid border-amber-500/30 bg-amber-500/12 p-5 text-amber-800 dark:text-amber-300">
            <div className="mb-1.5 flex items-center gap-2 text-[15px] font-extrabold">
              <AlertTriangle size={18} /> Payroll Database Migration Required
            </div>
            <div className="text-[13px]">
              {errorMsg} Run <code>migrations/72_payroll_core.sql</code> in Supabase SQL Editor and click <strong>Refresh</strong>.
            </div>
          </div>
        ) : errorMsg ? (
          <div className="rounded-xl border border-solid border-red-500/30 bg-red-500/12 p-4 text-[13px] text-red-700 dark:text-red-300">
            {errorMsg}
          </div>
        ) : loading && workspace.runs.length === 0 && workspace.profiles.length === 0 ? (
          <div className="p-9 text-center text-[13px] text-muted">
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
