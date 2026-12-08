'use client';

import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import {
  Phone, Star, Calendar, AlertTriangle, RefreshCw, Truck, Clock, Settings, Package, Shield
} from 'lucide-react';
import { getChannelWorkspaceData } from '@/app/actions/partyWorkspaceData';
import {
  createPartyWorkspaceScope, readPartyWorkspaceCache, fetchPartyWorkspaceResource,
  invalidatePartyWorkspace, PARTY_WORKSPACE_UPDATED
} from '@/utils/partyWorkspaceCache';
import { filterVisibleSubTabs, getSubItemPermissions } from '@/utils/permissionUtils';
import { getUserBranchAccess, matchesEntityBranchScope } from '@/utils/branchAccess';

import DailyFollowupQueueTable from '../Orders/DailyFollowupQueueTable';
import OrderFrequencyMasterTable from '../Orders/OrderFrequencyMasterTable';
import OrderDeliveryPipeline from '../Orders/OrderDeliveryPipeline';
import PostDeliveryFeedbackTable from '../Orders/PostDeliveryFeedbackTable';
import MonthlyHealthCheckModule from '../Orders/MonthlyHealthCheckModule';
import ComplaintManagementModule from '../Orders/ComplaintManagementModule';
import EndCustomerMasterModule from '../Orders/EndCustomerMasterModule';

const OPERATIONS_TABS = [
  {
    id: 'frequency_rules',
    label: 'Order Frequency Master',
    Icon: Settings,
    title: 'Order Frequency Master (Party-wise Rules)',
    subtitle: 'Party Master ke har distributor aur dealer ki repeat order frequency set karein (Daily, Weekly, Monthly, etc.)'
  },
  {
    id: 'order_followup',
    label: 'Order Desk Calling',
    Icon: Phone,
    title: 'Order Desk Calling (Scheduled Partner Follow-up)',
    subtitle: 'Aaj due hone wale sabhi channel partners ki list — 1-click dial karein aur order punch karein'
  },
  {
    id: 'order_pipeline',
    label: 'Order to Delivery Pipeline',
    Icon: Truck,
    title: 'Order to Delivery Pipeline (End-to-End Tracking)',
    subtitle: 'Order Punch ➔ Confirmed ➔ Allocation ➔ Dispatched (LR & Bilty) ➔ Delivered (POD)'
  },
  {
    id: 'order_feedback',
    label: 'Post-Order Feedback',
    Icon: Star,
    title: 'Post-Delivery Satisfaction Feedback',
    subtitle: 'Delivery complete hone par partner ka 5-star review aur shortage/damage inspection'
  },
  {
    id: 'monthly_feedback',
    label: 'Monthly Health Checks',
    Icon: Calendar,
    title: 'Monthly Partner Health Checks',
    subtitle: 'Inactivity tracking (>45 days dormancy alert) aur 5-dimension relationship audit'
  },
  {
    id: 'complaints',
    label: 'Complaint Management',
    Icon: AlertTriangle,
    title: 'Complaint Management & SLA Tracking',
    subtitle: 'Plant QA, Logistics aur Accounts grievances ka resolution & verified closure'
  },
  {
    id: 'end_customers',
    label: 'End Customer Master',
    Icon: Package,
    title: 'End Customer Master Directory',
    subtitle: 'Retail machine owners, linked channel dealers, live warranty tracking & complaint history'
  }
];

const DEFAULT_TENANT_ID = '00000000-0000-0000-0000-000000000001';

