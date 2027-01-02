'use client';

import React, { useState, useEffect } from 'react';
import { CRMTabs } from '@/components/common/CRMDesignSystem';
import styles from './MasterSystem.module.css';
import {
  ShieldCheck,
  Activity,
  Workflow,
  Compass,
  Sliders,
  Settings2,
  WifiOff,
  Users,
  Network,
  Smartphone,
  Clock,
  ShieldAlert
} from 'lucide-react';
import AdminMessageConfig from '../AdminMessageConfig/AdminMessageConfig';
import SystemStatusHealth from '../Settings/SystemStatusHealth';
import AutomationAPI from '../Settings/AutomationAPI';
import PageNavigationConfig from '../Settings/PageNavigationConfig';
import OfflineRuleModule from '../Offline/OfflineRuleModule';
import PublicUserManagement from '../PublicUserManagement';
import dynamic from 'next/dynamic';
import ErrorBoundary from '../ErrorBoundary';
import {CONFIG_MASTER_PAGES} from '@/config/integrationsConfig';
const BroadcastNotificationPanel = dynamic(() => import('./BroadcastNotificationPanel'), {
  ssr: false,
  loading: () => (
    <div className="p-8 text-center text-muted text-sm">
      Loading User Notifications...
    </div>
  )
});
const IntegrationAccessConfig = dynamic(() => import('./IntegrationAccessConfig'));
const AppReleasePolicyPanel = dynamic(() => import('./AppReleasePolicyPanel'), {
  loading: () => <div className="p-8 text-center text-muted text-sm">Loading App Releases...</div>
});
const CronMonitorPanel = dynamic(() => import('./CronMonitorPanel'), {
  loading: () => <div className="p-8 text-center text-muted text-sm">Loading Cron Jobs Monitor...</div>
});
const PlatformSecurityPanel = dynamic(() => import('./PlatformSecurityPanel'), {
  loading: () => <div className="p-8 text-center text-muted text-sm">Loading Security Overview...</div>
});

const CONFIG_TABS = [
  { id: 'notifications', label: 'User Notifications', icon: Users, description: 'Workspace, headquarters and branch announcements with delivery and read reports' },
  { id: 'messages', label: 'Platform Messaging & OTPs', icon: ShieldCheck, description: 'Central OTP templates, SMTP authentication & global DLT/WABA gateways' },
  { id: 'status', label: 'System Health & Server Logs', icon: Activity, description: 'Database performance, telephony metrics, system uptime & latency logs' },
  { id: 'automation', label: 'Automation & Webhook API', icon: Workflow, description: 'Server-env inbound lead webhook status, payload documentation & setup guide' },
  {...CONFIG_MASTER_PAGES.find(page=>page.id==='tenant_integrations'),icon:Network,description:'Master Admin activation of company and branch API, webhook and Meta access'},
  { id: 'navigation', label: 'Page Navigation Rules', icon: Compass, description: 'Table pagination rules, page jumps, row sizes, ellipsis & sticky bottom bars' },
  { id: 'offline_rule', label: 'Offline Rules & Sync Policy', icon: WifiOff, description: 'Network disconnect policies, offline queue retention & local caching rules' },
  { id: 'public_users', label: 'Public User Management', icon: Users, description: 'External candidate applicants, job portal registrations & public user controls' },
  { id: 'app_releases', label: 'App Releases & Force-Update', icon: Smartphone, description: 'Android APK, Windows EXE & Apple iOS version codes, download URLs and upgrade thresholds' },
  { id: 'cron_jobs', label: 'Cron Jobs Monitor', icon: Clock, description: 'Read-only status, env readiness and live counters for all 5 scheduled backend jobs' },
  { id: 'security', label: 'Platform Security & Audit', icon: ShieldAlert, description: 'Cross-tenant active sessions, admin counts, env readiness & recent security audit trail' }
];

function normalizeConfigMasterTab(raw) {
  let key = String(raw || '').toLowerCase();
  if (key === 'admin_messages' || key === 'admin-messages' || key === 'otps') return 'messages';
  if (key === 'health' || key === 'logs') return 'status';
  if (key === 'routes') return 'navigation';
  if (key === 'offline-rule') return 'offline_rule';
  if (key === 'public-users') return 'public_users';
  if (key === 'app-releases' || key === 'releases') return 'app_releases';
  if (key === 'cron-jobs' || key === 'crons') return 'cron_jobs';
  if (key === 'security-audit' || key === 'platform-security') return 'security';
  return key;
}

