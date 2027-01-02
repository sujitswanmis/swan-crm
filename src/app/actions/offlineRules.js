'use server';

import { createClient as createSupabaseClient } from '@supabase/supabase-js';
import { createClient } from '@/utils/supabase/server';
import { logAuditAction } from '@/app/actions/audit';

const getAdminClient = () => {
  return createSupabaseClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY
  );
};

const DEFAULT_OFFLINE_RULES = {
  isOfflineEnabled: true,
  dailyQuotaHours: 5,
  monthlyQuotaHours: 50,
  features: {
    // 📋 Smart Checklist Operations
    checklistSubmit: true,
    checklistTemplateEdit: false,

    // 👥 Task & Delegation Operations
    delegationStatusUpdate: true,
    delegationCreate: true,
    delegationApproval: false,

    // ⏰ Smart Attendance Operations
    attendancePunch: true,
    attendanceRegularization: true,

    fieldForce: false,

    // 🎯 Sales & CRM Operations
    leadStatusUpdate: true,
    leadNotes: true,
    leadFollowUp: true,
    clientRegistration: true,
    profileEdit: true,
    leadAssign: false,
    partyMasterEdit: true,
    locationMaster: false,
    salesTargetLocations: false,
    orders: false,
    channelOperations: false,
    clientReport: false,

    // 📊 General & Analytics
    homeWorkspace: true,
    taskPlanner: false,
    analytics: false,

    // 📦 Purchase & Production
    vendorManagement: false,
    mrp: false,
    mrpAgainst: false,

    // ₹ Finance & Billing
    financeGst: false,

    // 👔 Human Resource
    recruiter: false,
    joining: false,
    payroll: false,

    // 🛡️ Operations & Admin
    complianceAssets: false,
    visitorGatePass: false,

    // 🏢 System & Workplace WMS
    userManagement: false,
    teamManagement: false,
    workplaceWms: false,
    publicUsers: false,

    // 📞 Communication & AI
    callCenter: false,
    callContacts: false,
    callAdmin: false,
    aiCallCenter: false,
    whatsappOfficial: false,
    whatsappUnofficial: false,
    emailConfig: false,
    smsConfig: false,
    rcsConfig: false,
    aiAssistant: false,
    aiAdmin: false,
    aiKnowledgeBase: false,
    adminMessageConfig: false,

    // ⚙️ System Settings
    settings: true
  },
  autoSyncOnReconnect: true,
  maxQueueItemsPerDevice: 500,
  mobilePullToRefresh: {
    enabled: true,
    deadZonePx: 78,
    pullThresholdPx: 195,
    minDurationMs: 450,
    minHoldMs: 150
  }
};

const parseClampedInt = (raw, fallbackVal, min, max) => {
  if (raw === '' || raw === null || raw === undefined) return fallbackVal;
  const n = Number(raw);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : fallbackVal;
};

const sanitizePullToRefresh = (incoming, fallback = DEFAULT_OFFLINE_RULES.mobilePullToRefresh) => {
  const base = fallback || DEFAULT_OFFLINE_RULES.mobilePullToRefresh;
  return {
    enabled: typeof incoming?.enabled === 'boolean'
      ? incoming.enabled
      : (typeof base?.enabled === 'boolean' ? base.enabled : true),
    deadZonePx: parseClampedInt(incoming?.deadZonePx, base?.deadZonePx ?? 78, 30, 250),
    pullThresholdPx: parseClampedInt(incoming?.pullThresholdPx, base?.pullThresholdPx ?? 195, 80, 450),
    minDurationMs: parseClampedInt(incoming?.minDurationMs, base?.minDurationMs ?? 450, 150, 1500),
    minHoldMs: parseClampedInt(incoming?.minHoldMs, base?.minHoldMs ?? 150, 0, 1000)
  };
};

/**
 * Fetch the global offline rule configuration from Supabase
 */