export default function ChannelOperationsModule({
  initialSubTab = 'frequency_rules',
  activeSubTab,
  onSubTabChange,
  initialPipelineStage = 'ALL',
  initialComplaintStage = 'ALL',
  onPipelineStageChange,
  onComplaintStageChange,
  userRole,
  moduleAccess,
  userCompany,
  tenantId,
  userName,
  userId,
  branchAccess = null,
  adminCompanyFilter = 'All'
}) {
  const effectiveTenantId = tenantId || DEFAULT_TENANT_ID;
  const effectiveBranchAccess = useMemo(() => {
    if (branchAccess && typeof branchAccess === 'object') return branchAccess;
    return getUserBranchAccess({
      userCompany,
      moduleAccess,
      userRole,
      isSwanWorkspace: effectiveTenantId === '00000000-0000-0000-0000-000000000001'
    }, effectiveTenantId);
  }, [branchAccess, userCompany, moduleAccess, userRole, effectiveTenantId]);

  const visibleTabs = useMemo(() => {
    return filterVisibleSubTabs(moduleAccess, userRole, 'channel_ops', OPERATIONS_TABS);
  }, [moduleAccess, userRole]);

  // Active Tab State
  const [activeTab, setActiveTab] = useState(() => {
    const isAllowed = (t) => visibleTabs.some(vt => vt.id === t);
    const raw = (activeSubTab || initialSubTab || 'frequency_rules').toLowerCase();
    return isAllowed(raw) ? raw : (visibleTabs[0]?.id || 'frequency_rules');
  });

  useEffect(() => {
    if (activeSubTab && visibleTabs.some(t => t.id === activeSubTab.toLowerCase())) {
      setActiveTab(activeSubTab.toLowerCase());
    } else if (visibleTabs.length > 0 && !visibleTabs.some(t => t.id === activeTab)) {
      const fallback = visibleTabs[0]?.id || 'frequency_rules';
      setActiveTab(fallback);
      if (onSubTabChange) onSubTabChange(fallback);
    }
  }, [activeSubTab, visibleTabs, activeTab, onSubTabChange]);

  const switchTab = (tabId) => {
    if (!visibleTabs.some(vt => vt.id === tabId)) return;
    setActiveTab(tabId);
    if (onSubTabChange) {
      onSubTabChange(tabId);
    }
  };

  const scopeAccessKey = JSON.stringify(moduleAccess || {});
  const scope = useMemo(() => createPartyWorkspaceScope({
    tenantId: effectiveTenantId, company: userCompany, userId, userRole, moduleAccess: JSON.parse(scopeAccessKey)
  }), [effectiveTenantId, userCompany, userId, userRole, scopeAccessKey]);
  const contextKey = scope?.key || JSON.stringify([effectiveTenantId, userCompany, userId, userRole]);
  const contextRef = useRef(contextKey);
  useEffect(() => {
    contextRef.current = contextKey;
    return () => { contextRef.current = null; };
  }, [contextKey]);
  const requestRef = useRef(0);
  const [datasets, setDatasets] = useState({ context: contextKey, values: {} });
  const values = datasets.context === contextKey ? datasets.values : {};
  const isSwanWorkspace = effectiveTenantId === '00000000-0000-0000-0000-000000000001';
  const matchesBranchItem = useCallback((row) => {
    const rawCompany = row?.our_company || row?.party?.our_company || row?.lead?.our_company || row?.company || '';
    const companyToken = rawCompany || (isSwanWorkspace ? 'NSMLR' : '');
    if (!companyToken) return true;
    return matchesEntityBranchScope(companyToken, effectiveBranchAccess, adminCompanyFilter);
  }, [effectiveBranchAccess, adminCompanyFilter, isSwanWorkspace]);

  const parties = useMemo(() => (values.complaints || []).filter(matchesBranchItem), [values.complaints, matchesBranchItem]);
  const schedules = useMemo(() => (values.frequency_rules || []).filter(matchesBranchItem), [values.frequency_rules, matchesBranchItem]);
  const dailyQueue = useMemo(() => (values.order_followup || []).filter(matchesBranchItem), [values.order_followup, matchesBranchItem]);
  const pipelineOrders = useMemo(() => (values.order_pipeline || []).filter(matchesBranchItem), [values.order_pipeline, matchesBranchItem]);
  const deliveredOrders = useMemo(() => (values.order_feedback || []).filter(matchesBranchItem), [values.order_feedback, matchesBranchItem]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [monthlyHeaderTarget, setMonthlyHeaderTarget] = useState(null);
  const [monthlySyncTick, setMonthlySyncTick] = useState(0);

  // Only the selected tab is fetched. Cached rows remain visible during revalidation.
  const loadOperationsData = useCallback(async (force = true) => {
    const requestId = ++requestRef.current;
    if (force !== false) invalidatePartyWorkspace(scope, 'channel');
    if (activeTab === 'monthly_feedback' || activeTab === 'end_customers') { setLoading(false); return; }
    const resource = `channel:${activeTab}`;
    let fresh = false;
    const isCurrent = () => requestRef.current === requestId && contextRef.current === contextKey;
    const apply = data => {
      if (!isCurrent() || !Array.isArray(data)) return;
      setDatasets(previous => ({
        context: contextKey,
        values: { ...(previous.context === contextKey ? previous.values : {}), [activeTab]: data }
      }));
    };
    setLoading(true);
    setLoadError('');
    if (force === false) {
      void readPartyWorkspaceCache(scope, resource).then(data => { if (!fresh) apply(data); });
    }
    try {
      const data = await fetchPartyWorkspaceResource(scope, resource, async () => {
        const result = await getChannelWorkspaceData(effectiveTenantId, activeTab);
        if (!result.success) throw new Error(result.error);
        return result.data;
      });
      fresh = true;
      apply(data);
    } catch (err) {
      console.error('Error loading Channel Operations data:', err);
      if (isCurrent()) setLoadError('Latest data refresh nahi hua. Available rows preserved hain; Refresh se retry karein.');
    } finally {
      if (isCurrent()) setLoading(false);
    }
  }, [effectiveTenantId, activeTab, contextKey, scope]);

  useEffect(() => {
    const timer = setTimeout(() => { void loadOperationsData(false); }, 0);
    return () => { clearTimeout(timer); requestRef.current++; };
  }, [loadOperationsData]);

  useEffect(() => {
    const onUpdate = event => {
      if (event.detail?.workspace === scope?.workspace && event.detail?.source !== 'channel') {
        if (activeTab === 'monthly_feedback') {
          setMonthlySyncTick(tick => tick + 1);
          return;
        }
        void loadOperationsData(false);
      }
    };
    window.addEventListener(PARTY_WORKSPACE_UPDATED, onUpdate);
    return () => window.removeEventListener(PARTY_WORKSPACE_UPDATED, onUpdate);
  }, [scope, activeTab, loadOperationsData]);

  const initialLoading = loading && values[activeTab] === undefined;

  // Tab Badge Counts
  const todayStr = useMemo(() => {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
  }, []);

  const queueDueTodayCount = useMemo(() => {
    return dailyQueue.filter(q => q.next_due_date === todayStr).length;
  }, [dailyQueue, todayStr]);

  const activePipelineCount = useMemo(() => {
    return pipelineOrders.filter(o => o.delivery_status !== 'DELIVERED' && o.delivery_status !== 'CANCELLED').length;
  }, [pipelineOrders]);

  const pendingFeedbackCount = useMemo(() => {
    return deliveredOrders.filter(o => !o.isFeedbackRecorded).length;
  }, [deliveredOrders]);

  const currentTabMeta = useMemo(() => {
    return OPERATIONS_TABS.find(t => t.id === activeTab) || OPERATIONS_TABS[0];
  }, [activeTab]);

  const useDashboardTheme = ['order_followup', 'order_pipeline', 'complaints'].includes(activeTab);
  const CurrentTabIcon = currentTabMeta.Icon || Settings;

  return (
    <div
      data-spc-module-theme={useDashboardTheme || undefined}
      className="w-full min-h-full min-w-0 px-2 pt-2 pb-6 text-ink"
      style={{
        ...(useDashboardTheme && {
          '--channel-action-fill': 'color-mix(in srgb, var(--accent-color) 33%, #1a1816)',
          '--spc-view-info': 'color-mix(in srgb, #2563eb 27%, var(--spc-view-text))',
          '--spc-view-success': 'color-mix(in srgb, #0f9f5b 27%, var(--spc-view-text))',
          '--spc-view-warning': 'color-mix(in srgb, #d97706 27%, var(--spc-view-text))',
          '--spc-view-danger': 'color-mix(in srgb, #dc2626 27%, var(--spc-view-text))',
          '--spc-view-violet': 'color-mix(in srgb, #7c3aed 27%, var(--spc-view-text))'
        }),
        background: useDashboardTheme ? 'var(--spc-view-canvas)' : 'var(--bg-primary)'
      }}
    >
      {/* Top Module Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div className="flex items-center gap-3 min-w-0">
          <div
            className="w-11 h-11 rounded-xl flex items-center justify-center shrink-0"
            style={{
              background: 'var(--spc-view-info-bg, rgba(37, 99, 235, 0.14))',
              border: '1px solid var(--spc-view-info-border, rgba(59, 130, 246, 0.35))',
              color: 'var(--spc-view-info, var(--accent-color))'
            }}
          >
            <CurrentTabIcon size={20} strokeWidth={1.8} />
          </div>
          <div className="min-w-0">
            <h1 className="m-0 text-lg sm:text-2xl font-extrabold text-ink leading-tight">
              {currentTabMeta.title}
            </h1>
            <div className="text-xs sm:text-sm text-muted mt-0.5">
              {currentTabMeta.subtitle}
            </div>
          </div>
        </div>

        {activeTab === 'monthly_feedback' ? (
          <div ref={setMonthlyHeaderTarget} className="ml-auto max-w-full min-w-0" />
        ) : (
          <button
            type="button"
            onClick={loadOperationsData}
            disabled={loading}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-line bg-surface text-ink text-xs sm:text-sm font-semibold shadow-xs transition-colors hover:border-accent ${
              loading ? 'cursor-not-allowed opacity-70' : 'cursor-pointer'
            }`}
          >
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
            <span>{loading ? 'Refreshing...' : 'Refresh'}</span>
          </button>
        )}
      </div>

      {/* Main Subpage Switcher Navigation Bar */}
      <div
        role="tablist"
        aria-label="Channel operations modules"
        className="mobile-scroll-row flex items-center gap-1.5 p-1.5 bg-surface rounded-xl border border-line mb-4 overflow-x-auto min-h-[52px]"
      >
        {visibleTabs.map(tab => {
          const isActive = activeTab === tab.id;
          const TabIcon = tab.Icon || Settings;
          let badgeCount = 0;
          if (tab.id === 'order_followup') badgeCount = queueDueTodayCount;
          if (tab.id === 'order_pipeline') badgeCount = activePipelineCount;
          if (tab.id === 'order_feedback') badgeCount = pendingFeedbackCount;

          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => switchTab(tab.id)}
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border-0 text-xs sm:text-[13px] whitespace-nowrap shrink-0 h-9.5 cursor-pointer transition-all ${
                isActive
                  ? 'text-white font-bold shadow-xs'
                  : 'bg-transparent text-muted hover:text-ink hover:bg-surface-subtle font-semibold'
              }`}
              style={isActive ? { background: 'var(--channel-action-fill, var(--accent-color))' } : undefined}
            >
              <TabIcon size={14} strokeWidth={1.9} />
              <span>{tab.label}</span>
              {badgeCount > 0 && (
                <span
                  className="text-[11px] font-extrabold tabular-nums px-1.5 py-0.5 rounded-full leading-none"
                  style={{
                    background: isActive
                      ? 'rgba(255, 255, 255, 0.22)'
                      : 'var(--spc-view-info-bg, rgba(59, 130, 246, 0.14))',
                    color: isActive ? '#ffffff' : 'var(--spc-view-info, var(--accent-color))'
                  }}
                >
                  {badgeCount}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Access Denied Card if current tab is not allowed */}
      {!visibleTabs.some(vt => vt.id === activeTab) && (
        <div className="text-center px-6 py-14 bg-surface rounded-xl border border-line my-6 shadow-sm">
          <div className="w-14 h-14 rounded-full bg-red-500/15 text-red-500 flex items-center justify-center mx-auto mb-5">
            <Shield size={28} />
          </div>
          <h3 className="text-lg font-bold mb-2 mt-0 text-ink">Access Restricted</h3>
          <p className="text-muted text-sm max-w-[420px] mx-auto my-0">
            You do not have permission to view this section of Channel Operations. Please contact your administrator.
          </p>
        </div>
      )}

      {/* Tab Content Display */}
      {loadError && <div role="status" style={{ marginBottom: '0.75rem', color: 'var(--text-secondary)', fontSize: '0.82rem' }}>{loadError}</div>}
      {activeTab === 'order_followup' && visibleTabs.some(vt => vt.id === 'order_followup') && (
        <DailyFollowupQueueTable
          queue={dailyQueue}
          loading={initialLoading}
          onRefresh={loadOperationsData}
          tenantId={effectiveTenantId}
          userCompany={userCompany}
          userName={userName}
          userId={userId}
          cacheScope={scope}
        />
      )}

      {activeTab === 'frequency_rules' && visibleTabs.some(vt => vt.id === 'frequency_rules') && (
        <OrderFrequencyMasterTable
          schedules={schedules}
          loading={initialLoading}
          onRefresh={loadOperationsData}
          tenantId={effectiveTenantId}
        />
      )}

      {activeTab === 'order_pipeline' && visibleTabs.some(vt => vt.id === 'order_pipeline') && (
        <OrderDeliveryPipeline
          orders={pipelineOrders}
          loading={initialLoading}
          onRefresh={loadOperationsData}
          tenantId={effectiveTenantId}
          userCompany={userCompany}
          userName={userName}
          userRole={userRole}
          userId={userId}
          moduleAccess={moduleAccess}
          initialStageFilter={initialPipelineStage}
          onStageFilterChange={onPipelineStageChange}
        />
      )}

      {activeTab === 'order_feedback' && visibleTabs.some(vt => vt.id === 'order_feedback') && (
        <PostDeliveryFeedbackTable
          deliveredOrders={deliveredOrders}
          loading={initialLoading}
          onRefresh={loadOperationsData}
          tenantId={effectiveTenantId}
        />
      )}

      {activeTab === 'monthly_feedback' && visibleTabs.some(vt => vt.id === 'monthly_feedback') && (
        <MonthlyHealthCheckModule
          key={contextKey}
          tenantId={effectiveTenantId}
          adminCompanyFilter={adminCompanyFilter}
          viewerId={userId}
          headerTarget={monthlyHeaderTarget}
          workspaceSyncTick={monthlySyncTick}
          cacheAccessKey={JSON.stringify([
            userRole, userCompany, effectiveBranchAccess.allowedBranchCodes,
            effectiveBranchAccess.allowedBranchNames, effectiveBranchAccess.allowedCompanies,
            moduleAccess?.assigned_branch_scope, moduleAccess?.assigned_branch_codes,
            moduleAccess?.assigned_branches, moduleAccess?.assigned_branch_names,
            moduleAccess?.channel_ops?.sub_items?.monthly_feedback,
          ])}
        />
      )}

      {activeTab === 'complaints' && visibleTabs.some(vt => vt.id === 'complaints') && (
        <ComplaintManagementModule
          tenantId={effectiveTenantId}
          parties={parties}
          userName={userName}
          userId={userId}
          userRole={userRole}
          initialStageFilter={initialComplaintStage}
          onStageFilterChange={onComplaintStageChange}
        />
      )}

      {activeTab === 'end_customers' && visibleTabs.some(vt => vt.id === 'end_customers') && (
        <EndCustomerMasterModule
          tenantId={effectiveTenantId}
          userCompany={userCompany}
          userRole={userRole}
          userName={userName}
          onNavigateToComplaints={(cust) => {
            setActiveTab('complaints');
            if (onSubTabChange) onSubTabChange('complaints');
          }}
        />
      )}
    </div>
  );
}
