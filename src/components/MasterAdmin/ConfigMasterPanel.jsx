'use client';

import React, { useState, useEffect } from 'react';
import {
  ShieldCheck,
  Activity,
  Workflow,
  Compass,
  Sliders,
  Settings2,
  WifiOff,
  Users,
  Network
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
    <div style={{ padding: '2rem', textAlign: 'center', color: '#64748b' }}>
      Loading User Notifications...
    </div>
  )
});
const IntegrationAccessConfig = dynamic(() => import('./IntegrationAccessConfig'));

const CONFIG_TABS = [
  { id: 'notifications', label: 'User Notifications', icon: Users, description: 'Workspace, headquarters and branch announcements with delivery and read reports' },
  { id: 'messages', label: 'Platform Messaging & OTPs', icon: ShieldCheck, description: 'Central OTP templates, SMTP authentication & global DLT/WABA gateways' },
  { id: 'status', label: 'System Health & Server Logs', icon: Activity, description: 'Database performance, telephony metrics, system uptime & latency logs' },
  { id: 'automation', label: 'Automation & Webhook API', icon: Workflow, description: 'Platform API keys, external CRM webhooks & scheduled triggers' },
  {...CONFIG_MASTER_PAGES.find(page=>page.id==='tenant_integrations'),icon:Network,description:'Master Admin activation of company and branch API, webhook and Meta access'},
  { id: 'navigation', label: 'Page Navigation Rules', icon: Compass, description: 'Table column sizing defaults, page jumps & pagination rules' },
  { id: 'offline_rule', label: 'Offline Rules & Sync Policy', icon: WifiOff, description: 'Network disconnect policies, offline queue retention & local caching rules' },
  { id: 'public_users', label: 'Public User Management', icon: Users, description: 'External candidate applicants, job portal registrations & public user controls' }
];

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
    let raw = activeSubTab || initialTab || 'messages';
    if (raw === 'admin_messages') raw = 'messages';
    if (raw === 'offline-rule') raw = 'offline_rule';
    if (raw === 'public-users') raw = 'public_users';
    if (CONFIG_TABS.some(t => t.id === raw)) return raw;
    return 'messages';
  });

  useEffect(() => {
    if (activeSubTab && activeSubTab !== activeTab) {
      let canonical = activeSubTab === 'admin_messages' ? 'messages' : activeSubTab;
      if (canonical === 'offline-rule') canonical = 'offline_rule';
      if (canonical === 'public-users') canonical = 'public_users';
      if (CONFIG_TABS.some(t => t.id === canonical)) {
        setActiveTab(canonical);
      }
    }
  }, [activeSubTab]);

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
    <div className="w-full">
      {/* Top Header Banner */}
      <div
        style={{
          background: 'var(--crm-config-banner-background, linear-gradient(135deg, #1e1b4b 0%, #312e81 100%))',
          color: 'var(--crm-config-banner-text, #ffffff)',
          boxShadow: 'var(--crm-config-banner-shadow, 0 4px 15px rgba(30, 27, 75, 0.25))'
        }}
        className="rounded-xl px-5 py-4 sm:px-7 sm:py-5 mb-6 flex justify-between items-center flex-wrap gap-4"
      >
        <div className="min-w-0">
          <div className="flex items-center gap-2.5 flex-wrap">
            <Sliders size={24} style={{ color: 'var(--crm-config-banner-icon, #a5b4fc)' }} className="shrink-0" />
            <h1 className="text-xl font-extrabold m-0 tracking-tight">
              Config Master Studio
            </h1>
            <span
              style={{
                background: 'var(--crm-config-banner-badge-bg, #4f46e5)',
                color: 'var(--crm-config-banner-badge-text, #e0e7ff)',
                borderColor: 'var(--crm-config-banner-badge-border, #818cf8)'
              }}
              className="text-[10px] font-extrabold px-2 py-0.5 rounded-full border tracking-wider"
            >
              MASTER ADMIN ONLY
            </span>
          </div>
          <p style={{ color: 'var(--crm-config-banner-muted, #c7d2fe)' }} className="text-[13px] mt-1.5 mb-0">
            {currentTabObj.description}
          </p>
        </div>
      </div>

      {/* Clean 4-Tab Navigation Bar */}
      <div className="flex border-b border-line mb-6 gap-2.5 overflow-x-auto whitespace-nowrap pb-0.5">
        {CONFIG_TABS.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => handleTabClick(tab.id)}
              type="button"
              style={{
                borderBottomColor: isActive ? 'var(--crm-config-tab-accent, #4f46e5)' : 'transparent',
                color: isActive ? 'var(--crm-config-tab-accent, #4f46e5)' : 'var(--text-secondary, #64748b)'
              }}
              className={`px-4 sm:px-5 py-3 bg-transparent border-b-[3px] cursor-pointer text-[14px] inline-flex items-center gap-2 transition shrink-0 ${
                isActive ? 'font-bold' : 'font-medium hover:text-ink'
              }`}
            >
              <Icon size={17} style={{ color: isActive ? 'var(--crm-config-tab-accent, #4f46e5)' : 'inherit' }} />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Tab Panels */}
      <div className="w-full">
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
        {activeTab === 'messages' && <AdminMessageConfig moduleAccess={moduleAccess} userRole={userRole || 'admin'} />}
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
        {activeTab === 'offline_rule' && <OfflineRuleModule userRole={userRole} />}
        {activeTab === 'public_users' && <PublicUserManagement />}
      </div>
    </div>
  );
}