export async function getOfflineRuleSettings() {
  try {
    const adminClient = getAdminClient();
    const { data, error } = await adminClient
      .from('global_role_permissions')
      .select('permissions')
      .eq('id', 'offline_rule_config')
      .maybeSingle();

    if (error) {
      console.warn('getOfflineRuleSettings read error:', error);
      return { success: false, error: 'Offline policy could not be loaded.' };
    }

    if (!data?.permissions) {
      return { success: true, settings: DEFAULT_OFFLINE_RULES };
    }

    return {
      success: true,
      settings: {
        ...DEFAULT_OFFLINE_RULES,
        ...data.permissions,
        features: {
          ...DEFAULT_OFFLINE_RULES.features,
          ...(data.permissions.features || {})
        },
        mobilePullToRefresh: sanitizePullToRefresh(
          data.permissions.mobilePullToRefresh,
          DEFAULT_OFFLINE_RULES.mobilePullToRefresh
        )
      }
    };
  } catch (err) {
    console.warn('getOfflineRuleSettings error:', err);
    return { success: false, error: 'Offline policy could not be loaded.' };
  }
}

/**
 * Save updated offline rule configuration to Supabase
 */
export async function saveOfflineRuleSettings(newSettings) {
  try {
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) {
      return { success: false, error: 'Unauthorized. Please login.' };
    }

    const adminClient = getAdminClient();

    // Verify role permissions (Admin or Manager)
    const { data: roleData } = await adminClient
      .from('user_roles')
      .select('role, emp_name')
      .eq('user_id', user.id)
      .maybeSingle();

    const userRole = (roleData?.role || '').toLowerCase();
    if (!['admin', 'superadmin', 'manager'].includes(userRole)) {
      return { success: false, error: 'Permission Denied: Only Admins can update Offline Rules.' };
    }

    // Older clients may submit only a subset of flags. Preserve the saved values
    // for omitted flags while accepting every feature shown by the policy center.
    const { data: existing, error: existingError } = await adminClient
      .from('global_role_permissions')
      .select('permissions')
      .eq('id', 'offline_rule_config')
      .maybeSingle();
    if (existingError) {
      return { success: false, error: 'Could not read the current offline policy.' };
    }
    const previousFeatures = existing?.permissions?.features || {};
    const requestedFeatures = newSettings?.features || {};
    const features = Object.fromEntries(
      Object.keys(DEFAULT_OFFLINE_RULES.features).map((key) => [
        key,
        typeof requestedFeatures[key] === 'boolean'
          ? requestedFeatures[key]
          : typeof previousFeatures[key] === 'boolean'
            ? previousFeatures[key]
            : DEFAULT_OFFLINE_RULES.features[key]
      ])
    );

    const previousPullToRefresh = sanitizePullToRefresh(
      existing?.permissions?.mobilePullToRefresh,
      DEFAULT_OFFLINE_RULES.mobilePullToRefresh
    );
    const mobilePullToRefresh = sanitizePullToRefresh(
      newSettings?.mobilePullToRefresh,
      previousPullToRefresh
    );

    const cleanSettings = {
      isOfflineEnabled: Boolean(newSettings.isOfflineEnabled),
      dailyQuotaHours: Math.min(24, Math.max(1, Number(newSettings.dailyQuotaHours) || 5)),
      monthlyQuotaHours: Math.min(300, Math.max(5, Number(newSettings.monthlyQuotaHours) || 50)),
      features,
      autoSyncOnReconnect: Boolean(newSettings.autoSyncOnReconnect),
      maxQueueItemsPerDevice: Math.min(2000, Math.max(50, Number(newSettings.maxQueueItemsPerDevice) || 500)),
      mobilePullToRefresh,
      updated_at: new Date().toISOString(),
      updated_by: roleData?.emp_name || user.email
    };

    const { error: upsertErr } = await adminClient
      .from('global_role_permissions')
      .upsert({
        id: 'offline_rule_config',
        permissions: cleanSettings
      });

    if (upsertErr) {
      console.error('saveOfflineRuleSettings upsert error:', upsertErr);
      return { success: false, error: upsertErr.message };
    }

    try {
      await logAuditAction({
        action: 'Update Offline Rule',
        target: 'System Offline Policy',
        details: `Updated offline mode: ${cleanSettings.isOfflineEnabled ? 'Enabled' : 'Disabled'}, Daily Quota: ${cleanSettings.dailyQuotaHours}h, Monthly Quota: ${cleanSettings.monthlyQuotaHours}h, Mobile Pull-to-Refresh: ${mobilePullToRefresh.enabled ? `${mobilePullToRefresh.deadZonePx + mobilePullToRefresh.pullThresholdPx}px` : 'Disabled'}`
      });
    } catch (auditErr) {}

    return { success: true, settings: cleanSettings };
  } catch (err) {
    console.error('saveOfflineRuleSettings critical error:', err);
    return { success: false, error: err.message };
  }
}