export default function ConfigMasterPanel({ 
  initialTab = 'messages', 
  activeSubTab = null, 
  onSubTabChange = null, 
  healthSubTab = null,
  onHealthSubTabChange = null,
  userRole = 'admin', 
  moduleAccess = {} 
}) {
  const [activeTab, setActiveTab] = useState(() => {
    const raw = normalizeConfigMasterTab(activeSubTab || initialTab || 'messages');
    if (CONFIG_TABS.some(t => t.id === raw)) return raw;
    return 'messages';
  });

  useEffect(() => {
    if (activeSubTab && activeSubTab !== activeTab) {
      const canonical = normalizeConfigMasterTab(activeSubTab);
      if (CONFIG_TABS.some(t => t.id === canonical)) {
        setActiveTab(canonical);
      }
    }
  }, [activeSubTab]);

  // Sidebar navigation can select a tab outside the visible part of the strip.
  useEffect(() => {
    const tab = document.getElementById(`config-master-tab-${activeTab}`);
    const strip = tab?.parentElement;
    if (!strip || !strip.clientWidth) return;
    const bounds = strip.getBoundingClientRect();
    const item = tab.getBoundingClientRect();
    if (item.left < bounds.left || item.right > bounds.right) {
      strip.scrollLeft += item.left - bounds.left - (strip.clientWidth - item.width) / 2;
    }
  }, [activeTab]);

  const handleTabClick = (tabId) => {
    setActiveTab(tabId);
    if (onSubTabChange) {
      onSubTabChange(tabId);
    } else if (typeof window !== 'undefined') {
      window.history.pushState(null, '', `/config-master/${tabId}`);
    }
  };

  const currentTabObj = CONFIG_TABS.find(t => t.id === activeTab) || CONFIG_TABS[0];

  return (
    <div className={styles.workspace} data-spc-module-theme>
      <header className="crm-saas-card mb-4">
        <div className={styles.heading}>
          <div className="flex items-center gap-3 min-w-0">
            <span className={styles.symbol}><Sliders size={22} /></span>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="m-0 text-xl font-bold tracking-tight">Config Master</h1>
                <span className={styles.badge}><ShieldCheck size={13} /> Master Admin</span>
              </div>
              <p className="hidden md:block mt-1 mb-0 text-sm text-muted">{currentTabObj.description}</p>
            </div>
          </div>
        </div>
        <CRMTabs id="config-master" className={`${styles.tabs} no-scrollbar max-md:flex-nowrap! max-md:overflow-x-auto! max-md:whitespace-nowrap!`} label="Config Master views"
          items={CONFIG_TABS} value={activeTab} onChange={handleTabClick} />
      </header>
      <div role="tabpanel" id={`config-master-panel-${activeTab}`}
        aria-labelledby={`config-master-tab-${activeTab}`} className={styles.panel}>
        {activeTab === 'notifications' && (
          <ErrorBoundary fallback={
            <div className="p-6 bg-red-500/10 border border-red-500/30 rounded-xl text-red-600 dark:text-red-400">
              <strong>User Notifications Panel encountered a temporary display issue.</strong>
              <p className="mt-1.5 mb-3 text-[13px] text-muted">Please click the button below to reload the notifications workspace.</p>
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="px-3.5 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg cursor-pointer font-semibold text-[13px] transition"
              >
                Reload Notifications
              </button>
            </div>
          }>
            <BroadcastNotificationPanel />
          </ErrorBoundary>
        )}
        {activeTab === 'messages' && <AdminMessageConfig masterView moduleAccess={moduleAccess} userRole={userRole || 'admin'} />}
        {activeTab === 'status' && (
          <SystemStatusHealth 
            activeSubTab={healthSubTab}
            onTabChange={(tabId, slug) => {
              if (onHealthSubTabChange) onHealthSubTabChange(tabId, slug);
            }}
          />
        )}
        {activeTab === 'automation' && <AutomationAPI />}
        {activeTab === 'tenant_integrations' && <ErrorBoundary fallback={<p>Tenant integration controls could not be displayed. Refresh to retry.</p>}><IntegrationAccessConfig /></ErrorBoundary>}
        {activeTab === 'navigation' && <PageNavigationConfig />}
        {activeTab === 'offline_rule' && <OfflineRuleModule masterView userRole={userRole} />}
        {activeTab === 'public_users' && <PublicUserManagement masterView />}
        {activeTab === 'app_releases' && (
          <ErrorBoundary fallback={<p className="text-sm text-rose-600 dark:text-rose-400">App Releases panel could not be displayed. Refresh to retry.</p>}>
            <AppReleasePolicyPanel />
          </ErrorBoundary>
        )}
        {activeTab === 'cron_jobs' && (
          <ErrorBoundary fallback={<p className="text-sm text-rose-600 dark:text-rose-400">Cron Jobs monitor could not be displayed. Refresh to retry.</p>}>
            <CronMonitorPanel />
          </ErrorBoundary>
        )}
        {activeTab === 'security' && (
          <ErrorBoundary fallback={<p className="text-sm text-rose-600 dark:text-rose-400">Platform Security overview could not be displayed. Refresh to retry.</p>}>
            <PlatformSecurityPanel />
          </ErrorBoundary>
        )}
      </div>
    </div>
  );
}
