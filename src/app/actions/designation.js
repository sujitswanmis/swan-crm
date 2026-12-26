'use server';

import { createClient as createSupabaseClient } from '@supabase/supabase-js';
import { requireAuthenticatedUser, requireAdminUser, resolveScopedTenantId } from '@/lib/serverAuthGuard';
import { logAuditAction } from '@/app/actions/audit';

const getAdminClient = () => {
  return createSupabaseClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY
  );
};

const DEFAULT_TENANT_ID = '00000000-0000-0000-0000-000000000001';

export async function getDesignations(tenantId = DEFAULT_TENANT_ID) {
  const actor = await requireAuthenticatedUser();
  tenantId = resolveScopedTenantId(actor, tenantId);
  const adminClient = getAdminClient();
  const { data, error } = await adminClient
    .from('designations')
    .select('*, company:companies(name), department:departments_wms(name)')
    .eq('tenant_id', tenantId)
    .order('hierarchy_rank', { ascending: true });

  if (error) {
    console.error('Error fetching designations:', error);
    return [];
  }
  return data || [];
}

export async function createDesignation(designationData, tenantId = DEFAULT_TENANT_ID) {
  const actor = await requireAdminUser({ allowModuleKeys: ['user_management_new', 'settings'], requireWrite: true });
  tenantId = resolveScopedTenantId(actor, tenantId);
  const adminClient = getAdminClient();
  const designationCode = designationData.designation_code || `DESIG-${Date.now().toString(36).toUpperCase()}`;

  const { data, error } = await adminClient
    .from('designations')
    .insert([{
      ...designationData,
      designation_code: designationCode,
      tenant_id: tenantId
    }])
    .select()
    .single();

  if (error) throw new Error(error.message);
  logAuditAction('Create Designation', `Created designation: ${data?.designation_name || designationCode} (${designationCode})`).catch(() => {});
  return data;
}

export async function updateDesignation(id, updates) {
  const actor = await requireAdminUser({ allowModuleKeys: ['user_management_new', 'settings'], requireWrite: true });
  const adminClient = getAdminClient();
  let query = adminClient
    .from('designations')
    .update({ ...updates, updated_at: new Date().toISOString() })
    .eq('id', id);
  if (!actor.isMaster) {
    query = query.eq('tenant_id', actor.tenantId);
  }
  const { data, error } = await query
    .select()
    .single();

  if (error) throw new Error(error.message);
  logAuditAction('Update Designation', `Updated designation: ${data?.designation_name || id}`).catch(() => {});
  return data;
}
