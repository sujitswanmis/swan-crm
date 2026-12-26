'use server';

import { createClient as createSupabaseClient } from '@supabase/supabase-js';
import {
  requireAuthenticatedUser,
  requireAdminUser,
  resolveScopedTenantId,
  assertCanManageTargetUser,
} from '@/lib/serverAuthGuard';
import { logAuditAction } from '@/app/actions/audit';

const getAdminClient = () => {
  return createSupabaseClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY
  );
};

const DEFAULT_TENANT_ID = '00000000-0000-0000-0000-000000000001';

export async function getAccessProfiles(tenantId = DEFAULT_TENANT_ID) {
  const actor = await requireAuthenticatedUser();
  const scopedTenantId = resolveScopedTenantId(actor, tenantId);
  const adminClient = getAdminClient();
  const { data, error } = await adminClient
    .from('access_profiles')
    .select('*')
    .eq('tenant_id', scopedTenantId)
    .order('profile_name', { ascending: true });

  if (error) {
    console.error('Error fetching access profiles:', error);
    return [];
  }
  return data || [];
}

export async function createAccessProfile(profileData, tenantId = DEFAULT_TENANT_ID) {
  const actor = await requireAdminUser({ allowModuleKeys: ['user_management_new', 'settings'], requireWrite: true });
  const scopedTenantId = resolveScopedTenantId(actor, tenantId);
  const adminClient = getAdminClient();
  const profileCode = profileData.profile_code || `PROF-${Date.now().toString(36).toUpperCase()}`;

  const { data, error } = await adminClient
    .from('access_profiles')
    .insert([{ ...profileData, profile_code: profileCode, tenant_id: scopedTenantId }])
    .select()
    .single();

  if (error) throw new Error(error.message);
  logAuditAction('Create Access Profile', `Created access profile: ${data?.profile_name || profileCode} (${profileCode})`).catch(() => {});
  return data;
}

export async function setUserAccessOverride(overrideData, tenantId = DEFAULT_TENANT_ID) {
  const actor = await requireAdminUser({ allowModuleKeys: ['user_management_new', 'settings'], requireWrite: true });
  const scopedTenantId = resolveScopedTenantId(actor, tenantId);
  const adminClient = getAdminClient();
  if (overrideData?.user_id && !actor.isMaster) {
    const { data: targetRole } = await adminClient
      .from('user_roles')
      .select('user_id, email, role, company, tenant_id, module_access')
      .eq('user_id', overrideData.user_id)
      .maybeSingle();
    if (targetRole) assertCanManageTargetUser(actor, targetRole);
  }
  const { data, error } = await adminClient
    .from('user_access_overrides')
    .insert([{ ...overrideData, tenant_id: scopedTenantId }])
    .select()
    .single();

  if (error) throw new Error(error.message);
  logAuditAction(
    'Set User Access Override',
    `User: ${overrideData?.user_id || 'unknown'} | Module: ${overrideData?.module_key || 'unknown'} | Override: ${overrideData?.override_type || 'unknown'}`
  ).catch(() => {});
  return data;
}

/**
 * 4-Tier Access Calculator:
 * Effective Access = Designation Default + Assigned Access Profile + User Additional - User Restrictions
 * Rules: User Restrictions take highest priority.
 */
export async function calculateEffectiveUserAccess(userId, moduleKey) {
  const actor = await requireAuthenticatedUser();
  const adminClient = getAdminClient();
  const targetUserId = userId || actor.user.id;
  if (!actor.isMaster && String(targetUserId) !== String(actor.user.id)) {
    if (!actor.isAdmin) throw new Error('Forbidden');
    const { data: targetRole } = await adminClient
      .from('user_roles')
      .select('user_id, email, role, company, tenant_id, module_access')
      .eq('user_id', targetUserId)
      .maybeSingle();
    if (targetRole) assertCanManageTargetUser(actor, targetRole);
  }

  // 1. Fetch user restrictions / grants
  const { data: overrides } = await adminClient
    .from('user_access_overrides')
    .select('*')
    .eq('user_id', targetUserId)
    .eq('module_key', moduleKey);

  const isRestricted = overrides?.some(o => o.override_type === 'RESTRICT');
  if (isRestricted) {
    return { canView: false, canEdit: false, dataVisibility: 'Blocked' };
  }

  const isGranted = overrides?.some(o => o.override_type === 'GRANT');

  // 2. Fetch employee designation access default
  const { data: emp } = await adminClient
    .from('employees')
    .select('*, designation:designations(*)')
    .eq('user_id', targetUserId)
    .single();

  const visibilityScope = emp?.designation?.default_data_visibility || 'Own Records Only';

  return {
    canView: true,
    canEdit: isGranted || emp?.designation?.is_assignment_eligible,
    dataVisibility: visibilityScope
  };
}
