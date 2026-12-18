'use client';

import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import dynamic from 'next/dynamic';
import { INTEGRATION_PAGE, INTEGRATION_PAGE_IDS, integrationTabHref, resolveIntegrationTab } from '@/config/integrationsConfig';
import {
  LEGACY_THEME_KEY,
  THEME_CONFIG_ID,
  THEME_PREFERENCES_KEY,
  THEME_PREVIEW_MSG_APPLY,
  THEME_PREVIEW_MSG_NAVIGATE,
  THEME_PREVIEW_MSG_READY,
  THEME_PREVIEW_MSG_ROUTE,
  THEME_PREVIEW_QUERY_PARAM,
  THEME_PRESETS as THEMES,
  applyThemeToRoot,
  clearThemeCustomization,
  normalizeThemePreferences,
  persistThemePreferences,
  readThemePreferences,
} from '@/config/crmTheme';
import { WHATSAPP_LOG_VIEW_IDS } from '@/config/whatsappMessageLogsConfig';
import pkg from '../../package.json';
import LeadTable, { MinimizedLeadProfiles, useMinimizedLeadProfiles } from '@/components/LeadTable';
import GlobalSoftphoneWidget, { SoftphoneHeaderLauncher } from './CallCenter/GlobalSoftphoneWidget';
import GlobalRecordingDownloader from './CallCenter/GlobalRecordingDownloader';
import { isFeatureEntitled } from '@/utils/saasEntitlements';
import SubscriptionExpiryBanner from './SaaS/SubscriptionExpiryBanner';
import SubscriptionExpiredModal from './SaaS/SubscriptionExpiredModal';
import AddonPurchaseModal from './SaaS/AddonPurchaseModal';
import { Database, LayoutDashboard, Home, Users, UserCheck, Settings, Bell, Search, Shield, LogOut, FilePlus2, FileSpreadsheet, CheckCircle, Archive, FileText, PieChart, UserPlus, MessageCircle, MessageSquare, ChevronDown, ChevronRight, ChevronLeft, Menu, Palette, Check, Bot, PhoneCall, Phone, Headphones, BookOpen, Building2, MapPin, ShieldCheck, Camera, User, Upload, Loader2, Trash2, Calendar, Clock, AlertTriangle, AlertCircle, X, ExternalLink, CheckSquare, WifiOff, Sparkles, Volume2, CheckCircle2, Play, Settings2, FormInput, Workflow, Monitor, Target, FileType, Compass, Layers, FoldVertical, UnfoldVertical, PanelLeft, PanelLeftClose, Network, Activity, Crown, GitMerge, Sliders, Send, Mail, Zap, Package, Truck, Navigation as NavigationIcon, CalendarCheck, Repeat, Megaphone, CreditCard } from 'lucide-react';
import { createClient } from '@/utils/supabase/client';
import { useRouter, useSearchParams, usePathname } from 'next/navigation';
import { getTeamMembers } from '@/app/actions/team';
import { logAuditAction } from '@/app/actions/audit';
import { getProfilePhoto, uploadUserAvatar, removeUserAvatar } from '@/app/actions/userProfile';
import { saveThemePreferencesAction } from '@/app/actions/themePreferences';
import ErrorBoundary from '@/components/ErrorBoundary';
import WorkspaceSkeleton from './WorkspaceSkeleton';
import SidebarSubmenu from './SidebarSubmenu';
import ResponsiveTableResizer from './ResponsiveTableResizer';
import GlobalSpotlightModal from './GlobalSearch/GlobalSpotlightModal';
import SessionExpiryTracker from './SessionExpiryTracker';
import OfflineSyncCenter from './OfflineSyncCenter';
import { saveLeadsLocally, getLocalLeads, getLocalLeadsPreview, saveLocalLeadsPreview, isModuleAllowedOffline, upsertLeadsLocally, deleteLeadLocally, getFastLeadsSnapshot, saveFastLeadsSnapshot, setLeadCacheScope, getLeadStagePreview, matchesLeadPreviewStage, markLeadStartupTiming, pruneStaleLeadSnapshotsFromLocalStorage } from '@/utils/offlineSync';
import { getUserPendingAlerts } from '@/app/actions/userAlerts';
import { storePendingModuleFilter, buildNotificationUrl, mapLeadStatusToStageCode } from '@/utils/notificationDeepLink';
import UserNotificationPreferencesModal from '@/components/common/UserNotificationPreferencesModal';
import { getTransferredLeads } from '@/app/actions/partyHandoff';

import { MODULES_CONFIG } from '@/config/modulesConfig';
import {
  getSubItemPermissions,
  getThemeConfigPermissions,
  getModulePermissions,
  canViewIntegrations,
  isUserPlatformAllowed,
  isPlatformEntryAllowed,
  getActiveClientPlatformKey,
  checkIsMasterAdmin,
  checkIsAdminRole,
  PLATFORM_ACCESS_OPTIONS
} from '@/utils/permissionUtils';
import { sameLeadList } from '@/utils/sameLeadList';
import { getReportingTeam, getLeadAssignees, isLeadInAssignmentScope, getLeadStageKey, getLeadStageAccess } from '@/utils/reportingHierarchy';
import { isCompleteLeadCache, matchesLeadCacheContext, mergeLeadCacheForDisplay } from '@/utils/leadCachePolicy';
import { getUserBranchAccess, evaluateLeadCompanyScope, matchesCompanyToken } from '@/utils/branchAccess';
import { getTenantBranches } from '@/app/actions/tenantBranches';
import { getRecruiterPipelineConfig } from '@/app/actions/recruiterConfig';
import HeaderBranchFilter from '@/components/common/HeaderBranchFilter';
import { useMobileSidebarSwipe } from '@/hooks/useMobileSidebarSwipe';

const OfflineBlockScreen = dynamic(() => import('./Offline/OfflineBlockScreen'));
const WorkspaceHome = dynamic(() => import('./Home/WorkspaceHome'), { loading: () => <WorkspaceSkeleton variant="analytics" /> });
const AnalyticsDashboard = dynamic(() => import('@/components/AnalyticsDashboard'), { loading: () => <WorkspaceSkeleton variant="analytics" /> });
const ChannelAnalyticsDashboard = dynamic(() => import('@/components/Analytics/ChannelAnalyticsDashboard'), { loading: () => <WorkspaceSkeleton variant="analytics" /> });
const ClientRegistration = dynamic(() => import('@/components/ClientRegistration'), { loading: () => <WorkspaceSkeleton variant="form" /> });
const CallCenterModule = dynamic(() => import('./CallCenter/CallCenterModule'), { loading: () => <WorkspaceSkeleton variant="callcenter" /> });
const CallContactsModule = dynamic(() => import('./CallCenter/CallContactsModule'), { loading: () => <WorkspaceSkeleton variant="table" /> });
const PartyMasterModule = dynamic(() => import('./Party/PartyMasterModule'), { loading: () => <WorkspaceSkeleton variant="table" /> });
const ChannelOperationsModule = dynamic(() => import('./Party/ChannelOperationsModule'), { loading: () => <WorkspaceSkeleton variant="table" /> });
const LocationManagementModule = dynamic(() => import('./Location/LocationManagementModule'), { loading: () => <WorkspaceSkeleton variant="table" /> });
const SalesTargetLocationsModule = dynamic(() => import('./SalesTargets/SalesTargetLocationsModule'), { loading: () => <WorkspaceSkeleton variant="table" /> });
const FinanceGstModule = dynamic(() => import('./FinanceGst/FinanceGstModule'), { loading: () => <WorkspaceSkeleton variant="table" /> });
const PayrollModule = dynamic(() => import('./Payroll/PayrollModule'), { loading: () => <WorkspaceSkeleton variant="table" /> });
const ComplianceAssetsModule = dynamic(() => import('./ComplianceAssets/ComplianceAssetsModule'), { loading: () => <WorkspaceSkeleton variant="table" /> });
const AttendanceModule = dynamic(() => import('./Attendance/AttendanceModule'), { loading: () => <WorkspaceSkeleton variant="attendance" /> });
const TeamManagement = dynamic(() => import('@/components/TeamManagement'), { loading: () => <WorkspaceSkeleton variant="table" /> });
const UserManagementContainer = dynamic(() => import('@/components/UserManagement/UserManagementContainer'), { loading: () => <WorkspaceSkeleton variant="table" /> });
const PublicUserManagement = dynamic(() => import('@/components/PublicUserManagement'), { loading: () => <WorkspaceSkeleton variant="table" /> });
const ClientReport = dynamic(() => import('@/components/ClientReport'), { loading: () => <WorkspaceSkeleton variant="table" /> });
const WhatsappOfficial = dynamic(() => import('@/components/WhatsappOfficial'), { loading: () => <WorkspaceSkeleton variant="chat" /> });
const WhatsappUnofficialModule = dynamic(() => import('./WhatsappUnofficial/WhatsappUnofficialModule'), { loading: () => <WorkspaceSkeleton variant="chat" /> });
const AiAssistantModule = dynamic(() => import('./AiAssistant/AiAssistantModule'), { loading: () => <WorkspaceSkeleton variant="chat" /> });
const GlobalQuickAiCommand = dynamic(() => import('./AiAssistant/GlobalQuickAiCommand'), { ssr: false });
const CallAdminModule = dynamic(() => import('./CallCenter/CallAdminModule'), { loading: () => <WorkspaceSkeleton variant="analytics" /> });
const AiCallCenterModule = dynamic(() => import('./AiCallCenter/AiCallCenterModule'), { loading: () => <WorkspaceSkeleton variant="callcenter" /> });
const AiAdminModule = dynamic(() => import('./AiAdmin/AiAdminModule'), { loading: () => <WorkspaceSkeleton variant="settings" /> });
const AIKnowledgeBaseModule = dynamic(() => import('./AiAdmin/AIKnowledgeBaseModule'), { loading: () => <WorkspaceSkeleton variant="settings" /> });
const SettingsContainer = dynamic(() => import('./Settings/SettingsContainer'), { loading: () => <WorkspaceSkeleton variant="settings" /> });
const RecruiterDashboard = dynamic(() => import('./Recruiter/RecruiterDashboard'), { loading: () => <WorkspaceSkeleton variant="table" /> });
const UniversalWorkplaceModule = dynamic(() => import('./Workplace/UniversalWorkplaceModule'), { loading: () => <WorkspaceSkeleton variant="table" /> });
const AdminMessageConfig = dynamic(() => import('./AdminMessageConfig/AdminMessageConfig'), { loading: () => <WorkspaceSkeleton variant="settings" /> });
const EmailConfigModule = dynamic(() => import('./EmailConfig/EmailConfigModule'), { loading: () => <WorkspaceSkeleton variant="settings" /> });
const ChecklistModule = dynamic(() => import('./Checklist/ChecklistModule'), { loading: () => <WorkspaceSkeleton variant="checklist" /> });
const DelegationTaskModule = dynamic(() => import('./Delegation/DelegationTaskModule'), { loading: () => <WorkspaceSkeleton variant="checklist" /> });
const TaskPlannerModule = dynamic(() => import('./TaskPlanner/TaskPlannerModule'), { loading: () => <WorkspaceSkeleton variant="checklist" /> });
const OfflineRuleModule = dynamic(() => import('./Offline/OfflineRuleModule'), { loading: () => <WorkspaceSkeleton variant="settings" /> });
const SuperAdminSaasPanel = dynamic(() => import('./SaaS/SuperAdminSaasPanel'), { loading: () => <WorkspaceSkeleton variant="settings" /> });
const ConfigMasterPanel = dynamic(() => import('./MasterAdmin/ConfigMasterPanel'), { loading: () => <WorkspaceSkeleton variant="settings" /> });
const FieldMobileDashboard = dynamic(() => import('./FieldForce/FieldMobileDashboard'), { loading: () => <WorkspaceSkeleton variant="form" /> });
const FieldTaskManager = dynamic(() => import('./FieldForce/FieldTaskManager'), { loading: () => <WorkspaceSkeleton variant="table" /> });
const AdminFormStudio = dynamic(() => import('./FieldForce/AdminFormStudio'), { loading: () => <WorkspaceSkeleton variant="table" /> });
const LiveFieldTrackingMap = dynamic(() => import('./Attendance/LiveFieldTrackingMap'), { loading: () => <WorkspaceSkeleton variant="analytics" /> });
const FieldDeviceHealthAudit = dynamic(() => import('./FieldForce/FieldDeviceHealthAudit'), { loading: () => <WorkspaceSkeleton variant="table" /> });
const BroadcastNotificationReceiver = dynamic(() => import('./common/BroadcastNotificationReceiver'), { ssr: false });
const PushNotificationBridge = dynamic(() => import('./common/PushNotificationBridge'), { ssr: false });
const GlobalMobileTelemetryTracker = dynamic(() => import('./FieldForce/GlobalMobileTelemetryTracker'), { ssr: false });
const ModulePermissionPromptModal = dynamic(() => import('./common/ModulePermissionPromptModal'), { ssr: false });

markLeadStartupTiming('crm-module-ready');

const SETTINGS_NAV_GROUPS = [
  {
    id: 'company',
    label: 'Company & Billing',
    icon: Building2,
    color: '#4f46e5',
    items: [
      { id: 'business', label: 'Business Profile & Branches', icon: Building2, color: '#4f46e5' },
      { id: 'departments', label: 'Manage Departments', icon: Layers, color: '#6366f1' },
      { id: 'subscription_billing', label: 'Plan & Billing History', icon: CreditCard, color: '#7c3aed' },
    ],
  },
  {
    id: 'sales',
    label: 'Sales & CRM Setup',
    icon: Target,
    color: '#2563eb',
    items: [
      { id: 'crm', label: 'CRM & Lead Config', icon: Settings2, color: '#2563eb' },
      { id: 'products', label: 'Product List', icon: Package, color: '#0284c7' },
      { id: 'targets', label: 'Targets & Performance', icon: Target, color: '#0ea5e9' },
    ],
  },
  {
    id: 'channel',
    label: 'Channel, Orders & Complaints',
    icon: Truck,
    color: '#ea580c',
    items: [
      { id: 'party_config', label: 'Party Master Config', icon: Users, color: '#ea580c' },
      { id: 'order_pipeline', label: 'Order to Delivery Config', icon: Truck, color: '#d97706' },
      { id: 'complaints_config', label: 'Complaint Management Config', icon: AlertTriangle, color: '#ef4444' },
    ],
  },
  {
    id: 'hr',
    label: 'HR, Recruitment & Work Rules',
    icon: UserCheck,
    color: '#0d9488',
    items: [
      { id: 'recruiter_config', label: 'Recruiter Config', icon: UserCheck, color: '#0d9488', matchIds: ['recruiter_config', 'recruiter_workload'] },
      { id: 'holidays', label: 'Holidays Calendar Config', icon: Calendar, color: '#10b981' },
      { id: 'sessions', label: 'Session & Break Rules', icon: Monitor, color: '#059669' },
    ],
  },
  {
    id: 'appearance',
    label: 'Appearance & Alerts',
    icon: Palette,
    color: '#db2777',
    items: [
      { id: 'notifications', label: 'Notifications & Alerts', icon: Bell, color: '#ec4899' },
      { id: THEME_CONFIG_ID, label: 'Theme Config', icon: Palette, color: '#db2777' },
    ],
  },
  {
    id: 'integrations',
    label: 'Integrations & API',
    icon: Network,
    color: '#0284c7',
    items: [
      { id: 'integrations', label: 'Overview', icon: LayoutDashboard, color: '#0284c7' },
      { id: 'integrations_api', label: 'API Access', icon: ShieldCheck, color: '#0ea5e9' },
      { id: 'integrations_connections', label: 'Connections', icon: GitMerge, color: '#2563eb' },
      { id: 'integrations_incoming', label: 'Incoming Webhooks', icon: Upload, color: '#0891b2' },
      { id: 'integrations_outgoing', label: 'Outgoing Webhooks', icon: Send, color: '#0284c7' },
      { id: 'integrations_meta', label: 'Meta Leads', icon: Megaphone, color: '#4f46e5' },
      { id: 'integrations_logs', label: 'Logs', icon: FileText, color: '#64748b' },
    ],
  },
  {
    id: 'data',
    label: 'Data & Media Storage',
    icon: Database,
    color: '#475569',
    items: [
      { id: 'data', label: 'Data Management', icon: Database, color: '#475569' },
      { id: 'media', label: 'File & Media Settings', icon: FileType, color: '#64748b' },
    ],
  },
];

const SETTINGS_MODULE_ITEMS = SETTINGS_NAV_GROUPS.flatMap(group => group.items);

const getSettingsGroupIdForSubTab = (subTabId) => {
  const cleanId = String(subTabId || '').trim().toLowerCase();
  const group = SETTINGS_NAV_GROUPS.find(g =>
    g.items.some(item => item.id === cleanId || item.matchIds?.includes(cleanId))
  );
  return group?.id || null;
};

const normalizeSettingSubTab = (rawToken) => {
  const token = String(rawToken || '').trim().toLowerCase();
  if (!token) return null;
  if (token === THEME_CONFIG_ID) return THEME_CONFIG_ID;
  if (INTEGRATION_PAGE_IDS.includes(token)) return INTEGRATION_PAGE.id;
  if (['products', 'product-list', 'products-list'].includes(token)) return 'products';
  if (['party-config', 'party_config', 'party-master-config', 'party_master_config', 'party'].includes(token)) return 'party_config';
  if (['order-pipeline', 'order_pipeline', 'order-config', 'order_config'].includes(token)) return 'order_pipeline';
  if (['complaints', 'complaint-config', 'complaint_config', 'complaints_config', 'complaint-pipeline'].includes(token)) return 'complaints_config';
  if (['crm-config', 'crm_config', 'crm'].includes(token)) return 'crm';
  if (['recruiter-workload', 'recruiter_workload', 'workload-limits', 'workload'].includes(token)) return 'recruiter_workload';
  if (['recruiter-config', 'recruiter_config', 'recruiter-pipeline', 'recruitment-config'].includes(token)) return 'recruiter_config';
  if (['custom-fields', 'custom_fields', 'message-templates', 'whatsapp-templates'].includes(token)) return 'business';
  if (['business', 'business-profile', 'branches', 'branch', 'headoffice', 'head-office'].includes(token)) return 'business';
  if (['subscription_billing', 'subscription-billing', 'billing', 'plan', 'invoices', 'saas_master'].includes(token)) return 'subscription_billing';
  if (['alerts', 'notification', 'notifications'].includes(token)) return 'notifications';
  if (['manage-departments', 'dept', 'departments'].includes(token)) return 'departments';
  if (['performance', 'target', 'targets'].includes(token)) return 'targets';
  if (['sessions', 'active-sessions', 'work-session', 'breaks', 'shift-monitoring', 'shift-analytics', 'breakdown'].includes(token)) return 'sessions';
  if (['holidays', 'holiday-calendar', 'holiday_master', 'holiday'].includes(token)) return 'holidays';
  if (['data-management', 'data'].includes(token)) return 'data';
  if (['file-media', 'files', 'media'].includes(token)) return 'media';
  return null;
};

// Computes safe viewport-clamped anchor geometry for the top-right Bell popover across desktop, zoom & mobile.
export function computeBellPopoverLayout(rect, viewportWidth, viewportHeight) {
  const vw = Math.max(320, Math.round(viewportWidth || 1280));
  const vh = Math.max(360, Math.round(viewportHeight || 800));
  const rawBottom = rect && Number.isFinite(rect.bottom) ? rect.bottom : 50;
  const rawRight = rect && Number.isFinite(rect.right) ? rect.right : vw - 16;

  const top = Math.max(48, Math.min(Math.round(rawBottom + 8), vh - 240));
  const isNarrowMobile = vw <= 640;
  const maxHeight = Math.max(220, Math.round(vh - top - 10));

  if (isNarrowMobile) {
    return {
      isMobile: true,
      top,
      left: 8,
      right: 8,
      width: null,
      maxHeight,
    };
  }

  const width = Math.min(480, vw - 24);
  const preferredLeft = Math.round(rawRight - width);
  const left = Math.max(12, Math.min(preferredLeft, vw - width - 12));
  const right = Math.max(12, vw - (left + width));

  return {
    isMobile: false,
    top,
    left,
    right,
    width,
    maxHeight,
  };
}

// Helper to map DB status to Team Management Stage format
export const getStageFromStatus = (status) => {
  return getLeadStageKey(status);
};

// Safe browser localStorage helpers to prevent QuotaExceededError crashes when origin storage is full
const safeLocalStorageSet = (key, value) => {
  if (typeof window === 'undefined') return false;
  try {
    localStorage.setItem(key, value);
    return true;
  } catch (_e) {
    return false;
  }
};

const safeLocalStorageRemove = (key) => {
  if (typeof window === 'undefined') return false;
  try {
    localStorage.removeItem(key);
    return true;
  } catch (_e) {
    return false;
  }
};

// Formats follow-up date with exact 4-digit year DD/MM/YYYY and hh:mm am/pm
export const formatFollowUpDateTime = (dateVal) => {
  if (!dateVal) return { dateStr: '', timeStr: '', fullStr: '' };
  const d = new Date(dateVal);
  if (isNaN(d.getTime())) return { dateStr: '', timeStr: '', fullStr: '' };
  const day = String(d.getDate()).padStart(2, '0');
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const year = d.getFullYear();
  let hours = d.getHours();
  const minutes = String(d.getMinutes()).padStart(2, '0');
  const ampm = hours >= 12 ? 'pm' : 'am';
  hours = hours % 12;
  hours = hours ? hours : 12;
  const strHours = String(hours).padStart(2, '0');
  return {
    dateStr: `${day}/${month}/${year}`,
    timeStr: `${strHours}:${minutes} ${ampm}`,
    fullStr: `${day}/${month}/${year}, ${strHours}:${minutes} ${ampm}`
  };
};

// High-performance zero-allocation date comparator for 45k+ leads (prevents browser/PC freeze)
const sortLeadsByDateDesc = (a, b) => {
  const tA = (a && a.created_at) || '';
  const tB = (b && b.created_at) || '';
  if (tB > tA) return 1;
  if (tB < tA) return -1;
  return 0;
};

const KeepAliveTab = React.memo(
  function KeepAliveTab({ isActive, isVisited, children, style = {} }) {
    if (!isVisited) return null;
    return (
      <div
        style={{
          display: isActive ? 'flex' : 'none',
          flex: 1,
          minHeight: 0,
          flexDirection: 'column',
          height: '100%',
          contain: isActive ? 'none' : 'strict',
          contentVisibility: isActive ? 'visible' : 'hidden',
          ...style,
        }}
      >
        {children}
      </div>
    );
  },
  (prevProps, nextProps) => {
    // 1. If the tab was inactive and remains inactive, completely skip rendering!
    if (!prevProps.isActive && !nextProps.isActive) {
      return true;
    }
    // 2. When the tab is active or toggling visibility, always re-render immediately for live realtime updates!
    return false;
  }
);

const ModuleComingSoonCard = React.memo(function ModuleComingSoonCard({ icon: Icon, title, description, onBackHome }) {
  return (
    <div
      className="card"
      style={{
        maxWidth: '520px',
        margin: '3rem auto',
        padding: '2.5rem 2rem',
        textAlign: 'center',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: '0.85rem'
      }}
    >
      <div
        style={{
          width: '56px',
          height: '56px',
          borderRadius: '14px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: 'color-mix(in srgb, var(--accent-color) 12%, var(--bg-surface))',
          border: '1px solid color-mix(in srgb, var(--accent-color) 28%, transparent)',
          color: 'var(--accent-color)'
        }}
      >
        <Icon size={26} />
      </div>
      <span
        style={{
          fontSize: '0.72rem',
          fontWeight: 700,
          textTransform: 'uppercase',
          letterSpacing: '0.06em',
          padding: '0.2rem 0.65rem',
          borderRadius: '999px',
          backgroundColor: 'color-mix(in srgb, var(--accent-color) 12%, var(--bg-surface))',
          color: 'var(--accent-color)',
          border: '1px solid color-mix(in srgb, var(--accent-color) 25%, transparent)'
        }}
      >
        In Development
      </span>
      <h2 style={{ margin: 0, fontSize: '1.25rem', fontWeight: 700, color: 'var(--text-primary)' }}>{title}</h2>
      <p style={{ margin: 0, fontSize: '0.88rem', lineHeight: 1.5, color: 'var(--text-secondary)', maxWidth: '38ch' }}>
        {description}
      </p>
      <button type="button" className="btn-primary" onClick={onBackHome} style={{ marginTop: '0.5rem' }}>
        Back to Home Workspace
      </button>
    </div>
  );
});

export function isModuleVisibleOnPlatform(tabId, moduleAccess = {}, userRole = '', userEmail = '') {
  if (checkIsMasterAdmin(moduleAccess, userRole, userEmail)) return true;
  if (!isUserPlatformAllowed(moduleAccess, userRole, null, userEmail)) return false;

  const baseId = typeof tabId === 'string' && (tabId.startsWith('party/') || tabId.startsWith('party_'))
    ? 'party'
    : (typeof tabId === 'string' && (tabId.startsWith('channel_ops') || tabId.startsWith('channel-operations')))
      ? 'channel_ops'
      : (typeof tabId === 'string' && (tabId.startsWith('finance_gst/') || tabId.startsWith('finance-gst/')))
        ? 'finance_gst'
        : (typeof tabId === 'string' && tabId.startsWith('payroll/'))
          ? 'payroll'
          : (typeof tabId === 'string' && (tabId.startsWith('compliance_assets/') || tabId.startsWith('compliance-assets/')))
            ? 'compliance_assets'
            : tabId;

  const modKeys =
    baseId === 'dashboard' ? ['analytics'] :
    baseId === 'ai' ? ['ai', 'new_swan_ai'] :
    baseId === 'location_master' || baseId === 'location_territory' || baseId === 'location-master' ? ['location_master', 'location_territory'] :
    baseId === 'sales_target_locations' || baseId === 'sales-target-locations' ? ['sales_target_locations'] :
    baseId === 'finance_gst' || baseId === 'finance-gst' ? ['finance_gst'] :
    baseId === 'payroll' ? ['payroll'] :
    baseId === 'compliance_assets' || baseId === 'compliance-assets' ? ['compliance_assets'] :
    [baseId];

  // If any resolved module object explicitly blocks the active platform, deny on this platform
  return modKeys.some(k => {
    const entry = moduleAccess?.[k];
    if (!entry || typeof entry !== 'object') return true;
    return isPlatformEntryAllowed(entry.platforms);
  });
}

export function isTabPermitted(tabId, moduleAccess = {}, userRole = '', tenantEntitlements = null, tenantId = null, userEmail = '') {
  const activeEntitlements = tenantEntitlements || moduleAccess?._tenantEntitlements || null;
  const activeTenantId = tenantId || moduleAccess?._tenantId || null;

  // 1. SaaS Tenant Subscription Entitlement Gate
  if (activeEntitlements && !isFeatureEntitled(tabId, activeEntitlements, activeTenantId)) {
    return false;
  }

  // 2. SaaS Studio, Workflow Builder & Admin Message Gate: STRICTLY restricted to Master Admin (supujacreations@gmail.com)
  if (tabId === 'saas_studio' || tabId === 'saas_master' || ['saas-master/','saas_master/','saas-studio/','saas_studio/'].some(prefix => String(tabId || '').startsWith(prefix)) || tabId === 'config_master' || tabId === 'workplace' || tabId === 'workflow' || tabId === 'admin_message_config') {
    return checkIsMasterAdmin(moduleAccess, userRole, userEmail);
  }

  // 2b. Device Platform Gate (Layer 1 Global + Layer 2 Per-Module)
  if (!isModuleVisibleOnPlatform(tabId, moduleAccess, userRole, userEmail)) {
    return false;
  }

  // Home Workspace is available to all authenticated employees
  if (tabId === 'home') return true;
  if (tabId === 'call_contacts') {
    return getModulePermissions(moduleAccess, userRole, 'call_contacts').view;
  }

  const isAdmin = checkIsAdminRole(userRole);
  if (isAdmin) return true;
  if (!moduleAccess) return false;

  if (tabId === 'dashboard') return moduleAccess['analytics']?.view === true;
  if (tabId === 'ai') return moduleAccess['ai']?.view === true || moduleAccess['new_swan_ai']?.view === true;
  if (tabId === 'callcenter') return moduleAccess['callcenter']?.view === true;
  if (tabId === 'registration') return moduleAccess['registration']?.view === true;
  if (tabId === 'report') return moduleAccess['report']?.view === true || getSubItemPermissions(moduleAccess, userRole, 'registration', 'report').view === true;
  if (tabId === 'leads') return moduleAccess['leads']?.view === true;
  if (tabId === 'orders') return moduleAccess['orders']?.view === true;
  if (tabId === 'mrp') return moduleAccess['mrp']?.view === true;
  if (tabId === 'mrp_against') return moduleAccess['mrp_against']?.view === true;
  if (tabId === 'recruiter') return moduleAccess['recruiter']?.view === true;
  if (tabId === 'joining') return moduleAccess['joining']?.view === true;
  if (tabId === 'attendance') return moduleAccess['attendance']?.view !== false;
  if (tabId === 'checklist') return moduleAccess['checklist']?.view !== false;
  if (tabId === 'delegation') return moduleAccess['delegation']?.view !== false;
  if (tabId === 'task_planner') return moduleAccess['task_planner']?.view !== false;
  if (tabId === 'team') return moduleAccess['team']?.view === true;
  if (tabId === 'user_management_new') return moduleAccess['user_management_new']?.view === true || moduleAccess['team']?.view === true || isAdmin;
  if (tabId === 'party' || (typeof tabId === 'string' && (tabId.startsWith('party/') || tabId.startsWith('party_')))) return moduleAccess['party']?.view === true || moduleAccess['team']?.view === true;
  if (tabId === 'channel_ops' || tabId === 'channel-operations' || (typeof tabId === 'string' && (tabId.startsWith('channel_ops') || tabId.startsWith('channel-operations')))) return moduleAccess['channel_ops']?.view === true || moduleAccess['party']?.view === true || moduleAccess['team']?.view === true;
  if (tabId === 'location_master' || tabId === 'location_territory' || tabId === 'location-master') {
    return moduleAccess['location_master']?.view === true || moduleAccess['location_territory']?.view === true;
  }
  if (tabId === 'sales_target_locations' || tabId === 'sales-target-locations') {
    return moduleAccess['sales_target_locations']?.view === true;
  }
  if (tabId === 'finance_gst' || tabId === 'finance-gst' || (typeof tabId === 'string' && (tabId.startsWith('finance_gst/') || tabId.startsWith('finance-gst/')))) {
    return moduleAccess['finance_gst']?.view === true;
  }
  if (tabId === 'payroll' || (typeof tabId === 'string' && tabId.startsWith('payroll/'))) {
    return moduleAccess['payroll']?.view === true;
  }
  if (tabId === 'compliance_assets' || tabId === 'compliance-assets' || (typeof tabId === 'string' && (tabId.startsWith('compliance_assets/') || tabId.startsWith('compliance-assets/')))) {
    return moduleAccess['compliance_assets']?.view === true;
  }
  if (tabId === 'public_users') return moduleAccess['public_users']?.view === true;
  if (tabId === 'aiadmin') return moduleAccess['aiadmin']?.view === true;
  if (tabId === 'aiknowledgebase') return moduleAccess['aiknowledgebase']?.view === true;
  if (tabId === 'calladmin') return moduleAccess['calladmin']?.view === true;
  if (tabId === 'aicallcenter') return moduleAccess['aicallcenter']?.view === true;
  if (tabId === 'whatsapp_official') return moduleAccess['whatsapp_official']?.view === true;
  if (tabId === 'whatsapp_unofficial') return moduleAccess['whatsapp_unofficial']?.view === true;
  if (tabId === 'sms_config') return moduleAccess['sms_config']?.view === true;
  if (tabId === 'rcs_config') return moduleAccess['rcs_config']?.view === true;
  if (tabId === 'email_config') return moduleAccess['email_config']?.view === true;
  if (tabId === 'admin_message_config') return moduleAccess['admin_message_config']?.view === true;
  if (tabId === 'settings') return moduleAccess['settings']?.view === true;

  return moduleAccess[tabId]?.view === true;
}

export const FINANCE_GST_SUBTABS = [
  { id: 'dashboard', label: '📊 Dashboard', title: 'Dashboard' },
  { id: 'sales', label: '🧾 Sales & Invoices', title: 'Sales & Invoices' },
  { id: 'notes', label: '🔁 Credit / Debit Notes', title: 'Credit / Debit Notes' },
  { id: 'purchases', label: '🛒 Purchase Register', title: 'Purchase Register' },
  { id: 'expenses', label: '💸 Expense Register', title: 'Expense Register' },
  { id: 'payments', label: '💳 Payments', title: 'Payments' },
  { id: 'parties', label: '👥 Customers & Vendors', title: 'Customers & Vendors' },
  { id: 'bank_recon', label: '🏦 Bank Reconciliation', title: 'Bank Reconciliation' },
  { id: 'documents', label: '📁 Documents Vault', title: 'Documents Vault' },
  { id: 'ca_report', label: '📤 CA Monthly Report', title: 'CA Monthly Report' },
  { id: 'setup', label: '⚙️ GST & Bank Setup', title: 'GST & Bank Setup' },
];

export const FINANCE_GST_SUBTAB_TITLES = Object.fromEntries(FINANCE_GST_SUBTABS.map(t => [t.id, t.title]));

export const PAYROLL_SUBTABS = [
  { id: 'dashboard', label: '📊 Dashboard', title: 'Dashboard' },
  { id: 'attendance_sync', label: '📅 Attendance & Approvals', title: 'Attendance & Approvals' },
  { id: 'structures', label: '💼 Salary & CTC', title: 'Salary & CTC' },
  { id: 'run_payroll', label: '⚡ Monthly Payroll Run', title: 'Monthly Payroll Run' },
  { id: 'advances_loans', label: '💳 Advances & Loans', title: 'Advances & Loans' },
  { id: 'gratuity_encashment', label: '🌴 Gratuity & Encashment', title: 'Gratuity & Encashment' },
  { id: 'payslips', label: '🧾 Payslips', title: 'Payslips' },
  { id: 'bank_statutory', label: '🏦 Bank & Statutory', title: 'Bank & Statutory' },
  { id: 'setup', label: '⚙️ Payroll Setup', title: 'Payroll Setup' },
];

export const PAYROLL_SUBTAB_TITLES = Object.fromEntries(PAYROLL_SUBTABS.map(t => [t.id, t.title]));

export const COMPLIANCE_ASSETS_SUBTABS = [
  { id: 'dashboard', label: '🛡️ Dashboard', title: 'Dashboard' },
  { id: 'compliance_vault', label: '📜 Licenses & Compliance', title: 'Licenses & Compliance' },
  { id: 'contracts_renewals', label: '📑 Contracts & Renewals', title: 'Contracts & Renewals' },
  { id: 'monthly_billing', label: '🧾 Monthly Bills', title: 'Monthly Telecom & Utility Bills' },
  { id: 'alerts_calendar', label: '🔔 Alerts Calendar', title: 'Alerts Calendar' },
  { id: 'assets_register', label: '💻 Company Assets', title: 'Company Assets' },
  { id: 'asset_custody', label: '🤝 Issue & Custody', title: 'Issue & Custody' },
  { id: 'maintenance_logs', label: '🔧 Maintenance Logs', title: 'Maintenance Logs' },
  { id: 'audit_export', label: '📤 Audit & Exports', title: 'Audit & Exports' },
];

export const COMPLIANCE_ASSETS_SUBTAB_TITLES = Object.fromEntries(COMPLIANCE_ASSETS_SUBTABS.map(t => [t.id, t.title]));

export const PARTY_SUBTAB_TITLES = {
  dashboard: 'Party Master Dashboard',
  all_party_stage: 'All Party Stage',
  s00: 'S00 Transfered to Party Master',
  s01: 'S01 Party Master Creation',
  s02: 'S02 Distributor Registration',
  s03: 'S03 Dealer Registration',
  s04: 'S04 Sub-Dealer Registration',
  s05: 'S05 Commercial Security Details',
  s06: 'S06 Product Auth & Territory',
  s07: 'S07 Sales Team Assignment',
  s08: 'S08 Partner Activation',
  report: 'Party Master Report',
  r03: 'Party Master Report',
  hierarchy_tree: 'Channel Hierarchy Tree',
  end_customers: 'End Customer Master'
};

export const CHANNEL_OPS_SUBTAB_TITLES = {
  frequency_rules: 'Order Frequency Master',
  order_followup: 'Order Desk Calling',
  order_pipeline: 'Order to Delivery Pipeline',
  order_feedback: 'Post-Delivery Feedback',
  monthly_feedback: 'Monthly Health Checks',
  complaints: 'Complaint Management',
  end_customers: 'End Customer Master'
};

const ANALYTICS_CHANNEL_PAGES = [
  { id: 'party-master-dashboard', moduleId: 'party', moduleTab: 'dashboard', reportId: 'party_master', label: 'Party Master Dashboard', icon: '📊' },
  { id: 'order-desk-calling', moduleId: 'channel_ops', moduleTab: 'order_followup', label: 'Order Desk Calling', icon: '📞' },
  { id: 'order-pipeline', moduleId: 'channel_ops', moduleTab: 'order_pipeline', label: 'Order Pipeline', icon: '📦' },
  { id: 'complaint-dashboard', moduleId: 'channel_ops', moduleTab: 'complaints', label: 'Complaint Dashboard', icon: '⚠️' }
];

const getAnalyticsChannelPage = id => ANALYTICS_CHANNEL_PAGES.find(page => page.id === id);

export const MODULE_COLORS = {
  home: '#2563eb',
  saas_master: '#f59e0b',
  config_master: '#6366f1',
  dashboard: '#3b82f6',
  ai: '#a855f7',
  aiadmin: '#a855f7',
  aiknowledgebase: '#a855f7',
  callcenter: '#06b6d4',
  calladmin: '#06b6d4',
  aicallcenter: '#ec4899',
  attendance: '#f97316',
  checklist: '#10b981',
  delegation: '#0ea5e9',
  task_planner: '#6366f1',
  field_force: '#14b8a6',
  registration: '#8b5cf6',
  report: '#8b5cf6',
  leads: '#6366f1',
  party: '#ea580c',
  channel_ops: '#2563eb',
  'channel-operations': '#2563eb',
  monthly_feedback: '#4f46e5',
  complaints: '#ef4444',
  end_customers: '#16a34a',
  location_master: '#0284c7',
  location_territory: '#0284c7',
  sales_target_locations: '#0f766e',
  mrp: '#d97706',
  mrp_against: '#b45309',
  finance_gst: '#0f766e',
  'finance-gst': '#0f766e',
  payroll: '#0f766e',
  compliance_assets: '#4f46e5',
  'compliance-assets': '#4f46e5',
  recruiter: '#ec4899',
  joining: '#10b981',
  user_management_new: '#3b82f6',
  team: '#475569',
  workplace: '#8b5cf6',
  whatsapp_official: '#22c55e',
  whatsapp_unofficial: '#16a34a',
  sms_config: '#f59e0b',
  rcs_config: '#6366f1',
  email_config: '#3b82f6',
  settings: '#64748b'
};

function renderNavIconBadge(icon, color = '#3b82f6') {
  return (
    <span
      className="nav-icon-badge"
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        width: '26px',
        height: '26px',
        minWidth: '26px',
        borderRadius: '7px',
        background: `linear-gradient(135deg, ${color}1f, ${color}38)`,
        border: `1px solid ${color}48`,
        color: color,
        boxShadow: `0 1px 4px ${color}1f`,
        flexShrink: 0
      }}
    >
      {React.isValidElement(icon) ? React.cloneElement(icon, { size: 14, style: { flexShrink: 0, strokeWidth: 2.2 } }) : icon}
    </span>
  );
}

function renderMiniSubBadge(icon, color = '#3b82f6') {
  return (
    <span
      className="nav-sub-icon-badge"
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        width: '20px',
        height: '20px',
        minWidth: '20px',
        borderRadius: '5px',
        background: `linear-gradient(135deg, ${color}20, ${color}3a)`,
        border: `1px solid ${color}48`,
        color: color,
        boxShadow: `0 1px 3px ${color}1c`,
        flexShrink: 0
      }}
    >
      {React.isValidElement(icon) ? React.cloneElement(icon, { size: 12, style: { flexShrink: 0, strokeWidth: 2.2 } }) : icon}
    </span>
  );
}

const AI_VOICE_SUBPAGES = MODULES_CONFIG.find(({ id }) => id === 'aicallcenter').subItems.map((tab) => ({
  ...tab,
  slug: tab.id === 'settings' ? 'incoming-settings' : tab.id.replaceAll('_', '-'),
}));
const AI_VOICE_SIDEBAR_ICONS = {
  dashboard: '📊',
  agents: '🤖',
  test_call: '📞',
  campaigns: '📢',
  settings: '⚙️',
  live_calls: '🔴',
  call_history: '🕒',
  usage_cost: '💰',
  diagnostics: '🛠️',
};
const AI_VOICE_SUBPAGE_ALIASES = new Map([
  ...AI_VOICE_SUBPAGES.flatMap(({ id, slug }) => [[id, id], [slug, id]]),
  ['ai-agents', 'agents'],
  ['testcall', 'test_call'],
  ['incoming_settings', 'settings'],
  ['livecalls', 'live_calls'],
  ['callhistory', 'call_history'],
  ['history', 'call_history'],
  ['usage', 'usage_cost'],
]);

function resolveAiVoiceRoute(pathname, searchParams, subpages) {
  const [moduleId, segment] = String(pathname || '').replace(/^\/+|\/+$/g, '').toLowerCase().split('/');
  if (moduleId !== 'aicallcenter') return null;
  const requested = segment || (searchParams?.get('tab') || searchParams?.get('subtab') || '').trim().toLowerCase();
  const requestedId = AI_VOICE_SUBPAGE_ALIASES.get(requested) || 'dashboard';
  const tabId = subpages.find(({ id }) => id === requestedId)?.id ?? subpages[0]?.id;
  return { tabId, campaignId: tabId === 'campaigns' ? searchParams?.get('id') || null : null };
}

export const MODULE_DISPLAY_NAMES = {
  home: 'Home Workspace',
  dashboard: 'Analytics Dashboard',
  leads: 'Leads & Sales Database',
  channel_ops: 'Daily Order Follow-up',
  registration: 'New Lead Registration',
  report: 'Lead Registered Report',
  orders: 'Order Management',
  mrp: 'MRP System',
  mrp_against: 'MRP Against',
  finance_gst: 'Billing & GST Book',
  'finance-gst': 'Billing & GST Book',
  payroll: 'Payroll & Salary',
  compliance_assets: 'Compliance & Assets',
  'compliance-assets': 'Compliance & Assets',
  recruiter: 'Recruiter System',
  joining: 'Joining Process',
  attendance: 'Smart Attendance Station',
  checklist: 'Smart Checklist Management',
  delegation: 'Delegation Task Management',
  task_planner: 'Smart Task Planner & Daily Scheduler',
  party: 'Party Master Directory',
  location_master: 'Location Management',
  location_territory: 'Location Management',
  'location-master': 'Location Management',
  sales_target_locations: 'Sales Target & Locations',
  'sales-target-locations': 'Sales Target & Locations',
  callcenter: 'Softphone & Call Center',
  calladmin: 'Call Admin Dashboard',
  aicallcenter: 'AI Voice Call Center',
  ai: 'AI Assistant',
  aiadmin: 'AI Admin Panel',
  aiknowledgebase: 'AI Knowledge Base',
  whatsapp_official: 'Official WhatsApp Center',
  whatsapp_unofficial: 'Unofficial WhatsApp Center',
  team: 'Team Management',
  workplace: 'Workflow Builder',
  public_users: 'Public User Management',
  settings: 'System Settings',
  system_offline_rules: 'Offline Rule Settings'
};

const SWAN_COMPANIES = ['nsmlr', 'nstlp', 'nstl', 'new swan group', 'swan agro', 'nse-1', 'nse-2', 'nse-6', 'nscpl', 'nsacpl'];

function sameAlertItems(current, incoming) {
  return current.length === incoming.length && current.every((item, index) => {
    const next = incoming[index];
    const keys = Object.keys(item);
    return keys.length === Object.keys(next).length && keys.every(key => item[key] === next[key]);
  });
}

export default function CRMContainer({ 
  initialLeads, 
  userRole, 
  canImportExport, 
  canRead = true, 
  canWrite = true, 
  moduleAccess: initialModuleAccess = {}, 
  userId, 
  userEmail: initialUserEmail = '',
  userCompany, 
  userName, 
  initialAvatar = null,
  isImpersonating = false,
  impersonatorAdmin = null,
  impersonatedUser = null,
  initialRoute = '',
  initialSearchParams = null,
  initialTheme = 'default',
  initialThemePreferences = null,
  initialSidebarCollapsed = false,
  initialExpandedCategories = null,
  tenantId = null,
  tenantEntitlements = null,
  tenantSubscription = null
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const pathname = usePathname();
  const supabase = createClient();

  const [isThemePreview] = useState(() => {
    if (initialSearchParams?.[THEME_PREVIEW_QUERY_PARAM] === '1') return true;
    if (typeof window !== 'undefined') {
      try {
        return new URLSearchParams(window.location.search).get(THEME_PREVIEW_QUERY_PARAM) === '1';
      } catch (_e) {}
    }
    return false;
  });
  
  const [moduleAccess, setModuleAccess] = useState(initialModuleAccess);
  const [userEmail, setUserEmail] = useState(initialUserEmail);

  useEffect(() => {
    setModuleAccess(initialModuleAccess);
  }, [initialModuleAccess]);

  useEffect(() => {
    if (initialUserEmail) {
      setUserEmail(initialUserEmail);
    }
  }, [initialUserEmail]);

  // Real-time Permission Synchronizer: Automatically updates permissions without refreshing
  useEffect(() => {
    if (!userId) return;

    // 1. Broadcast channel listener (instant cross-session notification)
    const broadcastChannel = supabase
      .channel('crm_realtime_permission_sync')
      .on('broadcast', { event: 'permission_updated' }, (message) => {
        if (message?.payload?.userId === userId) {
          setModuleAccess(message.payload.moduleAccess || {});
        }
      })
      .subscribe();

    // 2. Postgres changes fallback on user_roles (filters inside callback to prevent Realtime P0001 column filter error)
    const roleChannel = supabase
      .channel(`user_role_realtime_${userId}`)
      .on('postgres_changes', { 
        event: 'UPDATE', 
        schema: 'public', 
        table: 'user_roles' 
      }, (payload) => {
        if (payload?.new && (payload.new.user_id === userId || payload.new.id === userId) && payload.new.module_access) {
          setModuleAccess(payload.new.module_access);
        }
      })
      .subscribe();

    return () => {
      supabase.removeChannel(broadcastChannel);
      supabase.removeChannel(roleChannel);
    };
  }, [userId, supabase]);

  const isAdmin = userRole === 'admin' || userRole === 'Admin';
  const emailLower = (userEmail || '').toLowerCase().trim();
  const isMasterAdmin = !isImpersonating && (
    emailLower === 'supujacreations@gmail.com' ||
    (typeof userRole === 'string' && userRole.toLowerCase() === 'masteradmin') ||
    moduleAccess?.is_master_admin === true
  );
  const isSwanWorkspace = useMemo(() => {
    return !userCompany || SWAN_COMPANIES.includes(String(userCompany).toLowerCase().trim()) || (userEmail && userEmail.toLowerCase().endsWith('@newswangroup.com'));
  }, [userCompany, userEmail]);

  const [liveTenantBranches, setLiveTenantBranches] = useState([]);

  const loadLiveTenantBranches = useCallback(async () => {
    try {
      const res = await getTenantBranches(userCompany || 'New Swan Group');
      if (res?.success && Array.isArray(res.branches)) {
        setLiveTenantBranches(res.branches.filter(b => b.is_active !== false));
      }
    } catch (e) {
      console.warn('Failed to load live tenant branches in CRMContainer:', e);
    }
  }, [userCompany]);

  useEffect(() => {
    loadLiveTenantBranches();
    const handleBranchesUpdated = () => {
      loadLiveTenantBranches();
    };
    window.addEventListener('tenant_branches_updated', handleBranchesUpdated);
    return () => window.removeEventListener('tenant_branches_updated', handleBranchesUpdated);
  }, [loadLiveTenantBranches]);

  const userBranchAccess = useMemo(() => getUserBranchAccess({
    moduleAccess,
    userCompany,
    userBranchName: moduleAccess?.branch_name || '',
    userRole,
    isMasterAdmin,
    isSwanWorkspace,
    dynamicBranches: liveTenantBranches
  }), [moduleAccess, userCompany, userRole, isMasterAdmin, isSwanWorkspace, liveTenantBranches]);
  const branchScopeKey = JSON.stringify({
    scope: userBranchAccess.scope,
    allowed: userBranchAccess.allowedCompanies
  });
  const effectiveTenantEntitlements = tenantEntitlements || moduleAccess?._tenantEntitlements || null;
  const effectiveTenantId = tenantId || moduleAccess?._tenantId || null;
  const isCallingEntitled = isFeatureEntitled('callcenter', effectiveTenantEntitlements, effectiveTenantId);
  const canOpenCallContacts = isCallingEntitled && isTabPermitted('call_contacts', moduleAccess, userRole, effectiveTenantEntitlements, effectiveTenantId, userEmail);

  const hasLeadsAccess = isAdmin || 
    !!(moduleAccess?.['leads']?.view || 
      moduleAccess?.['callcenter']?.view || 
      moduleAccess?.['analytics']?.view ||
      moduleAccess?.['calladmin']?.view ||
      moduleAccess?.['aicallcenter']?.view);

  // State variables
  const [dashboardSubTab, setDashboardSubTab] = useState(() => {
    const raw = (initialRoute || pathname || '');
    let cleanPath = (typeof raw === 'string' ? raw : '').replace(/^\/+|\/+$/g, '').toLowerCase();
    if (cleanPath === 'pipeline' || cleanPath === 'leads-data') cleanPath = 'lead-data';
    let queryTab = (searchParams?.get('tab') || searchParams?.get('subtab') || initialSearchParams?.tab || initialSearchParams?.subtab || '').toLowerCase();
    if (queryTab === 'pipeline' || queryTab === 'leads-data') queryTab = 'lead-data';
    if (['scorecard', 'overview', 'lead-data'].includes(cleanPath)) return cleanPath;
    if (cleanPath && cleanPath.startsWith('dashboard/')) {
      let sub = cleanPath.split('/')[1] || 'overview';
      if (sub === 'pipeline' || sub === 'leads-data') sub = 'lead-data';
      return sub;
    }
    if (queryTab && ['overview', 'scorecard', 'delegation', 'checklist', 'attendance', 'recruiter', 'lead-data'].includes(queryTab)) return queryTab;
    return 'overview';
  });

  const [activeTab, setActiveTab] = useState(() => {
    const raw = (initialRoute || pathname || '');
    let path = (typeof raw === 'string' ? raw : '').replace(/^\/+|\/+$/g, '').toLowerCase();
    if (!path) {
      path = (searchParams?.get('tab') || initialSearchParams?.tab || '').toLowerCase();
    }
    
    // Position #1: Root default or /home
    if (!path || path === 'home') {
      return 'home';
    }
    
    // Check if path is a dashboard subtab or alias
    if (path === 'registration' || path.startsWith('registration/')) return 'registration';
    if (['scorecard', 'overview', 'pipeline', 'lead-data', 'leads-data'].includes(path) || (path && path.startsWith('dashboard/')) || path === 'dashboard') {
      const isAdmin = userRole === 'admin' || userRole === 'Admin' || (typeof userRole === 'string' && userRole.toLowerCase() === 'masteradmin');
      const hasAnalyticsAccess = isAdmin || moduleAccess?.['analytics']?.view === true;
      if (hasAnalyticsAccess) {
        return 'dashboard';
      }
      // If user does not have analytics access, redirect to first allowed module
      if (moduleAccess?.['callcenter']?.view === true) return 'callcenter';
      if (moduleAccess?.['leads']?.view === true) return 'leads';
      if (moduleAccess?.['attendance']?.view !== false) return 'attendance';
      if (moduleAccess?.['checklist']?.view !== false) return 'checklist';
      if (moduleAccess?.['delegation']?.view !== false) return 'delegation';
      const firstAllowed = Object.keys(moduleAccess || {}).find(k => moduleAccess[k]?.view === true);
      return firstAllowed || 'leads';
    }
    if (['sessions', 'shift-monitoring', 'shift-analytics', 'breakdown', 'branches', 'branch', 'headoffice', 'head-office'].includes(path) || path === 'settings' || (path && path.startsWith('settings/'))) {
      return 'settings';
    }
    if (path === 'location-master' || path === 'location_territory') {
      return 'location_master';
    }
    if (path === 'sales-target-locations' || path === 'sales_target_locations') {
      return 'sales_target_locations';
    }
    if (path === 'finance-gst' || path === 'finance_gst' || (path && (path.startsWith('finance_gst/') || path.startsWith('finance-gst/')))) {
      return 'finance_gst';
    }
    if (path === 'payroll' || (path && path.startsWith('payroll/'))) {
      return 'payroll';
    }
    if (path === 'compliance-assets' || path === 'compliance_assets' || (path && (path.startsWith('compliance_assets/') || path.startsWith('compliance-assets/')))) {
      return 'compliance_assets';
    }
    if (path === 'aiadmin' || path.startsWith('aiadmin/')) {
      return 'aiadmin';
    }
    if (path === 'aicallcenter' || path.startsWith('aicallcenter/')) {
      return 'aicallcenter';
    }
    if (path === 'calladmin' || path === 'call-admin' || (path && (path.startsWith('calladmin/') || path.startsWith('call-admin/')))) {
      return 'calladmin';
    }
    if (path === 'party' || (path && path.startsWith('party/'))) {
      return 'party';
    }
    if (path === 'channel_ops' || path === 'channel-operations' || (path && (path.startsWith('channel-operations/') || path.startsWith('channel_ops/')))) {
      return 'channel_ops';
    }
    if (path === 'field_force' || path === 'field-force' || (path && (path.startsWith('field_force/') || path.startsWith('field-force/')))) {
      return 'field_force';
    }
    if (['email', 'email-config', 'email_config', 'email-campaigns', 'email_campaigns'].includes(path) || (path && (path.startsWith('email-config') || path.startsWith('email_config') || path.startsWith('email/')))) {
      return 'email_config';
    }
    if (['saas-master', 'saas_master', 'saasmaster', 'saas-studio', 'saas_studio', 'saasstudio'].includes(path) || (path && (path.startsWith('saas-master') || path.startsWith('saas_master') || path.startsWith('saas-studio') || path.startsWith('saas_studio')))) {
      return isMasterAdmin ? 'saas_master' : 'dashboard';
    }
    if (['config-master', 'config_master', 'configmaster', 'admin-message-config', 'admin_message_config', 'system-health', 'system_health'].includes(path) || (path && (path.startsWith('config-master') || path.startsWith('config_master') || path.startsWith('system-health') || path.startsWith('system_health')))) {
      return isMasterAdmin ? 'config_master' : 'dashboard';
    }
    if (isMasterAdmin && (path === 'offline_rule' || path === 'offline-rule' || path === 'public_users' || path === 'public-users')) {
      return 'config_master';
    }

    if (!path) {
      const isAdmin = userRole === 'admin' || userRole === 'Admin' || (typeof userRole === 'string' && userRole.toLowerCase() === 'masteradmin');
      if (isAdmin || moduleAccess?.['analytics']?.view === true) path = 'dashboard';
      else if (moduleAccess?.['callcenter']?.view === true) path = 'callcenter';
      else if (moduleAccess?.['leads']?.view === true) path = 'leads';
      else if (moduleAccess?.['attendance']?.view !== false) path = 'attendance';
      else if (moduleAccess?.['checklist']?.view !== false) path = 'checklist';
      else if (moduleAccess?.['delegation']?.view !== false) path = 'delegation';
      else if (moduleAccess?.['new_swan_ai']?.view === true) path = 'ai';
      else if (moduleAccess?.['aiadmin']?.view === true) path = 'aiadmin';
      else if (moduleAccess?.['aiknowledgebase']?.view === true) path = 'aiknowledgebase';
      else if (moduleAccess?.['calladmin']?.view === true) path = 'calladmin';
      else if (moduleAccess?.['aicallcenter']?.view === true) path = 'aicallcenter';
      else {
        // Fallback to first available module access
        const firstAllowed = Object.keys(moduleAccess || {}).find(k => moduleAccess[k]?.view);
        if (firstAllowed) path = firstAllowed;
        else path = 'leads';
      }
    }
    return path;
  });
  const [isMounted, setIsMounted] = useState(false);
  const [pendingMinimizedLead, setPendingMinimizedLead] = useState(null);
  const [initialLeadStage] = useState(() => {
    const stageParam = typeof initialSearchParams !== 'undefined' ? initialSearchParams?.stage : null;
    if (stageParam === 'all') return null;
    if (stageParam) return stageParam;
    return null;
  });
  const stagePreviewStateRef = useRef(null);
  const safeInitialLeads = Array.isArray(initialLeads) ? initialLeads : [];
  const [leads, setLeads] = useState(safeInitialLeads);
  const leadsRef = useRef(leads);
  leadsRef.current = leads;
  const deepLinkContextRef = useRef({});
  deepLinkContextRef.current = { moduleAccess, userRole, isAdmin };
  const [rawLeads, setRawLeads] = useState(safeInitialLeads);
  const rawLeadsRef = useRef(safeInitialLeads);
  const [loadingLeads, setLoadingLeads] = useState(safeInitialLeads.length === 0);

  // Ensure browser address bar displays /home when landing on root or home tab
  useEffect(() => {
    if (typeof window !== 'undefined' && activeTab === 'home') {
      const path = window.location.pathname.replace(/^\/+|\/+$/g, '').toLowerCase();
      if (!path) {
        window.history.replaceState(null, '', '/home');
      }
    }
  }, [activeTab]);

  // Publish the hydration gate in the layout commit so cached rows do not
  // wait for passive/background startup work.
  React.useLayoutEffect(() => {
    let active = true;
    setIsMounted(true);
    markLeadStartupTiming('app-mounted', { pathname: window.location.pathname });
    setLeadCacheScope(userId);
    let effectiveStage = initialLeadStage;
    const hasExplicitStage = typeof initialSearchParams !== 'undefined' && Boolean(initialSearchParams?.stage);
    if (!hasExplicitStage && typeof window !== 'undefined') {
      try {
        const saved = localStorage.getItem('crmActiveStage');
        if (saved && saved !== 'all') {
          effectiveStage = saved;
          if (typeof setLeadsFilterStage === 'function') setLeadsFilterStage(saved);
        }
      } catch (_e) {}
    }
    if (typeof pruneStaleLeadSnapshotsFromLocalStorage === 'function') {
      try { pruneStaleLeadSnapshotsFromLocalStorage(userId, effectiveStage); } catch (_e) {}
    }
    const fast = getFastLeadsSnapshot(userId, { userCompany, userRole, stageKey: effectiveStage, displayFields: true });
    if (Array.isArray(fast) && fast.length > 0) {
      setRawLeads(fast);
      setLeads(fast);
      rawLeadsRef.current = fast;
      setLoadingLeads(false);
      markLeadStartupTiming('preview-restored', { source: 'web-storage', count: fast.length });
    } else {
      getLocalLeadsPreview(userCompany, userRole, effectiveStage, { displayFields: true }).then(preview => {
        if (!active || rawLeadsRef.current?.length > 0) return;
        let rows = preview;
        if (rows.length === 0 && window.navigator?.onLine === false) {
          // Keep old cached rows accessible offline while the canonical cache is read.
          rows = getFastLeadsSnapshot(userId, { userCompany, userRole, stageKey: effectiveStage })
            .map(lead => ({ ...lead, __legacyLeadPreview: true }));
        }
        if (rows.length === 0) return;
        setRawLeads(rows);
        setLeads(rows);
        rawLeadsRef.current = rows;
        setLoadingLeads(false);
        if (preview.length > 0) {
          saveFastLeadsSnapshot(preview, userId, { userCompany, userRole, stageKey: effectiveStage, displayFields: true });
        }
        markLeadStartupTiming('preview-restored', { source: preview.length ? 'indexeddb' : 'legacy-web-storage', count: rows.length });
      }).catch(() => {});
    }
    return () => { active = false; };
  }, [userId, userCompany, userRole, initialLeadStage]);
  const [teamMembers, setTeamMembers] = useState([]);
  const leadPreviewRoster = useRef(null);
  const leadPreviewRosterScope = JSON.stringify([userId, effectiveTenantId, userCompany]);
  const reportingLeadTeam = useMemo(() => getReportingTeam(teamMembers, {
    user_id: userId, email: userEmail, emp_name: userName
  }), [teamMembers, userId, userEmail, userName]);
  const reportingLeadAssignees = useMemo(() => getLeadAssignees(reportingLeadTeam, {
    user_id: userId, emp_name: userName
  }), [reportingLeadTeam, userId, userName]);
  const leadAssigneeScopeKey = JSON.stringify(reportingLeadAssignees);
  const leadAssigneeScope = useMemo(() => new Set(JSON.parse(leadAssigneeScopeKey)), [leadAssigneeScopeKey]);
  const [adminCompanyFilter, setAdminCompanyFilter] = useState(() => {
    if (!isSwanWorkspace && !userBranchAccess.isMultiBranch && userCompany) {
      return userCompany;
    }
    return 'All';
  });

  useEffect(() => {
    if (!isSwanWorkspace && !userBranchAccess.isMultiBranch && userCompany && adminCompanyFilter !== userCompany) {
      setAdminCompanyFilter(userCompany);
      return;
    }
    if (!userBranchAccess.isAllBranches && userBranchAccess.isMultiBranch && adminCompanyFilter !== 'All') {
      if (!matchesCompanyToken(adminCompanyFilter, userBranchAccess.allowedCompanies)) {
        setAdminCompanyFilter('All');
      }
    }
  }, [userCompany, adminCompanyFilter, isSwanWorkspace, userBranchAccess]);

  // Dynamic Recruiter Pipeline Stages
  const [recruiterPipelineStages, setRecruiterPipelineStages] = useState(null);

  const loadRecruiterStages = useCallback(async () => {
    try {
      const activeBranch = (!adminCompanyFilter || adminCompanyFilter === 'All') ? 'All Branches' : adminCompanyFilter;
      const tenantParam = (effectiveTenantId === '00000000-0000-0000-0000-000000000001' || !effectiveTenantId)
        ? (userCompany || 'New Swan Group')
        : effectiveTenantId;
      const res = await getRecruiterPipelineConfig(tenantParam, activeBranch);
      if (res?.success && Array.isArray(res.config?.stages)) {
        setRecruiterPipelineStages(res.config.stages);
      }
    } catch (e) {
      console.warn('Failed to load recruiter pipeline config in CRMContainer:', e);
    }
  }, [effectiveTenantId, userCompany, adminCompanyFilter]);

  useEffect(() => {
    loadRecruiterStages();
    const handleRecruiterConfigUpdated = (e) => {
      if (e?.detail?.config?.stages && Array.isArray(e.detail.config.stages)) {
        setRecruiterPipelineStages(e.detail.config.stages);
      } else {
        loadRecruiterStages();
      }
    };
    window.addEventListener('crm_recruiter_config_updated', handleRecruiterConfigUpdated);
    return () => window.removeEventListener('crm_recruiter_config_updated', handleRecruiterConfigUpdated);
  }, [loadRecruiterStages]);
  const [messageMenuExpanded, setMessageMenuExpanded] = useState(false);
  const [waOfficialMenuExpanded, setWaOfficialMenuExpanded] = useState(false);
  const [emailConfigMenuExpanded, setEmailConfigMenuExpanded] = useState(false);
  const [aiMenuExpanded, setAiMenuExpanded] = useState(false);
  const resolveAttendanceSubTab = (rawSub) => {
    if (!rawSub) return 'my_attendance';
    const clean = String(rawSub).toLowerCase().trim().replace(/^\/+|\/+$/g, '');
    if (['my_attendance', 'daily_punch', 'daily-punch', 'punch', 'station'].includes(clean)) return 'my_attendance';
    if (['monthly_logs', 'monthly-logs', 'monthly', 'my_monthly'].includes(clean)) return 'monthly_logs';
    if (['regularization', 'missing_punch', 'missing-punch', 'regularize'].includes(clean)) return 'regularization';
    if (['my_leaves', 'my-leaves', 'leaves', 'leave'].includes(clean)) return 'my_leaves';
    if (['hod_approvals', 'hod-approvals', 'approvals', 'approval'].includes(clean)) return 'hod_approvals';
    if (['team_report', 'team-report', 'team', 'reports', 'report', 'matrix', 'timesheet'].includes(clean)) return 'team_report';
    if (['shift_rules', 'shift-rules', 'shifts', 'shift'].includes(clean)) return 'shift_rules';
    if (['leave_policy', 'leave-policy', 'policy'].includes(clean)) return 'leave_policy';
    if (['geofencing', 'geofence', 'office_geofence', 'office-geofencing'].includes(clean)) return 'geofencing';
    return clean;
  };

  const [attendanceMenuExpanded, setAttendanceMenuExpanded] = useState(false);
  const [attendanceSubTab, setAttendanceSubTab] = useState(() => {
    const raw = (initialRoute || pathname || '');
    let cleanPath = (typeof raw === 'string' ? raw : '').replace(/^\/+|\/+$/g, '').toLowerCase();
    let queryTab = (searchParams?.get('tab') || searchParams?.get('subtab') || initialSearchParams?.tab || initialSearchParams?.subtab || '').toLowerCase();
    if (typeof window !== 'undefined' && !queryTab) {
      try {
        const urlParams = new URLSearchParams(window.location.search);
        queryTab = (urlParams.get('tab') || urlParams.get('subtab') || '').toLowerCase();
      } catch (_) {}
    }
    if (cleanPath && cleanPath.startsWith('attendance/')) {
      const sub = cleanPath.split('/')[1];
      if (sub) return resolveAttendanceSubTab(sub);
    }
    if (queryTab) {
      return resolveAttendanceSubTab(queryTab);
    }
    return 'my_attendance';
  });
  const [analyticsMenuExpanded, setAnalyticsMenuExpanded] = useState(false);
  const [checklistMenuExpanded, setChecklistMenuExpanded] = useState(false);
  const [checklistSubTab, setChecklistSubTab] = useState('dashboard');
  const [delegationMenuExpanded, setDelegationMenuExpanded] = useState(false);
  const [delegationSubTab, setDelegationSubTab] = useState('dashboard');
  const [taskPlannerMenuExpanded, setTaskPlannerMenuExpanded] = useState(false);
  const [taskPlannerSubTab, setTaskPlannerSubTab] = useState('day');
  const resolveFieldForceSubTab = (rawSub) => {
    if (!rawSub) return 'mobile_dashboard';
    const clean = String(rawSub).toLowerCase().trim().replace(/^\/+|\/+$/g, '');
    if (['task_manager', 'task-manager', 'tasks', 'task'].includes(clean)) return 'task_manager';
    if (['form_studio', 'form-studio', 'forms', 'form', 'custom_forms', 'custom-form-studio'].includes(clean)) return 'form_studio';
    if (['live_radar', 'live-radar', 'radar', 'live_gps', 'live-gps', 'playback', 'live_tracking', 'route', 'cluster_radar', 'all_india_radar', 'vouchers', 'conveyance_vouchers', 'tada', '360_playback'].includes(clean)) return 'live_radar';
    if (['device_health', 'device-health', 'app_health', 'app-health', 'health', 'permissions'].includes(clean)) return 'device_health';
    return 'mobile_dashboard';
  };

  const [fieldForceMenuExpanded, setFieldForceMenuExpanded] = useState(false);
  const [fieldForceSubTab, setFieldForceSubTab] = useState(() => {
    const raw = (initialRoute || pathname || '');
    let cleanPath = (typeof raw === 'string' ? raw : '').replace(/^\/+|\/+$/g, '').toLowerCase();
    let queryTab = (searchParams?.get('tab') || searchParams?.get('subtab') || initialSearchParams?.tab || initialSearchParams?.subtab || '').toLowerCase();
    if (cleanPath && (cleanPath.startsWith('field_force/') || cleanPath.startsWith('field-force/'))) {
      const sub = cleanPath.split('/')[1];
      return resolveFieldForceSubTab(sub);
    }
    if (queryTab && ['mobile_dashboard', 'task_manager', 'form_studio', 'live_radar', 'device_health', 'device-health', 'app_health', 'app-health', 'health', 'permissions', 'app', 'tasks', 'forms', 'radar', 'live_tracking', 'playback', '360_playback', 'route', 'cluster_radar', 'all_india_radar', 'vouchers', 'conveyance_vouchers', 'tada'].includes(queryTab)) {
      return resolveFieldForceSubTab(queryTab);
    }
    return 'mobile_dashboard';
  });
  const handleFieldForceSubTabChange = (tab) => {
    const canonical = resolveFieldForceSubTab(tab);
    setFieldForceSubTab(canonical);
    if (activeTab !== 'field_force') {
      setActiveTab('field_force');
    }
    let newPath = `/field_force?tab=${canonical}`;
    if (canonical === 'live_radar' && typeof window !== 'undefined') {
      try {
        const currentUrl = new URL(window.location.href);
        const existingView = currentUrl.searchParams.get('view') || currentUrl.searchParams.get('subtab');
        if (existingView && !['mobile_dashboard', 'task_manager', 'form_studio', 'device_health', 'live_radar'].includes(existingView)) {
          newPath = `/field_force?tab=${canonical}&view=${existingView}`;
        }
      } catch {}
    }
    window.history.pushState(null, '', newPath);
    if (window.innerWidth <= 768) {
      setIsSidebarOpen(false);
    }
  };
  const [workflowMenuExpanded, setWorkflowMenuExpanded] = useState(false);
  const [workflowSubTab, setWorkflowSubTab] = useState(() => {
    const raw = (initialRoute || pathname || '');
    let cleanPath = (typeof raw === 'string' ? raw : '').replace(/^\/+|\/+$/g, '').toLowerCase();
    let queryTab = (searchParams?.get('tab') || searchParams?.get('subtab') || initialSearchParams?.tab || initialSearchParams?.subtab || '').toLowerCase();
    if (cleanPath && (cleanPath.startsWith('workflow/') || cleanPath.startsWith('workplace/'))) {
      const sub = cleanPath.split('/')[1];
      if (['active', 'tracker', 'trash'].includes(sub)) return sub;
    }
    if (queryTab && ['active', 'tracker', 'trash'].includes(queryTab)) {
      return queryTab;
    }
    return 'active';
  });
  const [callAdminMenuExpanded, setCallAdminMenuExpanded] = useState(false);
  const [callCenterMenuExpanded, setCallCenterMenuExpanded] = useState(false);
  const [aiVoiceMenuExpanded, setAiVoiceMenuExpanded] = useState(false);
  const [callAdminSubTab, setCallAdminSubTab] = useState(() => {
    const raw = (initialRoute || pathname || '');
    let cleanPath = (typeof raw === 'string' ? raw : '').replace(/^\/+|\/+$/g, '').toLowerCase();
    let queryTab = (searchParams?.get('tab') || searchParams?.get('subtab') || initialSearchParams?.tab || initialSearchParams?.subtab || '').toLowerCase();
    if (cleanPath && (cleanPath.startsWith('calladmin/') || cleanPath.startsWith('call-admin/'))) {
      const sub = cleanPath.split('/')[1];
      if (sub) return sub;
    }
    if (queryTab && ['agents', 'endpoints', 'telephony', 'calllogs', 'monitor', 'settings'].includes(queryTab)) {
      return queryTab;
    }
    return 'agents';
  });
  const [financeGstMenuExpanded, setFinanceGstMenuExpanded] = useState(() => {
    const raw = (initialRoute || pathname || '');
    const cleanPath = (typeof raw === 'string' ? raw : '').replace(/^\/+|\/+$/g, '').toLowerCase();
    return cleanPath === 'finance_gst' || cleanPath === 'finance-gst' || cleanPath.startsWith('finance_gst/') || cleanPath.startsWith('finance-gst/');
  });
  const [financeGstSubTab, setFinanceGstSubTab] = useState(() => {
    const raw = (initialRoute || pathname || '');
    const cleanPath = (typeof raw === 'string' ? raw : '').replace(/^\/+|\/+$/g, '').toLowerCase();
    const queryTab = (searchParams?.get('tab') || searchParams?.get('subtab') || initialSearchParams?.tab || initialSearchParams?.subtab || '').toLowerCase();
    if (cleanPath.startsWith('finance_gst/') || cleanPath.startsWith('finance-gst/')) {
      const sub = cleanPath.split('/')[1];
      if (sub && FINANCE_GST_SUBTAB_TITLES[sub]) return sub;
    }
    if (queryTab && FINANCE_GST_SUBTAB_TITLES[queryTab]) return queryTab;
    return 'dashboard';
  });
  const [payrollMenuExpanded, setPayrollMenuExpanded] = useState(() => {
    const raw = (initialRoute || pathname || '');
    const cleanPath = (typeof raw === 'string' ? raw : '').replace(/^\/+|\/+$/g, '').toLowerCase();
    return cleanPath === 'payroll' || cleanPath.startsWith('payroll/');
  });
  const [payrollSubTab, setPayrollSubTab] = useState(() => {
    const raw = (initialRoute || pathname || '');
    const cleanPath = (typeof raw === 'string' ? raw : '').replace(/^\/+|\/+$/g, '').toLowerCase();
    const queryTab = (searchParams?.get('tab') || searchParams?.get('subtab') || initialSearchParams?.tab || initialSearchParams?.subtab || '').toLowerCase();
    if (cleanPath.startsWith('payroll/')) {
      const sub = cleanPath.split('/')[1];
      if (sub && PAYROLL_SUBTAB_TITLES[sub]) return sub;
    }
    if (queryTab && PAYROLL_SUBTAB_TITLES[queryTab]) return queryTab;
    return 'dashboard';
  });
  const [complianceAssetsMenuExpanded, setComplianceAssetsMenuExpanded] = useState(() => {
    const raw = (initialRoute || pathname || '');
    const cleanPath = (typeof raw === 'string' ? raw : '').replace(/^\/+|\/+$/g, '').toLowerCase();
    return cleanPath === 'compliance_assets' || cleanPath === 'compliance-assets' || cleanPath.startsWith('compliance_assets/') || cleanPath.startsWith('compliance-assets/');
  });
  const [complianceAssetsSubTab, setComplianceAssetsSubTab] = useState(() => {
    const raw = (initialRoute || pathname || '');
    const cleanPath = (typeof raw === 'string' ? raw : '').replace(/^\/+|\/+$/g, '').toLowerCase();
    const queryTab = (searchParams?.get('tab') || searchParams?.get('subtab') || initialSearchParams?.tab || initialSearchParams?.subtab || '').toLowerCase();
    if (cleanPath.startsWith('compliance_assets/') || cleanPath.startsWith('compliance-assets/')) {
      const sub = cleanPath.split('/')[1];
      if (sub && COMPLIANCE_ASSETS_SUBTAB_TITLES[sub]) return sub;
    }
    if (queryTab && COMPLIANCE_ASSETS_SUBTAB_TITLES[queryTab]) return queryTab;
    return 'dashboard';
  });
  const [partyMenuExpanded, setPartyMenuExpanded] = useState(() => {
    const raw = (initialRoute || pathname || '');
    let cleanPath = (typeof raw === 'string' ? raw : '').replace(/^\/+|\/+$/g, '').toLowerCase();
    return cleanPath === 'party' || (cleanPath && cleanPath.startsWith('party/'));
  });
  const [partyPendingCount, setPartyPendingCount] = useState(0);
  const [partySubTab, setPartySubTab] = useState(() => {
    const raw = (initialRoute || pathname || '');
    let cleanPath = (typeof raw === 'string' ? raw : '').replace(/^\/+|\/+$/g, '').toLowerCase();
    let queryTab = (searchParams?.get('tab') || searchParams?.get('subtab') || searchParams?.get('step') || initialSearchParams?.tab || initialSearchParams?.subtab || initialSearchParams?.step || '').toLowerCase();
    if (cleanPath && cleanPath.startsWith('party/')) {
      let sub = cleanPath.split('/')[1];
      if (sub === 'r03' || sub === 'party-master-report') sub = 'report';
      if (sub) return sub;
    }
    if (queryTab === 'r03' || queryTab === 'party-master-report') queryTab = 'report';
    if (queryTab) return queryTab;
    return 'dashboard';
  });
  const [channelOpsMenuExpanded, setChannelOpsMenuExpanded] = useState(() => {
    const raw = (initialRoute || pathname || '');
    let cleanPath = (typeof raw === 'string' ? raw : '').replace(/^\/+|\/+$/g, '').toLowerCase();
    return cleanPath === 'channel-operations' || cleanPath === 'channel_ops' || (cleanPath && (cleanPath.startsWith('channel-operations/') || cleanPath.startsWith('channel_ops/')));
  });
  const [channelOpsSubTab, setChannelOpsSubTab] = useState(() => {
    const raw = (initialRoute || pathname || '');
    let cleanPath = (typeof raw === 'string' ? raw : '').replace(/^\/+|\/+$/g, '').toLowerCase();
    let queryTab = (searchParams?.get('tab') || searchParams?.get('subtab') || searchParams?.get('step') || initialSearchParams?.tab || initialSearchParams?.subtab || initialSearchParams?.step || '').toLowerCase();
    if (cleanPath && (cleanPath.startsWith('channel-operations/') || cleanPath.startsWith('channel_ops/'))) {
      let sub = cleanPath.split('/')[1];
      if (sub) return sub;
    }
    if (queryTab && ['frequency_rules', 'order_followup', 'order_pipeline', 'order_feedback', 'monthly_feedback', 'complaints', 'end_customers'].includes(queryTab)) return queryTab;
    return 'frequency_rules';
  });
  const [registrationMenuExpanded, setRegistrationMenuExpanded] = useState(() => {
    const raw = (initialRoute || pathname || '');
    let cleanPath = (typeof raw === 'string' ? raw : '').replace(/^\/+|\/+$/g, '').toLowerCase();
    return cleanPath === 'registration' || cleanPath.startsWith('registration/') || cleanPath === 'report';
  });
  const [complaintMenuExpanded, setComplaintMenuExpanded] = useState(() => {
    const raw = (initialRoute || pathname || '');
    let cleanPath = (typeof raw === 'string' ? raw : '').replace(/^\/+|\/+$/g, '').toLowerCase();
    let queryTab = (searchParams?.get('tab') || searchParams?.get('subtab') || '').toLowerCase();
    return cleanPath.includes('complaint') || queryTab === 'complaints';
  });
  const [orderPipelineMenuExpanded, setOrderPipelineMenuExpanded] = useState(false);
  const [orderPipelineStage, setOrderPipelineStage] = useState('ALL');
  const [complaintStageFilter, setComplaintStageFilter] = useState('ALL');
  const [saasMenuExpanded, setSaasMenuExpanded] = useState(() => {
    const raw = (initialRoute || pathname || '');
    let cleanPath = (typeof raw === 'string' ? raw : '').replace(/^\/+|\/+$/g, '').toLowerCase();
    return cleanPath.startsWith('saas-master') || cleanPath.startsWith('saas_master') || cleanPath.startsWith('saas-studio') || cleanPath.startsWith('saas_studio');
  });
  const [saasSubTab, setSaasSubTab] = useState(() => {
    const raw = (initialRoute || pathname || '');
    let cleanPath = (typeof raw === 'string' ? raw : '').replace(/^\/+|\/+$/g, '').toLowerCase();
    let queryTab = (searchParams?.get('tab') || searchParams?.get('subtab') || initialSearchParams?.tab || initialSearchParams?.subtab || '').toLowerCase();
    if (cleanPath && (cleanPath.startsWith('saas-master/') || cleanPath.startsWith('saas_master/') || cleanPath.startsWith('saas-studio/') || cleanPath.startsWith('saas_studio/'))) {
      const sub = cleanPath.split('/')[1];
      if (sub === 'workspaces' || sub === 'clients') return 'tenants';
      if (sub === 'invoices' || sub === 'ledger') return 'billing';
      if (sub === 'approvals') return 'requests';
      if (sub === 'radar' || sub === 'renewals') return 'trials';
      if (sub === 'usage' || sub === 'matrix') return 'analytics';
      if (['pricing', 'tenants', 'modules', 'telephony', 'billing', 'requests', 'trials', 'analytics'].includes(sub)) return sub;
    }
    if (queryTab && ['pricing', 'tenants', 'workspaces', 'modules', 'telephony', 'billing', 'invoices', 'requests', 'approvals', 'trials', 'renewals', 'analytics', 'usage', 'matrix'].includes(queryTab)) {
      if (queryTab === 'workspaces') return 'tenants';
      if (queryTab === 'invoices') return 'billing';
      if (queryTab === 'approvals') return 'requests';
      if (queryTab === 'radar' || queryTab === 'renewals') return 'trials';
      if (queryTab === 'usage' || queryTab === 'matrix') return 'analytics';
      return queryTab;
    }
    return 'pricing';
  });
  const [configMasterMenuExpanded, setConfigMasterMenuExpanded] = useState(() => {
    const raw = (initialRoute || pathname || '');
    let cleanPath = (typeof raw === 'string' ? raw : '').replace(/^\/+|\/+$/g, '').toLowerCase();
    return cleanPath.startsWith('config-master') || cleanPath.startsWith('config_master') || cleanPath.startsWith('system-health') || cleanPath.startsWith('system_health') || cleanPath === 'admin_message_config' || cleanPath === 'admin-message-config' || (isMasterAdmin && (cleanPath === 'offline_rule' || cleanPath === 'offline-rule' || cleanPath === 'public_users' || cleanPath === 'public-users'));
  });
  const [configMasterSubTab, setConfigMasterSubTab] = useState(() => {
    const raw = (initialRoute || pathname || '');
    let cleanPath = (typeof raw === 'string' ? raw : '').replace(/^\/+|\/+$/g, '').toLowerCase();
    let queryTab = (searchParams?.get('tab') || searchParams?.get('subtab') || initialSearchParams?.tab || initialSearchParams?.subtab || '').toLowerCase();
    if (cleanPath === 'admin_message_config' || cleanPath === 'admin-message-config') {
      return 'messages';
    }
    if (cleanPath === 'offline_rule' || cleanPath === 'offline-rule') {
      return 'offline_rule';
    }
    if (cleanPath === 'public_users' || cleanPath === 'public-users') {
      return 'public_users';
    }
    if (cleanPath === 'system-health' || cleanPath === 'system_health' || cleanPath.startsWith('system-health/') || cleanPath.startsWith('system_health/')) {
      return 'status';
    }
    if (cleanPath && (cleanPath.startsWith('config-master/') || cleanPath.startsWith('config_master/'))) {
      const sub = cleanPath.split('/')[1];
      if (sub === 'admin_messages' || sub === 'admin-messages' || sub === 'otps') return 'messages';
      if (sub === 'health' || sub === 'logs') return 'status';
      if (sub === 'offline-rule') return 'offline_rule';
      if (sub === 'public-users') return 'public_users';
      if (['messages', 'status', 'automation', 'tenant_integrations', 'navigation', 'offline_rule', 'public_users', 'notifications'].includes(sub)) return sub;
    }
    if (queryTab && ['messages', 'admin_messages', 'status', 'health', 'automation', 'tenant_integrations', 'navigation', 'offline_rule', 'offline-rule', 'public_users', 'public-users', 'notifications'].includes(queryTab)) {
      if (queryTab === 'admin_messages' || queryTab === 'admin-messages') return 'messages';
      if (queryTab === 'health') return 'status';
      if (queryTab === 'offline-rule') return 'offline_rule';
      if (queryTab === 'public-users') return 'public_users';
      return queryTab;
    }
    return 'messages';
  });
  const [configMasterHealthSubTab, setConfigMasterHealthSubTab] = useState(() => {
    const raw = (initialRoute || pathname || '');
    let cleanPath = (typeof raw === 'string' ? raw : '').replace(/^\/+|\/+$/g, '').toLowerCase();
    let queryTab = (searchParams?.get('health_tab') || searchParams?.get('tab') || initialSearchParams?.health_tab || initialSearchParams?.tab || '').toLowerCase();
    if (cleanPath && (cleanPath.startsWith('config-master/status/') || cleanPath.startsWith('config-master/health/') || cleanPath.startsWith('config_master/status/') || cleanPath.startsWith('config_master/health/'))) {
      const parts = cleanPath.split('/');
      if (parts[2]) return parts[2];
    }
    if (cleanPath && (cleanPath.startsWith('system-health/') || cleanPath.startsWith('system_health/'))) {
      const parts = cleanPath.split('/');
      if (parts[1]) return parts[1];
    }
    return queryTab || 'overview';
  });
  const [settingsMenuExpanded, setSettingsMenuExpanded] = useState(false);
  const [currentSettingSubTab, setCurrentSettingSubTab] = useState(() => {
    const raw = (initialRoute || pathname || '');
    let cleanPath = (typeof raw === 'string' ? raw : '').replace(/^\/+|\/+$/g, '').toLowerCase();
    let queryTab = (searchParams?.get('setting') || searchParams?.get('tab') || searchParams?.get('subtab') || initialSearchParams?.setting || initialSearchParams?.tab || initialSearchParams?.subtab || '').toLowerCase();
    if (cleanPath && cleanPath.startsWith('settings/')) {
      const resolved = normalizeSettingSubTab(cleanPath.split('/')[1]);
      if (resolved) return resolved;
    }
    if (['sessions', 'shift-monitoring', 'shift-analytics', 'breakdown'].includes(cleanPath)) {
      return 'sessions';
    }
    if (queryTab) {
      const resolved = normalizeSettingSubTab(queryTab);
      if (resolved) return resolved;
    }
    return 'business';
  });
  const [expandedSettingsGroups, setExpandedSettingsGroups] = useState(() => {
    const raw = (initialRoute || pathname || '').replace(/^\/+|\/+$/g, '').toLowerCase();
    if (raw === 'settings' || raw.startsWith('settings/') || ['sessions', 'shift-monitoring', 'shift-analytics', 'breakdown'].includes(raw)) {
      const grpId = getSettingsGroupIdForSubTab(currentSettingSubTab);
      return grpId ? { [grpId]: true } : {};
    }
    return {};
  });

  useEffect(() => {
    if (activeTab !== 'settings') return;
    const grpId = getSettingsGroupIdForSubTab(currentSettingSubTab);
    if (!grpId) return;
    setExpandedSettingsGroups(prev => (prev[grpId] ? prev : { ...prev, [grpId]: true }));
  }, [activeTab, currentSettingSubTab]);

  const [activeIntegrationSubTab, setActiveIntegrationSubTab] = useState(() => {
    const raw = (initialRoute || pathname || '');
    const qTab = searchParams?.get('integration_tab') || initialSearchParams?.integration_tab || searchParams?.get('setting') || initialSearchParams?.setting || searchParams?.get('subtab') || initialSearchParams?.subtab || searchParams?.get('tab') || initialSearchParams?.tab || '';
    return resolveIntegrationTab(raw, qTab ? `?integration_tab=${encodeURIComponent(qTab)}` : '');
  });

  useEffect(() => {
    const syncIntegrationTab = (e) => {
      if (e?.type === 'integration_tab_change' && e.detail && INTEGRATION_PAGE_IDS.includes(e.detail)) {
        setActiveIntegrationSubTab(e.detail);
        return;
      }
      if (e?.type === 'setting_subtab_change' && e.detail && INTEGRATION_PAGE_IDS.includes(e.detail)) {
        setActiveIntegrationSubTab(e.detail);
        return;
      }
      if (typeof window !== 'undefined') {
        const resolved = resolveIntegrationTab(window.location.pathname, window.location.search);
        if (INTEGRATION_PAGE_IDS.includes(resolved)) {
          setActiveIntegrationSubTab(resolved);
        }
      }
    };
    window.addEventListener('integration_tab_change', syncIntegrationTab);
    window.addEventListener('setting_subtab_change', syncIntegrationTab);
    window.addEventListener('popstate', syncIntegrationTab);
    return () => {
      window.removeEventListener('integration_tab_change', syncIntegrationTab);
      window.removeEventListener('setting_subtab_change', syncIntegrationTab);
      window.removeEventListener('popstate', syncIntegrationTab);
    };
  }, []);
  const [emailSubTab, setEmailSubTab] = useState(() => {
    const raw = (initialRoute || pathname || '');
    let cleanPath = (typeof raw === 'string' ? raw : '').replace(/^\/+|\/+$/g, '').toLowerCase();
    let queryTab = (searchParams?.get('tab') || searchParams?.get('subtab') || initialSearchParams?.tab || initialSearchParams?.subtab || '').toLowerCase();
    if (cleanPath && (cleanPath.startsWith('email-config/') || cleanPath.startsWith('email_config/') || cleanPath.startsWith('email/'))) {
      const sub = cleanPath.split('/')[1];
      if (['smtp', 'templates', 'automations', 'campaigns', 'daily_digest', 'test', 'logs'].includes(sub)) return sub;
    }
    if (queryTab && ['smtp', 'templates', 'automations', 'campaigns', 'daily_digest', 'test', 'logs'].includes(queryTab)) {
      return queryTab;
    }
    return 'smtp';
  });
  const [waOfficialSubTab, setWaOfficialSubTab] = useState(() => {
    const validTabs = ['templates', 'campaigns', 'automations', 'live_chat', 'template_sync', 'campaign_costs', 'sent_logs', 'catalog', 'allocations', 'settings'];
    let queryTab = (searchParams?.get('wa_tab') || initialSearchParams?.wa_tab || '').toLowerCase();
    if (!queryTab && typeof window !== 'undefined') {
      try {
        queryTab = (new URLSearchParams(window.location.search).get('wa_tab') || '').toLowerCase();
      } catch (_e) {}
    }
    if (queryTab && validTabs.includes(queryTab)) {
      return queryTab;
    }
    if (typeof window !== 'undefined') {
      try {
        const saved = (localStorage.getItem('crm_wa_official_subtab') || '').toLowerCase();
        if (saved && validTabs.includes(saved)) return saved;
      } catch (_e) {}
    }
    return 'templates';
  });

  // Load and listen for pending Stage 07 transferred leads count
  useEffect(() => {
    let active = true;
    const fetchPendingTransfers = async () => {
      try {
        const list = await getTransferredLeads();
        if (active && Array.isArray(list)) {
          const pending = list.filter(l => l.transfer_status === 'PENDING_CONFIRMATION' || l.handoff_status === 'PENDING_CONFIRMATION').length;
          setPartyPendingCount(pending);
        }
      } catch (_) {}
    };
    fetchPendingTransfers();
    window.addEventListener('party_transferred_updated', fetchPendingTransfers);

    let supabaseChannel = null;
    try {
      const supabase = createClient();
      supabaseChannel = supabase
        .channel('realtime_crm_pending_transfers')
        .on('postgres_changes', { event: '*', schema: 'public', table: 'lead_party_handoffs' }, () => {
          fetchPendingTransfers();
        })
        .subscribe();
    } catch (_) {}

    const intervalTimer = setInterval(fetchPendingTransfers, 30000);

    return () => {
      active = false;
      window.removeEventListener('party_transferred_updated', fetchPendingTransfers);
      clearInterval(intervalTimer);
      if (supabaseChannel) {
        try {
          const supabase = createClient();
          supabase.removeChannel(supabaseChannel);
        } catch (_) {}
      }
    };
  }, []);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const path = window.location.pathname.replace(/^\/+|\/+$/g, '').toLowerCase();
      const search = new URLSearchParams(window.location.search);
      const param = search.get('setting') || search.get('subtab') || search.get('tab');
      if (path === 'settings' || (path && path.startsWith('settings/'))) {
        let sub = '';
        if (path.startsWith('settings/')) {
          sub = path.split('/')[1];
        } else if (param) {
          sub = param;
        }
        const cleanSub = normalizeSettingSubTab(sub) || (sub || 'business').toLowerCase();
        if (cleanSub) setCurrentSettingSubTab(cleanSub);
      }
      const attTab = search.get('tab') || search.get('subtab');
      if (attTab && (path === 'attendance' || (path && path.startsWith('attendance/')))) {
        setAttendanceSubTab(resolveAttendanceSubTab(attTab));
      }
      if (attTab && (path === 'checklist' || (path && path.startsWith('checklist/')))) {
        setChecklistSubTab(attTab);
      }
      if (attTab && (path === 'delegation' || (path && path.startsWith('delegation/')))) {
        setDelegationSubTab(attTab);
      }
      if (attTab && (path === 'task_planner' || (path && path.startsWith('task_planner/')))) {
        setTaskPlannerSubTab(attTab);
      }
      if (attTab && (path === 'calladmin' || path === 'call-admin' || (path && (path.startsWith('calladmin/') || path.startsWith('call-admin/'))))) {
        setCallAdminSubTab(attTab);
      }
      if (path && (path.startsWith('calladmin/') || path.startsWith('call-admin/'))) {
        const sub = path.split('/')[1];
        if (sub) setCallAdminSubTab(sub);
      }
      const partyTab = search.get('tab') || search.get('subtab') || search.get('step');
      if (path === 'party' || (path && path.startsWith('party/'))) {
        let sub = '';
        if (path.startsWith('party/')) {
          sub = path.split('/')[1];
        } else if (partyTab) {
          sub = partyTab;
        } else {
          sub = 'dashboard';
        }
        if (sub) {
          let cleanSub = sub.toLowerCase();
          if (cleanSub === 'r03' || cleanSub === 'party-master-report') {
            cleanSub = 'report';
            if (typeof window !== 'undefined' && window.location.pathname.toLowerCase() === '/party/r03') {
              window.history.replaceState(null, '', '/party/report');
            }
          }
          setPartySubTab(cleanSub);
        }
        setPartyMenuExpanded(true);
      }
      const channelOpsTab = search.get('tab') || search.get('subtab') || search.get('step');
      if (path === 'channel_ops' || path === 'channel-operations' || (path && (path.startsWith('channel-operations/') || path.startsWith('channel_ops/')))) {
        let sub = '';
        if (path.includes('/')) {
          sub = path.split('/')[1];
        } else if (channelOpsTab) {
          sub = channelOpsTab;
        } else {
          sub = 'frequency_rules';
        }
        if (sub) {
          setChannelOpsSubTab(sub.toLowerCase());
        }
        setChannelOpsMenuExpanded(true);
      }
      if (['scorecard', 'overview', 'pipeline', 'lead-data', 'leads-data'].includes(path)) {
        setDashboardSubTab(path === 'pipeline' || path === 'leads-data' ? 'lead-data' : path);
      } else if (path && path.startsWith('dashboard/')) {
        let sub = path.split('/')[1];
        if (sub === 'pipeline' || sub === 'leads-data') sub = 'lead-data';
        if (sub) setDashboardSubTab(sub);
      } else if (path === 'dashboard') {
        if (attTab) {
          setDashboardSubTab(attTab === 'pipeline' || attTab === 'leads-data' ? 'lead-data' : attTab);
        } else {
          setDashboardSubTab(previous => getAnalyticsChannelPage(previous) ? 'overview' : previous);
        }
      }
    }
  }, [pathname]);
  const [isSidebarOpen, setIsSidebarOpen] = useState(true);
  const [showProfileMenu, setShowProfileMenu] = useState(false);
  const [globalRolePermissions, setGlobalRolePermissions] = useState(null);
  const [isSyncing, setIsSyncing] = useState(false);
  const [impersonationInfo, setImpersonationInfo] = useState(null);
  const [adminRestoreToken, setAdminRestoreToken] = useState(null);

  // Live Field Visit Session Persistence & Global Indicator
  const [activeFieldVisit, setActiveFieldVisit] = useState(null);
  const [activeFieldVisitMins, setActiveFieldVisitMins] = useState(1);

  useEffect(() => {
    const checkFieldVisit = () => {
      try {
        const stored = localStorage.getItem('field_active_visit');
        if (stored) {
          const parsed = JSON.parse(stored);
          if (parsed && parsed.activeCheckInTime) {
            setActiveFieldVisit(parsed);
            const diffMs = new Date() - new Date(parsed.activeCheckInTime);
            setActiveFieldVisitMins(Math.max(1, Math.floor(diffMs / 60000)));
            return;
          }
        }
        setActiveFieldVisit(null);
      } catch (_) {
        setActiveFieldVisit(null);
      }
    };

    checkFieldVisit();
    const interval = setInterval(checkFieldVisit, 10000);
    window.addEventListener('field_visit_state_changed', checkFieldVisit);
    return () => {
      clearInterval(interval);
      window.removeEventListener('field_visit_state_changed', checkFieldVisit);
    };
  }, []);

  // Online / Offline Detection & Dynamic Rule Synchronization
  const [isOnline, setIsOnline] = useState(true);
  const [offlineRuleVersion, setOfflineRuleVersion] = useState(0);

  useEffect(() => {
    setIsOnline(typeof navigator !== 'undefined' ? navigator.onLine : true);

    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    const handleRulesChanged = () => setOfflineRuleVersion(v => v + 1);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    window.addEventListener('supuja_offline_rules_changed', handleRulesChanged);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('supuja_offline_rules_changed', handleRulesChanged);
    };
  }, []);

  const isCurrentTabAllowedOffline = isOnline || isModuleAllowedOffline(activeTab);

  useEffect(() => {
    try {
      if (typeof window !== 'undefined') {
        const search = new URLSearchParams(window.location.search);
        const viewAs = search.get('view_as') || search.get('impersonate');
        if (viewAs || isImpersonating) {
          setImpersonationInfo({
            impersonated: true,
            name: userName,
            role: userRole,
            impersonatorAdmin: impersonatorAdmin || 'Admin',
            isTabIsolated: true
          });
          return;
        }

        const stored = sessionStorage.getItem('crm_impersonator');
        if (stored) {
          setImpersonationInfo(JSON.parse(stored));
        } else {
          // Check cookie
          const matchInfo = document.cookie.match(/crm_impersonator_info=([^;]+)/);
          if (matchInfo) {
            try {
              setImpersonationInfo(JSON.parse(decodeURIComponent(matchInfo[1])));
            } catch (e) {}
          }
        }

        const matchRestore = document.cookie.match(/crm_admin_restore_token=([^;]+)/);
        if (matchRestore) {
          setAdminRestoreToken(decodeURIComponent(matchRestore[1]));
        }
      }
    } catch (e) {
      console.error('Error reading impersonator session:', e);
    }
  }, [isImpersonating, userName, userRole, impersonatorAdmin]);

  const handleReturnToAdmin = () => {
    try {
      sessionStorage.removeItem('crm_impersonator');
    } catch (e) {}
    if (impersonationInfo?.isTabIsolated || isImpersonating) {
      if (window.opener) {
        window.close();
        return;
      }
      window.location.href = '/';
      return;
    }
    if (adminRestoreToken) {
      window.location.href = `/auth/restore-admin?token=${encodeURIComponent(adminRestoreToken)}`;
    } else {
      window.location.href = '/auth/restore-admin';
    }
  };

  const handleExitImpersonation = () => {
    try {
      sessionStorage.removeItem('crm_impersonator');
    } catch (e) {}
    window.location.href = '/auth/logout';
  };
  const [syncLoadedCount, setSyncLoadedCount] = useState(0);
  const [syncTotalCount, setSyncTotalCount] = useState(0);
  const [visitedTabs, setVisitedTabs] = useState(() => new Set([activeTab]));

  useEffect(() => {
    if (activeTab) {
      setVisitedTabs(prev => {
        if (prev.has(activeTab)) return prev;
        const next = new Set(prev);
        next.add(activeTab);
        return next;
      });
    }
  }, [activeTab]);

  useEffect(() => {
    async function loadPermissions() {
      try {
        const res = await fetch('/api/settings/permissions');
        if (res.ok) {
           const data = await res.json();
           const roleKey = userRole?.toLowerCase() || 'agent';
           if (data.permissions && data.permissions[roleKey]) {
             setGlobalRolePermissions(data.permissions[roleKey]);
           }
        }
      } catch (e) { console.error(e); }
    }
    loadPermissions();
    
    const handleUpdate = () => loadPermissions();
    window.addEventListener('global_permissions_updated', handleUpdate);
    return () => window.removeEventListener('global_permissions_updated', handleUpdate);
  }, [userRole]);

  // Global Config Migration Hook
  useEffect(() => {
    const defaultStages = [
      { name: '01 - New Stage', substages: ['New Lead', 'Assigned', 'Contact Pending'] },
      { name: '02 - Contact Stage', substages: ['Contacted', 'Wrong Number', 'Call not connected', 'No Response', 'ReSchedule'] },
      { name: '03 - Qualification Stage', substages: ['Interested', 'Qualified', 'Unqualified', 'Need Identified', 'Budget Confirmed', 'Call not connected', 'No Response', 'ReSchedule'] },
      { name: '04 - Follow Up Stage', substages: ['Catalog Shared', 'Follow Up Required', 'Next Follow Up Set', 'Follow Up Done', 'Call not connected', 'No Response', 'ReSchedule'] },
      { name: '05 - Sales Process Stage', substages: ['Visit Require Sales Person', 'Before Visit Conference Call Pending', 'Before Visit Conference Call Done', 'Visit Confirmation Date', 'Task Assigned in TrackWick', 'Meeting Pending', 'Meeting Done', 'Negotiation Pending', 'Negotiation Done', 'Client Documentation Pending', 'Client Documentation Done', 'Call not connected', 'No Response', 'ReSchedule'] },
      { name: '06 - Conversion Stage', substages: ['Token Amount Pending', 'Token Amount Deposited', 'Client Details Pending', 'Client Details Received', 'Billing 1st Quotation Pending', 'Billing 1st Quotation Sent', 'Quotation Revision Required', 'Quotation Approved by Client', 'Billing 1st Advance Payment Pending', 'Billing 1st Advance Paid', 'Payment Verification Pending', 'Payment Verified', 'Order Confirmed', 'Stock Availability Check', 'Stock Not Available', 'Production Planning Required', 'Delivery Date Confirmed', 'Final Billing 1st Pending', 'Final Billing 1st Done', 'Ready for Dispatch', 'Call not connected', 'No Response', 'ReSchedule'] },
      { name: '07 - Final Stage', substages: ['Converted - Out for Delivery', 'Converted - Order Received', 'Converted - Final Feedback From Client', 'Won', 'Lost After Quotation', 'Lost Due to Price Issue', 'Lost Due to Payment Issue', 'Lost Due to Stock Issue', 'Hold - Client Side', 'Hold - Company Side', 'Duplicate Lead', 'Call not connected', 'No Response', 'ReSchedule'] },
      { name: '08 - Transfer to Party', substages: ['Pending Confirmation', 'Transferred to Party Master', 'Won - Transferred'] }
    ];

    let saved = null;
    try { saved = localStorage.getItem('crm_config'); } catch (_e) {}
    let config = {};
    if (saved) {
      try { config = JSON.parse(saved) || {}; } catch (_e) { config = {}; }
    }
    
    // If stages are completely missing, initialize with defaultStages
    if (!config.stages || !Array.isArray(config.stages) || config.stages.length === 0) {
      config.stages = defaultStages;
      safeLocalStorageSet('crm_config', JSON.stringify(config));
      window.dispatchEvent(new Event('crm_config_updated'));
    } else {
      const s08Index = config.stages.findIndex(s => s.name?.includes('08 - Transfer to Party'));
      if (s08Index === -1) {
        config.stages.push({ name: '08 - Transfer to Party', substages: ['Pending Confirmation', 'Transferred to Party Master', 'Won - Transferred'] });
        safeLocalStorageSet('crm_config', JSON.stringify(config));
        window.dispatchEvent(new Event('crm_config_updated'));
      } else if (!config.stages[s08Index].substages?.includes('Pending Confirmation')) {
        config.stages[s08Index].substages = ['Pending Confirmation', 'Transferred to Party Master', 'Won - Transferred'];
        safeLocalStorageSet('crm_config', JSON.stringify(config));
        window.dispatchEvent(new Event('crm_config_updated'));
      }
    }

    // Sync CRM & Lead Configurations from Supabase Database (Tenant & Branch Aware)
    const crmConfigParams = new URLSearchParams();
    if (userCompany) crmConfigParams.set('company', userCompany);
    if (effectiveTenantId) crmConfigParams.set('tenantId', effectiveTenantId);
    const crmConfigUrl = `/api/settings/crm-config${crmConfigParams.toString() ? `?${crmConfigParams.toString()}` : ''}`;
    fetch(crmConfigUrl)
      .then(res => res.json())
      .then(data => {
        if (data?.config) {
          let currentLocal = null;
          try { currentLocal = localStorage.getItem('crm_config'); } catch (_e) {}
          let merged = { ...data.config };
          if (!merged.stages || !Array.isArray(merged.stages)) {
            merged.stages = defaultStages;
          } else {
            const hasS08 = merged.stages.some(s => s.name?.includes('08 - Transfer to Party') || s.name?.startsWith('08'));
            if (!hasS08) {
              merged.stages.push({
                name: '08 - Transfer to Party',
                enabled: true,
                is_closing: false,
                substages: ['Pending Confirmation', 'Transferred to Party Master', 'Won - Transferred']
              });
            }
          }
          if (currentLocal) {
            try {
              const localParsed = JSON.parse(currentLocal);
              if (localParsed.alertSound && !merged.alertSound) merged.alertSound = localParsed.alertSound;
              if (localParsed.alertDuration && !merged.alertDuration) merged.alertDuration = localParsed.alertDuration;
              if (localParsed.browserPushEnabled !== undefined && merged.browserPushEnabled === undefined) {
                merged.browserPushEnabled = localParsed.browserPushEnabled;
              }
            } catch (err) {}
          }
          safeLocalStorageSet('crm_config', JSON.stringify(merged));
          window.dispatchEvent(new CustomEvent('crm_config_updated', { detail: merged }));
        }
      })
      .catch(err => console.warn('Failed to sync CRM config from Supabase:', err));

    // Sync Page Navigation Settings from Database
    fetch('/api/settings/page-navigation')
      .then(res => res.json())
      .then(data => {
        if (data?.settings) {
          safeLocalStorageSet('crmPageNavSettings', JSON.stringify(data.settings));
          window.dispatchEvent(new Event('crm_page_nav_updated'));
        }
      })
      .catch(() => {});
  }, [userCompany, effectiveTenantId]);

  const DEFAULT_PIPELINE_STAGES = [
    '01 - New Stage', '02 - Contact Stage', '03 - Qualification Stage', 
    '04 - Follow Up Stage', '05 - Sales Process Stage', '06 - Conversion Stage', 
    '07 - Final Stage', '08 - Transfer to Party'
  ];

  const [activePipelineStages, setActivePipelineStages] = useState(DEFAULT_PIPELINE_STAGES);

  useEffect(() => {
    // Read customized stages on client mount strictly after hydration
    try {
      const saved = localStorage.getItem('crm_config');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed.stages && Array.isArray(parsed.stages)) {
          let stgNames = parsed.stages.filter(s => s.enabled !== false).map(s => s.name);
          if (!stgNames.some(n => n.includes('08 - Transfer to Party') || n.startsWith('08'))) {
            stgNames.push('08 - Transfer to Party');
          }
          setActivePipelineStages(stgNames);
        }
      }
    } catch (e) {}

    const handleConfigStagesUpdated = (e) => {
      try {
        const cfg = e?.detail || JSON.parse(localStorage.getItem('crm_config') || '{}');
        if (cfg?.stages && Array.isArray(cfg.stages)) {
          let stgNames = cfg.stages.filter(s => s.enabled !== false).map(s => s.name);
          if (!stgNames.some(n => n.includes('08 - Transfer to Party') || n.startsWith('08'))) {
            stgNames.push('08 - Transfer to Party');
          }
          setActivePipelineStages(stgNames);
        }
      } catch (err) {}
    };
    window.addEventListener('crm_config_updated', handleConfigStagesUpdated);
    return () => window.removeEventListener('crm_config_updated', handleConfigStagesUpdated);
  }, []);

  const getCategoryForTab = (tab) => {
    if (!tab) return null;
    const cleanTab = String(tab).toLowerCase().trim();
    const salesTabs = ['registration', 'report', 'leads', 'orders', 'party', 'channel_ops', 'channel-operations', 'location_master', 'location_territory', 'sales_target_locations', 'sales-target-locations'];
    const purchaseTabs = ['mrp', 'mrp_against'];
    const financeTabs = ['finance_gst', 'finance-gst'];
    const hrTabs = ['recruiter', 'joining', 'payroll'];
    const opsAdminTabs = ['compliance_assets', 'compliance-assets'];
    const communicationTabs = ['whatsapp_official', 'whatsapp_unofficial', 'sms_config', 'rcs_config', 'email_config'];
    const systemTabs = ['team', 'public_users', 'aiadmin', 'aiknowledgebase', 'calladmin', 'admin_message_config', 'offline_rule'];
    const settingsTabs = ['settings'];

    if (salesTabs.includes(cleanTab) || cleanTab.startsWith('party/') || cleanTab.startsWith('channel-operations') || cleanTab.startsWith('channel_ops') || cleanTab.startsWith('location')) return 'Sales';
    if (purchaseTabs.includes(cleanTab)) return 'Purchase';
    if (financeTabs.includes(cleanTab) || cleanTab.startsWith('finance_gst/') || cleanTab.startsWith('finance-gst/')) return 'Finance';
    if (hrTabs.includes(cleanTab) || cleanTab.startsWith('payroll/')) return 'Human Resource';
    if (opsAdminTabs.includes(cleanTab) || cleanTab.startsWith('compliance_assets/') || cleanTab.startsWith('compliance-assets/')) return 'Operations & Admin';
    if (cleanTab === 'user_management_new' || cleanTab.startsWith('user_management')) return 'User Management';
    if (cleanTab === 'workplace' || cleanTab === 'workflow' || cleanTab.startsWith('workflow/')) return 'Workflow Builder';
    if (communicationTabs.includes(cleanTab) || cleanTab.startsWith('email-config') || cleanTab.startsWith('email_config')) return 'Communication Center';
    if (['saas_master', 'saas_studio', 'saas-master', 'saas-studio', 'config_master', 'config-master', 'admin_message_config', 'admin-message-config', 'system-health', 'system_health'].includes(cleanTab) || cleanTab.startsWith('saas-master') || cleanTab.startsWith('saas_master') || cleanTab.startsWith('saas-studio') || cleanTab.startsWith('config-master') || cleanTab.startsWith('config_master') || cleanTab.startsWith('system-health')) return 'Master System';
    if (systemTabs.includes(cleanTab) || cleanTab.startsWith('calladmin') || cleanTab.startsWith('aiadmin')) return 'System';
    if (settingsTabs.includes(cleanTab) || cleanTab.startsWith('settings/') || cleanTab === 'sessions') return 'Settings';
    return null;
  };

  const readSidebarFlag = (key) => {
    if (typeof window === 'undefined') return null;
    try {
      const val = localStorage.getItem(key);
      if (val === 'true' || val === 'false') return val === 'true';
    } catch (_e) {}
    try {
      if (typeof document !== 'undefined' && document.cookie) {
        const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const match = document.cookie.match(new RegExp(`(?:^|;\\s*)${escaped}=(true|false)`));
        if (match) return match[1] === 'true';
      }
    } catch (_e) {}
    return null;
  };

  const saveSidebarFlag = (key, enabled) => {
    if (isThemePreview) return;
    const val = enabled ? 'true' : 'false';
    try {
      if (typeof window !== 'undefined') localStorage.setItem(key, val);
    } catch (_e) {}
    try {
      if (typeof document !== 'undefined') {
        document.cookie = `${key}=${val}; path=/; max-age=31536000; SameSite=Lax`;
      }
    } catch (_e) {}
  };

  const saveSidebarCollapsed = (collapsed) => {
    saveSidebarFlag('crm-sidebar-collapsed', collapsed);
  };

  const saveExpandedCategories = (categories) => {
    if (isThemePreview) return;
    try {
      const jsonStr = JSON.stringify(categories);
      localStorage.setItem('crm-expanded-categories', jsonStr);
      if (typeof document !== 'undefined') {
        document.cookie = `crm-expanded-categories=${encodeURIComponent(jsonStr)}; path=/; max-age=31536000; SameSite=Lax`;
      }
    } catch (_e) {}
  };

  const [leadDataExpanded, setLeadDataExpanded] = useState(false);
  const [recruiterMenuExpanded, setRecruiterMenuExpanded] = useState(false);
  const [recruiterFilterStage, setRecruiterFilterStage] = useState('dashboard');
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(() => {
    if (typeof initialSidebarCollapsed === 'boolean') {
      return initialSidebarCollapsed;
    }
    if (typeof window !== 'undefined') {
      try {
        const saved = localStorage.getItem('crm-sidebar-collapsed');
        if (saved !== null) return saved === 'true';
      } catch (_e) {}
    }
    return false;
  });
  const [isSidebarScrolled, setIsSidebarScrolled] = useState(false);
  const sidebarRef = useRef(null);
  const sidebarHeaderRef = useRef(null);
  const navListRef = useRef(null);

  const updateSidebarScrollState = useCallback((scrollContainer) => {
    const headerHeight = sidebarHeaderRef.current?.offsetHeight || 68;
    const scrollTop = scrollContainer?.scrollTop || 0;
    const scrolled = scrollTop >= headerHeight;
    setIsSidebarScrolled(prev => (prev !== scrolled ? scrolled : prev));
  }, []);

  useMobileSidebarSwipe({
    sidebarRef,
    isOpen: isSidebarOpen,
    onOpen: () => setIsSidebarOpen(true),
    onClose: () => setIsSidebarOpen(false)
  });
  const [expandedCategories, setExpandedCategories] = useState(() => {
    if (initialExpandedCategories && typeof initialExpandedCategories === 'object') {
      return initialExpandedCategories;
    }
    const targetCat = getCategoryForTab(initialRoute || pathname);
    const defaults = {
      'Master System': Boolean(targetCat === 'Master System'),
      'Sales': Boolean(targetCat === 'Sales'),
      'Purchase': Boolean(targetCat === 'Purchase'),
      'Finance': Boolean(targetCat === 'Finance'),
      'Human Resource': Boolean(targetCat === 'Human Resource'),
      'Operations & Admin': Boolean(targetCat === 'Operations & Admin'),
      'User Management': Boolean(targetCat === 'User Management'),
      'Workflow Builder': Boolean(targetCat === 'Workflow Builder'),
      'Communication Center': Boolean(targetCat === 'Communication Center'),
      'System': Boolean(targetCat === 'System'),
      'Settings': Boolean(targetCat === 'Settings')
    };
    if (typeof window !== 'undefined') {
      try {
        const savedCats = localStorage.getItem('crm-expanded-categories');
        if (savedCats) {
          const parsed = JSON.parse(savedCats);
          if (parsed && typeof parsed === 'object') {
            return {
              ...defaults,
              ...parsed,
              ...(targetCat ? { [targetCat]: true } : {})
            };
          }
        }
      } catch (_e) {}
    }
    return defaults;
  });

  const sidebarMountedRef = useRef(false);
  const autoHideTimerRef = useRef(null);
  const [sidebarAutoCollapseInactive, setSidebarAutoCollapseInactive] = useState(false);
  const [sidebarAutoHide, setSidebarAutoHide] = useState(false);

  const toggleSidebarAutoCollapse = () => {
    const next = !sidebarAutoCollapseInactive;
    setSidebarAutoCollapseInactive(next);
    saveSidebarFlag('crm-sidebar-auto-collapse', next);
  };

  const toggleSidebarAutoHide = () => {
    if (autoHideTimerRef.current) {
      clearTimeout(autoHideTimerRef.current);
      autoHideTimerRef.current = null;
    }
    const next = !sidebarAutoHide;
    setSidebarAutoHide(next);
    saveSidebarFlag('crm-sidebar-auto-hide', next);
    if (!next) {
      setIsSidebarCollapsed(false);
      saveSidebarCollapsed(false);
    }
  };

  useEffect(() => {
    try {
      const savedAutoCollapse = readSidebarFlag('crm-sidebar-auto-collapse');
      if (savedAutoCollapse !== null) {
        setSidebarAutoCollapseInactive(savedAutoCollapse);
      }
      const savedAutoHide = readSidebarFlag('crm-sidebar-auto-hide');
      if (savedAutoHide === true) {
        setSidebarAutoHide(true);
        if (typeof window !== 'undefined' && window.innerWidth > 1024 && !isThemePreview) {
          setIsSidebarCollapsed(true);
        }
      } else {
        if (savedAutoHide === false) {
          setSidebarAutoHide(false);
        }
        const savedCollapsed = readSidebarFlag('crm-sidebar-collapsed');
        if (savedCollapsed !== null) {
          setIsSidebarCollapsed(prev => (prev !== savedCollapsed ? savedCollapsed : prev));
          saveSidebarCollapsed(savedCollapsed);
        }
      }
      const savedCats = localStorage.getItem('crm-expanded-categories');
      if (savedCats) {
        const parsed = JSON.parse(savedCats);
        if (parsed && typeof parsed === 'object') {
          const targetCat = getCategoryForTab(activeTab || initialRoute || pathname);
          const next = {
            ...parsed,
            ...(targetCat ? { [targetCat]: true } : {})
          };
          setExpandedCategories(prev => ({ ...prev, ...next }));
          saveExpandedCategories(next);
        }
      }
    } catch (_e) {}
    sidebarMountedRef.current = true;
    return () => {
      if (autoHideTimerRef.current) {
        clearTimeout(autoHideTimerRef.current);
        autoHideTimerRef.current = null;
      }
    };
  }, []);

  const [userManagementSubTab, setUserManagementSubTab] = useState(() => {
    const route = (initialRoute || pathname || '').replace(/^\/+|\/+$/g, '').toLowerCase();
    const requested = route === 'user_management_new'
      ? (searchParams?.get('tab') || searchParams?.get('subtab') || initialSearchParams?.tab || initialSearchParams?.subtab || '').toLowerCase()
      : '';
    return ['user_manage', 'roles', 'hierarchy', 'sessions', 'audit'].includes(requested) ? requested : 'user_manage';
  });
  const [userManageMenuExpanded, setUserManageMenuExpanded] = useState(() => {
    return ['user_manage', 'roles', 'hierarchy'].includes(userManagementSubTab);
  });
  const [userAuditMenuExpanded, setUserAuditMenuExpanded] = useState(() => {
    return ['sessions', 'audit'].includes(userManagementSubTab);
  });

  const handleUserManagementSubTabChange = (subTabId) => {
    const nextSubTab = ['user_manage', 'roles', 'hierarchy', 'sessions', 'audit'].includes(subTabId) ? subTabId : 'user_manage';
    setUserManagementSubTab(nextSubTab);
    if (['user_manage', 'roles', 'hierarchy'].includes(nextSubTab)) {
      setUserManageMenuExpanded(true);
    } else if (['sessions', 'audit'].includes(nextSubTab)) {
      setUserAuditMenuExpanded(true);
    }
    React.startTransition(() => {
      setActiveTab('user_management_new');
    });
    window.history.pushState(null, '', `/user_management_new?tab=${nextSubTab}`);
    if (window.innerWidth <= 768) {
      setIsSidebarOpen(false);
    }
  };

  useEffect(() => {
    if (!sidebarMountedRef.current || sidebarAutoHide) return;
    saveSidebarCollapsed(isSidebarCollapsed);
  }, [isSidebarCollapsed, sidebarAutoHide]);

  // Auto-expand categories and submenus when activeTab changes
  useEffect(() => {
    const categoryToExpand = getCategoryForTab(activeTab);

    if (categoryToExpand) {
      setExpandedCategories(prev => {
        if (prev[categoryToExpand]) return prev;
        const next = {
          ...prev,
          [categoryToExpand]: true
        };
        saveExpandedCategories(next);
        return next;
      });
    }

    // Auto-expand active module submenu and collapse inactive submenus
    const cleanTab = String(activeTab || '').toLowerCase();
    const isAnalytics = cleanTab === 'dashboard' || cleanTab.startsWith('dashboard/') || ['scorecard', 'overview', 'lead-data'].includes(cleanTab);
    const isRegistration = cleanTab === 'registration' || cleanTab.startsWith('registration/') || cleanTab === 'report';
    const isLeads = cleanTab === 'leads';
    const isRecruiter = cleanTab === 'recruiter';
    const isAttendance = cleanTab === 'attendance' || cleanTab.startsWith('attendance/');
    const isChecklist = cleanTab === 'checklist' || cleanTab.startsWith('checklist/');
    const isDelegation = cleanTab === 'delegation' || cleanTab.startsWith('delegation/');
    const isTaskPlanner = cleanTab === 'task_planner' || cleanTab.startsWith('task_planner/');
    const isFieldForce = cleanTab === 'field_force' || cleanTab === 'field-force' || cleanTab.startsWith('field_force/') || cleanTab.startsWith('field-force/');
    const isParty = cleanTab === 'party' || cleanTab.startsWith('party/');
    const isChannelOps = cleanTab === 'channel_ops' || cleanTab === 'channel-operations' || cleanTab.startsWith('channel_ops/') || cleanTab.startsWith('channel-operations/');
    const isAi = ['ai', 'aiadmin', 'aiknowledgebase'].includes(cleanTab) || cleanTab.startsWith('aiadmin/');
    const isWaOfficial = cleanTab === 'whatsapp_official';
    const isEmailConfig = cleanTab === 'email_config' || cleanTab.startsWith('email-config') || cleanTab.startsWith('email_config');
    const isMessageGroup = isWaOfficial || isEmailConfig || ['whatsapp_unofficial', 'sms_config', 'rcs_config'].includes(cleanTab);
    const isCallCenter = ['callcenter', 'calladmin', 'call_contacts'].includes(cleanTab) || cleanTab.startsWith('calladmin/');
    const isAiVoice = cleanTab === 'aicallcenter' || cleanTab.startsWith('aicallcenter/');
    const isWorkflow = cleanTab === 'workplace' || cleanTab === 'workflow' || cleanTab.startsWith('workflow/');
    const isSettings = cleanTab === 'settings' || cleanTab.startsWith('settings/') || cleanTab === 'sessions';
    const isSaas = ['saas_master', 'saas_studio'].includes(cleanTab) || cleanTab.startsWith('saas-master/');
    const isConfigMaster = cleanTab === 'config_master' || cleanTab.startsWith('config-master/');
    const isUserMgmt = cleanTab === 'user_management_new' || cleanTab.startsWith('user_management_new/');
    const isFinanceGst = cleanTab === 'finance_gst' || cleanTab === 'finance-gst' || cleanTab.startsWith('finance_gst/') || cleanTab.startsWith('finance-gst/');
    const isPayroll = cleanTab === 'payroll' || cleanTab.startsWith('payroll/');
    const isComplianceAssets = cleanTab === 'compliance_assets' || cleanTab === 'compliance-assets' || cleanTab.startsWith('compliance_assets/') || cleanTab.startsWith('compliance-assets/');

    if (sidebarAutoCollapseInactive) {
      setAnalyticsMenuExpanded(isAnalytics);
      setFinanceGstMenuExpanded(isFinanceGst);
      setPayrollMenuExpanded(isPayroll);
      setComplianceAssetsMenuExpanded(isComplianceAssets);
      setRegistrationMenuExpanded(isRegistration);
      setLeadDataExpanded(isLeads);
      setRecruiterMenuExpanded(isRecruiter);
      setAttendanceMenuExpanded(isAttendance);
      setChecklistMenuExpanded(isChecklist);
      setDelegationMenuExpanded(isDelegation);
      setTaskPlannerMenuExpanded(isTaskPlanner);
      setFieldForceMenuExpanded(isFieldForce);
      setPartyMenuExpanded(isParty);
      setComplaintMenuExpanded(isChannelOps && channelOpsSubTab === 'complaints');
      setChannelOpsMenuExpanded(isChannelOps && ['frequency_rules', 'order_followup', 'order_pipeline', 'order_feedback'].includes(channelOpsSubTab));
      setAiMenuExpanded(isAi);
      setWaOfficialMenuExpanded(isWaOfficial);
      setEmailConfigMenuExpanded(isEmailConfig);
      setMessageMenuExpanded(isMessageGroup);
      setCallCenterMenuExpanded(isCallCenter);
      setAiVoiceMenuExpanded(isAiVoice);
      setWorkflowMenuExpanded(isWorkflow);
      setSettingsMenuExpanded(isSettings);
      setSaasMenuExpanded(isSaas);
      setConfigMasterMenuExpanded(isConfigMaster);
      setUserManageMenuExpanded(isUserMgmt && ['user_manage', 'roles', 'hierarchy'].includes(userManagementSubTab));
      setUserAuditMenuExpanded(isUserMgmt && ['sessions', 'audit'].includes(userManagementSubTab));
    } else {
      if (isAnalytics) setAnalyticsMenuExpanded(true);
      if (isFinanceGst) setFinanceGstMenuExpanded(true);
      if (isPayroll) setPayrollMenuExpanded(true);
      if (isComplianceAssets) setComplianceAssetsMenuExpanded(true);
      if (isRegistration) setRegistrationMenuExpanded(true);
      if (isLeads) setLeadDataExpanded(true);
      if (isRecruiter) setRecruiterMenuExpanded(true);
      if (isAttendance) setAttendanceMenuExpanded(true);
      if (isChecklist) setChecklistMenuExpanded(true);
      if (isDelegation) setDelegationMenuExpanded(true);
      if (isTaskPlanner) setTaskPlannerMenuExpanded(true);
      if (isFieldForce) setFieldForceMenuExpanded(true);
      if (isParty) setPartyMenuExpanded(true);
      if (isChannelOps && channelOpsSubTab === 'complaints') setComplaintMenuExpanded(true);
      if (isChannelOps && ['frequency_rules', 'order_followup', 'order_pipeline', 'order_feedback'].includes(channelOpsSubTab)) setChannelOpsMenuExpanded(true);
      if (isAi) setAiMenuExpanded(true);
      if (isWaOfficial) setWaOfficialMenuExpanded(true);
      if (isEmailConfig) setEmailConfigMenuExpanded(true);
      if (isMessageGroup) setMessageMenuExpanded(true);
      if (isCallCenter) setCallCenterMenuExpanded(true);
      if (isAiVoice) setAiVoiceMenuExpanded(true);
      if (isWorkflow) setWorkflowMenuExpanded(true);
      if (isSettings) setSettingsMenuExpanded(true);
      if (isSaas) setSaasMenuExpanded(true);
      if (isConfigMaster) setConfigMasterMenuExpanded(true);
      if (isUserMgmt && ['user_manage', 'roles', 'hierarchy'].includes(userManagementSubTab)) setUserManageMenuExpanded(true);
      if (isUserMgmt && ['sessions', 'audit'].includes(userManagementSubTab)) setUserAuditMenuExpanded(true);
    }
  }, [activeTab, sidebarAutoCollapseInactive]);

  const [expiredBillingView, setExpiredBillingView] = useState(false);

  useEffect(() => {
    const handleSubTabChange = (e) => {
      if (e.detail) {
        const normalized = normalizeSettingSubTab(e.detail);
        setCurrentSettingSubTab(normalized || e.detail);
      }
    };
    const handleOpenBilling = () => {
      try {
        sessionStorage.setItem('open_saas_renewal_modal', '1');
      } catch (_e) {}
      setExpiredBillingView(true);
      setCurrentSettingSubTab('subscription_billing');
      setActiveTab('settings');
      window.history.pushState(null, '', '/settings/subscription_billing');
      setTimeout(() => {
        window.dispatchEvent(new CustomEvent('setting_subtab_change', { detail: 'subscription_billing' }));
        window.dispatchEvent(new CustomEvent('open-renewal-proforma-modal'));
      }, 60);
    };
    window.addEventListener('setting_subtab_change', handleSubTabChange);
    window.addEventListener('open-saas-billing', handleOpenBilling);
    return () => {
      window.removeEventListener('setting_subtab_change', handleSubTabChange);
      window.removeEventListener('open-saas-billing', handleOpenBilling);
    };
  }, []);

  const toggleCategory = (categoryName) => {
    if (isSidebarCollapsed) {
      setIsSidebarCollapsed(false);
      saveSidebarCollapsed(false);
    }
    setExpandedCategories(prev => {
      const next = {
        ...prev,
        [categoryName]: !prev[categoryName]
      };
      saveExpandedCategories(next);
      return next;
    });
  };
  
  const themeConfigAccess = getThemeConfigPermissions(moduleAccess, userRole, isMounted ? null : 'all', userEmail);
  const canViewThemeConfig = !isImpersonating && themeConfigAccess.view === true;
  const canEditThemeConfig = canViewThemeConfig && themeConfigAccess.edit === true;
  const themeStorageKey = canEditThemeConfig && userId ? `${THEME_PREFERENCES_KEY}:${userId}` : null;
  const [themePreferences, setThemePreferences] = useState(() =>
    normalizeThemePreferences(initialThemePreferences, initialTheme)
  );
  const currentTheme = themePreferences.preset;

  const commitTheme = async (preferences) => {
    const next = normalizeThemePreferences(preferences, initialTheme);
    applyThemeToRoot(document.documentElement, next);
    setThemePreferences(next);
    if (isThemePreview) return false;
    const localPersisted = persistThemePreferences(next, themeStorageKey);
    let serverPersisted = false;
    if (!isImpersonating && canEditThemeConfig) {
      try {
        const res = await saveThemePreferencesAction(next);
        serverPersisted = res?.success === true;
      } catch (_e) {
        serverPersisted = false;
      }
    }
    return { localPersisted, serverPersisted };
  };

  const applyTheme = (preset) => {
    if (preset === currentTheme) return;
    void commitTheme({
      preset,
      applyAcrossCrm: canEditThemeConfig && themePreferences.applyAcrossCrm,
    });
  };

  const [showThemeMenu, setShowThemeMenu] = useState(false);
  const themeMenuRef = useRef(null);
  const notificationMenuRef = useRef(null);
  const bellButtonRef = useRef(null);
  const profileMenuRef = useRef(null);
  const avatarInputRef = useRef(null);
  const photoIdentity = `${effectiveTenantId || ''}:${userId || ''}`;
  const [profilePhoto, setProfilePhoto] = useState(null);
  const userAvatar = profilePhoto?.identity === photoIdentity ? profilePhoto.avatarUrl : null;
  const canChangePhoto = Boolean(profilePhoto?.identity === photoIdentity && profilePhoto.canChange && !isImpersonating && canWrite);
  const [isUploadingAvatar, setIsUploadingAvatar] = useState(false);
  const photoRequestRef = useRef(0);
  const photoMutationRef = useRef(false);
  const photoRefreshRef = useRef(0);

  const applyProfilePhoto = useCallback(result => {
    setProfilePhoto({ ...result, identity: photoIdentity });
    // Only successful, server-scoped snapshots are persisted. Legacy global/user-only
    // keys are never read: old admin-preview cache entries may belong to someone else.
    if (result.success && result.cacheKey) {
      try { localStorage.setItem(result.cacheKey, JSON.stringify({ avatarUrl: result.avatarUrl })); } catch { /* Optional browser cache. */ }
    }
  }, [photoIdentity]);

  const refreshProfilePhoto = useCallback(async (force = false) => {
    if (!userId || photoMutationRef.current || (!force && Date.now() - photoRefreshRef.current < 5000)) return;
    const request = ++photoRequestRef.current;
    photoRefreshRef.current = Date.now();
    try {
      const result = await getProfilePhoto({ userId });
      if (request === photoRequestRef.current) applyProfilePhoto(result);
    } catch {
      if (request === photoRequestRef.current) applyProfilePhoto({ success: false, avatarUrl: null, canChange: false });
    }
  }, [userId, applyProfilePhoto]);

  useEffect(() => {
    const timer = window.setTimeout(() => { void refreshProfilePhoto(true); }, 0);
    const onFocus = () => { void refreshProfilePhoto(); };
    const onVisible = () => { if (document.visibilityState === 'visible') onFocus(); };
    const onPolicy = () => { void refreshProfilePhoto(true); };
    window.addEventListener('focus', onFocus);
    window.addEventListener('crm-profile-photo-policy-updated', onPolicy);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearTimeout(timer);
      photoRequestRef.current += 1;
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('crm-profile-photo-policy-updated', onPolicy);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [refreshProfilePhoto]);

  useEffect(() => {
    if (!showProfileMenu) return;
    const timer = window.setTimeout(() => { void refreshProfilePhoto(); }, 0);
    return () => window.clearTimeout(timer);
  }, [showProfileMenu, refreshProfilePhoto]);

  useEffect(() => {
    const root = document.documentElement;
    if (isThemePreview) {
      root.setAttribute('data-crm-theme-preview', 'true');
      const onPreviewMessage = (event) => {
        if (typeof window === 'undefined' || event.origin !== window.location.origin) return;
        if (event.data?.type === THEME_PREVIEW_MSG_APPLY) {
          const next = normalizeThemePreferences(event.data.preferences, initialTheme);
          applyThemeToRoot(root, next);
          setThemePreferences(previous =>
            JSON.stringify(previous) === JSON.stringify(next) ? previous : next);
        }
      };
      window.addEventListener('message', onPreviewMessage);
      try {
        window.parent?.postMessage(
          { type: THEME_PREVIEW_MSG_READY, path: `${window.location.pathname}${window.location.search}` },
          window.location.origin
        );
      } catch (_e) {}
      return () => {
        window.removeEventListener('message', onPreviewMessage);
        root.removeAttribute('data-crm-theme-preview');
        clearThemeCustomization(root);
      };
    }

    const syncTheme = (event) => {
      if (event?.key != null && event.key !== LEGACY_THEME_KEY && event.key !== themeStorageKey) return;
      let next;
      try {
        next = readThemePreferences(
          window.localStorage,
          initialTheme,
          themeStorageKey,
          initialThemePreferences
        );
      } catch {
        next = normalizeThemePreferences(initialThemePreferences, initialTheme);
      }
      applyThemeToRoot(root, next);
      if (!event && !isImpersonating && initialThemePreferences && themeStorageKey) {
        try {
          if (!window.localStorage.getItem(themeStorageKey)) {
            persistThemePreferences(next, themeStorageKey);
          }
        } catch (_e) {}
      }
      setThemePreferences(previous =>
        JSON.stringify(previous) === JSON.stringify(next) ? previous : next);
    };
    syncTheme();
    window.addEventListener('storage', syncTheme);
    return () => {
      window.removeEventListener('storage', syncTheme);
      clearThemeCustomization(root);
    };
  }, [initialTheme, initialThemePreferences, themeStorageKey, isThemePreview, isImpersonating]);

  // Click outside for all top header dropdowns (desktop + mobile touch)
  useEffect(() => {
    function handleClickOutside(event) {
      if (themeMenuRef.current && !themeMenuRef.current.contains(event.target)) {
        setShowThemeMenu(false);
      }
      if (notificationMenuRef.current && !notificationMenuRef.current.contains(event.target)) {
        setShowNotifications(false);
      }
      if (profileMenuRef.current && !profileMenuRef.current.contains(event.target)) {
        setShowProfileMenu(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("touchstart", handleClickOutside, { passive: true });
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("touchstart", handleClickOutside);
    };
  }, []);

  const compressAvatarFile = (file) => {
    return new Promise((resolve) => {
      try {
        const reader = new FileReader();
        reader.onload = (readerEvent) => {
          const img = new Image();
          img.onload = () => {
            let width = img.width;
            let height = img.height;
            const maxDim = 320;
            if (width > height && width > maxDim) {
              height = Math.round((height * maxDim) / width);
              width = maxDim;
            } else if (height > maxDim) {
              width = Math.round((width * maxDim) / height);
              height = maxDim;
            }
            const canvas = document.createElement('canvas');
            canvas.width = width;
            canvas.height = height;
            const ctx = canvas.getContext('2d');
            ctx.drawImage(img, 0, 0, width, height);
            const compressed = canvas.toDataURL('image/jpeg', 0.8);
            resolve(compressed);
          };
          img.onerror = () => resolve(readerEvent.target?.result || '');
          img.src = readerEvent.target?.result;
        };
        reader.onerror = () => resolve('');
        reader.readAsDataURL(file);
      } catch (err) {
        console.warn('Canvas compression fallback:', err);
        resolve('');
      }
    });
  };

  const handleAvatarUpload = async (e) => {
    if (!canChangePhoto || photoMutationRef.current) return;
    const file = e.target.files?.[0];
    if (!file) return;
    
    if (file.size > 15 * 1024 * 1024) {
      alert("Please select an image smaller than 15MB.");
      return;
    }

    const isImage = file.type?.startsWith('image/') || /\.(jpe?g|png|webp|gif|bmp|jfif|heic|svg)$/i.test(file.name);
    if (!isImage) {
      alert("Please select a valid image file (JPG, PNG, WEBP, GIF, etc.).");
      return;
    }

    setIsUploadingAvatar(true);
    photoMutationRef.current = true;
    const request = ++photoRequestRef.current;
    const previousPhoto = profilePhoto;
    
    try {
      // 1. Fast client-side compression for instant 15KB payload
      const base64Data = await compressAvatarFile(file);

      if (!base64Data) {
        throw new Error("Failed to process image file");
      }

      if (request !== photoRequestRef.current) return;
      // Preview is transient; browser cache is written only after server confirmation.
      setProfilePhoto({ ...previousPhoto, avatarUrl: base64Data });

      const formData = new FormData();
      formData.append('base64', base64Data);
      formData.append('userId', userId);
      formData.append('tenantCode', previousPhoto.tenantCode);
      formData.append('branchCode', previousPhoto.branchCode);

      const res = await uploadUserAvatar(formData);
      if (!res?.success) throw new Error(res?.error || 'Photo upload failed. Please try again.');
      if (request === photoRequestRef.current) applyProfilePhoto(res);
    } catch (err) {
      console.error('Photo upload exception:', err);
      if (request === photoRequestRef.current) {
        setProfilePhoto(previousPhoto);
        alert(err.message || 'Photo upload failed. Please try again.');
      }
    } finally {
      setIsUploadingAvatar(false);
      photoMutationRef.current = false;
      void refreshProfilePhoto(true);
      if (avatarInputRef.current) {
        avatarInputRef.current.value = '';
      }
    }
  };

  const handleRemoveAvatar = async () => {
    if (!canChangePhoto || photoMutationRef.current) return;
    if (!confirm("Are you sure you want to remove your profile photo?")) return;
    setIsUploadingAvatar(true);
    photoMutationRef.current = true;
    const request = ++photoRequestRef.current;
    try {
      const result = await removeUserAvatar(userId, { tenantCode: profilePhoto.tenantCode, branchCode: profilePhoto.branchCode });
      if (!result?.success) throw new Error(result?.error || 'Failed to remove photo.');
      if (request === photoRequestRef.current) applyProfilePhoto(result);
    } catch (err) {
      console.error('Remove avatar error:', err);
      if (request === photoRequestRef.current) alert(err.message || 'Failed to remove photo.');
    } finally {
      setIsUploadingAvatar(false);
      photoMutationRef.current = false;
      void refreshProfilePhoto(true);
    }
  };

  // Auto-track session with periodic heartbeat & force logout enforcement
  useEffect(() => {
    if (isThemePreview) return undefined;
    let isMounted = true;
    async function trackSession() {
      // 0. If device is offline, skip online session verification to prevent false logouts
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        return;
      }

      try {
        const [{ logUserSession, checkSessionValidity }, { getClientDeviceSignature }] = await Promise.all([
          import('@/app/actions/audit'),
          import('@/utils/deviceSessionId')
        ]);
        const device = getClientDeviceSignature();
        
        // 1. Check if admin terminated this session FIRST
        // When in impersonation mode, the admin is actively viewing the employee view
        const isImpersonating = typeof window !== 'undefined' && !!(
          sessionStorage.getItem('crm_impersonator') || 
          document.cookie.includes('crm_impersonator_info')
        );

        if (!isImpersonating && typeof navigator !== 'undefined' && navigator.onLine) {
          const validity = await checkSessionValidity(device);
          if (isMounted && validity && validity.valid === false && validity.forceLogout === true) {
            alert("Your session has been terminated by the administrator.");
            await supabase.auth.signOut({ scope: 'local' });
            window.location.href = '/auth/logout?reason=force_logout';
            return;
          }
        }

        // 2. Send heartbeat only if session is active
        if (typeof navigator !== 'undefined' && navigator.onLine) {
          const logRes = await logUserSession(device);
          if (!isImpersonating && isMounted && logRes && logRes.valid === false && logRes.forceLogout === true) {
            alert("Your session has been terminated by the administrator.");
            await supabase.auth.signOut({ scope: 'local' });
            window.location.href = '/auth/logout?reason=force_logout';
            return;
          }
        }
      } catch (e) {
        console.warn('Session tracking non-blocking network error:', e);
      }
    }
    
    // Initial session track on mount (SessionExpiryTracker handles ongoing heartbeats)
    trackSession();

    return () => {
      isMounted = false;
    };
  }, []);

  // Fetch user email only if missing from server props. Avatar identity is resolved separately.
  useEffect(() => {
    async function fetchUser() {
      if (initialUserEmail) return;
      try {
        const { data: { user } } = await supabase.auth.getUser();
        if (!isImpersonating && !initialUserEmail && user?.email) {
          setUserEmail(user.email);
        }
      } catch (err) {
        console.warn('Error fetching auth user in CRMContainer:', err);
      }
    }
    if (!initialUserEmail) {
      fetchUser();
    }
  }, [isImpersonating, initialUserEmail]);
  
  // Fetch team members for LeadTable dropdown
  useEffect(() => {
    let active = true;
    let refreshTimer;
    async function loadTeam() {
      try {
        const response = await getTeamMembers(userCompany, effectiveTenantId);
        if (!active) return;
        if (response && Array.isArray(response)) {
          setTeamMembers(response);
        } else if (response?.data) {
          setTeamMembers(response.data);
        }
        const members = Array.isArray(response) ? response : response?.data;
        if (Array.isArray(members)) {
          const employeeNames = new Map();
          for (const member of members) {
            const name = typeof member?.emp_name === 'string' ? member.emp_name.trim() : '';
            if (!name) continue;
            for (const key of [member.user_id, member.id, member.emp_name, member.email]) {
              if (key) employeeNames.set(key, name);
            }
          }
          leadPreviewRoster.current = { scope: leadPreviewRosterScope, employeeNames };
        }
      } catch (error) {
        console.error("Failed to load team members:", error);
      }
    }
    loadTeam();
    const client = createClient();
    const scheduleRefresh = () => {
      clearTimeout(refreshTimer);
      refreshTimer = setTimeout(loadTeam, 500);
    };
    const channel = client.channel(`crm_reporting_hierarchy_${userId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'user_roles' }, scheduleRefresh)
      .subscribe();
    window.addEventListener('focus', scheduleRefresh);
    return () => {
      active = false;
      clearTimeout(refreshTimer);
      client.removeChannel(channel);
      window.removeEventListener('focus', scheduleRefresh);
    };
  }, [userId, userCompany, effectiveTenantId, leadPreviewRosterScope]);
  
  const loadLeadsRef = useRef(null);
  const leadSyncInFlightRef = useRef(false);
  const pendingLeadSyncRef = useRef(null);
  const realtimeNeedsCatchupRef = useRef(false);
  const prevLeadsSigRef = useRef('');
  const initialSyncFinishedRef = useRef(false);
  const saveLeadsTimeoutRef = useRef(null);
  const recentLocalUpdatesRef = useRef(new Map());
  const isLocalLeadsUpdateRef = useRef(false);
  const handleLeadsChangeRef = useRef(null);

  const debouncedSaveLeadsLocally = (updatedLeads) => {
    if (saveLeadsTimeoutRef.current) {
      clearTimeout(saveLeadsTimeoutRef.current);
    }
    saveLeadsTimeoutRef.current = setTimeout(() => {
      saveLeadsLocally(updatedLeads);
    }, 800);
  };

  useEffect(() => {
    rawLeadsRef.current = rawLeads;
  }, [rawLeads]);

  const updateLeadsIfChanged = (newList) => {
    const listToProcess = Array.isArray(newList) ? newList : (newList ? [newList] : []);
    if (sameLeadList(leads, listToProcess)) return;
    prevLeadsSigRef.current = '';
    setLeads(listToProcess);
    markLeadStartupTiming('filtered-leads-published', { count: listToProcess.length });
  };

  // Client-side fetch of all leads (Progressive Loading with sync tracking)
  useEffect(() => {
    if (!hasLeadsAccess) {
      setLoadingLeads(false);
      setIsSyncing(false);
      return;
    }
    let effectActive = true;
    const supabase = createClient();
    const removedDuringSync = new Set();
    const changedDuringSync = new Set();
    const refreshStagePreview = generation => {
      const preview = stagePreviewStateRef.current;
      if (!preview?.stageKey || !preview.leads.length || preview.userId !== userId ||
        preview.userCompany !== userCompany || preview.userRole !== userRole) return;
      saveFastLeadsSnapshot(preview.leads, userId, { userCompany, userRole, stageKey: preview.stageKey, displayFields: true });
      saveLocalLeadsPreview(preview.leads, generation, userCompany, userRole, preview.stageKey, { displayFields: true }).catch(() => {});
    };

    async function loadLeads(forceFull = false) {
      if (!effectActive) return;
      loadLeadsRef.current = loadLeads;
      if (leadSyncInFlightRef.current) {
        pendingLeadSyncRef.current = Boolean(forceFull || pendingLeadSyncRef.current);
        return;
      }
      leadSyncInFlightRef.current = true;
      removedDuringSync.clear();
      changedDuringSync.clear();
      setLeadCacheScope(userId);
      setIsSyncing(true);
      markLeadStartupTiming('sync-start', { forceFull });
      const syncStartedAt = new Date().toISOString();
      const syncStartedMs = Date.parse(syncStartedAt);
      const protectedIds = () => new Set([...changedDuringSync, ...[...recentLocalUpdatesRef.current]
        .filter(([, updatedAt]) => updatedAt >= syncStartedMs).map(([id]) => id)]);
      const supabase = createClient();
      const cacheMetaKey = `crm_leads_complete_cache_v1_${userId}`;
      let cacheMeta = null;
      let networkPublished = false;
      try {
        try {
          cacheMeta = JSON.parse(localStorage.getItem(cacheMetaKey) || 'null');
        } catch (e) {}

        // Restore the full local cache before choosing delta/full sync. A slow
        // read is not an empty database; the reader has its own bounded fallback.
        let localCachedLeads = [];
        if (!forceFull) {
          try {
            const cacheContext = { userId, userCompany, userRole };
            const canRestoreCache = matchesLeadCacheContext(cacheMeta, cacheContext);
            localCachedLeads = await getLocalLeads({
              displayFields: true, userCompany, userRole,
              onPreview: preview => {
                if (!effectActive || !canRestoreCache || networkPublished || rawLeadsRef.current?.length > 0 || preview.length === 0) return;
                const firstLeads = preview.sort(sortLeadsByDateDesc);
                rawLeadsRef.current = firstLeads;
                setRawLeads(firstLeads);
                setSyncLoadedCount(firstLeads.length);
                setLoadingLeads(false);
                saveFastLeadsSnapshot(firstLeads, userId, { userCompany, userRole, displayFields: true });
              }
            });
            if (!effectActive) return;
            if (!canRestoreCache) localCachedLeads = [];
            if (localCachedLeads.length > 0) {
              const restored = mergeLeadCacheForDisplay(localCachedLeads, rawLeadsRef.current, {
                protectedIds: protectedIds(), removedIds: removedDuringSync
              }).sort(sortLeadsByDateDesc);
              setRawLeads(restored);
              rawLeadsRef.current = restored;
              setSyncLoadedCount(restored.length);
              setLoadingLeads(false);
              markLeadStartupTiming('full-cache-restored', { count: restored.length });
              saveFastLeadsSnapshot(restored, userId, { userCompany, userRole, displayFields: true });
              saveLocalLeadsPreview(restored, cacheMeta?.generation, userCompany, userRole, undefined, { displayFields: true }).catch(() => {});
            } else {
              // Keep current view if fast cache already populated in memory
              setLoadingLeads(rawLeadsRef.current && rawLeadsRef.current.length > 0 ? false : true);
            }
          } catch (cacheErr) {
            console.warn("Local leads cache read error:", cacheErr);
            setLoadingLeads(rawLeadsRef.current && rawLeadsRef.current.length > 0 ? false : true);
          }
        } else {
          setLoadingLeads(rawLeadsRef.current?.length > 0 ? false : true);
        }

        // ⚡ PERF FIX & MULTI-TENANT ISOLATION:
        // Client tenants (e.g. SuPuja Creations) only download their own workspace leads.
        // New Swan Group admins download New Swan entities; agents download assigned + open leads.
        const _scope = typeof branchScopeKey !== 'undefined' && branchScopeKey ? JSON.parse(branchScopeKey) : {};
        const _isAllBranchesUser = _scope.scope === 'ALL';
        const _allowedLeadCompanies = Array.isArray(_scope.allowed) ? _scope.allowed : [];
        const SWAN_COMPANIES = ['nsmlr', 'nstlp', 'nstl', 'new swan group', 'swan agro', 'nse-1', 'nse-2', 'nse-6', 'nscpl', 'nsacpl'];
        const _safeUserEmail = typeof userEmail !== 'undefined' ? userEmail : '';
        const _isSwanWorkspace = !userCompany || SWAN_COMPANIES.includes(String(userCompany).toLowerCase().trim()) || (_safeUserEmail && _safeUserEmail.toLowerCase().endsWith('@newswangroup.com'));

        const _isAdminUser = userRole === 'admin' || userRole === 'Admin';
        const _isPrivilegedUser = _isAdminUser || Boolean(moduleAccess?.leads?.is_manager) || Boolean(globalRolePermissions?.viewAll);
        const _agentCompanyFilter = (!_isAdminUser && !_isAllBranchesUser && _allowedLeadCompanies.length > 0)
          ? _allowedLeadCompanies
          : null;
        const _agentAssignees = (!_isPrivilegedUser && (userId || userName))
          ? (typeof leadAssigneeScopeKey !== 'undefined' && leadAssigneeScopeKey ? JSON.parse(leadAssigneeScopeKey) : [userId, userName].filter(Boolean))
          : null;

        const applyLeadScope = (query) => {
          let q = query;
          if (!_isSwanWorkspace && _scope.scope === 'MULTI' && _allowedLeadCompanies.length > 1) {
            q = q.in('our_company', _allowedLeadCompanies);
          } else if (!_isSwanWorkspace && userCompany && userCompany.trim() !== '') {
            // Strict client workspace isolation (e.g. SuPuja Creations, Testing New Swan Group)
            q = q.eq('our_company', userCompany.trim());
          } else if (_agentCompanyFilter && _agentCompanyFilter.length > 0) {
            q = _agentCompanyFilter.length === 1
              ? q.eq('our_company', _agentCompanyFilter[0])
              : q.in('our_company', _agentCompanyFilter);
          } else if ((_isAdminUser || _isAllBranchesUser) && _isSwanWorkspace) {
            // New Swan Group admins & All-Branches staff strictly download New Swan Group branches/records
            const swanCompanies = _allowedLeadCompanies.length > 0 ? _allowedLeadCompanies : ['NSMLR', 'NSTLP', 'NSTL', ''];
            q = q.in('our_company', swanCompanies);
          }
          if (_agentAssignees && _agentAssignees.length > 0) {
            const orParts = ['assigned_to.is.null'];
            for (const a of _agentAssignees) {
              const clean = String(a).replace(/"/g, '').trim();
              if (clean) orParts.push(`assigned_to.eq."${clean}"`);
            }
            q = q.or(orParts.join(','));
          }
          return q;
        };

        const fetchLeadCount = async () => {
          try {
            let countQuery = supabase
              .from('leads')
              .select('*', { count: 'exact', head: true });
            countQuery = applyLeadScope(countQuery);
            const { count, error: countError } = await countQuery;
            if (countError) throw countError;
            if (Number.isSafeInteger(count)) setSyncTotalCount(count);
            return Number.isSafeInteger(count) ? count : 0;
          } catch (e) {
            console.warn("Failed to fetch leads count:", e);
            return 0;
          }
        };

        // Default to optimal 1000 pageSize to minimize HTTP requests
        let pageSize = 1000;
        try {
          const saved = localStorage.getItem('crm_config');
          if (saved) {
            const parsed = JSON.parse(saved);
            if (parsed.leadSyncChunkSize) {
              if (parsed.leadSyncChunkSize === 'all') {
                pageSize = 100000;
              } else {
                pageSize = parseInt(parsed.leadSyncChunkSize, 10) || 1000;
              }
            }
          }
        } catch (e) {
          console.error("Failed to load leadSyncChunkSize:", e);
        }

        // Cap at Supabase page size limit (1000)
        const queryPageSize = Math.min(1000, pageSize);

        let loadedLeads = [];

        // Helper function to fetch a single page of leads with retry logic
        const fetchLeadsPageWithRetry = async (p, retries = 3) => {
          for (let attempt = 1; attempt <= retries; attempt++) {
            try {
              let query = supabase
                .from('leads')
                .select('*')
                .order('created_at', { ascending: false })
                .order('id');
              query = applyLeadScope(query);
              query = query.range(p * queryPageSize, (p + 1) * queryPageSize - 1);

              const { data, error } = await query;

              if (error) throw error;
              return data || [];
            } catch (err) {
              console.warn(`Attempt ${attempt} failed for leads Page ${p}:`, err);
              if (attempt === retries) throw err;
              await new Promise(r => setTimeout(r, 1000 * attempt));
            }
          }
        };

        // Helper function to fetch a single page of notes with retry logic
        const fetchNotesPageWithRetry = async (p, notesPageSize, retries = 3) => {
          for (let attempt = 1; attempt <= retries; attempt++) {
            try {
              const { data, error } = await supabase
                .from('lead_notes')
                .select('id, lead_id, created_at, note_text, created_by')
                .order('created_at', { ascending: false })
                .range(p * notesPageSize, (p + 1) * notesPageSize - 1);

              if (error) throw error;
              return data || [];
            } catch (err) {
              console.warn(`Attempt ${attempt} failed for notes Page ${p}:`, err);
              if (attempt === retries) throw err;
              await new Promise(r => setTimeout(r, 1000 * attempt));
            }
          }
        };

        const fetchAssignedLeads = async () => {
          // Privileged users without a company filter already fetched every assignment.
          if (!userId || (!_agentCompanyFilter && _isPrivilegedUser)) return [];
          const assignees = JSON.parse(leadAssigneeScopeKey);
          if (!_agentCompanyFilter && assignees.length <= new Set([userId, userName].filter(Boolean)).size) return [];
          const assigned = [];
          for (let page = 0; page < 100; page++) {
            let assignedQuery = supabase
              .from('leads')
              .select('*')
              .in('assigned_to', assignees);
            if (!_isSwanWorkspace && _scope.scope !== 'MULTI' && userCompany && userCompany.trim() !== '') {
              assignedQuery = assignedQuery.eq('our_company', userCompany.trim());
            } else if (_agentCompanyFilter && _agentCompanyFilter.length > 0) {
              assignedQuery = _agentCompanyFilter.length === 1
                ? assignedQuery.eq('our_company', _agentCompanyFilter[0])
                : assignedQuery.in('our_company', _agentCompanyFilter);
            }
            const { data, error } = await assignedQuery
              .order('created_at', { ascending: false })
              .order('id')
              .range(page * 1000, (page + 1) * 1000 - 1);
            if (error) throw error;
            assigned.push(...(data || []));
            if (!data || data.length < 1000) break;
            if (page === 99) throw new Error('Assigned leads exceeded 100 pages');
          }
          return assigned;
        };

        if (!effectActive) return;
        // A fast snapshot contains at most 300 rows. A partial IndexedDB write
        // must never switch the first load into delta-only mode.
        const hasValidLocalCache = !forceFull && isCompleteLeadCache(cacheMeta, localCachedLeads, {
          userId, userCompany, userRole
        });

        if (hasValidLocalCache) {
          // =========================================================================
          // HIGH-EFFICIENCY DELTA SYNC (Conserves 99% Supabase Egress & Eliminates Lag)
          // =========================================================================
          const baseLeads = rawLeadsRef.current || localCachedLeads;

          const lastSyncTime = cacheMeta?.syncedAt;

          const lookbackMs = 15 * 60 * 1000;
          const deltaSince = (lastSyncTime && Number.isFinite(Date.parse(lastSyncTime)))
            ? new Date(Math.max(0, new Date(lastSyncTime).getTime() - lookbackMs)).toISOString()
            : new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();

          // Page 0 also tells us which lead columns exist without a failing schema probe.
          const fetchPage0Promise = fetchLeadsPageWithRetry(0);

          const fetchDeltaNotesPromise = (async () => {
            const allNotes = [];
            for (let page = 0; page < 100; page++) {
              const { data: chunk, error: dNoteErr } = await supabase
                .from('lead_notes')
                .select('id, lead_id, created_at, note_text, created_by')
                .gt('created_at', deltaSince)
                .order('created_at', { ascending: false })
                .order('id')
                .range(page * 1000, (page + 1) * 1000 - 1);

              if (dNoteErr) throw dNoteErr;
              allNotes.push(...(chunk || []));
              if (!chunk || chunk.length < 1000) return allNotes;
            }
            throw new Error('Delta notes exceeded 100 pages; retry without advancing sync time');
          })();

          const fetchDeltaLeadsPromise = fetchPage0Promise.then(async (page0Data) => {
            const allChangedLeads = [];
            let changeColumn = page0Data.length > 0 && Object.prototype.hasOwnProperty.call(page0Data[0], 'updated_at')
              ? 'updated_at'
              : 'created_at';
            for (let page = 0; page < 100; page++) {
              const fetchChangedPage = async (column) => {
                let deltaQuery = supabase
                  .from('leads')
                  .select('*')
                  .gt(column, deltaSince)
                  .order(column, { ascending: false })
                  .order('id');
                deltaQuery = applyLeadScope(deltaQuery);
                return deltaQuery.range(page * 1000, (page + 1) * 1000 - 1);
              };
              let { data: chunk, error: dLeadErr } = await fetchChangedPage(changeColumn);
              if (changeColumn === 'updated_at' && dLeadErr?.code === '42703') {
                changeColumn = 'created_at';
                ({ data: chunk, error: dLeadErr } = await fetchChangedPage(changeColumn));
              }
              if (dLeadErr) throw dLeadErr;
              allChangedLeads.push(...(chunk || []));
              if (!chunk || chunk.length < 1000) return allChangedLeads;
            }
            throw new Error('Delta leads exceeded 100 pages; retry without advancing sync time');
          });

          const fetchAssignedLeadsPromise = (async () => {
            try {
              return await fetchAssignedLeads();
            } catch (e) {
              console.warn("Assigned leads delta fetch error:", e);
              throw e;
            }
          })();

          const [page0Data, newNotes, newLeads, myAssignedLeads] = await Promise.all([
            fetchPage0Promise,
            fetchDeltaNotesPromise,
            fetchDeltaLeadsPromise,
            fetchAssignedLeadsPromise
          ]);

          // 5. Fetch updated leads from touched notes (in parallel batches)
          let touchedLeads = [];
          if (newNotes.length > 0) {
            const knownIds = new Set([
              ...page0Data.map(l => l.id),
              ...newLeads.map(l => l.id),
              ...myAssignedLeads.map(l => l.id)
            ]);
            const touchedIds = Array.from(new Set(newNotes.map(n => n.lead_id).filter(id => id && !knownIds.has(id))));
            if (touchedIds.length > 0) {
              const chunkPromises = [];
              for (let i = 0; i < touchedIds.length; i += 100) {
                const chunk = touchedIds.slice(i, i + 100);
                chunkPromises.push(supabase.from('leads').select('*').in('id', chunk));
              }
              try {
                const chunkResults = await Promise.all(chunkPromises);
                for (const r of chunkResults) {
                  if (Array.isArray(r.data)) {
                    touchedLeads.push(...r.data);
                  }
                }
              } catch (e) {
                console.warn("Touched leads fetch error:", e);
              }
            }
          }

          // 6. Merge cleanly: Check if any updates actually arrived from delta sync
          const hasNewLeads = newLeads.length > 0;
          const hasNewNotes = newNotes.length > 0;
          const hasTouchedLeads = touchedLeads.length > 0;
          const baseLeadMap = new Map();
          for (let i = 0; i < baseLeads.length; i++) {
            baseLeadMap.set(baseLeads[i].id, baseLeads[i]);
          }
          const hasAssignedChanges = myAssignedLeads.some(al => {
            const cur = baseLeadMap.get(al.id);
            return !cur || cur.status !== al.status || cur.assigned_to !== al.assigned_to || cur.updated_at !== al.updated_at;
          });
          const hasPage0Changes = page0Data.some(rl => {
            const cur = baseLeadMap.get(rl.id);
            return !cur || cur.status !== rl.status || cur.updated_at !== rl.updated_at;
          });

          const hasRealChanges = hasNewLeads || hasNewNotes || hasTouchedLeads || hasAssignedChanges || hasPage0Changes;

          if (!hasRealChanges) {
            // Absolutely zero changes on server: Preserve exact object references and avoid triggering full table re-render!
            networkPublished = true;
            try {
              localStorage.setItem(cacheMetaKey, JSON.stringify({
                userId, userCompany: userCompany || '', userRole, count: baseLeads.length,
                syncedAt: syncStartedAt, fullSyncedAt: cacheMeta?.fullSyncedAt || syncStartedAt,
                generation: cacheMeta?.generation || syncStartedAt
              }));
              localStorage.setItem('crm_last_lead_sync_timestamp', syncStartedAt);
              refreshStagePreview(cacheMeta.generation);
            } catch (e) {}
            return;
          }

          const leadsMap = new Map();
          for (const l of baseLeads) {
            // Retain original object references for untouched leads (avoid cloning all 45,000 rows)
            leadsMap.set(l.id, l);
          }

          // Merge recent page 0 leads (preserves existing notes)
          for (const rl of page0Data) {
            const existing = leadsMap.get(rl.id);
            if (existing) {
              leadsMap.set(rl.id, { ...existing, ...rl, lead_notes: existing.lead_notes || [] });
            } else {
              leadsMap.set(rl.id, { ...rl, lead_notes: [] });
            }
          }

          // Add brand new or updated delta leads
          for (const nl of newLeads) {
            const existing = leadsMap.get(nl.id);
            if (existing) {
              leadsMap.set(nl.id, { ...existing, ...nl, lead_notes: existing.lead_notes });
            } else {
              leadsMap.set(nl.id, { ...nl, lead_notes: [] });
            }
          }

          // Add / update assigned leads for this user
          for (const al of myAssignedLeads) {
            const existing = leadsMap.get(al.id);
            if (existing) {
              leadsMap.set(al.id, { ...existing, ...al, lead_notes: existing.lead_notes });
            } else {
              leadsMap.set(al.id, { ...al, lead_notes: [] });
            }
          }

          // Add / update touched leads from notes
          for (const tl of touchedLeads) {
            const existing = leadsMap.get(tl.id);
            if (existing) {
              leadsMap.set(tl.id, { ...existing, ...tl, lead_notes: existing.lead_notes });
            } else {
              leadsMap.set(tl.id, { ...tl, lead_notes: [] });
            }
          }

          // Merge newly arrived notes
          if (newNotes.length > 0) {
            for (const n of newNotes) {
              const targetLead = leadsMap.get(n.lead_id);
              if (targetLead) {
                const notesList = targetLead.lead_notes || [];
                if (!notesList.some(existingN => existingN.id === n.id)) {
                  targetLead.lead_notes = [n, ...notesList];
                }
              }
            }
          }

          if (!effectActive) return;
          const finalMerged = mergeLeadCacheForDisplay(Array.from(leadsMap.values()), rawLeadsRef.current, {
            protectedIds: protectedIds(), removedIds: removedDuringSync, keepMissing: false
          }).sort(sortLeadsByDateDesc);
          networkPublished = true;
          setRawLeads(finalMerged);
          rawLeadsRef.current = finalMerged;
          setSyncLoadedCount(finalMerged.length);

          saveFastLeadsSnapshot(finalMerged, userId, { userCompany, userRole, displayFields: true });

          // Fast selective persistence: Only upsert changed leads (takes ~50ms instead of 10s for 45k leads)
          try {
            const changedLeads = [
              ...page0Data,
              ...newLeads,
              ...myAssignedLeads,
              ...touchedLeads
            ].map(l => leadsMap.get(l.id)).filter(Boolean);

            if (changedLeads.length > 0 && !await upsertLeadsLocally(changedLeads)) {
              throw new Error('IndexedDB delta write did not complete');
            }
            localStorage.setItem(cacheMetaKey, JSON.stringify({
              userId, userCompany: userCompany || '', userRole, count: finalMerged.length,
              syncedAt: syncStartedAt, fullSyncedAt: cacheMeta.fullSyncedAt,
              generation: cacheMeta.generation
            }));
            localStorage.setItem('crm_last_lead_sync_timestamp', syncStartedAt);
            refreshStagePreview(cacheMeta.generation);
            saveLocalLeadsPreview(finalMerged, cacheMeta.generation, userCompany, userRole, undefined, { displayFields: true }).catch(() => {});
          } catch (e) {
            console.warn("Failed to upsert delta leads locally:", e);
          }
        } else {
          // =========================================================================
          // FULL INITIAL SYNC (Only for cold start / first time browser / empty cache)
          // =========================================================================
          // 1. Fetch Page 0 of leads first for instant UI response (top 1000 in ~250ms)
          const countPromise = fetchLeadCount();
          const page0Data = await fetchLeadsPageWithRetry(0);
          if (!effectActive) return;
          loadedLeads = [...page0Data];
          
          // Render first chunk immediately so table and dashboard display immediately
          const initialChunk = loadedLeads.map(l => ({ ...l, lead_notes: [] }));
          networkPublished = true;
          // Keep a complete (including aged) cache on screen until the full
          // replacement is available. Never shrink it to the first server page.
          if (rawLeadsRef.current.length <= initialChunk.length) {
            const firstPage = mergeLeadCacheForDisplay(initialChunk, rawLeadsRef.current, {
              protectedIds: protectedIds(), removedIds: removedDuringSync
            }).sort(sortLeadsByDateDesc);
            setRawLeads(firstPage);
            rawLeadsRef.current = firstPage;
          }
          setSyncLoadedCount(rawLeadsRef.current.length);
          setLoadingLeads(false);
          saveFastLeadsSnapshot(rawLeadsRef.current, userId, { userCompany, userRole, displayFields: true });
          // Publish the new cache generation only after the complete write.

          // 2. Fetch remaining pages of leads in parallel batches of 5 (High Concurrency Background Sync)
          const total = await countPromise;
          const numPages = total > 0 ? Math.ceil(total / queryPageSize) : 1;
          const remainingPages = Array.from({ length: numPages - 1 }, (_, i) => i + 1);
          const leadsBatchSize = 5;
          
          for (let i = 0; i < remainingPages.length; i += leadsBatchSize) {
            const batch = remainingPages.slice(i, i + leadsBatchSize);
            const batchResults = await Promise.all(batch.map(p => fetchLeadsPageWithRetry(p)));
            for (const data of batchResults) {
              if (Array.isArray(data)) {
                loadedLeads = loadedLeads.concat(data);
              }
            }
            setSyncLoadedCount(loadedLeads.length);
            // CRITICAL: Do NOT call setRawLeads here in the loop!
            // Updating rawLeads in every batch causes 10+ expensive full-table rerenders and Recharts recalculations!
          }

          // A failed count request must not turn a 1,000-row first page into a
          // supposedly complete cache.
          if (total === 0 && page0Data.length === queryPageSize) {
            for (let page = 1; page < 100; page++) {
              const data = await fetchLeadsPageWithRetry(page);
              loadedLeads = loadedLeads.concat(data);
              setSyncLoadedCount(loadedLeads.length);
              if (data.length < queryPageSize) break;
              if (page === 99) throw new Error('Lead pagination exceeded 100 pages');
            }
          }

          // Include leads assigned across company boundaries, including legacy
          // assignments stored by employee name instead of user ID.
          loadedLeads = loadedLeads.concat(await fetchAssignedLeads());

          // Deduplicate all leads once after pagination finishes
          const uniqueMap = new Map();
          for (const lead of loadedLeads) {
            if (lead && lead.id && !uniqueMap.has(lead.id)) {
              uniqueMap.set(lead.id, { ...lead, lead_notes: [] });
            }
          }
          if (!effectActive) return;
          const finalLeads = mergeLeadCacheForDisplay(Array.from(uniqueMap.values()), rawLeadsRef.current, {
            protectedIds: protectedIds(), removedIds: removedDuringSync, keepMissing: false
          }).sort(sortLeadsByDateDesc);
          setRawLeads(finalLeads);
          rawLeadsRef.current = finalLeads;
          setSyncLoadedCount(finalLeads.length);

          // Persist all fetched leads immediately to IndexedDB so cache is 100% valid on next reload!
          if (finalLeads.length > 0) {
            if (await saveLeadsLocally(finalLeads, syncStartedAt)) {
              try {
                localStorage.setItem(cacheMetaKey, JSON.stringify({
                  userId, userCompany: userCompany || '', userRole, count: finalLeads.length,
                  syncedAt: syncStartedAt, fullSyncedAt: syncStartedAt,
                  generation: syncStartedAt
                }));
                localStorage.setItem('crm_last_lead_sync_timestamp', syncStartedAt);
                refreshStagePreview(syncStartedAt);
                saveFastLeadsSnapshot(finalLeads, userId, { userCompany, userRole, displayFields: true });
                saveLocalLeadsPreview(finalLeads, syncStartedAt, userCompany, userRole, undefined, { displayFields: true }).catch(() => {});
              } catch (e) {}
            } else {
              console.warn('Full lead cache write did not complete; next load will retry full sync');
            }
          }

          // 3. Background Scoped Notes Hydration (Non-blocking: hydrate latest notes in bounded batches across workspace leads)
          try {
            const loadedLeadIds = rawLeadsRef.current.map(l => l?.id).filter(Boolean);
            const loadedLeadIdSet = new Set(loadedLeadIds);
            const collectedNotes = [];

            if (loadedLeadIds.length > 0 && loadedLeadIds.length <= 800) {
              // For smaller scoped agent lists, fetch exact notes for their visible leads in 200-ID chunks
              for (let c = 0; c < loadedLeadIds.length; c += 200) {
                if (!effectActive) break;
                const idSlice = loadedLeadIds.slice(c, c + 200);
                const { data: chunkNotes } = await supabase
                  .from('lead_notes')
                  .select('id, lead_id, created_at, note_text, created_by')
                  .in('lead_id', idSlice)
                  .order('created_at', { ascending: false })
                  .range(0, 999);
                if (Array.isArray(chunkNotes) && chunkNotes.length > 0) {
                  collectedNotes.push(...chunkNotes);
                }
              }
            } else {
              // For large 50k+ workspaces, stream up to 15 pages (15,000 recent notes) non-blockingly
              for (let nPage = 0; nPage < 15; nPage++) {
                if (!effectActive) break;
                const { data: recentNotes } = await supabase
                  .from('lead_notes')
                  .select('id, lead_id, created_at, note_text, created_by')
                  .order('created_at', { ascending: false })
                  .range(nPage * 1000, (nPage + 1) * 1000 - 1);
                if (!Array.isArray(recentNotes) || recentNotes.length === 0) break;
                for (const note of recentNotes) {
                  if (loadedLeadIdSet.size === 0 || loadedLeadIdSet.has(note.lead_id)) {
                    collectedNotes.push(note);
                  }
                }
                if (recentNotes.length < 1000) break;
              }
            }

            if (collectedNotes.length > 0) {
              const notesMap = new Map();
              for (const note of collectedNotes) {
                if (!notesMap.has(note.lead_id)) notesMap.set(note.lead_id, []);
                notesMap.get(note.lead_id).push(note);
              }

              const touchedLeads = [];
              for (const lead of rawLeadsRef.current) {
                const notes = notesMap.get(lead.id);
                if (notes) touchedLeads.push({ ...lead, lead_notes: notes });
              }
              setRawLeads(prev => {
                const withNotes = prev.map(lead => {
                  const n = notesMap.get(lead.id);
                  if (n) {
                    const updated = { ...lead, lead_notes: n };
                    return updated;
                  }
                  return lead;
                });
                rawLeadsRef.current = withNotes;
                return withNotes;
              });

              if (touchedLeads.length > 0) {
                upsertLeadsLocally(touchedLeads).catch(() => {});
              }
            }
          } catch (notesErr) {
            console.warn("Recent notes non-blocking fetch error:", notesErr);
          }
        }

      } catch (err) {
        console.warn("Lead sync failed; using local IndexedDB storage:", {
          message: err?.message || String(err),
          code: err?.code,
          details: err?.details
        });
        try {
          const localCache = await getLocalLeads();
          if (effectActive && matchesLeadCacheContext(cacheMeta, { userId, userCompany, userRole }) && localCache.length > 0) {
            const restored = mergeLeadCacheForDisplay(localCache, rawLeadsRef.current, {
              protectedIds: protectedIds(), removedIds: removedDuringSync
            }).sort(sortLeadsByDateDesc);
            rawLeadsRef.current = restored;
            setRawLeads(restored);
          }
        } catch (e) {}
      } finally {
        markLeadStartupTiming('sync-complete');
        if (effectActive) {
          setLoadingLeads(false);
          setIsSyncing(false);
        }
        leadSyncInFlightRef.current = false;
        if (pendingLeadSyncRef.current !== null) {
          const nextForceFull = pendingLeadSyncRef.current;
          pendingLeadSyncRef.current = null;
          queueMicrotask(() => loadLeadsRef.current?.(nextForceFull));
        }
      }
    }
    loadLeads();

    // Setup Realtime Subscription for CRMContainer
    const channel = supabase
      .channel('crm_container_leads')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'leads' }, (payload) => {
        const newRow = payload.new;
        if (!newRow || !newRow.id) return;
        if (leadSyncInFlightRef.current) changedDuringSync.add(newRow.id);
        upsertLeadsLocally([{ ...newRow, lead_notes: [] }]);
        setRawLeads((current) => {
          if (current.some(item => item.id === newRow.id)) return current;
          return [{ ...newRow, lead_notes: [] }, ...current];
        });
        // Publish through the company/stage/team filter below.
      })
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'leads' }, (payload) => {
        const updatedRow = payload.new;
        if (!updatedRow || !updatedRow.id) return;
        if (leadSyncInFlightRef.current) changedDuringSync.add(updatedRow.id);
        // Skip echo if lead was recently updated by this client locally (< 8 seconds ago)
        const lastLocalLeadUpdate = recentLocalUpdatesRef.current.get(updatedRow.id);
        if (lastLocalLeadUpdate && (Date.now() - lastLocalLeadUpdate < 8000)) {
          return;
        }
        setRawLeads((current) => {
          const existing = current.find(item => item.id === updatedRow.id);
          // If row in memory already has matching status, updated_at, assigned_to and deletion state, skip redundant update
          if (existing && existing.status === updatedRow.status && existing.updated_at === updatedRow.updated_at && existing.assigned_to === updatedRow.assigned_to && (existing.registration_deleted_at || null) === (updatedRow.registration_deleted_at || null)) {
            return current;
          }
          if (updatedRow.registration_deleted_at) {
            deleteLeadLocally(updatedRow.id);
            return current.filter(item => item.id !== updatedRow.id);
          }
          let target = null;
          let updated;
          if (existing) {
            updated = current.map(item => {
              if (item.id === updatedRow.id) {
                target = { ...item, ...updatedRow, lead_notes: item.lead_notes || [] };
                return target;
              }
              return item;
            });
          } else {
            target = { ...updatedRow, lead_notes: [] };
            updated = [target, ...current];
          }
          if (target) {
            upsertLeadsLocally([target]);
          }
          return updated;
        });
        // Assignment changes must pass the current visibility filter as well.
      })
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'leads' }, (payload) => {
        const deletedId = payload?.old?.id;
        if (deletedId) {
          if (leadSyncInFlightRef.current) removedDuringSync.add(deletedId);
          deleteLeadLocally(deletedId);
          setRawLeads((current) => current.filter(item => item.id !== deletedId));
          setLeads((current) => current.filter(item => item.id !== deletedId));
        }
      })
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'lead_notes' }, (payload) => {
        const incoming = payload.new;
        if (!incoming || !incoming.lead_id) return;
        // Skip echo if this lead was recently updated by this client locally (< 8 seconds ago)
        const lastLocalNoteUpdate = recentLocalUpdatesRef.current.get(incoming.lead_id);
        if (lastLocalNoteUpdate && (Date.now() - lastLocalNoteUpdate < 8000)) {
          return;
        }
        setRawLeads((current) => {
          const targetLead = current.find(item => item.id === incoming.lead_id);
          if (targetLead) {
            const existingNotes = targetLead.lead_notes || [];
            if (existingNotes.some(n => n.id === incoming.id || (n.note_text === incoming.note_text && Math.abs(new Date(n.created_at || 0) - new Date(incoming.created_at || 0)) < 3000))) {
              return current;
            }
          }
          let updatedTarget = null;
          const updated = current.map(item => {
            if (item.id !== incoming.lead_id) return item;
            const existingNotes = item.lead_notes || [];
            if (existingNotes.some(n => n.id === incoming.id)) return item;
            updatedTarget = { ...item, lead_notes: [incoming, ...existingNotes] };
            return updatedTarget;
          });
          if (updatedTarget) {
            upsertLeadsLocally([updatedTarget]);
          }
          return updated;
        });
        setLeads((current) => {
          const targetLead = current.find(item => item.id === incoming.lead_id);
          if (targetLead) {
            const existingNotes = targetLead.lead_notes || [];
            if (existingNotes.some(n => n.id === incoming.id || (n.note_text === incoming.note_text && Math.abs(new Date(n.created_at || 0) - new Date(incoming.created_at || 0)) < 3000))) {
              return current;
            }
          }
          return current.map(item => {
            if (item.id !== incoming.lead_id) return item;
            const existingNotes = item.lead_notes || [];
            if (existingNotes.some(n => n.id === incoming.id)) return item;
            return { ...item, lead_notes: [incoming, ...existingNotes] };
          });
        });
      })
      .subscribe((status) => {
        if (status === 'SUBSCRIBED' && realtimeNeedsCatchupRef.current) {
          realtimeNeedsCatchupRef.current = false;
          loadLeadsRef.current?.(false);
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
          realtimeNeedsCatchupRef.current = true;
          console.warn('Lead Realtime disconnected; delta sync will catch up on reconnect:', status);
        }
      });

    // Reactive listener for local offline actions (instant 0ms front-end table update)
    const handleOfflineQueueChanged = async () => {
      const cached = await getLocalLeads();
      if (cached && cached.length > 0) {
        setRawLeads(cached.sort(sortLeadsByDateDesc));
      }
    };

    const handleLeadsImported = (e) => {
      if (e.detail) {
        handleLeadsChangeRef.current?.(e.detail);
      }
    };

    const handleForceFullSync = async () => {
      if (typeof window !== 'undefined') {
        try {
          localStorage.setItem(`crm_leads_complete_cache_v1_${userId}`, 'null');
        } catch (e) {}
      }
      if (loadLeadsRef.current) {
        loadLeadsRef.current(true);
      }
    };

    const handleTriggerDeltaSync = () => {
      if (loadLeadsRef.current) {
        loadLeadsRef.current(false);
      }
    };

    // Background Periodic Delta Sync: every 3 minutes, silently pull delta updates into Local DB
    const deltaSyncInterval = setInterval(() => {
      if (typeof navigator !== 'undefined' && !navigator.onLine) return;
      if (loadLeadsRef.current) {
        loadLeadsRef.current(false);
      }
    }, 3 * 60 * 1000);

    window.addEventListener('crm_trigger_delta_sync', handleTriggerDeltaSync);
    window.addEventListener('supuja_offline_queue_changed', handleOfflineQueueChanged);
    window.addEventListener('crm_leads_imported', handleLeadsImported);
    window.addEventListener('crm_force_full_sync', handleForceFullSync);

    return () => {
      effectActive = false;
      pendingLeadSyncRef.current = null;
      if (loadLeadsRef.current === loadLeads) loadLeadsRef.current = null;
      clearInterval(deltaSyncInterval);
      if (saveLeadsTimeoutRef.current) clearTimeout(saveLeadsTimeoutRef.current);
      supabase.removeChannel(channel);
      window.removeEventListener('crm_trigger_delta_sync', handleTriggerDeltaSync);
      window.removeEventListener('supuja_offline_queue_changed', handleOfflineQueueChanged);
      window.removeEventListener('crm_leads_imported', handleLeadsImported);
      window.removeEventListener('crm_force_full_sync', handleForceFullSync);
    };
  }, [hasLeadsAccess, userId, userCompany, userName, userRole, leadAssigneeScopeKey, branchScopeKey, moduleAccess?.leads?.is_manager, globalRolePermissions?.viewAll]);

  const handleOfflineSyncComplete = React.useCallback(() => {
    if (loadLeadsRef.current) {
      loadLeadsRef.current(false);
    }
    if (typeof window !== 'undefined') {
      try {
        window.dispatchEvent(new CustomEvent('attendance_updated'));
      } catch {}
    }
  }, []);

  // Filter leads based on company and step assignments
  useEffect(() => {
    if (loadingLeads && (!rawLeads || rawLeads.length === 0)) return;

    if (isLocalLeadsUpdateRef.current) {
      isLocalLeadsUpdateRef.current = false;
      return; // setLeads was already updated in handleLeadsChange! Avoid 45k-row diff & bounce
    }
    
    // Exclude unconfirmed/incomplete drafts and archived Lead Deleted rows from operational CRM leads
    let preFilteredLeads = (rawLeads || []).filter(l => l && l.status !== 'DRAFT' && !l.registration_deleted_at);
    
    // 1. Apply Company Filter & Multi-Tenant Workspace Boundary (single / multi / all branches)
    const isAdminUser = userRole === 'admin' || userRole === 'Admin';
    preFilteredLeads = preFilteredLeads.filter(l => {
      const { inCompanyScope, allowDirectAssignment } = evaluateLeadCompanyScope(l.our_company, {
        isSwanWorkspace,
        userCompany,
        adminCompanyFilter,
        userBranchAccess,
        isAdmin: isAdminUser
      });
      return inCompanyScope || (allowDirectAssignment && leadAssigneeScope.has(l.assigned_to));
    });
    
    // 2. Admins always see everything (within their chosen company)
    if (isAdminUser) {
      updateLeadsIfChanged(preFilteredLeads);
      return;
    }
    
    const leadsAccess = moduleAccess?.leads || {};
    
    // 3. If manager access or viewAll permission, see everything (within their company)
    if (leadsAccess.is_manager || globalRolePermissions?.viewAll) {
      updateLeadsIfChanged(preFilteredLeads);
      return;
    }
    
    // 4. If agent access, only see leads in assigned steps AND that are either open (null) or assigned to them
    const assignedSteps = leadsAccess.assigned_steps && leadsAccess.assigned_steps.length > 0 
      ? leadsAccess.assigned_steps 
      : Object.keys(leadsAccess.sub_items || {}).filter(k => k !== 'lead_dashboard' && k !== 'hourly_work' && leadsAccess.sub_items[k]?.view === true);
    
    if (assignedSteps.length > 0) {
      const permittedStages = new Set(assignedSteps.map(step =>
        /^(?:S)?0?[1-8](?:\s*[-;:]|$)/i.test(String(step).trim()) ? getLeadStageKey(step) : step));
      if (getSubItemPermissions(moduleAccess, userRole, 'leads', '08 - Transfer to Party').view) {
        permittedStages.add('08 - Transfer to Party');
      }
      const filteredLeads = preFilteredLeads.filter(lead => {
        const leadStage = getStageFromStatus(lead.status);
        return permittedStages.has(leadStage) &&
                isLeadInAssignmentScope(lead, leadAssigneeScope);
      });
      updateLeadsIfChanged(filteredLeads);
    } else {
      // If view is true but no steps assigned, they see nothing
      updateLeadsIfChanged([]);
    }
  }, [rawLeads, loadingLeads, moduleAccess, userRole, adminCompanyFilter, userCompany, userId, userName, globalRolePermissions, leadAssigneeScope, isSwanWorkspace, userBranchAccess]);

  // Handle local updates from child components so background fetches don't overwrite them
  const handleLeadsChange = useCallback((updatedFilteredLeads) => {
    const leadsArray = Array.isArray(updatedFilteredLeads) ? updatedFilteredLeads : (updatedFilteredLeads ? [updatedFilteredLeads] : []);
    if (leadsArray.length === 0) return;

    // Track recently updated leads so subsequent Realtime broadcast doesn't re-trigger
    const now = Date.now();
    for (const l of leadsArray) {
      if (l && l.id) {
        recentLocalUpdatesRef.current.set(l.id, now);
      }
    }
    isLocalLeadsUpdateRef.current = true;

    // Invalidate probe signature so next filter run never drops this update
    prevLeadsSigRef.current = '';

    setRawLeads(prevRaw => {
      const updatedMap = new Map(leadsArray.map(l => [l.id, l]));
      const existingIds = new Set(prevRaw.map(l => l.id));
      const brandNew = leadsArray.filter(l => l && l.id && !existingIds.has(l.id));
      const updatedExisting = prevRaw.map(l => {
        if (updatedMap.has(l.id)) {
          return { ...l, ...updatedMap.get(l.id) };
        }
        return l;
      });
      const next = brandNew.length > 0 ? [...brandNew, ...updatedExisting] : updatedExisting;
      // Synchronize in-memory changes to IndexedDB so page reload preserves recent updates
      upsertLeadsLocally(leadsArray);
      return next;
    });

    setLeads(prevLeads => {
      const isVisibleUpdate = lead => {
        const admin = userRole === 'admin' || userRole === 'Admin';
        const { inCompanyScope, allowDirectAssignment } = evaluateLeadCompanyScope(lead.our_company, {
          isSwanWorkspace,
          userCompany,
          adminCompanyFilter,
          userBranchAccess,
          isAdmin: admin
        });
        if (!inCompanyScope && !(allowDirectAssignment && leadAssigneeScope.has(lead.assigned_to))) {
          return false;
        }
        if (admin) return true;
        if (moduleAccess?.leads?.is_manager || globalRolePermissions?.viewAll) return true;
        return isLeadInAssignmentScope(lead, leadAssigneeScope) &&
          getLeadStageAccess({ role: userRole, module_access: moduleAccess }, lead.status).view;
      };
      const updatedMap = new Map(leadsArray.map(l => [l.id, l]));
      const existingIds = new Set(prevLeads.map(l => l.id));
      const brandNew = leadsArray.filter(l => l && l.id && !existingIds.has(l.id) && isVisibleUpdate(l));
      const updatedExisting = [];
      for (const l of prevLeads) {
        if (updatedMap.has(l.id)) {
          const updated = { ...l, ...updatedMap.get(l.id) };
          if (isVisibleUpdate(updated)) updatedExisting.push(updated);
        } else {
          updatedExisting.push(l);
        }
      }
      return brandNew.length > 0 ? [...brandNew, ...updatedExisting] : updatedExisting;
    });
  }, [userRole, adminCompanyFilter, userCompany, moduleAccess, globalRolePermissions, leadAssigneeScope, isSwanWorkspace, userBranchAccess]);

  const handleLeadsDeleted = useCallback((deletedIds = []) => {
    const idSet = new Set((Array.isArray(deletedIds) ? deletedIds : []).filter(Boolean));
    if (idSet.size === 0) return;
    const now = Date.now();
    for (const id of idSet) {
      recentLocalUpdatesRef.current.set(id, now);
      deleteLeadLocally(id);
    }
    prevLeadsSigRef.current = '';
    setRawLeads(prev => prev.filter(l => l && !idSet.has(l.id)));
    setLeads(prev => prev.filter(l => l && !idSet.has(l.id)));
  }, []);

  const [currentTime] = useState(() => Date.now());
  React.useLayoutEffect(() => {
    handleLeadsChangeRef.current = handleLeadsChange;
  }, [handleLeadsChange]);
  const [showNotifications, setShowNotifications] = useState(false);
  const [notifPopoverPos, setNotifPopoverPos] = useState({
    isMobile: false,
    top: 58,
    left: 784,
    right: 16,
    width: 480,
    maxHeight: 732,
  });

  const updateNotifPopoverPosition = useCallback(() => {
    if (typeof window === 'undefined') return;
    const rect = bellButtonRef.current?.getBoundingClientRect?.() || null;
    const next = computeBellPopoverLayout(rect, window.innerWidth, window.innerHeight);
    setNotifPopoverPos(prev => (
      prev.isMobile === next.isMobile &&
      prev.top === next.top &&
      prev.left === next.left &&
      prev.right === next.right &&
      prev.width === next.width &&
      prev.maxHeight === next.maxHeight
        ? prev
        : next
    ));
  }, []);
  const [notifFilter, setNotifFilter] = useState('all'); // 'all' | 'yesterday' | 'today' | 'tomorrow' | 'overdue' | 'upcoming'
  const [notifSearch, setNotifSearch] = useState('');
  const [collapsedDates, setCollapsedDates] = useState(new Set());
  const [notifMainTab, setNotifMainTab] = useState('all'); // 'all' | 'checklist' | 'delegation' | 'leads' | 'recruiter' | 'complaints' | 'notices'
  const [userDelegationTasks, setUserDelegationTasks] = useState([]);
  const [userChecklistSlots, setUserChecklistSlots] = useState([]);
  const [userRecruiterAlerts, setUserRecruiterAlerts] = useState([]);
  const [userComplaintAlerts, setUserComplaintAlerts] = useState([]);
  const [userBroadcastAlerts, setUserBroadcastAlerts] = useState([]);
  const [userTaskPlannerAlerts, setUserTaskPlannerAlerts] = useState([]);
  const [userOrderDeskAlerts, setUserOrderDeskAlerts] = useState([]);
  const [userAttendanceApprovals, setUserAttendanceApprovals] = useState([]);
  const [userOrderPipelineAlerts, setUserOrderPipelineAlerts] = useState([]);
  const [userWorkflowSlaAlerts, setUserWorkflowSlaAlerts] = useState([]);
  const [userComplianceAlerts, setUserComplianceAlerts] = useState([]);
  const userChecklistSlotsRef = useRef(userChecklistSlots);
  useEffect(() => {
    userChecklistSlotsRef.current = userChecklistSlots;
  }, [userChecklistSlots]);
  const [pendingLeadToOpen, setPendingLeadToOpen] = useState(null);
  const [pendingChecklistSlot, setPendingChecklistSlot] = useState(null);
  const [activeCornerToast, setActiveCornerToast] = useState(null);
  const [activeCenterModal, setActiveCenterModal] = useState(null);
  const [showNotificationPreferencesModal, setShowNotificationPreferencesModal] = useState(false);
  const [isDesktopPromptDismissed, setIsDesktopPromptDismissed] = useState(false);
  const [browserPermission, setBrowserPermission] = useState('default');
  const [activeSearchQuery, setActiveSearchQuery] = useState('');
  const [isRefreshing, setIsRefreshing] = useState(false);

  useEffect(() => {
    if (!showNotifications || typeof window === 'undefined') return;
    const rafId = window.requestAnimationFrame(() => updateNotifPopoverPosition());
    const handleViewportSync = (e) => {
      if (e?.type === 'scroll' && typeof Node !== 'undefined' && e.target instanceof Node && notificationMenuRef.current?.contains(e.target)) {
        return;
      }
      updateNotifPopoverPosition();
    };
    const handleEscapeKey = (e) => {
      if (e.key === 'Escape' && !showNotificationPreferencesModal) {
        setShowNotifications(false);
      }
    };
    window.addEventListener('resize', handleViewportSync);
    window.addEventListener('scroll', handleViewportSync, true);
    document.addEventListener('keydown', handleEscapeKey);
    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', handleViewportSync);
      window.removeEventListener('scroll', handleViewportSync, true);
      document.removeEventListener('keydown', handleEscapeKey);
    };
  }, [showNotifications, showNotificationPreferencesModal, updateNotifPopoverPosition]);
  const [lastScreenCapture, setLastScreenCapture] = useState(null);
  const screenCaptureRequestRef = useRef(0);
  const [leadsFilterStage, setLeadsFilterStage] = useState(() => {
    return initialLeadStage;
  });
  useEffect(() => {
    if (activeTab !== 'leads' || !leadsFilterStage || leads.length === 0) return;
    const preview = getLeadStagePreview(leads, leadsFilterStage);
    stagePreviewStateRef.current = { stageKey: leadsFilterStage, leads: preview, userId, userCompany, userRole };
    if (preview.length === 0) return;
    const roster = leadPreviewRoster.current;
    const options = { displayFields: true,
      employeeNames: roster?.scope === leadPreviewRosterScope ? roster.employeeNames : undefined };
    saveFastLeadsSnapshot(preview, userId, { userCompany, userRole, stageKey: leadsFilterStage, ...options });
    saveLocalLeadsPreview(preview, undefined, userCompany, userRole, leadsFilterStage, options).catch(() => {});
  }, [leads, leadsFilterStage, activeTab, userId, userCompany, userRole, leadPreviewRosterScope]);

  useEffect(() => {
    const roster = leadPreviewRoster.current;
    if (activeTab !== 'leads' || !hasLeadsAccess || !userId || roster?.scope !== leadPreviewRosterScope) return;
    // The roster and lead sync finish independently. Enrich only the already scoped, bounded snapshots.
    const stageKeys = leadsFilterStage ? [undefined, leadsFilterStage] : [undefined];
    for (const stageKey of stageKeys) {
      const context = { userCompany, userRole, stageKey, displayFields: true };
      const preview = getFastLeadsSnapshot(userId, context);
      if (preview.length > 0) {
        saveFastLeadsSnapshot(preview, userId, { ...context, employeeNames: roster.employeeNames });
      }
    }
  }, [activeTab, hasLeadsAccess, userId, userCompany, userRole, leadPreviewRosterScope, teamMembers, isSyncing, leadsFilterStage]);
  const [isGlobalSearchOpen, setIsGlobalSearchOpen] = useState(false);

  // Global Keyboard shortcut for Intelligent Spotlight Search (Cmd+K / Ctrl+K)
  useEffect(() => {
    const handleKeyDown = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setIsGlobalSearchOpen(prev => !prev);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  // Check browser notification permission status on mount and listen for test alert preview
  useEffect(() => {
    if (typeof window !== 'undefined') {
      if ('Notification' in window) {
        setBrowserPermission(Notification.permission);
      }
      setIsDesktopPromptDismissed(localStorage.getItem('crm_desktop_notif_dismissed') === 'true');
    }

    const handleTestEvent = (e) => {
      const testPrefs = e.detail || {};
      triggerUnifiedAlert({
        id: `test_${Date.now()}`,
        type: 'test',
        title: '🔔 Alert Preview: Notifications Working!',
        subtitle: 'SPC Workspace',
        details: 'This is a live preview of your chosen popup style and sound alert settings.',
        dueTime: new Date().toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' }),
        targetTab: 'leads',
        isUrgent: true,
        forcePopupStyle: testPrefs.popupStyle
      });
    };

    const handlePushStatusUpdated = (e) => {
      const st = e?.detail?.status;
      if (st === 'granted') {
        setBrowserPermission('granted');
      } else if (st === 'denied') {
        setBrowserPermission('denied');
      } else if (typeof window !== 'undefined' && 'Notification' in window) {
        setBrowserPermission(Notification.permission);
      }
    };

    window.addEventListener('test_user_screen_alert', handleTestEvent);
    window.addEventListener('spc_push_status_updated', handlePushStatusUpdated);
    return () => {
      window.removeEventListener('test_user_screen_alert', handleTestEvent);
      window.removeEventListener('spc_push_status_updated', handlePushStatusUpdated);
    };
  }, []);

  const handleRequestDesktopPermission = async (e) => {
    if (e) e.stopPropagation();
    try {
      const { requestEnableUnifiedNotifications } = await import('./common/PushNotificationBridge');
      const res = await requestEnableUnifiedNotifications({ userId, company: userCompany || 'TNT00001' });
      const granted = res?.status === 'granted';
      if (typeof window !== 'undefined' && 'Notification' in window) {
        setBrowserPermission(granted ? 'granted' : Notification.permission);
      } else if (granted) {
        setBrowserPermission('granted');
      }
      if (granted) {
        localStorage.setItem('crm_desktop_notif_dismissed', 'true');
        setIsDesktopPromptDismissed(true);
        try {
          const existing = localStorage.getItem('crm_config');
          const parsed = existing ? JSON.parse(existing) : {};
          parsed.browserPushEnabled = true;
          localStorage.setItem('crm_config', JSON.stringify(parsed));
          window.dispatchEvent(new CustomEvent('crm_config_updated', { detail: parsed }));
        } catch (_err) {}
      }
    } catch (err) {
      console.error('Error requesting notification permission:', err);
    }
  };

  const handleDismissDesktopPrompt = (e) => {
    if (e) e.stopPropagation();
    safeLocalStorageSet('crm_desktop_notif_dismissed', 'true');
    setIsDesktopPromptDismissed(true);
  };

  // Sync stage with localStorage when it changes (initial load covered by state initializer)
  useEffect(() => {
    if (leadsFilterStage) {
      safeLocalStorageSet('crmActiveStage', leadsFilterStage);
    } else {
      safeLocalStorageRemove('crmActiveStage');
    }
  }, [leadsFilterStage]);

  useEffect(() => {
    // Sync initial sidebar collapse state only when Auto-Hide is not active
    if (readSidebarFlag('crm-sidebar-auto-hide') !== true) {
      const savedSidebar = readSidebarFlag('crm-sidebar-collapsed');
      if (savedSidebar !== null) {
        setIsSidebarCollapsed(prev => (prev !== savedSidebar ? savedSidebar : prev));
      }
    }

    // Sync initial route path and parameters on mount
    const path = window.location.pathname.replace(/^\/+|\/+$/g, '').toLowerCase();
    const params = new URLSearchParams(window.location.search);
    let tab = path || params.get('tab');
    if (tab?.startsWith('registration/')) tab = 'registration';
    if (['scorecard', 'overview', 'pipeline', 'lead-data', 'leads-data'].includes(tab)) {
      setDashboardSubTab(tab === 'pipeline' || tab === 'leads-data' ? 'lead-data' : tab);
      tab = 'dashboard';
      setAnalyticsMenuExpanded(true);
    } else if (tab && tab.startsWith('dashboard/')) {
      let sub = tab.split('/')[1];
      if (sub === 'pipeline' || sub === 'leads-data') sub = 'lead-data';
      if (sub) setDashboardSubTab(sub);
      tab = 'dashboard';
      setAnalyticsMenuExpanded(true);
    } else if (tab === 'dashboard') {
      let sub = params.get('subtab') || params.get('tab');
      if (sub === 'pipeline' || sub === 'leads-data') sub = 'lead-data';
      if (sub) setDashboardSubTab(sub);
      setAnalyticsMenuExpanded(true);
    } else if (tab === 'sessions' || tab === 'shift-monitoring' || tab === 'shift-analytics' || tab === 'breakdown') {
      tab = 'settings';
      setCurrentSettingSubTab('sessions');
    } else if (tab === 'settings' || (tab && tab.startsWith('settings/'))) {
      let sub = '';
      if (tab.startsWith('settings/')) {
        sub = tab.split('/')[1];
      } else {
        sub = params.get('setting') || (params.get('sessionTab') ? 'sessions' : null) || 'business';
      }
      const cleanSub = normalizeSettingSubTab(sub) || (sub || 'business').toLowerCase();
      tab = 'settings';
      setCurrentSettingSubTab(cleanSub);
    } else if (tab === 'location-master' || tab === 'location_territory') {
      tab = 'location_master';
    } else if (tab === 'sales-target-locations') {
      tab = 'sales_target_locations';
    } else if (tab === 'finance-gst' || tab === 'finance_gst' || (tab && (tab.startsWith('finance_gst/') || tab.startsWith('finance-gst/')))) {
      const sub = tab.includes('/') ? tab.split('/')[1] : (params.get('tab') || params.get('subtab'));
      if (sub && FINANCE_GST_SUBTAB_TITLES[sub.toLowerCase()]) {
        setFinanceGstSubTab(sub.toLowerCase());
      }
      tab = 'finance_gst';
      setFinanceGstMenuExpanded(true);
    } else if (tab === 'aiadmin' || (tab && tab.startsWith('aiadmin/'))) {
      tab = 'aiadmin';
    } else if (tab === 'aicallcenter' || (tab && tab.startsWith('aicallcenter/'))) {
      tab = 'aicallcenter';
    } else if (tab === 'party' || (tab && tab.startsWith('party/'))) {
      let sub = '';
      if (tab.startsWith('party/')) {
        sub = tab.split('/')[1];
      } else {
        sub = params.get('tab') || params.get('subtab') || params.get('step');
      }
      if (sub) {
        let cleanSub = sub.toLowerCase();
        if (cleanSub === 'r03' || cleanSub === 'party-master-report') {
          cleanSub = 'report';
          if (typeof window !== 'undefined' && window.location.pathname.toLowerCase() === '/party/r03') {
            window.history.replaceState(null, '', '/party/report');
          }
        }
        setPartySubTab(cleanSub);
      }
      tab = 'party';
      setPartyMenuExpanded(true);
    } else if (tab === 'channel_ops' || tab === 'channel-operations' || (tab && (tab.startsWith('channel-operations/') || tab.startsWith('channel_ops/')))) {
      const channelOpsTab = params.get('tab') || params.get('subtab') || params.get('step');
      let sub = '';
      if (tab.includes('/')) {
        sub = tab.split('/')[1];
      } else if (channelOpsTab) {
        sub = channelOpsTab;
      } else {
        sub = 'frequency_rules';
      }
      if (sub) {
        setChannelOpsSubTab(sub.toLowerCase());
      }
      tab = 'channel_ops';
      setChannelOpsMenuExpanded(true);
    } else if (tab === 'calladmin' || tab === 'call-admin' || (tab && (tab.startsWith('calladmin/') || tab.startsWith('call-admin/')))) {
      let sub = '';
      if (tab.includes('/')) {
        sub = tab.split('/')[1];
      } else {
        sub = params.get('tab') || params.get('subtab');
      }
      if (sub) {
        setCallAdminSubTab(sub.toLowerCase());
      }
      tab = 'calladmin';
      setCallAdminMenuExpanded(true);
    } else if (tab === 'attendance' || (tab && tab.startsWith('attendance/'))) {
      let sub = tab.startsWith('attendance/') ? tab.split('/')[1] : (params.get('tab') || params.get('subtab'));
      if (sub) {
        setAttendanceSubTab(resolveAttendanceSubTab(sub));
      }
      tab = 'attendance';
      setAttendanceMenuExpanded(true);
    } else if (tab === 'checklist' || (tab && tab.startsWith('checklist/'))) {
      let sub = tab.startsWith('checklist/') ? tab.split('/')[1] : (params.get('tab') || params.get('subtab'));
      if (sub) {
        setChecklistSubTab(sub.toLowerCase());
      }
      tab = 'checklist';
      setChecklistMenuExpanded(true);
    } else if (tab === 'delegation' || (tab && tab.startsWith('delegation/'))) {
      let sub = tab.startsWith('delegation/') ? tab.split('/')[1] : (params.get('tab') || params.get('subtab'));
      if (sub) {
        setDelegationSubTab(sub.toLowerCase());
      }
      tab = 'delegation';
      setDelegationMenuExpanded(true);
    } else if (tab === 'task_planner' || (tab && tab.startsWith('task_planner/'))) {
      let sub = tab.startsWith('task_planner/') ? tab.split('/')[1] : (params.get('tab') || params.get('subtab'));
      if (sub) {
        setTaskPlannerSubTab(sub.toLowerCase());
      }
      tab = 'task_planner';
      setTaskPlannerMenuExpanded(true);
    } else if (tab === 'field_force' || tab === 'field-force' || (tab && (tab.startsWith('field_force/') || tab.startsWith('field-force/')))) {
      let sub = tab.includes('/') ? tab.split('/')[1] : (params.get('tab') || params.get('subtab'));
      if (sub) {
        setFieldForceSubTab(resolveFieldForceSubTab(sub));
      }
      tab = 'field_force';
      setFieldForceMenuExpanded(true);
    } else if (tab === 'workflow' || tab === 'workplace' || (tab && (tab.startsWith('workflow/') || tab.startsWith('workplace/')))) {
      let sub = tab.startsWith('workflow/') ? tab.split('/')[1] : tab.startsWith('workplace/') ? tab.split('/')[1] : (params.get('tab') || params.get('subtab'));
      if (sub && ['active', 'tracker', 'trash'].includes(sub.toLowerCase())) {
        setWorkflowSubTab(sub.toLowerCase());
      }
      tab = 'workplace';
      setWorkflowMenuExpanded(true);
    } else if (['email', 'email-config', 'email_config', 'email-campaigns', 'email_campaigns'].includes(tab) || (tab && (tab.startsWith('email-config/') || tab.startsWith('email_config/') || tab.startsWith('email/')))) {
      const rawSub = tab.includes('/') ? (tab.split('/')[1] || '') : (params.get('tab') || params.get('subtab') || '');
      const cleanSub = String(rawSub || '').toLowerCase();
      if (cleanSub && ['smtp', 'templates', 'automations', 'campaigns', 'daily_digest', 'test', 'logs'].includes(cleanSub)) {
        setEmailSubTab(cleanSub);
      }
      tab = 'email_config';
      setMessageMenuExpanded(true);
      setEmailConfigMenuExpanded(true);
    } else if (['saas-master', 'saas_master', 'saas-studio', 'saas_studio', 'saasstudio'].includes(tab) || (tab && (tab.startsWith('saas-master/') || tab.startsWith('saas_master/') || tab.startsWith('saas-studio/') || tab.startsWith('saas_studio/')))) {
      let sub = '';
      if (tab.includes('/')) {
        sub = tab.split('/')[1] || '';
      } else {
        sub = params.get('tab') || params.get('subtab') || 'pricing';
      }
      if (sub) setSaasSubTab(sub.toLowerCase());
      tab = isMasterAdmin ? 'saas_master' : 'dashboard';
      if (isMasterAdmin) setSaasMenuExpanded(true);
    } else if (tab === 'config-master' || tab === 'config_master' || tab === 'configmaster' || tab === 'admin_message_config' || tab === 'admin-message-config' || tab === 'system-health' || tab === 'system_health' || (tab && (tab.startsWith('config-master/') || tab.startsWith('config_master/') || tab.startsWith('system-health/') || tab.startsWith('system_health/')))) {
      let sub = '';
      let healthSub = '';
      if (tab.startsWith('config-master/') || tab.startsWith('config_master/')) {
        const parts = tab.split('/');
        sub = parts[1] || '';
        healthSub = parts[2] || '';
      } else if (tab.startsWith('system-health/') || tab.startsWith('system_health/')) {
        sub = 'status';
        healthSub = tab.split('/')[1] || '';
      } else {
        sub = params.get('tab') || params.get('subtab') || 'messages';
        healthSub = params.get('health_tab') || '';
      }
      if (sub === 'health' || sub === 'logs' || tab === 'system-health' || tab === 'system_health') sub = 'status';
      if (sub) setConfigMasterSubTab(sub.toLowerCase());
      if (healthSub) setConfigMasterHealthSubTab(healthSub.toLowerCase());
      tab = isMasterAdmin ? 'config_master' : 'dashboard';
      if (isMasterAdmin) setConfigMasterMenuExpanded(true);
    } else if (tab === 'compliance-assets' || tab === 'compliance_assets' || (tab && (tab.startsWith('compliance_assets/') || tab.startsWith('compliance-assets/')))) {
      const sub = tab.includes('/') ? tab.split('/')[1] : (params.get('tab') || params.get('subtab'));
      if (sub && COMPLIANCE_ASSETS_SUBTAB_TITLES[sub.toLowerCase()]) {
        setComplianceAssetsSubTab(sub.toLowerCase());
      }
      tab = 'compliance_assets';
      setComplianceAssetsMenuExpanded(true);
    }
    if (tab) {
      setActiveTab(tab);
      const cat = getCategoryForTab(tab);
      if (cat) {
        setExpandedCategories(prev => {
          if (prev[cat]) return prev;
          const next = { ...prev, [cat]: true };
          saveExpandedCategories(next);
          return next;
        });
      }
      let stage = params.get('stage');
      if (stage === 'all') stage = null;
      if (stage) {
        setLeadsFilterStage(stage);
      } else if (!params.has('stage')) {
        const savedStage = localStorage.getItem('crmActiveStage');
        if (savedStage) setLeadsFilterStage(savedStage);
      }
    } else if (!params.has('stage')) {
      const savedStage = localStorage.getItem('crmActiveStage');
      if (savedStage) setLeadsFilterStage(savedStage);
    }

  }, []);

  // Listen for browser back/forward popstate events
  useEffect(() => {
    const handlePopState = () => {
      let tab = window.location.pathname.replace(/^\/+|\/+$/g, '').toLowerCase();
      const params = new URLSearchParams(window.location.search);
      if (!tab) tab = params.get('tab');
      if (tab?.startsWith('registration/')) tab = 'registration';
      if (['scorecard', 'overview', 'pipeline', 'lead-data', 'leads-data'].includes(tab)) {
        setDashboardSubTab(tab === 'pipeline' || tab === 'leads-data' ? 'lead-data' : tab);
        tab = 'dashboard';
        setAnalyticsMenuExpanded(true);
      } else if (tab && tab.startsWith('dashboard/')) {
        let sub = tab.split('/')[1];
        if (sub === 'pipeline' || sub === 'leads-data') sub = 'lead-data';
        if (sub) setDashboardSubTab(sub);
        tab = 'dashboard';
        setAnalyticsMenuExpanded(true);
      } else if (tab === 'dashboard') {
        let sub = params.get('subtab') || params.get('tab');
        if (sub === 'pipeline' || sub === 'leads-data') sub = 'lead-data';
        if (sub) setDashboardSubTab(sub);
        else setDashboardSubTab(previous => getAnalyticsChannelPage(previous) ? 'overview' : previous);
        setAnalyticsMenuExpanded(true);
      } else if (tab === 'user_management_new') {
        const sub = (params.get('tab') || params.get('subtab') || '').toLowerCase();
        setUserManagementSubTab(['user_manage', 'roles', 'hierarchy', 'sessions', 'audit'].includes(sub) ? sub : 'user_manage');
      } else if (tab === 'sessions' || tab === 'shift-monitoring' || tab === 'shift-analytics' || tab === 'breakdown') {
        tab = 'settings';
        setCurrentSettingSubTab('sessions');
      } else if (tab === 'settings' || (tab && tab.startsWith('settings/'))) {
        let sub = '';
        if (tab.startsWith('settings/')) {
          sub = tab.split('/')[1];
        } else {
          sub = params.get('setting') || (params.get('sessionTab') ? 'sessions' : null) || 'business';
        }
        const cleanSub = normalizeSettingSubTab(sub) || (sub || 'business').toLowerCase();
        tab = 'settings';
        setCurrentSettingSubTab(cleanSub);
      } else if (tab === 'location-master' || tab === 'location_territory') {
        tab = 'location_master';
      } else if (tab === 'sales-target-locations') {
        tab = 'sales_target_locations';
      } else if (tab === 'finance-gst' || tab === 'finance_gst' || (tab && (tab.startsWith('finance_gst/') || tab.startsWith('finance-gst/')))) {
        const sub = tab.includes('/') ? tab.split('/')[1] : (params.get('tab') || params.get('subtab'));
        if (sub && FINANCE_GST_SUBTAB_TITLES[sub.toLowerCase()]) {
          setFinanceGstSubTab(sub.toLowerCase());
        }
        tab = 'finance_gst';
        setFinanceGstMenuExpanded(true);
      } else if (tab === 'aiadmin' || (tab && tab.startsWith('aiadmin/'))) {
        tab = 'aiadmin';
      } else if (tab === 'aicallcenter' || (tab && tab.startsWith('aicallcenter/'))) {
        tab = 'aicallcenter';
      } else if (tab === 'party' || (tab && tab.startsWith('party/'))) {
        let sub = '';
        if (tab.startsWith('party/')) {
          sub = tab.split('/')[1];
        } else {
          sub = params.get('tab') || params.get('subtab') || params.get('step');
        }
        if (sub) {
          let cleanSub = sub.toLowerCase();
          if (cleanSub === 'r03' || cleanSub === 'party-master-report') {
            cleanSub = 'report';
            if (typeof window !== 'undefined' && window.location.pathname.toLowerCase() === '/party/r03') {
              window.history.replaceState(null, '', '/party/report');
            }
          }
          setPartySubTab(cleanSub);
        }
        tab = 'party';
        setPartyMenuExpanded(true);
      } else if (tab === 'channel_ops' || tab === 'channel-operations' || (tab && (tab.startsWith('channel-operations/') || tab.startsWith('channel_ops/')))) {
        const channelOpsTab = params.get('tab') || params.get('subtab') || params.get('step');
        let sub = '';
        if (tab.includes('/')) {
          sub = tab.split('/')[1];
        } else if (channelOpsTab) {
          sub = channelOpsTab;
        } else {
          sub = 'frequency_rules';
        }
        if (sub) {
          setChannelOpsSubTab(sub.toLowerCase());
        }
        tab = 'channel_ops';
        setChannelOpsMenuExpanded(true);
      } else if (tab === 'calladmin' || tab === 'call-admin' || (tab && (tab.startsWith('calladmin/') || tab.startsWith('call-admin/')))) {
        let sub = '';
        if (tab.includes('/')) {
          sub = tab.split('/')[1];
        } else {
          sub = params.get('tab') || params.get('subtab');
        }
        if (sub) {
          setCallAdminSubTab(sub.toLowerCase());
        }
        tab = 'calladmin';
        setCallAdminMenuExpanded(true);
      } else if (tab === 'attendance' || (tab && tab.startsWith('attendance/'))) {
        let sub = tab.startsWith('attendance/') ? tab.split('/')[1] : (params.get('tab') || params.get('subtab'));
        if (sub) {
          setAttendanceSubTab(resolveAttendanceSubTab(sub));
        }
        tab = 'attendance';
        setAttendanceMenuExpanded(true);
      } else if (tab === 'checklist' || (tab && tab.startsWith('checklist/'))) {
        let sub = tab.startsWith('checklist/') ? tab.split('/')[1] : (params.get('tab') || params.get('subtab'));
        if (sub) {
          setChecklistSubTab(sub.toLowerCase());
        }
        tab = 'checklist';
        setChecklistMenuExpanded(true);
      } else if (tab === 'delegation' || (tab && tab.startsWith('delegation/'))) {
        let sub = tab.startsWith('delegation/') ? tab.split('/')[1] : (params.get('tab') || params.get('subtab'));
        if (sub) {
          setDelegationSubTab(sub.toLowerCase());
        }
        tab = 'delegation';
        setDelegationMenuExpanded(true);
      } else if (tab === 'task_planner' || (tab && tab.startsWith('task_planner/'))) {
        let sub = tab.startsWith('task_planner/') ? tab.split('/')[1] : (params.get('tab') || params.get('subtab'));
        if (sub) {
          setTaskPlannerSubTab(sub.toLowerCase());
        }
        tab = 'task_planner';
        setTaskPlannerMenuExpanded(true);
      } else if (tab === 'field_force' || tab === 'field-force' || (tab && (tab.startsWith('field_force/') || tab.startsWith('field-force/')))) {
        let sub = tab.includes('/') ? tab.split('/')[1] : (params.get('tab') || params.get('subtab'));
        if (sub) {
          setFieldForceSubTab(resolveFieldForceSubTab(sub));
        }
        tab = 'field_force';
        setFieldForceMenuExpanded(true);
      } else if (tab === 'workflow' || tab === 'workplace' || (tab && (tab.startsWith('workflow/') || tab.startsWith('workplace/')))) {
        let sub = tab.startsWith('workflow/') ? tab.split('/')[1] : tab.startsWith('workplace/') ? tab.split('/')[1] : (params.get('tab') || params.get('subtab'));
        if (sub && ['active', 'tracker', 'trash'].includes(sub.toLowerCase())) {
          setWorkflowSubTab(sub.toLowerCase());
        }
        tab = 'workplace';
        setWorkflowMenuExpanded(true);
      } else if (tab === 'whatsapp_official' || tab === 'whatsapp-official') {
        const waSub = (params.get('wa_tab') || '').toLowerCase();
        if (waSub && ['templates', 'campaigns', 'automations', 'live_chat', 'template_sync', 'campaign_costs', 'sent_logs', 'catalog', 'allocations', 'settings'].includes(waSub)) {
          setWaOfficialSubTab(waSub);
          try { localStorage.setItem('crm_wa_official_subtab', waSub); } catch (_e) {}
        }
        tab = 'whatsapp_official';
        setMessageMenuExpanded(true);
        setWaOfficialMenuExpanded(true);
      } else if (['email', 'email-config', 'email_config', 'email-campaigns', 'email_campaigns'].includes(tab) || (tab && (tab.startsWith('email-config/') || tab.startsWith('email_config/') || tab.startsWith('email/')))) {
        const rawSub = tab.includes('/') ? (tab.split('/')[1] || '') : (params.get('tab') || params.get('subtab') || '');
        const cleanSub = String(rawSub || '').toLowerCase();
        if (cleanSub && ['smtp', 'templates', 'automations', 'campaigns', 'daily_digest', 'test', 'logs'].includes(cleanSub)) {
          setEmailSubTab(cleanSub);
        }
        tab = 'email_config';
        setMessageMenuExpanded(true);
        setEmailConfigMenuExpanded(true);
      } else if (['saas-master', 'saas_master', 'saas-studio', 'saas_studio', 'saasstudio'].includes(tab) || (tab && (tab.startsWith('saas-master/') || tab.startsWith('saas_master/') || tab.startsWith('saas-studio/') || tab.startsWith('saas_studio/')))) {
        let sub = '';
        if (tab.includes('/')) {
          sub = tab.split('/')[1] || '';
        } else {
          sub = params.get('tab') || params.get('subtab') || 'pricing';
        }
        if (sub) setSaasSubTab(sub.toLowerCase());
        tab = isMasterAdmin ? 'saas_master' : 'dashboard';
        if (isMasterAdmin) setSaasMenuExpanded(true);
      } else if (tab === 'config-master' || tab === 'config_master' || tab === 'configmaster' || tab === 'admin_message_config' || tab === 'admin-message-config' || tab === 'system-health' || tab === 'system_health' || (tab && (tab.startsWith('config-master/') || tab.startsWith('config_master/') || tab.startsWith('system-health/') || tab.startsWith('system_health/')))) {
        let sub = '';
        let healthSub = '';
        if (tab.startsWith('config-master/') || tab.startsWith('config_master/')) {
          const parts = tab.split('/');
          sub = parts[1] || '';
          healthSub = parts[2] || '';
        } else if (tab.startsWith('system-health/') || tab.startsWith('system_health/')) {
          sub = 'status';
          healthSub = tab.split('/')[1] || '';
        } else {
          sub = params.get('tab') || params.get('subtab') || 'messages';
          healthSub = params.get('health_tab') || '';
        }
        if (sub === 'health' || sub === 'logs' || tab === 'system-health' || tab === 'system_health') sub = 'status';
        if (sub) setConfigMasterSubTab(sub.toLowerCase());
        if (healthSub) setConfigMasterHealthSubTab(healthSub.toLowerCase());
        tab = isMasterAdmin ? 'config_master' : 'dashboard';
        if (isMasterAdmin) setConfigMasterMenuExpanded(true);
      } else if (tab === 'compliance-assets' || tab === 'compliance_assets' || (tab && (tab.startsWith('compliance_assets/') || tab.startsWith('compliance-assets/')))) {
        const sub = tab.includes('/') ? tab.split('/')[1] : (params.get('tab') || params.get('subtab'));
        if (sub && COMPLIANCE_ASSETS_SUBTAB_TITLES[sub.toLowerCase()]) {
          setComplianceAssetsSubTab(sub.toLowerCase());
        }
        tab = 'compliance_assets';
        setComplianceAssetsMenuExpanded(true);
      }
      
      if (!tab || tab === 'home') {
        tab = 'home';
      } else if (!tab) {
        const isAdmin = userRole === 'admin' || userRole === 'Admin';
        if (isAdmin || moduleAccess['analytics']?.view) tab = 'dashboard';
        else if (moduleAccess['new_swan_ai']?.view) tab = 'ai';
        else if (moduleAccess['callcenter']?.view) tab = 'callcenter';
        else if (moduleAccess['aiadmin']?.view) tab = 'aiadmin';
        else if (moduleAccess['aiknowledgebase']?.view) tab = 'aiknowledgebase';
        else if (moduleAccess['calladmin']?.view) tab = 'calladmin';
        else if (moduleAccess['aicallcenter']?.view) tab = 'aicallcenter';
        else {
          const firstAllowed = Object.keys(moduleAccess || {}).find(k => moduleAccess[k]?.view);
          if (firstAllowed) tab = firstAllowed;
          else tab = 'dashboard';
        }
      }
      
      setActiveTab(tab);
      const cat = getCategoryForTab(tab);
      if (cat) {
        setExpandedCategories(prev => {
          if (prev[cat]) return prev;
          const next = { ...prev, [cat]: true };
          saveExpandedCategories(next);
          return next;
        });
      }
      
      let stage = params.get('stage');
      if (stage === 'all') stage = null;
      setLeadsFilterStage(stage);
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [moduleAccess, userRole]);

  // Ensure active lead filter stage (including All Leads and S01-S08) is allowed based on granular permissions
  useEffect(() => {
    if (activeTab !== 'leads' || isMasterAdmin) return;
    const leadsAccess = moduleAccess?.['leads'];
    const isAdminUser = userRole === 'admin' || userRole === 'Admin';
    const canSeeAllLeads = Boolean(isAdminUser || leadsAccess?.is_manager || leadsAccess?.sub_items?.all_leads?.view !== false);
    const stageCandidates = (activePipelineStages && activePipelineStages.length > 0)
      ? activePipelineStages
      : ['01 - New Stage', '02 - Contact Stage', '03 - Qualification Stage', '04 - Follow Up Stage', '05 - Sales Process Stage', '06 - Conversion Stage', '07 - Final Stage', '08 - Transfer to Party'];

    const pickFirstAllowedLeadView = () => {
      if (canSeeAllLeads) return null;
      const firstStage = stageCandidates.find(stg => getSubItemPermissions(moduleAccess, userRole, 'leads', stg).view);
      if (firstStage) return firstStage;
      if (getSubItemPermissions(moduleAccess, userRole, 'leads', 'lead_dashboard').view) return 'lead_dashboard';
      if (getSubItemPermissions(moduleAccess, userRole, 'leads', 'hourly_work').view) return 'hourly_work';
      return null;
    };

    if (!leadsFilterStage) {
      if (!canSeeAllLeads) {
        const fallback = pickFirstAllowedLeadView();
        if (fallback) handleStageChange(fallback);
      }
      return;
    }

    if (leadsFilterStage === 'hourly_work') {
      if (!getSubItemPermissions(moduleAccess, userRole, 'leads', 'hourly_work').view) {
        handleStageChange(pickFirstAllowedLeadView());
      }
    } else if (leadsFilterStage === 'lead_dashboard' || leadsFilterStage === 'dashboard') {
      if (!getSubItemPermissions(moduleAccess, userRole, 'leads', 'lead_dashboard').view) {
        handleStageChange(pickFirstAllowedLeadView());
      }
    } else if (!getSubItemPermissions(moduleAccess, userRole, 'leads', leadsFilterStage).view) {
      handleStageChange(pickFirstAllowedLeadView());
    }
  }, [moduleAccess, userRole, activeTab, leadsFilterStage, isMasterAdmin, activePipelineStages]);

  // Live Active Tab Access Guard: If current active tab is revoked or unauthorized (including platform restriction), immediately switch to allowed tab
  useEffect(() => {
    if ((activeTab === 'saas_studio' || activeTab === 'saas_master' || activeTab === 'config_master') && !isMasterAdmin) {
      handleTabChange('dashboard');
      return;
    }
    if (isMasterAdmin) return;
    if (!isTabPermitted(activeTab, moduleAccess, userRole, effectiveTenantEntitlements, effectiveTenantId, userEmail)) {
      const allPossibleTabs = [
        'home', 'dashboard', 'leads', 'attendance', 'checklist', 'delegation', 'field_force',
        'registration', 'report', 'orders', 'mrp', 'mrp_against', 'recruiter', 'joining',
        'party', 'channel_ops', 'location_master', 'sales_target_locations', 'finance_gst', 'ai', 'callcenter', 'call_contacts', 'whatsapp_official',
        'whatsapp_unofficial', 'calladmin', 'aicallcenter', 'email_config', 'user_management_new',
        'team', 'admin_message_config', 'settings'
      ];
      const nextAllowedTab = allPossibleTabs.find(t => isTabPermitted(t, moduleAccess, userRole, effectiveTenantEntitlements, effectiveTenantId, userEmail));
      if (nextAllowedTab) {
        handleTabChange(nextAllowedTab);
      }
    }
  }, [moduleAccess, userRole, activeTab, isMasterAdmin, effectiveTenantEntitlements, effectiveTenantId, userEmail]);

  const handleTabChange = (tabId, explicitSubTab = null, preserveQuery = '') => {
    if (tabId === 'ai' && activeTab !== 'ai') {
      const requestId = ++screenCaptureRequestRef.current;
      setLastScreenCapture(null);
      let offscreenHost = null;
      try {
        const sourceEl = document.querySelector('.main-content') || document.body;
        const clone = sourceEl.cloneNode(true);
        const origCanvases = sourceEl.querySelectorAll('canvas');
        const clonedCanvases = clone.querySelectorAll('canvas');
        origCanvases.forEach((origCanvas, idx) => {
          const targetCanvas = clonedCanvases[idx];
          if (!targetCanvas || !origCanvas.width || !origCanvas.height) return;
          try {
            targetCanvas.width = origCanvas.width;
            targetCanvas.height = origCanvas.height;
            const ctx = targetCanvas.getContext('2d');
            if (ctx) ctx.drawImage(origCanvas, 0, 0);
          } catch (_) {}
        });
        offscreenHost = document.createElement('div');
        offscreenHost.style.position = 'fixed';
        offscreenHost.style.left = '-14000px';
        offscreenHost.style.top = '0';
        offscreenHost.style.width = `${sourceEl.offsetWidth || window.innerWidth}px`;
        offscreenHost.style.height = `${sourceEl.offsetHeight || window.innerHeight}px`;
        offscreenHost.style.overflow = 'hidden';
        offscreenHost.style.pointerEvents = 'none';
        offscreenHost.style.zIndex = '-1';
        offscreenHost.style.background = 'var(--bg-primary, #f8fafc)';
        offscreenHost.appendChild(clone);
        document.body.appendChild(offscreenHost);
      } catch (cloneErr) {
        console.warn('Previous screen DOM clone failed:', cloneErr);
        offscreenHost = null;
      }

      const captureWhenIdle = () => {
        if (screenCaptureRequestRef.current !== requestId) {
          if (offscreenHost?.parentNode) offscreenHost.parentNode.removeChild(offscreenHost);
          return;
        }
        const targetNode = offscreenHost || document.body;
        import('html2canvas')
          .then(({ default: html2canvas }) => html2canvas(targetNode, {
            scale: Math.min(window.devicePixelRatio || 1, 1.35),
            useCORS: true,
            logging: false
          }))
          .then(canvas => {
            if (screenCaptureRequestRef.current === requestId) {
              setLastScreenCapture(canvas.toDataURL('image/jpeg', 0.7));
            }
          })
          .catch(err => console.warn('Screenshot capture failed:', err))
          .finally(() => {
            if (offscreenHost?.parentNode) offscreenHost.parentNode.removeChild(offscreenHost);
          });
      };
      window.setTimeout(captureWhenIdle, 40);
    } else if (tabId !== 'ai') {
      screenCaptureRequestRef.current += 1;
      setLastScreenCapture(null);
    }

    if (tabId === 'home') {
      setActiveTab('home');
      window.history.pushState(null, '', '/home');
      if (window.innerWidth <= 768) setIsSidebarOpen(false);
      return;
    }

    if (tabId === 'dashboard') {
      if (!isTabPermitted('dashboard', moduleAccess, userRole)) return;
      setActiveTab('dashboard');
      if (activeTab !== 'dashboard') {
        setAnalyticsMenuExpanded(true);
      }
      const targetSub = selectedAnalyticsChannelPage && !allowedAnalyticsChannelPages.includes(selectedAnalyticsChannelPage)
        ? 'overview'
        : dashboardSubTab || 'overview';
      let path = `/dashboard?tab=${targetSub}`;
      if (targetSub === 'overview') path = '/dashboard';
      else if (targetSub === 'scorecard') path = '/scorecard';
      else if (targetSub === 'lead-data') path = '/lead-data';
      else if (selectedAnalyticsChannelPage) path = `/dashboard/${targetSub}`;
      if (selectedAnalyticsChannelPage && targetSub === 'overview') setDashboardSubTab(targetSub);
      window.history.pushState(null, '', path);
      if (window.innerWidth <= 768) setIsSidebarOpen(false);
      return;
    }

    if (['scorecard', 'overview', 'pipeline', 'lead-data', 'leads-data'].includes(tabId)) {
      if (!isTabPermitted('dashboard', moduleAccess, userRole)) return;
      const canonical = (tabId === 'pipeline' || tabId === 'leads-data') ? 'lead-data' : tabId;
      setActiveTab('dashboard');
      setDashboardSubTab(canonical);
      setAnalyticsMenuExpanded(true);
      window.history.pushState(null, '', `/${canonical}`);
      if (window.innerWidth <= 768) {
        setIsSidebarOpen(false);
      }
      return;
    }

    if (tabId === 'user_management_new') {
      setActiveTab(tabId);
      window.history.pushState(null, '', `/user_management_new?tab=${userManagementSubTab}`);
      if (window.innerWidth <= 768) setIsSidebarOpen(false);
      return;
    }

    if (tabId === 'aiadmin') {
      setActiveTab('aiadmin');
      window.history.pushState(null, '', '/aiadmin/models');
      if (window.innerWidth <= 768) setIsSidebarOpen(false);
      return;
    }

    if (tabId === 'aicallcenter' || (tabId && tabId.startsWith('aicallcenter/'))) {
      if (!isTabPermitted('aicallcenter', moduleAccess, userRole, effectiveTenantEntitlements, effectiveTenantId, userEmail)) return;
      setActiveTab('aicallcenter');
      const subSeg = explicitSubTab || (tabId.startsWith('aicallcenter/') ? tabId.slice('aicallcenter/'.length) : '');
      const currentPath = window.location.pathname;
      const currentUrl = currentPath + window.location.search;
      const targetUrl = subSeg
        ? `/aicallcenter/${subSeg}`
        : (currentPath.toLowerCase().startsWith('/aicallcenter/') ? currentUrl : '/aicallcenter/dashboard');
      if (targetUrl !== currentUrl) window.history.pushState(null, '', targetUrl);
      if (window.innerWidth <= 768) setIsSidebarOpen(false);
      return;
    }

    if (tabId === 'calladmin') {
      setActiveTab('calladmin');
      const targetSub = explicitSubTab || callAdminSubTab || 'agents';
      if (explicitSubTab) {
        setCallAdminSubTab(targetSub);
        setCallAdminMenuExpanded(true);
      }
      window.history.pushState(null, '', `/calladmin?tab=${targetSub}`);
      if (window.innerWidth <= 768) {
        setIsSidebarOpen(false);
      }
      return;
    }

    if (tabId === 'party') {
      setActiveTab('party');
      const rawSub = explicitSubTab || partySubTab || 's00';
      const cleanTarget = (rawSub === 'r03' || rawSub === 'party-master-report') ? 'report' : rawSub;
      if (explicitSubTab) {
        setPartySubTab(cleanTarget);
        setPartyMenuExpanded(true);
      }
      window.history.pushState(null, '', `/party/${cleanTarget}`);
      if (window.innerWidth <= 768) {
        setIsSidebarOpen(false);
      }
      return;
    }

    if (tabId === 'channel_ops' || tabId === 'channel-operations') {
      setActiveTab('channel_ops');
      const targetSub = explicitSubTab || channelOpsSubTab || 'frequency_rules';
      if (explicitSubTab) {
        setChannelOpsSubTab(targetSub);
        setChannelOpsMenuExpanded(true);
      }
      window.history.pushState(null, '', `/channel-operations/${targetSub}`);
      if (window.innerWidth <= 768) {
        setIsSidebarOpen(false);
      }
      return;
    }

    if (tabId === 'saas_master' || tabId === 'saas_studio') {
      if (!isMasterAdmin) return;
      setActiveTab('saas_master');
      const targetSub = saasSubTab || 'pricing';
      window.history.pushState(null, '', `/saas-master/${targetSub}`);
      if (window.innerWidth <= 768) {
        setIsSidebarOpen(false);
      }
      return;
    }

    if (tabId === 'config_master') {
      if (!isMasterAdmin) return;
      setActiveTab('config_master');
      const targetSub = configMasterSubTab || 'messages';
      window.history.pushState(null, '', `/config-master/${targetSub}`);
      if (window.innerWidth <= 768) {
        setIsSidebarOpen(false);
      }
      return;
    }

    if (tabId === 'admin_message_config') {
      if (!isMasterAdmin) return;
      handleConfigMasterSubTabChange('messages');
      return;
    }

    if (tabId === 'offline_rule' && isMasterAdmin) {
      handleConfigMasterSubTabChange('offline_rule');
      return;
    }

    if (tabId === 'public_users' && isMasterAdmin) {
      handleConfigMasterSubTabChange('public_users');
      return;
    }

    if (tabId === 'workplace' || tabId === 'workflow') {
      if (!isMasterAdmin) return;
      setActiveTab('workplace');
      const targetSub = workflowSubTab || 'active';
      window.history.pushState(null, '', `/workflow?tab=${targetSub}`);
      if (window.innerWidth <= 768) {
        setIsSidebarOpen(false);
      }
      return;
    }

    if (tabId === 'whatsapp_official' || tabId === 'whatsapp-official') {
      setActiveTab('whatsapp_official');
      const targetSub = waOfficialSubTab || 'templates';
      window.history.pushState(null, '', `/whatsapp_official?wa_tab=${targetSub}`);
      if (window.innerWidth <= 768) {
        setIsSidebarOpen(false);
      }
      return;
    }

    if (tabId === 'email_config' || tabId === 'email' || tabId === 'email-config') {
      setActiveTab('email_config');
      const targetSub = emailSubTab || 'smtp';
      window.history.pushState(null, '', `/email-config?tab=${targetSub}`);
      if (window.innerWidth <= 768) {
        setIsSidebarOpen(false);
      }
      return;
    }

    if (tabId === 'settings') {
      if (explicitSubTab) {
        handleSettingSubTabChange(explicitSubTab);
        return;
      }
      setActiveTab('settings');
      const targetSub = currentSettingSubTab || 'business';
      const targetUrl = targetSub === INTEGRATION_PAGE.id
        ? integrationTabHref(activeIntegrationSubTab)
        : `/settings/${targetSub}`;
      window.history.pushState(null, '', targetUrl);
      if (window.innerWidth <= 768) {
        setIsSidebarOpen(false);
      }
      return;
    }

    if (tabId === 'field_force' || tabId === 'field-force') {
      setActiveTab('field_force');
      const targetSub = explicitSubTab ? resolveFieldForceSubTab(explicitSubTab) : (fieldForceSubTab || 'mobile_dashboard');
      if (explicitSubTab) {
        setFieldForceSubTab(targetSub);
        setFieldForceMenuExpanded(true);
      }
      window.history.pushState(null, '', `/field_force?tab=${targetSub}`);
      if (window.innerWidth <= 768) {
        setIsSidebarOpen(false);
      }
      return;
    }

    if (tabId === 'attendance') {
      setActiveTab('attendance');
      const targetSub = explicitSubTab ? resolveAttendanceSubTab(explicitSubTab) : (attendanceSubTab || 'my_attendance');
      if (explicitSubTab) {
        setAttendanceSubTab(targetSub);
        setAttendanceMenuExpanded(true);
      }
      window.history.pushState(null, '', `/attendance?tab=${targetSub}`);
      if (window.innerWidth <= 768) {
        setIsSidebarOpen(false);
      }
      return;
    }

    if (tabId === 'task_planner') {
      setActiveTab('task_planner');
      const targetSub = explicitSubTab || taskPlannerSubTab || 'day';
      if (explicitSubTab) {
        setTaskPlannerSubTab(targetSub);
        setTaskPlannerMenuExpanded(true);
      }
      window.history.pushState(null, '', `/task_planner?tab=${targetSub}`);
      if (window.innerWidth <= 768) {
        setIsSidebarOpen(false);
      }
      return;
    }

    if (tabId === 'compliance_assets' || tabId === 'compliance-assets') {
      const rawSub = String(explicitSubTab || '').toLowerCase();
      const targetSub = explicitSubTab
        ? (COMPLIANCE_ASSETS_SUBTAB_TITLES[rawSub] ? rawSub : 'dashboard')
        : (complianceAssetsSubTab || 'dashboard');
      setActiveTab('compliance_assets');
      setVisitedTabs(prev => new Set(prev).add('compliance_assets'));
      if (explicitSubTab) {
        setComplianceAssetsSubTab(targetSub);
        setComplianceAssetsMenuExpanded(true);
      }
      const qsSuffix = preserveQuery && String(preserveQuery).startsWith('?') ? preserveQuery : '';
      window.history.pushState(null, '', `/compliance-assets/${targetSub}${qsSuffix}`);
      if (window.innerWidth <= 768) {
        setIsSidebarOpen(false);
      }
      return;
    }

    if (tabId === 'checklist' && explicitSubTab) {
      setChecklistSubTab(explicitSubTab);
      setChecklistMenuExpanded(true);
    } else if (tabId === 'delegation' && explicitSubTab) {
      setDelegationSubTab(explicitSubTab);
      setDelegationMenuExpanded(true);
    }

    setActiveTab(tabId);
    
    const qsSuffix = preserveQuery && String(preserveQuery).startsWith('?') ? preserveQuery : '';
    const newPath = `/${tabId}${qsSuffix}`;
    
    // Update URL instantly using native History API with a clean slate
    window.history.pushState(null, '', newPath);
    
    if (window.innerWidth <= 768) {
      setIsSidebarOpen(false);
    }
  };

  const handleTabChangeRef = useRef(handleTabChange);
  handleTabChangeRef.current = handleTabChange;
  const navigateFromRawUrlRef = useRef(null);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;

    const navigateFromRawUrl = (rawUrl) => {
      try {
        const clean = String(rawUrl || '').trim();
        if (!clean) return false;
        const parsed = clean.startsWith('http')
          ? new URL(clean)
          : new URL(clean.startsWith('/') ? clean : `/${clean}`, window.location.origin);
        if (parsed.origin !== window.location.origin) return false;
        const parts = parsed.pathname.replace(/^\/+|\/+$/g, '').split('/').filter(Boolean);
        const seg0 = (parts[0] || 'home').toLowerCase();
        const seg1 = (parts[1] || '').toLowerCase();
        const subParam = (
          parsed.searchParams.get('tab')
          || parsed.searchParams.get('subtab')
          || parsed.searchParams.get('step')
          || seg1
          || ''
        ).trim().toLowerCase();

        const qParam = (parsed.searchParams.get('q') || '').trim();
        const filterParam = (parsed.searchParams.get('filter') || '').trim();
        const stageParam = (parsed.searchParams.get('stage') || '').trim();
        const leadIdParam = (parsed.searchParams.get('leadId') || '').trim();
        const taskIdParam = (parsed.searchParams.get('taskId') || '').trim();
        const templateIdParam = (parsed.searchParams.get('templateId') || '').trim();
        const periodKeyParam = (parsed.searchParams.get('periodKey') || '').trim();
        const complaintIdParam = (parsed.searchParams.get('complaintId') || '').trim();
        const ticketParam = (parsed.searchParams.get('ticket') || '').trim();
        const orderNoParam = (parsed.searchParams.get('orderNo') || '').trim();
        const partyIdParam = (parsed.searchParams.get('partyId') || '').trim();
        const candidateIdParam = (parsed.searchParams.get('candidateId') || '').trim();
        const positionIdParam = (parsed.searchParams.get('positionId') || '').trim();
        const requestIdParam = (parsed.searchParams.get('requestId') || '').trim();
        const instanceIdParam = (parsed.searchParams.get('instanceId') || '').trim();
        const dateParam = (parsed.searchParams.get('date') || '').trim();
        const openChatParam = (parsed.searchParams.get('openChat') || '').trim();
        const openBellParam = (parsed.searchParams.get('openBell') || '').trim();
        const broadcastIdParam = (parsed.searchParams.get('broadcastId') || '').trim();
        const multiStageParam = (parsed.searchParams.get('multiStage') || '').trim();

        const { moduleAccess: ma, userRole: ur, isAdmin: adm } = deepLinkContextRef.current || {};

        if (openBellParam === 'broadcasts' || openBellParam === 'notices' || broadcastIdParam) {
          setNotifMainTab('notices');
          setShowNotifications(true);
          return true;
        }

        const aliasMap = {
          'channel-operations': 'channel_ops',
          'field-force': 'field_force',
          'task-planner': 'task_planner',
          'call-admin': 'calladmin',
          'user-management': 'user_management_new',
          'location-master': 'location_master',
          'workflow': 'workplace',
          'compliance-assets': 'compliance_assets'
        };
        const mapped = aliasMap[seg0] || seg0;
        const validTabs = new Set([
          'home', 'dashboard', 'analytics', 'scorecard', 'overview', 'pipeline', 'lead-data',
          'leads', 'registration', 'report', 'checklist', 'delegation', 'task_planner',
          'attendance', 'recruiter', 'joining', 'channel_ops', 'party', 'field_force',
          'workplace', 'callcenter', 'calladmin', 'aicallcenter', 'ai', 'new_swan_ai',
          'aiadmin', 'aiknowledgebase', 'mrp', 'mrp_against', 'team', 'user_management_new',
          'location_master', 'settings', 'compliance_assets'
        ]);
        if (!validTabs.has(mapped)) return false;

        setShowNotifications(false);

        if (mapped === 'leads') {
          const leadsAccess = ma?.['leads'];
          const canSeeAllLeads = Boolean(adm || leadsAccess?.is_manager || leadsAccess?.sub_items?.all_leads?.view !== false);
          const assignedSteps = Array.isArray(leadsAccess?.assigned_steps)
            ? leadsAccess.assigned_steps
            : (Array.isArray(leadsAccess?.steps) ? leadsAccess.steps : []);
          const permittedStageList = assignedSteps
            .map((st) => (/^(?:S)?0?[1-8](?:\s*[-;:]|$)/i.test(String(st).trim()) ? getLeadStageKey(st) : st))
            .filter(Boolean);

          let resolvedStage = stageParam ? getStageFromStatus(stageParam) : null;
          if (!canSeeAllLeads && permittedStageList.length > 0) {
            if (!resolvedStage || !permittedStageList.includes(resolvedStage)) {
              resolvedStage = permittedStageList[0];
            }
          } else if (multiStageParam === '1' && canSeeAllLeads && !leadIdParam) {
            resolvedStage = null;
          }

          if (resolvedStage) {
            setLeadsFilterStage(resolvedStage);
            try { localStorage.setItem('crmActiveStage', resolvedStage); } catch {}
          } else {
            setLeadsFilterStage(null);
            try { localStorage.removeItem('crmActiveStage'); } catch {}
          }
          setLeadDataExpanded(true);
          if (qParam) setActiveSearchQuery(qParam);

          storePendingModuleFilter('leads', {
            stage: resolvedStage || '',
            filter: filterParam,
            q: qParam,
            leadId: leadIdParam
          });

          const matchedLead = (leadsRef.current || []).find(
            (l) => (leadIdParam && String(l.id) === String(leadIdParam)) || (qParam && (l.lead_ref_id === qParam || l.phone === qParam))
          );
          if (matchedLead) {
            setPendingLeadToOpen(matchedLead);
            window.dispatchEvent(new CustomEvent('open_lead_details', {
              detail: { leadId: matchedLead.id, leadRefId: matchedLead.lead_ref_id, lead: matchedLead }
            }));
          } else if (leadIdParam) {
            const stub = { id: leadIdParam, lead_ref_id: qParam, phone: qParam, status: stageParam || '' };
            setPendingLeadToOpen(stub);
            window.dispatchEvent(new CustomEvent('open_lead_details', {
              detail: { leadId: leadIdParam, leadRefId: qParam, lead: stub }
            }));
          }

          handleTabChangeRef.current('leads', null, parsed.search);
          return true;
        }

        if (mapped === 'recruiter') {
          const recStage = stageParam ? stageParam.toUpperCase() : (subParam || 'all_stages');
          setRecruiterFilterStage(recStage);
          setRecruiterMenuExpanded(true);
          storePendingModuleFilter('recruiter', {
            stage: recStage,
            candidateId: candidateIdParam,
            positionId: positionIdParam,
            q: qParam,
            filter: filterParam
          });
          handleTabChangeRef.current('recruiter', null, parsed.search);
          return true;
        }

        if (mapped === 'channel_ops') {
          const cSub = subParam || 'order_followup';
          if (cSub === 'complaints') {
            if (stageParam) setComplaintStageFilter(stageParam.toUpperCase());
            storePendingModuleFilter('complaints', {
              stage: stageParam ? stageParam.toUpperCase() : '',
              complaintId: complaintIdParam,
              ticket: ticketParam,
              q: ticketParam || qParam,
              filter: filterParam
            });
          } else if (cSub === 'order_followup') {
            storePendingModuleFilter('order_followup', {
              partyId: partyIdParam,
              q: qParam,
              filter: filterParam
            });
          } else if (cSub === 'order_pipeline') {
            if (stageParam) setOrderPipelineStage(stageParam.toUpperCase());
            storePendingModuleFilter('order_pipeline', {
              stage: stageParam ? stageParam.toUpperCase() : '',
              orderNo: orderNoParam || qParam,
              q: orderNoParam || qParam,
              filter: filterParam
            });
          }
          handleTabChangeRef.current('channel_ops', cSub, parsed.search);
          return true;
        }

        if (mapped === 'delegation') {
          const dSub = subParam || 'to_me';
          storePendingModuleFilter('delegation', {
            tab: dSub,
            taskId: taskIdParam,
            q: qParam,
            filter: filterParam,
            openChat: openChatParam === '1'
          });
          handleTabChangeRef.current('delegation', dSub, parsed.search);
          if (taskIdParam) {
            window.dispatchEvent(new CustomEvent('open_delegation_task', {
              detail: { id: taskIdParam, openChat: openChatParam === '1' }
            }));
          }
          return true;
        }

        if (mapped === 'checklist') {
          const chkSub = subParam || 'my_checklists';
          storePendingModuleFilter('checklist', {
            tab: chkSub,
            templateId: templateIdParam,
            periodKey: periodKeyParam,
            filter: filterParam
          });
          if (templateIdParam) {
            const slotObj = { templateId: templateIdParam, periodKey: periodKeyParam };
            setPendingChecklistSlot(slotObj);
            window.dispatchEvent(new CustomEvent('open_checklist_slot', { detail: slotObj }));
          }
          handleTabChangeRef.current('checklist', chkSub, parsed.search);
          return true;
        }

        if (mapped === 'task_planner') {
          const tpSub = subParam || 'day';
          storePendingModuleFilter('task_planner', {
            tab: tpSub,
            date: dateParam,
            itemId: parsed.searchParams.get('itemId') || '',
            q: qParam,
            filter: filterParam
          });
          handleTabChangeRef.current('task_planner', tpSub, parsed.search);
          return true;
        }

        if (mapped === 'attendance') {
          const requestedAttSub = subParam || 'my_attendance';
          const canAttSub = getSubItemPermissions(ma, ur, 'attendance', requestedAttSub).view;
          const resolvedAttSub = resolveAttendanceSubTab(canAttSub ? requestedAttSub : 'my_attendance');
          storePendingModuleFilter('attendance', {
            tab: resolvedAttSub,
            filter: filterParam,
            requestId: requestIdParam,
            q: qParam
          });
          handleTabChangeRef.current('attendance', resolvedAttSub, parsed.search);
          return true;
        }

        if (mapped === 'field_force') {
          const requestedFfSub = subParam || 'task_manager';
          const canFfSub = getSubItemPermissions(ma, ur, 'field_force', requestedFfSub).view;
          const resolvedFfSub = resolveFieldForceSubTab(canFfSub ? requestedFfSub : 'mobile_dashboard');
          storePendingModuleFilter('field_force', {
            tab: resolvedFfSub,
            taskId: taskIdParam,
            complaintId: complaintIdParam,
            q: qParam,
            filter: filterParam
          });
          handleTabChangeRef.current('field_force', resolvedFfSub, parsed.search);
          return true;
        }

        if (mapped === 'party') {
          const pSub = subParam || 's00';
          storePendingModuleFilter('party', {
            stage: pSub,
            partyId: partyIdParam,
            q: qParam
          });
          handleTabChangeRef.current('party', pSub, parsed.search);
          return true;
        }

        if (mapped === 'workplace') {
          const wfSub = subParam || 'tracker';
          storePendingModuleFilter('workplace', {
            tab: wfSub,
            instanceId: instanceIdParam,
            q: qParam,
            filter: filterParam
          });
          handleTabChangeRef.current('workplace', wfSub, parsed.search);
          return true;
        }

        handleTabChangeRef.current(mapped, subParam || null, parsed.search);
        return true;
      } catch {}
      return false;
    };

    navigateFromRawUrlRef.current = navigateFromRawUrl;

    const consumePendingNotificationRoute = (route = '') => {
      let pending = '';
      try {
        pending = window.localStorage?.getItem('spc_pending_notification_route') || '';
        if (pending && (!route || pending === route)) {
          window.localStorage.removeItem('spc_pending_notification_route');
        }
      } catch {}
      const target = route || pending;
      if (target) {
        navigateFromRawUrl(target);
      }
    };

    consumePendingNotificationRoute();
    const retryTimers = [
      window.setTimeout(consumePendingNotificationRoute, 700),
      window.setTimeout(consumePendingNotificationRoute, 2000),
      window.setTimeout(consumePendingNotificationRoute, 4500)
    ];

    const onNativeRoute = (e) => {
      consumePendingNotificationRoute(e?.detail?.url || e?.detail?.route || '');
    };
    const onSwMessage = (e) => {
      if (e?.data?.type !== 'SPC_NOTIFICATION_NAVIGATE') return;
      const reply = e.ports?.[0];
      if (!reply) {
        navigateFromRawUrl(e.data.url);
        return;
      }
      const handled = Date.now() < e.data.expiresAt && navigateFromRawUrl(e.data.url);
      try { reply.postMessage({ handled }); } catch {}
    };
    const onVisibilityOrFocus = () => {
      if (document.visibilityState !== 'hidden') {
        consumePendingNotificationRoute();
      }
    };

    window.addEventListener('spc_native_route', onNativeRoute);
    window.addEventListener('focus', onVisibilityOrFocus);
    document.addEventListener('visibilitychange', onVisibilityOrFocus);
    navigator.serviceWorker?.addEventListener?.('message', onSwMessage);
    return () => {
      retryTimers.forEach((id) => window.clearTimeout(id));
      window.removeEventListener('spc_native_route', onNativeRoute);
      window.removeEventListener('focus', onVisibilityOrFocus);
      document.removeEventListener('visibilitychange', onVisibilityOrFocus);
      navigator.serviceWorker?.removeEventListener?.('message', onSwMessage);
    };
  }, []);

  const handleSettingSubTabChange = (subTabId) => {
    if (INTEGRATION_PAGE_IDS.includes(subTabId)) {
      setCurrentSettingSubTab(INTEGRATION_PAGE.id);
      setActiveIntegrationSubTab(subTabId);
      if (activeTab !== 'settings') {
        setActiveTab('settings');
      }
      const currentPathClean = typeof window !== 'undefined'
        ? window.location.pathname.replace(/^\/+|\/+$/g, '').toLowerCase()
        : '';
      const currentSubSeg = currentPathClean.startsWith('settings/') ? currentPathClean.split('/')[1] : '';
      const preserveSearch = INTEGRATION_PAGE_IDS.includes(currentSubSeg) ? window.location.search : '';
      const newPath = integrationTabHref(subTabId, preserveSearch);
      window.history.pushState(null, '', newPath);
      window.dispatchEvent(new CustomEvent('setting_subtab_change', { detail: subTabId }));
      if (window.innerWidth <= 768) {
        setIsSidebarOpen(false);
      }
      return;
    }

    const cleanSub = normalizeSettingSubTab(subTabId) || subTabId;

    setCurrentSettingSubTab(cleanSub);
    if (activeTab !== 'settings') {
      setActiveTab('settings');
    }
    const newPath = `/settings/${cleanSub}`;
    window.history.pushState(null, '', newPath);
    window.dispatchEvent(new CustomEvent('setting_subtab_change', { detail: cleanSub }));
    
    if (window.innerWidth <= 768) {
      setIsSidebarOpen(false);
    }
  };

  const handleAttendanceSubTabChange = (subTabId) => {
    const isPermitted = getSubItemPermissions(moduleAccess, userRole, 'attendance', subTabId).view;
    const targetSub = resolveAttendanceSubTab(isPermitted ? subTabId : 'my_attendance');
    setAttendanceSubTab(targetSub);
    if (activeTab !== 'attendance') {
      setActiveTab('attendance');
    }
    const newPath = `/attendance?tab=${targetSub}`;
    window.history.pushState(null, '', newPath);
    
    if (window.innerWidth <= 768) {
      setIsSidebarOpen(false);
    }
  };

  const handleAnalyticsSubTabChange = (subTabId) => {
    const canonical = (subTabId === 'pipeline' || subTabId === 'leads-data') ? 'lead-data' : subTabId;
    const channelPage = getAnalyticsChannelPage(canonical);
    if (channelPage && !allowedAnalyticsChannelPages.includes(channelPage)) return;
    setDashboardSubTab(canonical);
    if (activeTab !== 'dashboard') {
      setActiveTab('dashboard');
    }
    setAnalyticsMenuExpanded(true);
    let newPath = `/dashboard?tab=${canonical}`;
    if (canonical === 'overview') newPath = '/dashboard';
    else if (canonical === 'scorecard') newPath = '/scorecard';
    else if (canonical === 'lead-data') newPath = '/lead-data';
    else if (channelPage) newPath = `/dashboard/${canonical}`;
    window.history.pushState(null, '', newPath);
    
    if (window.innerWidth <= 768) {
      setIsSidebarOpen(false);
    }
  };

  const handleChecklistSubTabChange = (subTabId) => {
    setChecklistSubTab(subTabId);
    if (activeTab !== 'checklist') {
      setActiveTab('checklist');
    }
    const newPath = `/checklist?tab=${subTabId}`;
    window.history.pushState(null, '', newPath);
    
    if (window.innerWidth <= 768) {
      setIsSidebarOpen(false);
    }
  };

  const handleDelegationSubTabChange = (subTabId) => {
    setDelegationSubTab(subTabId);
    if (activeTab !== 'delegation') {
      setActiveTab('delegation');
    }
    const newPath = `/delegation?tab=${subTabId}`;
    window.history.pushState(null, '', newPath);
    
    if (window.innerWidth <= 768) {
      setIsSidebarOpen(false);
    }
  };

  const handleTaskPlannerSubTabChange = (subTabId) => {
    setTaskPlannerSubTab(subTabId);
    if (activeTab !== 'task_planner') {
      setActiveTab('task_planner');
    }
    const newPath = `/task_planner?tab=${subTabId}`;
    window.history.pushState(null, '', newPath);
    
    if (window.innerWidth <= 768) {
      setIsSidebarOpen(false);
    }
  };

  const handleWorkflowSubTabChange = (subTabId) => {
    setWorkflowSubTab(subTabId);
    if (activeTab !== 'workplace') {
      setActiveTab('workplace');
    }
    const newPath = `/workflow?tab=${subTabId}`;
    window.history.pushState(null, '', newPath);
    
    if (window.innerWidth <= 768) {
      setIsSidebarOpen(false);
    }
  };

  const handleWaOfficialSubTabChange = (subTabId) => {
    setWaOfficialSubTab(subTabId);
    try { localStorage.setItem('crm_wa_official_subtab', subTabId); } catch (_e) {}
    if (activeTab !== 'whatsapp_official') {
      setActiveTab('whatsapp_official');
    }
    const newPath = `/whatsapp_official?wa_tab=${subTabId}`;
    window.history.pushState(null, '', newPath);
    if (window.innerWidth <= 768) {
      setIsSidebarOpen(false);
    }
  };

  const handleEmailSubTabChange = (subTabId) => {
    setEmailSubTab(subTabId);
    if (activeTab !== 'email_config') {
      setActiveTab('email_config');
    }
    const newPath = `/email-config?tab=${subTabId}`;
    window.history.pushState(null, '', newPath);
    if (window.innerWidth <= 768) {
      setIsSidebarOpen(false);
    }
  };

  const handleCallAdminSubTabChange = (subTabId) => {
    setCallAdminSubTab(subTabId);
    if (activeTab !== 'calladmin') {
      setActiveTab('calladmin');
    }
    const newPath = `/calladmin?tab=${subTabId}`;
    window.history.pushState(null, '', newPath);
    
    if (window.innerWidth <= 768) {
      setIsSidebarOpen(false);
    }
  };

  const handleFinanceGstSubTabChange = (subTabId) => {
    const cleanSub = (subTabId || 'dashboard').toLowerCase();
    const resolved = FINANCE_GST_SUBTAB_TITLES[cleanSub] ? cleanSub : 'dashboard';
    setFinanceGstSubTab(resolved);
    setFinanceGstMenuExpanded(true);
    if (activeTab !== 'finance_gst' && activeTab !== 'finance-gst') {
      setActiveTab('finance_gst');
      setVisitedTabs(prev => new Set(prev).add('finance_gst'));
    }
    const newPath = `/finance_gst/${resolved}`;
    if (typeof window !== 'undefined') {
      window.history.pushState(null, '', newPath);
      if (window.innerWidth <= 768) {
        setIsSidebarOpen(false);
      }
    }
  };

  const handlePayrollSubTabChange = (subTabId) => {
    const cleanSub = (subTabId || 'dashboard').toLowerCase();
    const resolved = PAYROLL_SUBTAB_TITLES[cleanSub] ? cleanSub : 'dashboard';
    setPayrollSubTab(resolved);
    setPayrollMenuExpanded(true);
    if (activeTab !== 'payroll') {
      setActiveTab('payroll');
      setVisitedTabs(prev => new Set(prev).add('payroll'));
    }
    const newPath = `/payroll/${resolved}`;
    if (typeof window !== 'undefined') {
      window.history.pushState(null, '', newPath);
      if (window.innerWidth <= 768) {
        setIsSidebarOpen(false);
      }
    }
  };

  const handleComplianceAssetsSubTabChange = (subTabId) => {
    const cleanSub = (subTabId || 'dashboard').toLowerCase();
    const resolved = COMPLIANCE_ASSETS_SUBTAB_TITLES[cleanSub] ? cleanSub : 'dashboard';
    setComplianceAssetsSubTab(resolved);
    setComplianceAssetsMenuExpanded(true);
    if (activeTab !== 'compliance_assets' && activeTab !== 'compliance-assets') {
      setActiveTab('compliance_assets');
      setVisitedTabs(prev => new Set(prev).add('compliance_assets'));
    }
    const newPath = `/compliance-assets/${resolved}`;
    if (typeof window !== 'undefined') {
      window.history.pushState(null, '', newPath);
      if (window.innerWidth <= 768) {
        setIsSidebarOpen(false);
      }
    }
  };

  const handlePartySubTabChange = (subTabId) => {
    let cleanSub = (subTabId || 'dashboard').toLowerCase();
    if (cleanSub === 'r03' || cleanSub === 'party-master-report') cleanSub = 'report';
    if (['frequency_rules', 'order_followup', 'order_pipeline', 'order_feedback', 'monthly_feedback', 'complaints'].includes(cleanSub)) {
      handleChannelOpsSubTabChange(cleanSub);
      return;
    }
    setPartySubTab(cleanSub);
    if (activeTab !== 'party') {
      setActiveTab('party');
    }
    const newPath = `/party/${cleanSub}`;
    window.history.pushState(null, '', newPath);
    
    if (window.innerWidth <= 768) {
      setIsSidebarOpen(false);
    }
  };

  const handleChannelOpsSubTabChange = (subTabId) => {
    let cleanSub = (subTabId || 'frequency_rules').toLowerCase();
    setChannelOpsSubTab(cleanSub);
    if (activeTab !== 'channel_ops' && activeTab !== 'channel-operations') {
      setActiveTab('channel_ops');
    }
    const newPath = `/channel-operations/${cleanSub}`;
    window.history.pushState(null, '', newPath);
    
    if (window.innerWidth <= 768) {
      setIsSidebarOpen(false);
    }
  };

  const handlePipelineStageSelect = (stageId) => {
    setOrderPipelineStage(stageId);
    handleChannelOpsSubTabChange('order_pipeline');
  };

  const handleComplaintStageSelect = (stageId) => {
    setComplaintStageFilter(stageId);
    handleChannelOpsSubTabChange('complaints');
  };

  const handleSaasSubTabChange = (subTabId) => {
    let canonical = (subTabId === 'workspaces' || subTabId === 'clients') ? 'tenants' : (subTabId || 'pricing');
    if (canonical === 'invoices' || canonical === 'ledger') canonical = 'billing';
    if (canonical === 'approvals') canonical = 'requests';
    if (canonical === 'radar' || canonical === 'renewals') canonical = 'trials';
    if (canonical === 'usage' || canonical === 'matrix') canonical = 'analytics';
    if (canonical === 'quotas' || canonical === 'modules-quotas') canonical = 'modules';
    if (canonical === 'telephony-smtp') canonical = 'telephony';
    setSaasSubTab(canonical);
    if (activeTab !== 'saas_master' && activeTab !== 'saas_studio') {
      setActiveTab('saas_master');
    }
    const newPath = `/saas-master/${canonical}`;
    window.history.pushState(null, '', newPath);
    if (window.innerWidth <= 768) {
      setIsSidebarOpen(false);
    }
  };

  const handleConfigMasterSubTabChange = (subTabId) => {
    let canonical = (subTabId === 'admin_messages' || subTabId === 'admin-messages' || subTabId === 'otps') ? 'messages' : (subTabId || 'messages');
    if (canonical === 'health' || canonical === 'logs') canonical = 'status';
    if (canonical === 'routes') canonical = 'navigation';
    if (canonical === 'offline-rule') canonical = 'offline_rule';
    if (canonical === 'public-users') canonical = 'public_users';
    setConfigMasterSubTab(canonical);
    if (activeTab !== 'config_master') {
      setActiveTab('config_master');
    }
    let newPath = `/config-master/${canonical}`;
    if (canonical === 'status' && configMasterHealthSubTab && configMasterHealthSubTab !== 'overview') {
      newPath = `/config-master/status/${configMasterHealthSubTab}`;
    }
    window.history.pushState(null, '', newPath);
    if (window.innerWidth <= 768) {
      setIsSidebarOpen(false);
    }
  };

  const handleStageChange = (stage, subtab = null) => {
    setLeadsFilterStage(stage);
    
    const params = new URLSearchParams(window.location.search);
    if (stage) {
      params.set('stage', stage);
      safeLocalStorageSet('crmActiveStage', stage);
      if (subtab) {
        params.set('subtab', subtab);
        safeLocalStorageSet('crm_lead_dashboard_subtab', subtab);
      } else if (stage === 'hourly_work') {
        params.set('subtab', 'hourly');
        safeLocalStorageSet('crm_lead_dashboard_subtab', 'hourly');
      } else if (stage === 'lead_dashboard' || stage === 'dashboard') {
        let savedSub = null;
        try { savedSub = localStorage.getItem('crm_lead_dashboard_subtab'); } catch (_e) {}
        const existingSub = params.get('subtab') || savedSub || 'overview';
        params.set('subtab', existingSub);
      }
    } else {
      params.set('stage', 'all');
      params.delete('subtab');
      safeLocalStorageRemove('crmActiveStage');
    }
    
    // Update URL instantly
    const queryString = params.toString() ? `?${params.toString()}` : '';
    window.history.pushState(null, '', `${window.location.pathname}${queryString}`);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event('storage'));
      window.dispatchEvent(new Event('popstate'));
    }
  };

  const previewNavHandlersRef = useRef({});
  useEffect(() => {
    previewNavHandlersRef.current = {
      handleTabChange,
      handleAnalyticsSubTabChange,
      handleStageChange,
      handleAttendanceSubTabChange,
      handleFieldForceSubTabChange,
      handleChecklistSubTabChange,
      handleDelegationSubTabChange,
      handleTaskPlannerSubTabChange,
      handlePartySubTabChange,
      handleChannelOpsSubTabChange,
      handleUserManagementSubTabChange,
      handleCallAdminSubTabChange,
      handleWaOfficialSubTabChange,
      handleEmailSubTabChange,
      handleWorkflowSubTabChange,
      handleSettingSubTabChange,
      handleSaasSubTabChange,
      handleConfigMasterSubTabChange,
      handleComplianceAssetsSubTabChange,
      setRecruiterFilterStage,
    };
  });

  useEffect(() => {
    if (!isThemePreview || typeof window === 'undefined') return undefined;
    const onPreviewNavigate = (event) => {
      if (event.origin !== window.location.origin) return;
      if (event.data?.type !== THEME_PREVIEW_MSG_NAVIGATE) return;
      const tab = event.data?.tab;
      const subTab = event.data?.subTab || null;
      if (!tab) return;
      if (tab === 'settings' && subTab === THEME_CONFIG_ID) return;

      const handlers = previewNavHandlersRef.current;
      switch (tab) {
        case 'dashboard':
          if (subTab) handlers.handleAnalyticsSubTabChange(subTab);
          else handlers.handleTabChange('dashboard');
          break;
        case 'leads':
          handlers.handleTabChange('leads');
          handlers.handleStageChange(!subTab || subTab === 'all_leads' ? null : subTab);
          break;
        case 'recruiter':
          handlers.handleTabChange('recruiter');
          handlers.setRecruiterFilterStage(subTab || 'dashboard');
          break;
        case 'attendance':
          if (subTab) handlers.handleAttendanceSubTabChange(subTab);
          else handlers.handleTabChange('attendance');
          break;
        case 'field_force':
          if (subTab) handlers.handleFieldForceSubTabChange(subTab);
          else handlers.handleTabChange('field_force');
          break;
        case 'checklist':
          if (subTab) handlers.handleChecklistSubTabChange(subTab);
          else handlers.handleTabChange('checklist');
          break;
        case 'delegation':
          if (subTab) handlers.handleDelegationSubTabChange(subTab);
          else handlers.handleTabChange('delegation');
          break;
        case 'task_planner':
          if (subTab) handlers.handleTaskPlannerSubTabChange(subTab);
          else handlers.handleTabChange('task_planner');
          break;
        case 'party':
          if (subTab) handlers.handlePartySubTabChange(subTab);
          else handlers.handleTabChange('party');
          break;
        case 'channel_ops':
          if (subTab) handlers.handleChannelOpsSubTabChange(subTab);
          else handlers.handleTabChange('channel_ops');
          break;
        case 'user_management_new':
          if (subTab) handlers.handleUserManagementSubTabChange(subTab);
          else handlers.handleTabChange('user_management_new');
          break;
        case 'calladmin':
          if (subTab) handlers.handleCallAdminSubTabChange(subTab);
          else handlers.handleTabChange('calladmin');
          break;
        case 'whatsapp_official':
          if (subTab) handlers.handleWaOfficialSubTabChange(subTab);
          else handlers.handleTabChange('whatsapp_official');
          break;
        case 'email_config':
          if (subTab) handlers.handleEmailSubTabChange(subTab);
          else handlers.handleTabChange('email_config');
          break;
        case 'workplace':
          if (subTab) handlers.handleWorkflowSubTabChange(subTab);
          else handlers.handleTabChange('workplace');
          break;
        case 'settings':
          if (subTab) handlers.handleSettingSubTabChange(subTab);
          else handlers.handleTabChange('settings');
          break;
        case 'saas_master':
          if (subTab) handlers.handleSaasSubTabChange(subTab);
          else handlers.handleTabChange('saas_master');
          break;
        case 'config_master':
          if (subTab) handlers.handleConfigMasterSubTabChange(subTab);
          else handlers.handleTabChange('config_master');
          break;
        case 'compliance_assets':
        case 'compliance-assets':
          if (subTab) handlers.handleComplianceAssetsSubTabChange(subTab);
          else handlers.handleTabChange('compliance_assets');
          break;
        default:
          handlers.handleTabChange(tab);
          break;
      }
    };
    window.addEventListener('message', onPreviewNavigate);
    return () => window.removeEventListener('message', onPreviewNavigate);
  }, [isThemePreview]);

  useEffect(() => {
    if (!isThemePreview || typeof window === 'undefined') return;
    const subTabByActiveTab = {
      dashboard: dashboardSubTab,
      leads: leadsFilterStage || 'all_leads',
      recruiter: recruiterFilterStage,
      attendance: attendanceSubTab,
      field_force: fieldForceSubTab,
      checklist: checklistSubTab,
      delegation: delegationSubTab,
      task_planner: taskPlannerSubTab,
      party: partySubTab,
      channel_ops: channelOpsSubTab,
      user_management_new: userManagementSubTab,
      calladmin: callAdminSubTab,
      whatsapp_official: waOfficialSubTab,
      email_config: emailSubTab,
      workplace: workflowSubTab,
      settings: currentSettingSubTab,
      saas_master: saasSubTab,
      config_master: configMasterSubTab,
      compliance_assets: complianceAssetsSubTab,
    };
    try {
      window.parent?.postMessage(
        {
          type: THEME_PREVIEW_MSG_ROUTE,
          activeTab,
          subTab: subTabByActiveTab[activeTab] || null,
          path: `${window.location.pathname}${window.location.search}`,
        },
        window.location.origin
      );
    } catch (_e) {}
  }, [
    isThemePreview,
    activeTab,
    dashboardSubTab,
    leadsFilterStage,
    recruiterFilterStage,
    attendanceSubTab,
    fieldForceSubTab,
    checklistSubTab,
    delegationSubTab,
    taskPlannerSubTab,
    partySubTab,
    channelOpsSubTab,
    userManagementSubTab,
    callAdminSubTab,
    waOfficialSubTab,
    emailSubTab,
    workflowSubTab,
    currentSettingSubTab,
    saasSubTab,
    configMasterSubTab,
    complianceAssetsSubTab,
  ]);

  // Seamless cross-module navigation directly to Lead profile & table (permission-aware)
  const handleNavigateToLead = (lead) => {
    if (!lead) return;
    const stageCode = mapLeadStatusToStageCode(lead.status);
    const query = lead.lead_ref_id || lead.phone || lead.name || '';
    const url = buildNotificationUrl('/leads', {
      stage: stageCode,
      leadId: lead.id || '',
      q: query,
      filter: 'followup'
    });
    if (navigateFromRawUrlRef.current?.(url)) {
      setShowNotifications(false);
      if (window.innerWidth <= 768) {
        setIsSidebarOpen(false);
      }
      return;
    }

    const targetStage = getStageFromStatus(lead.status);
    setLeadsFilterStage(targetStage);
    setActiveTab('leads');
    setVisitedTabs(prev => {
      const next = new Set(prev);
      next.add('leads');
      return next;
    });
    setActiveSearchQuery(query);
    setPendingLeadToOpen(lead);
    setShowNotifications(false);

    if (window.innerWidth <= 768) {
      setIsSidebarOpen(false);
    }

    window.dispatchEvent(new CustomEvent('open_lead_details', {
      detail: {
        leadId: lead.id,
        leadRefId: lead.lead_ref_id,
        lead
      }
    }));
  };

  // Seamless navigation directly into specific Checklist slot execution modal
  const handleNavigateToChecklistSlot = (slot) => {
    if (!slot) return;
    setPendingChecklistSlot(slot);
    setChecklistSubTab('my_checklists');

    window.history.pushState(null, '', '/checklist?tab=my_checklists');
    setActiveTab('checklist');
    setVisitedTabs(prev => {
      const next = new Set(prev);
      next.add('checklist');
      return next;
    });

    setShowNotifications(false);

    if (window.innerWidth <= 768) {
      setIsSidebarOpen(false);
    }

    window.dispatchEvent(new CustomEvent('open_checklist_slot', { detail: slot }));
  };

  // Seamless navigation directly into assigned Delegation tasks
  const handleNavigateToDelegationTask = (task) => {
    if (!task) return;
    setDelegationSubTab('to_me');

    window.history.pushState(null, '', '/delegation?tab=to_me');
    setActiveTab('delegation');
    setVisitedTabs(prev => {
      const next = new Set(prev);
      next.add('delegation');
      return next;
    });

    setShowNotifications(false);

    if (window.innerWidth <= 768) {
      setIsSidebarOpen(false);
    }

    window.dispatchEvent(new CustomEvent('open_delegation_task', { detail: task }));
  };

  const handleLogout = () => {
    // 1. Non-blocking audit log in background
    try {
      logAuditAction('User Logout', 'User logged out of active session').catch(() => {});
    } catch (e) {}

    // 2. Clear client session locally (keep other devices such as Mobile APK logged in)
    try {
      supabase.auth.signOut({ scope: 'local' }).catch(() => {});
      sessionStorage.clear();
    } catch (e) {}

    // 3. Instant direct navigation to logout endpoint
    window.location.href = '/auth/logout';
  };

  // Comprehensive Follow-up categorization strictly in IST (Asia/Kolkata): All, Yesterday, Today, Tomorrow, Overdue, Upcoming
  const categorizedFollowUps = React.useMemo(() => {
    if (!leads || leads.length === 0) {
      return { all: [], yesterday: [], today: [], tomorrow: [], overdue: [], upcoming: [] };
    }

    const todayISTStr = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
    const todayStart = new Date(`${todayISTStr}T00:00:00+05:30`).getTime();
    const todayEnd = todayStart + 24 * 60 * 60 * 1000 - 1;
    const yesterdayStart = todayStart - 24 * 60 * 60 * 1000;
    const yesterdayEnd = todayStart - 1;
    const tomorrowStart = todayEnd + 1;
    const tomorrowEnd = tomorrowStart + 24 * 60 * 60 * 1000 - 1;

    const closedKeywords = ['converted', 'closed', 'order received', 'won', 'lost', 'dropped', 'junk', 'transfer to party', 'not interested'];

    const all = [];
    const yesterday = [];
    const today = [];
    const tomorrow = [];
    const overdue = [];
    const upcoming = [];

    leads.forEach(lead => {
      if (!lead.follow_up_date) return;

      const statusLower = (lead.status || '').toLowerCase();
      if (closedKeywords.some(keyword => statusLower.includes(keyword))) {
        return;
      }

      if (!getLeadStageAccess({ role: userRole, module_access: moduleAccess }, lead.status).view) {
        return;
      }

      const fTime = new Date(lead.follow_up_date).getTime();
      if (isNaN(fTime)) return;

      let category = 'upcoming';
      if (fTime >= yesterdayStart && fTime <= yesterdayEnd) {
        category = 'yesterday';
        yesterday.push(lead);
        overdue.push(lead);
      } else if (fTime < yesterdayStart) {
        category = 'overdue';
        overdue.push(lead);
      } else if (fTime >= todayStart && fTime <= todayEnd) {
        category = 'today';
        today.push(lead);
      } else if (fTime >= tomorrowStart && fTime <= tomorrowEnd) {
        category = 'tomorrow';
        tomorrow.push(lead);
      } else {
        category = 'upcoming';
        upcoming.push(lead);
      }

      all.push({ ...lead, followUpTimestamp: fTime, followUpCategory: category });
    });

    // Sort descending (latest / newest follow-up dates first)
    all.sort((a, b) => b.followUpTimestamp - a.followUpTimestamp);
    yesterday.sort((a, b) => new Date(b.follow_up_date).getTime() - new Date(a.follow_up_date).getTime());
    today.sort((a, b) => new Date(b.follow_up_date).getTime() - new Date(a.follow_up_date).getTime());
    tomorrow.sort((a, b) => new Date(b.follow_up_date).getTime() - new Date(a.follow_up_date).getTime());
    overdue.sort((a, b) => new Date(b.follow_up_date).getTime() - new Date(a.follow_up_date).getTime());
    upcoming.sort((a, b) => new Date(b.follow_up_date).getTime() - new Date(a.follow_up_date).getTime());

    return { all, yesterday, today, tomorrow, overdue, upcoming };
  }, [leads, userRole, moduleAccess]);

  // Filtered follow-ups based on selected tab and search query
  const filteredNotificationList = React.useMemo(() => {
    let list = [];
    if (notifFilter === 'today') list = categorizedFollowUps.today;
    else if (notifFilter === 'yesterday') list = categorizedFollowUps.yesterday;
    else if (notifFilter === 'tomorrow') list = categorizedFollowUps.tomorrow;
    else if (notifFilter === 'overdue') list = categorizedFollowUps.overdue;
    else if (notifFilter === 'upcoming') list = categorizedFollowUps.upcoming;
    else list = categorizedFollowUps.all;

    if (!notifSearch.trim()) return list;

    const q = notifSearch.toLowerCase().trim();
    return list.filter(lead => {
      const name = (lead.name || '').toLowerCase();
      const company = (lead.company || '').toLowerCase();
      const phone = (lead.phone || lead.business_contact_1 || lead.business_contact_2 || '').toLowerCase();
      const refId = (lead.lead_ref_id || '').toLowerCase();
      const status = (lead.status || '').toLowerCase();
      const city = (lead.district_name || lead.city_name || lead.state_name || '').toLowerCase();
      return name.includes(q) || company.includes(q) || phone.includes(q) || refId.includes(q) || status.includes(q) || city.includes(q);
    });
  }, [categorizedFollowUps, notifFilter, notifSearch]);

  // Group filtered notifications by Date with Expand / Collapse
  const groupedFollowUpsByDate = React.useMemo(() => {
    const groups = new Map();
    
    const istDateKeyFmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' });
    const istDateDisplayFmt = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata' });

    filteredNotificationList.forEach(lead => {
      const d = new Date(lead.follow_up_date);
      if (isNaN(d.getTime())) return;
      const dateKey = istDateKeyFmt.format(d);
      const displayDate = istDateDisplayFmt.format(d);

      if (!groups.has(dateKey)) {
        let label = displayDate;
        let color = 'var(--text-primary)';
        let bg = 'var(--th-bg)';
        let badgeBg = 'rgba(59, 130, 246, 0.15)';
        let badgeColor = '#3b82f6';

        if (lead.followUpCategory === 'today') {
          label = `🟡 Today (${displayDate})`;
          color = '#d97706';
          bg = 'rgba(234, 179, 8, 0.12)';
          badgeBg = 'rgba(234, 179, 8, 0.2)';
          badgeColor = '#d97706';
        } else if (lead.followUpCategory === 'yesterday') {
          label = `🔴 Yesterday (${displayDate})`;
          color = '#ef4444';
          bg = 'rgba(239, 68, 68, 0.12)';
          badgeBg = 'rgba(239, 68, 68, 0.2)';
          badgeColor = '#ef4444';
        } else if (lead.followUpCategory === 'tomorrow') {
          label = `🟢 Tomorrow (${displayDate})`;
          color = '#059669';
          bg = 'rgba(16, 185, 129, 0.12)';
          badgeBg = 'rgba(16, 185, 129, 0.2)';
          badgeColor = '#059669';
        } else if (lead.followUpCategory === 'overdue') {
          label = `🔴 Overdue (${displayDate})`;
          color = '#ef4444';
          bg = 'rgba(239, 68, 68, 0.08)';
          badgeBg = 'rgba(239, 68, 68, 0.15)';
          badgeColor = '#ef4444';
        } else {
          label = `🔵 Upcoming (${displayDate})`;
          color = '#3b82f6';
          bg = 'rgba(59, 130, 246, 0.08)';
          badgeBg = 'rgba(59, 130, 246, 0.15)';
          badgeColor = '#3b82f6';
        }

        groups.set(dateKey, {
          dateKey,
          displayDate,
          label,
          color,
          bg,
          badgeBg,
          badgeColor,
          leads: []
        });
      }
      groups.get(dateKey).leads.push(lead);
    });

    return Array.from(groups.values());
  }, [filteredNotificationList]);

  const toggleDateGroup = (dateKey) => {
    setCollapsedDates(prev => {
      const next = new Set(prev);
      if (next.has(dateKey)) {
        next.delete(dateKey);
      } else {
        next.add(dateKey);
      }
      return next;
    });
  };

  const toggleAllDateGroups = () => {
    const allKeys = groupedFollowUpsByDate.map(g => g.dateKey);
    setCollapsedDates(prev => {
      if (prev.size >= allKeys.length) {
        return new Set(); // Expand all
      } else {
        return new Set(allKeys); // Collapse all
      }
    });
  };

  // Calculate due follow-ups (only actionable Today + Overdue for Bell count & alerts; future dates remain browsable inside the drawer)
  const dueFollowUps = React.useMemo(() => {
    return [...categorizedFollowUps.today, ...categorizedFollowUps.overdue];
  }, [categorizedFollowUps]);

  const prevDueCount = useRef(dueFollowUps.length);
  const notifiedFollowUpKeysRef = useRef(new Set());
  const notificationAudioRef = useRef(null);
  const notifiedTaskIdsRef = useRef(new Set());
  const notifiedChecklistKeysRef = useRef(new Set());
  const initialAlertSyncFinishedRef = useRef(false);
  const toastTimeoutRef = useRef(null);

  // Helper to safely play audio alert
  const playUnifiedAlertSound = (customSoundUrl, durationSec) => {
    try {
      if (notificationAudioRef.current) {
        try {
          notificationAudioRef.current.pause();
          notificationAudioRef.current.currentTime = 0;
        } catch (e) {}
      }

      if (customSoundUrl) {
        const audio = new Audio(customSoundUrl);
        notificationAudioRef.current = audio;
        const durationMs = (parseInt(durationSec, 10) || 3) * 1000;
        audio.play().then(() => {
          setTimeout(() => {
            try {
              audio.pause();
              audio.currentTime = 0;
            } catch (e) {}
          }, durationMs);
        }).catch(() => {});
      } else {
        const AudioContext = window.AudioContext || window.webkitAudioContext;
        if (!AudioContext) return;
        const ctx = new AudioContext();
        const osc = ctx.createOscillator();
        const gainNode = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(880, ctx.currentTime);
        osc.frequency.setValueAtTime(1100, ctx.currentTime + 0.1);
        gainNode.gain.setValueAtTime(0.12, ctx.currentTime);
        gainNode.gain.setTargetAtTime(0, ctx.currentTime, 0.1);
        osc.connect(gainNode);
        gainNode.connect(ctx.destination);
        osc.start();
        osc.stop(ctx.currentTime + 3.0);
      }
    } catch (err) {
      console.warn('Audio play failed:', err);
    }
  };

  // Universal Multi-Platform Notification Dispatcher (Windows Desktop Electron + Android Capacitor + Web Browser)
  const dispatchDesktopNotification = async (title, body, routeUrl, onPageClick) => {
    try {
      if (typeof window === 'undefined') return;

      // 1. Windows Desktop App (Electron Native OS Toast via IPC)
      if (window.desktopApp?.showNotification) {
        window.desktopApp.showNotification({
          title: title || 'SPC Workspace',
          body: body || '',
          url: routeUrl,
          silent: false
        }).catch(() => {});
        return;
      }

      // 2. Android/iOS Mobile App (Capacitor Native Notification via FieldTracker Plugin)
      if (window.Capacitor?.Plugins?.FieldTracker?.showNotification) {
        window.Capacitor.Plugins.FieldTracker.showNotification({
          title: title || 'SPC Workspace',
          message: body || '',
          url: routeUrl
        }).catch(() => {});
        return;
      }

      if ('Notification' in window && Notification.permission === 'granted') {
        const notificationTitle = title || 'SPC Workspace';
        const options = {
          body: body || '',
          icon: '/icon-192x192.png',
          data: { url: routeUrl }
        };
        const showPageNotification = () => {
          const notification = new Notification(notificationTitle, options);
          notification.onclick = () => {
            notification.close();
            window.focus();
            if (onPageClick) {
              onPageClick();
            } else {
              window.dispatchEvent(new CustomEvent('spc_native_route', { detail: { url: routeUrl } }));
            }
          };
        };

        // Keep the live radar's per-employee click action when the originating page supports it.
        if (onPageClick) {
          try {
            showPageNotification();
            return;
          } catch {}
        }

        try {
          const registration = await navigator.serviceWorker?.getRegistration();
          if (registration?.active) {
            await registration.showNotification(notificationTitle, options);
            return;
          }
        } catch {}
        if (!onPageClick) showPageNotification();
      }
    } catch (e) {
      console.warn('Universal notification error:', e);
    }
  };

  // Central unified notification trigger checking user preferences in crm_config
  const triggerUnifiedAlert = ({
    id,
    type = 'delegation', // 'delegation' | 'checklist' | 'lead' | 'test'
    title,
    subtitle = '',
    details = '',
    dueTime = '',
    targetTab = 'leads',
    targetSubTab = null,
    rawItem = null,
    isUrgent = false,
    forcePopupStyle = null
  }) => {
    let config = {
      soundEnabled: true,
      popupStyle: 'corner_toast',
      notifyChecklist: true,
      notifyDelegation: true,
      notifyLeads: true,
      browserPushEnabled: true
    };

    try {
      const savedConfig = localStorage.getItem('crm_config');
      if (savedConfig) {
        config = { ...config, ...JSON.parse(savedConfig) };
      }
    } catch (e) {}

    // Check module notification suppressions - strictly for Admin user only if configured in System Settings.
    // Regular operational employees CANNOT suppress checklist, delegation, or lead alerts.
    if (userRole === 'admin') {
      if (type === 'checklist' && config.notifyChecklist === false) return;
      if (type === 'delegation' && config.notifyDelegation === false) return;
      if (type === 'lead' && config.notifyLeads === false) return;
    }

    // 1. Play sound (always active for employees to ensure deadlines and tasks are never missed)
    const isSoundAllowed = userRole === 'admin' ? config.soundEnabled !== false : true;
    if (isSoundAllowed) {
      playUnifiedAlertSound(config.alertSound, config.alertDuration);
    }

    // 2. Dispatch native desktop notification if enabled
    if (config.browserPushEnabled !== false) {
      const routeMap = {
        delegation: '/delegation',
        checklist: '/checklist',
        recruiter: '/recruiter',
        complaint: '/channel_ops?tab=complaints',
        lead: '/leads',
        task_planner: '/task_planner',
        order_desk: '/channel_ops?tab=order_followup',
        test: '/settings/notifications'
      };
      const subTabQuery = targetSubTab ? `?tab=${encodeURIComponent(targetSubTab)}` : '';
      const routeUrl = routeMap[type] || (targetTab ? `/${targetTab}${subTabQuery}` : '/home');
      void dispatchDesktopNotification(title, `${subtitle ? subtitle + ' - ' : ''}${details || ''}`, routeUrl);
    }

    // 3. Screen popup based on chosen style
    let style = forcePopupStyle || config.popupStyle || 'both';
    if (userRole !== 'admin' && style === 'bell_only') {
      style = 'corner_toast'; // Regular employees MUST receive screen popups; cannot hide them
    }

    if (style === 'corner_toast') {
      if (toastTimeoutRef.current) clearTimeout(toastTimeoutRef.current);
      setActiveCornerToast({ id, type, title, subtitle, details, dueTime, targetTab, targetSubTab, rawItem });
      toastTimeoutRef.current = setTimeout(() => setActiveCornerToast(null), 9000);
    } else if (style === 'center_modal') {
      setActiveCenterModal({ id, type, title, subtitle, details, dueTime, targetTab, targetSubTab, rawItem });
    } else if (style === 'both') {
      if (type === 'checklist' || isUrgent) {
        setActiveCenterModal({ id, type, title, subtitle, details, dueTime, targetTab, targetSubTab, rawItem });
      } else {
        if (toastTimeoutRef.current) clearTimeout(toastTimeoutRef.current);
        setActiveCornerToast({ id, type, title, subtitle, details, dueTime, targetTab, targetSubTab, rawItem });
        toastTimeoutRef.current = setTimeout(() => setActiveCornerToast(null), 9000);
      }
    }
    // 'bell_only' only applicable for admin users who explicitly configured it
  };

  // Fetch & process checklist, delegation, recruiter, complaints, and broadcast alerts for logged-in user
  const readDailyAlertLedger = () => {
    try {
      const todayIST = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
      const storageKey = `spc_daily_alerted_${todayIST}_${(userEmail || '').toLowerCase().trim()}`;
      const raw = localStorage.getItem(storageKey);
      return { storageKey, keys: new Set(raw ? JSON.parse(raw) : []) };
    } catch {
      return { storageKey: '', keys: new Set() };
    }
  };

  const writeDailyAlertLedger = (storageKey, keysSet) => {
    if (!storageKey) return;
    try {
      localStorage.setItem(storageKey, JSON.stringify([...keysSet].slice(-250)));
    } catch {}
  };

  const fetchAndProcessUserAlerts = async () => {
    if (!userEmail) return;
    try {
      const res = await getUserPendingAlerts({
        userEmail,
        tenantId: effectiveTenantId || '',
        userRole: userRole || ''
      });
      if (!res.success) return;

      const tasks = Array.isArray(res.delegationTasks) ? res.delegationTasks : [];
      const slots = Array.isArray(res.checklistSlots) ? res.checklistSlots : [];
      const recruiter = Array.isArray(res.recruiterAlerts) ? res.recruiterAlerts : [];
      const complaints = Array.isArray(res.complaintAlerts) ? res.complaintAlerts : [];
      const broadcasts = Array.isArray(res.broadcastAlerts) ? res.broadcastAlerts : [];
      const plannerItems = Array.isArray(res.taskPlannerAlerts) ? res.taskPlannerAlerts : [];
      const orderCalls = Array.isArray(res.orderDeskAlerts) ? res.orderDeskAlerts : [];
      const approvals = Array.isArray(res.attendanceApprovals) ? res.attendanceApprovals : [];
      const orderPipeline = Array.isArray(res.orderPipelineAlerts) ? res.orderPipelineAlerts : [];
      const workflowSla = Array.isArray(res.workflowSlaAlerts) ? res.workflowSlaAlerts : [];
      const complianceItemsAlerts = Array.isArray(res.complianceAlerts) ? res.complianceAlerts : [];

      setUserDelegationTasks(current => sameAlertItems(current, tasks) ? current : tasks);
      setUserChecklistSlots(current => sameAlertItems(current, slots) ? current : slots);
      setUserRecruiterAlerts(recruiter);
      setUserComplaintAlerts(complaints);
      setUserBroadcastAlerts(broadcasts);
      setUserTaskPlannerAlerts(current => sameAlertItems(current, plannerItems) ? current : plannerItems);
      setUserOrderDeskAlerts(current => sameAlertItems(current, orderCalls) ? current : orderCalls);
      setUserAttendanceApprovals(current => sameAlertItems(current, approvals) ? current : approvals);
      setUserOrderPipelineAlerts(current => sameAlertItems(current, orderPipeline) ? current : orderPipeline);
      setUserWorkflowSlaAlerts(current => sameAlertItems(current, workflowSla) ? current : workflowSla);
      setUserComplianceAlerts(current => sameAlertItems(current, complianceItemsAlerts) ? current : complianceItemsAlerts);

      const { storageKey, keys: dailyLedger } = readDailyAlertLedger();
      const isInitialSync = !initialAlertSyncFinishedRef.current;
      initialAlertSyncFinishedRef.current = true;
      let dispatchedInInitialBatch = 0;
      let ledgerChanged = false;

      const markOrCheckSeen = (refSet, key) => {
        if (refSet.has(key)) return true;
        refSet.add(key);
        if (isInitialSync && dailyLedger.has(key)) {
          return true;
        }
        dailyLedger.add(key);
        ledgerChanged = true;
        return false;
      };

      // Check genuinely new or missed delegation tasks assigned to user
      for (const t of tasks) {
        if (!markOrCheckSeen(notifiedTaskIdsRef.current, `del_${t.id}`)) {
          if (!isInitialSync || dispatchedInInitialBatch < 2) {
            dispatchedInInitialBatch += 1;
            triggerUnifiedAlert({
              id: t.id,
              type: 'delegation',
              title: `🎯 New Task Assigned: ${t.title}`,
              subtitle: `Delegated by ${t.delegated_by_name}`,
              details: t.description || `Priority: ${t.priority}`,
              dueTime: t.deadline ? new Date(t.deadline).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' }) : '',
              targetTab: 'delegation',
              rawItem: t,
              isUrgent: t.priority === 'URGENT' || t.priority === 'HIGH'
            });
          }
        }
      }

      // Check genuinely new or active executable checklist slots
      for (const s of slots) {
        if (s.isExpired || s.isBeforeStart || s.canExecute === false) continue;
        const slotKey = `${s.templateId}_${s.periodKey}`;
        if (!markOrCheckSeen(notifiedChecklistKeysRef.current, `chk_${slotKey}`)) {
          if (!isInitialSync || dispatchedInInitialBatch < 3) {
            dispatchedInInitialBatch += 1;
            triggerUnifiedAlert({
              id: slotKey,
              type: 'checklist',
              title: `📋 Checklist Due: ${s.baseTitle}`,
              subtitle: `${s.slotLabel} (Due: ${s.dueTime})`,
              details: 'Your scheduled checklist is open and awaiting submission.',
              dueTime: s.dueTime,
              targetTab: 'checklist',
              rawItem: s,
              isUrgent: true
            });
          }
        }
      }

      // Check recruiter alerts (interview scheduled / joining due)
      for (const r of recruiter) {
        const rKey = `rec_${r.id}_${r.type}`;
        if (!markOrCheckSeen(notifiedTaskIdsRef.current, rKey)) {
          if (!isInitialSync || dispatchedInInitialBatch < 3) {
            dispatchedInInitialBatch += 1;
            triggerUnifiedAlert({
              id: rKey,
              type: 'recruiter',
              title: r.title,
              subtitle: r.subtitle,
              details: `Candidate: ${r.name} (${r.phone || ''})`,
              dueTime: r.scheduled_date ? new Date(r.scheduled_date).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' }) : '',
              targetTab: 'recruiter',
              rawItem: r,
              isUrgent: r.type === 'interview'
            });
          }
        }
      }

      // Check complaint alerts (SLA breach & newly logged action required tickets)
      for (const c of complaints) {
        const cKey = `cmp_${c.id}_${c.is_breached ? 'breach' : 'action'}`;
        if (!markOrCheckSeen(notifiedTaskIdsRef.current, cKey)) {
          if (!isInitialSync || c.is_breached) {
            if (!isInitialSync || dispatchedInInitialBatch < 4) {
              dispatchedInInitialBatch += 1;
              triggerUnifiedAlert({
                id: cKey,
                type: 'complaint',
                title: c.title,
                subtitle: c.subtitle,
                details: `SLA Deadline: ${c.sla_deadline ? new Date(c.sla_deadline).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata' }) : 'Immediate action'}`,
                dueTime: c.sla_deadline ? new Date(c.sla_deadline).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' }) : '',
                targetTab: 'channel_ops',
                targetSubTab: 'complaints',
                rawItem: c,
                isUrgent: Boolean(c.is_breached)
              });
            }
          }
        }
      }

      // Check Task Planner due / overdue items
      for (const tp of plannerItems) {
        const tpKey = `tp_${tp.id}_${tp.planned_date}`;
        if (!markOrCheckSeen(notifiedTaskIdsRef.current, tpKey)) {
          if (!isInitialSync || dispatchedInInitialBatch < 4) {
            dispatchedInInitialBatch += 1;
            triggerUnifiedAlert({
              id: tpKey,
              type: 'task_planner',
              title: tp.is_overdue ? `⏰ Planner Task Overdue: ${tp.title}` : `🗓️ Planner Task Due: ${tp.title}`,
              subtitle: `Planned: ${tp.planned_date}${tp.time_slot_start ? ` (${tp.time_slot_start})` : ''}`,
              details: tp.description || `Status: ${tp.status}`,
              dueTime: tp.time_slot_start || tp.planned_date,
              targetTab: 'task_planner',
              rawItem: tp,
              isUrgent: Boolean(tp.is_overdue)
            });
          }
        }
      }

      // Summary alert for Order Desk due calling queue
      if (orderCalls.length > 0) {
        const todayOrdKey = `order_desk_q_${new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date())}`;
        if (!markOrCheckSeen(notifiedTaskIdsRef.current, todayOrdKey)) {
          if (!isInitialSync || dispatchedInInitialBatch < 4) {
            dispatchedInInitialBatch += 1;
            const firstParty = orderCalls[0]?.party_name || 'Partner';
            triggerUnifiedAlert({
              id: todayOrdKey,
              type: 'order_desk',
              title: `📦 ${orderCalls.length} Order Desk Call(s) Due`,
              subtitle: `${firstParty}${orderCalls.length > 1 ? ` +${orderCalls.length - 1} more` : ''}`,
              details: 'Daily Order Follow-up queue has pending calling schedules.',
              dueTime: orderCalls[0]?.next_due_date || '',
              targetTab: 'channel_ops',
              targetSubTab: 'order_followup',
              rawItem: orderCalls[0],
              isUrgent: false
            });
          }
        }
      }

      // Summary / urgent alert for Compliance, Contracts & Asset Handover Ack Pending
      for (const ca of complianceItemsAlerts.slice(0, 5)) {
        if (!ca.is_overdue && ca.kind !== 'asset_ack') continue;
        const compKey = `comp_${ca.id}`;
        if (!markOrCheckSeen(notifiedTaskIdsRef.current, compKey)) {
          if (!isInitialSync || dispatchedInInitialBatch < 4) {
            dispatchedInInitialBatch += 1;
            triggerUnifiedAlert({
              id: compKey,
              type: 'compliance_assets',
              title: ca.title,
              subtitle: ca.subtitle,
              details: ca.badge,
              dueTime: '',
              targetTab: 'compliance_assets',
              rawItem: ca,
              isUrgent: Boolean(ca.is_overdue)
            });
          }
        }
      }

      if (ledgerChanged) {
        writeDailyAlertLedger(storageKey, dailyLedger);
      }
    } catch (e) {
      console.warn('Error processing user alerts:', e);
    }
  };

  // Sync browser document title for SPC Workspace & AI Chatbot
  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.title = activeTab === 'ai' ? 'AI Chatbot | SPC Workspace' : 'SPC Workspace';
    }
  }, [activeTab]);

  // Lead Follow-up Notifications Engine
  useEffect(() => {
    const currentDueKeys = dueFollowUps.map(lead => `${lead.id}:${lead.follow_up_date}`);

    if (isSyncing || loadingLeads) {
      currentDueKeys.forEach(k => notifiedFollowUpKeysRef.current.add(k));
      prevDueCount.current = dueFollowUps.length;
      return;
    }

    const { storageKey, keys: dailyLedger } = readDailyAlertLedger();
    let ledgerChanged = false;

    if (!initialSyncFinishedRef.current) {
      initialSyncFinishedRef.current = true;
      let firstLoadDueLead = null;
      for (const lead of dueFollowUps) {
        const key = `${lead.id}:${lead.follow_up_date}`;
        notifiedFollowUpKeysRef.current.add(key);
        if (lead.followUpCategory === 'today' && !dailyLedger.has(`fu_${key}`)) {
          dailyLedger.add(`fu_${key}`);
          ledgerChanged = true;
          if (!firstLoadDueLead) firstLoadDueLead = lead;
        }
      }
      if (ledgerChanged) writeDailyAlertLedger(storageKey, dailyLedger);
      if (firstLoadDueLead) {
        triggerUnifiedAlert({
          id: `lead_init_${firstLoadDueLead.id}`,
          type: 'lead',
          title: `📞 Today Follow-up Due: ${firstLoadDueLead?.company || firstLoadDueLead?.name || 'Lead Follow-up'}`,
          subtitle: firstLoadDueLead?.phone ? `Contact: ${firstLoadDueLead.phone}` : '',
          details: 'Aaj ki follow-up schedule due hai.',
          dueTime: firstLoadDueLead?.follow_up_date ? new Date(firstLoadDueLead.follow_up_date).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' }) : '',
          targetTab: 'leads',
          rawItem: firstLoadDueLead
        });
      }
      prevDueCount.current = dueFollowUps.length;
      return;
    }

    let newlyTriggeredLead = null;
    for (const lead of dueFollowUps) {
      const key = `${lead.id}:${lead.follow_up_date}`;
      if (!notifiedFollowUpKeysRef.current.has(key)) {
        notifiedFollowUpKeysRef.current.add(key);
        dailyLedger.add(`fu_${key}`);
        ledgerChanged = true;
        if (!newlyTriggeredLead) newlyTriggeredLead = lead;
      }
    }
    if (ledgerChanged) writeDailyAlertLedger(storageKey, dailyLedger);

    if (newlyTriggeredLead) {
      triggerUnifiedAlert({
        id: `lead_${Date.now()}`,
        type: 'lead',
        title: `📞 Follow-up Due: ${newlyTriggeredLead?.company || newlyTriggeredLead?.name || 'Lead Follow-up'}`,
        subtitle: newlyTriggeredLead?.phone ? `Contact: ${newlyTriggeredLead.phone}` : '',
        details: 'Scheduled lead follow-up reminder is due now.',
        dueTime: newlyTriggeredLead?.follow_up_date ? new Date(newlyTriggeredLead.follow_up_date).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' }) : '',
        targetTab: 'leads',
        rawItem: newlyTriggeredLead
      });
    }
    prevDueCount.current = dueFollowUps.length;
  }, [dueFollowUps, isSyncing, loadingLeads]);

  const fetchAndProcessUserAlertsRef = useRef(fetchAndProcessUserAlerts);
  fetchAndProcessUserAlertsRef.current = fetchAndProcessUserAlerts;

  // Realtime & Periodic Alert Synchronization for Checklist, Delegation, Complaints & Recruiter
  useEffect(() => {
    if (!userEmail) return;

    fetchAndProcessUserAlertsRef.current();

    let debounceTimer = null;
    const scheduleAlertSync = () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        fetchAndProcessUserAlertsRef.current();
      }, 900);
    };

    // 1. Supabase Realtime channels for instant updates while app is open/minimized
    const delegationRealtimeChannel = supabase
      .channel(`realtime_delegation_alerts_${userEmail}`)
      .on('postgres_changes', {
        event: '*',
        schema: 'public',
        table: 'delegation_tasks',
        filter: `assigned_to_email=eq.${userEmail.toLowerCase().trim()}`
      }, (payload) => {
        if (payload?.new && (payload.eventType === 'INSERT' || payload.new.status === 'REOPENED')) {
          const t = payload.new;
          if (effectiveTenantId && t.tenant_id && String(t.tenant_id) !== String(effectiveTenantId)) {
            return;
          }
          const cacheKey = `${t.id}_${t.status || 'INSERT'}`;
          if (!notifiedTaskIdsRef.current.has(cacheKey)) {
            notifiedTaskIdsRef.current.add(cacheKey);
            if (payload.eventType === 'INSERT') {
              setUserDelegationTasks(prev => [t, ...prev.filter(x => x.id !== t.id)]);
            }
            triggerUnifiedAlert({
              id: cacheKey,
              type: 'delegation',
              title: payload.new.status === 'REOPENED' ? `🔄 Task Reopened: ${t.title}` : `🎯 New Task Assigned: ${t.title}`,
              subtitle: `Delegated by ${t.delegated_by_name || 'Team Member'}`,
              details: t.description || `Priority: ${t.priority || 'MEDIUM'}`,
              dueTime: t.deadline ? new Date(t.deadline).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' }) : '',
              targetTab: 'delegation',
              rawItem: t,
              isUrgent: t.priority === 'URGENT' || t.priority === 'HIGH'
            });
          }
        }
      })
      .on('postgres_changes', {
        event: '*',
        schema: 'public',
        table: 'party_complaints'
      }, scheduleAlertSync)
      .on('postgres_changes', {
        event: '*',
        schema: 'public',
        table: 'recruitment_candidates'
      }, scheduleAlertSync)
      .subscribe();

    // 2. Window event listeners for live test alerts & config updates from Settings
    const handleTestNotificationEvent = (e) => {
      const d = e.detail || {};
      triggerUnifiedAlert({
        id: `test_${Date.now()}`,
        type: 'test',
        title: d.title || '🎯 Test Alert Preview',
        subtitle: d.message || 'Notification preview from Settings',
        details: 'This alert was triggered by Settings > Notifications & Alerts demo test.',
        dueTime: d.dueTime || '18:00',
        targetTab: 'settings',
        forcePopupStyle: d.popupStyle
      });
    };

    const handleConfigUpdatedEvent = () => {
      fetchAndProcessUserAlertsRef.current();
    };

    // Periodic background sync every 2 minutes while CRM is open/minimized
    const alertInterval = setInterval(() => fetchAndProcessUserAlertsRef.current(), 2 * 60 * 1000);

    window.addEventListener('crm_test_notification', handleTestNotificationEvent);
    window.addEventListener('crm_config_updated', handleConfigUpdatedEvent);

    return () => {
      clearInterval(alertInterval);
      if (debounceTimer) clearTimeout(debounceTimer);
      supabase.removeChannel(delegationRealtimeChannel);
      window.removeEventListener('crm_test_notification', handleTestNotificationEvent);
      window.removeEventListener('crm_config_updated', handleConfigUpdatedEvent);
    };
  }, [userEmail, effectiveTenantId]);

  // Periodic check for checklist slot times (runs purely in-memory against local state, ZERO network calls & ZERO rerenders)
  useEffect(() => {
    const checkChecklistSlots = () => {
      const slots = userChecklistSlotsRef.current;
      if (!slots || slots.length === 0) return;
      for (const s of slots) {
        if (s.isExpired || s.isBeforeStart || s.canExecute === false) continue;
        const slotKey = `${s.templateId}_${s.periodKey}`;
        if (!notifiedChecklistKeysRef.current.has(slotKey)) {
          notifiedChecklistKeysRef.current.add(slotKey);
          triggerUnifiedAlert({
            id: slotKey,
            type: 'checklist',
            title: `📋 Checklist Due: ${s.baseTitle}`,
            subtitle: `${s.slotLabel} (Due: ${s.dueTime})`,
            details: 'Your scheduled checklist is open and awaiting submission.',
            dueTime: s.dueTime,
            targetTab: 'checklist',
            rawItem: s,
            isUrgent: true
          });
        }
      }
    };

    checkChecklistSlots();
    const checklistTimer = setInterval(checkChecklistSlots, 10000);
    return () => clearInterval(checklistTimer);
  }, []);

  useEffect(() => {
    markLeadStartupTiming('content-gate', { isMounted, activeTab, loadingLeads,
      count: leads.length, offlineAllowed: isCurrentTabAllowedOffline,
      leadsVisited: visitedTabs.has('leads') });
  }, [isMounted, activeTab, loadingLeads, leads.length, isCurrentTabAllowedOffline, visitedTabs]);

  // Realtime Alert Subscription for Field Force GPS Tampering (for Admin / Manager / HOD)
  const [fieldGpsTamperAlert, setFieldGpsTamperAlert] = useState(null);

  useEffect(() => {
    const isSupervisorOrAdmin = isMasterAdmin || isAdmin ||
      ['manager', 'hod', 'director', 'general manager', 'team lead', 'supervisor', 'admin'].includes(String(userRole || '').trim().toLowerCase()) ||
      Boolean(moduleAccess?.['field_force']?.write || moduleAccess?.['field_force']?.full);

    if (!isSupervisorOrAdmin || !userCompany) return;

    const channelName = `crm-tenant-alerts:${userCompany}`;
    const alertChan = supabase
      .channel(channelName)
      .on('broadcast', { event: 'FIELD_GPS_TAMPER_ALERT' }, (payload) => {
        const data = payload?.payload;
        if (!data || !data.userName) return;

        // Play urgent tamper alarm
        try {
          if (typeof window !== 'undefined') {
            const AudioCtx = window.AudioContext || window.webkitAudioContext;
            if (AudioCtx) {
              const ctx = new AudioCtx();
              const now = ctx.currentTime;
              const tones = [
                { freq: 900, start: now, dur: 0.15 },
                { freq: 600, start: now + 0.16, dur: 0.15 },
                { freq: 900, start: now + 0.32, dur: 0.25 }
              ];
              tones.forEach(t => {
                const osc = ctx.createOscillator();
                const gain = ctx.createGain();
                osc.type = 'sawtooth';
                osc.frequency.setValueAtTime(t.freq, t.start);
                gain.gain.setValueAtTime(0.25, t.start);
                gain.gain.exponentialRampToValueAtTime(0.001, t.start + t.dur);
                osc.connect(gain);
                gain.connect(ctx.destination);
                osc.start(t.start);
                osc.stop(t.start + t.dur);
              });
            }
          }
        } catch (e) {
          console.warn('Audio tamper chime blocked:', e);
        }

        setFieldGpsTamperAlert(data);

        // Also trigger unified desktop notification
        try {
          void dispatchDesktopNotification(
            `🚨 GPS Warning: ${data.userName}`,
            data.message || `${data.userName} disabled location during duty hours.`,
            '/field_force?tab=live_radar',
            () => {
              if (data.userId && typeof window !== 'undefined') {
                try {
                  localStorage.setItem(`crm_last_field_exec_${userCompany || 'New Swan Group'}`, data.userId);
                  window.dispatchEvent(new CustomEvent('crm_select_field_exec', { detail: { userId: data.userId } }));
                } catch {}
              }
              handleFieldForceSubTabChange('live_radar');
            }
          );
        } catch {}
      })
      .subscribe();

    return () => {
      supabase.removeChannel(alertChan).catch(() => {});
    };
  }, [userCompany, userRole, isAdmin, isMasterAdmin, moduleAccess]);

  const canShowLeadProfileDock = isMounted && canRead && userId &&
    isTabPermitted('leads', moduleAccess, userRole, effectiveTenantEntitlements, effectiveTenantId, userEmail);
  const leadProfileDockScope = canShowLeadProfileDock
    ? JSON.stringify([userId, effectiveTenantId, userCompany, userRole])
    : null;
  const minimizedLeadDock = useMinimizedLeadProfiles(leadProfileDockScope, leads);

  const restoreMinimizedLeadProfile = (id) => {
    setPendingMinimizedLead({ scope: leadProfileDockScope, id });
    if (activeTab !== 'leads') handleTabChange('leads');
  };

  const closeMinimizedLeadProfile = (id) => {
    minimizedLeadDock.update(current => current.filter(profile => profile.id !== id));
    setPendingMinimizedLead(current => current?.id === id ? null : current);
  };

  if (isMounted && !isUserPlatformAllowed(moduleAccess, userRole, null, userEmail)) {
    const currentPlatKey = getActiveClientPlatformKey();
    const currentPlatMeta = PLATFORM_ACCESS_OPTIONS.find(p => p.key === currentPlatKey) || PLATFORM_ACCESS_OPTIONS[0];
    const allowedPlatList = PLATFORM_ACCESS_OPTIONS.filter(p => !moduleAccess?.allowed_platforms || moduleAccess.allowed_platforms[p.key] !== false);

    return (
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', height: '100vh', width: '100vw', background: '#f8fafc', padding: '1.5rem' }}>
        <div style={{ maxWidth: '460px', width: '100%', background: '#ffffff', borderRadius: '16px', padding: '2rem', border: '1px solid #e2e8f0', boxShadow: '0 20px 45px rgba(15, 23, 42, 0.1)', textAlign: 'center' }}>
          <div style={{ width: '56px', height: '56px', margin: '0 auto 1rem', borderRadius: '50%', background: '#fef2f2', border: '1px solid #fecaca', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#dc2626' }}>
            <Shield size={28} />
          </div>
          <h2 style={{ margin: '0 0 0.5rem', fontSize: '1.25rem', fontWeight: 800, color: '#0f172a' }}>
            Device Platform Restricted
          </h2>
          <p style={{ margin: '0 0 1rem', fontSize: '0.88rem', color: '#475569', lineHeight: 1.5 }}>
            Your account (<strong>{userName || userEmail}</strong>) is currently restricted from opening SPC Workspace on <strong>{currentPlatMeta.emoji} {currentPlatMeta.label}</strong>.
          </p>
          <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '10px', padding: '0.75rem 1rem', marginBottom: '1.25rem', textAlign: 'left' }}>
            <div style={{ fontSize: '0.72rem', fontWeight: 700, color: '#64748b', textTransform: 'uppercase', marginBottom: '0.4rem' }}>
              Allowed Devices for Your Account
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem' }}>
              {allowedPlatList.length === 0 ? (
                <span style={{ fontSize: '0.8rem', color: '#dc2626', fontWeight: 600 }}>All platforms disabled. Contact Admin.</span>
              ) : allowedPlatList.map(p => (
                <span key={p.key} style={{ fontSize: '0.76rem', fontWeight: 700, padding: '0.2rem 0.55rem', borderRadius: '6px', background: `${p.color}15`, color: p.color, border: `1px solid ${p.color}33` }}>
                  {p.emoji} {p.label}
                </span>
              ))}
            </div>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '0.45rem', width: '100%', padding: '0.65rem 1.25rem', borderRadius: '8px', border: 'none', background: '#dc2626', color: '#ffffff', fontWeight: 700, fontSize: '0.88rem', cursor: 'pointer' }}
          >
            <LogOut size={16} /> Sign Out
          </button>
        </div>
      </div>
    );
  }

  if (userRole === 'customer') {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', height: '100vh', width: '100vw', background: 'linear-gradient(135deg, #020617 0%, #0b1329 50%, #030712 100%)' }}>
        <header style={{ height: '64px', borderBottom: '1px solid rgba(255, 255, 255, 0.08)', background: 'rgba(15, 23, 42, 0.4)', backdropFilter: 'blur(12px)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 2rem', zIndex: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', color: '#3b82f6', fontWeight: 600 }}>
            <div style={{ background: 'rgba(59, 130, 246, 0.1)', padding: '0.4rem', borderRadius: '8px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <Bot size={20} />
            </div>
            <span style={{ color: '#fff', fontSize: '1.05rem', fontWeight: 700 }}>SuPuja Customer Assistant</span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '1.25rem' }}>
            <span style={{ fontSize: '0.85rem', color: '#94a3b8', fontWeight: 500 }}>Logged in as {userName || 'Customer'}</span>
            <button 
              onClick={handleLogout}
              style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', background: 'rgba(239, 68, 68, 0.08)', border: '1px solid rgba(239, 68, 68, 0.2)', padding: '0.45rem 1rem', borderRadius: '8px', color: '#ef4444', cursor: 'pointer', fontSize: '0.85rem', fontWeight: 600, transition: 'all 0.2s' }}
            >
              <LogOut size={16} /> Logout
            </button>
          </div>
        </header>
        <div style={{ flex: 1, minHeight: 0, position: 'relative' }}>
          <AiAssistantModule userRole={userRole} userId={userId} lastScreenCapture={null} />
        </div>
      </div>
    );
  }

  const ssrSafePlatformKey = isMounted ? null : 'all';
  const canShowSidebarModule = (modId, legacyAllowed = false) => {
    if (isMounted && !isModuleVisibleOnPlatform(modId, moduleAccess, userRole, userEmail)) {
      return false;
    }
    return Boolean(legacyAllowed);
  };
  const canShowExistingSettings = canShowSidebarModule('settings', userRole === 'admin' || userRole === 'Admin' || moduleAccess['settings']?.view || globalRolePermissions?.editSettings);
  const canOpenCallingDesk = canShowSidebarModule('callcenter', isTabPermitted('callcenter', moduleAccess, userRole, tenantEntitlements, tenantId, userEmail) || userRole === 'admin' || userRole === 'Admin' || moduleAccess['callcenter']?.view);
  const canOpenAiVoice = isTabPermitted('aicallcenter', moduleAccess, userRole, effectiveTenantEntitlements, effectiveTenantId, userEmail);
  const aiVoiceSubpages = canOpenAiVoice
    ? AI_VOICE_SUBPAGES.filter(({ id }) => isMasterAdmin || getSubItemPermissions(moduleAccess, userRole, 'aicallcenter', id, ssrSafePlatformKey).view)
    : [];
  const aiVoiceRoute = resolveAiVoiceRoute(pathname, searchParams, aiVoiceSubpages);

  const showAnalyticsModule = canShowSidebarModule('dashboard', userRole === 'admin' || userRole === 'Admin' || moduleAccess['analytics']?.view);
  const showAiChatbotModule = canShowSidebarModule('ai', isTabPermitted('ai', moduleAccess, userRole, tenantEntitlements, tenantId, userEmail) || userRole === 'admin' || userRole === 'Admin' || moduleAccess['ai']?.view || moduleAccess['new_swan_ai']?.view);
  const showCallCenterModule = Boolean(canOpenCallingDesk || canOpenCallContacts);
  const showAiVoiceModule = aiVoiceSubpages.length > 0;
  const showAttendanceModule = canShowSidebarModule('attendance', (userRole === 'admin' || userRole === 'Admin') || moduleAccess['attendance']?.view);
  const showChecklistModule = canShowSidebarModule('checklist', (userRole === 'admin' || userRole === 'Admin') || moduleAccess['checklist']?.view !== false);
  const showDelegationModule = canShowSidebarModule('delegation', (userRole === 'admin' || userRole === 'Admin') || moduleAccess['delegation']?.view !== false);
  const showTaskPlannerModule = canShowSidebarModule(
    'task_planner',
    isFeatureEntitled('task_planner', effectiveTenantEntitlements, effectiveTenantId) &&
      ((userRole === 'admin' || userRole === 'Admin') || isTabPermitted('task_planner', moduleAccess, userRole, effectiveTenantEntitlements, effectiveTenantId, userEmail))
  );
  const showFieldForceModule = canShowSidebarModule(
    'field_force',
    isFeatureEntitled('field_force', effectiveTenantEntitlements, effectiveTenantId) &&
      ((userRole === 'admin' || userRole === 'Admin') || isTabPermitted('field_force', moduleAccess, userRole, effectiveTenantEntitlements, effectiveTenantId, userEmail))
  );
  const hasWorkspaceModules = Boolean(
    showAnalyticsModule ||
    showAiChatbotModule ||
    showCallCenterModule ||
    showAiVoiceModule ||
    showAttendanceModule ||
    showChecklistModule ||
    showDelegationModule ||
    showTaskPlannerModule ||
    showFieldForceModule
  );
  const activeSidebarCategory = getCategoryForTab(activeTab);

  const allowedAnalyticsChannelPages = isTabPermitted('dashboard', moduleAccess, userRole, effectiveTenantEntitlements, effectiveTenantId, userEmail)
    ? ANALYTICS_CHANNEL_PAGES.filter(page =>
        getSubItemPermissions(moduleAccess, userRole, 'analytics', page.id, ssrSafePlatformKey).view &&
        (checkIsAdminRole(userRole) ||
          moduleAccess?.analytics?.sub_items?.[page.id]?.view === true ||
          (isTabPermitted(page.moduleId, moduleAccess, userRole, effectiveTenantEntitlements, effectiveTenantId, userEmail) &&
            getSubItemPermissions(moduleAccess, userRole, page.moduleId, page.moduleTab, ssrSafePlatformKey).view)))
    : [];
  const selectedAnalyticsChannelPage = getAnalyticsChannelPage(dashboardSubTab);
  const activeAnalyticsChannelPage = activeTab === 'dashboard' ? selectedAnalyticsChannelPage : undefined;
  const showAnalyticsChannelPage = allowedAnalyticsChannelPages.includes(activeAnalyticsChannelPage);

  const canManageSaaSBilling = !isMasterAdmin && ['admin', 'tenant_admin', 'superadmin'].includes(String(userRole || '').trim().toLowerCase());
  const allowExpiredBilling = Boolean(canManageSaaSBilling && expiredBillingView && activeTab === 'settings' && currentSettingSubTab === 'subscription_billing');

  return (
    <div className="app-layout">
      <ResponsiveTableResizer />
      <SubscriptionExpiredModal
        subscription={tenantSubscription}
        isMasterAdmin={isMasterAdmin}
        canManageBilling={canManageSaaSBilling}
        allowBillingView={allowExpiredBilling}
        onExitBillingView={() => setExpiredBillingView(false)}
      />
      <AddonPurchaseModal
        tenantId={effectiveTenantId}
        subscription={tenantSubscription}
        entitlements={effectiveTenantEntitlements}
      />
      {/* Mobile Overlay */}
      <div className={`sidebar-overlay ${isSidebarOpen ? 'open' : ''}`} onClick={() => setIsSidebarOpen(false)}></div>

      {/* Sidebar */}
      <aside 
        ref={sidebarRef}
        className={`sidebar spc-sidebar ${isSidebarOpen ? 'open' : ''} ${isSidebarCollapsed ? 'collapsed' : ''}`}
        onScroll={(e) => updateSidebarScrollState(e.currentTarget)}
        onMouseEnter={() => {
          if (!sidebarAutoHide || isThemePreview) return;
          if (typeof window !== 'undefined' && window.innerWidth <= 1024) return;
          if (autoHideTimerRef.current) {
            clearTimeout(autoHideTimerRef.current);
            autoHideTimerRef.current = null;
          }
          if (isSidebarCollapsed) setIsSidebarCollapsed(false);
        }}
        onMouseLeave={() => {
          if (!sidebarAutoHide || isThemePreview) return;
          if (typeof window !== 'undefined' && window.innerWidth <= 1024) return;
          if (autoHideTimerRef.current) clearTimeout(autoHideTimerRef.current);
          autoHideTimerRef.current = setTimeout(() => {
            setIsSidebarCollapsed(true);
          }, 220);
        }}
      >
        <div
          ref={sidebarHeaderRef}
          className="sidebar-header"
          style={{
            display: 'flex',
            justifyContent: isSidebarCollapsed && !isSidebarOpen ? 'center' : 'space-between',
            alignItems: 'center',
            gap: isSidebarCollapsed && !isSidebarOpen ? '0' : '0.5rem',
            position: 'relative',
            padding: isSidebarCollapsed && !isSidebarOpen ? '0.9rem 0' : '0.9rem 1rem',
            borderBottom: '1px solid var(--border-light)'
          }}
        >
          <div 
            onClick={() => { if (isSidebarCollapsed) setIsSidebarCollapsed(false); }}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: isSidebarCollapsed && !isSidebarOpen ? '0' : '0.65rem',
              overflow: 'hidden',
              minWidth: 0,
              cursor: isSidebarCollapsed ? 'pointer' : 'default',
              justifyContent: isSidebarCollapsed && !isSidebarOpen ? 'center' : 'flex-start',
              width: isSidebarCollapsed && !isSidebarOpen ? '100%' : 'auto'
            }}
            title={isSidebarCollapsed ? "Click to expand sidebar" : undefined}
          >
            <div className="spc-sidebar-logo" style={{
              width: isSidebarCollapsed ? '38px' : '36px',
              height: isSidebarCollapsed ? '38px' : '36px',
              margin: isSidebarCollapsed && !isSidebarOpen ? '0 auto' : undefined,
              borderRadius: '10px',
              background: '#ffffff',
              padding: '2px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
              boxShadow: '0 2px 8px rgba(0,0,0,0.08), 0 0 0 1px var(--border-light)',
              overflow: 'hidden'
            }}>
              <img 
                src="/supuja-logo.png" 
                alt="SPC Workspace" 
                style={{ width: '100%', height: '100%', objectFit: 'contain' }} 
              />
            </div>
            {(!isSidebarCollapsed || isSidebarOpen) && (
              <div className="sidebar-brand-text" style={{ display: 'flex', flexDirection: 'column', minWidth: 0, lineHeight: 1.15 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                  <span className="sidebar-title" style={{ fontWeight: 800, fontSize: '1.05rem', color: 'var(--text-primary)', letterSpacing: '-0.02em', margin: 0 }}>SPC</span>
                  <span style={{ fontWeight: 700, fontSize: '0.88rem', color: 'var(--accent-color)', letterSpacing: '-0.01em' }}>Workspace</span>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', marginTop: '2px' }}>
                  <span
                    suppressHydrationWarning
                    style={{
                      fontSize: '0.62rem',
                      fontWeight: 700,
                      color: 'var(--accent-color)',
                      background: 'var(--nav-active-bg)',
                      padding: '0.1rem 0.45rem',
                      borderRadius: '9999px',
                      border: '1px solid rgba(37, 99, 235, 0.2)',
                      letterSpacing: '0.02em'
                    }}
                  >
                    v{pkg.version || '1.0.584'}
                  </span>
                </div>
              </div>
            )}
          </div>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: isSidebarCollapsed && !isSidebarOpen ? '0' : '0.35rem',
              flexShrink: 0,
              width: isSidebarCollapsed && !isSidebarOpen ? 0 : 'auto',
              overflow: 'visible'
            }}
          >
            <button
              type="button"
              data-flat="true"
              onClick={() => setIsSidebarOpen(false)}
              className="mobile-only"
              aria-label="Close navigation menu"
              style={{
                background: 'transparent',
                border: '1px solid var(--border-light)',
                borderRadius: '8px',
                width: '32px',
                height: '32px',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
                color: 'var(--text-secondary)',
                flexShrink: 0
              }}
            >
              <X size={18} />
            </button>
            {!isSidebarCollapsed && (
              <>
                <button
                  type="button"
                  data-flat="true"
                  onClick={toggleSidebarAutoCollapse}
                  className="sidebar-collapse-toggle desktop-only-icon"
                  aria-pressed={sidebarAutoCollapseInactive}
                  title={sidebarAutoCollapseInactive ? 'Auto-Collapse Others: ON (only active menu stays open — click for multi-open)' : 'Auto-Collapse Others: OFF (multiple menus stay open — click to auto-collapse)'}
                  style={{
                    background: sidebarAutoCollapseInactive ? 'var(--accent-color)' : 'transparent',
                    border: sidebarAutoCollapseInactive ? '1px solid var(--accent-color)' : '1px dashed var(--border-light)',
                    cursor: 'pointer',
                    color: sidebarAutoCollapseInactive ? 'var(--crm-theme-on-accent, #ffffff)' : 'var(--text-secondary)',
                    opacity: sidebarAutoCollapseInactive ? 1 : 0.65,
                    boxShadow: sidebarAutoCollapseInactive ? '0 2px 6px color-mix(in srgb, var(--accent-color) 35%, transparent)' : 'none',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    padding: '0.25rem',
                    borderRadius: '8px',
                    width: '26px',
                    height: '26px',
                    transition: 'all 0.2s cubic-bezier(0.16, 1, 0.3, 1)'
                  }}
                >
                  {sidebarAutoCollapseInactive ? <FoldVertical size={14} /> : <UnfoldVertical size={14} />}
                </button>
                <button
                  type="button"
                  data-flat="true"
                  onClick={toggleSidebarAutoHide}
                  className="sidebar-collapse-toggle desktop-only-icon"
                  aria-pressed={sidebarAutoHide}
                  title={sidebarAutoHide ? 'Auto-Hide Sidebar: ON (collapses on mouse leave — click to pin open)' : 'Auto-Hide Sidebar: OFF (pinned open — click to auto-hide on mouse leave)'}
                  style={{
                    background: sidebarAutoHide ? 'var(--accent-color)' : 'transparent',
                    border: sidebarAutoHide ? '1px solid var(--accent-color)' : '1px dashed var(--border-light)',
                    cursor: 'pointer',
                    color: sidebarAutoHide ? 'var(--crm-theme-on-accent, #ffffff)' : 'var(--text-secondary)',
                    opacity: sidebarAutoHide ? 1 : 0.65,
                    boxShadow: sidebarAutoHide ? '0 2px 6px color-mix(in srgb, var(--accent-color) 35%, transparent)' : 'none',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    padding: '0.25rem',
                    borderRadius: '8px',
                    width: '26px',
                    height: '26px',
                    transition: 'all 0.2s cubic-bezier(0.16, 1, 0.3, 1)'
                  }}
                >
                  {sidebarAutoHide ? <PanelLeftClose size={14} /> : <PanelLeft size={14} />}
                </button>
              </>
            )}
            <button 
              onClick={() => setIsSidebarCollapsed(!isSidebarCollapsed)} 
              className="sidebar-collapse-toggle desktop-only-icon"
              style={{
                background: isSidebarCollapsed ? 'var(--bg-surface)' : 'var(--nav-active-bg)',
                border: '1px solid var(--border-light)',
                cursor: 'pointer',
                color: 'var(--accent-color)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                padding: '0.25rem',
                borderRadius: isSidebarCollapsed ? '50%' : '8px',
                position: isSidebarCollapsed ? 'absolute' : 'static',
                right: isSidebarCollapsed ? '-10px' : 'auto',
                top: isSidebarCollapsed ? '50%' : 'auto',
                transform: isSidebarCollapsed ? 'translateY(-50%)' : 'none',
                boxShadow: '0 2px 6px rgba(0,0,0,0.08)',
                zIndex: 25,
                width: isSidebarCollapsed ? '24px' : '26px',
                height: isSidebarCollapsed ? '24px' : '26px',
                transition: 'all 0.2s cubic-bezier(0.16, 1, 0.3, 1)'
              }}
              title={isSidebarCollapsed ? "Expand Sidebar" : "Collapse Sidebar"}
            >
              {isSidebarCollapsed ? <ChevronRight size={13} /> : <ChevronLeft size={15} />}
            </button>
          </div>
        </div>
        <nav 
          ref={navListRef}
          className="nav-list"
          onScroll={(e) => {
            if (sidebarRef.current && sidebarRef.current.scrollTop > 0) {
              updateSidebarScrollState(sidebarRef.current);
            } else {
              updateSidebarScrollState(e.currentTarget);
            }
          }}
        >
          {/* Position #1: 🏠 Home Workspace + Solution 2 Compact Sticky Freeze */}
          {canShowSidebarModule('home', true) && (
            <div 
              className={`sidebar-sticky-home ${isSidebarScrolled ? 'scrolled' : ''}`}
              style={{
                position: 'sticky',
                top: 0,
                zIndex: 25,
                backgroundColor: 'var(--bg-surface)',
                boxShadow: isSidebarScrolled ? '0 4px 12px rgba(0,0,0,0.06), 0 1px 0 var(--border-light)' : 'none',
                transition: 'box-shadow 0.2s ease, border-color 0.2s ease',
                margin: isSidebarCollapsed ? '0 auto 2px' : (isSidebarScrolled ? '-0.45rem -0.35rem 3px -0.35rem' : '0 0 2px 0'),
                padding: isSidebarCollapsed ? '0' : (isSidebarScrolled ? '0.35rem 0.45rem' : '0'),
                borderBottom: isSidebarScrolled ? '1px solid var(--border-light)' : 'none',
                display: 'flex',
                alignItems: 'center',
                gap: isSidebarScrolled && !isSidebarCollapsed ? '0.35rem' : '0.45rem',
                width: isSidebarCollapsed ? 'auto' : (isSidebarScrolled ? 'calc(100% + 0.7rem)' : '100%'),
                maxWidth: isSidebarCollapsed ? 'none' : (isSidebarScrolled ? 'calc(100% + 0.7rem)' : '100%'),
                boxSizing: 'border-box'
              }}
            >
              {/* When scrolled down in expanded sidebar: Mini-Brand SPC Logo */}
              {isSidebarScrolled && !isSidebarCollapsed && (
                <div 
                  onClick={() => {
                    if (sidebarRef.current) {
                      sidebarRef.current.scrollTo({ top: 0, behavior: 'smooth' });
                    }
                    if (navListRef.current) {
                      navListRef.current.scrollTo({ top: 0, behavior: 'smooth' });
                    }
                  }}
                  title="Scroll to top / SPC Brand"
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.28rem',
                    cursor: 'pointer',
                    padding: '0.18rem 0.38rem',
                    borderRadius: '8px',
                    background: 'var(--bg-main, rgba(0,0,0,0.03))',
                    border: '1px solid var(--border-light)',
                    flexShrink: 0,
                    transition: 'transform 0.15s ease'
                  }}
                >
                  <div style={{
                    width: '20px',
                    height: '20px',
                    borderRadius: '5px',
                    background: '#ffffff',
                    padding: '1px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    boxShadow: '0 1px 3px rgba(0,0,0,0.1)',
                    overflow: 'hidden',
                    flexShrink: 0
                  }}>
                    <img 
                      src="/supuja-logo.png" 
                      alt="SPC" 
                      style={{ width: '100%', height: '100%', objectFit: 'contain' }} 
                    />
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.22rem' }}>
                    <span style={{ fontWeight: 800, fontSize: '0.76rem', color: 'var(--text-primary)', letterSpacing: '-0.02em', lineHeight: 1 }}>SPC</span>
                    <span
                      suppressHydrationWarning
                      style={{
                        fontSize: '0.56rem',
                        fontWeight: 700,
                        color: 'var(--accent-color)',
                        background: 'var(--nav-active-bg)',
                        padding: '0.04rem 0.3rem',
                        borderRadius: '9999px',
                        border: '1px solid rgba(37, 99, 235, 0.2)',
                        letterSpacing: '0.01em',
                        whiteSpace: 'nowrap',
                        lineHeight: 1.25
                      }}
                    >
                      v{pkg.version || '1.0.584'}
                    </span>
                  </div>
                </div>
              )}

              {/* Home Navigation Button */}
              <button 
                onClick={() => handleTabChange('home')}
                className="nav-item" 
                data-active={activeTab === 'home'}
                title={isSidebarCollapsed ? "Home Workspace" : undefined}
                style={{
                  '--nav-item-color': '#2563eb',
                  ...(isSidebarScrolled && !isSidebarCollapsed ? {
                    width: 'auto',
                    flex: '1 1 0%',
                    minWidth: 0,
                    gap: '0.4rem',
                    padding: '0.28rem 0.45rem',
                    borderRadius: '8px',
                  } : {
                    width: '100%',
                    flex: '1 1 0%',
                    minWidth: 0,
                  }),
                  textAlign: 'left',
                  cursor: 'pointer',
                  fontFamily: 'inherit',
                  display: 'flex',
                  alignItems: 'center',
                  marginBottom: '0',
                }}
              >
                {!isSidebarScrolled && !isSidebarCollapsed && (
                  <span className="nav-chevron nav-chevron-spacer" aria-hidden="true" />
                )}
                {renderNavIconBadge(<Home size={18} />, '#2563eb')}
                <span>Home</span>
              </button>

              {/* Scrolled Collapse Toggle on right */}
              {isSidebarScrolled && !isSidebarCollapsed && (
                <button
                  onClick={() => setIsSidebarCollapsed(true)}
                  title="Collapse Sidebar"
                  className="desktop-only-icon"
                  style={{
                    background: 'var(--nav-active-bg)',
                    border: '1px solid var(--border-light)',
                    cursor: 'pointer',
                    color: 'var(--accent-color)',
                    padding: '0.25rem',
                    borderRadius: '6px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0,
                    width: '24px',
                    height: '24px'
                  }}
                >
                  <ChevronLeft size={14} />
                </button>
              )}
            </div>
          )}

          {/* MASTER SYSTEM CATEGORY ACCORDION (Master Admin Only) */}
          {isMasterAdmin && (
            <div>
              <button
                onClick={() => toggleCategory('Master System')}
                className="category-header"
                data-active={activeTab === 'saas_master' || activeTab === 'saas_studio' || activeTab === 'config_master'}
                suppressHydrationWarning
              >
                {expandedCategories['Master System'] ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                <span>Master System</span>
              </button>

              <div
                className={`category-modules-list ${(isSidebarCollapsed || expandedCategories['Master System']) ? 'expanded' : ''}`}
                suppressHydrationWarning
              >
                <div className="category-modules-inner">
                  {/* 1. SaaS Master */}
                  <SidebarSubmenu collapsed={isSidebarCollapsed}>
                    <button
                      onClick={() => {
                        const isCurrentlyActive = activeTab === 'saas_master' || activeTab === 'saas_studio';
                        if (isSidebarCollapsed) {
                          setIsSidebarCollapsed(false);
                          setSaasMenuExpanded(true);
                        } else if (!isCurrentlyActive) {
                          setSaasMenuExpanded(true);
                        } else {
                          setSaasMenuExpanded(!saasMenuExpanded);
                        }
                        if (!isCurrentlyActive) handleTabChange('saas_master');
                      }}
                      className="nav-item"
                      data-active={activeTab === 'saas_master' || activeTab === 'saas_studio'}
                      data-expanded={saasMenuExpanded ? 'true' : undefined}
                      title={isSidebarCollapsed ? "SaaS Master" : undefined}
                      style={{
                        '--nav-item-color': '#f59e0b',
                        width: '100%',
                        textAlign: 'left',
                        cursor: 'pointer',
                        fontFamily: 'inherit',
                        display: 'flex',
                        alignItems: 'center',
                      }}
                    >
                      <span className="nav-chevron">
                        {saasMenuExpanded ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                      </span>
                      {renderNavIconBadge(<Crown />, '#f59e0b')}
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%', minWidth: 0 }}>
                        <span>SaaS Master</span>
                        <span style={{
                          fontSize: '0.60rem',
                          background: 'linear-gradient(135deg, #fef3c7 0%, #fde68a 100%)',
                          color: '#92400e',
                          padding: '1px 5px',
                          borderRadius: '999px',
                          fontWeight: 800,
                          letterSpacing: '0.04em',
                          border: '1px solid #fcd34d',
                          flexShrink: 0
                        }}>
                          SAAS
                        </span>
                      </div>
                    </button>

                    <div className={`submenu-list ${saasMenuExpanded ? 'expanded' : ''}`} style={{ '--nav-item-color': '#f59e0b' }}>
                      <div className="submenu-inner">
                        <button
                          onClick={() => handleSaasSubTabChange('pricing')}
                          className="submenu-item"
                          data-active={(activeTab === 'saas_master' || activeTab === 'saas_studio') && (saasSubTab === 'pricing' || !saasSubTab)}
                        >
                          💵 Pricing Catalog
                        </button>
                        <button
                          onClick={() => handleSaasSubTabChange('tenants')}
                          className="submenu-item"
                          data-active={(activeTab === 'saas_master' || activeTab === 'saas_studio') && (saasSubTab === 'tenants' || saasSubTab === 'workspaces')}
                        >
                          🏢 Workspaces 360°
                        </button>
                        <button
                          onClick={() => handleSaasSubTabChange('modules')}
                          className="submenu-item"
                          data-active={(activeTab === 'saas_master' || activeTab === 'saas_studio') && saasSubTab === 'modules'}
                        >
                          📦 Modules &amp; Quotas
                        </button>
                        <button
                          onClick={() => handleSaasSubTabChange('telephony')}
                          className="submenu-item"
                          data-active={(activeTab === 'saas_master' || activeTab === 'saas_studio') && saasSubTab === 'telephony'}
                        >
                          📞 Telephony &amp; SMTP
                        </button>
                        <button
                          onClick={() => handleSaasSubTabChange('billing')}
                          className="submenu-item"
                          data-active={(activeTab === 'saas_master' || activeTab === 'saas_studio') && (saasSubTab === 'billing' || saasSubTab === 'invoices')}
                        >
                          🧾 Master Invoices
                        </button>
                        <button
                          onClick={() => handleSaasSubTabChange('requests')}
                          className="submenu-item"
                          data-active={(activeTab === 'saas_master' || activeTab === 'saas_studio') && saasSubTab === 'requests'}
                        >
                          ⏳ Pending Requests
                        </button>
                        <button
                          onClick={() => handleSaasSubTabChange('trials')}
                          className="submenu-item"
                          data-active={(activeTab === 'saas_master' || activeTab === 'saas_studio') && saasSubTab === 'trials'}
                        >
                          🎁 Trials & Expiry
                        </button>
                        <button
                          onClick={() => handleSaasSubTabChange('analytics')}
                          className="submenu-item"
                          data-active={(activeTab === 'saas_master' || activeTab === 'saas_studio') && saasSubTab === 'analytics'}
                        >
                          📊 Usage & Matrix
                        </button>
                      </div>
                    </div>
                  </SidebarSubmenu>

                  {/* 2. Config Master */}
                  <SidebarSubmenu collapsed={isSidebarCollapsed}>
                    <button
                      onClick={() => {
                        const isCurrentlyActive = activeTab === 'config_master';
                        if (isSidebarCollapsed) {
                          setIsSidebarCollapsed(false);
                          setConfigMasterMenuExpanded(true);
                        } else if (!isCurrentlyActive) {
                          setConfigMasterMenuExpanded(true);
                        } else {
                          setConfigMasterMenuExpanded(!configMasterMenuExpanded);
                        }
                        if (!isCurrentlyActive) handleTabChange('config_master');
                      }}
                      className="nav-item"
                      data-active={activeTab === 'config_master'}
                      data-expanded={configMasterMenuExpanded ? 'true' : undefined}
                      title={isSidebarCollapsed ? "Config Master" : undefined}
                      style={{
                        '--nav-item-color': '#6366f1',
                        width: '100%',
                        textAlign: 'left',
                        cursor: 'pointer',
                        fontFamily: 'inherit',
                        display: 'flex',
                        alignItems: 'center',
                      }}
                    >
                      <span className="nav-chevron">
                        {configMasterMenuExpanded ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                      </span>
                      {renderNavIconBadge(<Sliders />, '#6366f1')}
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%', minWidth: 0 }}>
                        <span>Config Master</span>
                        <span style={{
                          fontSize: '0.60rem',
                          background: 'linear-gradient(135deg, #e0e7ff 0%, #c7d2fe 100%)',
                          color: '#3730a3',
                          padding: '1px 5px',
                          borderRadius: '999px',
                          fontWeight: 800,
                          letterSpacing: '0.04em',
                          border: '1px solid #a5b4fc',
                          flexShrink: 0
                        }}>
                          CONFIG
                        </span>
                      </div>
                    </button>

                    <div className={`submenu-list ${configMasterMenuExpanded ? 'expanded' : ''}`} style={{ '--nav-item-color': '#6366f1' }}>
                      <div className="submenu-inner">
                        <button
                          onClick={() => handleConfigMasterSubTabChange('notifications')}
                          className="submenu-item"
                          data-active={activeTab === 'config_master' && configMasterSubTab === 'notifications'}
                        >
                          🔔 User Notifications
                        </button>
                        <button
                          onClick={() => handleConfigMasterSubTabChange('messages')}
                          className="submenu-item"
                          data-active={activeTab === 'config_master' && (configMasterSubTab === 'messages' || !configMasterSubTab)}
                        >
                          🛡️ Platform Messaging & OTPs
                        </button>
                        <button
                          onClick={() => handleConfigMasterSubTabChange('status')}
                          className="submenu-item"
                          data-active={activeTab === 'config_master' && configMasterSubTab === 'status'}
                        >
                          🩺 System Health & Logs
                        </button>
                        <button
                          onClick={() => handleConfigMasterSubTabChange('automation')}
                          className="submenu-item"
                          data-active={activeTab === 'config_master' && configMasterSubTab === 'automation'}
                        >
                          ⚡ Automation & Webhook API
                        </button>
                        <button
                          onClick={() => handleConfigMasterSubTabChange('tenant_integrations')}
                          className="submenu-item"
                          data-active={activeTab === 'config_master' && configMasterSubTab === 'tenant_integrations'}
                        >
                          🔌 Tenant API & Integrations
                        </button>
                        <button
                          onClick={() => handleConfigMasterSubTabChange('navigation')}
                          className="submenu-item"
                          data-active={activeTab === 'config_master' && configMasterSubTab === 'navigation'}
                        >
                          🧭 Page Navigation Rules
                        </button>
                        <button
                          onClick={() => handleConfigMasterSubTabChange('offline_rule')}
                          className="submenu-item"
                          data-active={activeTab === 'config_master' && configMasterSubTab === 'offline_rule'}
                        >
                          📴 Offline Rules & Sync Policy
                        </button>
                        <button
                          onClick={() => handleConfigMasterSubTabChange('public_users')}
                          className="submenu-item"
                          data-active={activeTab === 'config_master' && configMasterSubTab === 'public_users'}
                        >
                          👥 Public User Management
                        </button>
                      </div>
                    </div>
                  </SidebarSubmenu>
                </div>
              </div>
            </div>
          )}

          {/* Subtle Divider Separating Master System from Regular Modules (Master Admin Only) */}
          {isMasterAdmin && hasWorkspaceModules && (
            <div className="sidebar-master-divider" role="separator" aria-hidden="true" />
          )}

          {showAnalyticsModule && (
            <SidebarSubmenu collapsed={isSidebarCollapsed}>
              <button 
                onClick={() => {
                  const isCurrentlyActive = activeTab === 'dashboard';
                  if (isSidebarCollapsed) {
                    setIsSidebarCollapsed(false);
                    setAnalyticsMenuExpanded(true);
                  } else if (!isCurrentlyActive) {
                    setAnalyticsMenuExpanded(true);
                  } else {
                    setAnalyticsMenuExpanded(!analyticsMenuExpanded);
                  }
                  if (!isCurrentlyActive) {
                    handleTabChange('dashboard');
                  }
                }}
                className="nav-item" 
                data-active={activeTab === 'dashboard'}
                data-expanded={analyticsMenuExpanded ? 'true' : undefined}
                title={isSidebarCollapsed ? "Analytics Dashboard" : undefined}
                style={{ '--nav-item-color': '#3b82f6', width: '100%', textAlign: 'left', cursor: 'pointer', fontFamily: 'inherit', display: 'flex', alignItems: 'center' }}
              >
                <span className="nav-chevron">
                  {analyticsMenuExpanded ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                </span>
                {renderNavIconBadge(<PieChart />, '#3b82f6')}
                <span>Analytics Dashboard</span>
              </button>

              <div className={`submenu-list ${analyticsMenuExpanded ? 'expanded' : ''}`} style={{ '--nav-item-color': '#3b82f6' }}>
                <div className="submenu-inner">
                  {getSubItemPermissions(moduleAccess, userRole, 'analytics', 'overview', ssrSafePlatformKey).view && (
                    <button
                      onClick={() => handleAnalyticsSubTabChange('overview')}
                      className="submenu-item"
                      data-active={activeTab === 'dashboard' && (dashboardSubTab === 'overview' || !dashboardSubTab)}
                    >
                      📊 Executive Overview
                    </button>
                  )}
                  {getSubItemPermissions(moduleAccess, userRole, 'analytics', 'scorecard', ssrSafePlatformKey).view && (
                    <button
                      onClick={() => handleAnalyticsSubTabChange('scorecard')}
                      className="submenu-item"
                      data-active={activeTab === 'dashboard' && dashboardSubTab === 'scorecard'}
                    >
                      🏆 Team Scorecard
                    </button>
                  )}
                  {getSubItemPermissions(moduleAccess, userRole, 'analytics', 'lead-data', ssrSafePlatformKey).view && (
                    <button
                      onClick={() => handleAnalyticsSubTabChange('lead-data')}
                      className="submenu-item"
                      data-active={activeTab === 'dashboard' && dashboardSubTab === 'lead-data'}
                    >
                      🗄️ Lead Data
                    </button>
                  )}
                  {getSubItemPermissions(moduleAccess, userRole, 'analytics', 'delegation', ssrSafePlatformKey).view && (
                    <button
                      onClick={() => handleAnalyticsSubTabChange('delegation')}
                      className="submenu-item"
                      data-active={activeTab === 'dashboard' && dashboardSubTab === 'delegation'}
                    >
                      📋 Delegation Tasks
                    </button>
                  )}
                  {getSubItemPermissions(moduleAccess, userRole, 'analytics', 'checklist', ssrSafePlatformKey).view && (
                    <button
                      onClick={() => handleAnalyticsSubTabChange('checklist')}
                      className="submenu-item"
                      data-active={activeTab === 'dashboard' && dashboardSubTab === 'checklist'}
                    >
                      ✅ Daily Checklists
                    </button>
                  )}
                  {getSubItemPermissions(moduleAccess, userRole, 'analytics', 'attendance', ssrSafePlatformKey).view && (
                    <button
                      onClick={() => handleAnalyticsSubTabChange('attendance')}
                      className="submenu-item"
                      data-active={activeTab === 'dashboard' && dashboardSubTab === 'attendance'}
                    >
                      ⏱️ Attendance Ops
                    </button>
                  )}
                  {getSubItemPermissions(moduleAccess, userRole, 'analytics', 'recruiter', ssrSafePlatformKey).view && (
                    <button
                      onClick={() => handleAnalyticsSubTabChange('recruiter')}
                      className="submenu-item"
                      data-active={activeTab === 'dashboard' && dashboardSubTab === 'recruiter'}
                    >
                      🧑‍💼 Recruiter Hub
                    </button>
                  )}
                  {allowedAnalyticsChannelPages.map(page => (
                    <button
                      key={page.id}
                      onClick={() => handleAnalyticsSubTabChange(page.id)}
                      className="submenu-item"
                      data-active={activeAnalyticsChannelPage === page}
                      aria-current={activeAnalyticsChannelPage === page ? 'page' : undefined}
                    >
                      <span aria-hidden="true">{page.icon}</span>{' '}{page.label}
                    </button>
                  ))}
                </div>
              </div>
            </SidebarSubmenu>
          )}

          {/* AI Chatbot & AI Suite */}
          {showAiChatbotModule && (
            <SidebarSubmenu collapsed={isSidebarCollapsed}>
              <button 
                onClick={() => {
                  const isCurrentlyActive = ['ai', 'aiadmin', 'aiknowledgebase'].includes(activeTab);
                  if (isSidebarCollapsed) {
                    setIsSidebarCollapsed(false);
                    setAiMenuExpanded(true);
                  } else if (!isCurrentlyActive) {
                    setAiMenuExpanded(true);
                  } else {
                    setAiMenuExpanded(!aiMenuExpanded);
                  }
                  if (!isCurrentlyActive) handleTabChange('ai');
                }}
                className="nav-item" 
                data-active={['ai', 'aiadmin', 'aiknowledgebase'].includes(activeTab)}
                data-expanded={aiMenuExpanded ? 'true' : undefined}
                title={isSidebarCollapsed ? "AI Chatbot" : undefined}
                style={{ '--nav-item-color': '#a855f7', width: '100%', textAlign: 'left', cursor: 'pointer', fontFamily: 'inherit', display: 'flex', alignItems: 'center' }}
              >
                <span className="nav-chevron">
                  {aiMenuExpanded ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                </span>
                {renderNavIconBadge(<Bot />, '#a855f7')}
                <span>AI Chatbot</span>
              </button>
              
              <div className={`submenu-list ${aiMenuExpanded ? 'expanded' : ''}`} style={{ '--nav-item-color': '#a855f7' }}>
                <div className="submenu-inner">
                  <button
                    onClick={() => handleTabChange('ai')}
                    className="submenu-item"
                    data-active={activeTab === 'ai'}
                  >
                    💬 AI Assistant Chat
                  </button>
                  {canShowSidebarModule('aiadmin', (userRole === 'admin' || userRole === 'Admin') || moduleAccess['aiadmin']?.view) && (
                    <button
                      onClick={() => handleTabChange('aiadmin')}
                      className="submenu-item"
                      data-active={activeTab === 'aiadmin'}
                    >
                      ⚙️ AI Admin & Models
                    </button>
                  )}
                  {canShowSidebarModule('aiknowledgebase', (userRole === 'admin' || userRole === 'Admin') || moduleAccess['aiknowledgebase']?.view) && (
                    <button
                      onClick={() => handleTabChange('aiknowledgebase')}
                      className="submenu-item"
                      data-active={activeTab === 'aiknowledgebase'}
                    >
                      📚 Knowledge Base (RAG)
                    </button>
                  )}
                </div>
              </div>
            </SidebarSubmenu>
          )}

          {/* Call Center */}
          {showCallCenterModule && (
            <SidebarSubmenu collapsed={isSidebarCollapsed}>
              <button 
                onClick={() => {
                  const isCurrentlyActive = ['callcenter', 'calladmin', 'call_contacts'].includes(activeTab);
                  if (isSidebarCollapsed) {
                    setIsSidebarCollapsed(false);
                    setCallCenterMenuExpanded(true);
                  } else if (!isCurrentlyActive) {
                    setCallCenterMenuExpanded(true);
                  } else {
                    setCallCenterMenuExpanded(!callCenterMenuExpanded);
                  }
                  if (!isCurrentlyActive) handleTabChange(canOpenCallingDesk ? 'callcenter' : 'call_contacts');
                }}
                className="nav-item" 
                data-active={['callcenter', 'calladmin', 'call_contacts'].includes(activeTab)}
                data-expanded={callCenterMenuExpanded ? 'true' : undefined}
                title={isSidebarCollapsed ? "Call Center" : undefined}
                style={{ '--nav-item-color': '#06b6d4', width: '100%', textAlign: 'left', cursor: 'pointer', fontFamily: 'inherit', display: 'flex', alignItems: 'center' }}
              >
                <span className="nav-chevron">
                  {callCenterMenuExpanded ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                </span>
                {renderNavIconBadge(<PhoneCall />, '#06b6d4')}
                <span>Call Center</span>
              </button>
              
              <div className={`submenu-list ${callCenterMenuExpanded ? 'expanded' : ''}`} style={{ '--nav-item-color': '#06b6d4' }}>
                <div className="submenu-inner">
                  {canOpenCallingDesk && <button
                    onClick={() => handleTabChange('callcenter')}
                    className="submenu-item"
                    data-active={activeTab === 'callcenter'}
                  >
                    📞 Telecalling Desk
                  </button>}
                  {canOpenCallContacts && <button type="button" className="submenu-item"
                    data-active={activeTab === 'call_contacts'} onClick={() => handleTabChange('call_contacts')}>
                    📇 Contact List
                  </button>}
                  {canShowSidebarModule('calladmin', (userRole === 'admin' || userRole === 'Admin') || moduleAccess['calladmin']?.view) && (
                    <button
                      onClick={() => handleTabChange('calladmin')}
                      className="submenu-item"
                      data-active={activeTab === 'calladmin'}
                    >
                      ⚙️ Call Admin & SIP
                    </button>
                  )}
                </div>
              </div>
            </SidebarSubmenu>
          )}

          {showAiVoiceModule && (
            <SidebarSubmenu collapsed={isSidebarCollapsed}>
              <button
                type="button"
                onClick={() => {
                  if (isSidebarCollapsed) setIsSidebarCollapsed(false);
                  setAiVoiceMenuExpanded(isSidebarCollapsed || activeTab !== 'aicallcenter' || !aiVoiceMenuExpanded);
                  if (activeTab !== 'aicallcenter') handleTabChange('aicallcenter', aiVoiceSubpages[0].slug);
                }}
                className="nav-item"
                data-active={activeTab === 'aicallcenter'}
                data-expanded={aiVoiceMenuExpanded ? 'true' : undefined}
                aria-expanded={aiVoiceMenuExpanded}
                title={isSidebarCollapsed ? 'AI Voice Call Center' : undefined}
                style={{ '--nav-item-color': '#ec4899', width: '100%', textAlign: 'left', cursor: 'pointer', fontFamily: 'inherit', display: 'flex', alignItems: 'center' }}
              >
                <span className="nav-chevron" aria-hidden="true">
                  {aiVoiceMenuExpanded ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                </span>
                {renderNavIconBadge(<Headphones />, '#ec4899')}
                <span>AI Voice Call Center</span>
              </button>
              <div className={`submenu-list ${aiVoiceMenuExpanded ? 'expanded' : ''}`} style={{ '--nav-item-color': '#ec4899' }}>
                <div className="submenu-inner">
                  {aiVoiceSubpages.map(({ id, slug, label }) => {
                    const isActivePage = activeTab === 'aicallcenter' && (aiVoiceRoute?.tabId || aiVoiceSubpages[0].id) === id;
                    return (
                      <button
                        key={id}
                        type="button"
                        className="submenu-item"
                        onClick={() => handleTabChange('aicallcenter', slug)}
                        aria-current={isActivePage ? 'page' : undefined}
                        data-active={isActivePage}
                      >
                        <span aria-hidden="true">{AI_VOICE_SIDEBAR_ICONS[id] || '🎙️'}</span>{' '}{label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </SidebarSubmenu>
          )}

          {/* Smart Attendance (Positioned Above Sales) */}
          {showAttendanceModule && (
            <SidebarSubmenu collapsed={isSidebarCollapsed}>
              <button 
                onClick={() => {
                  const isCurrentlyActive = activeTab === 'attendance';
                  if (isSidebarCollapsed) {
                    setIsSidebarCollapsed(false);
                    setAttendanceMenuExpanded(true);
                  } else if (!isCurrentlyActive) {
                    setAttendanceMenuExpanded(true);
                  } else {
                    setAttendanceMenuExpanded(!attendanceMenuExpanded);
                  }
                  if (!isCurrentlyActive) handleTabChange('attendance');
                }}
                className="nav-item" 
                data-active={activeTab === 'attendance'}
                data-expanded={attendanceMenuExpanded ? 'true' : undefined}
                title={isSidebarCollapsed ? "Smart Attendance" : undefined}
                style={{ '--nav-item-color': '#f97316', width: '100%', textAlign: 'left', cursor: 'pointer', fontFamily: 'inherit', display: 'flex', alignItems: 'center' }}
              >
                <span className="nav-chevron">
                  {attendanceMenuExpanded ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                </span>
                {renderNavIconBadge(<Clock />, '#f97316')}
                <span>Smart Attendance</span>
              </button>
              
              <div className={`submenu-list ${attendanceMenuExpanded ? 'expanded' : ''}`} style={{ '--nav-item-color': '#f97316' }}>
                <div className="submenu-inner">
                  {getSubItemPermissions(moduleAccess, userRole, 'attendance', 'my_attendance', ssrSafePlatformKey).view && (
                    <button
                      onClick={() => handleAttendanceSubTabChange('my_attendance')}
                      className="submenu-item"
                      data-active={activeTab === 'attendance' && attendanceSubTab === 'my_attendance'}
                    >
                      ⏱️ Daily Punch Station
                    </button>
                  )}
                  {getSubItemPermissions(moduleAccess, userRole, 'attendance', 'monthly_logs', ssrSafePlatformKey).view && (
                    <button
                      onClick={() => handleAttendanceSubTabChange('monthly_logs')}
                      className="submenu-item"
                      data-active={activeTab === 'attendance' && attendanceSubTab === 'monthly_logs'}
                    >
                      📅 My Monthly Attendance
                    </button>
                  )}
                  {getSubItemPermissions(moduleAccess, userRole, 'attendance', 'regularization', ssrSafePlatformKey).view && (
                    <button
                      onClick={() => handleAttendanceSubTabChange('regularization')}
                      className="submenu-item"
                      data-active={activeTab === 'attendance' && attendanceSubTab === 'regularization'}
                    >
                      ⏰ My Missing Punch
                    </button>
                  )}
                  {getSubItemPermissions(moduleAccess, userRole, 'attendance', 'my_leaves', ssrSafePlatformKey).view && (
                    <button
                      onClick={() => handleAttendanceSubTabChange('my_leaves')}
                      className="submenu-item"
                      data-active={activeTab === 'attendance' && attendanceSubTab === 'my_leaves'}
                    >
                      📅 My Leaves
                    </button>
                  )}
                  {getSubItemPermissions(moduleAccess, userRole, 'attendance', 'hod_approvals', ssrSafePlatformKey).view && (
                    <button
                      onClick={() => handleAttendanceSubTabChange('hod_approvals')}
                      className="submenu-item"
                      data-active={activeTab === 'attendance' && attendanceSubTab === 'hod_approvals'}
                    >
                      🛡️ HOD Approvals
                    </button>
                  )}
                  {getSubItemPermissions(moduleAccess, userRole, 'attendance', 'team_report', ssrSafePlatformKey).view && (
                    <button
                      onClick={() => handleAttendanceSubTabChange('team_report')}
                      className="submenu-item"
                      data-active={activeTab === 'attendance' && attendanceSubTab === 'team_report'}
                    >
                      👥 Team Attendance Report
                    </button>
                  )}
                  {getSubItemPermissions(moduleAccess, userRole, 'attendance', 'shift_rules', ssrSafePlatformKey).view && (
                    <button
                      onClick={() => handleAttendanceSubTabChange('shift_rules')}
                      className="submenu-item"
                      data-active={activeTab === 'attendance' && attendanceSubTab === 'shift_rules'}
                    >
                      📖 Shift Rules
                    </button>
                  )}
                  {getSubItemPermissions(moduleAccess, userRole, 'attendance', 'leave_policy', ssrSafePlatformKey).view && (
                    <button
                      onClick={() => handleAttendanceSubTabChange('leave_policy')}
                      className="submenu-item"
                      data-active={activeTab === 'attendance' && attendanceSubTab === 'leave_policy'}
                    >
                      🌴 Company Leave Policy
                    </button>
                  )}
                  {getSubItemPermissions(moduleAccess, userRole, 'attendance', 'geofencing', ssrSafePlatformKey).view && (
                    <button
                      onClick={() => handleAttendanceSubTabChange('geofencing')}
                      className="submenu-item"
                      data-active={activeTab === 'attendance' && attendanceSubTab === 'geofencing'}
                    >
                      📍 Office Geofencing Policy
                    </button>
                  )}
                </div>
              </div>
            </SidebarSubmenu>
          )}

          {/* Smart Checklist (Daily, Weekly, 15-Day, Monthly, Quarterly, 6-Month, 1-Year) */}
          {showChecklistModule && (
            <SidebarSubmenu collapsed={isSidebarCollapsed}>
              <button 
                onClick={() => {
                  const isCurrentlyActive = activeTab === 'checklist';
                  if (isSidebarCollapsed) {
                    setIsSidebarCollapsed(false);
                    setChecklistMenuExpanded(true);
                  } else if (!isCurrentlyActive) {
                    setChecklistMenuExpanded(true);
                  } else {
                    setChecklistMenuExpanded(!checklistMenuExpanded);
                  }
                  if (!isCurrentlyActive) handleTabChange('checklist');
                }}
                className="nav-item" 
                data-active={activeTab === 'checklist'}
                data-expanded={checklistMenuExpanded ? 'true' : undefined}
                title={isSidebarCollapsed ? "Smart Checklist" : undefined}
                style={{ '--nav-item-color': '#10b981', width: '100%', textAlign: 'left', cursor: 'pointer', fontFamily: 'inherit', display: 'flex', alignItems: 'center' }}
              >
                <span className="nav-chevron">
                  {checklistMenuExpanded ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                </span>
                {renderNavIconBadge(<CheckSquare />, '#10b981')}
                <span>Smart Checklist</span>
              </button>
              
              <div className={`submenu-list ${checklistMenuExpanded ? 'expanded' : ''}`} style={{ '--nav-item-color': '#10b981' }}>
                <div className="submenu-inner">
                  {getSubItemPermissions(moduleAccess, userRole, 'checklist', 'dashboard', ssrSafePlatformKey).view && (
                    <button
                      onClick={() => handleChecklistSubTabChange('dashboard')}
                      className="submenu-item"
                      data-active={activeTab === 'checklist' && (checklistSubTab === 'dashboard' || !checklistSubTab)}
                    >
                      📊 Checklist Dashboard
                    </button>
                  )}
                  {getSubItemPermissions(moduleAccess, userRole, 'checklist', 'my_checklists', ssrSafePlatformKey).view && (
                    <button
                      onClick={() => handleChecklistSubTabChange('my_checklists')}
                      className="submenu-item"
                      data-active={activeTab === 'checklist' && checklistSubTab === 'my_checklists'}
                    >
                      📋 My Checklists
                    </button>
                  )}
                  {getSubItemPermissions(moduleAccess, userRole, 'checklist', 'templates', ssrSafePlatformKey).view && (
                    <button
                      onClick={() => handleChecklistSubTabChange('templates')}
                      className="submenu-item"
                      data-active={activeTab === 'checklist' && checklistSubTab === 'templates'}
                    >
                      📑 Templates Master
                    </button>
                  )}
                  {getSubItemPermissions(moduleAccess, userRole, 'checklist', 'compliance', ssrSafePlatformKey).view && (
                    <button
                      onClick={() => handleChecklistSubTabChange('compliance')}
                      className="submenu-item"
                      data-active={activeTab === 'checklist' && checklistSubTab === 'compliance'}
                    >
                      🛡️ Compliance & Audit
                    </button>
                  )}
                </div>
              </div>
            </SidebarSubmenu>
          )}

          {/* Delegation Tasks (Emp-to-Emp Task Management) */}
          {showDelegationModule && (
            <SidebarSubmenu collapsed={isSidebarCollapsed}>
              <button 
                onClick={() => {
                  const isCurrentlyActive = activeTab === 'delegation';
                  if (isSidebarCollapsed) {
                    setIsSidebarCollapsed(false);
                    setDelegationMenuExpanded(true);
                  } else if (!isCurrentlyActive) {
                    setDelegationMenuExpanded(true);
                  } else {
                    setDelegationMenuExpanded(!delegationMenuExpanded);
                  }
                  if (!isCurrentlyActive) handleTabChange('delegation');
                }}
                className="nav-item" 
                data-active={activeTab === 'delegation'}
                data-expanded={delegationMenuExpanded ? 'true' : undefined}
                title={isSidebarCollapsed ? "Delegation Tasks" : undefined}
                style={{ '--nav-item-color': '#0ea5e9', width: '100%', textAlign: 'left', cursor: 'pointer', fontFamily: 'inherit', display: 'flex', alignItems: 'center' }}
              >
                <span className="nav-chevron">
                  {delegationMenuExpanded ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                </span>
                {renderNavIconBadge(<Users />, '#0ea5e9')}
                <span>Delegation Tasks</span>
              </button>
              
              <div className={`submenu-list ${delegationMenuExpanded ? 'expanded' : ''}`} style={{ '--nav-item-color': '#0ea5e9' }}>
                <div className="submenu-inner">
                  {getSubItemPermissions(moduleAccess, userRole, 'delegation', 'dashboard', ssrSafePlatformKey).view && (
                    <button
                      onClick={() => handleDelegationSubTabChange('dashboard')}
                      className="submenu-item"
                      data-active={activeTab === 'delegation' && delegationSubTab === 'dashboard'}
                    >
                      📊 Delegation Dashboard
                    </button>
                  )}
                  {getSubItemPermissions(moduleAccess, userRole, 'delegation', 'to_me', ssrSafePlatformKey).view && (
                    <button
                      onClick={() => handleDelegationSubTabChange('to_me')}
                      className="submenu-item"
                      data-active={activeTab === 'delegation' && delegationSubTab === 'to_me'}
                    >
                      📥 Tasks To Me
                    </button>
                  )}
                  {getSubItemPermissions(moduleAccess, userRole, 'delegation', 'by_me', ssrSafePlatformKey).view && (
                    <button
                      onClick={() => handleDelegationSubTabChange('by_me')}
                      className="submenu-item"
                      data-active={activeTab === 'delegation' && delegationSubTab === 'by_me'}
                    >
                      📤 Tasks By Me
                    </button>
                  )}
                  {getSubItemPermissions(moduleAccess, userRole, 'delegation', 'all', ssrSafePlatformKey).view && (
                    <button
                      onClick={() => handleDelegationSubTabChange('all')}
                      className="submenu-item"
                      data-active={activeTab === 'delegation' && delegationSubTab === 'all'}
                    >
                      👥 Team Task Board
                    </button>
                  )}
                </div>
              </div>
            </SidebarSubmenu>
          )}

          {/* Smart Task Planner & Daily Scheduler */}
          {showTaskPlannerModule && (
            <SidebarSubmenu collapsed={isSidebarCollapsed}>
              <button 
                onClick={() => {
                  const isCurrentlyActive = activeTab === 'task_planner';
                  if (isSidebarCollapsed) {
                    setIsSidebarCollapsed(false);
                    setTaskPlannerMenuExpanded(true);
                  } else if (!isCurrentlyActive) {
                    setTaskPlannerMenuExpanded(true);
                  } else {
                    setTaskPlannerMenuExpanded(!taskPlannerMenuExpanded);
                  }
                  if (!isCurrentlyActive) handleTabChange('task_planner');
                }}
                className="nav-item" 
                data-active={activeTab === 'task_planner'}
                data-expanded={taskPlannerMenuExpanded ? 'true' : undefined}
                title={isSidebarCollapsed ? "Task Planner" : undefined}
                style={{ '--nav-item-color': '#6366f1', width: '100%', textAlign: 'left', cursor: 'pointer', fontFamily: 'inherit', display: 'flex', alignItems: 'center' }}
              >
                <span className="nav-chevron">
                  {taskPlannerMenuExpanded ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                </span>
                {renderNavIconBadge(<CalendarCheck />, '#6366f1')}
                <span>Task Planner</span>
              </button>
              
              <div className={`submenu-list ${taskPlannerMenuExpanded ? 'expanded' : ''}`} style={{ '--nav-item-color': '#6366f1' }}>
                <div className="submenu-inner">
                  {getSubItemPermissions(moduleAccess, userRole, 'task_planner', 'dashboard', ssrSafePlatformKey).view && (
                    <button
                      onClick={() => handleTaskPlannerSubTabChange('dashboard')}
                      className="submenu-item"
                      data-active={activeTab === 'task_planner' && taskPlannerSubTab === 'dashboard'}
                    >
                      📊 Dashboard
                    </button>
                  )}
                  {getSubItemPermissions(moduleAccess, userRole, 'task_planner', 'day', ssrSafePlatformKey).view && (
                    <button
                      onClick={() => handleTaskPlannerSubTabChange('day')}
                      className="submenu-item"
                      data-active={activeTab === 'task_planner' && taskPlannerSubTab === 'day'}
                    >
                      📅 Day Time-Block
                    </button>
                  )}
                  {getSubItemPermissions(moduleAccess, userRole, 'task_planner', 'week', ssrSafePlatformKey).view && (
                    <button
                      onClick={() => handleTaskPlannerSubTabChange('week')}
                      className="submenu-item"
                      data-active={activeTab === 'task_planner' && taskPlannerSubTab === 'week'}
                    >
                      📆 Week Matrix
                    </button>
                  )}
                  {getSubItemPermissions(moduleAccess, userRole, 'task_planner', 'kanban', ssrSafePlatformKey).view && (
                    <button
                      onClick={() => handleTaskPlannerSubTabChange('kanban')}
                      className="submenu-item"
                      data-active={activeTab === 'task_planner' && taskPlannerSubTab === 'kanban'}
                    >
                      📋 Kanban Board
                    </button>
                  )}
                  {getSubItemPermissions(moduleAccess, userRole, 'task_planner', 'table', ssrSafePlatformKey).view && (
                    <button
                      onClick={() => handleTaskPlannerSubTabChange('table')}
                      className="submenu-item"
                      data-active={activeTab === 'task_planner' && taskPlannerSubTab === 'table'}
                    >
                      📑 All Tasks (Table)
                    </button>
                  )}
                  {getSubItemPermissions(moduleAccess, userRole, 'task_planner', 'trash', ssrSafePlatformKey).view && (
                    <button
                      onClick={() => handleTaskPlannerSubTabChange('trash')}
                      className="submenu-item"
                      data-active={activeTab === 'task_planner' && taskPlannerSubTab === 'trash'}
                    >
                      🗑️ Deleted Tasks
                    </button>
                  )}
                </div>
              </div>
            </SidebarSubmenu>
          )}

          {/* Field Force Management (Mobile App, Tasks, Custom Forms, Radar) */}
          {showFieldForceModule && (
            <SidebarSubmenu collapsed={isSidebarCollapsed}>
              <button 
                onClick={() => {
                  const isCurrentlyActive = activeTab === 'field_force';
                  if (isSidebarCollapsed) {
                    setIsSidebarCollapsed(false);
                    setFieldForceMenuExpanded(true);
                  } else if (!isCurrentlyActive) {
                    setFieldForceMenuExpanded(true);
                  } else {
                    setFieldForceMenuExpanded(!fieldForceMenuExpanded);
                  }
                  if (!isCurrentlyActive) handleTabChange('field_force');
                }}
                className="nav-item" 
                data-active={activeTab === 'field_force'}
                data-expanded={fieldForceMenuExpanded ? 'true' : undefined}
                title={isSidebarCollapsed ? "Field Force Management" : undefined}
                style={{ '--nav-item-color': '#14b8a6', width: '100%', textAlign: 'left', cursor: 'pointer', fontFamily: 'inherit', display: 'flex', alignItems: 'center' }}
              >
                <span className="nav-chevron">
                  {fieldForceMenuExpanded ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                </span>
                {renderNavIconBadge(<NavigationIcon />, '#14b8a6')}
                <span>Field Force System</span>
              </button>
              
              <div className={`submenu-list ${fieldForceMenuExpanded ? 'expanded' : ''}`} style={{ '--nav-item-color': '#14b8a6' }}>
                <div className="submenu-inner">
                  {getSubItemPermissions(moduleAccess, userRole, 'field_force', 'mobile_dashboard', ssrSafePlatformKey).view && (
                    <button
                      onClick={() => handleFieldForceSubTabChange('mobile_dashboard')}
                      className="submenu-item"
                      data-active={activeTab === 'field_force' && (fieldForceSubTab === 'mobile_dashboard' || !fieldForceSubTab)}
                    >
                      📱 Field Executive App
                    </button>
                  )}
                  {getSubItemPermissions(moduleAccess, userRole, 'field_force', 'task_manager', ssrSafePlatformKey).view && (
                    <button
                      onClick={() => handleFieldForceSubTabChange('task_manager')}
                      className="submenu-item"
                      data-active={activeTab === 'field_force' && fieldForceSubTab === 'task_manager'}
                    >
                      📋 Field Tasks Manager
                    </button>
                  )}
                  {getSubItemPermissions(moduleAccess, userRole, 'field_force', 'form_studio', ssrSafePlatformKey).view && (
                    <button
                      onClick={() => handleFieldForceSubTabChange('form_studio')}
                      className="submenu-item"
                      data-active={activeTab === 'field_force' && fieldForceSubTab === 'form_studio'}
                    >
                      🎨 Custom Form Studio
                    </button>
                  )}
                  {getSubItemPermissions(moduleAccess, userRole, 'field_force', 'live_radar', ssrSafePlatformKey).view && (
                    <button
                      onClick={() => handleFieldForceSubTabChange('live_radar')}
                      className="submenu-item"
                      data-active={activeTab === 'field_force' && fieldForceSubTab === 'live_radar'}
                    >
                      🛰️ Live GPS & Playback
                    </button>
                  )}
                  {getSubItemPermissions(moduleAccess, userRole, 'field_force', 'device_health', ssrSafePlatformKey).view && (
                    <button
                      onClick={() => handleFieldForceSubTabChange('device_health')}
                      className="submenu-item"
                      data-active={activeTab === 'field_force' && fieldForceSubTab === 'device_health'}
                    >
                      🛡️ App &amp; Permission Health
                    </button>
                  )}
                </div>
              </div>
            </SidebarSubmenu>
          )}

          {['Sales', 'Purchase', 'Finance', 'Human Resource', 'Operations & Admin'].map(category => {
            const visibleModules = MODULES_CONFIG.filter(m =>
              m.category === category &&
              isFeatureEntitled(m.id, effectiveTenantEntitlements, effectiveTenantId) &&
              canShowSidebarModule(m.id, (userRole === 'admin' || userRole === 'Admin') || moduleAccess[m.id]?.view)
            );

            if (visibleModules.length === 0) return null;

            return (
              <div key={category}>
                <button
                  onClick={() => toggleCategory(category)}
                  className="category-header"
                  data-active={activeSidebarCategory === category}
                  suppressHydrationWarning
                >
                  {expandedCategories[category] ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                  <span>{category}</span>
                </button>
                
                <div 
                  className={`category-modules-list ${(isSidebarCollapsed || expandedCategories[category]) ? 'expanded' : ''}`}
                  suppressHydrationWarning
                >
                  <div className="category-modules-inner">
                    {visibleModules.map(module => {
                      if (module.id === 'report') return null;
                      const moduleColor = MODULE_COLORS[module.id] || '#2563eb';
                      const isModuleExpanded =
                        (module.id === 'registration' && registrationMenuExpanded) ||
                        (module.id === 'leads' && leadDataExpanded) ||
                        (module.id === 'recruiter' && recruiterMenuExpanded) ||
                        (module.id === 'attendance' && attendanceMenuExpanded) ||
                        (module.id === 'party' && partyMenuExpanded) ||
                        ((module.id === 'channel_ops' || module.id === 'channel-operations') && channelOpsMenuExpanded) ||
                        (module.id === 'finance_gst' && financeGstMenuExpanded) ||
                        (module.id === 'payroll' && payrollMenuExpanded) ||
                        (module.id === 'compliance_assets' && complianceAssetsMenuExpanded);
                      const hasModuleSubmenu = ['registration', 'leads', 'recruiter', 'attendance', 'party', 'channel_ops', 'channel-operations', 'finance_gst', 'payroll', 'compliance_assets'].includes(module.id);
                      return (
                        <React.Fragment key={module.id}>
                          {((module.id !== 'channel_ops' && module.id !== 'channel-operations') || isFeatureEntitled('order_followup', effectiveTenantEntitlements, effectiveTenantId)) && (
                          <SidebarSubmenu collapsed={isSidebarCollapsed}>
                        <button 
                          onClick={() => { 
                            if (module.id === 'registration') {
                              if (isSidebarCollapsed) {
                                setIsSidebarCollapsed(false);
                                setRegistrationMenuExpanded(true);
                              } else {
                                setRegistrationMenuExpanded(!registrationMenuExpanded);
                              }
                              handleTabChange('registration');
                            } else if (module.id === 'leads') {
                              if (isSidebarCollapsed) {
                                setIsSidebarCollapsed(false);
                                setLeadDataExpanded(true);
                              } else {
                                setLeadDataExpanded(!leadDataExpanded);
                              }
                              handleTabChange('leads');
                            } else if (module.id === 'recruiter') {
                              if (isSidebarCollapsed) {
                                setIsSidebarCollapsed(false);
                                setRecruiterMenuExpanded(true);
                              } else {
                                setRecruiterMenuExpanded(!recruiterMenuExpanded);
                              }
                            } else if (module.id === 'attendance') {
                              if (isSidebarCollapsed) {
                                setIsSidebarCollapsed(false);
                                setAttendanceMenuExpanded(true);
                              } else {
                                setAttendanceMenuExpanded(!attendanceMenuExpanded);
                              }
                              handleTabChange('attendance');
                            } else if (module.id === 'party') {
                              if (isSidebarCollapsed) {
                                setIsSidebarCollapsed(false);
                                setPartyMenuExpanded(true);
                              } else {
                                setPartyMenuExpanded(!partyMenuExpanded);
                              }
                              handleTabChange('party');
                            } else if (module.id === 'channel_ops' || module.id === 'channel-operations') {
                              if (isSidebarCollapsed) {
                                setIsSidebarCollapsed(false);
                                setChannelOpsMenuExpanded(true);
                              } else {
                                setChannelOpsMenuExpanded(!channelOpsMenuExpanded);
                              }
                              handleTabChange('channel_ops');
                            } else if (module.id === 'finance_gst') {
                              if (isSidebarCollapsed) {
                                setIsSidebarCollapsed(false);
                                setFinanceGstMenuExpanded(true);
                              } else {
                                setFinanceGstMenuExpanded(!financeGstMenuExpanded);
                              }
                              handleTabChange('finance_gst');
                            } else if (module.id === 'payroll') {
                              if (isSidebarCollapsed) {
                                setIsSidebarCollapsed(false);
                                setPayrollMenuExpanded(true);
                              } else {
                                setPayrollMenuExpanded(!payrollMenuExpanded);
                              }
                              handleTabChange('payroll');
                            } else if (module.id === 'compliance_assets') {
                              if (isSidebarCollapsed) {
                                setIsSidebarCollapsed(false);
                                setComplianceAssetsMenuExpanded(true);
                              } else {
                                setComplianceAssetsMenuExpanded(!complianceAssetsMenuExpanded);
                              }
                              handleTabChange('compliance_assets');
                            } else {
                              handleTabChange(module.path || module.id); 
                            }
                          }}
                          className="nav-item" 
                          data-active={
                            module.id === 'registration'
                              ? (activeTab === 'registration' || activeTab === 'report')
                              : module.id === 'compliance_assets'
                                ? (activeTab === 'compliance_assets' || activeTab === 'compliance-assets')
                                : activeTab === (module.path || module.id)
                          }
                          data-expanded={isModuleExpanded ? 'true' : undefined}
                          title={isSidebarCollapsed ? module.label : undefined}
                          style={{ '--nav-item-color': moduleColor, width: '100%', textAlign: 'left', cursor: 'pointer', fontFamily: 'inherit', display: 'flex', alignItems: 'center' }}
                        >
                          {hasModuleSubmenu ? (
                            <span className="nav-chevron">
                              {isModuleExpanded ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                            </span>
                          ) : (
                            <span className="nav-chevron nav-chevron-spacer" aria-hidden="true" />
                          )}
                          {renderNavIconBadge(module.icon, moduleColor)}
                          <span>{module.label}</span>
                          {module.id === 'party' && partyPendingCount > 0 && (
                            <span style={{ marginLeft: 'auto', background: '#ef4444', color: '#fff', fontSize: '0.65rem', fontWeight: 800, padding: '0.1rem 0.4rem', borderRadius: '10px', lineHeight: '1' }}>
                              {partyPendingCount}
                            </span>
                          )}
                        </button>
                        
                        {module.id === 'recruiter' && (
                          <div className={`submenu-list ${recruiterMenuExpanded ? 'expanded' : ''}`} style={{ '--nav-item-color': moduleColor }}>
                            <div className="submenu-inner">
                              {/* Determine allowed stages for this user */}
                              {(() => {
                                const isAdmin = userRole === 'admin' || userRole === 'Admin';
                                const recruiterAccess = moduleAccess['recruiter'];
                                const isFullAccess = isAdmin || recruiterAccess?.is_manager;
                                const allowedSteps = recruiterAccess?.assigned_steps || [];

                                const canSeeStage = (stageId) => isFullAccess || allowedSteps.includes(stageId) || recruiterAccess?.sub_items?.[stageId]?.view === true;

                                const getStageLabel = (stageId, fallbackLabel) => {
                                  if (recruiterPipelineStages && Array.isArray(recruiterPipelineStages)) {
                                    const found = recruiterPipelineStages.find(s => s.id === stageId);
                                    if (found?.name) return found.name;
                                  }
                                  return fallbackLabel;
                                };

                                const isStageEnabled = (stageId) => {
                                  if (recruiterPipelineStages && Array.isArray(recruiterPipelineStages)) {
                                    const found = recruiterPipelineStages.find(s => s.id === stageId);
                                    if (found && found.is_enabled === false) return false;
                                  }
                                  return true;
                                };

                                return (
                                  <>
                                    {/* Dashboard & All Stages - for admins/managers or assigned */}
                                    {(isFullAccess || canSeeStage('dashboard') || canSeeStage('all_stages')) && (
                                      <>
                                        {(isFullAccess || canSeeStage('dashboard')) && (
                                          <button
                                            onClick={() => { handleTabChange('recruiter'); setRecruiterFilterStage('dashboard'); }}
                                            className="submenu-item"
                                            data-active={activeTab === 'recruiter' && recruiterFilterStage === 'dashboard'}
                                          >
                                            📊 Recruiter Dashboard
                                          </button>
                                        )}
                                        {(isFullAccess || canSeeStage('all_stages')) && (
                                          <button
                                            onClick={() => { handleTabChange('recruiter'); setRecruiterFilterStage('all_stages'); }}
                                            className="submenu-item"
                                            data-active={activeTab === 'recruiter' && recruiterFilterStage === 'all_stages'}
                                          >
                                            🔍 Recruiter All Stage
                                          </button>
                                        )}
                                        <div style={{ height: '1px', backgroundColor: 'var(--border-light)', margin: '0.4rem 0.75rem' }} />
                                      </>
                                    )}

                                    {/* S00 & S01 */}
                                    {canSeeStage('S00') && isStageEnabled('S00') && (
                                      <button
                                        onClick={() => { handleTabChange('recruiter'); setRecruiterFilterStage('S00'); }}
                                        className="submenu-item"
                                        data-active={activeTab === 'recruiter' && recruiterFilterStage === 'S00'}
                                      >
                                        {getStageLabel('S00', 'S00 - Requirements Received')}
                                      </button>
                                    )}
                                    {canSeeStage('S01') && isStageEnabled('S01') && (
                                      <button
                                        onClick={() => { handleTabChange('recruiter'); setRecruiterFilterStage('S01'); }}
                                        className="submenu-item"
                                        data-active={activeTab === 'recruiter' && recruiterFilterStage === 'S01'}
                                      >
                                        {getStageLabel('S01', 'S01 - JDs Prepared & Posted')}
                                      </button>
                                    )}

                                    {/* S02–S12 */}
                                    {[
                                      { id: 'S02', label: 'S02 - Resume Filtered' },
                                      { id: 'S03', label: 'S03 - Interview Executed' },
                                      { id: 'S04', label: 'S04 - Test Result Updated' },
                                      { id: 'S05', label: 'S05 - ED Approval Pending' },
                                      { id: 'S06', label: 'S06 - Salary Negotiating' },
                                      { id: 'S07', label: 'S07 - Shortlisted' },
                                      { id: 'S08', label: 'S08 - LOI Released' },
                                      { id: 'S09', label: 'S09 - Joined' },
                                      { id: 'S10', label: 'S10 - Document Collection' },
                                      { id: 'S11', label: 'S11 - Emp ID & Final Mapping' },
                                      { id: 'S12', label: 'S12 - Employee Working Rating' }
                                    ].filter(stage => canSeeStage(stage.id) && isStageEnabled(stage.id)).map(stage => (
                                      <button
                                        key={stage.id}
                                        onClick={() => { handleTabChange('recruiter'); setRecruiterFilterStage(stage.id); }}
                                        className="submenu-item"
                                        data-active={activeTab === 'recruiter' && recruiterFilterStage === stage.id}
                                      >
                                        {getStageLabel(stage.id, stage.label)}
                                      </button>
                                    ))}
                                  </>
                                );
                              })()}
                            </div>
                          </div>
                        )}
                        
                        {module.id === 'leads' && (
                          <div className={`submenu-list ${leadDataExpanded ? 'expanded' : ''}`} style={{ '--nav-item-color': moduleColor }}>
                            <div className="submenu-inner">
                              {(() => {
                                const canSeeDashboard = getSubItemPermissions(moduleAccess, userRole, 'leads', 'lead_dashboard', ssrSafePlatformKey).view;
                                const canSeeHourly = getSubItemPermissions(moduleAccess, userRole, 'leads', 'hourly_work', ssrSafePlatformKey).view;

                                return (
                                  <>
                                    {canSeeDashboard && (
                                      <button
                                        onClick={() => { 
                                          handleTabChange('leads'); 
                                          handleStageChange('lead_dashboard', 'overview'); 
                                        }}
                                        className="submenu-item"
                                        data-active={activeTab === 'leads' && (leadsFilterStage === 'lead_dashboard' || leadsFilterStage === 'dashboard')}
                                      >
                                        📊 Lead Dashboard
                                      </button>
                                    )}
                                    {canSeeHourly && (
                                      <button
                                        onClick={() => { 
                                          handleTabChange('leads'); 
                                          handleStageChange('hourly_work', 'hourly');
                                        }}
                                        className="submenu-item"
                                        data-active={activeTab === 'leads' && leadsFilterStage === 'hourly_work'}
                                        style={{ paddingLeft: '1.35rem' }}
                                      >
                                        ⏰ Hourly Work
                                      </button>
                                    )}
                                  </>
                                );
                              })()}

                              {(() => {
                                const leadsAccess = moduleAccess?.['leads'];
                                const canSeeAllLeads = isAdmin || leadsAccess?.is_manager || leadsAccess?.sub_items?.all_leads?.view !== false;
                                const stageListForMenu = (activePipelineStages && activePipelineStages.length > 0)
                                  ? activePipelineStages
                                  : ['01 - New Stage', '02 - Contact Stage', '03 - Qualification Stage', '04 - Follow Up Stage', '05 - Sales Process Stage', '06 - Conversion Stage', '07 - Final Stage', '08 - Transfer to Party'];

                                return (
                                  <>
                                    {canSeeAllLeads && (
                                      <button
                                        onClick={() => { handleTabChange('leads'); handleStageChange(null); }}
                                        className="submenu-item"
                                        data-active={activeTab === 'leads' && leadsFilterStage === null}
                                      >
                                        All Leads
                                      </button>
                                    )}
                                    {stageListForMenu.map(stage => {
                                      const stagePerms = getSubItemPermissions(moduleAccess, userRole, 'leads', stage, ssrSafePlatformKey);
                                      if (!stagePerms.view) {
                                        return null;
                                      }
                                      return (
                                        <button
                                          key={stage}
                                          onClick={() => { handleTabChange('leads'); handleStageChange(stage); }}
                                          className="submenu-item"
                                          data-active={activeTab === 'leads' && leadsFilterStage === stage}
                                        >
                                          {stage}
                                        </button>
                                      );
                                    })}
                                  </>
                                );
                              })()}
                            </div>
                          </div>
                        )}

                        {module.id === 'registration' && (
                          <div className={`submenu-list ${registrationMenuExpanded ? 'expanded' : ''}`} style={{ '--nav-item-color': moduleColor }}>
                            <div className="submenu-inner">
                              {(() => {
                                const regPath = (pathname || initialRoute || '').toLowerCase();
                                const isDrafts = regPath.includes('/registration/drafts') || regPath.includes('registration/drafts');
                                const isSubmitted = regPath.includes('/registration/submitted') || regPath.includes('registration/submitted');
                                const isDeleted = regPath.includes('/registration/deleted') || regPath.includes('registration/deleted');
                                const isAddLead = !isDrafts && !isSubmitted && !isDeleted;
                                return (
                                  <>
                                    {getSubItemPermissions(moduleAccess, userRole, 'registration', 'form', ssrSafePlatformKey).view && (
                                      <button
                                        onClick={() => {
                                          if (activeTab !== 'registration') handleTabChange('registration');
                                          window.history.pushState(null, '', '/registration');
                                          window.dispatchEvent(new PopStateEvent('popstate'));
                                        }}
                                        className="submenu-item"
                                        data-active={activeTab === 'registration' && isAddLead}
                                      >
                                        ➕ +Add Lead
                                      </button>
                                    )}
                                    {getSubItemPermissions(moduleAccess, userRole, 'registration', 'drafts', ssrSafePlatformKey).view && (
                                      <button
                                        onClick={() => {
                                          if (activeTab !== 'registration') handleTabChange('registration');
                                          window.history.pushState(null, '', '/registration/drafts');
                                          window.dispatchEvent(new PopStateEvent('popstate'));
                                        }}
                                        className="submenu-item"
                                        data-active={activeTab === 'registration' && isDrafts}
                                      >
                                        💾 Lead Saved Draft
                                      </button>
                                    )}
                                    {getSubItemPermissions(moduleAccess, userRole, 'registration', 'submitted', ssrSafePlatformKey).view && (
                                      <button
                                        onClick={() => {
                                          if (activeTab !== 'registration') handleTabChange('registration');
                                          window.history.pushState(null, '', '/registration/submitted');
                                          window.dispatchEvent(new PopStateEvent('popstate'));
                                        }}
                                        className="submenu-item"
                                        data-active={activeTab === 'registration' && isSubmitted}
                                      >
                                        ✅ Lead Submitted
                                      </button>
                                    )}
                                    {getSubItemPermissions(moduleAccess, userRole, 'registration', 'deleted', ssrSafePlatformKey).view && (
                                      <button
                                        onClick={() => {
                                          if (activeTab !== 'registration') handleTabChange('registration');
                                          window.history.pushState(null, '', '/registration/deleted');
                                          window.dispatchEvent(new PopStateEvent('popstate'));
                                        }}
                                        className="submenu-item"
                                        data-active={activeTab === 'registration' && isDeleted}
                                      >
                                        🗑️ Lead Deleted
                                      </button>
                                    )}
                                  </>
                                );
                              })()}
                              {canShowSidebarModule('report', (userRole === 'admin' || userRole === 'Admin') || moduleAccess['report']?.view || getSubItemPermissions(moduleAccess, userRole, 'registration', 'report').view) && (
                                <button
                                  onClick={() => {
                                    handleTabChange('report');
                                  }}
                                  className="submenu-item"
                                  data-active={activeTab === 'report'}
                                >
                                  📑 Lead Registered Report
                                </button>
                              )}
                            </div>
                          </div>
                        )}

                        {module.id === 'finance_gst' && (
                          <div className={`submenu-list ${financeGstMenuExpanded ? 'expanded' : ''}`} style={{ '--nav-item-color': moduleColor }}>
                            <div className="submenu-inner">
                              {FINANCE_GST_SUBTABS.map((sub) => {
                                const canSeeSub = (userRole === 'admin' || userRole === 'Admin') || isMasterAdmin || !moduleAccess?.finance_gst?.sub_items || moduleAccess.finance_gst.sub_items[sub.id]?.view !== false;
                                if (!canSeeSub) return null;
                                const isSubActive = (activeTab === 'finance_gst' || activeTab === 'finance-gst') && financeGstSubTab === sub.id;
                                return (
                                  <button
                                    key={sub.id}
                                    onClick={() => handleFinanceGstSubTabChange(sub.id)}
                                    className="submenu-item"
                                    data-active={isSubActive}
                                  >
                                    <span>{sub.label}</span>
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        )}

                        {module.id === 'payroll' && (
                          <div className={`submenu-list ${payrollMenuExpanded ? 'expanded' : ''}`} style={{ '--nav-item-color': moduleColor }}>
                            <div className="submenu-inner">
                              {PAYROLL_SUBTABS.map((sub) => {
                                const canSeeSub = (userRole === 'admin' || userRole === 'Admin') || isMasterAdmin || !moduleAccess?.payroll?.sub_items || moduleAccess.payroll.sub_items[sub.id]?.view !== false;
                                if (!canSeeSub) return null;
                                const isSubActive = activeTab === 'payroll' && payrollSubTab === sub.id;
                                return (
                                  <button
                                    key={sub.id}
                                    onClick={() => handlePayrollSubTabChange(sub.id)}
                                    className="submenu-item"
                                    data-active={isSubActive}
                                  >
                                    <span>{sub.label}</span>
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        )}

                        {module.id === 'compliance_assets' && (
                          <div className={`submenu-list ${complianceAssetsMenuExpanded ? 'expanded' : ''}`} style={{ '--nav-item-color': moduleColor }}>
                            <div className="submenu-inner">
                              {(() => {
                                const caMod = moduleAccess?.compliance_assets;
                                const isSelfOnlyCompliance = !checkIsAdminRole(userRole) && !isMasterAdmin && !(
                                  caMod === true ||
                                  caMod?.add === true ||
                                  caMod?.edit === true ||
                                  caMod?.write === true ||
                                  caMod?.is_manager === true
                                );
                                return COMPLIANCE_ASSETS_SUBTABS.map((sub) => {
                                  const canSeeSub = isSelfOnlyCompliance
                                    ? sub.id === 'asset_custody'
                                    : getSubItemPermissions(moduleAccess, userRole, 'compliance_assets', sub.id, ssrSafePlatformKey).view;
                                  if (!canSeeSub) return null;
                                  const isSubActive = (activeTab === 'compliance_assets' || activeTab === 'compliance-assets') && complianceAssetsSubTab === sub.id;
                                  return (
                                    <button
                                      key={sub.id}
                                      onClick={() => handleComplianceAssetsSubTabChange(sub.id)}
                                      className="submenu-item"
                                      data-active={isSubActive}
                                    >
                                      <span>{sub.label}</span>
                                    </button>
                                  );
                                });
                              })()}
                            </div>
                          </div>
                        )}

                        {module.id === 'party' && (
                          <div className={`submenu-list ${partyMenuExpanded ? 'expanded' : ''}`} style={{ '--nav-item-color': moduleColor }}>
                            <div className="submenu-inner">
                              {(() => {
                                const canSeePartySub = (subId) => (userRole === 'admin' || userRole === 'Admin') || isMasterAdmin || !moduleAccess?.party?.sub_items || moduleAccess.party.sub_items[subId]?.view !== false;
                                return (
                                  <>
                                    {canSeePartySub('dashboard') && (
                                      <button
                                        onClick={() => handlePartySubTabChange('dashboard')}
                                        className="submenu-item"
                                        data-active={activeTab === 'party' && partySubTab === 'dashboard'}
                                      >
                                        <span>📊 Party Master Dashboard</span>
                                      </button>
                                    )}

                                    {canSeePartySub('all_party_stage') && (
                                      <button
                                        onClick={() => handlePartySubTabChange('all_party_stage')}
                                        className="submenu-item"
                                        data-active={activeTab === 'party' && partySubTab === 'all_party_stage'}
                                      >
                                        <span>📋 All Party Stage</span>
                                      </button>
                                    )}

                                    {canSeePartySub('s00') && (
                                      <button
                                        onClick={() => handlePartySubTabChange('s00')}
                                        className="submenu-item"
                                        data-active={activeTab === 'party' && partySubTab === 's00'}
                                        style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}
                                      >
                                        <span>S00 Transfered to Party</span>
                                        {partyPendingCount > 0 && (
                                          <span style={{ background: '#ef4444', color: '#fff', fontSize: '0.65rem', fontWeight: 800, padding: '0.1rem 0.4rem', borderRadius: '10px' }}>
                                            {partyPendingCount}
                                          </span>
                                        )}
                                      </button>
                                    )}

                                    {canSeePartySub('s01') && (
                                      <button
                                        onClick={() => handlePartySubTabChange('s01')}
                                        className="submenu-item"
                                        data-active={activeTab === 'party' && partySubTab === 's01'}
                                      >
                                        S01 Party Master Creation
                                      </button>
                                    )}

                                    {canSeePartySub('s02') && (
                                      <button
                                        onClick={() => handlePartySubTabChange('s02')}
                                        className="submenu-item"
                                        data-active={activeTab === 'party' && partySubTab === 's02'}
                                      >
                                        S02 Distributor Registration
                                      </button>
                                    )}

                                    {canSeePartySub('s03') && (
                                      <button
                                        onClick={() => handlePartySubTabChange('s03')}
                                        className="submenu-item"
                                        data-active={activeTab === 'party' && partySubTab === 's03'}
                                      >
                                        S03 Dealer Registration
                                      </button>
                                    )}

                                    {canSeePartySub('s04') && (
                                      <button
                                        onClick={() => handlePartySubTabChange('s04')}
                                        className="submenu-item"
                                        data-active={activeTab === 'party' && partySubTab === 's04'}
                                      >
                                        S04 Sub-Dealer Registration
                                      </button>
                                    )}

                                    {canSeePartySub('s05') && (
                                      <button
                                        onClick={() => handlePartySubTabChange('s05')}
                                        className="submenu-item"
                                        data-active={activeTab === 'party' && partySubTab === 's05'}
                                      >
                                        S05 Commercial Security Details
                                      </button>
                                    )}

                                    {canSeePartySub('s06') && (
                                      <button
                                        onClick={() => handlePartySubTabChange('s06')}
                                        className="submenu-item"
                                        data-active={activeTab === 'party' && partySubTab === 's06'}
                                      >
                                        S06 Product Auth & Territory
                                      </button>
                                    )}

                                    {canSeePartySub('s07') && (
                                      <button
                                        onClick={() => handlePartySubTabChange('s07')}
                                        className="submenu-item"
                                        data-active={activeTab === 'party' && partySubTab === 's07'}
                                      >
                                        S07 Sales Team Assignment
                                      </button>
                                    )}

                                    {canSeePartySub('s08') && (
                                      <button
                                        onClick={() => handlePartySubTabChange('s08')}
                                        className="submenu-item"
                                        data-active={activeTab === 'party' && partySubTab === 's08'}
                                      >
                                        S08 Partner Activation
                                      </button>
                                    )}

                                    {canSeePartySub('report') && (
                                      <button
                                        onClick={() => handlePartySubTabChange('report')}
                                        className="submenu-item"
                                        data-active={activeTab === 'party' && (partySubTab === 'report' || partySubTab === 'r03')}
                                      >
                                        📑 Party Master Report
                                      </button>
                                    )}

                                    {canSeePartySub('hierarchy_tree') && (
                                      <button
                                        onClick={() => handlePartySubTabChange('hierarchy_tree')}
                                        className="submenu-item"
                                        data-active={activeTab === 'party' && partySubTab === 'hierarchy_tree'}
                                      >
                                        🌳 Channel Hierarchy Tree
                                      </button>
                                    )}

                                    {canSeePartySub('end_customers') && isFeatureEntitled('end_customers', effectiveTenantEntitlements, effectiveTenantId) && (
                                      <button
                                        onClick={() => handlePartySubTabChange('end_customers')}
                                        className="submenu-item"
                                        data-active={activeTab === 'party' && partySubTab === 'end_customers'}
                                      >
                                        🚜 End Customer Master
                                      </button>
                                    )}
                                  </>
                                );
                              })()}
                            </div>
                          </div>
                        )}

                        {(module.id === 'channel_ops' || module.id === 'channel-operations') && (
                          <div className={`submenu-list ${channelOpsMenuExpanded ? 'expanded' : ''}`} style={{ '--nav-item-color': moduleColor }}>
                            <div className="submenu-inner">
                              {getSubItemPermissions(moduleAccess, userRole, 'channel_ops', 'frequency_rules', ssrSafePlatformKey).view && (
                                <button
                                  onClick={() => handleChannelOpsSubTabChange('frequency_rules')}
                                  className="submenu-item"
                                  data-active={activeTab === 'channel_ops' && channelOpsSubTab === 'frequency_rules'}
                                >
                                  ⚙️ Order Frequency Master
                                </button>
                              )}

                              {getSubItemPermissions(moduleAccess, userRole, 'channel_ops', 'order_followup', ssrSafePlatformKey).view && (
                                <button
                                  onClick={() => handleChannelOpsSubTabChange('order_followup')}
                                  className="submenu-item"
                                  data-active={activeTab === 'channel_ops' && channelOpsSubTab === 'order_followup'}
                                >
                                  📞 Order Desk Calling
                                </button>
                              )}

                              {getSubItemPermissions(moduleAccess, userRole, 'channel_ops', 'order_pipeline', ssrSafePlatformKey).view && (
                                <>
                                  <button
                                    onClick={() => {
                                      const nextState = !orderPipelineMenuExpanded;
                                      setOrderPipelineMenuExpanded(nextState);
                                      if (activeTab !== 'channel_ops' || channelOpsSubTab !== 'order_pipeline') {
                                        handleChannelOpsSubTabChange('order_pipeline');
                                      }
                                    }}
                                    className="submenu-item"
                                    data-active={activeTab === 'channel_ops' && channelOpsSubTab === 'order_pipeline'}
                                    style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}
                                  >
                                    <span style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                                      🚚 Order to Delivery Pipeline
                                    </span>
                                    <span style={{ opacity: 0.7 }}>
                                      {orderPipelineMenuExpanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                                    </span>
                                  </button>
                                  {orderPipelineMenuExpanded && (
                                    <div style={{ paddingLeft: '0.85rem', display: 'flex', flexDirection: 'column', gap: '0.2rem', margin: '0.2rem 0' }}>
                                      <button
                                        onClick={() => handlePipelineStageSelect('ALL')}
                                        className="submenu-item"
                                        data-active={activeTab === 'channel_ops' && channelOpsSubTab === 'order_pipeline' && (orderPipelineStage === 'ALL' || !orderPipelineStage)}
                                      >
                                        📦 Order All Stage
                                      </button>
                                      {[
                                        { id: 'S01', label: 'S01 - Order Confirmation' },
                                        { id: 'S02', label: 'S02 - PI Generation' },
                                        { id: 'S03', label: 'S03 - PI Shared' },
                                        { id: 'S04', label: 'S04 - Request Advance Payment' },
                                        { id: 'S05', label: 'S05 - Receive Advance Payment' },
                                        { id: 'S06', label: 'S06 - Check Stock & Production' },
                                        { id: 'S07', label: 'S07 - Product Partial & Full Status' },
                                        { id: 'S08', label: 'S08 - Quality Check (PDI)' },
                                        { id: 'S09', label: 'S09 - Request 70% Balance' },
                                        { id: 'S10', label: 'S10 - Receive 70% Balance' },
                                        { id: 'S11', label: 'S11 - Ready for Dispatch' },
                                        { id: 'S12', label: 'S12 - Dispatch Material' },
                                        { id: 'S13', label: 'S13 - Material Delivered (POD)' }
                                      ].map(stg => (
                                        <button
                                          key={stg.id}
                                          onClick={() => handlePipelineStageSelect(stg.id)}
                                          className="submenu-item"
                                          data-active={activeTab === 'channel_ops' && channelOpsSubTab === 'order_pipeline' && orderPipelineStage === stg.id}
                                        >
                                          {stg.label}
                                        </button>
                                      ))}
                                    </div>
                                  )}
                                </>
                              )}

                              {getSubItemPermissions(moduleAccess, userRole, 'channel_ops', 'order_feedback', ssrSafePlatformKey).view && (
                                <button
                                  onClick={() => handleChannelOpsSubTabChange('order_feedback')}
                                  className="submenu-item"
                                  data-active={activeTab === 'channel_ops' && channelOpsSubTab === 'order_feedback'}
                                >
                                  ⭐ Post-Delivery Feedback
                                </button>
                              )}
                            </div>
                          </div>
                        )}
                      </SidebarSubmenu>
                          )}

                      {/* Standalone Sales Sub-Modules Extracted as Direct Menu Entries */}
                      {(module.id === 'channel_ops' || module.id === 'channel-operations') && isFeatureEntitled('monthly_feedback', effectiveTenantEntitlements, effectiveTenantId) && getSubItemPermissions(moduleAccess, userRole, 'channel_ops', 'monthly_feedback', ssrSafePlatformKey).view && (
                        <SidebarSubmenu key="monthly_feedback_sub" collapsed={isSidebarCollapsed}>
                          <button
                            onClick={() => {
                              if (isSidebarCollapsed) setIsSidebarCollapsed(false);
                              handleChannelOpsSubTabChange('monthly_feedback');
                            }}
                            className="nav-item"
                            data-active={(activeTab === 'channel_ops' || activeTab === 'channel-operations') && channelOpsSubTab === 'monthly_feedback'}
                            title={isSidebarCollapsed ? "Monthly Health Checks" : undefined}
                            style={{ '--nav-item-color': '#4f46e5', width: '100%', textAlign: 'left', cursor: 'pointer', fontFamily: 'inherit', display: 'flex', alignItems: 'center' }}
                          >
                            <span className="nav-chevron nav-chevron-spacer" aria-hidden="true" />
                            {renderNavIconBadge(<Calendar />, '#4f46e5')}
                            <span>Monthly Health Checks</span>
                          </button>
                        </SidebarSubmenu>
                      )}

                      {(module.id === 'channel_ops' || module.id === 'channel-operations') && isFeatureEntitled('complaints', effectiveTenantEntitlements, effectiveTenantId) && getSubItemPermissions(moduleAccess, userRole, 'channel_ops', 'complaints', ssrSafePlatformKey).view && (
                        <SidebarSubmenu key="complaints_sub" collapsed={isSidebarCollapsed}>
                          <button
                            onClick={() => {
                              if (isSidebarCollapsed) {
                                setIsSidebarCollapsed(false);
                                setComplaintMenuExpanded(true);
                              } else {
                                setComplaintMenuExpanded(!complaintMenuExpanded);
                              }
                              handleChannelOpsSubTabChange('complaints');
                            }}
                            className="nav-item"
                            data-active={(activeTab === 'channel_ops' || activeTab === 'channel-operations') && channelOpsSubTab === 'complaints'}
                            data-expanded={complaintMenuExpanded ? 'true' : undefined}
                            title={isSidebarCollapsed ? "Complaint Management" : undefined}
                            style={{ '--nav-item-color': '#ef4444', width: '100%', textAlign: 'left', cursor: 'pointer', fontFamily: 'inherit', display: 'flex', alignItems: 'center' }}
                          >
                            <span className="nav-chevron">
                              {complaintMenuExpanded ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                            </span>
                            {renderNavIconBadge(<AlertTriangle />, '#ef4444')}
                            <span>Complaint Management</span>
                          </button>
                          <div className={`submenu-list ${complaintMenuExpanded ? 'expanded' : ''}`} style={{ '--nav-item-color': '#ef4444' }}>
                            <div className="submenu-inner">
                              <button
                                onClick={() => handleComplaintStageSelect('ALL')}
                                className="submenu-item"
                                data-active={(activeTab === 'channel_ops' || activeTab === 'channel-operations') && channelOpsSubTab === 'complaints' && (complaintStageFilter === 'ALL' || !complaintStageFilter)}
                              >
                                📋 Complaints All Stage
                              </button>
                              {[
                                { id: 'C01', label: 'C01 - Ticket Logged & Triaged' },
                                { id: 'C02', label: 'C02 - Internal Dept RCA' },
                                { id: 'C03', label: 'C03 - Service Engineer Deputed' },
                                { id: 'C04', label: 'C04 - On-Site Job Card' },
                                { id: 'C05', label: 'C05 - Customer OTP Verification' },
                                { id: 'C06', label: 'C06 - Quality Audit & Closed' }
                              ].map(stg => (
                                <button
                                  key={stg.id}
                                  onClick={() => handleComplaintStageSelect(stg.id)}
                                  className="submenu-item"
                                  data-active={(activeTab === 'channel_ops' || activeTab === 'channel-operations') && channelOpsSubTab === 'complaints' && complaintStageFilter === stg.id}
                                >
                                  {stg.label}
                                </button>
                              ))}
                            </div>
                          </div>
                        </SidebarSubmenu>
                      )}

                      {(module.id === 'channel_ops' || module.id === 'channel-operations') && isFeatureEntitled('end_customers', effectiveTenantEntitlements, effectiveTenantId) && getSubItemPermissions(moduleAccess, userRole, 'channel_ops', 'end_customers', ssrSafePlatformKey).view && (
                        <SidebarSubmenu key="end_customers_sub" collapsed={isSidebarCollapsed}>
                          <button
                            onClick={() => {
                              if (isSidebarCollapsed) setIsSidebarCollapsed(false);
                              handleChannelOpsSubTabChange('end_customers');
                            }}
                            className="nav-item"
                            data-active={(activeTab === 'channel_ops' || activeTab === 'channel-operations') && channelOpsSubTab === 'end_customers'}
                            title={isSidebarCollapsed ? "End Customer Master" : undefined}
                            style={{ '--nav-item-color': '#16a34a', width: '100%', textAlign: 'left', cursor: 'pointer', fontFamily: 'inherit', display: 'flex', alignItems: 'center' }}
                          >
                            <span className="nav-chevron nav-chevron-spacer" aria-hidden="true" />
                            {renderNavIconBadge(<Truck />, '#16a34a')}
                            <span>End Customer Master</span>
                          </button>
                        </SidebarSubmenu>
                      )}
                        </React.Fragment>
                      );
                    })}
                  </div>
                </div>
              </div>
            );
          })}

          {/* USER MANAGEMENT CATEGORY (Strictly positioned between Human Resource and System) */}
          {canShowSidebarModule('user_management_new', (userRole === 'admin' || userRole === 'Admin') || moduleAccess['team']?.view || moduleAccess['user_management_new']?.view) && (
            <div>
              <button
                onClick={() => {
                  toggleCategory('User Management');
                  if (activeTab !== 'user_management_new') {
                    handleTabChange('user_management_new');
                  }
                }}
                className="category-header"
                data-active={activeTab === 'user_management_new'}
                suppressHydrationWarning
              >
                {expandedCategories['User Management'] ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                <span>User Management</span>
              </button>

              <div 
                className={`category-modules-list ${(isSidebarCollapsed || expandedCategories['User Management']) ? 'expanded' : ''}`}
                suppressHydrationWarning
              >
                <div className="category-modules-inner">
                  {/* Group 1: 👥 User System */}
                  {['user_manage', 'roles', 'hierarchy'].some(subId => getSubItemPermissions(moduleAccess, userRole, 'user_management_new', subId, ssrSafePlatformKey).view) && (
                    <SidebarSubmenu collapsed={isSidebarCollapsed}>
                      <button
                        onClick={() => {
                          if (isSidebarCollapsed) {
                            setIsSidebarCollapsed(false);
                            setUserManageMenuExpanded(true);
                          } else {
                            setUserManageMenuExpanded(!userManageMenuExpanded);
                          }
                          if (activeTab !== 'user_management_new') {
                            handleTabChange('user_management_new');
                          }
                          if (!['user_manage', 'roles', 'hierarchy'].includes(userManagementSubTab)) {
                            handleUserManagementSubTabChange('user_manage');
                          }
                        }}
                        className="nav-item"
                        data-active={activeTab === 'user_management_new' && ['user_manage', 'roles', 'hierarchy'].includes(userManagementSubTab)}
                        data-expanded={userManageMenuExpanded ? 'true' : undefined}
                        title={isSidebarCollapsed ? "User System" : undefined}
                        style={{ '--nav-item-color': '#3b82f6', width: '100%', textAlign: 'left', cursor: 'pointer', fontFamily: 'inherit', display: 'flex', alignItems: 'center' }}
                      >
                        <span className="nav-chevron">
                          {userManageMenuExpanded ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                        </span>
                        {renderNavIconBadge(<Users />, '#3b82f6')}
                        <span>User System</span>
                      </button>

                      <div className={`submenu-list ${userManageMenuExpanded ? 'expanded' : ''}`} style={{ '--nav-item-color': '#3b82f6' }}>
                        <div className="submenu-inner">
                          {getSubItemPermissions(moduleAccess, userRole, 'user_management_new', 'user_manage', ssrSafePlatformKey).view && (
                            <button
                              onClick={() => {
                                if (activeTab !== 'user_management_new') handleTabChange('user_management_new');
                                handleUserManagementSubTabChange('user_manage');
                              }}
                              className="submenu-item"
                              data-active={activeTab === 'user_management_new' && (userManagementSubTab === 'user_manage' || !userManagementSubTab)}
                              style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}
                            >
                              {renderMiniSubBadge(<Users />, '#0284c7')}
                              <span>User Manage</span>
                            </button>
                          )}
                          {getSubItemPermissions(moduleAccess, userRole, 'user_management_new', 'roles', ssrSafePlatformKey).view && (
                            <button
                              onClick={() => {
                                if (activeTab !== 'user_management_new') handleTabChange('user_management_new');
                                handleUserManagementSubTabChange('roles');
                              }}
                              className="submenu-item"
                              data-active={activeTab === 'user_management_new' && userManagementSubTab === 'roles'}
                              style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}
                            >
                              {renderMiniSubBadge(<Shield />, '#8b5cf6')}
                              <span>Roles & Permissions</span>
                            </button>
                          )}
                          {getSubItemPermissions(moduleAccess, userRole, 'user_management_new', 'hierarchy', ssrSafePlatformKey).view && (
                            <button
                              onClick={() => {
                                if (activeTab !== 'user_management_new') handleTabChange('user_management_new');
                                handleUserManagementSubTabChange('hierarchy');
                              }}
                              className="submenu-item"
                              data-active={activeTab === 'user_management_new' && userManagementSubTab === 'hierarchy'}
                              style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}
                            >
                              {renderMiniSubBadge(<Network />, '#06b6d4')}
                              <span>Org Hierarchy</span>
                            </button>
                          )}
                        </div>
                      </div>
                    </SidebarSubmenu>
                  )}

                  {/* Group 2: User Audit System */}
                  {['sessions', 'audit'].some(subId => getSubItemPermissions(moduleAccess, userRole, 'user_management_new', subId, ssrSafePlatformKey).view) && (
                    <SidebarSubmenu collapsed={isSidebarCollapsed}>
                      <button
                        onClick={() => {
                          if (isSidebarCollapsed) {
                            setIsSidebarCollapsed(false);
                            setUserAuditMenuExpanded(true);
                          } else {
                            setUserAuditMenuExpanded(!userAuditMenuExpanded);
                          }
                          if (activeTab !== 'user_management_new') {
                            handleTabChange('user_management_new');
                          }
                          if (!['sessions', 'audit'].includes(userManagementSubTab)) {
                            handleUserManagementSubTabChange('sessions');
                          }
                        }}
                        className="nav-item"
                        data-active={activeTab === 'user_management_new' && ['sessions', 'audit'].includes(userManagementSubTab)}
                        data-expanded={userAuditMenuExpanded ? 'true' : undefined}
                        title={isSidebarCollapsed ? "User Audit System" : undefined}
                        style={{ '--nav-item-color': '#10b981', width: '100%', textAlign: 'left', cursor: 'pointer', fontFamily: 'inherit', display: 'flex', alignItems: 'center' }}
                      >
                        <span className="nav-chevron">
                          {userAuditMenuExpanded ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                        </span>
                        {renderNavIconBadge(<Monitor />, '#10b981')}
                        <span>User Audit System</span>
                      </button>

                      <div className={`submenu-list ${userAuditMenuExpanded ? 'expanded' : ''}`} style={{ '--nav-item-color': '#10b981' }}>
                        <div className="submenu-inner">
                          {getSubItemPermissions(moduleAccess, userRole, 'user_management_new', 'sessions', ssrSafePlatformKey).view && (
                            <button
                              onClick={() => {
                                if (activeTab !== 'user_management_new') handleTabChange('user_management_new');
                                handleUserManagementSubTabChange('sessions');
                              }}
                              className="submenu-item"
                              data-active={activeTab === 'user_management_new' && userManagementSubTab === 'sessions'}
                              style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}
                            >
                              {renderMiniSubBadge(<Monitor />, '#10b981')}
                              <span>Active Sessions</span>
                            </button>
                          )}
                          {getSubItemPermissions(moduleAccess, userRole, 'user_management_new', 'audit', ssrSafePlatformKey).view && (
                            <button
                              onClick={() => {
                                if (activeTab !== 'user_management_new') handleTabChange('user_management_new');
                                handleUserManagementSubTabChange('audit');
                              }}
                              className="submenu-item"
                              data-active={activeTab === 'user_management_new' && userManagementSubTab === 'audit'}
                              style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}
                            >
                              {renderMiniSubBadge(<Clock />, '#f59e0b')}
                              <span>Audit Logs</span>
                            </button>
                          )}
                        </div>
                      </div>
                    </SidebarSubmenu>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* WORKFLOW BUILDER CATEGORY (Strictly positioned between User Management and System - MASTER ADMIN ONLY) */}
          {isMasterAdmin && (
            <div>
              <button
                onClick={() => {
                  toggleCategory('Workflow Builder');
                  if (activeTab !== 'workplace') {
                    handleTabChange('workplace');
                  }
                }}
                className="category-header"
                data-active={activeTab === 'workplace'}
                suppressHydrationWarning
              >
                {expandedCategories['Workflow Builder'] ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                <span>Workflow Builder</span>
              </button>

              <div 
                className={`category-modules-list ${(isSidebarCollapsed || expandedCategories['Workflow Builder']) ? 'expanded' : ''}`}
                suppressHydrationWarning
              >
                <div className="category-modules-inner">
                  {[
                    { id: 'active', label: 'Active Workflows', icon: GitMerge },
                    { id: 'tracker', label: 'Live Working Tracker', icon: Clock },
                    { id: 'trash', label: 'Trash Bin', icon: Trash2 }
                  ].map(sub => {
                    const SubIcon = sub.icon;
                    const isSubActive = activeTab === 'workplace' && (workflowSubTab === sub.id || (!workflowSubTab && sub.id === 'active'));
                    return (
                      <button
                        key={sub.id}
                        onClick={() => {
                          if (activeTab !== 'workplace') {
                            handleTabChange('workplace');
                          }
                          handleWorkflowSubTabChange(sub.id);
                        }}
                        className="nav-item"
                        data-active={isSubActive}
                        title={isSidebarCollapsed ? sub.label : undefined}
                        style={{
                          '--nav-item-color': '#8b5cf6',
                          width: '100%',
                          textAlign: 'left',
                          cursor: 'pointer',
                          fontFamily: 'inherit',
                          display: 'flex',
                          alignItems: 'center',
                        }}
                      >
                        <span className="nav-chevron nav-chevron-spacer" aria-hidden="true" />
                        {renderNavIconBadge(<SubIcon />, '#8b5cf6')}
                        <span>{sub.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* COMMUNICATION CENTER CATEGORY ACCORDION (Between User Management/Workflow Builder and System) */}
          {['whatsapp_official', 'whatsapp_unofficial', 'sms_config', 'rcs_config', 'email_config'].some(cid =>
            canShowSidebarModule(cid, (userRole === 'admin' || userRole === 'Admin') || moduleAccess[cid]?.view)
          ) && (
              <div>
                <button
                  onClick={() => toggleCategory('Communication Center')}
                  className="category-header"
                  data-active={['whatsapp_official', 'whatsapp_unofficial', 'sms_config', 'rcs_config', 'email_config'].includes(activeTab)}
                  suppressHydrationWarning
                >
                  {expandedCategories['Communication Center'] ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                  <span>Communication Center</span>
                </button>

                <div 
                  className={`category-modules-list ${(isSidebarCollapsed || expandedCategories['Communication Center']) ? 'expanded' : ''}`}
                  suppressHydrationWarning
                >
                  <div className="category-modules-inner">
                    {canShowSidebarModule('whatsapp_official', (userRole === 'admin' || userRole === 'Admin') || moduleAccess['whatsapp_official']?.view) && (
                      <SidebarSubmenu collapsed={isSidebarCollapsed}>
                        <button 
                          onClick={() => {
                            if (isSidebarCollapsed) {
                              setIsSidebarCollapsed(false);
                              setWaOfficialMenuExpanded(true);
                            } else {
                              setWaOfficialMenuExpanded(!waOfficialMenuExpanded);
                            }
                            if (activeTab !== 'whatsapp_official') {
                              handleTabChange('whatsapp_official');
                            }
                          }}
                          className="nav-item" 
                          data-active={activeTab === 'whatsapp_official'}
                          data-expanded={waOfficialMenuExpanded ? 'true' : undefined}
                          title={isSidebarCollapsed ? "WhatsApp Official" : undefined}
                          style={{ '--nav-item-color': '#22c55e', width: '100%', textAlign: 'left', cursor: 'pointer', fontFamily: 'inherit', display: 'flex', alignItems: 'center' }}
                        >
                          <span className="nav-chevron">
                            {waOfficialMenuExpanded ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                          </span>
                          {renderNavIconBadge(<MessageSquare />, '#22c55e')}
                          <span>WhatsApp Official</span>
                        </button>

                        <div className={`submenu-list ${waOfficialMenuExpanded ? 'expanded' : ''}`} style={{ '--nav-item-color': '#22c55e' }}>
                          <div className="submenu-inner">
                            {getSubItemPermissions(moduleAccess, userRole, 'whatsapp_official', 'templates', ssrSafePlatformKey).view && (
                              <button
                                onClick={() => handleWaOfficialSubTabChange('templates')}
                                className="submenu-item"
                                data-active={activeTab === 'whatsapp_official' && (waOfficialSubTab === 'templates' || !waOfficialSubTab)}
                                style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}
                              >
                                {renderMiniSubBadge(<MessageSquare />, '#22c55e')}
                                <span>Templates Library</span>
                              </button>
                            )}

                            {getSubItemPermissions(moduleAccess, userRole, 'whatsapp_official', 'automations', ssrSafePlatformKey).view && (
                              <button
                                onClick={() => handleWaOfficialSubTabChange('automations')}
                                className="submenu-item"
                                data-active={activeTab === 'whatsapp_official' && waOfficialSubTab === 'automations'}
                                style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}
                              >
                                {renderMiniSubBadge(<Repeat />, '#16a34a')}
                                <span>Stage Automations</span>
                              </button>
                            )}

                            {getSubItemPermissions(moduleAccess, userRole, 'whatsapp_official', 'campaigns', ssrSafePlatformKey).view && (
                              <button
                                onClick={() => handleWaOfficialSubTabChange('campaigns')}
                                className="submenu-item"
                                data-active={activeTab === 'whatsapp_official' && waOfficialSubTab === 'campaigns'}
                                style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}
                              >
                                {renderMiniSubBadge(<Megaphone />, '#2563eb')}
                                <span>Broadcast Campaigns</span>
                              </button>
                            )}

                            {[['live_chat','Live Chat'], ['template_sync','Template Sync'], ['campaign_costs','Campaign Costs']].map(([id,label]) =>
                              getSubItemPermissions(moduleAccess, userRole, 'whatsapp_official', id, ssrSafePlatformKey).view === true && (
                                <button key={id} onClick={() => handleWaOfficialSubTabChange(id)} className="submenu-item"
                                  data-active={activeTab === 'whatsapp_official' && waOfficialSubTab === id}
                                  style={{ display:'flex', alignItems:'center', gap:'0.6rem' }}>
                                  {renderMiniSubBadge(id === 'template_sync' ? <Repeat /> : <Send />, '#0284c7')}
                                  <span>{label}</span>
                                </button>
                              ))}
                            {getSubItemPermissions(moduleAccess, userRole, 'whatsapp_official', 'sent_logs', ssrSafePlatformKey).view && (
                              <button
                                onClick={() => handleWaOfficialSubTabChange('sent_logs')}
                                className="submenu-item"
                                data-active={activeTab === 'whatsapp_official' && waOfficialSubTab === 'sent_logs'}
                                style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}
                              >
                                {renderMiniSubBadge(<Send />, '#0284c7')}
                                <span>API Message Sent Logs</span>
                              </button>
                            )}

                            {isMasterAdmin && (
                              <>
                                <button
                                  onClick={() => handleWaOfficialSubTabChange('catalog')}
                                  className="submenu-item"
                                  data-active={activeTab === 'whatsapp_official' && waOfficialSubTab === 'catalog'}
                                  style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}
                                >
                                  {renderMiniSubBadge(<Layers />, '#8b5cf6')}
                                  <span>Master BSP Catalog (20+)</span>
                                </button>
                                <button
                                  onClick={() => handleWaOfficialSubTabChange('allocations')}
                                  className="submenu-item"
                                  data-active={activeTab === 'whatsapp_official' && waOfficialSubTab === 'allocations'}
                                  style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}
                                >
                                  {renderMiniSubBadge(<Users />, '#f59e0b')}
                                  <span>Client Allocation Matrix</span>
                                </button>
                              </>
                            )}

                            {getSubItemPermissions(moduleAccess, userRole, 'whatsapp_official', 'settings', ssrSafePlatformKey).view && (
                              <button
                                onClick={() => handleWaOfficialSubTabChange('settings')}
                                className="submenu-item"
                                data-active={activeTab === 'whatsapp_official' && waOfficialSubTab === 'settings'}
                                style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}
                              >
                                {renderMiniSubBadge(<Settings2 />, '#64748b')}
                                <span>API Credentials & Setup</span>
                              </button>
                            )}
                          </div>
                        </div>
                      </SidebarSubmenu>
                    )}

                    {canShowSidebarModule('whatsapp_unofficial', (userRole === 'admin' || userRole === 'Admin') || moduleAccess['whatsapp_unofficial']?.view) && (
                      <button 
                        onClick={() => handleTabChange('whatsapp_unofficial')}
                        className="nav-item" 
                        data-active={activeTab === 'whatsapp_unofficial'}
                        title={isSidebarCollapsed ? "WhatsApp UnOfficial" : undefined}
                        style={{ '--nav-item-color': '#16a34a', width: '100%', textAlign: 'left', cursor: 'pointer', fontFamily: 'inherit', display: 'flex', alignItems: 'center' }}
                      >
                        <span className="nav-chevron nav-chevron-spacer" aria-hidden="true" />
                        {renderNavIconBadge(<MessageCircle />, '#16a34a')}
                        <span>WhatsApp UnOfficial</span>
                      </button>
                    )}

                    {canShowSidebarModule('sms_config', (userRole === 'admin' || userRole === 'Admin') || moduleAccess['sms_config']?.view) && (
                      <button 
                        onClick={() => handleTabChange('sms_config')}
                        className="nav-item" 
                        data-active={activeTab === 'sms_config'}
                        title={isSidebarCollapsed ? "SMS" : undefined}
                        style={{ '--nav-item-color': '#f59e0b', width: '100%', textAlign: 'left', cursor: 'pointer', fontFamily: 'inherit', display: 'flex', alignItems: 'center' }}
                      >
                        <span className="nav-chevron nav-chevron-spacer" aria-hidden="true" />
                        {renderNavIconBadge(<Send />, '#f59e0b')}
                        <span>SMS</span>
                      </button>
                    )}

                    {canShowSidebarModule('rcs_config', (userRole === 'admin' || userRole === 'Admin') || moduleAccess['rcs_config']?.view) && (
                      <button 
                        onClick={() => handleTabChange('rcs_config')}
                        className="nav-item" 
                        data-active={activeTab === 'rcs_config'}
                        title={isSidebarCollapsed ? "RCS" : undefined}
                        style={{ '--nav-item-color': '#6366f1', width: '100%', textAlign: 'left', cursor: 'pointer', fontFamily: 'inherit', display: 'flex', alignItems: 'center' }}
                      >
                        <span className="nav-chevron nav-chevron-spacer" aria-hidden="true" />
                        {renderNavIconBadge(<Zap />, '#6366f1')}
                        <span>RCS</span>
                      </button>
                    )}

                    {canShowSidebarModule('email_config', (userRole === 'admin' || userRole === 'Admin') || moduleAccess['email_config']?.view) && (
                      <SidebarSubmenu collapsed={isSidebarCollapsed}>
                        <button 
                          onClick={() => {
                            if (isSidebarCollapsed) {
                              setIsSidebarCollapsed(false);
                              setEmailConfigMenuExpanded(true);
                            } else {
                              setEmailConfigMenuExpanded(!emailConfigMenuExpanded);
                            }
                            if (activeTab !== 'email_config') {
                              handleTabChange('email_config');
                            }
                          }}
                          className="nav-item" 
                          data-active={activeTab === 'email_config'}
                          data-expanded={emailConfigMenuExpanded ? 'true' : undefined}
                          title={isSidebarCollapsed ? "Email" : undefined}
                          style={{ '--nav-item-color': '#3b82f6', width: '100%', textAlign: 'left', cursor: 'pointer', fontFamily: 'inherit', display: 'flex', alignItems: 'center' }}
                        >
                          <span className="nav-chevron">
                            {emailConfigMenuExpanded ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                          </span>
                          {renderNavIconBadge(<Mail />, '#3b82f6')}
                          <span>Email</span>
                        </button>

                        <div className={`submenu-list ${emailConfigMenuExpanded ? 'expanded' : ''}`} style={{ '--nav-item-color': '#3b82f6' }}>
                          <div className="submenu-inner">
                            {getSubItemPermissions(moduleAccess, userRole, 'email_config', 'smtp', ssrSafePlatformKey).view && (
                              <button
                                onClick={() => handleEmailSubTabChange('smtp')}
                                className="submenu-item"
                                data-active={activeTab === 'email_config' && (emailSubTab === 'smtp' || !emailSubTab)}
                                style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}
                              >
                                {renderMiniSubBadge(<Settings2 />, '#3b82f6')}
                                <span>SMTP Server Settings</span>
                              </button>
                            )}

                            {getSubItemPermissions(moduleAccess, userRole, 'email_config', 'templates', ssrSafePlatformKey).view && (
                              <button
                                onClick={() => handleEmailSubTabChange('templates')}
                                className="submenu-item"
                                data-active={activeTab === 'email_config' && emailSubTab === 'templates'}
                                style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}
                              >
                                {renderMiniSubBadge(<FileText />, '#0284c7')}
                                <span>Email Templates</span>
                              </button>
                            )}

                            {getSubItemPermissions(moduleAccess, userRole, 'email_config', 'automations', ssrSafePlatformKey).view && (
                              <button
                                onClick={() => handleEmailSubTabChange('automations')}
                                className="submenu-item"
                                data-active={activeTab === 'email_config' && emailSubTab === 'automations'}
                                style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}
                              >
                                {renderMiniSubBadge(<Repeat />, '#10b981')}
                                <span>Stage Automations</span>
                              </button>
                            )}

                            {getSubItemPermissions(moduleAccess, userRole, 'email_config', 'campaigns', ssrSafePlatformKey).view && (
                              <button
                                onClick={() => handleEmailSubTabChange('campaigns')}
                                className="submenu-item"
                                data-active={activeTab === 'email_config' && emailSubTab === 'campaigns'}
                                style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}
                              >
                                {renderMiniSubBadge(<Megaphone />, '#2563eb')}
                                <span>Broadcast Campaigns</span>
                              </button>
                            )}

                            {getSubItemPermissions(moduleAccess, userRole, 'email_config', 'daily_digest', ssrSafePlatformKey).view && (
                              <button
                                onClick={() => handleEmailSubTabChange('daily_digest')}
                                className="submenu-item"
                                data-active={activeTab === 'email_config' && emailSubTab === 'daily_digest'}
                                style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}
                              >
                                {renderMiniSubBadge(<Calendar />, '#0ea5e9')}
                                <span>Daily Work Digest</span>
                              </button>
                            )}

                            {getSubItemPermissions(moduleAccess, userRole, 'email_config', 'test', ssrSafePlatformKey).view && (
                              <button
                                onClick={() => handleEmailSubTabChange('test')}
                                className="submenu-item"
                                data-active={activeTab === 'email_config' && emailSubTab === 'test'}
                                style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}
                              >
                                {renderMiniSubBadge(<Send />, '#f59e0b')}
                                <span>Live Email Test</span>
                              </button>
                            )}

                            {getSubItemPermissions(moduleAccess, userRole, 'email_config', 'logs', ssrSafePlatformKey).view && (
                              <button
                                onClick={() => handleEmailSubTabChange('logs')}
                                className="submenu-item"
                                data-active={activeTab === 'email_config' && emailSubTab === 'logs'}
                                style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}
                              >
                                {renderMiniSubBadge(<Clock />, '#8b5cf6')}
                                <span>Sent History</span>
                              </button>
                            )}
                          </div>
                        </div>
                      </SidebarSubmenu>
                    )}
                  </div>
                </div>
              </div>
            )}

          {/* SYSTEM CATEGORY ACCORDION */}
          {canShowSidebarModule('team', (userRole === 'admin' || userRole === 'Admin') || moduleAccess['team']?.view) && (
              <div>
                <button
                  onClick={() => toggleCategory('System')}
                  className="category-header"
                  data-active={activeSidebarCategory === 'System'}
                  suppressHydrationWarning
                >
                  {expandedCategories['System'] ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                  <span>System</span>
                </button>

                <div 
                  className={`category-modules-list ${(isSidebarCollapsed || expandedCategories['System']) ? 'expanded' : ''}`}
                  suppressHydrationWarning
                >
                  <div className="category-modules-inner">
                    {/* Team Management */}
                    {canShowSidebarModule('team', (userRole === 'admin' || userRole === 'Admin') || moduleAccess['team']?.view) && (
                      <button 
                        onClick={() => handleTabChange('team')}
                        className="nav-item" 
                        data-active={activeTab === 'team'}
                        title={isSidebarCollapsed ? "Team Management" : undefined}
                        style={{ '--nav-item-color': '#475569', width: '100%', textAlign: 'left', cursor: 'pointer', fontFamily: 'inherit', display: 'flex', alignItems: 'center' }}
                      >
                        <span className="nav-chevron nav-chevron-spacer" aria-hidden="true" />
                        {renderNavIconBadge(<Shield />, '#475569')}
                        <span>Team Management</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>
          )}

          {/* Settings Category (Exact same structure & styling as System category) */}
          {(canShowExistingSettings || canViewThemeConfig) && (
            <div>
              <button
                onClick={() => toggleCategory('Settings')}
                className="category-header"
                data-active={activeSidebarCategory === 'Settings'}
                suppressHydrationWarning
              >
                {expandedCategories['Settings'] ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                <span>Settings</span>
              </button>

              <div 
                className={`category-modules-list ${(isSidebarCollapsed || expandedCategories['Settings']) ? 'expanded' : ''}`}
                suppressHydrationWarning
              >
                <div className="category-modules-inner">
                  {(() => {
                    const isSettingItemVisible = (item) => {
                      if (item.id === THEME_CONFIG_ID) return canViewThemeConfig;
                      if (!canShowExistingSettings) return false;
                      if (isMounted && !isPlatformEntryAllowed(moduleAccess?.settings?.sub_items?.[item.id]?.platforms, moduleAccess?.settings?.platforms)) return false;
                      if (userRole === 'admin' || userRole === 'Admin') return true;
                      if (INTEGRATION_PAGE_IDS.includes(item.id)) {
                        return getSubItemPermissions(moduleAccess, userRole, 'settings', item.id, ssrSafePlatformKey).view === true;
                      }
                      return getSubItemPermissions(moduleAccess, userRole, 'settings', item.id, ssrSafePlatformKey)?.view !== false;
                    };

                    return SETTINGS_NAV_GROUPS.map(group => {
                      const visibleItems = group.items.filter(isSettingItemVisible);
                      if (visibleItems.length === 0) return null;

                      if (group.standalone) {
                        const standaloneItem = visibleItems[0];
                        const IconComponent = standaloneItem.icon;
                        const isItemActive = activeTab === 'settings' && (
                          currentSettingSubTab === standaloneItem.id || Boolean(standaloneItem.matchIds?.includes(currentSettingSubTab))
                        );
                        return (
                          <button
                            key={group.id}
                            onClick={() => handleSettingSubTabChange(standaloneItem.id)}
                            className="nav-item"
                            data-active={isItemActive}
                            title={isSidebarCollapsed ? standaloneItem.label : undefined}
                            style={{ '--nav-item-color': group.color, width: '100%', textAlign: 'left', cursor: 'pointer', fontFamily: 'inherit', display: 'flex', alignItems: 'center' }}
                          >
                            <span className="nav-chevron nav-chevron-spacer" aria-hidden="true" />
                            {renderNavIconBadge(<IconComponent />, group.color)}
                            <span>{standaloneItem.label}</span>
                          </button>
                        );
                      }

                      const GroupIcon = group.icon;
                      const isGroupExpanded = Boolean(expandedSettingsGroups[group.id]);
                      const isGroupActive = activeTab === 'settings' && (
                        group.id === INTEGRATION_PAGE.id
                          ? currentSettingSubTab === INTEGRATION_PAGE.id
                          : visibleItems.some(item => item.id === currentSettingSubTab || Boolean(item.matchIds?.includes(currentSettingSubTab)))
                      );

                      return (
                        <SidebarSubmenu key={group.id} collapsed={isSidebarCollapsed}>
                          <button
                            onClick={() => {
                              if (isSidebarCollapsed) {
                                setIsSidebarCollapsed(false);
                                setExpandedSettingsGroups(prev => ({ ...prev, [group.id]: true }));
                              } else {
                                setExpandedSettingsGroups(prev => ({ ...prev, [group.id]: !prev[group.id] }));
                              }
                            }}
                            className="nav-item"
                            data-active={isGroupActive}
                            data-expanded={isGroupExpanded ? 'true' : undefined}
                            title={isSidebarCollapsed ? group.label : undefined}
                            style={{ '--nav-item-color': group.color, width: '100%', textAlign: 'left', cursor: 'pointer', fontFamily: 'inherit', display: 'flex', alignItems: 'center' }}
                          >
                            <span className="nav-chevron">
                              {isGroupExpanded ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                            </span>
                            {renderNavIconBadge(<GroupIcon />, group.color)}
                            <span>{group.label}</span>
                          </button>

                          <div className={`submenu-list ${isGroupExpanded ? 'expanded' : ''}`} style={{ '--nav-item-color': group.color }}>
                            <div className="submenu-inner">
                              {visibleItems.map(item => {
                                const ItemIcon = item.icon;
                                const isItemActive = activeTab === 'settings' && (
                                  INTEGRATION_PAGE_IDS.includes(item.id)
                                    ? (currentSettingSubTab === INTEGRATION_PAGE.id && activeIntegrationSubTab === item.id)
                                    : (currentSettingSubTab === item.id || Boolean(item.matchIds?.includes(currentSettingSubTab)))
                                );
                                return (
                                  <button
                                    key={item.id}
                                    onClick={() => handleSettingSubTabChange(item.id)}
                                    className="submenu-item"
                                    data-active={isItemActive}
                                    style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}
                                  >
                                    {renderMiniSubBadge(<ItemIcon />, item.color)}
                                    <span>{item.label}</span>
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        </SidebarSubmenu>
                      );
                    });
                  })()}
                </div>
              </div>
            </div>
          )}
        </nav>
      </aside>

      {/* Main Content Area */}
      <main className="main-content">
        <SubscriptionExpiryBanner subscription={tenantSubscription} isMasterAdmin={isMasterAdmin} canManageBilling={canManageSaaSBilling} />
        {/* Impersonation Floating Notification Banner */}
        {impersonationInfo && (
          <div style={{
            background: 'linear-gradient(90deg, #4f46e5 0%, #7c3aed 100%)',
            color: '#ffffff',
            padding: '0.45rem 1.25rem',
            fontSize: '0.82rem',
            fontWeight: 600,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '1rem',
            zIndex: 45,
            boxShadow: '0 2px 8px rgba(79, 70, 229, 0.3)',
            flexShrink: 0
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
              <span style={{ fontSize: '1rem' }}>🕶️</span>
              <span>
                <strong>Impersonation Mode:</strong> Currently logged in as <span style={{ textDecoration: 'underline' }}>{userName}</span> ({userRole})
              </span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'nowrap' }}>
              <button
                type="button"
                onClick={handleReturnToAdmin}
                style={{
                  backgroundColor: '#ffffff',
                  color: '#4338ca',
                  border: 'none',
                  padding: '0.25rem 0.75rem',
                  borderRadius: '6px',
                  fontSize: '0.78rem',
                  fontWeight: 700,
                  cursor: 'pointer',
                  boxShadow: '0 1px 3px rgba(0,0,0,0.15)',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.35rem',
                  whiteSpace: 'nowrap',
                  transition: 'all 0.15s ease'
                }}
              >
                <span>🔄</span>
                Return to Admin Account
              </button>
              <button
                type="button"
                onClick={handleExitImpersonation}
                style={{
                  backgroundColor: 'rgba(255, 255, 255, 0.18)',
                  color: '#ffffff',
                  border: '1px solid rgba(255, 255, 255, 0.35)',
                  padding: '0.25rem 0.65rem',
                  borderRadius: '6px',
                  fontSize: '0.78rem',
                  fontWeight: 600,
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.35rem',
                  whiteSpace: 'nowrap',
                  transition: 'all 0.15s ease'
                }}
              >
                <LogOut size={13} />
                Sign Out
              </button>
            </div>
          </div>
        )}

        {/* Top Header */}
        <header
          className="top-header spc-header"
          data-task-planner-active={activeTab === 'task_planner' ? true : undefined}
          style={{ position: 'sticky', top: 0, zIndex: (showNotifications && !showNotificationPreferencesModal) ? 9500 : 40, flexShrink: 0 }}>
          {isSyncing && (
            <div 
              className="sync-progress-bar" 
              style={{ 
                width: `${syncTotalCount > 0 ? (syncLoadedCount / syncTotalCount) * 100 : 0}%` 
              }} 
              title={`Syncing Leads: ${syncLoadedCount}/${syncTotalCount}`}
            />
          )}
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', color: 'var(--text-secondary)', minWidth: 0, flex: 1, overflow: 'hidden' }}>
            <button className="mobile-menu-toggle" onClick={() => setIsSidebarOpen(true)} style={{ padding: '0.35rem', flexShrink: 0, background: 'transparent' }}>
              <Menu size={22} />
            </button>

            {activeTab === 'ai' && (
              <div className="mobile-only" style={{ alignItems: 'center', gap: '0.4rem', minWidth: 0, flexShrink: 1, overflow: 'hidden' }}>
                <h1 className="spc-header-title" style={{ fontSize: '0.92rem', fontWeight: 700, color: 'var(--text-primary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', margin: 0 }}>
                  AI Chatbot
                </h1>
              </div>
            )}
            
            {activeTab !== 'ai' && (
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', minWidth: 0, flexShrink: 1, overflow: 'hidden' }}>
                <h1 className="spc-header-title" suppressHydrationWarning style={{ fontSize: '0.96rem', fontWeight: 700, color: 'var(--text-primary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: '100%', margin: 0, minWidth: 0, flexShrink: 1, letterSpacing: '-0.015em' }}>
                  {activeTab === 'home' && 'Home Workspace'}
                  {activeTab === 'dashboard' && (
                    activeAnalyticsChannelPage ? `Analytics Dashboard • ${activeAnalyticsChannelPage.label}` : 'Analytics Dashboard'
                  )}
                  {activeTab === 'leads' && (
                    leadsFilterStage === 'hourly_work' 
                      ? 'Hourly Work Report'
                      : (leadsFilterStage === 'lead_dashboard' || leadsFilterStage === 'dashboard' 
                        ? 'Lead Dashboard' 
                        : (leadsFilterStage ? `Lead Data — ${leadsFilterStage}` : 'Lead Data — All Leads'))
                  )}
                  {activeTab === 'orders' && 'Order Management'}
                  {activeTab === 'mrp' && 'MRP System'}
                  {activeTab === 'mrp_against' && 'MRP Against'}
                  {activeTab === 'recruiter' && (
                    recruiterFilterStage === 'dashboard' ? 'Recruiter Dashboard' :
                    recruiterFilterStage === 'all_stages' ? 'Recruiter — All Stages' :
                    recruiterFilterStage ? `Recruiter — ${(() => {
                      if (recruiterPipelineStages && Array.isArray(recruiterPipelineStages)) {
                        const found = recruiterPipelineStages.find(s => s.id === recruiterFilterStage);
                        if (found?.name) return found.name;
                      }
                      return recruiterFilterStage;
                    })()}` : 'Recruiter'
                  )}
                  {activeTab === 'joining' && 'Joining Process'}
                  {activeTab === 'attendance' && 'Smart Attendance & Regularization'}
                  {activeTab === 'checklist' && 'Smart Checklist Management'}
                  {activeTab === 'delegation' && (
                    delegationSubTab === 'to_me' ? 'Delegation — Tasks To Me' :
                    delegationSubTab === 'by_me' ? 'Delegation — Tasks By Me' :
                    delegationSubTab === 'all' ? 'Delegation — Team Task Board' :
                    'Delegation — Executive Dashboard'
                  )}
                  {activeTab === 'field_force' && 'Field Force System'}
                  {activeTab === 'registration' && 'Lead Registration'}
                  {activeTab === 'report' && 'Lead Registered Report'}
                  {activeTab === 'aiadmin' && 'AI Admin'}
                  {activeTab === 'aiknowledgebase' && 'AI Knowledge Base'}
                  {activeTab === 'callcenter' && 'Telecalling'}
                  {activeTab === 'calladmin' && 'Call Admin'}
                  {activeTab === 'aicallcenter' && 'AI Voice Call Center'}
                  {activeTab === 'team' && 'Team Management'}
                  {activeTab === 'user_management_new' && 'User Management'}
                  {activeTab === 'client_registration' && 'Lead Registration'}
                  {activeTab === 'client_report' && 'Lead Registered Report'}
                  {activeTab === 'workplace' && (
                    workflowSubTab === 'tracker'
                      ? 'Workflow Builder • Live Working Tracker'
                      : workflowSubTab === 'trash'
                        ? 'Workflow Builder • Trash Bin'
                        : 'Workflow Builder • Active Workflows'
                  )}
                  {activeTab === 'public_users' && 'Public Applicants'}
                  {activeTab === 'party' && (PARTY_SUBTAB_TITLES[partySubTab] ? `Party Master • ${PARTY_SUBTAB_TITLES[partySubTab]}` : 'Fully Managed Party Master')}
                  {(activeTab === 'channel_ops' || activeTab === 'channel-operations') && (CHANNEL_OPS_SUBTAB_TITLES[channelOpsSubTab] ? `Daily Order Follow-up • ${CHANNEL_OPS_SUBTAB_TITLES[channelOpsSubTab]}` : 'Daily Order Follow-up')}
                  {activeTab === 'location_territory' && 'Universal Location & Territory Master'}
                  {activeTab === 'location_master' && 'Central Location Master'}
                  {activeTab === 'sales_target_locations' && 'Sales Target & Locations'}
                  {(activeTab === 'finance_gst' || activeTab === 'finance-gst') && (
                    FINANCE_GST_SUBTAB_TITLES[financeGstSubTab]
                      ? `Billing & GST Book • ${FINANCE_GST_SUBTAB_TITLES[financeGstSubTab]}`
                      : 'Billing & GST Book'
                  )}
                  {activeTab === 'payroll' && (
                    PAYROLL_SUBTAB_TITLES[payrollSubTab]
                      ? `Payroll & Salary • ${PAYROLL_SUBTAB_TITLES[payrollSubTab]}`
                      : 'Payroll & Salary'
                  )}
                  {(activeTab === 'compliance_assets' || activeTab === 'compliance-assets') && (
                    COMPLIANCE_ASSETS_SUBTAB_TITLES[complianceAssetsSubTab]
                      ? `Compliance & Assets • ${COMPLIANCE_ASSETS_SUBTAB_TITLES[complianceAssetsSubTab]}`
                      : 'Compliance & Assets'
                  )}
                  {activeTab === 'whatsapp_official' && 'WhatsApp Official'}
                  {activeTab === 'whatsapp_unofficial' && 'WhatsApp UnOfficial'}
                  {activeTab === 'sms_config' && 'SMS Config'}
                  {activeTab === 'rcs_config' && 'RCS Config'}
                  {activeTab === 'email_config' && 'Email Config'}
                  {activeTab === 'admin_message_config' && 'Admin Messaging Config'}
                  {activeTab === 'settings' && 'Enterprise Settings'}
                  {(activeTab === 'saas_master' || activeTab === 'saas_studio') && (
                    saasSubTab === 'pricing' ? 'SaaS Master — Dynamic Pricing & Catalog' :
                    saasSubTab === 'modules' ? 'SaaS Master — Workspace 360° (Modules)' :
                    saasSubTab === 'telephony' ? 'SaaS Master — Workspace 360° (Telephony & SMTP)' :
                    saasSubTab === 'billing' ? 'SaaS Master — Master Invoices & Billing Ledger' :
                    saasSubTab === 'requests' ? 'SaaS Master — Pending Approvals & Requests' :
                    saasSubTab === 'trials' ? 'SaaS Master — Trials, Renewals & Expiry Audit' :
                    saasSubTab === 'analytics' ? 'SaaS Master — Client Module Matrix & Usage Quotas' :
                    'SaaS Master — Client Workspaces 360°'
                  )}
                  {activeTab === 'config_master' && (
                    configMasterSubTab === 'notifications' ? 'Config Master — User Notifications' :
                    configMasterSubTab === 'messages' ? 'Config Master — Platform Messaging & OTPs' :
                    configMasterSubTab === 'status' ? 'Config Master — System Health & Server Logs' :
                    configMasterSubTab === 'automation' ? 'Config Master — Automation & Webhook API' :
                    configMasterSubTab === 'tenant_integrations' ? 'Config Master — Tenant API & Integrations' :
                    configMasterSubTab === 'navigation' ? 'Config Master — Page Navigation Rules' :
                    configMasterSubTab === 'offline_rule' ? 'Config Master — Offline Rules & Sync Policy' :
                    'Config Master — Public User Management'
                  )}
                  {!['home', 'dashboard', 'leads', 'orders', 'mrp', 'mrp_against', 'finance_gst', 'finance-gst', 'payroll', 'compliance_assets', 'compliance-assets', 'recruiter', 'joining', 'attendance', 'checklist', 'delegation', 'field_force', 'registration', 'report', 'aiadmin', 'aiknowledgebase', 'callcenter', 'calladmin', 'aicallcenter', 'team', 'user_management_new', 'client_registration', 'client_report', 'workplace', 'public_users', 'party', 'channel_ops', 'channel-operations', 'location_territory', 'location_master', 'sales_target_locations', 'whatsapp_official', 'whatsapp_unofficial', 'sms_config', 'rcs_config', 'email_config', 'admin_message_config', 'settings', 'saas_master', 'saas_studio', 'config_master'].includes(activeTab) && (
                    activeTab === 'call_contacts' ? 'Contact List' : activeTab ? activeTab.replace(/_/g, ' ').replace(/\b\w/g, l => l.toUpperCase()) : 'Dashboard'
                  )}
                </h1>
              </div>
            )}

            {activeTab !== 'ai' && (
              <div className="desktop-only" style={{ width: '1px', height: '18px', backgroundColor: 'var(--border-light)', margin: '0 0.4rem', flexShrink: 0 }}></div>
            )}

            {/* Desktop Intelligent Global Spotlight Search Trigger */}
            <button
              type="button"
              onClick={() => setIsGlobalSearchOpen(true)}
              className="global-search-trigger-btn spc-header-search desktop-only"
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '0.45rem',
                backgroundColor: 'var(--bg-surface)',
                border: '1px solid var(--border-light)',
                borderRadius: '10px',
                padding: '0.36rem 0.65rem',
                cursor: 'pointer',
                color: 'var(--text-secondary)',
                transition: 'all 0.18s cubic-bezier(0.16, 1, 0.3, 1)',
                boxShadow: 'var(--shadow-xs)',
                flexShrink: 0
              }}
              title="Quick Spotlight Search (Ctrl + K)"
            >
              <Search size={14} style={{ color: 'var(--accent-color)', flexShrink: 0 }} />
              <span className="desktop-only-text" style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', fontWeight: 500, whiteSpace: 'nowrap' }}>
                Search CRM...
              </span>
              <kbd className="desktop-only" style={{
                fontSize: '0.68rem',
                padding: '0.12rem 0.38rem',
                borderRadius: '6px',
                background: 'var(--bg-primary)',
                border: '1px solid var(--border-light)',
                color: 'var(--text-secondary)',
                fontWeight: 700,
                lineHeight: 1,
                boxShadow: '0 1px 1px rgba(0,0,0,0.05)',
                flexShrink: 0
              }}>
                ⌘K
              </kbd>
            </button>
            {isSyncing && (
              <span className="desktop-only skeleton-glow" style={{ 
                fontSize: '0.75rem', 
                color: 'var(--accent-color)', 
                display: 'flex', 
                alignItems: 'center', 
                gap: '0.4rem',
                backgroundColor: 'var(--nav-active-bg)',
                padding: '0.2rem 0.65rem',
                borderRadius: '9999px',
                border: '1px solid rgba(37, 99, 235, 0.2)',
                fontWeight: '600'
              }}>
                <svg className="animate-spin" style={{ width: '12px', height: '12px' }} xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                  <circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" style={{ opacity: 0.25 }}></circle>
                  <path fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" style={{ opacity: 0.75 }}></path>
                </svg>
                Syncing: {syncLoadedCount} / {syncTotalCount || '...'}
              </span>
            )}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', position: 'relative', flexShrink: 0 }}>
            {/* Mobile Global Spotlight Search Trigger */}
            <button
              type="button"
              onClick={() => setIsGlobalSearchOpen(true)}
              className="header-icon-btn spc-header-search mobile-only"
              style={{
                width: '34px',
                height: '34px',
                borderRadius: '8px',
                border: '1px solid var(--border-light)',
                backgroundColor: 'var(--bg-surface)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
                color: 'var(--accent-color)',
                transition: 'all 0.2s',
                boxShadow: '0 1px 2px rgba(0,0,0,0.05)',
                flexShrink: 0
              }}
              title="Search CRM"
            >
              <Search size={16} />
            </button>

            {/* Admin / Multi-Branch Company Filter */}
            {(userRole === 'admin' || userRole === 'Admin' || userBranchAccess.isAllBranches || userBranchAccess.isMultiBranch) && (
              <div className="desktop-only" style={{ display: 'flex', alignItems: 'center', marginRight: '0.25rem', flexShrink: 0 }}>
                <HeaderBranchFilter
                  value={adminCompanyFilter}
                  onChange={(val) => setAdminCompanyFilter(val || 'All')}
                  branches={liveTenantBranches}
                />
              </div>
            )}

            {/* Quick AI Voice Command & Summary Popover (Any Page) */}
            {activeTab !== 'ai' && canShowSidebarModule('ai', isTabPermitted('ai', moduleAccess, userRole, tenantEntitlements, tenantId, userEmail) || userRole === 'admin' || userRole === 'Admin' || moduleAccess['ai']?.view || moduleAccess['new_swan_ai']?.view) && (
              <ErrorBoundary fallback={null}>
                <GlobalQuickAiCommand
                  userId={userId}
                  userRole={userRole}
                  userCompany={userCompany}
                  tenantId={effectiveTenantId}
                  activeTab={activeTab}
                  onOpenFullAiChat={() => handleTabChange('ai')}
                />
              </ErrorBoundary>
            )}

            {/* Softphone Launcher Button (Square Button Box) */}
            {isCallingEntitled && !isThemePreview && (
              <SoftphoneHeaderLauncher userId={userId} />
            )}

            {/* Notifications Button (Square Button Box) */}
            <div style={{ position: 'relative', flexShrink: 0 }} ref={notificationMenuRef}>
              {(() => {
                const totalAlertCount = isMounted
                  ? ((dueFollowUps?.length || 0) + (userChecklistSlots?.length || 0) + (userDelegationTasks?.length || 0) + (userRecruiterAlerts?.length || 0) + (userComplaintAlerts?.length || 0) + (userBroadcastAlerts?.length || 0) + (userTaskPlannerAlerts?.length || 0) + (userOrderDeskAlerts?.length || 0) + (userAttendanceApprovals?.length || 0) + (userOrderPipelineAlerts?.length || 0) + (userWorkflowSlaAlerts?.length || 0) + (userComplianceAlerts?.length || 0))
                  : 0;
                return (
                  <button
                    ref={bellButtonRef}
                    type="button"
                    onClick={() => {
                      if (!showNotifications) {
                        updateNotifPopoverPosition();
                      }
                      setShowNotifications(prev => !prev);
                    }}
                    className="header-icon-btn"
                    data-open={showNotifications ? 'true' : undefined}
                    style={{
                      width: '36px',
                      height: '36px',
                      borderRadius: '10px',
                      border: '1px solid var(--border-light)',
                      backgroundColor: showNotifications ? 'var(--nav-active-bg)' : 'var(--bg-surface)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      cursor: 'pointer',
                      color: showNotifications ? 'var(--accent-color)' : 'var(--text-primary)',
                      transition: 'all 0.18s cubic-bezier(0.16, 1, 0.3, 1)',
                      boxShadow: 'var(--shadow-xs)',
                      position: 'relative'
                    }}
                    title={`Notifications & Alerts${totalAlertCount > 0 ? ` (${totalAlertCount})` : ''}`}
                  >
                    <Bell size={17} />
                    {totalAlertCount > 0 && (
                      <div style={{
                        position: 'absolute',
                        top: '-5px',
                        right: totalAlertCount > 999 ? '-7px' : '-5px',
                        backgroundColor: '#ef4444',
                        color: '#ffffff',
                        fontSize: totalAlertCount > 999 ? '0.54rem' : '0.58rem',
                        fontWeight: 800,
                        minWidth: '16px',
                        height: '16px',
                        padding: '0 4.5px',
                        borderRadius: '9999px',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        border: '2px solid var(--bg-surface)',
                        boxShadow: '0 0 10px rgba(239, 68, 68, 0.45)',
                        pointerEvents: 'none',
                        lineHeight: 1,
                        whiteSpace: 'nowrap',
                        zIndex: 2
                      }}>
                        {totalAlertCount}
                      </div>
                    )}
                  </button>
                );
              })()}

              {showNotifications && (
                <div
                  data-bell-popover="true"
                  style={{
                    position: 'fixed',
                    top: `${notifPopoverPos.top}px`,
                    left: notifPopoverPos.isMobile ? `${notifPopoverPos.left}px` : 'auto',
                    right: `${notifPopoverPos.right}px`,
                    width: notifPopoverPos.isMobile ? 'auto' : `${notifPopoverPos.width}px`,
                    maxWidth: notifPopoverPos.isMobile ? 'none' : 'calc(100vw - 24px)',
                    maxHeight: `${notifPopoverPos.maxHeight}px`,
                    backgroundColor: 'var(--bg-surface)',
                    border: '1px solid var(--border-light)',
                    borderRadius: '16px',
                    boxShadow: '0 25px 50px -12px rgba(0,0,0,0.35), 0 0 0 1px rgba(0,0,0,0.08)',
                    zIndex: 'var(--z-modal, 10000)',
                    display: 'flex',
                    flexDirection: 'column',
                    overflow: 'hidden',
                    animation: 'fadeIn 0.15s ease-out'
                  }}
                >
                  {/* Header */}
                  <div style={{
                    padding: '0.8rem 1rem',
                    borderBottom: '1px solid var(--border-light)',
                    backgroundColor: 'var(--bg-primary)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    flexShrink: 0
                  }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                      <span style={{ fontWeight: 800, fontSize: '0.98rem', color: 'var(--text-primary)' }}>
                        Notifications & Alerts
                      </span>
                      <span style={{
                        fontSize: '0.74rem',
                        fontWeight: 700,
                        backgroundColor: 'var(--accent-color)',
                        color: '#fff',
                        padding: '0.2rem 0.6rem',
                        borderRadius: '9999px'
                      }}>
                        {(dueFollowUps?.length || 0) + (userChecklistSlots?.length || 0) + (userDelegationTasks?.length || 0) + (userRecruiterAlerts?.length || 0) + (userComplaintAlerts?.length || 0) + (userBroadcastAlerts?.length || 0) + (userTaskPlannerAlerts?.length || 0) + (userOrderDeskAlerts?.length || 0) + (userAttendanceApprovals?.length || 0) + (userOrderPipelineAlerts?.length || 0) + (userWorkflowSlaAlerts?.length || 0) + (userComplianceAlerts?.length || 0)} Total
                      </span>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                      <button
                        type="button"
                        data-flat="true"
                        onClick={() => setShowNotificationPreferencesModal(true)}
                        style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-secondary)', padding: '0.3rem', display: 'flex', alignItems: 'center', borderRadius: '6px' }}
                        title="Alert & Notification Preferences"
                      >
                        <Settings size={18} />
                      </button>
                      <button
                        type="button"
                        data-flat="true"
                        onClick={() => setShowNotifications(false)}
                        style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-secondary)', padding: '0.3rem', display: 'flex', alignItems: 'center', borderRadius: '6px' }}
                        title="Close"
                      >
                        <X size={20} />
                      </button>
                    </div>
                  </div>

                  {/* One-time Smart Permission Banner (Auto-dismisses on Allow or Dismiss) */}
                  {browserPermission !== 'granted' && !isDesktopPromptDismissed && (
                    <div style={{
                      padding: '0.55rem 0.9rem',
                      backgroundColor: 'rgba(59, 130, 246, 0.09)',
                      borderBottom: '1px solid rgba(59, 130, 246, 0.22)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '0.5rem',
                      flexShrink: 0
                    }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', fontSize: '0.78rem', color: 'var(--text-primary)' }}>
                        <Bell size={14} style={{ color: '#3b82f6', flexShrink: 0 }} />
                        <span>Get desktop popups even when CRM is minimized.</span>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flexShrink: 0 }}>
                        <button
                          type="button"
                          onClick={handleRequestDesktopPermission}
                          style={{
                            padding: '0.22rem 0.55rem',
                            borderRadius: '6px',
                            border: 'none',
                            background: 'var(--accent-color)',
                            color: '#ffffff',
                            fontSize: '0.72rem',
                            fontWeight: 700,
                            cursor: 'pointer'
                          }}
                        >
                          Enable
                        </button>
                        <button
                          type="button"
                          onClick={handleDismissDesktopPrompt}
                          style={{ background: 'none', border: 'none', color: 'var(--text-secondary)', cursor: 'pointer', padding: '0.15rem 0.3rem', fontSize: '0.78rem' }}
                          title="Don't ask again"
                        >
                          ✕
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Main Category Tabs (All | Checklists | Delegated Tasks | Leads) */}
                  <div style={{
                    display: 'flex',
                    flexWrap: 'wrap',
                    alignItems: 'center',
                    padding: '0.45rem 0.7rem',
                    gap: '0.3rem',
                    backgroundColor: 'var(--bg-surface)',
                    borderBottom: '1px solid var(--border-light)',
                    flexShrink: 0
                  }}>
                    {[
                      { id: 'all', label: 'All', Icon: Bell, count: (dueFollowUps?.length || 0) + (userChecklistSlots?.length || 0) + (userDelegationTasks?.length || 0) + (userRecruiterAlerts?.length || 0) + (userComplaintAlerts?.length || 0) + (userBroadcastAlerts?.length || 0) + (userTaskPlannerAlerts?.length || 0) + (userOrderDeskAlerts?.length || 0) + (userAttendanceApprovals?.length || 0) + (userOrderPipelineAlerts?.length || 0) + (userWorkflowSlaAlerts?.length || 0) + (userComplianceAlerts?.length || 0) },
                      { id: 'compliance', label: 'Compliance', Icon: Shield, count: userComplianceAlerts.length },
                      { id: 'approvals', label: 'Approvals', Icon: UserCheck, count: userAttendanceApprovals.length },
                      { id: 'checklist', label: 'Checklist', Icon: CheckSquare, count: userChecklistSlots.length },
                      { id: 'delegation', label: 'Delegation', Icon: Target, count: userDelegationTasks.length },
                      { id: 'task_planner', label: 'Planner', Icon: CalendarCheck, count: userTaskPlannerAlerts.length },
                      { id: 'order_desk', label: 'Order Desk', Icon: Package, count: userOrderDeskAlerts.length },
                      { id: 'order_sla', label: 'Orders SLA', Icon: Truck, count: userOrderPipelineAlerts.length },
                      { id: 'workflows', label: 'Workflows', Icon: GitMerge, count: userWorkflowSlaAlerts.length },
                      { id: 'leads', label: 'Leads', Icon: PhoneCall, count: dueFollowUps.length },
                      { id: 'recruiter', label: 'Recruiter', Icon: Users, count: userRecruiterAlerts.length },
                      { id: 'complaints', label: 'Complaints', Icon: AlertTriangle, count: userComplaintAlerts.length },
                      { id: 'notices', label: 'Notices', Icon: Megaphone, count: userBroadcastAlerts.length }
                    ].map(tab => {
                      const isActive = notifMainTab === tab.id;
                      const TabIcon = tab.Icon;
                      return (
                        <button
                          key={tab.id}
                          type="button"
                          onClick={() => setNotifMainTab(tab.id)}
                          style={{
                            padding: '0.24rem 0.5rem',
                            borderRadius: '7px',
                            border: isActive ? '1.5px solid var(--accent-color)' : '1px solid var(--border-light)',
                            backgroundColor: isActive ? 'var(--accent-color)' : 'var(--bg-primary)',
                            color: isActive ? '#ffffff' : 'var(--text-primary)',
                            fontSize: '0.71rem',
                            fontWeight: 600,
                            cursor: 'pointer',
                            display: 'flex',
                            alignItems: 'center',
                            gap: '0.3rem',
                            whiteSpace: 'nowrap',
                            transition: 'all 0.15s'
                          }}
                        >
                          <TabIcon size={13} style={{ flexShrink: 0 }} />
                          <span>{tab.label}</span>
                          {tab.count > 0 && (
                            <span style={{
                              fontSize: '0.68rem',
                              fontWeight: 700,
                              padding: '0.05rem 0.35rem',
                              borderRadius: '6px',
                              backgroundColor: isActive ? 'rgba(255,255,255,0.25)' : 'var(--th-bg)',
                              color: isActive ? '#ffffff' : 'var(--text-secondary)'
                            }}>
                              {tab.count}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>

                  {/* TAB CONTENT: CHECKLISTS */}
                  {notifMainTab === 'checklist' && (
                    <div style={{ flex: 1, overflowY: 'auto', padding: '0.6rem', display: 'flex', flexDirection: 'column', gap: '0.5rem', minHeight: '180px' }}>
                      {userChecklistSlots.length === 0 ? (
                        <div style={{ padding: '2.5rem 1rem', color: 'var(--text-secondary)', textAlign: 'center', fontSize: '0.85rem', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.5rem' }}>
                          <CheckSquare size={28} style={{ opacity: 0.4, color: '#10b981' }} />
                          <span style={{ fontWeight: 600, color: 'var(--text-primary)' }}>All Checklists Submitted!</span>
                          <span style={{ fontSize: '0.78rem' }}>You have no pending checklist slots for today.</span>
                        </div>
                      ) : (
                        userChecklistSlots.map((slot, idx) => (
                          <div
                            key={`${slot.templateId}_${slot.slotId}_${idx}`}
                            onClick={() => handleNavigateToChecklistSlot(slot)}
                            style={{
                              padding: '0.75rem 0.85rem',
                              borderRadius: '10px',
                              border: '1px solid var(--border-light)',
                              backgroundColor: 'var(--bg-primary)',
                              display: 'flex',
                              flexDirection: 'column',
                              gap: '0.4rem',
                              boxShadow: '0 1px 3px rgba(0,0,0,0.05)',
                              cursor: 'pointer',
                              transition: 'all 0.15s'
                            }}
                            onMouseOver={(e) => {
                              e.currentTarget.style.backgroundColor = 'var(--nav-active-bg)';
                              e.currentTarget.style.borderColor = 'var(--accent-color)';
                            }}
                            onMouseOut={(e) => {
                              e.currentTarget.style.backgroundColor = 'var(--bg-primary)';
                              e.currentTarget.style.borderColor = 'var(--border-light)';
                            }}
                          >
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem' }}>
                              <span style={{ fontSize: '0.86rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                                📋 {slot.baseTitle}
                              </span>
                              <span style={{
                                fontSize: '0.7rem',
                                fontWeight: 700,
                                padding: '0.15rem 0.45rem',
                                borderRadius: '6px',
                                backgroundColor: slot.isDelayed ? 'rgba(239, 68, 68, 0.12)' : 'rgba(59, 130, 246, 0.12)',
                                color: slot.isDelayed ? '#ef4444' : '#3b82f6',
                                border: `1px solid ${slot.isDelayed ? 'rgba(239, 68, 68, 0.25)' : 'rgba(59, 130, 246, 0.25)'}`
                              }}>
                                {slot.isDelayed ? `Delayed (${slot.delayMinutes}m)` : `Due: ${slot.dueTime}`}
                              </span>
                            </div>
                            <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                              Slot: <span style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{slot.slotLabel}</span> (Cutoff: {slot.dueTime})
                            </div>
                            <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '0.2rem' }}>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleNavigateToChecklistSlot(slot);
                                }}
                                style={{
                                  padding: '0.35rem 0.8rem',
                                  borderRadius: '6px',
                                  border: 'none',
                                  background: 'var(--accent-color)',
                                  color: '#ffffff',
                                  fontSize: '0.76rem',
                                  fontWeight: 700,
                                  cursor: 'pointer',
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '0.25rem'
                                }}
                              >
                                <span>Fill Checklist</span>
                                <ChevronRight size={13} />
                              </button>
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  )}

                  {/* TAB CONTENT: DELEGATION TASKS */}
                  {notifMainTab === 'delegation' && (
                    <div style={{ flex: 1, overflowY: 'auto', padding: '0.6rem', display: 'flex', flexDirection: 'column', gap: '0.5rem', minHeight: '180px' }}>
                      {userDelegationTasks.length === 0 ? (
                        <div style={{ padding: '2.5rem 1rem', color: 'var(--text-secondary)', textAlign: 'center', fontSize: '0.85rem', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.5rem' }}>
                          <Sparkles size={28} style={{ opacity: 0.4, color: '#3b82f6' }} />
                          <span style={{ fontWeight: 600, color: 'var(--text-primary)' }}>No Delegated Tasks Pending!</span>
                          <span style={{ fontSize: '0.78rem' }}>You have no open tasks assigned to you right now.</span>
                        </div>
                      ) : (
                        userDelegationTasks.map(task => {
                          const priorityColor = task.priority === 'URGENT' ? '#ef4444' : (task.priority === 'HIGH' ? '#f59e0b' : '#3b82f6');
                          const priorityBg = task.priority === 'URGENT' ? 'rgba(239, 68, 68, 0.12)' : (task.priority === 'HIGH' ? 'rgba(245, 158, 11, 0.12)' : 'rgba(59, 130, 246, 0.12)');
                          const deadlineStr = task.deadline ? new Date(task.deadline).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'short', timeStyle: 'short' }) : 'No deadline';

                          return (
                            <div
                              key={task.id}
                              onClick={() => handleNavigateToDelegationTask(task)}
                              style={{
                                padding: '0.75rem 0.85rem',
                                borderRadius: '10px',
                                border: '1px solid var(--border-light)',
                                backgroundColor: 'var(--bg-primary)',
                                display: 'flex',
                                flexDirection: 'column',
                                gap: '0.35rem',
                                boxShadow: '0 1px 3px rgba(0,0,0,0.05)',
                                cursor: 'pointer',
                                transition: 'all 0.15s'
                              }}
                              onMouseOver={(e) => {
                                e.currentTarget.style.backgroundColor = 'var(--nav-active-bg)';
                                e.currentTarget.style.borderColor = 'var(--accent-color)';
                              }}
                              onMouseOut={(e) => {
                                e.currentTarget.style.backgroundColor = 'var(--bg-primary)';
                                e.currentTarget.style.borderColor = 'var(--border-light)';
                              }}
                            >
                              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem' }}>
                                <span style={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--accent-color)', fontFamily: 'monospace' }}>
                                  #{task.task_code}
                                </span>
                                <span style={{
                                  fontSize: '0.68rem',
                                  fontWeight: 700,
                                  padding: '0.12rem 0.45rem',
                                  borderRadius: '6px',
                                  backgroundColor: priorityBg,
                                  color: priorityColor,
                                  border: `1px solid ${priorityColor}40`
                                }}>
                                  {task.priority}
                                </span>
                              </div>
                              <div style={{ fontWeight: 700, fontSize: '0.88rem', color: 'var(--text-primary)' }}>
                                {task.title}
                              </div>
                              <div style={{ fontSize: '0.76rem', color: 'var(--text-secondary)' }}>
                                Delegated by: <span style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{task.delegated_by_name}</span>
                              </div>
                              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '0.2rem' }}>
                                <span style={{ fontSize: '0.72rem', color: task.is_overdue ? '#ef4444' : 'var(--text-secondary)', fontWeight: task.is_overdue ? 700 : 500 }}>
                                  ⏰ {task.is_overdue ? 'Overdue: ' : 'Due: '}{deadlineStr}
                                </span>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleNavigateToDelegationTask(task);
                                  }}
                                  style={{
                                    padding: '0.35rem 0.8rem',
                                    borderRadius: '6px',
                                    border: 'none',
                                    background: 'var(--accent-color)',
                                    color: '#ffffff',
                                    fontSize: '0.76rem',
                                    fontWeight: 700,
                                    cursor: 'pointer',
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '0.25rem'
                                  }}
                                >
                                  <span>View Task</span>
                                  <ChevronRight size={13} />
                                </button>
                              </div>
                            </div>
                          );
                        })
                      )}
                    </div>
                  )}

                  {/* TAB CONTENT: LEADS */}
                  {notifMainTab === 'leads' && (
                    <>
                      {/* Search input */}
                      <div style={{ padding: '0.65rem 0.9rem 0.45rem 0.9rem', backgroundColor: 'var(--bg-surface)' }}>
                        <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
                          <Search size={15} style={{ position: 'absolute', left: '10px', color: 'var(--text-secondary)', pointerEvents: 'none' }} />
                          <input
                            type="text"
                            value={notifSearch}
                            onChange={(e) => setNotifSearch(e.target.value)}
                            placeholder="Search name, phone, company, ID..."
                            style={{
                              width: '100%',
                              padding: '0.5rem 2rem 0.5rem 2.1rem',
                              borderRadius: '8px',
                              border: '1px solid var(--border-light)',
                              backgroundColor: 'var(--bg-primary)',
                              fontSize: '0.82rem',
                              color: 'var(--text-primary)',
                              outline: 'none'
                            }}
                          />
                          {notifSearch && (
                            <button
                              type="button"
                              onClick={() => setNotifSearch('')}
                              style={{ position: 'absolute', right: '8px', background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-secondary)', fontSize: '0.8rem', padding: '0.2rem' }}
                            >
                              ✕
                            </button>
                          )}
                        </div>
                      </div>

                      {/* Filter Tabs Grid (Spacious 3x2 Layout with Yesterday) */}
                      <div style={{
                        display: 'grid',
                        gridTemplateColumns: 'repeat(3, 1fr)',
                        gap: '0.4rem',
                        padding: '0.45rem 0.9rem 0.65rem 0.9rem',
                        borderBottom: '1px solid var(--border-light)',
                        backgroundColor: 'var(--bg-surface)'
                      }}>
                        {[
                          { id: 'all', label: 'All Tasks', count: categorizedFollowUps.all.length },
                          { id: 'yesterday', label: '🔴 Yesterday', count: categorizedFollowUps.yesterday.length },
                          { id: 'today', label: '🟡 Today', count: categorizedFollowUps.today.length },
                          { id: 'tomorrow', label: '🟢 Tomorrow', count: categorizedFollowUps.tomorrow.length },
                          { id: 'overdue', label: '🔴 Overdue', count: categorizedFollowUps.overdue.length },
                          { id: 'upcoming', label: '🔵 Upcoming', count: categorizedFollowUps.upcoming.length }
                        ].map(tab => {
                          const isActive = notifFilter === tab.id;
                          return (
                            <button
                              key={tab.id}
                              type="button"
                              onClick={() => setNotifFilter(tab.id)}
                              style={{
                                padding: '0.4rem 0.5rem',
                                borderRadius: '8px',
                                border: isActive ? '1.5px solid var(--accent-color)' : '1px solid var(--border-light)',
                                backgroundColor: isActive ? 'var(--accent-color)' : 'var(--bg-primary)',
                                color: isActive ? '#ffffff' : 'var(--text-primary)',
                                fontSize: '0.73rem',
                                fontWeight: 600,
                                cursor: 'pointer',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                                transition: 'all 0.15s',
                                boxShadow: isActive ? '0 2px 5px rgba(0,0,0,0.12)' : 'none'
                              }}
                            >
                              <span style={{ whiteSpace: 'nowrap' }}>{tab.label}</span>
                              <span style={{
                                fontSize: '0.7rem',
                                fontWeight: 700,
                                padding: '0.08rem 0.35rem',
                                borderRadius: '6px',
                                backgroundColor: isActive ? 'rgba(255,255,255,0.25)' : 'var(--bg-surface)',
                                color: isActive ? '#ffffff' : 'var(--text-secondary)'
                              }}>
                                {tab.count}
                              </span>
                            </button>
                          );
                        })}
                      </div>

                      {/* List of Notification Items (Direct Rich Cards) */}
                      <div style={{ flex: 1, overflowY: 'auto', padding: '0.6rem', display: 'flex', flexDirection: 'column', gap: '0.5rem', minHeight: '180px' }}>
                        {filteredNotificationList.length === 0 ? (
                          <div style={{ padding: '2.5rem 1rem', color: 'var(--text-secondary)', textAlign: 'center', fontSize: '0.85rem', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.5rem' }}>
                            <Clock size={28} style={{ opacity: 0.4 }} />
                            <span>No follow-up tasks found for this filter</span>
                          </div>
                        ) : (
                          filteredNotificationList.map(lead => {
                            const formatted = formatFollowUpDateTime(lead.follow_up_date);
                            
                            let badgeBg = 'rgba(59, 130, 246, 0.12)';
                            let badgeColor = '#3b82f6';
                            let badgeBorder = 'rgba(59, 130, 246, 0.25)';
                            let badgeText = formatted.fullStr;

                            if (lead.followUpCategory === 'yesterday') {
                              badgeBg = 'rgba(239, 68, 68, 0.12)';
                              badgeColor = '#ef4444';
                              badgeBorder = 'rgba(239, 68, 68, 0.25)';
                              badgeText = `Yesterday: ${formatted.fullStr}`;
                            } else if (lead.followUpCategory === 'overdue') {
                              badgeBg = 'rgba(239, 68, 68, 0.12)';
                              badgeColor = '#ef4444';
                              badgeBorder = 'rgba(239, 68, 68, 0.25)';
                              badgeText = `Overdue: ${formatted.fullStr}`;
                            } else if (lead.followUpCategory === 'today') {
                              badgeBg = 'rgba(234, 179, 8, 0.15)';
                              badgeColor = '#d97706';
                              badgeBorder = 'rgba(234, 179, 8, 0.3)';
                              badgeText = `Today: ${formatted.fullStr}`;
                            } else if (lead.followUpCategory === 'tomorrow') {
                              badgeBg = 'rgba(16, 185, 129, 0.12)';
                              badgeColor = '#059669';
                              badgeBorder = 'rgba(16, 185, 129, 0.25)';
                              badgeText = `Tomorrow: ${formatted.fullStr}`;
                            }

                            const phone = lead.phone || lead.business_contact_1 || lead.business_contact_2;
                            const cleanStatus = (lead.status || '').includes('>') ? lead.status.split('>').pop() : (lead.status || 'New');

                            return (
                              <div
                                key={lead.id}
                                style={{
                                  padding: '0.65rem 0.8rem',
                                  borderRadius: '10px',
                                  border: '1px solid var(--border-light)',
                                  backgroundColor: 'var(--bg-primary)',
                                  cursor: 'pointer',
                                  transition: 'all 0.15s',
                                  display: 'flex',
                                  flexDirection: 'column',
                                  gap: '0.35rem',
                                  boxShadow: '0 1px 3px rgba(0,0,0,0.05)'
                                }}
                                onMouseOver={(e) => {
                                  e.currentTarget.style.backgroundColor = 'var(--nav-active-bg)';
                                  e.currentTarget.style.borderColor = 'var(--accent-color)';
                                }}
                                onMouseOut={(e) => {
                                  e.currentTarget.style.backgroundColor = 'var(--bg-primary)';
                                  e.currentTarget.style.borderColor = 'var(--border-light)';
                                }}
                                onClick={() => handleNavigateToLead(lead)}
                              >
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem' }}>
                                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                                    {lead.lead_ref_id && (
                                      <span style={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--accent-color)', fontFamily: 'monospace' }}>
                                        #{lead.lead_ref_id}
                                      </span>
                                    )}
                                    <span style={{ fontSize: '0.68rem', padding: '0.1rem 0.4rem', borderRadius: '4px', backgroundColor: 'var(--th-bg)', color: 'var(--text-secondary)', fontWeight: 600 }}>
                                      {cleanStatus}
                                    </span>
                                  </div>
                                  <span style={{
                                    fontSize: '0.68rem',
                                    fontWeight: 700,
                                    padding: '0.15rem 0.5rem',
                                    borderRadius: '6px',
                                    backgroundColor: badgeBg,
                                    color: badgeColor,
                                    border: `1px solid ${badgeBorder}`,
                                    whiteSpace: 'nowrap'
                                  }}>
                                    {badgeText}
                                  </span>
                                </div>

                                <div style={{ fontWeight: 700, fontSize: '0.86rem', color: 'var(--text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                  {lead.company || lead.name || 'Unnamed Client'}
                                  {lead.company && lead.name && lead.company !== lead.name && (
                                    <span style={{ fontWeight: 400, fontSize: '0.78rem', color: 'var(--text-secondary)', marginLeft: '0.35rem' }}>
                                      ({lead.name})
                                    </span>
                                  )}
                                </div>

                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                                    {phone ? (
                                      <span>📞 {phone}</span>
                                    ) : (
                                      <span style={{ fontStyle: 'italic', opacity: 0.7 }}>No phone</span>
                                    )}
                                    {(lead.district_name || lead.city_name) && (
                                      <span>• 📍 {lead.district_name || lead.city_name}</span>
                                    )}
                                  </div>

                                  {phone && (
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }} onClick={(e) => e.stopPropagation()}>
                                      <a
                                        href={`tel:${phone}`}
                                        title="Call"
                                        style={{
                                          display: 'inline-flex',
                                          alignItems: 'center',
                                          justifyContent: 'center',
                                          width: '24px',
                                          height: '24px',
                                          borderRadius: '4px',
                                          backgroundColor: 'rgba(59, 130, 246, 0.15)',
                                          color: '#3b82f6',
                                          textDecoration: 'none',
                                          fontSize: '11px',
                                          fontWeight: 'bold'
                                        }}
                                      >
                                        📞
                                      </a>
                                      <a
                                        href={`https://wa.me/${phone.replace(/[^0-9]/g, '')}`}
                                        target="_blank"
                                        rel="noreferrer"
                                        title="WhatsApp"
                                        style={{
                                          display: 'inline-flex',
                                          alignItems: 'center',
                                          justifyContent: 'center',
                                          width: '24px',
                                          height: '24px',
                                          borderRadius: '4px',
                                          backgroundColor: '#25D366',
                                          color: '#ffffff',
                                          textDecoration: 'none',
                                          fontSize: '10px',
                                          fontWeight: 'bold'
                                        }}
                                      >
                                        WA
                                      </a>
                                    </div>
                                  )}
                                </div>
                              </div>
                            );
                          })
                        )}
                      </div>

                      {/* Footer */}
                      <div style={{
                        padding: '0.65rem 1rem',
                        borderTop: '1px solid var(--border-light)',
                        backgroundColor: 'var(--bg-primary)',
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        fontSize: '0.78rem'
                      }}>
                        <span style={{ color: 'var(--text-secondary)', fontWeight: 500 }}>
                          Showing {filteredNotificationList.length} of {categorizedFollowUps[notifFilter]?.length || categorizedFollowUps.all.length} tasks
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setActiveTab('leads');
                            setShowNotifications(false);
                          }}
                          style={{
                            background: 'none',
                            border: 'none',
                            color: 'var(--accent-color)',
                            fontWeight: 700,
                            cursor: 'pointer',
                            display: 'flex',
                            alignItems: 'center',
                            gap: '0.25rem',
                            fontSize: '0.78rem'
                          }}
                        >
                          <span>Open Leads Table</span>
                          <ChevronRight size={14} />
                        </button>
                      </div>
                    </>
                  )}

                  {/* TAB CONTENT: RECRUITER */}
                  {notifMainTab === 'recruiter' && (
                    <div style={{ flex: 1, overflowY: 'auto', padding: '0.6rem', display: 'flex', flexDirection: 'column', gap: '0.5rem', minHeight: '180px' }}>
                      {userRecruiterAlerts.length === 0 ? (
                        <div style={{ padding: '2.5rem 1rem', color: 'var(--text-secondary)', textAlign: 'center', fontSize: '0.85rem', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.5rem' }}>
                          <Users size={28} style={{ opacity: 0.4, color: '#3b82f6' }} />
                          <span style={{ fontWeight: 600, color: 'var(--text-primary)' }}>No Recruiter Alerts Today!</span>
                          <span style={{ fontSize: '0.78rem' }}>No interviews or candidate joinings scheduled for today.</span>
                        </div>
                      ) : (
                        userRecruiterAlerts.map(item => (
                          <div
                            key={item.id}
                            onClick={() => {
                              const url = item.url || buildNotificationUrl('/recruiter', {
                                stage: item.current_stage || 'S02',
                                ...(item.position_id ? { positionId: item.position_id } : { candidateId: item.id }),
                                q: item.candidate_code || item.name || ''
                              });
                              navigateFromRawUrlRef.current?.(url);
                            }}
                            style={{
                              padding: '0.75rem 0.85rem',
                              borderRadius: '10px',
                              border: item.type === 'sla_breached' ? '1px solid rgba(239, 68, 68, 0.35)' : '1px solid var(--border-light)',
                              backgroundColor: 'var(--bg-primary)',
                              display: 'flex',
                              flexDirection: 'column',
                              gap: '0.35rem',
                              boxShadow: '0 1px 3px rgba(0,0,0,0.05)',
                              cursor: 'pointer',
                              transition: 'all 0.15s'
                            }}
                          >
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem' }}>
                              <span style={{
                                fontSize: '0.75rem',
                                fontWeight: 800,
                                color: item.type === 'joining'
                                  ? '#10b981'
                                  : item.type === 'sla_breached'
                                    ? '#ef4444'
                                    : item.type === 'sla_warning'
                                      ? '#d97706'
                                      : '#3b82f6'
                              }}>
                                {item.type === 'joining'
                                  ? '🎉 JOINING DUE'
                                  : item.type === 'sla_breached'
                                    ? `🔴 ${item.current_stage || ''} SLA DELAYED`
                                    : item.type === 'sla_warning'
                                      ? `⏳ ${item.current_stage || ''} SLA DUE SOON`
                                      : '👥 INTERVIEW DUE'}
                              </span>
                              <span style={{ fontSize: '0.68rem', fontWeight: 700, padding: '0.12rem 0.45rem', borderRadius: '6px', backgroundColor: 'var(--th-bg)', color: 'var(--text-secondary)' }}>
                                {item.current_stage || ''} • #{item.candidate_code}
                              </span>
                            </div>
                            <div style={{ fontWeight: 700, fontSize: '0.88rem', color: 'var(--text-primary)' }}>
                              {item.name}
                            </div>
                            <div style={{ fontSize: '0.76rem', color: 'var(--text-secondary)' }}>
                              Position: <span style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{item.position_title}</span>
                            </div>
                            {item.interviewer_name && (
                              <div style={{ fontSize: '0.74rem', color: 'var(--text-secondary)' }}>
                                Owner: {item.interviewer_name}
                              </div>
                            )}
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '0.2rem' }}>
                              <span style={{ fontSize: '0.72rem', color: 'var(--accent-color)', fontWeight: 600 }}>
                                📅 {item.scheduled_date ? new Date(item.scheduled_date).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata' }) : 'Scheduled'}
                              </span>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  const url = item.url || buildNotificationUrl('/recruiter', {
                                    stage: item.current_stage || 'S02',
                                    ...(item.position_id ? { positionId: item.position_id } : { candidateId: item.id }),
                                    q: item.candidate_code || item.name || ''
                                  });
                                  navigateFromRawUrlRef.current?.(url);
                                }}
                                style={{
                                  padding: '0.35rem 0.8rem',
                                  borderRadius: '6px',
                                  border: 'none',
                                  background: 'var(--accent-color)',
                                  color: '#ffffff',
                                  fontSize: '0.76rem',
                                  fontWeight: 700,
                                  cursor: 'pointer',
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '0.25rem'
                                }}
                              >
                                <span>{item.position_id ? 'Open Position' : 'View Candidate'}</span>
                                <ChevronRight size={13} />
                              </button>
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  )}

                  {/* TAB CONTENT: COMPLAINTS */}
                  {notifMainTab === 'complaints' && (
                    <div style={{ flex: 1, overflowY: 'auto', padding: '0.6rem', display: 'flex', flexDirection: 'column', gap: '0.5rem', minHeight: '180px' }}>
                      {userComplaintAlerts.length === 0 ? (
                        <div style={{ padding: '2.5rem 1rem', color: 'var(--text-secondary)', textAlign: 'center', fontSize: '0.85rem', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.5rem' }}>
                          <CheckCircle2 size={28} style={{ opacity: 0.4, color: '#10b981' }} />
                          <span style={{ fontWeight: 600, color: 'var(--text-primary)' }}>No SLA Breaches!</span>
                          <span style={{ fontSize: '0.78rem' }}>All customer complaint tickets are resolved or within SLA.</span>
                        </div>
                      ) : (
                        userComplaintAlerts.map(ticket => (
                          <div
                            key={ticket.id}
                            onClick={() => {
                              const url = buildNotificationUrl('/channel_ops', {
                                tab: 'complaints',
                                stage: ticket.stage_id || 'C01',
                                complaintId: ticket.id,
                                ticket: ticket.ticket_number || '',
                                filter: ticket.is_breached ? 'sla_breached' : 'open'
                              });
                              navigateFromRawUrlRef.current?.(url);
                            }}
                            style={{
                              padding: '0.75rem 0.85rem',
                              borderRadius: '10px',
                              border: ticket.is_breached ? '1px solid rgba(239, 68, 68, 0.4)' : '1px solid var(--border-light)',
                              backgroundColor: ticket.is_breached ? 'rgba(239, 68, 68, 0.04)' : 'var(--bg-primary)',
                              display: 'flex',
                              flexDirection: 'column',
                              gap: '0.35rem',
                              boxShadow: '0 1px 3px rgba(0,0,0,0.05)',
                              cursor: 'pointer',
                              transition: 'all 0.15s'
                            }}
                          >
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem' }}>
                              <span style={{
                                fontSize: '0.68rem',
                                fontWeight: 800,
                                padding: '0.12rem 0.45rem',
                                borderRadius: '6px',
                                backgroundColor: ticket.is_breached ? 'rgba(239, 68, 68, 0.15)' : 'rgba(59, 130, 246, 0.15)',
                                color: ticket.is_breached ? '#ef4444' : '#3b82f6',
                                border: `1px solid ${ticket.is_breached ? '#ef4444' : '#3b82f6'}40`
                              }}>
                                {ticket.is_breached ? '🚨 SLA BREACHED' : '🛠️ ACTION REQUIRED'}
                              </span>
                              <span style={{ fontSize: '0.72rem', fontWeight: 700, fontFamily: 'monospace', color: 'var(--text-secondary)' }}>
                                #{ticket.ticket_number}
                              </span>
                            </div>
                            <div style={{ fontWeight: 700, fontSize: '0.88rem', color: 'var(--text-primary)' }}>
                              {ticket.party_name}
                            </div>
                            <div style={{ fontSize: '0.76rem', color: 'var(--text-secondary)' }}>
                              Category: <span style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{ticket.category}</span>
                            </div>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '0.2rem' }}>
                              <span style={{ fontSize: '0.72rem', color: ticket.is_breached ? '#ef4444' : 'var(--text-secondary)', fontWeight: 600 }}>
                                ⏰ SLA: {ticket.sla_deadline ? new Date(ticket.sla_deadline).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' }) : 'Action needed'}
                              </span>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  const url = buildNotificationUrl('/channel_ops', {
                                    tab: 'complaints',
                                    stage: ticket.stage_id || 'C01',
                                    complaintId: ticket.id,
                                    ticket: ticket.ticket_number || '',
                                    filter: ticket.is_breached ? 'sla_breached' : 'open'
                                  });
                                  navigateFromRawUrlRef.current?.(url);
                                }}
                                style={{
                                  padding: '0.35rem 0.8rem',
                                  borderRadius: '6px',
                                  border: 'none',
                                  background: ticket.is_breached ? '#ef4444' : 'var(--accent-color)',
                                  color: '#ffffff',
                                  fontSize: '0.76rem',
                                  fontWeight: 700,
                                  cursor: 'pointer',
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '0.25rem'
                                }}
                              >
                                <span>Open Ticket</span>
                                <ChevronRight size={13} />
                              </button>
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  )}

                  {/* TAB CONTENT: TASK PLANNER */}
                  {notifMainTab === 'task_planner' && (
                    <div style={{ flex: 1, overflowY: 'auto', padding: '0.6rem', display: 'flex', flexDirection: 'column', gap: '0.5rem', minHeight: '180px' }}>
                      {userTaskPlannerAlerts.length === 0 ? (
                        <div style={{ padding: '2.5rem 1rem', color: 'var(--text-secondary)', textAlign: 'center', fontSize: '0.85rem', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.5rem' }}>
                          <CheckCircle2 size={28} style={{ opacity: 0.4, color: '#10b981' }} />
                          <span style={{ fontWeight: 600, color: 'var(--text-primary)' }}>No Pending Planner Tasks!</span>
                          <span style={{ fontSize: '0.78rem' }}>All scheduled Task Planner items up to today are complete.</span>
                        </div>
                      ) : (
                        userTaskPlannerAlerts.map(tp => (
                          <div
                            key={`tp_tab_${tp.id}`}
                            onClick={() => {
                              const url = buildNotificationUrl('/task_planner', {
                                tab: 'day',
                                date: tp.planned_date || '',
                                itemId: tp.id,
                                q: tp.title || '',
                                filter: tp.is_overdue ? 'overdue' : 'pending'
                              });
                              navigateFromRawUrlRef.current?.(url);
                            }}
                            style={{
                              padding: '0.75rem 0.85rem',
                              borderRadius: '10px',
                              border: tp.is_overdue ? '1px solid rgba(239, 68, 68, 0.4)' : '1px solid var(--border-light)',
                              backgroundColor: tp.is_overdue ? 'rgba(239, 68, 68, 0.04)' : 'var(--bg-primary)',
                              display: 'flex',
                              flexDirection: 'column',
                              gap: '0.35rem',
                              cursor: 'pointer'
                            }}
                          >
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem' }}>
                              <span style={{
                                fontSize: '0.68rem',
                                fontWeight: 800,
                                padding: '0.12rem 0.45rem',
                                borderRadius: '6px',
                                backgroundColor: tp.is_overdue ? 'rgba(239, 68, 68, 0.15)' : 'rgba(99, 102, 241, 0.15)',
                                color: tp.is_overdue ? '#ef4444' : '#6366f1'
                              }}>
                                {tp.is_overdue ? '⏰ OVERDUE PLANNER' : '🗓️ PLANNED TODAY'}
                              </span>
                              <span style={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--text-secondary)' }}>
                                {tp.planned_date}{tp.time_slot_start ? ` • ${tp.time_slot_start}` : ''}
                              </span>
                            </div>
                            <div style={{ fontWeight: 700, fontSize: '0.88rem', color: 'var(--text-primary)' }}>
                              {tp.title}
                            </div>
                            {tp.description && (
                              <div style={{ fontSize: '0.76rem', color: 'var(--text-secondary)' }}>
                                {tp.description}
                              </div>
                            )}
                          </div>
                        ))
                      )}
                    </div>
                  )}

                  {/* TAB CONTENT: ORDER DESK CALLING */}
                  {notifMainTab === 'order_desk' && (
                    <div style={{ flex: 1, overflowY: 'auto', padding: '0.6rem', display: 'flex', flexDirection: 'column', gap: '0.5rem', minHeight: '180px' }}>
                      {userOrderDeskAlerts.length === 0 ? (
                        <div style={{ padding: '2.5rem 1rem', color: 'var(--text-secondary)', textAlign: 'center', fontSize: '0.85rem', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.5rem' }}>
                          <CheckCircle2 size={28} style={{ opacity: 0.4, color: '#10b981' }} />
                          <span style={{ fontWeight: 600, color: 'var(--text-primary)' }}>Order Desk Queue Clear!</span>
                          <span style={{ fontSize: '0.78rem' }}>All due daily order follow-up calls have been completed.</span>
                        </div>
                      ) : (
                        userOrderDeskAlerts.map(ord => (
                          <div
                            key={`ord_tab_${ord.id}`}
                            onClick={() => {
                              const url = buildNotificationUrl('/channel_ops', {
                                tab: 'order_followup',
                                partyId: ord.party_id || '',
                                q: ord.party_name || '',
                                filter: 'due_today'
                              });
                              navigateFromRawUrlRef.current?.(url);
                            }}
                            style={{
                              padding: '0.75rem 0.85rem',
                              borderRadius: '10px',
                              border: ord.is_overdue ? '1px solid rgba(245, 158, 11, 0.4)' : '1px solid var(--border-light)',
                              backgroundColor: 'var(--bg-primary)',
                              display: 'flex',
                              flexDirection: 'column',
                              gap: '0.35rem',
                              cursor: 'pointer'
                            }}
                          >
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem' }}>
                              <span style={{
                                fontSize: '0.68rem',
                                fontWeight: 800,
                                padding: '0.12rem 0.45rem',
                                borderRadius: '6px',
                                backgroundColor: ord.is_overdue ? 'rgba(245, 158, 11, 0.15)' : 'rgba(16, 185, 129, 0.15)',
                                color: ord.is_overdue ? '#d97706' : '#10b981'
                              }}>
                                📦 {ord.frequency_type || 'ORDER CALL'}
                              </span>
                              <span style={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--text-secondary)' }}>
                                Due: {ord.next_due_date}
                              </span>
                            </div>
                            <div style={{ fontWeight: 700, fontSize: '0.88rem', color: 'var(--text-primary)' }}>
                              {ord.party_name}
                            </div>
                            {ord.party_mobile && (
                              <div style={{ fontSize: '0.76rem', color: 'var(--text-secondary)' }}>
                                📞 {ord.party_mobile}
                              </div>
                            )}
                          </div>
                        ))
                      )}
                    </div>
                  )}

                  {/* TAB CONTENT: ATTENDANCE APPROVALS */}
                  {notifMainTab === 'approvals' && (
                    <div style={{ flex: 1, overflowY: 'auto', padding: '0.6rem', display: 'flex', flexDirection: 'column', gap: '0.5rem', minHeight: '180px' }}>
                      {userAttendanceApprovals.length === 0 ? (
                        <div style={{ padding: '2.5rem 1rem', color: 'var(--text-secondary)', textAlign: 'center', fontSize: '0.85rem', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.5rem' }}>
                          <UserCheck size={28} style={{ opacity: 0.4, color: '#10b981' }} />
                          <span style={{ fontWeight: 600, color: 'var(--text-primary)' }}>No Pending Approvals!</span>
                          <span style={{ fontSize: '0.78rem' }}>All team Leave &amp; Missing Punch requests are clear.</span>
                        </div>
                      ) : (
                        userAttendanceApprovals.map(apr => (
                          <div
                            key={apr.id}
                            onClick={() => navigateFromRawUrlRef.current?.(apr.url)}
                            style={{
                              padding: '0.75rem 0.85rem',
                              borderRadius: '10px',
                              border: '1px solid var(--border-light)',
                              backgroundColor: 'var(--bg-primary)',
                              display: 'flex',
                              flexDirection: 'column',
                              gap: '0.35rem',
                              cursor: 'pointer',
                              boxShadow: '0 1px 3px rgba(0,0,0,0.05)'
                            }}
                          >
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem' }}>
                              <span style={{ fontSize: '0.74rem', fontWeight: 800, color: apr.type === 'leave' ? '#7c3aed' : '#d97706' }}>
                                {apr.type === 'leave' ? '🏖️ LEAVE APPROVAL' : '⏱️ MISSING PUNCH'}
                              </span>
                              <span style={{ fontSize: '0.68rem', fontWeight: 700, padding: '0.12rem 0.45rem', borderRadius: '6px', backgroundColor: 'var(--th-bg)', color: 'var(--text-secondary)' }}>
                                {apr.date_label}
                              </span>
                            </div>
                            <div style={{ fontWeight: 700, fontSize: '0.88rem', color: 'var(--text-primary)' }}>
                              {apr.emp_name}
                            </div>
                            <div style={{ fontSize: '0.76rem', color: 'var(--text-secondary)' }}>
                              {apr.subtitle}
                            </div>
                            <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '0.15rem' }}>
                              <span style={{ fontSize: '0.74rem', fontWeight: 700, color: 'var(--accent-color)', display: 'inline-flex', alignItems: 'center', gap: '0.2rem' }}>
                                Review Request <ChevronRight size={13} />
                              </span>
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  )}

                  {/* TAB CONTENT: ORDER PIPELINE SLA */}
                  {notifMainTab === 'order_sla' && (
                    <div style={{ flex: 1, overflowY: 'auto', padding: '0.6rem', display: 'flex', flexDirection: 'column', gap: '0.5rem', minHeight: '180px' }}>
                      {userOrderPipelineAlerts.length === 0 ? (
                        <div style={{ padding: '2.5rem 1rem', color: 'var(--text-secondary)', textAlign: 'center', fontSize: '0.85rem', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.5rem' }}>
                          <Truck size={28} style={{ opacity: 0.4, color: '#10b981' }} />
                          <span style={{ fontWeight: 600, color: 'var(--text-primary)' }}>Order Pipeline On Track!</span>
                          <span style={{ fontSize: '0.78rem' }}>No S01–S12 order stages are near or past SLA.</span>
                        </div>
                      ) : (
                        userOrderPipelineAlerts.map(ord => (
                          <div
                            key={`ord_sla_${ord.id}`}
                            onClick={() => navigateFromRawUrlRef.current?.(ord.url)}
                            style={{
                              padding: '0.75rem 0.85rem',
                              borderRadius: '10px',
                              border: ord.is_breached ? '1px solid rgba(239, 68, 68, 0.35)' : '1px solid var(--border-light)',
                              backgroundColor: 'var(--bg-primary)',
                              display: 'flex',
                              flexDirection: 'column',
                              gap: '0.35rem',
                              cursor: 'pointer',
                              boxShadow: '0 1px 3px rgba(0,0,0,0.05)'
                            }}
                          >
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem' }}>
                              <span style={{ fontSize: '0.74rem', fontWeight: 800, color: ord.is_breached ? '#ef4444' : '#d97706' }}>
                                {ord.is_breached ? `🚨 ${ord.stage_id} SLA BREACHED` : `⏳ ${ord.stage_id} SLA DUE SOON`}
                              </span>
                              <span style={{ fontSize: '0.68rem', fontWeight: 700, padding: '0.12rem 0.45rem', borderRadius: '6px', backgroundColor: 'var(--th-bg)', color: 'var(--text-secondary)' }}>
                                #{ord.order_number}
                              </span>
                            </div>
                            <div style={{ fontWeight: 700, fontSize: '0.86rem', color: 'var(--text-primary)' }}>
                              {ord.title}
                            </div>
                            <div style={{ fontSize: '0.76rem', color: 'var(--text-secondary)' }}>
                              {ord.subtitle}
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  )}

                  {/* TAB CONTENT: COMPLIANCE & ASSETS */}
                  {notifMainTab === 'compliance' && (
                    <div style={{ flex: 1, overflowY: 'auto', padding: '0.6rem', display: 'flex', flexDirection: 'column', gap: '0.5rem', minHeight: '180px' }}>
                      {userComplianceAlerts.length === 0 ? (
                        <div style={{ padding: '2.5rem 1rem', color: 'var(--text-secondary)', textAlign: 'center', fontSize: '0.85rem', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.5rem' }}>
                          <Shield size={28} style={{ opacity: 0.4, color: '#10b981' }} />
                          <span style={{ fontWeight: 600, color: 'var(--text-primary)' }}>Compliance &amp; Assets Clear!</span>
                          <span style={{ fontSize: '0.78rem' }}>No pending handovers or due renewals right now.</span>
                        </div>
                      ) : (
                        userComplianceAlerts.map(ca => (
                          <div
                            key={`comp_alert_${ca.id}`}
                            onClick={() => {
                              setShowNotifications(false);
                              navigateFromRawUrlRef.current?.(ca.url);
                            }}
                            style={{
                              padding: '0.75rem 0.85rem',
                              borderRadius: '10px',
                              border: ca.is_overdue ? '1px solid rgba(239, 68, 68, 0.35)' : '1px solid var(--border-light)',
                              backgroundColor: 'var(--bg-primary)',
                              display: 'flex',
                              flexDirection: 'column',
                              gap: '0.3rem',
                              cursor: 'pointer',
                              boxShadow: '0 1px 3px rgba(0,0,0,0.05)'
                            }}
                          >
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem' }}>
                              <span style={{ fontSize: '0.72rem', fontWeight: 800, color: ca.is_overdue ? '#ef4444' : '#d97706' }}>
                                {ca.kind === 'asset_ack' ? '✍️ ASSET HANDOVER ACK' : ca.is_overdue ? '🚨 EXPIRED / OVERDUE' : '🛡️ RENEWAL DUE'}
                              </span>
                              <span style={{ fontSize: '0.68rem', fontWeight: 700, padding: '0.12rem 0.45rem', borderRadius: '6px', backgroundColor: ca.is_overdue ? '#fee2e2' : '#fef3c7', color: ca.is_overdue ? '#b91c1c' : '#b45309' }}>
                                {ca.badge}
                              </span>
                            </div>
                            <div style={{ fontWeight: 700, fontSize: '0.86rem', color: 'var(--text-primary)' }}>
                              {ca.title}
                            </div>
                            <div style={{ fontSize: '0.76rem', color: 'var(--text-secondary)' }}>
                              {ca.subtitle}
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  )}

                  {/* TAB CONTENT: WORKFLOWS SLA */}
                  {notifMainTab === 'workflows' && (
                    <div style={{ flex: 1, overflowY: 'auto', padding: '0.6rem', display: 'flex', flexDirection: 'column', gap: '0.5rem', minHeight: '180px' }}>
                      {userWorkflowSlaAlerts.length === 0 ? (
                        <div style={{ padding: '2.5rem 1rem', color: 'var(--text-secondary)', textAlign: 'center', fontSize: '0.85rem', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.5rem' }}>
                          <GitMerge size={28} style={{ opacity: 0.4, color: '#10b981' }} />
                          <span style={{ fontWeight: 600, color: 'var(--text-primary)' }}>Workflows On Schedule!</span>
                          <span style={{ fontSize: '0.78rem' }}>No custom workflow instances are overdue.</span>
                        </div>
                      ) : (
                        userWorkflowSlaAlerts.map(wf => (
                          <div
                            key={`wf_sla_${wf.id}`}
                            onClick={() => navigateFromRawUrlRef.current?.(wf.url)}
                            style={{
                              padding: '0.75rem 0.85rem',
                              borderRadius: '10px',
                              border: wf.is_breached ? '1px solid rgba(239, 68, 68, 0.35)' : '1px solid var(--border-light)',
                              backgroundColor: 'var(--bg-primary)',
                              display: 'flex',
                              flexDirection: 'column',
                              gap: '0.35rem',
                              cursor: 'pointer',
                              boxShadow: '0 1px 3px rgba(0,0,0,0.05)'
                            }}
                          >
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem' }}>
                              <span style={{ fontSize: '0.74rem', fontWeight: 800, color: wf.is_breached ? '#ef4444' : '#d97706' }}>
                                {wf.is_breached ? '🚨 WORKFLOW OVERDUE' : '⏳ WORKFLOW DUE SOON'}
                              </span>
                              <span style={{ fontSize: '0.68rem', fontWeight: 700, padding: '0.12rem 0.45rem', borderRadius: '6px', backgroundColor: 'var(--th-bg)', color: 'var(--text-secondary)' }}>
                                {wf.instance_code}
                              </span>
                            </div>
                            <div style={{ fontWeight: 700, fontSize: '0.86rem', color: 'var(--text-primary)' }}>
                              {wf.stage_name}
                            </div>
                            <div style={{ fontSize: '0.76rem', color: 'var(--text-secondary)' }}>
                              {wf.subtitle}
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  )}

                  {/* TAB CONTENT: NOTICES */}
                  {notifMainTab === 'notices' && (
                    <div style={{ flex: 1, overflowY: 'auto', padding: '0.6rem', display: 'flex', flexDirection: 'column', gap: '0.5rem', minHeight: '180px' }}>
                      {userBroadcastAlerts.length === 0 ? (
                        <div style={{ padding: '2.5rem 1rem', color: 'var(--text-secondary)', textAlign: 'center', fontSize: '0.85rem', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.5rem' }}>
                          <Bell size={28} style={{ opacity: 0.4, color: '#3b82f6' }} />
                          <span style={{ fontWeight: 600, color: 'var(--text-primary)' }}>No Active Notices!</span>
                          <span style={{ fontSize: '0.78rem' }}>No company-wide circulars published recently.</span>
                        </div>
                      ) : (
                        userBroadcastAlerts.map(notice => (
                          <div
                            key={notice.id}
                            style={{
                              padding: '0.75rem 0.85rem',
                              borderRadius: '10px',
                              border: '1px solid var(--border-light)',
                              backgroundColor: 'var(--bg-primary)',
                              display: 'flex',
                              flexDirection: 'column',
                              gap: '0.35rem',
                              boxShadow: '0 1px 3px rgba(0,0,0,0.05)'
                            }}
                          >
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem' }}>
                              <span style={{ fontSize: '0.72rem', fontWeight: 800, color: notice.priority === 'critical' ? '#ef4444' : '#3b82f6', textTransform: 'uppercase' }}>
                                📢 {notice.type || 'Notice'}
                              </span>
                              <span style={{ fontSize: '0.68rem', color: 'var(--text-secondary)' }}>
                                {notice.created_at ? new Date(notice.created_at).toLocaleDateString('en-IN') : ''}
                              </span>
                            </div>
                            <div style={{ fontWeight: 700, fontSize: '0.88rem', color: 'var(--text-primary)' }}>
                              {notice.title}
                            </div>
                            <div style={{ fontSize: '0.76rem', color: 'var(--text-secondary)', lineHeight: 1.4 }}>
                              {notice.message ? (notice.message.length > 140 ? notice.message.substring(0, 140) + '...' : notice.message) : ''}
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  )}

                  {/* TAB CONTENT: ALL (COMBINED VIEW) */}
                  {notifMainTab === 'all' && (
                    <div style={{ flex: 1, overflowY: 'auto', padding: '0.6rem', display: 'flex', flexDirection: 'column', gap: '0.75rem', minHeight: '180px' }}>
                      {/* Section 1: Checklists Due */}
                      {userChecklistSlots.length > 0 && (
                        <div>
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.35rem', padding: '0 0.2rem' }}>
                            <span style={{ fontSize: '0.78rem', fontWeight: 800, color: '#3b82f6', textTransform: 'uppercase', letterSpacing: '0.03em' }}>
                              📋 Checklists Due ({userChecklistSlots.length})
                            </span>
                            <button
                              type="button"
                              onClick={() => { setChecklistSubTab('my_checklists'); handleTabChange('checklist'); setShowNotifications(false); }}
                              style={{ background: 'none', border: 'none', color: 'var(--accent-color)', fontSize: '0.74rem', fontWeight: 700, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '0.2rem' }}
                            >
                              <span>Go to Checklist</span>
                              <ChevronRight size={13} />
                            </button>
                          </div>
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
                            {userChecklistSlots.slice(0, 3).map((slot, idx) => (
                              <div
                                key={`all_chk_${idx}`}
                                onClick={() => handleNavigateToChecklistSlot(slot)}
                                style={{
                                  padding: '0.5rem 0.75rem',
                                  borderRadius: '8px',
                                  backgroundColor: 'var(--bg-primary)',
                                  border: '1px solid var(--border-light)',
                                  cursor: 'pointer',
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'space-between'
                                }}
                              >
                                <span style={{ fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-primary)' }}>
                                  {slot.baseTitle} ({slot.slotLabel})
                                </span>
                                <span style={{ fontSize: '0.72rem', fontWeight: 700, color: slot.isDelayed ? '#ef4444' : '#3b82f6' }}>
                                  {slot.dueTime}
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      {/* Section 2: Delegated Tasks */}
                      {userDelegationTasks.length > 0 && (
                        <div>
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.35rem', padding: '0 0.2rem' }}>
                            <span style={{ fontSize: '0.78rem', fontWeight: 800, color: '#10b981', textTransform: 'uppercase', letterSpacing: '0.03em' }}>
                              🎯 Delegated Tasks ({userDelegationTasks.length})
                            </span>
                            <button
                              type="button"
                              onClick={() => { setDelegationSubTab('to_me'); handleTabChange('delegation'); setShowNotifications(false); }}
                              style={{ background: 'none', border: 'none', color: 'var(--accent-color)', fontSize: '0.74rem', fontWeight: 700, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '0.2rem' }}
                            >
                              <span>Go to Delegation</span>
                              <ChevronRight size={13} />
                            </button>
                          </div>
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
                            {userDelegationTasks.slice(0, 3).map(task => (
                              <div
                                key={`all_del_${task.id}`}
                                onClick={() => handleNavigateToDelegationTask(task)}
                                style={{
                                  padding: '0.5rem 0.75rem',
                                  borderRadius: '8px',
                                  backgroundColor: 'var(--bg-primary)',
                                  border: '1px solid var(--border-light)',
                                  cursor: 'pointer',
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'space-between'
                                }}
                              >
                                <div style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                  <span style={{ fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-primary)' }}>
                                    {task.title}
                                  </span>
                                  <span style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', marginLeft: '0.4rem' }}>
                                    by {task.delegated_by_name}
                                  </span>
                                </div>
                                <span style={{ fontSize: '0.7rem', fontWeight: 700, padding: '0.1rem 0.35rem', borderRadius: '4px', backgroundColor: 'var(--th-bg)' }}>
                                  {task.priority}
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      {/* Section 3: Follow-up Leads */}
                      <div>
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.35rem', padding: '0 0.2rem' }}>
                          <span style={{ fontSize: '0.78rem', fontWeight: 800, color: '#f59e0b', textTransform: 'uppercase', letterSpacing: '0.03em' }}>
                            📞 Lead Follow-ups ({dueFollowUps.length})
                          </span>
                          <button
                            type="button"
                            onClick={() => setNotifMainTab('leads')}
                            style={{ background: 'none', border: 'none', color: 'var(--accent-color)', fontSize: '0.74rem', fontWeight: 700, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '0.2rem' }}
                          >
                            <span>View Filter Grid</span>
                            <ChevronRight size={13} />
                          </button>
                        </div>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
                          {dueFollowUps.slice(0, 5).map(lead => (
                            <div
                              key={`all_lead_${lead.id}`}
                              onClick={() => handleNavigateToLead(lead)}
                              style={{
                                padding: '0.5rem 0.75rem',
                                borderRadius: '8px',
                                backgroundColor: 'var(--bg-primary)',
                                border: '1px solid var(--border-light)',
                                cursor: 'pointer',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'space-between'
                              }}
                            >
                              <div style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                <span style={{ fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-primary)' }}>
                                  {lead.company || lead.name}
                                </span>
                                {lead.phone && (
                                  <span style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', marginLeft: '0.4rem' }}>
                                    {lead.phone}
                                  </span>
                                )}
                              </div>
                              <span style={{ fontSize: '0.7rem', color: 'var(--text-secondary)' }}>
                                {lead.follow_up_date ? new Date(lead.follow_up_date).toLocaleDateString('en-IN') : ''}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>

                      {/* Section 4: Recruiter Due */}
                      {userRecruiterAlerts.length > 0 && (
                        <div>
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.35rem', padding: '0 0.2rem' }}>
                            <span style={{ fontSize: '0.78rem', fontWeight: 800, color: '#8b5cf6', textTransform: 'uppercase', letterSpacing: '0.03em' }}>
                              👥 Recruiter Interviews & Joining ({userRecruiterAlerts.length})
                            </span>
                            <button
                              type="button"
                              onClick={() => { setActiveTab('recruiter'); setShowNotifications(false); }}
                              style={{ background: 'none', border: 'none', color: 'var(--accent-color)', fontSize: '0.74rem', fontWeight: 700, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '0.2rem' }}
                            >
                              <span>Go to Recruiter</span>
                              <ChevronRight size={13} />
                            </button>
                          </div>
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
                            {userRecruiterAlerts.slice(0, 3).map(item => (
                              <div
                                key={`all_rec_${item.id}`}
                                onClick={() => {
                                  const url = item.url || buildNotificationUrl('/recruiter', {
                                    stage: item.current_stage || 'S02',
                                    ...(item.position_id ? { positionId: item.position_id } : { candidateId: item.id }),
                                    q: item.candidate_code || item.name || ''
                                  });
                                  navigateFromRawUrlRef.current?.(url);
                                }}
                                style={{
                                  padding: '0.5rem 0.75rem',
                                  borderRadius: '8px',
                                  backgroundColor: 'var(--bg-primary)',
                                  border: item.type === 'sla_breached' ? '1px solid rgba(239, 68, 68, 0.3)' : '1px solid var(--border-light)',
                                  cursor: 'pointer',
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'space-between'
                                }}
                              >
                                <div style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                  <span style={{ fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-primary)' }}>
                                    {item.name}
                                  </span>
                                  <span style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', marginLeft: '0.4rem' }}>
                                    ({item.position_title})
                                  </span>
                                </div>
                                <span style={{
                                  fontSize: '0.7rem',
                                  fontWeight: 700,
                                  padding: '0.1rem 0.35rem',
                                  borderRadius: '4px',
                                  backgroundColor: item.type === 'joining'
                                    ? 'rgba(16, 185, 129, 0.15)'
                                    : item.type === 'sla_breached'
                                      ? 'rgba(239, 68, 68, 0.15)'
                                      : item.type === 'sla_warning'
                                        ? 'rgba(245, 158, 11, 0.15)'
                                        : 'rgba(59, 130, 246, 0.15)',
                                  color: item.type === 'joining'
                                    ? '#10b981'
                                    : item.type === 'sla_breached'
                                      ? '#ef4444'
                                      : item.type === 'sla_warning'
                                        ? '#d97706'
                                        : '#3b82f6'
                                }}>
                                  {item.type === 'joining'
                                    ? 'Joining'
                                    : item.type === 'sla_breached'
                                      ? `${item.current_stage || ''} SLA`
                                      : item.type === 'sla_warning'
                                        ? `${item.current_stage || ''} Due`
                                        : 'Interview'}
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      {/* Section 5: Complaints Action */}
                      {userComplaintAlerts.length > 0 && (
                        <div>
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.35rem', padding: '0 0.2rem' }}>
                            <span style={{ fontSize: '0.78rem', fontWeight: 800, color: '#ef4444', textTransform: 'uppercase', letterSpacing: '0.03em' }}>
                              🛠️ Complaint Alerts ({userComplaintAlerts.length})
                            </span>
                            <button
                              type="button"
                              onClick={() => { setActiveTab('channel_ops'); setChannelOpsSubTab('complaints'); setShowNotifications(false); }}
                              style={{ background: 'none', border: 'none', color: 'var(--accent-color)', fontSize: '0.74rem', fontWeight: 700, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '0.2rem' }}
                            >
                              <span>Go to Complaints</span>
                              <ChevronRight size={13} />
                            </button>
                          </div>
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
                            {userComplaintAlerts.slice(0, 3).map(ticket => (
                              <div
                                key={`all_cmp_${ticket.id}`}
                                onClick={() => {
                                  const url = buildNotificationUrl('/channel_ops', {
                                    tab: 'complaints',
                                    stage: ticket.stage_id || 'C01',
                                    complaintId: ticket.id,
                                    ticket: ticket.ticket_number || '',
                                    filter: ticket.is_breached ? 'sla_breached' : 'open'
                                  });
                                  navigateFromRawUrlRef.current?.(url);
                                }}
                                style={{
                                  padding: '0.5rem 0.75rem',
                                  borderRadius: '8px',
                                  backgroundColor: 'var(--bg-primary)',
                                  border: ticket.is_breached ? '1px solid rgba(239, 68, 68, 0.3)' : '1px solid var(--border-light)',
                                  cursor: 'pointer',
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'space-between'
                                }}
                              >
                                <div style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                  <span style={{ fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-primary)' }}>
                                    #{ticket.ticket_number} - {ticket.party_name}
                                  </span>
                                  <span style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', marginLeft: '0.4rem' }}>
                                    ({ticket.category})
                                  </span>
                                </div>
                                <span style={{ fontSize: '0.68rem', fontWeight: 700, color: ticket.is_breached ? '#ef4444' : '#3b82f6' }}>
                                  {ticket.is_breached ? 'SLA Breached' : 'Open'}
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      {/* Section 6: Task Planner Due */}
                      {userTaskPlannerAlerts.length > 0 && (
                        <div>
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.35rem', padding: '0 0.2rem' }}>
                            <span style={{ fontSize: '0.78rem', fontWeight: 800, color: '#6366f1', textTransform: 'uppercase', letterSpacing: '0.03em' }}>
                              🗓️ Task Planner Due ({userTaskPlannerAlerts.length})
                            </span>
                            <button
                              type="button"
                              onClick={() => { setActiveTab('task_planner'); setShowNotifications(false); }}
                              style={{ background: 'none', border: 'none', color: 'var(--accent-color)', fontSize: '0.74rem', fontWeight: 700, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '0.2rem' }}
                            >
                              <span>Go to Planner</span>
                              <ChevronRight size={13} />
                            </button>
                          </div>
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
                            {userTaskPlannerAlerts.slice(0, 3).map(tp => (
                              <div
                                key={`all_tp_${tp.id}`}
                                onClick={() => {
                                  const url = buildNotificationUrl('/task_planner', {
                                    tab: 'day',
                                    date: tp.planned_date || '',
                                    itemId: tp.id,
                                    q: tp.title || '',
                                    filter: tp.is_overdue ? 'overdue' : 'pending'
                                  });
                                  navigateFromRawUrlRef.current?.(url);
                                }}
                                style={{
                                  padding: '0.5rem 0.75rem',
                                  borderRadius: '8px',
                                  backgroundColor: 'var(--bg-primary)',
                                  border: tp.is_overdue ? '1px solid rgba(239, 68, 68, 0.3)' : '1px solid var(--border-light)',
                                  cursor: 'pointer',
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'space-between'
                                }}
                              >
                                <div style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                  <span style={{ fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-primary)' }}>
                                    {tp.title}
                                  </span>
                                  <span style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', marginLeft: '0.4rem' }}>
                                    {tp.planned_date}{tp.time_slot_start ? ` • ${tp.time_slot_start}` : ''}
                                  </span>
                                </div>
                                <span style={{ fontSize: '0.68rem', fontWeight: 700, color: tp.is_overdue ? '#ef4444' : '#6366f1' }}>
                                  {tp.is_overdue ? 'Overdue' : tp.status}
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      {/* Section 7: Order Desk Calling */}
                      {userOrderDeskAlerts.length > 0 && (
                        <div>
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.35rem', padding: '0 0.2rem' }}>
                            <span style={{ fontSize: '0.78rem', fontWeight: 800, color: '#059669', textTransform: 'uppercase', letterSpacing: '0.03em' }}>
                              📦 Order Desk Calling ({userOrderDeskAlerts.length})
                            </span>
                            <button
                              type="button"
                              onClick={() => { setActiveTab('channel_ops'); setChannelOpsSubTab('order_followup'); setShowNotifications(false); }}
                              style={{ background: 'none', border: 'none', color: 'var(--accent-color)', fontSize: '0.74rem', fontWeight: 700, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '0.2rem' }}
                            >
                              <span>Go to Order Desk</span>
                              <ChevronRight size={13} />
                            </button>
                          </div>
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
                            {userOrderDeskAlerts.slice(0, 3).map(ord => (
                              <div
                                key={`all_ord_${ord.id}`}
                                onClick={() => {
                                  const url = buildNotificationUrl('/channel_ops', {
                                    tab: 'order_followup',
                                    partyId: ord.party_id || '',
                                    q: ord.party_name || '',
                                    filter: 'due_today'
                                  });
                                  navigateFromRawUrlRef.current?.(url);
                                }}
                                style={{
                                  padding: '0.5rem 0.75rem',
                                  borderRadius: '8px',
                                  backgroundColor: 'var(--bg-primary)',
                                  border: ord.is_overdue ? '1px solid rgba(245, 158, 11, 0.3)' : '1px solid var(--border-light)',
                                  cursor: 'pointer',
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'space-between'
                                }}
                              >
                                <div style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                  <span style={{ fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-primary)' }}>
                                    {ord.party_name}
                                  </span>
                                  {ord.party_mobile && (
                                    <span style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', marginLeft: '0.4rem' }}>
                                      {ord.party_mobile}
                                    </span>
                                  )}
                                </div>
                                <span style={{ fontSize: '0.68rem', fontWeight: 700, color: ord.is_overdue ? '#d97706' : '#059669' }}>
                                  {ord.frequency_type}
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      {/* Section 8: Attendance HOD Approvals */}
                      {userAttendanceApprovals.length > 0 && (
                        <div>
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.35rem', padding: '0 0.2rem' }}>
                            <span style={{ fontSize: '0.78rem', fontWeight: 800, color: '#7c3aed', textTransform: 'uppercase', letterSpacing: '0.03em' }}>
                              ⏱️ Attendance Approvals ({userAttendanceApprovals.length})
                            </span>
                            <button
                              type="button"
                              onClick={() => navigateFromRawUrlRef.current?.('/attendance?tab=approvals')}
                              style={{ background: 'none', border: 'none', color: 'var(--accent-color)', fontSize: '0.74rem', fontWeight: 700, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '0.2rem' }}
                            >
                              <span>Review</span>
                              <ChevronRight size={13} />
                            </button>
                          </div>
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
                            {userAttendanceApprovals.slice(0, 3).map(apr => (
                              <div
                                key={`all_apr_${apr.id}`}
                                onClick={() => navigateFromRawUrlRef.current?.(apr.url)}
                                style={{
                                  padding: '0.5rem 0.75rem',
                                  borderRadius: '8px',
                                  backgroundColor: 'var(--bg-primary)',
                                  border: '1px solid var(--border-light)',
                                  cursor: 'pointer',
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'space-between'
                                }}
                              >
                                <div style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                  <span style={{ fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-primary)' }}>
                                    {apr.emp_name}
                                  </span>
                                  <span style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', marginLeft: '0.4rem' }}>
                                    {apr.subtitle}
                                  </span>
                                </div>
                                <span style={{ fontSize: '0.68rem', fontWeight: 700, color: apr.type === 'leave' ? '#7c3aed' : '#d97706' }}>
                                  {apr.type === 'leave' ? 'Leave' : 'Punch'}
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      {/* Section 9: Order Pipeline SLA */}
                      {userOrderPipelineAlerts.length > 0 && (
                        <div>
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.35rem', padding: '0 0.2rem' }}>
                            <span style={{ fontSize: '0.78rem', fontWeight: 800, color: '#ef4444', textTransform: 'uppercase', letterSpacing: '0.03em' }}>
                              🚚 Order Pipeline SLA ({userOrderPipelineAlerts.length})
                            </span>
                            <button
                              type="button"
                              onClick={() => navigateFromRawUrlRef.current?.('/channel_ops?tab=order_pipeline')}
                              style={{ background: 'none', border: 'none', color: 'var(--accent-color)', fontSize: '0.74rem', fontWeight: 700, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '0.2rem' }}
                            >
                              <span>Go to Pipeline</span>
                              <ChevronRight size={13} />
                            </button>
                          </div>
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
                            {userOrderPipelineAlerts.slice(0, 3).map(ord => (
                              <div
                                key={`all_ord_sla_${ord.id}`}
                                onClick={() => navigateFromRawUrlRef.current?.(ord.url)}
                                style={{
                                  padding: '0.5rem 0.75rem',
                                  borderRadius: '8px',
                                  backgroundColor: 'var(--bg-primary)',
                                  border: ord.is_breached ? '1px solid rgba(239, 68, 68, 0.3)' : '1px solid var(--border-light)',
                                  cursor: 'pointer',
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'space-between'
                                }}
                              >
                                <div style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                  <span style={{ fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-primary)' }}>
                                    #{ord.order_number}
                                  </span>
                                  <span style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', marginLeft: '0.4rem' }}>
                                    {ord.subtitle}
                                  </span>
                                </div>
                                <span style={{ fontSize: '0.68rem', fontWeight: 700, color: ord.is_breached ? '#ef4444' : '#d97706' }}>
                                  {ord.is_breached ? 'Breached' : 'Due Soon'}
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      {/* Section 10: Custom Workflows SLA */}
                      {userWorkflowSlaAlerts.length > 0 && (
                        <div>
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.35rem', padding: '0 0.2rem' }}>
                            <span style={{ fontSize: '0.78rem', fontWeight: 800, color: '#0284c7', textTransform: 'uppercase', letterSpacing: '0.03em' }}>
                              ⚙️ Workflow SLA ({userWorkflowSlaAlerts.length})
                            </span>
                            <button
                              type="button"
                              onClick={() => navigateFromRawUrlRef.current?.('/workplace?tab=tracker')}
                              style={{ background: 'none', border: 'none', color: 'var(--accent-color)', fontSize: '0.74rem', fontWeight: 700, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '0.2rem' }}
                            >
                              <span>Go to Tracker</span>
                              <ChevronRight size={13} />
                            </button>
                          </div>
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
                            {userWorkflowSlaAlerts.slice(0, 3).map(wf => (
                              <div
                                key={`all_wf_${wf.id}`}
                                onClick={() => navigateFromRawUrlRef.current?.(wf.url)}
                                style={{
                                  padding: '0.5rem 0.75rem',
                                  borderRadius: '8px',
                                  backgroundColor: 'var(--bg-primary)',
                                  border: wf.is_breached ? '1px solid rgba(239, 68, 68, 0.3)' : '1px solid var(--border-light)',
                                  cursor: 'pointer',
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'space-between'
                                }}
                              >
                                <div style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                  <span style={{ fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-primary)' }}>
                                    {wf.instance_code}
                                  </span>
                                  <span style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', marginLeft: '0.4rem' }}>
                                    {wf.stage_name}
                                  </span>
                                </div>
                                <span style={{ fontSize: '0.68rem', fontWeight: 700, color: wf.is_breached ? '#ef4444' : '#d97706' }}>
                                  {wf.is_breached ? 'Overdue' : 'Due Soon'}
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      {/* Section 11: Compliance, Contracts & Asset Alerts */}
                      {userComplianceAlerts.length > 0 && (
                        <div>
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.35rem', padding: '0 0.2rem' }}>
                            <span style={{ fontSize: '0.78rem', fontWeight: 800, color: '#0f766e', textTransform: 'uppercase', letterSpacing: '0.03em' }}>
                              🛡️ Compliance &amp; Assets ({userComplianceAlerts.length})
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                setShowNotifications(false);
                                navigateFromRawUrlRef.current?.('/compliance-assets/alerts_calendar');
                              }}
                              style={{ background: 'none', border: 'none', color: 'var(--accent-color)', fontSize: '0.74rem', fontWeight: 700, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '0.2rem' }}
                            >
                              <span>Open Vault</span>
                              <ChevronRight size={13} />
                            </button>
                          </div>
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
                            {userComplianceAlerts.slice(0, 4).map(ca => (
                              <div
                                key={`all_comp_${ca.id}`}
                                onClick={() => {
                                  setShowNotifications(false);
                                  navigateFromRawUrlRef.current?.(ca.url);
                                }}
                                style={{
                                  padding: '0.5rem 0.75rem',
                                  borderRadius: '8px',
                                  backgroundColor: 'var(--bg-primary)',
                                  border: ca.is_overdue ? '1px solid rgba(239, 68, 68, 0.3)' : '1px solid var(--border-light)',
                                  cursor: 'pointer',
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'space-between',
                                  gap: '0.5rem'
                                }}
                              >
                                <div style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                  <span style={{ fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-primary)' }}>
                                    {ca.title}
                                  </span>
                                  <span style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', marginLeft: '0.4rem' }}>
                                    {ca.subtitle}
                                  </span>
                                </div>
                                <span style={{ fontSize: '0.68rem', fontWeight: 700, color: ca.is_overdue ? '#ef4444' : '#d97706', flexShrink: 0 }}>
                                  {ca.badge}
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                </div>
              )}
            </div>

            {/* Global Offline Mode Status & Sync Center Pill */}
            <OfflineSyncCenter onSyncComplete={handleOfflineSyncComplete} />

            {/* Live Session Inactivity Expiry Countdown & Mouse Tracker (Desktop) */}
            {!isThemePreview && (
              <div className="desktop-only">
                <SessionExpiryTracker 
                  userEmail={userEmail} 
                  userName={userName} 
                  userRole={userRole} 
                />
              </div>
            )}

            {/* Theme Switcher Button (Desktop) */}
            <div className="spc-header-theme desktop-only" style={{ position: 'relative' }} ref={themeMenuRef}>
              <button
                type="button"
                onClick={() => setShowThemeMenu(!showThemeMenu)}
                className="header-icon-btn"
                data-open={showThemeMenu ? 'true' : undefined}
                aria-label="Change color theme"
                aria-expanded={showThemeMenu}
                style={{
                  width: '36px',
                  height: '36px',
                  borderRadius: '10px',
                  border: '1px solid var(--border-light)',
                  backgroundColor: showThemeMenu ? 'var(--nav-active-bg)' : 'var(--bg-surface)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                  color: showThemeMenu ? 'var(--accent-color)' : 'var(--text-primary)',
                  transition: 'all 0.18s cubic-bezier(0.16, 1, 0.3, 1)',
                  boxShadow: 'var(--shadow-xs)'
                }}
                title="Change Color Theme"
              >
                <Palette size={17} />
              </button>

              {showThemeMenu && (
                <div style={{
                  position: 'absolute',
                  top: 'calc(100% + 8px)',
                  right: 0,
                  width: '220px',
                  maxWidth: 'calc(100vw - 32px)',
                  backgroundColor: 'color-mix(in srgb, var(--bg-surface) 94%, transparent)',
                  backdropFilter: 'blur(16px)',
                  WebkitBackdropFilter: 'blur(16px)',
                  border: '1px solid var(--border-light)',
                  borderRadius: '12px',
                  boxShadow: 'var(--shadow-xl)',
                  zIndex: 'var(--z-modal, 10000)',
                  overflow: 'hidden'
                }}>
                  <div style={{ padding: '0.75rem 1rem', borderBottom: '1px solid var(--border-light)', fontWeight: '700', backgroundColor: 'var(--bg-primary)', color: 'var(--text-primary)', fontSize: '0.86rem', letterSpacing: '-0.01em' }}>
                    🎨 Color Theme
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', maxHeight: '360px', overflowY: 'auto' }}>
                    {THEMES.map(theme => (
                      <button
                        key={theme.id}
                        data-flat="true"
                        className="theme-menu-item"
                        aria-pressed={currentTheme === theme.id}
                        onClick={() => {
                          applyTheme(theme.id);
                          setShowThemeMenu(false);
                        }}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          padding: '0.65rem 1rem',
                          background: currentTheme === theme.id ? 'var(--nav-active-bg)' : 'transparent',
                          border: 'none',
                          borderBottom: '1px solid var(--border-light)',
                          cursor: 'pointer',
                          textAlign: 'left',
                          fontFamily: 'inherit',
                          fontSize: '0.82rem',
                          color: currentTheme === theme.id ? 'var(--accent-color)' : 'var(--text-primary)',
                          fontWeight: currentTheme === theme.id ? '700' : '500',
                          transition: 'background 0.15s'
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                          <span>{theme.icon}</span>
                          <span>{theme.name}</span>
                        </div>
                        {currentTheme === theme.id && <Check size={15} />}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Unified User Profile Button with Photo & Dropdown */}
            <div style={{ position: 'relative', flexShrink: 0 }} ref={profileMenuRef}>
              <button
                type="button"
                onClick={() => setShowProfileMenu(!showProfileMenu)}
                className="spc-header-profile header-profile-btn"
                data-open={showProfileMenu ? 'true' : undefined}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.45rem',
                  padding: '3px 8px 3px 4px',
                  borderRadius: '10px',
                  border: '1px solid var(--border-light)',
                  backgroundColor: showProfileMenu ? 'var(--nav-active-bg)' : 'var(--bg-surface)',
                  cursor: 'pointer',
                  color: 'var(--text-primary)',
                  transition: 'all 0.18s cubic-bezier(0.16, 1, 0.3, 1)',
                  boxShadow: 'var(--shadow-xs)',
                  minHeight: '36px'
                }}
                title="User Profile"
              >
                {/* Avatar / Photo with Online Presence Indicator */}
                <div style={{ position: 'relative', width: '28px', height: '28px', flexShrink: 0 }}>
                  <div style={{
                    width: '28px',
                    height: '28px',
                    borderRadius: '8px',
                    backgroundColor: 'var(--accent-color)',
                    color: 'white',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontWeight: 'bold',
                    fontSize: '0.85rem',
                    overflow: 'hidden',
                    flexShrink: 0,
                    boxShadow: '0 1px 3px rgba(0,0,0,0.1)'
                  }}>
                    {userAvatar ? (
                      <img src={userAvatar} alt="Profile" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                    ) : (
                      userName ? userName.charAt(0).toUpperCase() : 'U'
                    )}
                  </div>
                  <span style={{
                    position: 'absolute',
                    bottom: '-1px',
                    right: '-1px',
                    width: '7px',
                    height: '7px',
                    borderRadius: '50%',
                    backgroundColor: '#10b981',
                    border: '1.5px solid var(--bg-surface)'
                  }} />
                </div>

                {/* User Details (Desktop) */}
                <div className="desktop-only" style={{ display: 'flex', flexDirection: 'column', textAlign: 'left', margin: '0 0.15rem' }}>
                  <span style={{ fontSize: '0.82rem', fontWeight: 700, color: 'var(--text-primary)', lineHeight: 1.15 }}>{userName || 'User'}</span>
                  <span style={{ fontSize: '0.66rem', color: isMasterAdmin ? '#d97706' : 'var(--text-secondary)', textTransform: 'capitalize', fontWeight: isMasterAdmin ? 700 : 500 }}>
                    {isMasterAdmin ? '👑 Master Admin' : userRole}
                  </span>
                </div>
                <ChevronDown size={13} className="desktop-only" style={{ color: 'var(--text-secondary)', marginLeft: '1px' }} />
              </button>
              
              {/* Profile Dropdown Menu */}
              {showProfileMenu && (
                <div style={{
                  position: 'absolute',
                  top: 'calc(100% + 8px)',
                  right: 0,
                  width: '280px',
                  maxWidth: 'calc(100vw - 20px)',
                  backgroundColor: 'color-mix(in srgb, var(--bg-surface) 94%, transparent)',
                  backdropFilter: 'blur(16px)',
                  WebkitBackdropFilter: 'blur(16px)',
                  border: '1px solid var(--border-light)',
                  borderRadius: '14px',
                  boxShadow: 'var(--shadow-xl)',
                  zIndex: 'var(--z-modal, 10000)',
                  overflow: 'hidden'
                }}>
                  {/* Avatar Upload Card */}
                  <div style={{ padding: '1.25rem 1rem', borderBottom: '1px solid var(--border-light)', backgroundColor: 'var(--bg-primary)', display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center' }}>
                    <div style={{ position: 'relative', width: '64px', height: '64px', marginBottom: '0.75rem' }}>
                      <div style={{
                        width: '100%',
                        height: '100%',
                        borderRadius: '50%',
                        backgroundColor: 'var(--accent-color)',
                        color: '#ffffff',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        fontSize: '1.5rem',
                        fontWeight: 'bold',
                        overflow: 'hidden',
                        boxShadow: '0 4px 10px rgba(0,0,0,0.15)',
                        border: '3px solid var(--bg-surface)',
                        position: 'relative'
                      }}>
                        {userAvatar ? (
                          <img src={userAvatar} alt="Profile" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                        ) : (
                          userName ? userName.charAt(0).toUpperCase() : 'U'
                        )}
                        {isUploadingAvatar && (
                          <div style={{
                            position: 'absolute',
                            inset: 0,
                            backgroundColor: 'rgba(0,0,0,0.55)',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center'
                          }}>
                            <Loader2 size={24} className="animate-spin" style={{ color: '#ffffff' }} />
                          </div>
                        )}
                      </div>

                      {/* Camera Button */}
                      {canChangePhoto && <button
                        type="button"
                        disabled={isUploadingAvatar}
                        onClick={() => avatarInputRef.current?.click()}
                        style={{
                          position: 'absolute',
                          bottom: '-2px',
                          right: '-2px',
                          width: '24px',
                          height: '24px',
                          borderRadius: '50%',
                          backgroundColor: 'var(--accent-color)',
                          color: '#ffffff',
                          border: '2px solid var(--bg-surface)',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          cursor: isUploadingAvatar ? 'not-allowed' : 'pointer',
                          boxShadow: '0 2px 4px rgba(0,0,0,0.2)',
                          opacity: isUploadingAvatar ? 0.7 : 1
                        }}
                        title="Upload Photo"
                      >
                        {isUploadingAvatar ? <Loader2 size={12} className="animate-spin" /> : <Camera size={13} />}
                      </button>}
                      <input 
                        type="file" 
                        ref={avatarInputRef} 
                        onChange={handleAvatarUpload} 
                        accept="image/*" 
                        disabled={!canChangePhoto || isUploadingAvatar}
                        style={{ display: 'none' }} 
                      />
                    </div>

                    <div style={{ fontWeight: 700, fontSize: '0.98rem', color: 'var(--text-primary)', marginBottom: '0.15rem' }}>{userName || 'User Profile'}</div>
                    <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', wordBreak: 'break-all' }}>{userEmail || 'employee@supujacreations.com'}</div>
                    
                    {!canChangePhoto && <p role="status" style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', margin: '0.6rem 0 0' }}>
                      {isImpersonating ? 'Photo changes are disabled in View As.' : profilePhoto?.identity === photoIdentity && profilePhoto.shared
                        ? 'Your administrator manages this shared profile photo.'
                        : profilePhoto?.identity === photoIdentity && !profilePhoto.ready
                          ? 'Profile photos are temporarily unavailable. Please contact your administrator.'
                          : profilePhoto?.identity === photoIdentity && profilePhoto.ready
                            ? 'Photo changes are unavailable for this account.'
                          : 'Loading profile photo settings…'}
                    </p>}
                    {canChangePhoto && <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', marginTop: '0.6rem' }}>
                      <button
                        type="button"
                        disabled={isUploadingAvatar}
                        onClick={() => avatarInputRef.current?.click()}
                        style={{
                          background: 'var(--bg-surface)',
                          border: '1px solid var(--border-light)',
                          borderRadius: '6px',
                          padding: '0.35rem 0.75rem',
                          fontSize: '0.75rem',
                          fontWeight: 600,
                          color: 'var(--accent-color)',
                          cursor: isUploadingAvatar ? 'not-allowed' : 'pointer',
                          display: 'flex',
                          alignItems: 'center',
                          gap: '0.35rem',
                          opacity: isUploadingAvatar ? 0.7 : 1
                        }}
                      >
                        {isUploadingAvatar ? <Loader2 size={12} className="animate-spin" /> : <Upload size={12} />} 
                        {isUploadingAvatar ? 'Uploading...' : (userAvatar ? 'Change Photo' : 'Upload Photo')}
                      </button>
                      {profilePhoto.personalAvatarUrl && (
                        <button
                          type="button"
                          disabled={isUploadingAvatar}
                          onClick={handleRemoveAvatar}
                          style={{
                            background: 'var(--bg-surface)',
                            border: '1px solid rgba(239, 68, 68, 0.25)',
                            borderRadius: '6px',
                            padding: '0.35rem 0.6rem',
                            fontSize: '0.75rem',
                            fontWeight: 600,
                            color: '#ef4444',
                            cursor: isUploadingAvatar ? 'not-allowed' : 'pointer',
                            display: 'flex',
                            alignItems: 'center',
                            gap: '0.3rem'
                          }}
                          title="Remove Photo"
                        >
                          <Trash2 size={12} /> Remove
                        </button>
                      )}
                    </div>}
                  </div>

                  {/* Profile Details */}
                  <div style={{ padding: '0.5rem 0' }}>
                    <div style={{ padding: '0.5rem 1rem', display: 'flex', justifyContent: 'space-between', fontSize: '0.82rem' }}>
                      <span style={{ color: 'var(--text-secondary)' }}>Role</span>
                      <span style={{ fontWeight: 700, color: isMasterAdmin ? '#854d0e' : 'var(--text-primary)', textTransform: 'capitalize' }}>
                        {isMasterAdmin ? '👑 Master Admin' : userRole}
                      </span>
                    </div>
                    {userCompany && (
                      <div style={{ padding: '0.5rem 1rem', display: 'flex', justifyContent: 'space-between', fontSize: '0.82rem' }}>
                        <span style={{ color: 'var(--text-secondary)' }}>Company</span>
                        <span style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{userCompany}</span>
                      </div>
                    )}

                    {/* Mobile Quick Theme Switcher */}
                    <div className="mobile-only" style={{ padding: '0.5rem 1rem', display: 'flex', flexDirection: 'column', gap: '0.4rem', borderTop: '1px solid var(--border-light)' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.82rem' }}>
                        <span style={{ color: 'var(--text-secondary)' }}>Theme</span>
                        <select
                          className="spc-header-mobile-theme"
                          aria-label="Color theme"
                          value={currentTheme}
                          onChange={(e) => applyTheme(e.target.value)}
                          style={{ padding: '0.3rem 0.5rem', borderRadius: '6px', border: '1px solid var(--border-light)', background: 'var(--bg-surface)', color: 'var(--text-primary)', fontSize: '0.8rem', outline: 'none' }}
                        >
                          {THEMES.map(t => (
                            <option key={t.id} value={t.id}>{t.icon} {t.name}</option>
                          ))}
                        </select>
                      </div>
                    </div>

                    <div style={{ borderTop: '1px solid var(--border-light)', marginTop: '0.5rem', paddingTop: '0.25rem' }}>
                      <button
                        type="button"
                        data-flat="true"
                        className="profile-menu-item"
                        onClick={() => {
                          setShowProfileMenu(false);
                          setShowNotificationPreferencesModal(true);
                        }}
                        style={{
                          width: '100%',
                          display: 'flex',
                          alignItems: 'center',
                          gap: '0.5rem',
                          padding: '0.65rem 1rem',
                          background: 'transparent',
                          border: 'none',
                          cursor: 'pointer',
                          color: 'var(--text-primary)',
                          fontSize: '0.84rem',
                          fontWeight: 600,
                          textAlign: 'left',
                          transition: 'background 0.15s'
                        }}
                      >
                        <Bell size={16} style={{ color: 'var(--accent-color)' }} /> Notification Preferences
                      </button>
                      <button 
                        data-flat="true"
                        className="profile-menu-item profile-menu-item-danger"
                        onClick={handleLogout}
                        style={{ width: '100%', display: 'flex', alignItems: 'center', gap: '0.5rem', padding: '0.75rem 1rem', background: 'transparent', border: 'none', cursor: 'pointer', color: '#ef4444', fontSize: '0.85rem', fontWeight: 600, textAlign: 'left', transition: 'background 0.15s' }}
                      >
                        <LogOut size={16} /> Logout
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Global Floating Field Visit in Progress Banner */}
        {activeFieldVisit && activeTab !== 'field_force' && (
          <div style={{
            background: 'linear-gradient(90deg, #1e3a8a 0%, #2563eb 100%)',
            color: '#ffffff',
            padding: '8px 20px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            fontSize: '0.825rem',
            boxShadow: '0 2px 6px rgba(37,99,235,0.25)',
            zIndex: 45,
            flexShrink: 0
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <span style={{ fontSize: '1rem' }}>⏱️</span>
              <span>
                <strong>Field Visit in Progress:</strong> {activeFieldVisit.partyName} (<strong>{activeFieldVisitMins} mins</strong> elapsed) • {activeFieldVisit.connectivityMode?.replace('_', ' ')}
              </span>
            </div>
            <button
              type="button"
              onClick={() => {
                handleTabChange('field_force');
                setFieldForceSubTab('mobile_dashboard');
              }}
              style={{
                backgroundColor: '#ffffff',
                color: '#1d4ed8',
                border: 'none',
                padding: '4px 14px',
                borderRadius: '6px',
                fontWeight: 700,
                fontSize: '0.78rem',
                cursor: 'pointer',
                boxShadow: '0 1px 3px rgba(0,0,0,0.15)'
              }}
            >
              Return to Active Visit →
            </button>
          </div>
        )}

        {/* Page Content */}
        <div 
          className="page-content" 
          data-crm-theme-content={activeTab === 'field_force' && fieldForceSubTab === 'live_radar' ? undefined : true}
          data-spc-home={activeTab === 'home' ? 'true' : undefined}
          data-task-planner-active={activeTab === 'task_planner' ? true : undefined}
          style={{ 
            padding: activeTab === 'ai' ? '0' : 'var(--content-padding, 0.5rem)', 
            display: 'flex', 
            flexDirection: 'column', 
            flex: 1,
            minHeight: 0,
            height: '100%',
            overflow: 'hidden'
          }}
        >
          
        <div 
          style={{ 
            flex: 1, 
            minHeight: 0, 
            overflowY: (activeTab === 'ai' || activeTab === 'leads') ? 'hidden' : 'auto', 
            overflowX: 'hidden', 
            display: 'flex', 
            flexDirection: 'column',
            height: '100%'
          }}
        >
          {(!canRead && activeTab === 'leads') ? (
            <div className="card" style={{ padding: '3rem', textAlign: 'center' }}>
              <h2 style={{ color: 'var(--text-secondary)' }}>You do not have permission to view leads.</h2>
            </div>
          ) : !isMounted ? (
            <WorkspaceSkeleton variant={activeTab === 'leads' ? 'table' : 'default'} />
          ) : !isCurrentTabAllowedOffline ? (
            <OfflineBlockScreen 
              moduleName={MODULE_DISPLAY_NAMES[activeTab] || 'This Module'} 
              onRetry={() => {
                if (typeof navigator !== 'undefined') {
                  setIsOnline(navigator.onLine);
                }
              }}
            />
          ) : (
            <React.Suspense fallback={<WorkspaceSkeleton variant={activeTab === 'leads' ? 'table' : 'default'} />}>
              {/* Home Workspace */}
              <KeepAliveTab 
                isActive={activeTab === 'home'} 
                isVisited={visitedTabs.has('home') || activeTab === 'home'}
              >
                <ErrorBoundary>
                  <WorkspaceHome
                    userName={userName}
                    userRole={userRole}
                    userId={userId}
                    userEmail={userEmail}
                    teamMembers={teamMembers}
                    moduleAccess={moduleAccess}
                    tenantId={effectiveTenantId}
                    tenantEntitlements={effectiveTenantEntitlements}
                    userCompany={userCompany}
                    onNavigate={(tab, subTab, stage) => {
                      if (tab === 'leads') {
                        handleTabChange('leads');
                        const target = stage || subTab;
                        if (target === 'lead_dashboard') {
                          handleStageChange('lead_dashboard', 'overview');
                        } else if (target === 'hourly_work') {
                          handleStageChange('hourly_work', 'hourly');
                        } else if (target && target !== 'all_leads' && target !== 'All Leads') {
                          handleStageChange(target);
                        } else {
                          handleStageChange(null);
                        }
                      } else if ((tab === 'channel_ops' || tab === 'channel-operations') && subTab === 'order_pipeline') {
                        if (stage) {
                          handlePipelineStageSelect(String(stage).toUpperCase());
                        } else {
                          handlePipelineStageSelect('ALL');
                        }
                      } else if ((tab === 'channel_ops' || tab === 'channel-operations') && subTab === 'complaints') {
                        if (stage) {
                          handleComplaintStageSelect(String(stage).toUpperCase());
                        } else {
                          handleComplaintStageSelect('ALL');
                        }
                      } else if (tab === 'channel_ops' || tab === 'channel-operations') {
                        if (subTab) {
                          handleChannelOpsSubTabChange(subTab);
                        } else {
                          handleTabChange('channel_ops');
                        }
                      } else if (tab === 'recruiter') {
                        setRecruiterFilterStage(stage || subTab || 'dashboard');
                        handleTabChange('recruiter');
                      } else if (tab === 'payroll') {
                        if (subTab) handlePayrollSubTabChange(subTab);
                        else handleTabChange('payroll');
                      } else if (tab === 'compliance_assets' || tab === 'compliance-assets') {
                        if (subTab) handleComplianceAssetsSubTabChange(subTab);
                        else handleTabChange('compliance_assets');
                      } else if (tab === 'dashboard' || ['scorecard', 'overview', 'pipeline', 'lead-data', 'leads-data'].includes(tab)) {
                        const targetSub = tab === 'dashboard' ? subTab : ((tab === 'pipeline' || tab === 'leads-data') ? 'lead-data' : tab);
                        if (targetSub) {
                          handleAnalyticsSubTabChange(targetSub);
                        } else {
                          handleTabChange('dashboard');
                        }
                      } else if (tab === 'saas_master') {
                        if (subTab) handleSaasSubTabChange(subTab);
                        else handleTabChange('saas_master');
                      } else if (tab === 'config_master') {
                        if (subTab) handleConfigMasterSubTabChange(subTab);
                        else handleTabChange('config_master');
                      } else if (tab === 'attendance') {
                        if (subTab) handleAttendanceSubTabChange(subTab);
                        else handleTabChange('attendance');
                      } else if (tab === 'field_force') {
                        if (subTab) handleFieldForceSubTabChange(subTab);
                        else handleTabChange('field_force');
                      } else if (tab === 'checklist') {
                        if (subTab) handleChecklistSubTabChange(subTab);
                        else handleTabChange('checklist');
                      } else if (tab === 'delegation') {
                        if (subTab) handleDelegationSubTabChange(subTab);
                        else handleTabChange('delegation');
                      } else if (tab === 'task_planner') {
                        if (subTab) handleTaskPlannerSubTabChange(subTab);
                        else handleTabChange('task_planner');
                      } else if (tab === 'party') {
                        if (subTab) handlePartySubTabChange(subTab);
                        else handleTabChange('party');
                      } else if (tab === 'user_management_new') {
                        if (subTab) handleUserManagementSubTabChange(subTab);
                        else handleTabChange('user_management_new');
                      } else if (tab === 'calladmin') {
                        if (subTab) handleCallAdminSubTabChange(subTab);
                        else handleTabChange('calladmin');
                      } else if (tab === 'whatsapp_official') {
                        if (subTab) handleWaOfficialSubTabChange(subTab);
                        else handleTabChange('whatsapp_official');
                      } else if (tab === 'email_config') {
                        if (subTab) handleEmailSubTabChange(subTab);
                        else handleTabChange('email_config');
                      } else if (tab === 'workplace' || tab === 'workflow') {
                        if (subTab) handleWorkflowSubTabChange(subTab);
                        else handleTabChange('workplace');
                      } else if (tab === 'settings') {
                        if (subTab) handleSettingSubTabChange(subTab);
                        else handleTabChange('settings');
                      } else if (tab === 'aicallcenter') {
                        const matchedVoicePage = subTab
                          ? AI_VOICE_SUBPAGES.find((p) => p.id === subTab || p.slug === subTab)
                          : null;
                        handleTabChange('aicallcenter', matchedVoicePage?.slug || subTab || undefined);
                      } else if (subTab) {
                        handleTabChange(tab, subTab);
                      } else {
                        handleTabChange(tab);
                      }
                    }}
                  />
                </ErrorBoundary>
              </KeepAliveTab>

              {/* Dashboard */}
              <KeepAliveTab 
                isActive={activeTab === 'dashboard' && !activeAnalyticsChannelPage}
                isVisited={isTabPermitted('dashboard', moduleAccess, userRole) && visitedTabs.has('dashboard')}
              >
                <ErrorBoundary>
                  <AnalyticsDashboard 
                    leads={leads} 
                    teamMembers={teamMembers} 
                    userEmail={userEmail}
                    userName={userName}
                    userId={userId}
                    userRole={userRole}
                    moduleAccess={moduleAccess}
                    isSyncing={isSyncing}
                    syncLoadedCount={syncLoadedCount}
                    initialSubTab={selectedAnalyticsChannelPage ? undefined : dashboardSubTab}
                    onSubTabChange={(tab) => handleAnalyticsSubTabChange(tab)}
                    tenantId={effectiveTenantId}
                    userCompany={userCompany}
                    adminCompanyFilter={adminCompanyFilter}
                    onNavigateTab={(tab, subTab, stage) => {
                      if (tab === 'leads' && (stage || subTab)) {
                        const targetStage = stage || (typeof subTab === 'string' && subTab.includes('Stage') ? subTab : null);
                        if (targetStage) handleStageChange(targetStage);
                        handleTabChange('leads');
                      } else if (['scorecard', 'overview', 'pipeline', 'lead-data', 'leads-data'].includes(tab)) {
                        const canonical = (tab === 'pipeline' || tab === 'leads-data') ? 'lead-data' : tab;
                        setActiveTab('dashboard');
                        setDashboardSubTab(canonical);
                        window.history.pushState(null, '', `/${canonical}`);
                      } else if (subTab) {
                        setActiveTab(tab);
                        window.history.pushState(null, '', `/${tab}?tab=${subTab}`);
                      } else {
                        handleTabChange(tab);
                      }
                    }}
                  />
                </ErrorBoundary>
              </KeepAliveTab>

              {showAnalyticsChannelPage && (
                <ErrorBoundary>
                  <ChannelAnalyticsDashboard
                    key={activeAnalyticsChannelPage.id}
                    page={activeAnalyticsChannelPage.reportId || activeAnalyticsChannelPage.moduleTab}
                    tenantId={effectiveTenantId}
                    viewer={isImpersonating ? userId : undefined}
                    branch={adminCompanyFilter}
                    localDbStatus={isSyncing ? 'syncing' : hasLeadsAccess ? 'active' : 'unavailable'}
                    onOpenOperations={() => {
                      const { moduleId, moduleTab } = activeAnalyticsChannelPage;
                      if (moduleId === 'party') handlePartySubTabChange(moduleTab);
                      else handleChannelOpsSubTabChange(moduleTab);
                    }}
                  />
                </ErrorBoundary>
              )}

              {activeAnalyticsChannelPage && !showAnalyticsChannelPage && (
                <div
                  data-spc-module-theme
                  role="status"
                  style={{ margin: '1rem', padding: '1.25rem', background: 'var(--spc-view-surface)', border: '1px solid var(--spc-view-border)', borderRadius: '12px' }}
                >
                  You do not have access to this page.
                </div>
              )}

              {/* Leads Database */}
              <KeepAliveTab 
                isActive={activeTab === 'leads'} 
                isVisited={isTabPermitted('leads', moduleAccess, userRole) && visitedTabs.has('leads')}
              >
                <ErrorBoundary>
                  {loadingLeads && (!leads || leads.length === 0) ? (
                    <WorkspaceSkeleton variant="table" />
                  ) : (
                    <React.Profiler id="lead-table" onRender={(_id, phase, duration) => {
                      markLeadStartupTiming('table-render', { renderPhase: phase, durationMs: Math.round(duration), sourceCount: leads.length });
                    }}>
                      <LeadTable
                        initialData={leads}
                        canImportExport={canImportExport}
                        canWrite={canWrite}
                        onLeadsChange={handleLeadsChange}
                        searchQuery={activeSearchQuery}
                        stageFilter={leadsFilterStage}
                        onStageChange={handleStageChange}
                        teamMembers={teamMembers}
                        userRole={userRole}
                        userId={userId}
                        userName={userName}
                        userCompany={userCompany || (adminCompanyFilter !== 'all' ? adminCompanyFilter : '')}
                        moduleAccess={moduleAccess}
                        globalRolePermissions={globalRolePermissions}
                        pendingLeadToOpen={pendingLeadToOpen}
                        onLeadOpened={() => setPendingLeadToOpen(null)}
                        leadPreviewScope={leadProfileDockScope}
                        minimizedLeadDock={minimizedLeadDock}
                        pendingMinimizedLeadId={pendingMinimizedLead?.scope === leadProfileDockScope ? pendingMinimizedLead?.id : null}
                        onMinimizedLeadOpened={setPendingMinimizedLead}
                      />
                    </React.Profiler>
                  )}
                </ErrorBoundary>
              </KeepAliveTab>

              {/* Placeholders */}
              {activeTab === 'orders' && (
                <ModuleComingSoonCard
                  icon={Truck}
                  title="Order Management"
                  description="This module is under active development and will be available soon."
                  onBackHome={() => handleTabChange('home')}
                />
              )}
              {activeTab === 'mrp' && (
                <ModuleComingSoonCard
                  icon={Package}
                  title="MRP System"
                  description="Material requirement planning tools are under development and will be available soon."
                  onBackHome={() => handleTabChange('home')}
                />
              )}
              {activeTab === 'mrp_against' && (
                <ModuleComingSoonCard
                  icon={Layers}
                  title="MRP Against"
                  description="Order-linked material allocation views are under development and will be available soon."
                  onBackHome={() => handleTabChange('home')}
                />
              )}

              {/* Recruiter */}
              <KeepAliveTab 
                isActive={activeTab === 'recruiter'} 
                isVisited={isTabPermitted('recruiter', moduleAccess, userRole) && visitedTabs.has('recruiter')}
              >
                <ErrorBoundary>
                  <RecruiterDashboard 
                    viewerId={userId}
                    userRole={userRole} 
                    userName={userName} 
                    selectedStage={recruiterFilterStage}
                    recruiterAccess={moduleAccess['recruiter'] || null}
                    moduleAccess={moduleAccess}
                    isAdmin={userRole === 'admin' || userRole === 'Admin'}
                    userCompany={userCompany}
                    tenantId={effectiveTenantId}
                    adminCompanyFilter={adminCompanyFilter}
                  />
                </ErrorBoundary>
              </KeepAliveTab>

              {/* Placeholders */}
              {activeTab === 'joining' && (
                <ModuleComingSoonCard
                  icon={UserCheck}
                  title="Joining Process"
                  description="Employee onboarding & joining workflows are under development and will be available soon."
                  onBackHome={() => handleTabChange('home')}
                />
              )}

              {/* Smart Attendance & Regularization */}
              <KeepAliveTab 
                isActive={activeTab === 'attendance'} 
                isVisited={isTabPermitted('attendance', moduleAccess, userRole) && visitedTabs.has('attendance')}
              >
                <ErrorBoundary>
                  <AttendanceModule 
                    userRole={userRole} 
                    userId={userId} 
                    userName={userName} 
                    userEmail={userEmail} 
                    moduleAccess={moduleAccess}
                    initialSubTab={attendanceSubTab}
                    onSubTabChange={(tab) => handleAttendanceSubTabChange(tab)}
                    userCompany={userCompany}
                    tenantId={effectiveTenantId}
                    isMasterAdmin={isMasterAdmin}
                    branchAccess={userBranchAccess}
                    adminCompanyFilter={adminCompanyFilter}
                  />
                </ErrorBoundary>
              </KeepAliveTab>

              {/* Smart Checklist Management (Daily, Weekly, 15-Day, Monthly, Quarterly, 6-Month, 1-Year) */}
              <KeepAliveTab 
                isActive={activeTab === 'checklist'} 
                isVisited={isTabPermitted('checklist', moduleAccess, userRole) && visitedTabs.has('checklist')}
              >
                <ErrorBoundary>
                  <ChecklistModule 
                    userRole={userRole} 
                    userId={userId} 
                    userName={userName} 
                    userEmail={userEmail} 
                    moduleAccess={moduleAccess}
                    initialSubTab={checklistSubTab}
                    onSubTabChange={(tab) => handleChecklistSubTabChange(tab)}
                    pendingSlotToOpen={pendingChecklistSlot}
                    onSlotOpened={() => setPendingChecklistSlot(null)}
                    userCompany={userCompany}
                    tenantId={effectiveTenantId}
                    isMasterAdmin={isMasterAdmin}
                    adminCompanyFilter={adminCompanyFilter}
                  />
                </ErrorBoundary>
              </KeepAliveTab>

              {/* Employee-to-Employee Task Delegation */}
              <KeepAliveTab 
                isActive={activeTab === 'delegation'} 
                isVisited={isTabPermitted('delegation', moduleAccess, userRole) && (visitedTabs.has('delegation') || activeTab === 'delegation')}
              >
                <ErrorBoundary>
                  <DelegationTaskModule 
                    userRole={userRole} 
                    userId={userId} 
                    userName={userName} 
                    userEmail={userEmail} 
                    moduleAccess={moduleAccess}
                    initialSubTab={delegationSubTab}
                    onSubTabChange={(tab) => handleDelegationSubTabChange(tab)}
                    userCompany={userCompany}
                    tenantId={effectiveTenantId}
                    isMasterAdmin={isMasterAdmin}
                    adminCompanyFilter={adminCompanyFilter}
                  />
                </ErrorBoundary>
              </KeepAliveTab>

              {/* Smart Task Planner & Daily Scheduler */}
              <KeepAliveTab 
                isActive={activeTab === 'task_planner'} 
                isVisited={isTabPermitted('task_planner', moduleAccess, userRole) && visitedTabs.has('task_planner')}
              >
                <ErrorBoundary>
                  <TaskPlannerModule 
                    userRole={userRole} 
                    userId={userId} 
                    userName={userName} 
                    userEmail={userEmail} 
                    moduleAccess={moduleAccess}
                    initialSubTab={taskPlannerSubTab}
                    onSubTabChange={(tab) => handleTaskPlannerSubTabChange(tab)}
                    userCompany={userCompany}
                    tenantId={effectiveTenantId}
                    isMasterAdmin={isMasterAdmin}
                    adminCompanyFilter={adminCompanyFilter}
                  />
                </ErrorBoundary>
              </KeepAliveTab>

              {/* Field Force Management (Mobile App, Tasks, Custom Forms, Radar) */}
              <KeepAliveTab 
                isActive={activeTab === 'field_force'} 
                isVisited={isTabPermitted('field_force', moduleAccess, userRole) && visitedTabs.has('field_force')}
              >
                <ErrorBoundary>
                  {/* Top Subpage Navigation Bar for Field Force System */}
                  <div role="navigation" aria-label="Field Force System subpages"
                    data-spc-module-theme={['mobile_dashboard', 'task_manager', 'form_studio', 'device_health'].includes(fieldForceSubTab) ? true : undefined}
                    style={{
                    display: 'flex',
                    flexShrink: 0,
                    minHeight: '60px',
                    alignItems: 'center',
                    gap: '8px',
                    padding: '10px 20px',
                    background: 'var(--spc-view-surface, #ffffff)',
                    borderBottom: '1px solid var(--spc-view-border, #e2e8f0)',
                    overflowX: 'auto',
                    flexWrap: 'nowrap',
                    boxShadow: '0 1px 2px rgba(0,0,0,0.03)'
                  }}>
                    {[
                      { id: 'mobile_dashboard', label: '📱 Field Executive App' },
                      { id: 'task_manager', label: '📋 Field Tasks Manager' },
                      { id: 'form_studio', label: '🎨 Custom Form Studio' },
                      { id: 'live_radar', label: '🛰️ Live GPS & Playback' },
                      { id: 'device_health', label: '🛡️ App & Permission Health' }
                    ].map(sub => {
                      const perms = getSubItemPermissions(moduleAccess, userRole, 'field_force', sub.id);
                      if (!perms.view) return null;
                      const isActive = fieldForceSubTab === sub.id;
                      return (
                        <button
                          key={sub.id}
                          type="button"
                          onClick={() => handleFieldForceSubTabChange(sub.id)}
                          aria-current={isActive ? 'page' : undefined}
                          style={{
                            flexShrink: 0,
                            minHeight: '38px',
                            padding: '6px 14px',
                            borderRadius: '6px',
                            border: isActive ? '1px solid var(--spc-view-info-border, #2563eb)' : '1px solid var(--spc-view-border, #cbd5e1)',
                            background: isActive ? 'var(--spc-view-info-bg, #eff6ff)' : 'var(--spc-view-surface, #ffffff)',
                            color: isActive ? 'var(--spc-view-info, #1d4ed8)' : 'var(--spc-view-muted, #475569)',
                            fontWeight: isActive ? 700 : 500,
                            fontSize: '0.82rem',
                            cursor: 'pointer',
                            display: 'flex',
                            alignItems: 'center',
                            gap: '6px',
                            whiteSpace: 'nowrap',
                            transition: 'all 0.15s ease'
                          }}
                        >
                          {sub.label}
                        </button>
                      );
                    })}
                  </div>

                  {fieldForceSubTab === 'mobile_dashboard' && (
                    <FieldMobileDashboard 
                      currentUserId={userId} 
                      userName={userName} 
                      userEmail={userEmail}
                      company={userCompany || 'New Swan Group'} 
                      tenantId={effectiveTenantId}
                      branchAccess={userBranchAccess}
                      onNavigateToAttendance={() => {
                        setActiveTab('attendance');
                        setAttendanceSubTab('my_attendance');
                      }}
                    />
                  )}
                  {fieldForceSubTab === 'task_manager' && (
                    <FieldTaskManager 
                      currentUserId={userId} 
                      company={userCompany || 'New Swan Group'} 
                      tenantId={effectiveTenantId}
                      branchAccess={userBranchAccess}
                      adminCompanyFilter={adminCompanyFilter}
                    />
                  )}
                  {fieldForceSubTab === 'form_studio' && (
                    <AdminFormStudio 
                      company={userCompany || 'New Swan Group'} 
                      tenantId={effectiveTenantId}
                    />
                  )}
                  {fieldForceSubTab === 'live_radar' && (
                    <LiveFieldTrackingMap 
                      presentation="field-force"
                      company={userCompany || 'New Swan Group'} 
                      currentUserRole={userRole} 
                      tenantId={effectiveTenantId}
                      branchAccess={userBranchAccess}
                      adminCompanyFilter={adminCompanyFilter}
                      onOpenDeviceHealth={() => handleFieldForceSubTabChange('device_health')}
                    />
                  )}
                  {fieldForceSubTab === 'device_health' && getSubItemPermissions(moduleAccess, userRole, 'field_force', 'device_health').view && (
                    <FieldDeviceHealthAudit
                      company={userCompany || 'New Swan Group'}
                      tenantId={effectiveTenantId}
                      userRole={userRole}
                      isMasterAdmin={isMasterAdmin}
                      branchAccess={userBranchAccess}
                      adminCompanyFilter={adminCompanyFilter}
                      onInspectEmployeeRoute={(row) => {
                        if (row?.userId && typeof window !== 'undefined') {
                          try {
                            localStorage.setItem(`crm_last_field_exec_${userCompany || 'New Swan Group'}`, row.userId);
                            window.dispatchEvent(new CustomEvent('crm_select_field_exec', { detail: { userId: row.userId } }));
                          } catch {}
                        }
                        handleFieldForceSubTabChange('live_radar');
                      }}
                    />
                  )}
                </ErrorBoundary>
              </KeepAliveTab>

              {/* Client Registration */}
              <KeepAliveTab 
                isActive={activeTab === 'registration'} 
                isVisited={isTabPermitted('registration', moduleAccess, userRole) && visitedTabs.has('registration')}
              >
                <ErrorBoundary>
                  <ClientRegistration 
                    userId={userId}
                    onRegistrationSuccess={(newLeads) => {
                      if (newLeads) {
                        handleLeadsChange(newLeads);
                      }
                      handleTabChange('report');
                    }} 
                    canWrite={canWrite} 
                    teamMembers={teamMembers}
                    userCompany={userCompany}
                    adminCompanyFilter={adminCompanyFilter}
                    branchAccess={userBranchAccess}
                    moduleAccess={moduleAccess}
                    userRole={userRole}
                    userName={userName}
                  />
                </ErrorBoundary>
              </KeepAliveTab>

              {/* Client Report */}
              <KeepAliveTab 
                isActive={activeTab === 'report'} 
                isVisited={isTabPermitted('report', moduleAccess, userRole) && visitedTabs.has('report')}
              >
                <ErrorBoundary>
                  <ClientReport 
                    initialData={leads} 
                    onLeadsChange={handleLeadsChange} 
                    onLeadsDeleted={handleLeadsDeleted}
                    canImportExport={canImportExport} 
                    teamMembers={teamMembers} 
                    userName={userName} 
                    userId={userId}
                    userCompany={userCompany}
                    userRole={userRole}
                    moduleAccess={moduleAccess}
                  />
                </ErrorBoundary>
              </KeepAliveTab>

              {/* AI Assistant */}
              <KeepAliveTab 
                isActive={activeTab === 'ai'} 
                isVisited={isTabPermitted('ai', moduleAccess, userRole) && visitedTabs.has('ai')}
              >
                <ErrorBoundary>
                  <AiAssistantModule 
                    userRole={userRole} 
                    userId={userId} 
                    lastScreenCapture={lastScreenCapture}
                    userCompany={userCompany}
                    tenantId={effectiveTenantId}
                  />
                </ErrorBoundary>
              </KeepAliveTab>

              {/* AI Admin */}
              <KeepAliveTab 
                isActive={activeTab === 'aiadmin'} 
                isVisited={isTabPermitted('aiadmin', moduleAccess, userRole) && visitedTabs.has('aiadmin')}
              >
                <ErrorBoundary>
                  <AiAdminModule 
                    userRole={userRole}
                    userId={userId}
                    moduleAccess={moduleAccess}
                    userCompany={userCompany}
                    tenantId={effectiveTenantId}
                    isMasterAdmin={isMasterAdmin}
                  />
                </ErrorBoundary>
              </KeepAliveTab>

              {/* AI Knowledge Base */}
              <KeepAliveTab 
                isActive={activeTab === 'aiknowledgebase'} 
                isVisited={isTabPermitted('aiknowledgebase', moduleAccess, userRole) && visitedTabs.has('aiknowledgebase')}
              >
                <ErrorBoundary>
                  <AIKnowledgeBaseModule 
                    userRole={userRole}
                    userId={userId}
                    userCompany={userCompany}
                    tenantId={effectiveTenantId}
                    isMasterAdmin={isMasterAdmin}
                  />
                </ErrorBoundary>
              </KeepAliveTab>

              {/* Call Center */}
              <KeepAliveTab 
                isActive={activeTab === 'callcenter'} 
                isVisited={isTabPermitted('callcenter', moduleAccess, userRole) && visitedTabs.has('callcenter')}
              >
                <ErrorBoundary>
                  <CallCenterModule userId={userId} userCompany={userCompany} tenantId={effectiveTenantId} />
                </ErrorBoundary>
              </KeepAliveTab>

              {/* Call Admin */}
              {canOpenCallContacts && activeTab === 'call_contacts' && (
                <ErrorBoundary>
                  <CallContactsModule key={`${effectiveTenantId || ''}:${userId}`} userId={userId}
                    tenantId={effectiveTenantId} adminCompanyFilter={adminCompanyFilter} />
                </ErrorBoundary>
              )}
              <KeepAliveTab 
                isActive={activeTab === 'calladmin'} 
                isVisited={isTabPermitted('calladmin', moduleAccess, userRole) && (visitedTabs.has('calladmin') || activeTab === 'calladmin')}
              >
                <ErrorBoundary>
                  <CallAdminModule 
                    userId={userId}
                    moduleAccess={moduleAccess} 
                    userRole={userRole} 
                    activeSubTab={callAdminSubTab}
                    onSubTabChange={handleCallAdminSubTabChange}
                    userCompany={userCompany}
                    tenantId={effectiveTenantId}
                    isMasterAdmin={isMasterAdmin}
                  />
                </ErrorBoundary>
              </KeepAliveTab>

              {/* AI Call Center */}
              {canOpenAiVoice && (
                <KeepAliveTab
                  key={`aicallcenter:${effectiveTenantId || userCompany || ''}:${aiVoiceSubpages.map(({ id }) => id).join(',')}`}
                  isActive={activeTab === 'aicallcenter'}
                  isVisited={visitedTabs.has('aicallcenter') || activeTab === 'aicallcenter'}
                >
                  <ErrorBoundary>
                    <AiCallCenterModule
                      subpages={aiVoiceSubpages}
                      route={aiVoiceRoute}
                      tenantId={effectiveTenantId}
                      userCompany={userCompany}
                      onNavigateTab={handleTabChange}
                    />
                  </ErrorBoundary>
                </KeepAliveTab>
              )}

              {/* Team Management */}
              <KeepAliveTab 
                isActive={activeTab === 'team'} 
                isVisited={isTabPermitted('team', moduleAccess, userRole) && visitedTabs.has('team')}
              >
                <ErrorBoundary>
                  <TeamManagement initialUsers={teamMembers} currentUserCompany={userCompany} tenantId={effectiveTenantId} />
                </ErrorBoundary>
              </KeepAliveTab>

              {/* User Management (New Preview) */}
              <KeepAliveTab 
                isActive={activeTab === 'user_management_new'} 
                isVisited={isTabPermitted('user_management_new', moduleAccess, userRole) && (visitedTabs.has('user_management_new') || activeTab === 'user_management_new')}
              >
                <ErrorBoundary>
                  <UserManagementContainer 
                    initialUsers={teamMembers} 
                    activeSubTab={userManagementSubTab} 
                    onTabChange={handleUserManagementSubTabChange} 
                    tenantId={effectiveTenantId}
                    tenantEntitlements={effectiveTenantEntitlements}
                    isAdmin={isAdmin || isMasterAdmin}
                    isMasterAdmin={isMasterAdmin}
                    userRole={userRole}
                    moduleAccess={moduleAccess}
                    userId={userId}
                    userEmail={userEmail}
                    branchAccess={userBranchAccess}
                    currentUserCompany={(() => {
                      const compLower = String(userCompany || '').toLowerCase().trim();
                      if (userCompany && !SWAN_COMPANIES.includes(compLower)) {
                        return userCompany;
                      }
                      if (adminCompanyFilter && adminCompanyFilter !== 'All') {
                        return adminCompanyFilter;
                      }
                      return userCompany || 'New Swan Group';
                    })()}
                  />
                </ErrorBoundary>
              </KeepAliveTab>

              {/* Workplace (Master Admin Only) */}
              <KeepAliveTab 
                isActive={activeTab === 'workplace'} 
                isVisited={isMasterAdmin && (visitedTabs.has('workplace') || activeTab === 'workplace')}
              >
                <ErrorBoundary>
                  {isMasterAdmin ? (
                    <UniversalWorkplaceModule 
                      moduleAccess={moduleAccess} 
                      userRole={userRole} 
                      initialSubTab={workflowSubTab} 
                      onSubTabChange={handleWorkflowSubTabChange} 
                    />
                  ) : null}
                </ErrorBoundary>
              </KeepAliveTab>

              {/* Party Master */}
              <KeepAliveTab 
                isActive={activeTab === 'party'} 
                isVisited={isTabPermitted('party', moduleAccess, userRole) && (visitedTabs.has('party') || activeTab === 'party')}
              >
                <ErrorBoundary>
                  <PartyMasterModule 
                    initialSubTab={partySubTab}
                    activeSubTab={partySubTab}
                    onSubTabChange={(tab) => handlePartySubTabChange(tab)}
                    onNavigateToChannelOps={(tab) => handleChannelOpsSubTabChange(tab)}
                    userRole={userRole}
                    moduleAccess={moduleAccess}
                    userCompany={userCompany}
                    tenantId={effectiveTenantId}
                    userName={userName}
                    userEmail={userEmail}
                    branchAccess={userBranchAccess}
                    adminCompanyFilter={adminCompanyFilter}
                  />
                </ErrorBoundary>
              </KeepAliveTab>

              {/* Channel Operations */}
              <KeepAliveTab 
                isActive={activeTab === 'channel_ops' || activeTab === 'channel-operations'}
                isVisited={isTabPermitted('channel_ops', moduleAccess, userRole) && (visitedTabs.has('channel_ops') || visitedTabs.has('channel-operations') || activeTab === 'channel_ops' || activeTab === 'channel-operations')}
              >
                <ErrorBoundary>
                  <ChannelOperationsModule 
                    initialSubTab={channelOpsSubTab}
                    activeSubTab={channelOpsSubTab}
                    onSubTabChange={(tab) => handleChannelOpsSubTabChange(tab)}
                    initialPipelineStage={orderPipelineStage}
                    initialComplaintStage={complaintStageFilter}
                    onPipelineStageChange={setOrderPipelineStage}
                    onComplaintStageChange={setComplaintStageFilter}
                    userRole={userRole}
                    moduleAccess={moduleAccess}
                    userCompany={userCompany}
                    tenantId={effectiveTenantId}
                    userName={userName}
                    userId={userId}
                    branchAccess={userBranchAccess}
                    adminCompanyFilter={adminCompanyFilter}
                  />
                </ErrorBoundary>
              </KeepAliveTab>

              {/* Location Management */}
              <KeepAliveTab 
                isActive={activeTab === 'location_master' || activeTab === 'location_territory' || activeTab === 'location-master'} 
                isVisited={isTabPermitted('location_master', moduleAccess, userRole) && (visitedTabs.has('location_master') || visitedTabs.has('location_territory') || visitedTabs.has('location-master'))}
              >
                <ErrorBoundary>
                  <LocationManagementModule moduleAccess={moduleAccess} userRole={userRole} />
                </ErrorBoundary>
              </KeepAliveTab>

              {/* Sales Target & Locations */}
              <KeepAliveTab
                isActive={activeTab === 'sales_target_locations' || activeTab === 'sales-target-locations'}
                isVisited={isTabPermitted('sales_target_locations', moduleAccess, userRole) && (visitedTabs.has('sales_target_locations') || visitedTabs.has('sales-target-locations'))}
              >
                <ErrorBoundary>
                  <SalesTargetLocationsModule
                    moduleAccess={moduleAccess}
                    userRole={userRole}
                    userId={userId}
                    userName={userName}
                    userCompany={userCompany}
                    tenantId={effectiveTenantId}
                    adminCompanyFilter={adminCompanyFilter}
                    teamMembers={teamMembers}
                  />
                </ErrorBoundary>
              </KeepAliveTab>

              {/* Billing & GST Book (Standalone Finance Module) */}
              <KeepAliveTab
                isActive={activeTab === 'finance_gst' || activeTab === 'finance-gst'}
                isVisited={isTabPermitted('finance_gst', moduleAccess, userRole, effectiveTenantEntitlements, effectiveTenantId, userEmail) && (visitedTabs.has('finance_gst') || visitedTabs.has('finance-gst') || activeTab === 'finance_gst' || activeTab === 'finance-gst')}
              >
                <ErrorBoundary>
                  <FinanceGstModule
                    tenantId={effectiveTenantId}
                    initialSubTab={financeGstSubTab}
                    activeSubTab={financeGstSubTab}
                    onSubTabChange={(tab) => handleFinanceGstSubTabChange(tab)}
                  />
                </ErrorBoundary>
              </KeepAliveTab>

              {/* Payroll & Salary Management (Standalone Attendance-Linked HR Module) */}
              <KeepAliveTab
                isActive={activeTab === 'payroll'}
                isVisited={isTabPermitted('payroll', moduleAccess, userRole, effectiveTenantEntitlements, effectiveTenantId, userEmail) && (visitedTabs.has('payroll') || activeTab === 'payroll')}
              >
                <ErrorBoundary>
                  <PayrollModule
                    tenantId={effectiveTenantId}
                    userRole={userRole}
                    moduleAccess={moduleAccess}
                    adminCompanyFilter={adminCompanyFilter}
                    initialSubTab={payrollSubTab}
                    activeSubTab={payrollSubTab}
                    onSubTabChange={(tab) => handlePayrollSubTabChange(tab)}
                  />
                </ErrorBoundary>
              </KeepAliveTab>

              {/* Compliance, Contracts & Renewal Vault + Company Assets (Standalone Operations & Admin Module) */}
              <KeepAliveTab
                isActive={activeTab === 'compliance_assets' || activeTab === 'compliance-assets'}
                isVisited={isTabPermitted('compliance_assets', moduleAccess, userRole, effectiveTenantEntitlements, effectiveTenantId, userEmail) && (visitedTabs.has('compliance_assets') || visitedTabs.has('compliance-assets') || activeTab === 'compliance_assets' || activeTab === 'compliance-assets')}
              >
                <ErrorBoundary>
                  <ComplianceAssetsModule
                    key={JSON.stringify([effectiveTenantId, userEmail, userRole, moduleAccess?.compliance_assets, adminCompanyFilter])}
                    adminCompanyFilter={adminCompanyFilter}
                    tenantId={effectiveTenantId}
                    userEmail={userEmail}
                    userRole={userRole}
                    moduleAccess={moduleAccess}
                    branches={liveTenantBranches}
                    initialSubTab={complianceAssetsSubTab}
                    activeSubTab={complianceAssetsSubTab}
                    onSubTabChange={(tab) => handleComplianceAssetsSubTabChange(tab)}
                  />
                </ErrorBoundary>
              </KeepAliveTab>

              {/* Public Users */}
              <KeepAliveTab 
                isActive={activeTab === 'public_users'} 
                isVisited={isTabPermitted('public_users', moduleAccess, userRole) && visitedTabs.has('public_users')}
              >
                <ErrorBoundary>
                  <PublicUserManagement />
                </ErrorBoundary>
              </KeepAliveTab>

              {/* WhatsApp Official */}
              <KeepAliveTab 
                isActive={activeTab === 'whatsapp_official'} 
                isVisited={isTabPermitted('whatsapp_official', moduleAccess, userRole) && visitedTabs.has('whatsapp_official')}
              >
                <ErrorBoundary>
                  <WhatsappOfficial 
                    moduleAccess={moduleAccess} 
                    userRole={userRole} 
                    userCompany={userCompany} 
                    isMasterAdmin={isMasterAdmin} 
                    userId={userId} 
                    tenantId={effectiveTenantId} 
                    isActive={activeTab === 'whatsapp_official'} 
                    allowedLogViews={isMasterAdmin ? WHATSAPP_LOG_VIEW_IDS : WHATSAPP_LOG_VIEW_IDS.filter(id => getSubItemPermissions(moduleAccess, userRole, 'whatsapp_official', id).view)} 
                    initialTab={waOfficialSubTab}
                    onTabChange={(sub) => {
                      setWaOfficialSubTab(sub);
                      try { localStorage.setItem('crm_wa_official_subtab', sub); } catch (_e) {}
                      window.history.pushState(null, '', `/whatsapp_official?wa_tab=${sub}`);
                    }}
                  />
                </ErrorBoundary>
              </KeepAliveTab>

              {/* WhatsApp Unofficial */}
              <KeepAliveTab 
                isActive={activeTab === 'whatsapp_unofficial'} 
                isVisited={isTabPermitted('whatsapp_unofficial', moduleAccess, userRole) && visitedTabs.has('whatsapp_unofficial')}
              >
                <ErrorBoundary>
                  <WhatsappUnofficialModule 
                    userRole={userRole} 
                    userId={userId} 
                    moduleAccess={moduleAccess} 
                    isMasterAdmin={isMasterAdmin} 
                    tenantId={effectiveTenantId} 
                  />
                </ErrorBoundary>
              </KeepAliveTab>

              {/* Placeholders */}
              {activeTab === 'sms_config' && (
                <ModuleComingSoonCard
                  icon={MessageSquare}
                  title="SMS Configuration"
                  description="Gateway and API settings for standard SMS campaigns are under development."
                  onBackHome={() => handleTabChange('home')}
                />
              )}
              {activeTab === 'rcs_config' && (
                <ModuleComingSoonCard
                  icon={Send}
                  title="RCS Configuration"
                  description="API setup and webhook configurations for RCS messaging are under development."
                  onBackHome={() => handleTabChange('home')}
                />
              )}

              {/* Email Config */}
              <KeepAliveTab 
                isActive={activeTab === 'email_config'} 
                isVisited={isTabPermitted('email_config', moduleAccess, userRole) && visitedTabs.has('email_config')}
              >
                <ErrorBoundary>
                  <EmailConfigModule 
                    moduleAccess={moduleAccess} 
                    userRole={userRole} 
                    userCompany={userCompany} 
                    isMasterAdmin={isMasterAdmin} 
                    tenantId={effectiveTenantId}
                    initialTab={emailSubTab}
                    onSubTabChange={(sub) => {
                      setEmailSubTab(sub);
                      window.history.pushState(null, '', `/email-config?tab=${sub}`);
                    }}
                  />
                </ErrorBoundary>
              </KeepAliveTab>

              {/* Admin Message Config */}
              <KeepAliveTab 
                isActive={activeTab === 'admin_message_config'} 
                isVisited={isTabPermitted('admin_message_config', moduleAccess, userRole) && visitedTabs.has('admin_message_config')}
              >
                <ErrorBoundary>
                  <AdminMessageConfig moduleAccess={moduleAccess} userRole={userRole} />
                </ErrorBoundary>
              </KeepAliveTab>

              {/* Offline Rule Module */}
              <KeepAliveTab 
                isActive={activeTab === 'offline_rule'} 
                isVisited={visitedTabs.has('offline_rule')}
              >
                <ErrorBoundary>
                  <OfflineRuleModule userRole={userRole} />
                </ErrorBoundary>
              </KeepAliveTab>

              {/* Settings */}
              <KeepAliveTab 
                isActive={activeTab === 'settings'} 
                isVisited={isTabPermitted('settings', moduleAccess, userRole) && visitedTabs.has('settings')}
              >
                <ErrorBoundary>
                  <SettingsContainer 
                    moduleAccess={moduleAccess} 
                    userRole={userRole}
                    tenantId={effectiveTenantId}
                    userCompany={(() => {
                      const compLower = String(userCompany || '').toLowerCase().trim();
                      if (userCompany && !SWAN_COMPANIES.includes(compLower)) {
                        return userCompany;
                      }
                      if (adminCompanyFilter && adminCompanyFilter !== 'All') {
                        return adminCompanyFilter;
                      }
                      return userCompany || 'New Swan Group';
                    })()} 
                    isMasterAdmin={isMasterAdmin}
                    currentSubTab={currentSettingSubTab}
                    onSubTabChange={handleSettingSubTabChange}
                    themePreferences={themePreferences}
                    canViewThemeConfig={canViewThemeConfig}
                    canEditThemeConfig={canEditThemeConfig}
                    onSaveTheme={canEditThemeConfig ? commitTheme : undefined}
                    isThemePreview={isThemePreview}
                  />
                </ErrorBoundary>
              </KeepAliveTab>

              {/* SaaS Master (Multi-Tenant & Master Billing - Strictly Master Admin) */}
              <KeepAliveTab 
                isActive={activeTab === 'saas_master' || activeTab === 'saas_studio'} 
                isVisited={isMasterAdmin && (visitedTabs.has('saas_master') || visitedTabs.has('saas_studio') || activeTab === 'saas_master' || activeTab === 'saas_studio')}
              >
                <ErrorBoundary>
                  {isMasterAdmin ? (
                    <SuperAdminSaasPanel 
                      initialTab={saasSubTab}
                      activeSubTab={saasSubTab}
                      onSubTabChange={handleSaasSubTabChange}
                    />
                  ) : null}
                </ErrorBoundary>
              </KeepAliveTab>

              {/* Config Master (Platform Technical Configuration - Strictly Master Admin) */}
              <KeepAliveTab 
                isActive={activeTab === 'config_master'} 
                isVisited={isMasterAdmin && (visitedTabs.has('config_master') || activeTab === 'config_master')}
              >
                <ErrorBoundary>
                  {isMasterAdmin ? (
                    <ConfigMasterPanel 
                      initialTab={configMasterSubTab}
                      activeSubTab={configMasterSubTab}
                      onSubTabChange={handleConfigMasterSubTabChange}
                      healthSubTab={configMasterHealthSubTab}
                      onHealthSubTabChange={(healthTabId, slug) => {
                        setConfigMasterHealthSubTab(slug || healthTabId);
                      }}
                      userRole={userRole || 'admin'}
                      moduleAccess={moduleAccess}
                    />
                  ) : null}
                </ErrorBoundary>
              </KeepAliveTab>
            </React.Suspense>
          )}
        </div>
        </div>
        {minimizedLeadDock.profiles.length > 0 && (
          <MinimizedLeadProfiles
            profiles={minimizedLeadDock.profiles}
            onRestore={restoreMinimizedLeadProfile}
            onClose={closeMinimizedLeadProfile}
          />
        )}
      </main>
      {isCallingEntitled && !isThemePreview && <GlobalSoftphoneWidget userId={userId} launcherPlacement="header" tenantId={effectiveTenantId} adminCompanyFilter={adminCompanyFilter} />}
      {!isThemePreview && <GlobalRecordingDownloader />}
      {!isThemePreview && userId && <ErrorBoundary key={`broadcast-${userId}`} fallback={null}><BroadcastNotificationReceiver key={userId} userId={userId} /></ErrorBoundary>}
      {!isThemePreview && userId && <ErrorBoundary key={`push-bridge-${userId}`} fallback={null}><PushNotificationBridge key={userId} userId={userId} company={userCompany || 'TNT00001'} /></ErrorBoundary>}

      {/* Intelligent Global Spotlight Command Palette */}
      <GlobalSpotlightModal
        isOpen={isGlobalSearchOpen}
        onClose={() => setIsGlobalSearchOpen(false)}
        leads={leads}
        teamMembers={teamMembers}
        userRole={userRole}
        moduleAccess={moduleAccess}
        onNavigate={(tab, stage, searchQuery) => {
          handleTabChange(tab);
          if (tab === 'leads') {
            const normalizedStage = !stage || stage === 'all'
              ? null
              : (['lead_dashboard', 'dashboard', 'hourly_work'].includes(stage)
                ? stage
                : getStageFromStatus(stage));
            handleStageChange(normalizedStage);
            if (searchQuery) {
              setActiveSearchQuery(searchQuery);
            }
          } else if (tab === 'recruiter' && stage) {
            setRecruiterFilterStage(stage);
          }
        }}
        onAction={(actionType) => {
          if (actionType === 'theme') {
            setShowThemeMenu(true);
          } else if (actionType === 'profile') {
            setShowProfileMenu(true);
          } else if (actionType === 'logout') {
            handleLogout();
          }
        }}
      />

      {/* Dynamic Screen Popup: Corner Floating Toast Card */}
      {activeCornerToast && (
        <div style={{
          position: 'fixed',
          top: '68px',
          right: '18px',
          width: '380px',
          maxWidth: 'calc(100vw - 36px)',
          backgroundColor: 'var(--bg-surface)',
          borderRadius: '14px',
          border: '2px solid var(--accent-color)',
          boxShadow: '0 20px 30px -8px rgba(0, 0, 0, 0.35), 0 0 0 1px rgba(0,0,0,0.06)',
          zIndex: 'var(--z-toast, 11000)',
          padding: '1.1rem',
          display: 'flex',
          flexDirection: 'column',
          gap: '0.65rem',
          animation: 'fadeIn 0.2s cubic-bezier(0.16, 1, 0.3, 1)'
        }}>
          <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '0.5rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
              <span style={{ fontSize: '1.4rem' }}>
                {activeCornerToast.type === 'checklist' ? '📋' : (activeCornerToast.type === 'delegation' ? '🎯' : '🔔')}
              </span>
              <div>
                <div style={{ fontWeight: 800, fontSize: '0.94rem', color: 'var(--text-primary)', lineHeight: 1.25 }}>
                  {activeCornerToast.title}
                </div>
                {activeCornerToast.subtitle && (
                  <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', marginTop: '0.15rem' }}>
                    {activeCornerToast.subtitle}
                  </div>
                )}
              </div>
            </div>
            <button
              type="button"
              data-flat="true"
              onClick={() => setActiveCornerToast(null)}
              style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-secondary)', padding: '0.2rem', borderRadius: '4px' }}
              title="Close"
            >
              <X size={16} />
            </button>
          </div>

          {activeCornerToast.details && (
            <div style={{
              fontSize: '0.8rem',
              color: 'var(--text-primary)',
              backgroundColor: 'var(--bg-primary)',
              padding: '0.5rem 0.75rem',
              borderRadius: '8px',
              border: '1px solid var(--border-light)',
              lineHeight: 1.4
            }}>
              {activeCornerToast.details}
            </div>
          )}

          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: '0.15rem' }}>
            {activeCornerToast.dueTime ? (
              <span style={{ fontSize: '0.73rem', fontWeight: 600, color: 'var(--accent-color)' }}>
                ⏰ {activeCornerToast.dueTime}
              </span>
            ) : <span />}
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <button
                type="button"
                onClick={() => setActiveCornerToast(null)}
                style={{
                  padding: '0.35rem 0.75rem',
                  borderRadius: '6px',
                  border: '1px solid var(--border-light)',
                  background: 'transparent',
                  color: 'var(--text-secondary)',
                  fontSize: '0.78rem',
                  fontWeight: 600,
                  cursor: 'pointer'
                }}
              >
                Dismiss
              </button>
              <button
                type="button"
                onClick={() => {
                  if (activeCornerToast.type === 'checklist' && activeCornerToast.rawItem) {
                    handleNavigateToChecklistSlot(activeCornerToast.rawItem);
                  } else if (activeCornerToast.type === 'delegation' && activeCornerToast.rawItem) {
                    handleNavigateToDelegationTask(activeCornerToast.rawItem);
                  } else if (activeCornerToast.type === 'lead' && activeCornerToast.rawItem) {
                    handleNavigateToLead(activeCornerToast.rawItem);
                  } else if (activeCornerToast.type === 'recruiter' && activeCornerToast.rawItem) {
                    const r = activeCornerToast.rawItem;
                    navigateFromRawUrlRef.current?.(buildNotificationUrl('/recruiter', { stage: r.current_stage || 'S02', candidateId: r.id, q: r.candidate_code || r.name || '' }));
                  } else if (activeCornerToast.type === 'complaint' && activeCornerToast.rawItem) {
                    const c = activeCornerToast.rawItem;
                    navigateFromRawUrlRef.current?.(buildNotificationUrl('/channel_ops', { tab: 'complaints', stage: c.stage_id || 'C01', complaintId: c.id, ticket: c.ticket_number || '', filter: c.is_breached ? 'sla_breached' : 'open' }));
                  } else if (activeCornerToast.type === 'task_planner' && activeCornerToast.rawItem) {
                    const tp = activeCornerToast.rawItem;
                    navigateFromRawUrlRef.current?.(buildNotificationUrl('/task_planner', { tab: 'day', date: tp.planned_date || '', itemId: tp.id, q: tp.title || '', filter: tp.is_overdue ? 'overdue' : 'pending' }));
                  } else if (activeCornerToast.type === 'order_desk' && activeCornerToast.rawItem) {
                    const o = activeCornerToast.rawItem;
                    navigateFromRawUrlRef.current?.(buildNotificationUrl('/channel_ops', { tab: 'order_followup', partyId: o.party_id || '', q: o.party_name || '', filter: 'due_today' }));
                  } else if (activeCornerToast.targetTab) {
                    handleTabChange(activeCornerToast.targetTab, activeCornerToast.targetSubTab || null);
                  }
                  setActiveCornerToast(null);
                }}
                style={{
                  padding: '0.35rem 0.85rem',
                  borderRadius: '6px',
                  border: 'none',
                  background: 'var(--accent-color)',
                  color: '#ffffff',
                  fontSize: '0.78rem',
                  fontWeight: 700,
                  cursor: 'pointer',
                  boxShadow: '0 2px 6px rgba(0,0,0,0.15)',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.25rem'
                }}
              >
                <span>{activeCornerToast.type === 'checklist' ? 'Fill Checklist' : (activeCornerToast.type === 'delegation' ? 'View Task' : 'Open')}</span>
                <ChevronRight size={13} />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Dynamic Screen Popup: High-Priority Center Alert Modal */}
      {activeCenterModal && (
        <div style={{
          position: 'fixed',
          inset: 0,
          backgroundColor: 'rgba(0, 0, 0, 0.65)',
          backdropFilter: 'blur(5px)',
          zIndex: 'var(--z-critical-modal, 12000)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '1rem'
        }}>
          <div style={{
            width: '100%',
            maxWidth: '460px',
            backgroundColor: 'var(--bg-surface)',
            borderRadius: '16px',
            border: '2px solid var(--accent-color)',
            boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.5)',
            padding: '1.5rem',
            display: 'flex',
            flexDirection: 'column',
            gap: '1rem',
            animation: 'fadeIn 0.2s ease-out'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <div style={{
                width: '46px',
                height: '46px',
                borderRadius: '12px',
                backgroundColor: 'rgba(59, 130, 246, 0.15)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: '1.6rem'
              }}>
                {activeCenterModal.type === 'checklist' ? '📋' : (activeCenterModal.type === 'delegation' ? '🎯' : '🔔')}
              </div>
              <button
                type="button"
                data-flat="true"
                onClick={() => setActiveCenterModal(null)}
                style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-secondary)', padding: '0.4rem', borderRadius: '6px' }}
                title="Close"
              >
                <X size={20} />
              </button>
            </div>

            <div>
              <div style={{ fontSize: '1.18rem', fontWeight: 800, color: 'var(--text-primary)', marginBottom: '0.25rem' }}>
                {activeCenterModal.title}
              </div>
              {activeCenterModal.subtitle && (
                <div style={{ fontSize: '0.88rem', color: 'var(--text-secondary)', fontWeight: 500 }}>
                  {activeCenterModal.subtitle}
                </div>
              )}
            </div>

            {activeCenterModal.details && (
              <div style={{
                padding: '0.85rem 1rem',
                borderRadius: '10px',
                backgroundColor: 'var(--bg-primary)',
                border: '1px solid var(--border-light)',
                fontSize: '0.86rem',
                color: 'var(--text-primary)',
                lineHeight: 1.5
              }}>
                {activeCenterModal.details}
                {activeCenterModal.dueTime && (
                  <div style={{ marginTop: '0.5rem', fontSize: '0.82rem', fontWeight: 700, color: 'var(--accent-color)' }}>
                    ⏰ Scheduled Time: {activeCenterModal.dueTime}
                  </div>
                )}
              </div>
            )}

            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: '0.75rem', marginTop: '0.4rem' }}>
              <button
                type="button"
                onClick={() => setActiveCenterModal(null)}
                style={{
                  padding: '0.6rem 1.1rem',
                  borderRadius: '8px',
                  border: '1px solid var(--border-light)',
                  background: 'transparent',
                  color: 'var(--text-secondary)',
                  fontSize: '0.85rem',
                  fontWeight: 600,
                  cursor: 'pointer'
                }}
              >
                Snooze / Dismiss
              </button>
              <button
                type="button"
                onClick={() => {
                  if (activeCenterModal.type === 'checklist' && activeCenterModal.rawItem) {
                    handleNavigateToChecklistSlot(activeCenterModal.rawItem);
                  } else if (activeCenterModal.type === 'delegation' && activeCenterModal.rawItem) {
                    handleNavigateToDelegationTask(activeCenterModal.rawItem);
                  } else if (activeCenterModal.type === 'lead' && activeCenterModal.rawItem) {
                    handleNavigateToLead(activeCenterModal.rawItem);
                  } else if (activeCenterModal.type === 'recruiter' && activeCenterModal.rawItem) {
                    const r = activeCenterModal.rawItem;
                    navigateFromRawUrlRef.current?.(buildNotificationUrl('/recruiter', { stage: r.current_stage || 'S02', candidateId: r.id, q: r.candidate_code || r.name || '' }));
                  } else if (activeCenterModal.type === 'complaint' && activeCenterModal.rawItem) {
                    const c = activeCenterModal.rawItem;
                    navigateFromRawUrlRef.current?.(buildNotificationUrl('/channel_ops', { tab: 'complaints', stage: c.stage_id || 'C01', complaintId: c.id, ticket: c.ticket_number || '', filter: c.is_breached ? 'sla_breached' : 'open' }));
                  } else if (activeCenterModal.type === 'task_planner' && activeCenterModal.rawItem) {
                    const tp = activeCenterModal.rawItem;
                    navigateFromRawUrlRef.current?.(buildNotificationUrl('/task_planner', { tab: 'day', date: tp.planned_date || '', itemId: tp.id, q: tp.title || '', filter: tp.is_overdue ? 'overdue' : 'pending' }));
                  } else if (activeCenterModal.type === 'order_desk' && activeCenterModal.rawItem) {
                    const o = activeCenterModal.rawItem;
                    navigateFromRawUrlRef.current?.(buildNotificationUrl('/channel_ops', { tab: 'order_followup', partyId: o.party_id || '', q: o.party_name || '', filter: 'due_today' }));
                  } else if (activeCenterModal.targetTab) {
                    handleTabChange(activeCenterModal.targetTab, activeCenterModal.targetSubTab || null);
                  }
                  setActiveCenterModal(null);
                }}
                style={{
                  padding: '0.6rem 1.4rem',
                  borderRadius: '8px',
                  border: 'none',
                  background: 'var(--accent-color)',
                  color: '#ffffff',
                  fontSize: '0.88rem',
                  fontWeight: 700,
                  cursor: 'pointer',
                  boxShadow: '0 4px 12px rgba(59, 130, 246, 0.3)',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.3rem'
                }}
              >
                <span>{activeCenterModal.type === 'checklist' ? 'Fill Checklist Now' : (activeCenterModal.type === 'delegation' ? 'Open Delegated Task' : 'View Now')}</span>
                <ChevronRight size={15} />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Real-time Field Force GPS Tampering Urgent Alert Modal */}
      {fieldGpsTamperAlert && (
        <div
          role="dialog"
          aria-modal="true"
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 'var(--z-critical-modal, 12000)',
            backgroundColor: 'rgba(15, 23, 42, 0.72)',
            backdropFilter: 'blur(5px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '1.25rem',
            animation: 'fadeIn 0.2s ease-out'
          }}
        >
          <div
            style={{
              position: 'relative',
              width: '100%',
              maxWidth: '460px',
              backgroundColor: 'var(--bg-surface, #ffffff)',
              borderRadius: '16px',
              boxShadow: '0 25px 60px rgba(220, 38, 38, 0.28), 0 0 0 2px rgba(239, 68, 68, 0.4)',
              overflow: 'hidden',
              border: '1px solid #fecaca'
            }}
          >
            {/* Header with pulsing alert badge */}
            <div
              style={{
                background: 'linear-gradient(135deg, #dc2626, #b91c1c)',
                color: '#ffffff',
                padding: '1.1rem 1.25rem',
                display: 'flex',
                alignItems: 'center',
                gap: '0.85rem'
              }}
            >
              <div
                style={{
                  width: '42px',
                  height: '42px',
                  borderRadius: '12px',
                  backgroundColor: 'rgba(255, 255, 255, 0.2)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: '1.5rem',
                  flexShrink: 0
                }}
              >
                ⚠️
              </div>
              <div style={{ flex: 1 }}>
                <h3 style={{ margin: 0, fontSize: '1.1rem', fontWeight: 800, letterSpacing: '-0.01em', color: '#ffffff' }}>
                  Field GPS Disconnected Alert
                </h3>
                <div style={{ fontSize: '0.78rem', opacity: 0.9, marginTop: '2px', fontWeight: 500 }}>
                  Active duty tracking interrupted • IST {fieldGpsTamperAlert.timeIST || 'Real-time'}
                </div>
              </div>
              <button
                type="button"
                data-flat="true"
                onClick={() => setFieldGpsTamperAlert(null)}
                style={{
                  background: 'transparent',
                  border: 'none',
                  color: '#ffffff',
                  cursor: 'pointer',
                  padding: '4px',
                  borderRadius: '6px',
                  opacity: 0.8
                }}
              >
                <X size={20} />
              </button>
            </div>

            {/* Content Body */}
            <div style={{ padding: '1.25rem', color: 'var(--text-primary, #0f172a)' }}>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.75rem',
                  padding: '0.75rem 0.9rem',
                  backgroundColor: 'color-mix(in srgb, #ef4444 12%, var(--bg-surface, #ffffff))',
                  border: '1px solid color-mix(in srgb, #ef4444 35%, transparent)',
                  borderRadius: '10px',
                  marginBottom: '1rem'
                }}
              >
                <div
                  style={{
                    width: '38px',
                    height: '38px',
                    borderRadius: '50%',
                    backgroundColor: '#dc2626',
                    color: '#ffffff',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontWeight: 700,
                    fontSize: '0.95rem',
                    flexShrink: 0
                  }}
                >
                  {(fieldGpsTamperAlert.userName || 'FE').charAt(0).toUpperCase()}
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 700, fontSize: '0.95rem', color: 'var(--text-primary, #991b1b)', wordBreak: 'break-word' }}>
                    {fieldGpsTamperAlert.userName}
                  </div>
                  <div style={{ fontSize: '0.76rem', color: '#ef4444', marginTop: '1px' }}>
                    {fieldGpsTamperAlert.alertType === 'GPS_TOGGLE_OFF' ? '📴 Device GPS Turned OFF' : '🚫 Location Permission Revoked'}
                  </div>
                </div>
              </div>

              <p style={{ margin: '0 0 1.25rem', fontSize: '0.88rem', lineHeight: 1.55, color: 'var(--text-secondary, #475569)' }}>
                {fieldGpsTamperAlert.message || `${fieldGpsTamperAlert.userName} stopped location tracking during active duty hours.`}
              </p>

              {/* Action Buttons */}
              <div style={{ display: 'flex', gap: '0.75rem', justifyContent: 'flex-end' }}>
                <button
                  type="button"
                  onClick={() => setFieldGpsTamperAlert(null)}
                  style={{
                    padding: '0.6rem 1rem',
                    borderRadius: '8px',
                    border: '1px solid var(--border-light, #e2e8f0)',
                    background: 'transparent',
                    color: 'var(--text-secondary, #64748b)',
                    fontSize: '0.85rem',
                    fontWeight: 600,
                    cursor: 'pointer'
                  }}
                >
                  Acknowledge & Close
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (fieldGpsTamperAlert.userId && typeof window !== 'undefined') {
                      try {
                        localStorage.setItem(`crm_last_field_exec_${userCompany || 'New Swan Group'}`, fieldGpsTamperAlert.userId);
                        window.dispatchEvent(new CustomEvent('crm_select_field_exec', { detail: { userId: fieldGpsTamperAlert.userId } }));
                      } catch {}
                    }
                    handleFieldForceSubTabChange('live_radar');
                    setFieldGpsTamperAlert(null);
                  }}
                  style={{
                    padding: '0.6rem 1.25rem',
                    borderRadius: '8px',
                    border: 'none',
                    background: '#dc2626',
                    color: '#ffffff',
                    fontSize: '0.86rem',
                    fontWeight: 700,
                    cursor: 'pointer',
                    boxShadow: '0 4px 12px rgba(220, 38, 38, 0.35)',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.4rem'
                  }}
                >
                  <span>Inspect on Live Radar</span>
                  <span>🛰️</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Universal Employee Notification Preferences Modal */}
      <UserNotificationPreferencesModal
        isOpen={showNotificationPreferencesModal}
        onClose={() => setShowNotificationPreferencesModal(false)}
      />

      {/* Always-On Mobile GPS & Battery Telemetry Tracker (Inactive on Desktop PCs) */}
      {isMounted && userId && (() => {
        const directBranchCode = moduleAccess?.branch_code || '';
        const candidates = [
          directBranchCode,
          moduleAccess?.branch_name,
          userCompany
        ].map(v => String(v || '').trim().toLowerCase()).filter(Boolean);
        const matchedBranch = (liveTenantBranches || []).find(b =>
          [b?.branch_code, b?.id, b?.custom_code, b?.legacy_code, b?.branch_name, b?.company]
            .some(tok => tok && candidates.includes(String(tok).trim().toLowerCase()))
        );
        const resolvedTelemetryBranchCode = directBranchCode || matchedBranch?.branch_code || matchedBranch?.id || null;
        return (
          <GlobalMobileTelemetryTracker
            userId={userId}
            company={userCompany || 'TNT00001'}
            branchCode={resolvedTelemetryBranchCode}
            trackingPolicy={moduleAccess?.tracking_policy || 'PUNCH_ONLY'}
          />
        );
      })()}

      {/* Universal On-Demand Device Permission Prompt Modal (Future Modules Need Zero APK Upgrade) */}
      {isMounted && userId && (
        <ModulePermissionPromptModal
          activeModule={activeTab}
          trackingPolicy={moduleAccess?.tracking_policy || 'PUNCH_ONLY'}
        />
      )}
    </div>
  );
}
