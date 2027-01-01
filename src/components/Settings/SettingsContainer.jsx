import React, { useState, useEffect, useMemo, useRef, startTransition } from 'react';
import settingsStyles from './SettingsWorkspace.module.css';
import dynamic from 'next/dynamic';
import { THEME_CONFIG_ID } from '@/config/crmTheme';
import { INTEGRATION_PAGE, INTEGRATION_PAGE_IDS } from '@/config/integrationsConfig';
import ErrorBoundary from '@/components/ErrorBoundary';
import { Building2, Settings2, Bell, Database, Target, FileType, Monitor, Package, Truck, AlertTriangle, Calendar, UserCheck, Users, CreditCard, Palette, ChevronLeft, ChevronRight } from 'lucide-react';

// Subcomponents
import BusinessProfile from './BusinessProfile';
import TenantBillingConfig from './TenantBillingConfig';
import CRMConfig from './CRMConfig';
import NotificationsConfig from './NotificationsConfig';
import DataManagement from './DataManagement';
import TargetPerformance from './TargetPerformance';
import FileMedia from './FileMedia';
import ManageDepartments from './ManageDepartments';
import ActiveSessionsConfig from './ActiveSessionsConfig';
import ProductListConfig from './ProductListConfig';
import PartyMasterConfig from './PartyMasterConfig';
import OrderPipelineConfig from './OrderPipelineConfig';
import ComplaintPipelineConfig from './ComplaintPipelineConfig';
import RecruiterPipelineConfig from './RecruiterPipelineConfig';
import HolidaysConfig from './HolidaysConfig';
import { filterVisibleSubTabs } from '@/utils/permissionUtils';

const IntegrationsContainer = dynamic(() => import('./Integrations/IntegrationsContainer'), {
  loading: () => <div className="p-4 md:p-8 text-sm text-muted">Loading integrations…</div>,
});

const ThemeConfig = dynamic(() => import('./ThemeConfig'), {
  loading: () => <div role="status" className="p-4 md:p-8 text-sm text-muted">Loading theme settings…</div>,
});

const THEME_CONFIG_TAB = { id: THEME_CONFIG_ID, label: 'Theme Config', icon: <Palette size={18} /> };

const SETTINGS_TABS = [
  { id: 'business', label: 'Business Profile & Branches', icon: <Building2 size={18} /> },
  { id: 'subscription_billing', label: 'Subscription & Billing', icon: <CreditCard size={18} /> },
  { id: 'products', label: 'Product List & Branches', icon: <Package size={18} /> },
  { id: 'party_config', label: 'Party Master Config', icon: <Users size={18} /> },
  { id: 'order_pipeline', label: 'Order to Delivery Config', icon: <Truck size={18} /> },
  { id: 'complaints_config', label: 'Complaint Management Config', icon: <AlertTriangle size={18} /> },
  { id: 'crm', label: 'CRM & Lead Config', icon: <Settings2 size={18} /> },
  { id: 'recruiter_config', label: 'Recruiter Config', icon: <UserCheck size={18} /> },
  { id: 'recruiter_workload', label: 'Recruiter Workload Limits', icon: <UserCheck size={18} /> },
  { id: 'notifications', label: 'Notifications & Alerts', icon: <Bell size={18} /> },
  { id: 'departments', label: 'Manage Departments', icon: <Building2 size={18} /> },
  { id: 'targets', label: 'Targets & Performance', icon: <Target size={18} /> },
  { id: 'sessions', label: 'Work & Session Rules', icon: <Monitor size={18} /> },
  { id: 'holidays', label: 'Holidays Calendar Config', icon: <Calendar size={18} /> },
  { id: 'data', label: 'Data Management', icon: <Database size={18} /> },
  { id: 'media', label: 'File & Media Settings', icon: <FileType size={18} /> },
  INTEGRATION_PAGE
];

