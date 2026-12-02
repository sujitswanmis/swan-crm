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
    icon: '⚙️',
    title: 'Order Frequency Master (Party-wise Rules)',
    subtitle: 'Party Master ke har distributor aur dealer ki repeat order frequency set karein (Daily, Weekly, Monthly, etc.)'
  },
  {
    id: 'order_followup',
    label: 'Order Desk Calling',
    icon: '📞',
    title: 'Order Desk Calling (Scheduled Partner Follow-up)',
    subtitle: 'Aaj due hone wale sabhi channel partners ki list — 1-click dial karein aur order punch karein'
  },
  {
    id: 'order_pipeline',
    label: 'Order to Delivery Pipeline',
    icon: '🚚',
    title: 'Order to Delivery Pipeline (End-to-End Tracking)',
    subtitle: 'Order Punch ➔ Confirmed ➔ Allocation ➔ Dispatched (LR & Bilty) ➔ Delivered (POD)'
  },
  {
    id: 'order_feedback',
    label: 'Post-Order Feedback',
    icon: '⭐',
    title: 'Post-Delivery Satisfaction Feedback',
    subtitle: 'Delivery complete hone par partner ka 5-star review aur shortage/damage inspection'
  },
  {
    id: 'monthly_feedback',
    label: 'Monthly Health Checks',
    icon: '📅',
    title: 'Monthly Partner Health Checks',
    subtitle: 'Inactivity tracking (>45 days dormancy alert) aur 5-dimension relationship audit'
  },
  {
    id: 'complaints',
    label: 'Complaint Management',
    icon: '⚠️',
    title: 'Complaint Management & SLA Tracking',
    subtitle: 'Plant QA, Logistics aur Accounts grievances ka resolution & verified closure'
  },
  {
    id: 'end_customers',
    label: 'End Customer Master',
    icon: '🚜',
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

  return (
    <div
      data-spc-module-theme={useDashboardTheme || undefined}
      style={{
        ...(useDashboardTheme && {
          '--channel-action-fill': 'color-mix(in srgb, var(--accent-color) 33%, #1a1816)',
          '--spc-view-info': 'color-mix(in srgb, #2563eb 27%, var(--spc-view-text))',
          '--spc-view-success': 'color-mix(in srgb, #0f9f5b 27%, var(--spc-view-text))',
          '--spc-view-warning': 'color-mix(in srgb, #d97706 27%, var(--spc-view-text))',
          '--spc-view-danger': 'color-mix(in srgb, #dc2626 27%, var(--spc-view-text))',
          '--spc-view-violet': 'color-mix(in srgb, #7c3aed 27%, var(--spc-view-text))'
        }),
        padding: '0.5rem 0.5rem 1.5rem',
        color: 'var(--text-primary)',
        background: useDashboardTheme ? 'var(--spc-view-canvas)' : 'var(--bg-primary)',
        minHeight: '100%',
        width: '100%'
      }}
    >
      {/* Top Module Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem', flexWrap: 'wrap', gap: '1rem' }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
            <div style={{
              width: '44px',
              height: '44px',
              borderRadius: '12px',
              background: 'var(--spc-view-info-bg, linear-gradient(135deg, rgba(37,99,235,0.2) 0%, rgba(59,130,246,0.3) 100%))',
              border: '1px solid var(--spc-view-info-border, rgba(59,130,246,0.4))',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: '1.4rem'
            }}>
              {currentTabMeta.icon}
            </div>
            <div>
              <h1 style={{ fontSize: '1.5rem', fontWeight: 800, margin: 0, color: 'var(--text-primary)' }}>
                {currentTabMeta.title}
              </h1>
              <div style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', marginTop: '0.2rem' }}>
                {currentTabMeta.subtitle}
              </div>
            </div>
          </div>
        </div>

        {activeTab === 'monthly_feedback' ? (
          <div ref={setMonthlyHeaderTarget} style={{ marginInlineStart: 'auto', maxWidth: '100%', minWidth: 0 }} />
        ) : (
          <button
            onClick={loadOperationsData}
            disabled={loading}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '0.45rem',
              padding: '0.55rem 1rem',
              borderRadius: '8px',
              border: '1px solid var(--border-light)',
              background: 'var(--bg-surface)',
              color: 'var(--text-primary)',
              fontWeight: 600,
              fontSize: '0.84rem',
              cursor: loading ? 'not-allowed' : 'pointer'
            }}
          >
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
            {loading ? 'Refreshing...' : 'Refresh'}
          </button>
        )}
      </div>

      {/* Main Subpage Switcher Navigation Bar */}
      <div style={{
        display: 'flex',
        alignItems: 'center',
        gap: '0.5rem',
        padding: '0.45rem',
        background: 'var(--bg-surface)',
        borderRadius: '12px',
        border: '1px solid var(--border-light)',
        marginBottom: '1rem',
        overflowX: 'auto',
        scrollbarWidth: 'thin',
        minHeight: '52px',
        boxSizing: 'border-box'
      }}>
        {visibleTabs.map(tab => {
          const isActive = activeTab === tab.id;
          let badgeCount = 0;
          if (tab.id === 'order_followup') badgeCount = queueDueTodayCount;
          if (tab.id === 'order_pipeline') badgeCount = activePipelineCount;
          if (tab.id === 'order_feedback') badgeCount = pendingFeedbackCount;

          return (
            <button
              key={tab.id}
              onClick={() => switchTab(tab.id)}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.5rem',
                padding: '0.6rem 1.1rem',
                borderRadius: '8px',
                border: 'none',
                background: isActive ? 'var(--channel-action-fill, linear-gradient(135deg, #2563eb 0%, #1d4ed8 100%))' : 'transparent',
                color: isActive ? '#fff' : 'var(--text-secondary)',
                fontWeight: isActive ? 700 : 600,
                fontSize: '0.84rem',
                cursor: 'pointer',
                transition: 'all 0.15s ease',
                whiteSpace: 'nowrap',
                flexShrink: 0,
                height: '38px',
                lineHeight: 1
              }}
            >
              <span>{tab.icon}</span>
              <span>{tab.label}</span>
              {badgeCount > 0 && (
                <span style={{
                  fontSize: '0.7rem',
                  fontWeight: 800,
                  padding: '0.1rem 0.45rem',
                  borderRadius: '10px',
                  background: isActive
                    ? (useDashboardTheme ? 'rgba(255,255,255,0.1)' : 'rgba(255,255,255,0.25)')
                    : 'var(--spc-view-info-bg, rgba(59,130,246,0.15))',
                  color: isActive ? '#fff' : 'var(--spc-view-info, #60a5fa)'
                }}>
                  {badgeCount}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Access Denied Card if current tab is not allowed */}
      {!visibleTabs.some(vt => vt.id === activeTab) && (
        <div style={{ textAlign: 'center', padding: '3.5rem 1.5rem', background: 'var(--bg-surface)', borderRadius: '12px', border: '1px solid var(--border-light)', margin: '2rem 0' }}>
          <div style={{ width: '56px', height: '56px', borderRadius: '50%', background: '#fee2e2', color: '#dc2626', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 1.25rem' }}>
            <Shield size={28} />
          </div>
          <h3 style={{ fontSize: '1.15rem', fontWeight: 700, margin: '0 0 0.5rem 0', color: 'var(--text-primary)' }}>Access Restricted</h3>
          <p style={{ color: 'var(--text-secondary)', fontSize: '0.88rem', maxWidth: '420px', margin: '0 auto' }}>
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