export default function SettingsContainer({
  moduleAccess = {},
  userRole = '',
  userCompany = '',
  tenantId = null,
  isMasterAdmin = false,
  currentSubTab = 'business',
  themePreferences,
  onSaveTheme,
  canViewThemeConfig = false,
  canEditThemeConfig = false,
  isThemePreview = false,
}) {
  const visibleTabs = useMemo(() => {
    const allowed = filterVisibleSubTabs(moduleAccess, userRole, 'settings', SETTINGS_TABS);
    return canViewThemeConfig === true ? [...allowed, THEME_CONFIG_TAB] : allowed;
  }, [moduleAccess, userRole, canViewThemeConfig]);

  const resolveCurrentTab = () => {
    if (typeof window !== 'undefined') {
      const path = window.location.pathname.replace(/^\/+|\/+$/g, '').toLowerCase();
      const search = new URLSearchParams(window.location.search);
      if (path.startsWith('settings/')) {
        const sub = path.split('/')[1];
        if (INTEGRATION_PAGE_IDS.includes(sub)) return INTEGRATION_PAGE.id;
        if (['products', 'product-list', 'products-list'].includes(sub)) return 'products';
        if (['party-config', 'party_config', 'party-master-config', 'party_master_config', 'party'].includes(sub)) return 'party_config';
        if (['order-pipeline', 'order_pipeline', 'order-config', 'order_config'].includes(sub)) return 'order_pipeline';
        if (['complaints', 'complaint-config', 'complaint_config', 'complaints_config', 'complaint-pipeline'].includes(sub)) return 'complaints_config';
        if (['crm-config', 'crm_config'].includes(sub)) return 'crm';
        if (['recruiter-workload', 'recruiter_workload', 'workload-limits', 'workload'].includes(sub)) return 'recruiter_workload';
        if (['recruiter-config', 'recruiter_config', 'recruiter-pipeline', 'recruitment-config'].includes(sub)) return 'recruiter_config';
        if (['business', 'business-profile', 'branches', 'branch', 'headoffice', 'head-office'].includes(sub)) return 'business';
        if (['subscription_billing', 'subscription-billing', 'billing', 'plan', 'invoices', 'saas_master'].includes(sub)) return 'subscription_billing';
        if (['alerts', 'notification'].includes(sub)) return 'notifications';
        if (['manage-departments', 'dept'].includes(sub)) return 'departments';
        if (['performance', 'target'].includes(sub)) return 'targets';
        if (['sessions', 'active-sessions', 'work-session', 'breaks', 'shift-monitoring'].includes(sub)) return 'sessions';
        if (['holidays', 'holiday-calendar', 'holiday_master', 'holiday'].includes(sub)) return 'holidays';
        if (['data-management'].includes(sub)) return 'data';
        if (['file-media', 'files'].includes(sub)) return 'media';
        if (sub) return sub;
      }
      const param = search.get('setting') || search.get('subtab') || search.get('tab');
      if (param) return INTEGRATION_PAGE_IDS.includes(param) ? INTEGRATION_PAGE.id : param;
    }
    return INTEGRATION_PAGE_IDS.includes(currentSubTab) ? INTEGRATION_PAGE.id : currentSubTab || 'business';
  };

  const [activeTab, setActiveTab] = useState(resolveCurrentTab);
  const mobileStripRef = useRef(null);
  const activeMobileTabRef = useRef(null);

  useEffect(() => {
    const btn = activeMobileTabRef.current;
    if (btn && typeof btn.scrollIntoView === 'function') {
      btn.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' });
    }
  }, [activeTab]);

  const handleMobileSelectTab = (tabId) => {
    if (!visibleTabs.some(t => t.id === tabId)) return;
    startTransition(() => setActiveTab(tabId));
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('setting_subtab_change', { detail: tabId }));
    }
  };

  const scrollMobileStrip = (dir) => {
    const el = mobileStripRef.current;
    if (!el) return;
    el.scrollBy({ left: dir * Math.max(160, el.clientWidth * 0.65), behavior: 'smooth' });
  };

  // Sync when currentSubTab prop changes from parent CRMContainer
  useEffect(() => {
    const target = INTEGRATION_PAGE_IDS.includes(currentSubTab) ? INTEGRATION_PAGE.id : currentSubTab;
    if (target && visibleTabs.some(t => t.id === target)) {
      startTransition(() => setActiveTab(target));
    }
  }, [currentSubTab, visibleTabs]);

  // Sync with URL route after mount and on popstate (browser back/forward)
  useEffect(() => {
    const syncFromUrl = () => {
      const target = resolveCurrentTab();
      if (target && visibleTabs.some(t => t.id === target)) {
        setActiveTab(target);
      } else if (visibleTabs.length > 0 && !visibleTabs.some(t => t.id === activeTab)) {
        setActiveTab(visibleTabs[0].id);
      }
    };

    syncFromUrl();
    window.addEventListener('popstate', syncFromUrl);
    return () => window.removeEventListener('popstate', syncFromUrl);
  }, [visibleTabs]);

  // Listen for external setting subtab changes (e.g. from main sidebar or custom events)
  useEffect(() => {
    const handleSubTabEvent = (e) => {
      const target = INTEGRATION_PAGE_IDS.includes(e.detail) ? INTEGRATION_PAGE.id : e.detail;
      if (target && visibleTabs.some(t => t.id === target)) {
        setActiveTab(target);
      }
    };
    window.addEventListener('setting_subtab_change', handleSubTabEvent);
    return () => window.removeEventListener('setting_subtab_change', handleSubTabEvent);
  }, [visibleTabs]);

  if (visibleTabs.length === 0) {
    return (
      <div className="crm-saas-card p-4 md:p-12 my-4 md:my-8 mx-auto max-w-[600px] text-center text-muted rounded-2xl border border-solid border-line bg-surface">
        <h3 className="text-rose-600 dark:text-rose-400 font-bold text-base md:text-lg m-0 mb-2">Access Denied</h3>
        <p className="text-sm m-0">You do not have permission to view any settings pages.</p>
      </div>
    );
  }

  return (
    <div data-spc-module-theme className={`w-full h-full flex flex-col ${settingsStyles.workspace}`}>
      {/* Codex-standard mobile snap sub-page navigation (hidden on desktop >= 768px) */}
      <nav className={settingsStyles.mobileNav} aria-label="Settings sections">
        <button
          type="button"
          data-flat="true"
          aria-label="Scroll settings sections left"
          onClick={() => scrollMobileStrip(-1)}
        >
          <ChevronLeft size={18} aria-hidden />
        </button>
        <div ref={mobileStripRef} className={settingsStyles.tabStrip}>
          {visibleTabs.map(tab => {
            const isCurrent = activeTab === tab.id;
            const shortLabel = String(tab.label || '')
              .replace(/\s*&\s*(Branches|Alerts|Performance|API|Integrations)$/i, '')
              .replace(/\s*(Config|Settings|Calendar)$/i, '')
              .trim() || tab.label;
            return (
              <button
                key={tab.id}
                ref={isCurrent ? activeMobileTabRef : null}
                type="button"
                data-flat="true"
                aria-current={isCurrent ? 'page' : undefined}
                onClick={() => handleMobileSelectTab(tab.id)}
              >
                {tab.icon}
                <span>{shortLabel}</span>
              </button>
            );
          })}
        </div>
        <button
          type="button"
          data-flat="true"
          aria-label="Scroll settings sections right"
          onClick={() => scrollMobileStrip(1)}
        >
          <ChevronRight size={18} aria-hidden />
        </button>
      </nav>

      {/* Settings Content Area (Full Clean Width) */}
      <div className={`flex-1 overflow-y-auto flex flex-col w-full ${settingsStyles.content}`}>
        {activeTab === 'business' && <BusinessProfile userCompany={userCompany} billingRole={userRole} billingAccess={moduleAccess} />}
        {activeTab === 'subscription_billing' && visibleTabs.some(tab => tab.id === activeTab) && (
          <TenantBillingConfig
            tenantId={tenantId}
            userCompany={userCompany}
            isMasterAdmin={isMasterAdmin}
          />
        )}
        {activeTab === 'products' && <ProductListConfig userCompany={userCompany} />}
        {activeTab === 'party_config' && <PartyMasterConfig userCompany={userCompany} isMasterAdmin={isMasterAdmin} userRole={userRole} />}
        {activeTab === 'order_pipeline' && <OrderPipelineConfig userCompany={userCompany} isMasterAdmin={isMasterAdmin} userRole={userRole} />}
        {activeTab === 'complaints_config' && <ComplaintPipelineConfig userCompany={userCompany} isMasterAdmin={isMasterAdmin} userRole={userRole} />}
        {activeTab === 'crm' && <CRMConfig userCompany={userCompany} />}
        {(activeTab === 'recruiter_config' || activeTab === 'recruiter_workload') && (
          <RecruiterPipelineConfig
            userCompany={userCompany}
            isMasterAdmin={isMasterAdmin}
            userRole={userRole}
            initialTab={activeTab === 'recruiter_workload' ? 'workload' : 'stages'}
          />
        )}
        {activeTab === 'notifications' && <NotificationsConfig />}
        {activeTab === 'departments' && <ManageDepartments />}
        {activeTab === 'targets' && <TargetPerformance />}
        {activeTab === 'sessions' && <ActiveSessionsConfig userCompany={userCompany} />}
        {activeTab === 'holidays' && <HolidaysConfig userCompany={userCompany} isMasterAdmin={isMasterAdmin} userRole={userRole} />}
        {activeTab === 'data' && <DataManagement />}
        {activeTab === 'media' && <FileMedia />}
        {activeTab === THEME_CONFIG_ID && visibleTabs.some(tab => tab.id === THEME_CONFIG_ID) && (
          <ErrorBoundary fallback={<div role="alert" className="p-4 md:p-8 text-sm text-rose-600 dark:text-rose-400">Theme Config could not be displayed.</div>}>
            <ThemeConfig
              themePreferences={themePreferences}
              onSaveTheme={onSaveTheme}
              canEdit={canEditThemeConfig}
              moduleAccess={moduleAccess}
              userRole={userRole}
              isMasterAdmin={isMasterAdmin}
              isThemePreview={isThemePreview}
            />
          </ErrorBoundary>
        )}
        {activeTab === INTEGRATION_PAGE.id && visibleTabs.some(tab => tab.id === activeTab) && (
          <ErrorBoundary fallback={<div className="p-4 md:p-8 text-sm text-rose-600 dark:text-rose-400">Integrations could not be displayed. Other CRM pages remain available.</div>}>
            <IntegrationsContainer moduleAccess={moduleAccess} userRole={userRole} />
          </ErrorBoundary>
        )}
      </div>
    </div>
  );
}
