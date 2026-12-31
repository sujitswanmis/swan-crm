'use server';

import { createClient as createSupabaseClient } from '@supabase/supabase-js';
import { createClient } from '@/utils/supabase/server';
import { randomInt } from 'node:crypto';
import { sendAdminAccountEmailOtp } from '@/lib/adminEmailOtpInternal';
import { logAuditAction } from './audit';
import { saveImpersonateToken } from '@/lib/impersonateStore';
import { getReportingFields } from '@/utils/reportingHierarchy';
import { normalizeIndianPhoneNumber } from '@/app/api/plivo/phone-number';
import { getSubItemPermissions } from '@/utils/permissionUtils';
import { assertTenantWorkspaceSeatAvailable, assertTenantModuleSeatsAvailable } from '@/lib/saasSeatLimits';
import {
  requireAuthenticatedUser,
  requireAdminUser,
  requireMasterAdmin,
  getOptionalAuthenticatedUser,
  assertCanManageTargetUser,
  checkRateLimit,
  resolveUserTenantId,
  isSwanTenantOrCompany,
  isAdminRole,
} from '@/lib/serverAuthGuard';

const safeEmailIlike = (cleanEmail) => JSON.stringify(String(cleanEmail || '').replace(/[\\%_]/g, (c) => `\\${c}`));

async function fetchTargetUserRole(adminClient, userId) {
  const { data } = await adminClient
    .from('user_roles')
    .select('*')
    .eq('user_id', userId)
    .maybeSingle();
  return data || null;
}

const getAdminClient = () => {
  return createSupabaseClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY
  );
};

const isUuidStr = (v) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(v || '').trim());

async function resolveEmployeeTenantId(adminClient, details = {}, existingTenantId = null) {
  const candidates = [details.tenant_id, existingTenantId].filter(Boolean);
  for (const cand of candidates) {
    if (isUuidStr(cand)) return String(cand).trim();
  }
  const compLower = String(details.company || details.tenant_id || '').toLowerCase().trim();
  if (compLower === 'tnt00001' || compLower.includes('supuja')) return '0a37b8e8-1c28-4e19-8891-951fc3f8f8af';
  if (compLower === 'tnt00003' || compLower.includes('testing')) return '922d3e72-6588-457f-a562-4f1bdbf10d98';
  if (compLower === 'tnt00002' || ['nsmlr', 'nstlp', 'nstl', 'new swan group', 'swan agro', 'nse-1', 'nse-2', 'nse-6', 'nscpl', 'nsacpl'].includes(compLower)) {
    return '00000000-0000-0000-0000-000000000001';
  }
  if (compLower && adminClient) {
    try {
      const { data: tenantRow } = await adminClient
        .from('tenants')
        .select('id')
        .or(`tenant_code.ilike.${compLower},name.ilike.${compLower}`)
        .limit(1)
        .maybeSingle();
      if (tenantRow?.id && isUuidStr(tenantRow.id)) return tenantRow.id;
    } catch (_) {}
  }
  return '00000000-0000-0000-0000-000000000001';
}

function resolveFieldTrackingFields(details = {}) {
  const trackingPolicy = details.tracking_policy || undefined;
  const vehicleType = details.vehicle_type || undefined;
  let conveyanceRate;
  if (vehicleType === 'NONE') {
    conveyanceRate = (details.conveyance_rate_per_km !== undefined && details.conveyance_rate_per_km !== '' && details.conveyance_rate_per_km !== null)
      ? Number(details.conveyance_rate_per_km)
      : 0;
  } else if (details.conveyance_rate_per_km !== undefined && details.conveyance_rate_per_km !== '' && details.conveyance_rate_per_km !== null) {
    conveyanceRate = Number(details.conveyance_rate_per_km);
  }
  return { trackingPolicy, vehicleType, conveyanceRate };
}

const PRESERVED_ACCESS_METADATA_KEYS = [
  '_tenantId',
  'assigned_branch_scope',
  'assigned_branches',
  'assigned_branch_names',
  'assigned_branch_codes',
  'assigned_territory_locations',
  'branch_name',
  'company_name',
  'tracking_policy',
  'vehicle_type',
  'conveyance_rate_per_km'
];

function normalizeTerritoryLocationChip(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const key = String(raw.key || '').trim();
  const label = String(raw.label || '').trim();
  const level = String(raw.level || '').trim().toUpperCase();
  if (!key || !label || !level) return null;
  return {
    key,
    level,
    id: raw.id || '',
    label,
    sublabel: String(raw.sublabel || '').trim(),
    state: String(raw.state || '').trim(),
    district: String(raw.district || '').trim(),
    code: String(raw.code || '').trim(),
    pinCode: String(raw.pinCode || '').trim()
  };
}

function extractTerritoryModuleMetadata(details = {}, prevAccess = {}) {
  if (Array.isArray(details.assigned_territory_locations)) {
    const seen = new Set();
    const cleaned = [];
    for (const item of details.assigned_territory_locations) {
      const chip = normalizeTerritoryLocationChip(item);
      if (chip && !seen.has(chip.key)) {
        seen.add(chip.key);
        cleaned.push(chip);
      }
    }
    return { assigned_territory_locations: cleaned };
  }
  if (Array.isArray(prevAccess?.assigned_territory_locations)) {
    return { assigned_territory_locations: prevAccess.assigned_territory_locations };
  }
  return {};
}

async function syncSalesTargetTerritoryAssignments(adminClient, {
  tenantId,
  userId,
  empName = '',
  empDesignation = '',
  branchCode = null,
  territories = []
} = {}) {
  if (!adminClient || !tenantId || !userId || !Array.isArray(territories)) return;
  try {
    const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    const targetIds = new Set(
      territories
        .filter(t => String(t?.level || '').toUpperCase() === 'TERRITORY' && uuidRe.test(String(t?.id || '')))
        .map(t => String(t.id))
    );
    const { data: existing, error: readErr } = await adminClient
      .from('sales_target_location_assignments')
      .select('id, location_id, status')
      .eq('tenant_id', tenantId)
      .eq('employee_id', String(userId));
    if (readErr) return;

    const nowIso = new Date().toISOString();
    const todayIST = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
    const cleanBranch = (!branchCode || branchCode === 'All' || branchCode === 'All Branches') ? null : String(branchCode).trim();
    const existingByLoc = new Map((existing || []).map(row => [String(row.location_id), row]));

    for (const locId of targetIds) {
      const prev = existingByLoc.get(locId);
      if (prev) {
        if (prev.status !== 'ACTIVE') {
          await adminClient
            .from('sales_target_location_assignments')
            .update({ status: 'ACTIVE', employee_name: empName || null, updated_at: nowIso })
            .eq('id', prev.id);
        }
      } else {
        await adminClient
          .from('sales_target_location_assignments')
          .insert([{
            tenant_id: tenantId,
            branch_code: cleanBranch,
            location_id: locId,
            employee_id: String(userId),
            employee_name: empName || null,
            role_in_area: empDesignation || 'Sales Executive',
            ownership_type: 'PRIMARY',
            effective_from: todayIST,
            status: 'ACTIVE',
            created_at: nowIso,
            updated_at: nowIso
          }]);
      }
    }

    for (const row of (existing || [])) {
      if (row.status === 'ACTIVE' && !targetIds.has(String(row.location_id))) {
        await adminClient
          .from('sales_target_location_assignments')
          .update({ status: 'INACTIVE', effective_to: todayIST, updated_at: nowIso })
          .eq('id', row.id);
      }
    }
  } catch (syncErr) {
    console.warn('[syncSalesTargetTerritoryAssignments] Non-blocking sync warning:', syncErr?.message || syncErr);
  }
}

function extractBranchModuleMetadata(details = {}, prevAccess = {}) {
  const patch = {};
  if (details.assigned_branch_scope !== undefined) {
    patch.assigned_branch_scope = details.assigned_branch_scope || 'SINGLE';
  } else if (prevAccess.assigned_branch_scope) {
    patch.assigned_branch_scope = prevAccess.assigned_branch_scope;
  }
  if (Array.isArray(details.assigned_branches)) {
    patch.assigned_branches = details.assigned_branches.map(b => String(b || '').trim()).filter(Boolean);
  } else if (Array.isArray(prevAccess.assigned_branches)) {
    patch.assigned_branches = prevAccess.assigned_branches;
  }
  if (Array.isArray(details.assigned_branch_names)) {
    patch.assigned_branch_names = details.assigned_branch_names.map(b => String(b || '').trim()).filter(Boolean);
  } else if (Array.isArray(prevAccess.assigned_branch_names)) {
    patch.assigned_branch_names = prevAccess.assigned_branch_names;
  }
  if (Array.isArray(details.assigned_branch_codes)) {
    patch.assigned_branch_codes = details.assigned_branch_codes.map(b => String(b || '').trim()).filter(Boolean);
  } else if (Array.isArray(prevAccess.assigned_branch_codes)) {
    patch.assigned_branch_codes = prevAccess.assigned_branch_codes;
  }
  return patch;
}

export async function getTeamMembers(requesterCompany = null, tenantId = null, branchScope = null) {
  const actor = await requireAuthenticatedUser();
  const adminClient = getAdminClient();

  if (!actor.isMaster) {
    const actorIsSwan = isSwanTenantOrCompany(actor.tenantId, actor.company);
    const reqCompNorm = String(requesterCompany || '').toLowerCase().trim();
    const keepingSwanSubFilter =
      actorIsSwan &&
      (!reqCompNorm || reqCompNorm === 'all' || reqCompNorm === 'all companies' || isSwanTenantOrCompany('', reqCompNorm));
    requesterCompany = keepingSwanSubFilter ? requesterCompany : actor.company;
    tenantId = actor.tenantId;
  }

  const { data, error } = await adminClient
    .from('user_roles')
    .select('*')
    .order('created_at', { ascending: true });
    
  if (error) {
    console.error('Error fetching team members:', error);
    return [];
  }

  const SWAN_COMPANIES = ['nsmlr', 'nstlp', 'nstl', 'new swan group', 'swan agro', 'nse-1', 'nse-2', 'nse-6', 'nscpl', 'nsacpl', 'tnt00002'];
  const reqLower = String(requesterCompany || '').toLowerCase().trim();
  const hasExplicitBranchScope = Boolean(
    branchScope &&
    typeof branchScope === 'object' &&
    (!branchScope.isAllBranches || (branchScope.selectedFilter && String(branchScope.selectedFilter).toLowerCase() !== 'all'))
  );

  // Handle Standard Tenant Codes or Company passed as requesterCompany
  if (reqLower === 'tnt00002' || reqLower === 'all' || reqLower === 'all companies' || !reqLower) {
    tenantId = tenantId || '00000000-0000-0000-0000-000000000001';
  } else if (reqLower === 'tnt00001' || reqLower.includes('supuja')) {
    tenantId = tenantId || '0a37b8e8-1c28-4e19-8891-951fc3f8f8af';
  } else if (reqLower === 'tnt00003' || reqLower.includes('testing')) {
    tenantId = tenantId || '922d3e72-6588-457f-a562-4f1bdbf10d98';
  }

  const isSwanRequester = (tenantId === '00000000-0000-0000-0000-000000000001' || !tenantId) && (!requesterCompany || SWAN_COMPANIES.includes(reqLower) || reqLower === 'all' || reqLower === 'all companies');

  // If non-default tenantId is provided, resolve tenant details from database
  let tenantName = '';
  let tenantCode = '';
  let tenantAdminEmail = '';
  if (tenantId && tenantId !== '00000000-0000-0000-0000-000000000001') {
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(tenantId);
    const { data: tenant } = await adminClient
      .from('tenants')
      .select('name, tenant_code, primary_contact_email')
      .eq(isUuid ? 'id' : 'tenant_code', tenantId)
      .maybeSingle();
    if (tenant) {
      tenantName = String(tenant.name || '').toLowerCase().trim();
      tenantCode = String(tenant.tenant_code || '').toLowerCase().trim();
      tenantAdminEmail = String(tenant.primary_contact_email || '').toLowerCase().trim();
    }
  }

  const { matchesUserBranchMembership } = hasExplicitBranchScope
    ? await import('@/utils/branchAccess')
    : { matchesUserBranchMembership: null };

  const scopedData = (data || []).filter(u => {
    const userComp = String(u.company || '').toLowerCase().trim();
    const uEmail = String(u.email || '').toLowerCase().trim();
    const uOfficialEmail = String(u.emp_official_mail_id || '').toLowerCase().trim();
    const rawUTenant = String(u.tenant_id || '').toLowerCase().trim();
    const uTenant = (() => {
      if (userComp.includes('supuja') || userComp === 'tnt00001' || rawUTenant === '0a37b8e8-1c28-4e19-8891-951fc3f8f8af' || rawUTenant === 'tnt00001') return '0a37b8e8-1c28-4e19-8891-951fc3f8f8af';
      if (userComp.includes('testing') || userComp === 'tnt00003' || rawUTenant === '922d3e72-6588-457f-a562-4f1bdbf10d98' || rawUTenant === 'tnt00003') return '922d3e72-6588-457f-a562-4f1bdbf10d98';
      if (u.tenant_id && u.tenant_id !== '00000000-0000-0000-0000-000000000001') return u.tenant_id;
      return '00000000-0000-0000-0000-000000000001';
    })();

    // If tenantId was provided and resolved to a non-default tenant
    if (tenantId && tenantId !== '00000000-0000-0000-0000-000000000001') {
      if (uTenant !== tenantId) return false;
      if (hasExplicitBranchScope) {
        return matchesUserBranchMembership(u, branchScope, branchScope.selectedFilter || 'All');
      }
      if (reqLower === 'all' || reqLower === 'all companies' || !reqLower) return true;
      if (tenantAdminEmail && (uEmail === tenantAdminEmail || uOfficialEmail === tenantAdminEmail)) return true;
      if (tenantName && userComp === tenantName) return true;
      if (tenantCode && userComp === tenantCode) return true;
      if (reqLower && userComp === reqLower) return true;
      return true;
    }

    if (isSwanRequester) {
      // New Swan Group: strictly return New Swan Group members (00000000-0000-0000-0000-000000000001)
      // ABSOLUTE ZERO LEAKAGE: Exclude separate client tenants (SuPuja Creations, Testing NSG, etc.)
      if (uTenant !== '00000000-0000-0000-0000-000000000001') return false;
      if (hasExplicitBranchScope) {
        return matchesUserBranchMembership(u, branchScope, branchScope.selectedFilter || 'All');
      }
      if (reqLower === 'all' || reqLower === 'all companies' || !reqLower) return true;
      const scope = String(u.module_access?.assigned_branch_scope || '').toUpperCase();
      const extraBranches = Array.isArray(u.module_access?.assigned_branches)
        ? u.module_access.assigned_branches.map(b => String(b || '').toLowerCase().trim())
        : [];
      if (scope === 'ALL' || extraBranches.includes('all') || extraBranches.includes(reqLower)) return true;
      return SWAN_COMPANIES.includes(userComp) || !userComp || userComp === reqLower;
    }

    // Client workspace (e.g. SuPuja Creations, Testing New Swan Group): strictly return users of that company
    if (hasExplicitBranchScope) {
      return (uTenant === tenantId || userComp === reqLower) && matchesUserBranchMembership(u, branchScope, branchScope.selectedFilter || 'All');
    }
    return uTenant === tenantId || userComp === reqLower;
  });

  const finalData = scopedData;
  return finalData.map(u => {
    const resolvedVehicle = u.vehicle_type || u.module_access?.vehicle_type || 'BIKE';
    const branchMeta = extractBranchModuleMetadata({}, u.module_access || {});
    const territoryMeta = extractTerritoryModuleMetadata({}, u.module_access || {});
    return {
      ...u,
      tenant_id: u.tenant_id || u.module_access?._tenantId || null,
      emp_status: u.emp_status || (u.module_access && u.module_access.emp_status) || 'Active',
      emp_sub_department: u.emp_sub_department || (u.module_access && u.module_access.emp_sub_department) || '',
      emp_alt_mobile: u.emp_alt_mobile || (u.module_access && u.module_access.emp_alt_mobile) || '',
      company_name: u.company_name || u.company || (u.module_access && u.module_access.company_name) || '',
      branch_name: u.branch_name || (u.module_access && u.module_access.branch_name) || '',
      assigned_branch_scope: branchMeta.assigned_branch_scope || 'SINGLE',
      assigned_branches: branchMeta.assigned_branches || [],
      assigned_branch_names: branchMeta.assigned_branch_names || [],
      assigned_branch_codes: branchMeta.assigned_branch_codes || [],
      assigned_territory_locations: territoryMeta.assigned_territory_locations || [],
      work_location_type: u.work_location_type || (u.module_access && u.module_access.work_location_type) || '',
      work_location_name: u.work_location_name || (u.module_access && u.module_access.work_location_name) || '',
      assigned_shift: u.assigned_shift || (u.module_access && u.module_access.assigned_shift) || null,
      salary_amount: (u.salary_amount !== null && u.salary_amount !== undefined) ? u.salary_amount : ((u.module_access && u.module_access.salary_amount !== undefined) ? u.module_access.salary_amount : null),
      tracking_policy:
        u.module_access?.tracking_policy && (!u.tracking_policy || u.tracking_policy === 'PUNCH_ONLY')
          ? u.module_access.tracking_policy
          : (u.tracking_policy || (u.module_access && u.module_access.tracking_policy) || 'PUNCH_ONLY'),
      vehicle_type: resolvedVehicle,
      conveyance_rate_per_km: u.conveyance_rate_per_km ?? u.module_access?.conveyance_rate_per_km ?? (resolvedVehicle === 'NONE' ? 0 : 4.50),
      ...getReportingFields(u),
      can_self_reset_password: u.can_self_reset_password === true || (u.module_access && u.module_access.can_self_reset_password === true),
      can_import_export: u.can_import_export === true || (u.module_access && u.module_access.can_import_export === true)
    };
  });
}

export async function getRecruitersList(company = null) {
  const actor = await requireAuthenticatedUser();
  if (!actor.isMaster) {
    const actorIsSwan = isSwanTenantOrCompany(actor.tenantId, actor.company);
    const reqCompNorm = String(company || '').toLowerCase().trim();
    if (!(actorIsSwan && (!reqCompNorm || isSwanTenantOrCompany('', reqCompNorm)))) {
      company = actor.company;
    }
  }
  const adminClient = getAdminClient();
  const { data, error } = await adminClient
    .from('user_roles')
    .select('emp_name, emp_designation, emp_sub_department, user_id, emp_id, email, module_access, company, emp_status')
    .order('emp_name', { ascending: true });

  if (error) {
    console.error('Error fetching recruiters list:', error);
    return [];
  }

  const SWAN_COMPANIES = ['nsmlr', 'nstlp', 'nstl', 'new swan group', 'swan agro', 'nse-1', 'nse-2', 'nse-6', 'nscpl', 'nsacpl'];
  const reqLower = String(company || '').toLowerCase().trim();
  const isSwanRequester = !company || SWAN_COMPANIES.includes(reqLower);

  return (data || []).filter(u => {
    if (!u.emp_name) return false;
    
    // Strict Active & Approved Verification
    const statusCol = String(u.emp_status || '').trim();
    const statusMod = String(u.module_access?.emp_status || '').trim();
    const isResignedOrInactive = 
      statusCol === 'InActive' || statusCol === 'Trash' || statusCol === 'Terminated' || statusCol === 'Resigned' ||
      statusMod === 'InActive' || statusMod === 'Trash' || statusMod === 'Terminated' || statusMod === 'Resigned' ||
      u.module_access?.approval_status === 'Rejected' || u.module_access?.is_approved === false;

    if (isResignedOrInactive) return false;

    // Filter by Sub-Department = 'Recruiter' OR Designation containing 'Recruiter'
    const subDept = String(u.emp_sub_department || u.module_access?.emp_sub_department || '').toLowerCase().trim();
    const designation = String(u.emp_designation || '').toLowerCase().trim();
    const isRecruiter = subDept === 'recruiter' || subDept.includes('recruiter') || designation.includes('recruiter');
    if (!isRecruiter) return false;

    const userComp = String(u.company || '').toLowerCase().trim();
    if (!isSwanRequester) {
      return userComp === reqLower;
    }
    return SWAN_COMPANIES.includes(userComp) || !userComp;
  });
}

export async function updateUserRole(userId, newRole) {
  const actor = await requireAdminUser({ allowModuleKeys: ['user_management_new', 'team'], requireWrite: true });
  const adminClient = getAdminClient();
  const userRole = await fetchTargetUserRole(adminClient, userId);
  assertCanManageTargetUser(actor, userRole);
  if (!actor.isMaster && ['masteradmin', 'master_admin'].includes(String(newRole || '').toLowerCase().trim())) {
    throw new Error('Only Master Admin can assign the Master Admin role.');
  }
  if (userRole && String(userRole.role || '').toLowerCase() !== 'customer' && String(newRole || '').toLowerCase() !== 'customer') {
    await assertTenantModuleSeatsAvailable(
      adminClient,
      userRole.tenant_id || userRole.module_access?._tenantId,
      [{ beforeUser: userRole, afterUser: { ...userRole, role: newRole } }]
    );
  }
  const { error } = await adminClient
    .from('user_roles')
    .update({ role: newRole })
    .eq('user_id', userId);
    
  if (error) throw new Error(error.message);

  try {
    await logAuditAction('Update User Role', `Updated role for ${userRole?.emp_name || userRole?.email || userId} to "${newRole}"`);
  } catch (e) {
    console.error('Audit Log failed', e);
  }

  return true;
}

export async function toggleUserApproval(userId, isApproved) {
  const actor = await requireAdminUser({ allowModuleKeys: ['user_management_new', 'team'], requireWrite: true });
  const adminClient = getAdminClient();
  const existingRow = await fetchTargetUserRole(adminClient, userId);
  assertCanManageTargetUser(actor, existingRow);
  if (isApproved === true) {
    if (existingRow && String(existingRow.role || '').toLowerCase() !== 'customer') {
      const tHint = existingRow.tenant_id || existingRow.module_access?._tenantId;
      await assertTenantWorkspaceSeatAvailable(adminClient, tHint, { activatingUserId: userId, sampleUser: existingRow });
      await assertTenantModuleSeatsAvailable(adminClient, tHint, [{ beforeUser: existingRow, afterUser: { ...existingRow, is_approved: true } }]);
    }
  }
  const { error } = await adminClient
    .from('user_roles')
    .update({ is_approved: isApproved })
    .eq('user_id', userId);
    
  if (error) throw new Error(error.message);
  return true;
}

export async function updateUserApprovalStatus(userId, approvalStatus, meta = {}) {
  const actor = await requireAdminUser({ allowModuleKeys: ['user_management_new', 'team'], requireWrite: true });
  const adminClient = getAdminClient();
  const nowIso = new Date().toISOString();
  const statusStr = String(approvalStatus || 'Pending');
  const isApproved = statusStr.toLowerCase() === 'approved';
  const remarks = meta.remarks ? String(meta.remarks).trim() : '';
  const updatedByName = meta.updatedByName || meta.updatedByEmail || 'Admin';

  const detailSummary = remarks 
    ? `Approval: ${statusStr} — ${remarks}`
    : `Approval: ${statusStr}`;

  const user = await fetchTargetUserRole(adminClient, userId);
  assertCanManageTargetUser(actor, user);

  if (isApproved && user && String(user.role || '').toLowerCase() !== 'customer') {
    const tHint = user.tenant_id || user.module_access?._tenantId;
    await assertTenantWorkspaceSeatAvailable(adminClient, tHint, { activatingUserId: userId, sampleUser: user });
    await assertTenantModuleSeatsAvailable(adminClient, tHint, [{ beforeUser: user, afterUser: { ...user, is_approved: true } }]);
  }

  const currentAccess = user?.module_access || {};
  const updatedModuleAccess = {
    ...currentAccess,
    is_approved: isApproved,
    approval_status: statusStr,
    approval_remarks: remarks,
    approved_by: updatedByName,
    approved_at: nowIso,
    last_updated_at: nowIso,
    last_updated_by: updatedByName,
    last_update_details: detailSummary
  };

  const { error } = await adminClient
    .from('user_roles')
    .update({
      is_approved: isApproved,
      module_access: updatedModuleAccess
    })
    .eq('user_id', userId);

  if (error) {
    const { error: fallbackErr } = await adminClient
      .from('user_roles')
      .update({ module_access: updatedModuleAccess })
      .eq('user_id', userId);

    if (fallbackErr) throw new Error(fallbackErr.message);
  }

  try {
    const actorInfo = user?.emp_name || user?.email || userId;
    const auditMsg = remarks 
      ? `Approval status set to "${statusStr}" for ${actorInfo} (Remarks: "${remarks}") by ${updatedByName}`
      : `Approval status set to "${statusStr}" for ${actorInfo} by ${updatedByName}`;
    await logAuditAction('Update User Approval', auditMsg);
  } catch (e) {
    console.error('Audit Log failed', e);
  }

  return { success: true };
}

export async function toggleUserPermissions(userId, canImportExport) {
  const actor = await requireAdminUser({ allowModuleKeys: ['user_management_new', 'team'], requireWrite: true });
  const adminClient = getAdminClient();
  const target = await fetchTargetUserRole(adminClient, userId);
  assertCanManageTargetUser(actor, target);
  const { error } = await adminClient
    .from('user_roles')
    .update({ can_import_export: canImportExport })
    .eq('user_id', userId);
    
  if (error) console.error('Error toggling permissions:', error);
  return { success: !error };
}

export async function toggleReadPermissions(userId, canRead) {
  const actor = await requireAdminUser({ allowModuleKeys: ['user_management_new', 'team'], requireWrite: true });
  const adminClient = getAdminClient();
  const target = await fetchTargetUserRole(adminClient, userId);
  assertCanManageTargetUser(actor, target);
  const { error } = await adminClient
    .from('user_roles')
    .update({ can_read: canRead })
    .eq('user_id', userId);
  if (error) console.error('Error toggling read permissions:', error);
  return { success: !error };
}

export async function toggleWritePermissions(userId, canWrite) {
  const actor = await requireAdminUser({ allowModuleKeys: ['user_management_new', 'team'], requireWrite: true });
  const adminClient = getAdminClient();
  const target = await fetchTargetUserRole(adminClient, userId);
  assertCanManageTargetUser(actor, target);
  const { error } = await adminClient
    .from('user_roles')
    .update({ can_write: canWrite })
    .eq('user_id', userId);
  if (error) console.error('Error toggling write permissions:', error);
  return { success: !error };
}

async function workPlantFields(db, tenant, details) {
  if (!Object.hasOwn(details, 'attendance_working_mode')) return {};
  const { employeeFenceFields } = await import('@/lib/attendanceGeofenceStore');
  return employeeFenceFields(db, tenant, details);
}

export async function registerEmployeeDetails(userId, email, details) {
  details = { ...details, ...getReportingFields(details) };
  const adminClient = getAdminClient();
  const actor = await getOptionalAuthenticatedUser({ allowCustomer: true, allowUnapproved: true });
  const isAdminCaller = Boolean(actor && (actor.isMaster || actor.isAdmin || actor.roleRow?.module_access?.user_management_new?.write === true));

  if (!isAdminCaller) {
    // Public self-registration path (/login or /chat): verify userId belongs to a real matching auth user
    if (!userId || !email) {
      return { success: false, error: 'Invalid registration request.' };
    }
    const { data: authLookup, error: authLookupErr } = await adminClient.auth.admin.getUserById(userId);
    const authUser = authLookup?.user;
    if (authLookupErr || !authUser) {
      return { success: false, error: 'Authentication account not found.' };
    }
    const cleanReqEmail = String(email || '').trim().toLowerCase();
    const cleanAuthEmail = String(authUser.email || '').trim().toLowerCase();
    if (!cleanAuthEmail || cleanAuthEmail !== cleanReqEmail) {
      return { success: false, error: 'Email mismatch during registration.' };
    }
    const isSelfSession = Boolean(actor?.user?.id && String(actor.user.id) === String(userId));
    const createdAgeMs = Date.now() - Date.parse(authUser.created_at || '');
    if (!isSelfSession && !(Number.isFinite(createdAgeMs) && createdAgeMs >= 0 && createdAgeMs <= 15 * 60 * 1000)) {
      return { success: false, error: 'Registration window expired. Please sign in to continue.' };
    }
  } else if (!actor.isMaster) {
    // Tenant admins cannot register users into another tenant or as Master Admin
    if (['masteradmin', 'master_admin'].includes(String(details.role || '').toLowerCase().trim())) {
      return { success: false, error: 'Only Master Admin can assign the Master Admin role.' };
    }
    details.tenant_id = actor.tenantId;
  }

  const isCustomer = details.role === 'customer';
  if (!isAdminCaller) {
    details.role = isCustomer ? 'customer' : 'agent';
  }
  
  if (isCustomer) {
    // Auto-confirm the user's email in Supabase Auth to allow instant login!
    try {
      await adminClient.auth.admin.updateUserById(userId, { email_confirm: true });
    } catch (err) {
      console.error("Failed to auto-confirm customer email:", err);
    }
  }

  // First check if the user already exists (e.g. created by auth trigger)
  const { data: existingUser } = await adminClient
    .from('user_roles')
    .select('user_id, role, is_approved, emp_id, tenant_id, company, email, module_access')
    .eq('user_id', userId)
    .maybeSingle();

  if (!isAdminCaller && existingUser) {
    const existingRoleLower = String(existingUser.role || '').toLowerCase();
    if (existingRoleLower !== 'customer' && existingUser.is_approved === true) {
      return { success: false, error: 'Account is already registered and approved.' };
    }
    if (['admin', 'superadmin', 'masteradmin', 'master_admin'].includes(existingRoleLower)) {
      return { success: false, error: 'Cannot modify privileged account via self-registration.' };
    }
  } else if (isAdminCaller && existingUser) {
    assertCanManageTargetUser(actor, existingUser);
  }

  let resolvedEmpId = details.emp_id;
  if (isCustomer) {
    if (existingUser && existingUser.emp_id && existingUser.emp_id.startsWith('CUST-') && existingUser.emp_id.length === 15) {
      resolvedEmpId = existingUser.emp_id;
    } else if (!resolvedEmpId || resolvedEmpId === 'CUSTOMER') {
      const { count } = await adminClient
        .from('user_roles')
        .select('user_id', { count: 'exact', head: true })
        .eq('role', 'customer');
      const nextNum = (count || 0) + 1;
      resolvedEmpId = `CUST-${String(nextNum).padStart(10, '0')}`;
    }
  }

  let targetTenantId = await resolveEmployeeTenantId(adminClient, details, existingUser?.tenant_id);
  const workFields = isAdminCaller ? await workPlantFields(adminClient, targetTenantId, details) : {};
  const { trackingPolicy, vehicleType, conveyanceRate } = resolveFieldTrackingFields(details);

  // SaaS Workspace Seat Limit Enforcement (Only Master HQ Supuja Creations / TNT00001 exempt)
  if (!isCustomer) {
    try {
      await assertTenantWorkspaceSeatAvailable(adminClient, targetTenantId, {
        incomingCount: 1,
        activatingUserId: existingUser?.user_id || null,
        sampleUser: { ...(existingUser || {}), tenant_id: targetTenantId, company: details.company || existingUser?.company || '' }
      });
    } catch (seatErr) {
      return {
        success: false,
        error: seatErr.message
      };
    }
  }

  if (existingUser) {
    // Just update the details, do NOT overwrite role or is_approved UNLESS they are a customer
    const prevExistingAccess = existingUser.module_access || {};
    const branchModuleMeta = extractBranchModuleMetadata(details, prevExistingAccess);
    const territoryModuleMeta = extractTerritoryModuleMetadata(details, prevExistingAccess);
    const mergedExistingAccess = {
      ...prevExistingAccess,
      _tenantId: targetTenantId,
      company_name: details.company_name || details.company || prevExistingAccess.company_name || '',
      ...(details.branch_name !== undefined ? { branch_name: details.branch_name || '' } : {}),
      ...branchModuleMeta,
      ...territoryModuleMeta,
      ...(trackingPolicy !== undefined ? { tracking_policy: trackingPolicy } : {}),
      ...(vehicleType !== undefined ? { vehicle_type: vehicleType } : {}),
      ...(conveyanceRate !== undefined ? { conveyance_rate_per_km: conveyanceRate } : {})
    };

    const updatePayload = {
      ...workFields,
      tenant_id: targetTenantId,
      emp_id: resolvedEmpId || (isCustomer ? 'CUSTOMER' : undefined),
      emp_name: details.emp_name,
      emp_department: details.emp_department || (isCustomer ? 'Customer Support' : undefined),
      emp_sub_department: details.emp_sub_department || '',
      emp_designation: details.emp_designation || (isCustomer ? 'Customer' : undefined),
      emp_mobile: details.emp_mobile,
      emp_alt_mobile: details.emp_alt_mobile || '',
      company: details.company || (isCustomer ? 'Public' : undefined),
      company_name: details.company_name || details.company || (isCustomer ? 'Public' : undefined),
      ...(details.branch_name !== undefined ? { branch_name: details.branch_name || '' } : {}),
      work_location_type: details.work_location_type || '',
      work_location_name: details.work_location_name || '',
      emp_official_mail_id: details.emp_official_mail_id || email,
      emp_status: details.emp_status || 'Active',
      primary_reporting_person: details.primary_reporting_person || '',
      secondary_reporting_person: details.secondary_reporting_person || '',
      hod_person: details.hod_person || '',
      module_access: mergedExistingAccess,
      ...(trackingPolicy !== undefined ? { tracking_policy: trackingPolicy } : {}),
      ...(vehicleType !== undefined ? { vehicle_type: vehicleType } : {}),
      ...(conveyanceRate !== undefined ? { conveyance_rate_per_km: conveyanceRate } : {})
    };

    if (isCustomer) {
      updatePayload.role = 'customer';
      updatePayload.is_approved = true;
      updatePayload.can_read = false;
      updatePayload.can_write = false;
    }

    let { error } = await adminClient
      .from('user_roles')
      .update(updatePayload)
      .eq('user_id', userId);

    if (error) {
      // Fallback: save extra fields inside module_access JSON if columns are not present
      delete updatePayload.tenant_id;
      delete updatePayload.company_name;
      delete updatePayload.branch_name;
      delete updatePayload.tracking_policy;
      delete updatePayload.vehicle_type;
      delete updatePayload.conveyance_rate_per_km;
      delete updatePayload.emp_status;
      delete updatePayload.emp_sub_department;
      delete updatePayload.emp_alt_mobile;
      delete updatePayload.work_location_type;
      delete updatePayload.work_location_name;
      delete updatePayload.primary_reporting_person;
      delete updatePayload.secondary_reporting_person;
      delete updatePayload.hod_person;

      updatePayload.module_access = { 
        ...mergedExistingAccess,
        emp_status: details.emp_status || 'Active',
        emp_sub_department: details.emp_sub_department || '',
        emp_alt_mobile: details.emp_alt_mobile || '',
        work_location_type: details.work_location_type || '',
        work_location_name: details.work_location_name || '',
        primary_reporting_person: details.primary_reporting_person || '',
        secondary_reporting_person: details.secondary_reporting_person || '',
        hod_person: details.hod_person || ''
      };
      const { error: fallbackErr } = await adminClient
        .from('user_roles')
        .update(updatePayload)
        .eq('user_id', userId);
      if (fallbackErr) return { success: false, error: fallbackErr.message };
    }
  } else {
    // Insert new user
    const resolvedVehicle = vehicleType || 'BIKE';
    const resolvedRate = conveyanceRate !== undefined ? conveyanceRate : (resolvedVehicle === 'NONE' ? 0 : 4.50);
    const resolvedPolicy = trackingPolicy || 'PUNCH_ONLY';
    const branchModuleMeta = extractBranchModuleMetadata(details, {});
    const territoryModuleMeta = extractTerritoryModuleMetadata(details, {});

    const insertPayload = {
      ...workFields,
      user_id: userId,
      tenant_id: targetTenantId,
      email: email,
      role: isCustomer ? 'customer' : 'agent',
      is_approved: isCustomer ? true : false, // Auto-approve customers
      emp_id: resolvedEmpId || (isCustomer ? 'CUSTOMER' : ''),
      emp_name: details.emp_name,
      emp_department: details.emp_department || (isCustomer ? 'Customer Support' : ''),
      emp_sub_department: details.emp_sub_department || '',
      emp_designation: details.emp_designation || (isCustomer ? 'Customer' : ''),
      emp_mobile: details.emp_mobile,
      emp_alt_mobile: details.emp_alt_mobile || '',
      company: details.company || (isCustomer ? 'Public' : ''),
      company_name: details.company_name || details.company || (isCustomer ? 'Public' : ''),
      branch_name: details.branch_name || '',
      work_location_type: details.work_location_type || '',
      work_location_name: details.work_location_name || '',
      emp_official_mail_id: details.emp_official_mail_id || email,
      emp_status: details.emp_status || 'Active',
      primary_reporting_person: details.primary_reporting_person || '',
      secondary_reporting_person: details.secondary_reporting_person || '',
      hod_person: details.hod_person || '',
      assigned_shift: details.assigned_shift || null,
      salary_amount: details.salary_amount !== undefined && details.salary_amount !== '' && details.salary_amount !== null ? Number(details.salary_amount) : null,
      tracking_policy: resolvedPolicy,
      vehicle_type: resolvedVehicle,
      conveyance_rate_per_km: resolvedRate,
      can_read: isCustomer ? false : true,
      can_write: isCustomer ? false : isAdminCaller,
      can_import_export: false,
      module_access: {
        _tenantId: targetTenantId,
        company_name: details.company_name || details.company || (isCustomer ? 'Public' : ''),
        branch_name: details.branch_name || '',
        ...branchModuleMeta,
        ...territoryModuleMeta,
        emp_status: details.emp_status || 'Active',
        emp_sub_department: details.emp_sub_department || '',
        emp_alt_mobile: details.emp_alt_mobile || '',
        work_location_type: details.work_location_type || '',
        work_location_name: details.work_location_name || '',
        primary_reporting_person: details.primary_reporting_person || '',
        secondary_reporting_person: details.secondary_reporting_person || '',
        hod_person: details.hod_person || '',
        assigned_shift: details.assigned_shift || null,
        salary_amount: details.salary_amount !== undefined && details.salary_amount !== '' && details.salary_amount !== null ? Number(details.salary_amount) : null,
        tracking_policy: resolvedPolicy,
        vehicle_type: resolvedVehicle,
        conveyance_rate_per_km: resolvedRate
      }
    };

    let { error } = await adminClient.from('user_roles').insert(insertPayload);
    if (error) {
      delete insertPayload.tenant_id;
      delete insertPayload.company_name;
      delete insertPayload.branch_name;
      delete insertPayload.tracking_policy;
      delete insertPayload.vehicle_type;
      delete insertPayload.conveyance_rate_per_km;
      delete insertPayload.emp_status;
      delete insertPayload.emp_sub_department;
      delete insertPayload.emp_alt_mobile;
      delete insertPayload.work_location_type;
      delete insertPayload.work_location_name;
      delete insertPayload.primary_reporting_person;
      delete insertPayload.secondary_reporting_person;
      delete insertPayload.hod_person;
      delete insertPayload.assigned_shift;
      delete insertPayload.salary_amount;
      const { error: insertErr } = await adminClient.from('user_roles').insert(insertPayload);
      if (insertErr) return { success: false, error: insertErr.message };
    }
  }
  
  if (Array.isArray(details.assigned_territory_locations)) {
    const territoryMeta = extractTerritoryModuleMetadata(details, {});
    await syncSalesTargetTerritoryAssignments(adminClient, {
      tenantId: targetTenantId,
      userId,
      empName: details.emp_name || '',
      empDesignation: details.emp_designation || '',
      branchCode: Array.isArray(details.assigned_branch_codes) ? details.assigned_branch_codes[0] : (details.branch_name || null),
      territories: territoryMeta.assigned_territory_locations || []
    });
  }

  return { success: true };
}

export async function updateEmployeeDetailsAdmin(userId, details) {
  const actor = await requireAdminUser({ allowModuleKeys: ['user_management_new', 'team'], requireWrite: true });
  details = { ...details, ...getReportingFields(details) };
  const adminClient = getAdminClient();

  const currentAuth = await fetchTargetUserRole(adminClient, userId);
  assertCanManageTargetUser(actor, currentAuth);
  if (!actor.isMaster) {
    details.tenant_id = resolveUserTenantId(currentAuth, currentAuth.email);
  }

  let workFields;
  try { workFields = await workPlantFields(adminClient, details.tenant_id || currentAuth.tenant_id, details); }
  catch (error) { return { success: false, error: error.message }; }
  // If email is provided and is different, update it in auth.users
  if (details.email) {
    try {
      if (!currentAuth?.email || currentAuth.email.toLowerCase() !== details.email.toLowerCase()) {
        const { error: authError } = await adminClient.auth.admin.updateUserById(userId, {
          email: details.email,
          email_confirm: true // Auto confirm so they don't get stuck
        });
        if (authError) {
          console.error('Error updating auth email:', authError);
          return { success: false, error: 'Auth Error: ' + authError.message };
        }
      }
    } catch (checkEmailErr) {
      console.warn('Error checking existing user email:', checkEmailErr);
    }
  }

  const { trackingPolicy, vehicleType, conveyanceRate } = resolveFieldTrackingFields(details);
  const existingAccess = currentAuth?.module_access || {};
  const hasBranchScopePatch =
    details.assigned_branch_scope !== undefined ||
    Array.isArray(details.assigned_branches) ||
    Array.isArray(details.assigned_branch_names) ||
    Array.isArray(details.assigned_branch_codes);
  const mergedAccess = {
    ...existingAccess,
    ...(details.tenant_id && isUuidStr(details.tenant_id) ? { _tenantId: String(details.tenant_id).trim() } : {}),
    ...(details.branch_name !== undefined ? { branch_name: details.branch_name || '' } : {}),
    ...(details.company_name !== undefined || details.company !== undefined ? { company_name: details.company_name || details.company || '' } : {}),
    ...extractBranchModuleMetadata(details, existingAccess),
    ...extractTerritoryModuleMetadata(details, existingAccess),
    ...(trackingPolicy !== undefined ? { tracking_policy: trackingPolicy } : {}),
    ...(vehicleType !== undefined ? { vehicle_type: vehicleType } : {}),
    ...(conveyanceRate !== undefined ? { conveyance_rate_per_km: conveyanceRate } : {})
  };

  const updateData = {
    ...workFields,
    emp_id: details.emp_id,
    emp_name: details.emp_name,
    emp_department: details.emp_department,
    emp_sub_department: details.emp_sub_department || '',
    emp_designation: details.emp_designation,
    emp_mobile: details.emp_mobile,
    emp_alt_mobile: details.emp_alt_mobile || '',
    company: details.company,
    work_location_type: details.work_location_type || '',
    work_location_name: details.work_location_name || '',
    primary_reporting_person: details.primary_reporting_person || '',
    secondary_reporting_person: details.secondary_reporting_person || '',
    hod_person: details.hod_person || ''
  };

  const nowIso = new Date().toISOString();
  const updaterName = details.updatedByName || details.updatedByEmail || 'Admin';
  mergedAccess.last_updated_at = nowIso;
  mergedAccess.last_updated_by = updaterName;
  mergedAccess.last_update_details = details.last_update_details || 'Profile & Job details updated';
  updateData.module_access = mergedAccess;

  if (details.tenant_id && isUuidStr(details.tenant_id)) {
    updateData.tenant_id = String(details.tenant_id).trim();
  }

  if (details.company_name !== undefined || details.company !== undefined) {
    updateData.company_name = details.company_name || details.company || '';
  }

  if (details.branch_name !== undefined) {
    updateData.branch_name = details.branch_name || '';
  }

  if (trackingPolicy !== undefined) {
    updateData.tracking_policy = trackingPolicy;
  }

  if (vehicleType !== undefined) {
    updateData.vehicle_type = vehicleType;
  }

  if (conveyanceRate !== undefined) {
    updateData.conveyance_rate_per_km = conveyanceRate;
  }

  if (details.assigned_shift !== undefined) {
    updateData.assigned_shift = details.assigned_shift || null;
  }

  if (details.salary_amount !== undefined) {
    updateData.salary_amount = details.salary_amount !== '' && details.salary_amount !== null ? Number(details.salary_amount) : null;
  }

  if (details.emp_status) {
    updateData.emp_status = details.emp_status;
  }

  if (details.can_self_reset_password !== undefined) {
    updateData.can_self_reset_password = Boolean(details.can_self_reset_password);
  }

  if (details.email) {
    updateData.email = details.email;
    updateData.emp_official_mail_id = details.email;
  }

  let { error } = await adminClient
    .from('user_roles')
    .update(updateData)
    .eq('user_id', userId);

  if (error) {
    delete updateData.tenant_id;
    delete updateData.company_name;
    delete updateData.branch_name;
    delete updateData.tracking_policy;
    delete updateData.vehicle_type;
    delete updateData.conveyance_rate_per_km;
    delete updateData.emp_status;
    delete updateData.can_self_reset_password;
    delete updateData.emp_sub_department;
    delete updateData.emp_alt_mobile;
    delete updateData.work_location_type;
    delete updateData.work_location_name;
    delete updateData.primary_reporting_person;
    delete updateData.secondary_reporting_person;
    delete updateData.hod_person;
    delete updateData.assigned_shift;
    delete updateData.salary_amount;

    const currentAccess = Object.keys(existingAccess).length > 0
      ? existingAccess
      : ((await adminClient.from('user_roles').select('module_access').eq('user_id', userId).single())?.data?.module_access || {});
    updateData.module_access = { 
      ...currentAccess, 
      ...mergedAccess,
      emp_status: details.emp_status || 'Active',
      can_self_reset_password: details.can_self_reset_password !== undefined ? Boolean(details.can_self_reset_password) : (currentAccess.can_self_reset_password === true),
      emp_sub_department: details.emp_sub_department || '',
      emp_alt_mobile: details.emp_alt_mobile || '',
      work_location_type: details.work_location_type || '',
      work_location_name: details.work_location_name || '',
      primary_reporting_person: details.primary_reporting_person || '',
      secondary_reporting_person: details.secondary_reporting_person || '',
      hod_person: details.hod_person || '',
      assigned_shift: details.assigned_shift !== undefined ? (details.assigned_shift || null) : (currentAccess.assigned_shift || null),
      salary_amount: details.salary_amount !== undefined ? (details.salary_amount !== '' && details.salary_amount !== null ? Number(details.salary_amount) : null) : (currentAccess.salary_amount !== undefined ? currentAccess.salary_amount : null)
    };

    const { error: fallbackErr } = await adminClient
      .from('user_roles')
      .update(updateData)
      .eq('user_id', userId);

    error = fallbackErr;
  }
    
  if (error) {
    console.error('Error updating employee details:', error);
    return { success: false, error: error.message };
  }

  if (Array.isArray(details.assigned_territory_locations)) {
    const territoryMeta = extractTerritoryModuleMetadata(details, existingAccess);
    await syncSalesTargetTerritoryAssignments(adminClient, {
      tenantId: updateData.tenant_id || currentAuth?.tenant_id || existingAccess?._tenantId || '00000000-0000-0000-0000-000000000001',
      userId,
      empName: details.emp_name || currentAuth?.emp_name || '',
      empDesignation: details.emp_designation || currentAuth?.emp_designation || '',
      branchCode: Array.isArray(mergedAccess.assigned_branch_codes) ? mergedAccess.assigned_branch_codes[0] : (updateData.branch_name || currentAuth?.branch_name || null),
      territories: territoryMeta.assigned_territory_locations || []
    });
  }

  try {
    await logAuditAction(
      'Update Employee Profile',
      `Updated profile details for ${details?.emp_name || details?.email || userId}`
    );
  } catch (_) {}

  return { success: true };
}

export async function updateEmpStatus(userId, empStatus, meta = {}) {
  const actor = await requireAdminUser({ allowModuleKeys: ['user_management_new', 'team'], requireWrite: true });
  const adminClient = getAdminClient();
  const nowIso = new Date().toISOString();
  const effectiveDate = meta.effectiveDate || null;
  const remarks = meta.remarks ? String(meta.remarks).trim() : null;
  const updatedByName = meta.updatedByName || meta.updatedByEmail || 'Admin';

  const detailSummary = remarks 
    ? `Status: ${empStatus} (Eff: ${effectiveDate || 'Immediate'}) — ${remarks}`
    : `Status: ${empStatus}`;

  const user = await fetchTargetUserRole(adminClient, userId);
  assertCanManageTargetUser(actor, user);

  const normalizedNextStatus = String(empStatus || '').trim().toLowerCase();
  const isActivating = !['inactive', 'trash', 'resigned', 'terminated', 'hold', 'suspended', 'deleted', 'draft'].includes(normalizedNextStatus);
  if (isActivating && user && String(user.role || '').toLowerCase() !== 'customer') {
    const tHint = user.tenant_id || user.module_access?._tenantId;
    await assertTenantWorkspaceSeatAvailable(adminClient, tHint, { activatingUserId: userId, sampleUser: user });
    await assertTenantModuleSeatsAvailable(adminClient, tHint, [{ beforeUser: user, afterUser: { ...user, emp_status: empStatus } }]);
  }

  const currentAccess = user?.module_access || {};
  const updatedModuleAccess = {
    ...currentAccess,
    emp_status: empStatus,
    status_effective_date: effectiveDate,
    status_remarks: remarks,
    last_updated_at: nowIso,
    last_updated_by: updatedByName,
    last_update_details: detailSummary
  };

  const topLevelPayload = {
    emp_status: empStatus,
    module_access: updatedModuleAccess
  };

  let { error } = await adminClient
    .from('user_roles')
    .update(topLevelPayload)
    .eq('user_id', userId);

  if (error && (error.message?.includes('emp_status') || error.code === 'PGRST204')) {
    const { error: fallbackErr } = await adminClient
      .from('user_roles')
      .update({ module_access: updatedModuleAccess })
      .eq('user_id', userId);

    if (fallbackErr) throw new Error(fallbackErr.message);
  } else if (error) {
    throw new Error(error.message);
  }

  let pendingRecoveryAssets = { count: 0, totalValue: 0, tags: [] };
  if (!isActivating && user) {
    try {
      const uid = String(user.user_id || userId || '').trim();
      const empCode = String(user.emp_code || '').trim().toUpperCase();
      const empEmails = new Set(
        [user.email, user.emp_official_mail_id]
          .map((e) => String(e || '').trim().toLowerCase())
          .filter(Boolean)
      );
      const tId = user.tenant_id || user.module_access?._tenantId;
      let q = adminClient
        .from('company_assets')
        .select('id, asset_tag, asset_name, current_value, purchase_cost, assigned_user_id, assigned_email, assigned_emp_code')
        .eq('is_archived', false)
        .eq('status', 'ASSIGNED');
      if (tId) q = q.eq('tenant_id', tId);
      const { data: assignedAssets } = await q;
      const held = (assignedAssets || []).filter(
        (a) =>
          (uid && a.assigned_user_id && String(a.assigned_user_id) === uid) ||
          (empCode && a.assigned_emp_code && String(a.assigned_emp_code).trim().toUpperCase() === empCode) ||
          (a.assigned_email && empEmails.has(String(a.assigned_email).trim().toLowerCase()))
      );
      if (held.length > 0) {
        pendingRecoveryAssets = {
          count: held.length,
          totalValue: held.reduce((s, a) => s + Number(a.current_value ?? a.purchase_cost ?? 0), 0),
          tags: held.map((a) => a.asset_tag).filter(Boolean),
        };
      }
    } catch {}
  }

  try {
    const actorInfo = user?.emp_name || user?.email || userId;
    const assetNote = pendingRecoveryAssets.count > 0
      ? ` · Exit Clearance Pending: ${pendingRecoveryAssets.count} asset(s) (${pendingRecoveryAssets.tags.slice(0, 5).join(', ')})`
      : '';
    const auditMsg = remarks
      ? `Changed status of user ${actorInfo} to "${empStatus}" (Effective: ${effectiveDate || 'Immediate'}, Remarks: "${remarks}") by ${updatedByName}${assetNote}`
      : `Changed status of user ${actorInfo} to "${empStatus}" by ${updatedByName}${assetNote}`;
    await logAuditAction('Update User Status', auditMsg);
  } catch (e) {
    console.error('Audit Log failed', e);
  }

  return { success: true, pendingRecoveryAssets };
}

export async function updateModuleAccess(userId, accessData) {
  const actor = await requireAdminUser({ allowModuleKeys: ['user_management_new', 'team'], requireWrite: true });
  const adminClient = getAdminClient();

  let mergedAccess = { ...(accessData || {}) };
  if (!actor.isMaster) {
    delete mergedAccess.is_master_admin;
  }
  const existingRow = await fetchTargetUserRole(adminClient, userId);
  assertCanManageTargetUser(actor, existingRow);
  const prevAccess = existingRow?.module_access || {};
  for (const metaKey of PRESERVED_ACCESS_METADATA_KEYS) {
    if (mergedAccess[metaKey] === undefined && prevAccess[metaKey] !== undefined) {
      mergedAccess[metaKey] = prevAccess[metaKey];
    }
  }

  if (existingRow && String(existingRow.role || '').toLowerCase() !== 'customer') {
    try {
      await assertTenantModuleSeatsAvailable(
        adminClient,
        existingRow.tenant_id || mergedAccess._tenantId || existingRow.module_access?._tenantId,
        [{ beforeUser: existingRow, afterUser: { ...existingRow, module_access: mergedAccess } }]
      );
    } catch (seatErr) {
      return { success: false, error: seatErr.message };
    }
  }

  const updatePayload = { 
    module_access: mergedAccess,
    can_self_reset_password: mergedAccess.can_self_reset_password === true,
    can_import_export: mergedAccess.can_import_export === true,
    ...(mergedAccess.tracking_policy ? { tracking_policy: mergedAccess.tracking_policy } : {}),
    ...(mergedAccess.vehicle_type ? { vehicle_type: mergedAccess.vehicle_type } : {}),
    ...(mergedAccess.conveyance_rate_per_km !== undefined && mergedAccess.conveyance_rate_per_km !== '' && mergedAccess.conveyance_rate_per_km !== null
      ? { conveyance_rate_per_km: Number(mergedAccess.conveyance_rate_per_km) }
      : {})
  };

  let { error } = await adminClient
    .from('user_roles')
    .update(updatePayload)
    .eq('user_id', userId);

  if (error) {
    // Fallback if specific columns don't exist
    const res = await adminClient
      .from('user_roles')
      .update({ module_access: mergedAccess })
      .eq('user_id', userId);
    error = res.error;
  }

  if (error) {
    console.error('Error updating module access:', error);
    return { success: false, error: error.message };
  }

  try {
    const { data: userRole } = await adminClient.from('user_roles').select('emp_name, email').eq('user_id', userId).maybeSingle();
    await logAuditAction('Update User Permissions', `Updated module permissions and access control for ${userRole?.emp_name || userRole?.email || userId}`);
  } catch (e) {
    console.error('Audit Log failed', e);
  }

  return { success: true, moduleAccess: mergedAccess };
}

export async function createAccountAdmin(emailOrData, maybePassword, maybeDetails) {
  const actor = await requireAdminUser({ allowModuleKeys: ['user_management_new', 'team'], requireWrite: true });
  let email, password, details;
  if (emailOrData && typeof emailOrData === 'object' && !maybePassword) {
    email = emailOrData.email;
    password = emailOrData.password;
    const { email: _, password: __, ...rest } = emailOrData;
    details = rest;
  } else {
    email = emailOrData;
    password = maybePassword;
    details = maybeDetails || {};
  }
  if (!actor.isMaster) {
    if (['masteradmin', 'master_admin'].includes(String(details?.role || '').toLowerCase().trim())) {
      return { success: false, error: 'Only Master Admin can create a Master Admin account.' };
    }
    details = {
      ...details,
      tenant_id: actor.tenantId,
      company: details.company || actor.company,
    };
  }
  const adminClient = getAdminClient();
  const isCustCreate = String(details?.role || '').toLowerCase() === 'customer';
  if (!isCustCreate && email) {
    try {
      const { data: preExisting } = await adminClient
        .from('user_roles')
        .select('user_id, tenant_id, company, role, is_approved, emp_status, module_access')
        .eq('email', email)
        .maybeSingle();
      if (!preExisting) {
        const targetTenantId = await resolveEmployeeTenantId(adminClient, details, null);
        await assertTenantWorkspaceSeatAvailable(adminClient, targetTenantId, {
          incomingCount: 1,
          sampleUser: { tenant_id: targetTenantId, company: details?.company || '' }
        });
      }
    } catch (seatErr) {
      return { success: false, error: seatErr.message };
    }
  }
  try { await workPlantFields(adminClient, details.tenant_id || actor.tenantId, details); }
  catch (error) { return { success: false, error: error.message }; }
  const { data: authData, error: authError } = await adminClient.auth.admin.createUser({
    email,
    password,
    email_confirm: true
  });
  
  if (authError) {
    // Check if user already exists
    const isAlreadyRegistered = authError.status === 422 || 
      authError.message.includes('already been registered') || 
      authError.message.includes('already exists');

    if (isAlreadyRegistered) {
      // Search for existing user in user_roles
      const { data: existingUser, error: findError } = await adminClient
        .from('user_roles')
        .select('*')
        .eq('email', email)
        .maybeSingle();

      if (!findError && existingUser) {
        assertCanManageTargetUser(actor, existingUser);
        // Smart Upsert: Update existing employee details
        const updateRes = await updateEmployeeDetailsAdmin(existingUser.user_id, {
          ...details,
          email
        });

        if (!updateRes.success) {
          return { success: false, error: updateRes.error };
        }

        // If user was a customer, promote them to agent
        if (existingUser.role === 'customer') {
          await adminClient.from('user_roles').update({
            role: 'agent',
            is_approved: true,
            can_read: true,
            can_write: true
          }).eq('user_id', existingUser.user_id);
        }

        // Note: Existing user's password is preserved 100% untouched and safe so they never get locked out
        return { success: true, isNew: false, updated: true, userId: existingUser.user_id };
      } else {
        // User exists in auth.users but not yet in user_roles
        try {
          const { data: listData } = await adminClient.auth.admin.listUsers();
          const targetAuthUser = (listData?.users || []).find(u => u.email?.toLowerCase() === email?.toLowerCase());
          if (targetAuthUser) {
            const regResult = await registerEmployeeDetails(targetAuthUser.id, email, details);
            if (regResult.success) {
              await toggleUserApproval(targetAuthUser.id, true);
              return { success: true, isNew: false, updated: true, userId: targetAuthUser.id };
            }
          }
        } catch (lookupErr) {
          console.error('Auth lookup error:', lookupErr);
        }
      }
    }
    return { success: false, error: authError.message };
  }
  
  // Register employee details
  const regResult = await registerEmployeeDetails(authData.user.id, email, details);
  if (!regResult.success) return regResult;

  // Approve them automatically since admin created it
  await toggleUserApproval(authData.user.id, true);

  try {
    await logAuditAction('Create User', `Created new employee account for ${details?.emp_name || email} (${details?.role || 'agent'})`);
  } catch (e) {
    console.error('Audit Log failed', e);
  }

  return { success: true, isNew: true, created: true, userId: authData.user.id };
}

export async function bulkImportEmployeesFast(records = []) {
  const actor = await requireAdminUser({ allowModuleKeys: ['user_management_new', 'team'], requireWrite: true });
  if (!records || records.length === 0) {
    return { success: true, createdCount: 0, updatedCount: 0, failCount: 0, results: [] };
  }

  const adminClient = getAdminClient();

  // 1. Fetch all existing users from user_roles once in 1 lightning fast query
  const { data: existingRoles } = await adminClient
    .from('user_roles')
    .select('user_id, email, emp_id, role, is_approved, company, tenant_id, module_access');

  const byEmail = new Map();
  const byEmpId = new Map();

  (existingRoles || []).forEach(r => {
    if (r.email) byEmail.set(r.email.trim().toLowerCase(), r);
    if (r.emp_id) byEmpId.set(r.emp_id.trim().toLowerCase(), r);
  });

  let createdCount = 0;
  let updatedCount = 0;
  let failCount = 0;
  const results = [];

  const processOne = async (record) => {
    record = { ...record, ...getReportingFields(record) };
    const {
      rowIndex = '',
      emp_id = '',
      emp_name = 'Team Member',
      emp_department = 'Sales',
      emp_sub_department = '',
      emp_designation = 'Executive',
      emp_mobile = '',
      emp_alt_mobile = '',
      company = 'NSMLR',
      work_location_type = '',
      work_location_name = '',
      emp_status = 'Active',
      primary_reporting_person = '',
      secondary_reporting_person = '',
      hod_person = '',
      password = 'Swan@12345'
    } = record;

    let email = (record.email || '').trim();
    if (!email || !email.includes('@')) {
      return {
        success: false,
        error: 'Missing/Invalid email in CSV',
        skippedNoEmail: true,
        emp_id,
        emp_name,
        email: '',
        rowIndex
      };
    }

    const emailKey = email.toLowerCase();
    const empIdKey = emp_id.trim().toLowerCase();

    // Check if user already exists
    const existing = byEmail.get(emailKey) || (empIdKey ? byEmpId.get(empIdKey) : null);
    const effectiveCompany = actor.isMaster
      ? company
      : (isSwanTenantOrCompany(actor.tenantId, actor.company) && isSwanTenantOrCompany('', company) ? company : actor.company);

    if (existing) {
      try {
        assertCanManageTargetUser(actor, existing);
      } catch (permErr) {
        return { success: false, error: permErr.message, emp_id, emp_name, email, rowIndex };
      }
      // Existing User -> Directly update user_roles (1 fast DB update)
      const updateData = {
        emp_id: emp_id || existing.emp_id,
        emp_name,
        emp_department,
        emp_sub_department,
        emp_designation,
        emp_mobile,
        emp_alt_mobile,
        company: effectiveCompany,
        work_location_type,
        work_location_name,
        emp_status: emp_status || 'Active',
        primary_reporting_person,
        secondary_reporting_person,
        hod_person,
        emp_official_mail_id: email
      };

      if (existing.role === 'customer') {
        updateData.role = 'agent';
        updateData.is_approved = true;
        updateData.can_read = true;
        updateData.can_write = true;
      }

      const { error: updErr } = await adminClient
        .from('user_roles')
        .update(updateData)
        .eq('user_id', existing.user_id);

      if (updErr) {
        // fallback to module_access JSON
        delete updateData.emp_status;
        delete updateData.emp_sub_department;
        delete updateData.emp_alt_mobile;
        delete updateData.work_location_type;
        delete updateData.work_location_name;
        delete updateData.primary_reporting_person;
        delete updateData.secondary_reporting_person;
        delete updateData.hod_person;
        updateData.module_access = {
          ...(existing.module_access || {}),
          emp_status: emp_status || 'Active',
          emp_sub_department,
          emp_alt_mobile,
          work_location_type,
          work_location_name,
          primary_reporting_person,
          secondary_reporting_person,
          hod_person
        };
        await adminClient.from('user_roles').update(updateData).eq('user_id', existing.user_id);
      }

      return { success: true, updated: true, emp_id, emp_name, email, rowIndex };
    }

    // New User -> Pre-check workspace seat limit before creating auth user
    const targetTenantId = actor.isMaster
      ? await resolveEmployeeTenantId(adminClient, { company: effectiveCompany }, null)
      : actor.tenantId;
    try {
      await assertTenantWorkspaceSeatAvailable(adminClient, targetTenantId, {
        incomingCount: 1,
        sampleUser: { tenant_id: targetTenantId, company: effectiveCompany }
      });
    } catch (seatErr) {
      return { success: false, error: seatErr.message, emp_id, emp_name, email, rowIndex };
    }

    // Create auth user + insert user_roles
    const { data: authData, error: authError } = await adminClient.auth.admin.createUser({
      email,
      password,
      email_confirm: true
    });

    if (authError) {
      if (authError.message.includes('already been registered') || authError.status === 422) {
        const { data: userRole } = await adminClient.from('user_roles').select('*').eq('email', email).maybeSingle();
        if (userRole) {
          try {
            assertCanManageTargetUser(actor, userRole);
          } catch (permErr) {
            return { success: false, error: permErr.message, emp_id, emp_name, email, rowIndex };
          }
          await adminClient.from('user_roles').update({
            emp_id, emp_name, emp_department, emp_sub_department, emp_designation,
            emp_mobile, emp_alt_mobile, company: effectiveCompany, work_location_type, work_location_name,
            emp_status: emp_status || 'Active', primary_reporting_person, secondary_reporting_person, hod_person
          }).eq('user_id', userRole.user_id);
          return { success: true, updated: true, emp_id, emp_name, email, rowIndex };
        }
      }
      return { success: false, error: authError.message, emp_id, emp_name, email, rowIndex };
    }

    const regRes = await registerEmployeeDetails(authData.user.id, email, {
      emp_id, emp_name, emp_department, emp_sub_department, emp_designation,
      emp_mobile, emp_alt_mobile, company: effectiveCompany, tenant_id: targetTenantId, work_location_type, work_location_name,
      emp_status: emp_status || 'Active', primary_reporting_person, secondary_reporting_person, hod_person
    });

    if (!regRes.success) {
      return { success: false, error: regRes.error, emp_id, emp_name, email, rowIndex };
    }

    await toggleUserApproval(authData.user.id, true);
    return { success: true, created: true, emp_id, emp_name, email, rowIndex };
  };

  const outcomes = [];
  for (const r of records) {
    outcomes.push(await processOne(r));
  }

  outcomes.forEach(o => {
    if (o.success) {
      if (o.updated) updatedCount++;
      else createdCount++;
    } else {
      failCount++;
    }
    results.push(o);
  });

  return { success: true, createdCount, updatedCount, failCount, results };
}

// CALL CENTER ADMIN ACTIONS
const plivoCredentialsMap = {
  'nsmlrtc3939694880445266':          'nsmlrtc0001@2026',
  'nsmlrtc2657389236553295188':       'nsmlrtc0002@2026',
  'nsmlrtc93506189021999878029640':   'nsmlrtc0003@2026',
  'nsmlrtcwfh7858930679233146509':    'nsmlrtcwfh0001@2026',
  'nsmlrtcwfh50549708164654573585':   'nsmlrtcwfh0002@2026',
  'nsmlrtcwfh44743598016079150111':   'nsmlrtcwfh0003@2026',
  'nsmlrsc6682352866161309':          'nsmlrsc0001@2026',
  'nsmlrsc138629850811621019308':     'nsmlrsc0002@2026',
  'nsmlrsc22284111935640519288335':   'nsmlrsc0003@2026',
  'nsmlrsc7239711313208619777947':    'nsmlrsc0004@2026',
  'admin434792858589734357666520':    'Admin@102023',
  'nsmlrpc60874839457118966':         'nsmlrpc0001@2026',
  'nsmlrpc179667757286621':           'nsmlrpc0002@2026',
};

export async function getCallAdminData(company = null, tenantId = null) {
  const actor = await requireAdminUser({ allowModuleKeys: ['calladmin'] });
  if (!actor.isMaster) {
    company = actor.company;
    tenantId = actor.tenantId;
  }
  const adminClient = getAdminClient();
  const [{ data: endpoints }, { data: agents }, { data: users }] = await Promise.all([
    adminClient.from('agent_endpoint_registry').select('*').order('alias'),
    adminClient.from('call_agents').select('*'),
    adminClient.from('user_roles').select('user_id, company')
  ]);

  const SWAN_COMPANIES = ['nsmlr', 'nstlp', 'nstl', 'new swan group', 'swan agro', 'nse-1', 'nse-2', 'nse-6', 'nscpl', 'nsacpl'];
  const reqLower = String(company || '').toLowerCase().trim();
  const isSwanRequester = !company || SWAN_COMPANIES.includes(reqLower);

  const userCompanyMap = new Map();
  (users || []).forEach(u => {
    if (u.user_id) userCompanyMap.set(u.user_id, String(u.company || '').toLowerCase().trim());
  });

  const scopedAgents = (agents || []).filter(a => {
    const userComp = userCompanyMap.get(a.user_id) || '';
    if (!isSwanRequester) {
      return userComp === reqLower;
    }
    return SWAN_COMPANIES.includes(userComp) || !userComp;
  });

  const scopedAgentIds = new Set(scopedAgents.map(a => a.id));

  const scopedEndpoints = (endpoints || []).filter(ep => {
    if (!isSwanRequester) {
      const aliasOrKey = `${ep.endpoint_key || ''} ${ep.alias || ''}`.toLowerCase();
      const epUser = String(ep.username || '').toLowerCase();
      // Strict exclusion of NSMLR endpoints for non-Swan workspaces
      if (aliasOrKey.includes('nsmlr') || epUser.includes('nsmlr')) {
        return false;
      }
      if (ep.assigned_agent_id && scopedAgentIds.has(ep.assigned_agent_id)) return true;
      const slug = reqLower.replace(/[^a-z0-9]/g, '_');
      const slugShort = slug.split('_')[0];
      return aliasOrKey.includes(reqLower) || (slug && aliasOrKey.includes(slug)) || (slugShort && slugShort.length >= 3 && aliasOrKey.includes(slugShort));
    }
    return true;
  }).map(ep => {
    const un = String(ep.username || '').toLowerCase();
    const agentMatch = (agents || []).find(a => 
      (a.plivo_username && a.plivo_username.toLowerCase() === un) ||
      (a.plivo_endpoint_key && (a.plivo_endpoint_key === ep.endpoint_id || a.plivo_endpoint_key === ep.endpoint_key))
    );
    const pwd = agentMatch?.plivo_password || plivoCredentialsMap[ep.username] || null;
    return {
      ...ep,
      password: pwd
    };
  });

  return { endpoints: scopedEndpoints, agents: scopedAgents };
}

// Resolve administration scope from the signed-in profile, never client-supplied company names.
async function requireCallAdminUser(adminClient, userId, operation = 'edit') {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('Please sign in again.');
  const { data: requester, error } = await adminClient.from('user_roles').select('*').eq('user_id', user.id).maybeSingle();
  if (error || !requester) throw new Error('Could not verify your administrator profile.');
  const permissions = getSubItemPermissions(requester.module_access, requester.role, 'calladmin', 'agents');
  if (!permissions.view || !permissions[operation]) throw new Error('You do not have permission to manage call center agents.');
  const isMaster = ['masteradmin', 'master_admin'].includes(String(requester.role || '').toLowerCase())
    || requester.module_access?.is_master_admin === true
    || String(requester.email || '').toLowerCase() === 'supujacreations@gmail.com';
  let target;
  if (isMaster) {
    const result = await adminClient.from('user_roles').select('*').eq('user_id', userId).maybeSingle();
    if (result.error) throw new Error('Could not verify the employee workspace.');
    target = result.data;
  } else {
    const tenantId = requester.tenant_id || requester.module_access?._tenantId || null;
    target = (await getTeamMembers(requester.company || '', tenantId)).find(member => member.user_id === userId);
  }
  if (!target || String(target.role || '').toLowerCase() === 'customer') {
    throw new Error('This employee is not in your call center workspace.');
  }
  return target;
}

async function requireManagedCallAgent(adminClient, agentId) {
  const { data: agent, error } = await adminClient.from('call_agents').select('*').eq('id', agentId).maybeSingle();
  if (error || !agent?.user_id || String(agent.plivo_username || '').startsWith('system_')) {
    throw new Error('Employee calling profile not found. System settings cannot be changed here.');
  }
  const target = await requireCallAdminUser(adminClient, agent.user_id);
  return { agent, target };
}

export async function addCallAgentAdmin(userId, displayName, company = '') {
  try {
    const adminClient = getAdminClient();
    const target = await requireCallAdminUser(adminClient, userId, 'add');
    const employeeStatus = String(target.emp_status || target.module_access?.emp_status || 'Active').trim().toLowerCase();
    if (employeeStatus !== 'active') return { success: false, error: 'Only active employees can be authorized.' };
    const { data: existing, error: lookupError } = await adminClient.from('call_agents').select('id, is_active').eq('user_id', userId).maybeSingle();
    if (lookupError) throw lookupError;
    if (existing) {
      if (existing.is_active !== false) return { success: true, data: existing };
      return setCallAgentAuthorizationAdmin(existing.id, true);
    }
    const { getWorkspaceCallingSeatQuota } = await import('@/utils/telephonyConfig');
    const quota = await getWorkspaceCallingSeatQuota(target.company || '', target.tenant_id || target.module_access?._tenantId || null);
    if (!quota.canAdd) return { success: false, error: `Calling Seat Limit Reached (${quota.used}/${quota.total} Seats Allocated). Please contact Master Admin to upgrade calling seats.` };
    const { data, error } = await adminClient.from('call_agents').insert({
      user_id: userId,
      display_name: target.emp_name || displayName || 'Agent',
      default_calling_mode: 'browser_webrtc',
      is_active: true,
      status: 'offline'
    }).select().single();
    if (error) throw error;
    return { success: true, data };
  } catch (error) {
    return { success: false, error: error.message || 'Could not authorize this employee.' };
  }
}

export async function saveCallAgentCallerIdAdmin(agentId, callerId) {
  try {
    const adminClient = getAdminClient();
    const { target } = await requireManagedCallAgent(adminClient, agentId);
    const value = callerId == null || callerId === '' ? null : String(callerId).trim();
    if (value && !/^\+[1-9][0-9]{7,14}$/.test(value)) return { success: false, error: 'Select a valid outgoing caller ID.' };
    if (value) {
      const { getWorkspaceTelephonyConfig } = await import('@/utils/telephonyConfig');
      const config = await getWorkspaceTelephonyConfig(target.company || '', target.tenant_id || target.module_access?._tenantId || null);
      if (!config.authId || !config.authToken) throw new Error('Calling credentials are not configured for this workspace.');
      const response = await fetch(`https://api.plivo.com/v1/Account/${encodeURIComponent(config.authId)}/Number/?limit=50`, {
        headers: { Authorization: `Basic ${Buffer.from(`${config.authId}:${config.authToken}`).toString('base64')}` },
        cache: 'no-store', signal: AbortSignal.timeout(10000)
      });
      if (!response.ok) throw new Error('Could not verify the workspace phone numbers. Please retry.');
      const numbers = await response.json();
      if (!(numbers.objects || []).some(number => `+${String(number.number || '').replace(/\D/g, '')}` === value)) {
        return { success: false, error: 'This caller ID is not available in the employee workspace.' };
      }
    }
    const { data, error } = await adminClient.from('call_agents').update({ outgoing_caller_id: value })
      .eq('id', agentId).select('id, outgoing_caller_id').single();
    if (error) {
      if (['42703', 'PGRST204'].includes(error.code)) {
        return { success: false, migrationRequired: true, error: 'Caller-ID storage is not ready. Run migration 34_call_agent_outgoing_caller_id.sql in Supabase SQL Editor, then retry.' };
      }
      throw error;
    }
    if (!data || data.outgoing_caller_id !== value) throw new Error('Caller-ID save could not be verified. Please retry.');
    return { success: true, data };
  } catch (error) {
    return { success: false, error: error.message || 'Could not save the outgoing caller ID.' };
  }
}

export async function setCallAgentAuthorizationAdmin(agentId, authorized) {
  try {
    if (typeof authorized !== 'boolean') throw new Error('Invalid authorization setting.');
    const adminClient = getAdminClient();
    const { agent, target } = await requireManagedCallAgent(adminClient, agentId);
    if (authorized) {
      const status = String(target.emp_status || target.module_access?.emp_status || 'Active').trim().toLowerCase();
      if (status !== 'active') throw new Error('Only active employees can be re-authorized.');
      if (agent.is_active !== false) return { success: true, data: { id: agent.id, is_active: agent.is_active, status: agent.status } };
      const { getWorkspaceCallingSeatQuota } = await import('@/utils/telephonyConfig');
      const quota = await getWorkspaceCallingSeatQuota(target.company || '', target.tenant_id || target.module_access?._tenantId || null);
      if (!quota.canAdd) throw new Error(`Calling seat limit reached (${quota.used}/${quota.total}).`);
    } else {
      const { data: sessions, error } = await adminClient.from('call_sessions').select('id').eq('agent_id', agentId)
        .in('status', ['initiated', 'ringing', 'agent_answered', 'customer_ringing', 'connected']).limit(1);
      if (error) throw new Error('Could not verify active calls. Please retry.');
      if (sessions?.length || ['on_call', 'busy'].includes(agent.status)) {
        throw new Error('This employee has a call in progress. Revoke access after the call ends.');
      }
    }
    let update = adminClient.from('call_agents').update({ is_active: authorized, status: 'offline' }).eq('id', agentId);
    if (typeof agent.is_active === 'boolean') update = update.eq('is_active', agent.is_active);
    const { data, error } = await update.select('id, is_active, status').maybeSingle();
    if (error) throw error;
    if (!data || data.is_active !== authorized) throw new Error('Authorization changed meanwhile. Refresh the list and retry.');
    return { success: true, data };
  } catch (error) {
    return { success: false, error: error.message || 'Could not update call center authorization.' };
  }
}

export async function updateCallAgentAdmin(agentId, updates) {
  const adminClient = getAdminClient();
  await requireManagedCallAgent(adminClient, agentId);

  if (updates.plivo_username !== undefined) {
    if (updates.plivo_username === null) {
      updates.plivo_password = null;
    } else if (updates.plivo_password === undefined) {
      // Only auto-populate from map if the frontend didn't explicitly send a plivo_password
      updates.plivo_password = plivoCredentialsMap[updates.plivo_username] || null;
    }
  }

  const { error } = await adminClient.from('call_agents').update(updates).eq('id', agentId);
  if (error) return { success: false, error: error.message };
  return { success: true };
}

export async function autoProvisionCallAgent(userId, company = '') {
  try {
    const actor = await requireAuthenticatedUser();
    const adminClient = getAdminClient();
    const targetUserId = userId || actor.user.id;
    if (String(targetUserId) !== String(actor.user.id)) {
      await requireCallAdminUser(adminClient, targetUserId, 'add');
    }
    // 1. Check if agent already exists
    const { data: existing } = await adminClient
      .from('call_agents')
      .select('*')
      .eq('user_id', targetUserId)
      .maybeSingle();

    if (existing?.is_active === false) {
      return { success: false, error: 'Your call center access has been revoked. Contact your administrator.' };
    }
    if (existing) {
      return { success: true, data: existing };
    }

    // 2. Fetch user profile from user_roles
    const { data: user } = await adminClient
      .from('user_roles')
      .select('emp_name, emp_mobile, company')
      .eq('user_id', targetUserId)
      .maybeSingle();

    const userComp = (actor.isMaster ? company : actor.company) || user?.company || '';
    const { getWorkspaceCallingSeatQuota } = await import('@/utils/telephonyConfig');
    const quota = await getWorkspaceCallingSeatQuota(userComp);
    if (!quota.canAdd) {
      return {
        success: false,
        error: `Calling Seat Limit Reached (${quota.used}/${quota.total} Seats Allocated). Please contact your workspace administrator to assign a calling seat.`
      };
    }

    const displayName = user?.emp_name || 'Agent';
    const mobile = user?.emp_mobile || null;

    // 3. Insert new agent record
    const { data: created, error } = await adminClient
      .from('call_agents')
      .insert({
        user_id: targetUserId,
        display_name: displayName,
        mobile_number: mobile,
        default_calling_mode: 'browser_webrtc',
        status: 'available',
        is_active: true
      })
      .select()
      .single();

    if (error) {
      console.error('Error auto-provisioning call agent:', error);
      return { success: false, error: error.message };
    }

    return { success: true, data: created };
  } catch (err) {
    console.error('Exception in autoProvisionCallAgent:', err);
    return { success: false, error: err.message };
  }
}

const agentEndpointIdCache = new Map();

// Display metadata only. Never replace the saved SIP key or delay agent setup.
export async function getAgentEndpointId(userId = null) {
  try {
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return { endpointId: null, error: 'Please sign in again.' };
    const targetUserId = userId || user.id;
    const adminClient = getAdminClient();
    if (targetUserId !== user.id) await requireCallAdminUser(adminClient, targetUserId);

    const { data: agent, error } = await adminClient.from('call_agents')
      .select('id, plivo_endpoint_key, plivo_username, plivo_sip_uri').eq('user_id', targetUserId).maybeSingle();
    if (error || !agent) return { endpointId: null, error: 'Agent profile not found.' };
    const savedKey = String(agent.plivo_endpoint_key || '').trim();
    if (/^[0-9]+$/.test(savedKey)) return { endpointId: savedKey, error: null };

    const username = String(agent.plivo_username || agent.plivo_sip_uri?.match(/^sip:([^@]+)@/i)?.[1] || '').trim();
    if (!username) return { endpointId: null, error: null };
    const { data: registry } = await adminClient.from('agent_endpoint_registry')
      .select('endpoint_id').eq('username', username).maybeSingle();
    const registeredId = String(registry?.endpoint_id || '').trim();
    if (/^[0-9]+$/.test(registeredId)) return { endpointId: registeredId, error: null };

    const { data: role, error: roleError } = await adminClient.from('user_roles').select('*')
      .eq('user_id', targetUserId).maybeSingle();
    if (roleError || !role) return { endpointId: null, error: 'Employee workspace could not be verified.' };
    const { getWorkspaceTelephonyConfig } = await import('@/utils/telephonyConfig');
    const config = await getWorkspaceTelephonyConfig(role.company || '', role.tenant_id || role.module_access?._tenantId || null);
    if (!config.authId || !config.authToken) return { endpointId: null, error: null };
    const cacheKey = JSON.stringify([targetUserId, config.authId, username]);
    const cached = agentEndpointIdCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) return { endpointId: cached.endpointId, error: null };

    // A single bounded lookup per assignment; there is no background polling.
    const signal = AbortSignal.timeout(5000);
    const authorization = `Basic ${Buffer.from(`${config.authId}:${config.authToken}`).toString('base64')}`;
    let offset = 0;
    for (let page = 0; page < 100; page += 1) {
      const response = await fetch(`https://api.plivo.com/v1/Account/${encodeURIComponent(config.authId)}/Endpoint/?limit=20&offset=${offset}`, {
        headers: { Authorization: authorization }, cache: 'no-store', signal
      });
      if (!response.ok) break;
      const result = await response.json();
      const endpoints = Array.isArray(result.objects) ? result.objects : [];
      const endpoint = endpoints.find(item => String(item.username || '').trim().toLowerCase() === username.toLowerCase());
      const endpointId = String(endpoint?.endpoint_id || '').trim();
      if (/^[0-9]+$/.test(endpointId)) {
        if (agentEndpointIdCache.size < 256 || agentEndpointIdCache.has(cacheKey)) {
          agentEndpointIdCache.set(cacheKey, { endpointId, expiresAt: Date.now() + 5 * 60 * 1000 });
        }
        return { endpointId, error: null };
      }
      if (!result.meta?.next || !endpoints.length) break;
      offset += endpoints.length;
    }
    return { endpointId: null, error: null };
  } catch {
    return { endpointId: null, error: 'Endpoint ID could not be loaded.' };
  }
}

// Authenticated read for the softphone's independent startup request.
// Keep getAgentProfile's existing API unchanged for other CRM consumers.
export async function getSoftphoneAgentProfile(userId = null) {
  try {
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return { data: null, error: 'Please sign in again.', status: 401 };
    const targetUserId = userId || user.id;
    if (targetUserId !== user.id) {
      try {
        await requireCallAdminUser(getAdminClient(), targetUserId);
      } catch {
        return { data: null, error: 'Access denied.', status: 403 };
      }
    }
    const result = await getAgentProfile(targetUserId);
    if (result.error === 'Agent profile not found') return { data: null, error: null, status: 200 };
    if (result.error) return { data: null, error: 'Softphone profile could not be loaded.', status: 503 };
    return { ...result, status: 200 };
  } catch {
    return { data: null, error: 'Softphone profile could not be loaded.', status: 503 };
  }
}

export async function getAgentProfile(userId) {
  const actor = await requireAuthenticatedUser();
  const adminClient = getAdminClient();
  const targetUserId = userId || actor.user.id;
  if (String(targetUserId) !== String(actor.user.id)) {
    const targetRole = await fetchTargetUserRole(adminClient, targetUserId);
    if (!actor.isAdmin && !actor.isMaster) {
      await requireCallAdminUser(adminClient, targetUserId);
    } else {
      assertCanManageTargetUser(actor, targetRole);
    }
  }
  const { data: agentData, error: agentError } = await adminClient
    .from('call_agents')
    .select('*')
    .eq('user_id', targetUserId)
    .maybeSingle();
    
  if (agentError) return { data: null, error: agentError.message };
  if (!agentData) return { data: null, error: 'Agent profile not found' };
  
  // Keep the existing agent mobile field compatible with other consumers.
  // The softphone landing default comes exclusively from User Manage data.
  agentData.user_landing_mobile = '';
  try {
    let { data: roleData, error: roleError } = await adminClient
      .from('user_roles')
      .select('emp_mobile, emp_alt_mobile, module_access')
      .eq('user_id', targetUserId)
      .maybeSingle();

    // Older databases keep Alternate Mobile inside module_access instead of
    // a dedicated column, matching the User Manage read/write fallback.
    if (roleError?.code === '42703') {
      const legacyRole = await adminClient.from('user_roles')
        .select('emp_mobile, module_access').eq('user_id', targetUserId).maybeSingle();
      roleData = legacyRole.data;
      roleError = legacyRole.error;
    }
    if (roleError) throw new Error('User mobile details could not be loaded.');
      
    if (roleData && roleData.emp_mobile) {
      agentData.mobile_number = roleData.emp_mobile;
    }
    agentData.user_landing_mobile = normalizeIndianPhoneNumber(roleData?.emp_mobile) ||
      normalizeIndianPhoneNumber(roleData?.emp_alt_mobile) ||
      normalizeIndianPhoneNumber(roleData?.module_access?.emp_alt_mobile) || '';
  } catch (err) {
    console.error('Error fetching role details for mobile number:', err);
  }
  
  return { data: agentData, error: null };
}

export async function getRecentCalls(agentId, options = {}) {
  try {
    const actor = await requireAuthenticatedUser();
    const adminClient = getAdminClient();
    if (!actor.isMaster) {
      const { data: agentRow } = await adminClient
        .from('call_agents')
        .select('user_id')
        .eq('id', agentId)
        .maybeSingle();
      if (!agentRow?.user_id) {
        return { data: [], total: 0, error: 'Agent not found' };
      }
      if (String(agentRow.user_id) !== String(actor.user.id)) {
        if (!actor.isAdmin) {
          return { data: [], total: 0, error: 'Forbidden' };
        }
        const targetRole = await fetchTargetUserRole(adminClient, agentRow.user_id);
        assertCanManageTargetUser(actor, targetRole);
      }
    }
    const limit = options.limit !== undefined ? options.limit : 10;
    const offset = options.offset || 0;
    const { startDate, endDate, search } = options;

    let query = adminClient
      .from('call_sessions')
      .select('*', { count: 'exact' })
      .eq('agent_id', agentId);

    if (startDate) {
      query = query.gte('created_at', startDate);
    }
    if (endDate) {
      query = query.lte('created_at', endDate);
    }
    if (search && typeof search === 'string' && search.trim()) {
      const s = search.trim();
      query = query.or(`customer_number.ilike.%${s}%,room_name.ilike.%${s}%`);
    }

    query = query.order('created_at', { ascending: false });

    if (limit !== 'all' && limit !== 10000 && limit > 0) {
      query = query.range(offset, offset + limit - 1);
    }

    const { data, count, error } = await query;
    if (error) {
      console.error('getRecentCalls query error:', error);
      return { data: [], total: 0, error: error.message };
    }
    return { data: data || [], total: count || 0 };
  } catch (err) {
    console.error('getRecentCalls error:', err);
    return { data: [], total: 0, error: err.message };
  }
}

export async function getLeadCallHistory(phoneNumbers = [], options = {}) {
  try {
    const actor = await requireAuthenticatedUser();
    const leadId = options?.leadId ? String(options.leadId).trim() : '';
    const digitsSet = new Set();

    if (Array.isArray(phoneNumbers)) {
      phoneNumbers.forEach(item => {
        if (!item) return;
        // Split only on real multi-number delimiters (NOT spaces, so "+91 98765 43210" stays intact)
        const tokens = String(item).split(/[,;|/\r\n]+/);
        tokens.forEach(tok => {
          const d = tok.replace(/\D/g, '');
          if (d.length >= 10) {
            digitsSet.add(d.slice(-10));
          }
        });
      });
    }

    const unique10Digits = Array.from(digitsSet);
    if (unique10Digits.length === 0 && !leadId) {
      return { success: true, data: [] };
    }

    const adminClient = getAdminClient();
    let plivoCalls = [];

    if (unique10Digits.length > 0) {
      const ilikeOr = unique10Digits.map(d => `customer_number.ilike.%${d}%`).join(',');
      let query = adminClient
        .from('call_sessions')
        .select('id, room_name, customer_number, call_direction, status, start_time, end_time, customer_answer_time, talk_duration_sec, ringing_duration_sec, hangup_cause, recording_url, created_at, user_id, call_agents(display_name, user_id)')
        .or(ilikeOr)
        .order('created_at', { ascending: false })
        .limit(50);

      const { data, error } = await query;
      if (error) {
        console.error('Error fetching lead call history:', error);
        return { success: false, error: error.message, data: [] };
      }

      const targetSet = new Set(unique10Digits);
      const rawMatched = (data || []).filter(row => {
        const cleanCust = String(row.customer_number || '').replace(/\D/g, '').slice(-10);
        return Boolean(cleanCust && targetSet.has(cleanCust));
      });

      let agentTenantMap = new Map();
      if (!actor?.isMaster && actor?.tenantId && rawMatched.length > 0) {
        const agentUserIds = Array.from(new Set(
          rawMatched.map(r => r.call_agents?.user_id || r.user_id).filter(Boolean)
        ));
        if (agentUserIds.length > 0) {
          const { data: agentRoles } = await adminClient
            .from('user_roles')
            .select('user_id, email, company, tenant_id, module_access')
            .in('user_id', agentUserIds);
          (agentRoles || []).forEach(r => {
            if (r?.user_id) {
              agentTenantMap.set(String(r.user_id), resolveUserTenantId(r, r.email));
            }
          });
        }
      }

      plivoCalls = rawMatched.filter(row => {
        if (!actor?.isMaster && actor?.tenantId) {
          const agentUid = row.call_agents?.user_id || row.user_id;
          const resolvedTenant = agentUid ? agentTenantMap.get(String(agentUid)) : null;
          if (resolvedTenant && String(resolvedTenant) !== String(actor.tenantId)) {
            return false;
          }
        }
        return true;
      });
    }

    // Also merge AI Voice Call Center logs if any exist for this lead or phone numbers
    let aiCalls = [];
    if (leadId || unique10Digits.length > 0) {
      try {
        const aiOrParts = [];
        if (leadId) aiOrParts.push(`lead_id.eq.${leadId}`);
        unique10Digits.forEach(d => {
          aiOrParts.push(`receiver_number.ilike.%${d}%`);
          aiOrParts.push(`caller_number.ilike.%${d}%`);
        });
        if (aiOrParts.length > 0) {
          let aiQuery = adminClient
            .from('ai_call_logs')
            .select('id, lead_id, caller_number, receiver_number, call_status, call_result, duration_seconds, ai_summary, recording_url, created_at, tenant_id')
            .or(aiOrParts.join(','))
            .order('created_at', { ascending: false })
            .limit(30);
          if (!actor?.isMaster && actor?.tenantId) {
            aiQuery = aiQuery.eq('tenant_id', actor.tenantId);
          }
          const { data: aiRows } = await aiQuery;
          if (Array.isArray(aiRows)) {
            aiCalls = aiRows.map(ai => ({
              id: `ai_${ai.id}`,
              customer_number: ai.receiver_number || ai.caller_number || '',
              call_direction: 'ai_outbound',
              status: ai.call_status || ai.call_result || 'completed',
              start_time: ai.created_at,
              talk_duration_sec: Number(ai.duration_seconds) || 0,
              ringing_duration_sec: 0,
              hangup_cause: ai.call_result || ai.call_status || 'ai_call',
              recording_url: ai.recording_url || null,
              created_at: ai.created_at,
              is_ai_call: true,
              ai_summary: ai.ai_summary || '',
              call_agents: { display_name: 'AI Voice Agent' }
            }));
          }
        }
      } catch (_) {}
    }

    const merged = [...plivoCalls, ...aiCalls].sort(
      (a, b) => new Date(b.created_at || b.start_time || 0) - new Date(a.created_at || a.start_time || 0)
    );

    return { success: true, data: merged };
  } catch (err) {
    console.error('Exception in getLeadCallHistory:', err);
    return { success: false, error: err.message, data: [] };
  }
}


export async function moveToTrashUser(userId) {
  return await updateEmpStatus(userId, 'Trash');
}

export async function restoreUserFromTrash(userId, targetStatus = 'Active') {
  return await updateEmpStatus(userId, targetStatus);
}

export async function deleteUserAdmin(userId) {
  const actor = await requireAdminUser({ allowModuleKeys: ['user_management_new', 'team'], requireWrite: true });
  if (String(userId) === String(actor.user.id)) {
    return { success: false, error: 'You cannot delete your own account.' };
  }
  const adminClient = getAdminClient();
  const target = await fetchTargetUserRole(adminClient, userId);
  assertCanManageTargetUser(actor, target);

  // 1. Delete from user_roles
  const { error: roleError } = await adminClient
    .from('user_roles')
    .delete()
    .eq('user_id', userId);

  if (roleError) {
    console.error('Error deleting from user_roles:', roleError);
    return { success: false, error: roleError.message };
  }

  // 2. Delete from auth.users via admin API
  try {
    const { error: authError } = await adminClient.auth.admin.deleteUser(userId);
    if (authError) {
      console.warn('Warning: Could not delete from auth.users:', authError.message);
    }
  } catch (err) {
    console.warn('Auth user delete warning:', err);
  }

  try {
    await logAuditAction('Delete User', `Permanently deleted user account ID: ${userId}`);
  } catch (e) {
    console.error('Audit Log failed', e);
  }

  return { success: true };
}

export async function cleanupDummyImportAccounts() {
  await requireMasterAdmin();
  const adminClient = getAdminClient();
  const { data: allUsers, error } = await adminClient
    .from('user_roles')
    .select('user_id, email, emp_id, emp_name, role');

  if (error || !allUsers) return { success: false, error: error?.message || 'Failed to fetch users' };

  // Find auto-generated dummy accounts (matching {digits}@swanagro.in or emp_{digits}@swanagro.in)
  const dummyAccounts = allUsers.filter(u => {
    if (u.role === 'admin' || u.role === 'Admin') return false;
    const email = (u.email || '').trim().toLowerCase();
    return /^[0-9]+@swanagro\.in$/.test(email) || /^emp_?[0-9]+@swanagro\.in$/.test(email);
  });

  if (dummyAccounts.length === 0) {
    return { success: true, count: 0, message: 'No dummy accounts found.' };
  }

  let deletedCount = 0;
  for (const account of dummyAccounts) {
    await deleteUserAdmin(account.user_id);
    deletedCount++;
  }

  return { success: true, count: deletedCount, message: `Successfully deleted ${deletedCount} dummy test accounts.` };
}

// =========================================================================
// PASSWORD RESET & EMAIL OTP AUTH ACTIONS
// =========================================================================

// In-memory OTP storage with 10-minute automatic TTL
const OTP_STORE = global.__SWAN_OTP_CACHE || new Map();
if (!global.__SWAN_OTP_CACHE) global.__SWAN_OTP_CACHE = OTP_STORE;

export async function toggleSelfPasswordReset(userId, currentStatus) {
  const actor = await requireAdminUser({ allowModuleKeys: ['user_management_new', 'team'], requireWrite: true });
  const adminClient = getAdminClient();
  const target = await fetchTargetUserRole(adminClient, userId);
  assertCanManageTargetUser(actor, target);
  const nextStatus = !currentStatus;

  const { error } = await adminClient
    .from('user_roles')
    .update({ can_self_reset_password: nextStatus })
    .eq('user_id', userId);

  if (error) {
    // Fallback inside module_access
    const { data: userRole } = await adminClient
      .from('user_roles')
      .select('module_access')
      .eq('user_id', userId)
      .single();

    const existingAccess = userRole?.module_access || {};
    const updatedAccess = { ...existingAccess, can_self_reset_password: nextStatus };
    await adminClient
      .from('user_roles')
      .update({ module_access: updatedAccess })
      .eq('user_id', userId);
  }

  try {
    await logAuditAction(
      'Toggle Self Password Reset',
      `${nextStatus ? 'Enabled' : 'Disabled'} self password reset permission for user ID: ${userId}`
    );
  } catch (_) {}

  return { success: true, can_self_reset_password: nextStatus };
}

export async function requestPasswordResetOtp(email) {
  const cleanEmail = (email || '').trim().toLowerCase();
  if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail) || cleanEmail.length > 254) {
    return { success: false, error: 'Please provide a valid email address.' };
  }

  const rate = checkRateLimit(`reset_otp_req:${cleanEmail}`, { maxRequests: 5, windowMs: 10 * 60 * 1000 });
  if (!rate.allowed) {
    return { success: false, error: `Too many OTP requests. Please wait ${rate.retryAfterSec}s before trying again.` };
  }

  const adminClient = getAdminClient();
  const emailFilter = safeEmailIlike(cleanEmail);

  // Find user by email
  const { data: user, error } = await adminClient
    .from('user_roles')
    .select('*')
    .or(`email.ilike.${emailFilter},emp_official_mail_id.ilike.${emailFilter}`)
    .maybeSingle();

  const exactMatch = [user?.email, user?.emp_official_mail_id].some(
    (addr) => typeof addr === 'string' && addr.trim().toLowerCase() === cleanEmail
  );
  if (error || !user || !exactMatch) {
    return { success: false, error: 'No employee account found with this email address.' };
  }

  // Check if self-reset is permitted - strictly opt-in (default false)
  const isAllowed = user.can_self_reset_password === true || user.module_access?.can_self_reset_password === true;
  const isAdmin = user.role === 'admin' || user.role === 'Admin';

  if (!isAllowed && !isAdmin) {
    return {
      success: false,
      error: 'Self password reset is disabled for your account. Please contact your CRM Administrator.'
    };
  }

  // Generate cryptographically secure 6-digit OTP
  const otp = randomInt(100000, 1000000).toString();
  const expiresAt = Date.now() + 10 * 60 * 1000; // 10 minutes

  OTP_STORE.set(cleanEmail, {
    otp,
    userId: user.user_id,
    expiresAt,
    attempts: 0
  });

  // Send email via SuPuja Creations Admin SMTP
  const sendRes = await sendAdminAccountEmailOtp(
    cleanEmail,
    otp,
    'password_reset_otp',
    {
      name: user.emp_name || 'User',
      email: cleanEmail,
      company: 'SPC Workplace'
    }
  );

  if (!sendRes.success) {
    return { success: false, error: 'Failed to send OTP email: ' + sendRes.error };
  }

  return { success: true, message: 'A 6-digit security OTP has been sent to your email.' };
}

export async function verifyPasswordResetOtpAndSetPassword(email, otp, newPassword) {
  const cleanEmail = (email || '').trim().toLowerCase();
  const cleanOtp = (otp || '').trim();

  if (!cleanEmail || !cleanOtp || !newPassword) {
    return { success: false, error: 'All fields are required.' };
  }

  const rate = checkRateLimit(`reset_otp_verify:${cleanEmail}`, { maxRequests: 10, windowMs: 10 * 60 * 1000 });
  if (!rate.allowed) {
    return { success: false, error: `Too many verification attempts. Please wait ${rate.retryAfterSec}s.` };
  }

  if (newPassword.length < 6) {
    return { success: false, error: 'Password must be at least 6 characters.' };
  }

  const record = OTP_STORE.get(cleanEmail);
  if (!record) {
    return { success: false, error: 'No active OTP request found. Please request a new OTP.' };
  }

  if (Date.now() > record.expiresAt) {
    OTP_STORE.delete(cleanEmail);
    return { success: false, error: 'OTP has expired. Please request a new one.' };
  }

  if (record.otp !== cleanOtp) {
    record.attempts = (record.attempts || 0) + 1;
    if (record.attempts >= 5) {
      OTP_STORE.delete(cleanEmail);
      return { success: false, error: 'Too many incorrect attempts. Please request a new OTP.' };
    }
    return { success: false, error: 'Invalid verification code. Please check and try again.' };
  }

  // Update password in Supabase Auth
  const adminClient = getAdminClient();
  try {
    const { error: authError } = await adminClient.auth.admin.updateUserById(
      record.userId,
      { password: newPassword }
    );

    if (authError) {
      return { success: false, error: 'Error updating password: ' + authError.message };
    }

    // Clear OTP from store
    OTP_STORE.delete(cleanEmail);

    try {
      await logAuditAction({
        action: 'Password Reset via OTP',
        target: `User ${cleanEmail} reset their password via Email OTP`,
        userEmail: cleanEmail,
        userId: record.userId
      });
    } catch (_) {}

    return { success: true, message: 'Password updated successfully! You can now sign in.' };
  } catch (err) {
    return { success: false, error: err.message };
  }
}

export async function sendAdminPasswordResetLink(userId) {
  const actor = await requireAdminUser({ allowModuleKeys: ['user_management_new', 'team'], requireWrite: true });
  const adminClient = getAdminClient();
  const user = await fetchTargetUserRole(adminClient, userId);
  assertCanManageTargetUser(actor, user);

  if (!user) {
    return { success: false, error: 'User not found.' };
  }

  const email = user.email || user.emp_official_mail_id;
  if (!email) {
    return { success: false, error: 'User does not have an official email address.' };
  }

  const otp = randomInt(100000, 1000000).toString();
  const expiresAt = Date.now() + 24 * 60 * 60 * 1000; // 24 hours

  OTP_STORE.set(email.toLowerCase(), {
    otp,
    userId: user.user_id,
    expiresAt,
    attempts: 0
  });

  const sendRes = await sendAdminAccountEmailOtp(
    email,
    otp,
    'welcome_employee',
    {
      name: user.emp_name || 'Employee',
      emp_id: user.emp_id || '',
      email: email,
      reset_link: `${process.env.NEXT_PUBLIC_SITE_URL || 'http://localhost:3000'}/login?mode=reset&email=${encodeURIComponent(email)}&code=${otp}`
    }
  );

  if (!sendRes.success) {
    return { success: false, error: sendRes.error };
  }

  try {
    await logAuditAction(
      'Send Password Setup Email',
      `Sent password setup/reset email to ${user.emp_name || email} (${email})`
    );
  } catch (_) {}

  return { success: true, message: `Password setup email sent to ${email}!` };
}

/**
 * Request OTP for passwordless email login
 */
export async function requestLoginOtp(email) {
  const cleanEmail = (email || '').trim().toLowerCase();
  if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail) || cleanEmail.length > 254) {
    return { success: false, error: 'Please provide a valid official email address.' };
  }

  const rate = checkRateLimit(`login_otp_req:${cleanEmail}`, { maxRequests: 5, windowMs: 10 * 60 * 1000 });
  if (!rate.allowed) {
    return { success: false, error: `Too many login OTP requests. Please wait ${rate.retryAfterSec}s.` };
  }

  const adminClient = getAdminClient();
  const emailFilter = safeEmailIlike(cleanEmail);

  // Find user by email in user_roles
  const { data: user, error } = await adminClient
    .from('user_roles')
    .select('*')
    .or(`email.ilike.${emailFilter},emp_official_mail_id.ilike.${emailFilter}`)
    .maybeSingle();

  const exactMatch = [user?.email, user?.emp_official_mail_id].some(
    (addr) => typeof addr === 'string' && addr.trim().toLowerCase() === cleanEmail
  );
  if (error || !user || !exactMatch) {
    return { success: false, error: 'No workplace account found with this email. Please register or contact administrator.' };
  }

  // Check approval
  if (user.is_approved === false && user.role !== 'admin' && user.role !== 'Admin') {
    return { success: false, error: 'Your account is pending administrator approval before you can sign in.' };
  }

  // Generate Supabase Auth magiclink token_hash
  const targetEmail = user.email || user.emp_official_mail_id || cleanEmail;
  const { data: linkData, error: linkError } = await adminClient.auth.admin.generateLink({
    type: 'magiclink',
    email: targetEmail
  });

  if (linkError || !linkData?.properties?.hashed_token) {
    console.error('Failed to generate auth token link:', linkError);
    return { success: false, error: 'Authentication service temporarily unavailable. Please sign in with password.' };
  }

  // Generate cryptographically secure 6-digit user-facing OTP
  const otp = randomInt(100000, 1000000).toString();
  const expiresAt = Date.now() + 10 * 60 * 1000; // 10 minutes

  OTP_STORE.set(`login_${cleanEmail}`, {
    otp,
    userId: user.user_id,
    tokenHash: linkData.properties.hashed_token,
    expiresAt,
    attempts: 0
  });

  // Send email via SuPuja Creations Admin SMTP
  const sendRes = await sendAdminAccountEmailOtp(
    cleanEmail,
    otp,
    'login_otp',
    {
      name: user.emp_name || 'User',
      email: cleanEmail,
      company: 'SPC Workplace'
    }
  );

  if (!sendRes.success) {
    return { success: false, error: 'Failed to send OTP email: ' + sendRes.error };
  }

  return { 
    success: true, 
    message: `A 6-digit login code has been sent to ${cleanEmail}.` 
  };
}

/**
 * Verify OTP for passwordless email login
 */
export async function verifyLoginOtp(email, otp) {
  const cleanEmail = (email || '').trim().toLowerCase();
  const cleanOtp = (otp || '').trim();

  if (!cleanEmail || !cleanOtp) {
    return { success: false, error: 'Email and 6-digit OTP are required.' };
  }

  const rate = checkRateLimit(`login_otp_verify:${cleanEmail}`, { maxRequests: 10, windowMs: 10 * 60 * 1000 });
  if (!rate.allowed) {
    return { success: false, error: `Too many verification attempts. Please wait ${rate.retryAfterSec}s.` };
  }

  const key = `login_${cleanEmail}`;
  const record = OTP_STORE.get(key);

  if (!record) {
    return { success: false, error: 'No active login OTP found. Please request a new code.' };
  }

  if (Date.now() > record.expiresAt) {
    OTP_STORE.delete(key);
    return { success: false, error: 'Login OTP has expired. Please request a new code.' };
  }

  if (record.otp !== cleanOtp) {
    record.attempts = (record.attempts || 0) + 1;
    if (record.attempts >= 5) {
      OTP_STORE.delete(key);
      return { success: false, error: 'Too many incorrect attempts. Please request a new OTP.' };
    }
    return { success: false, error: 'Invalid verification code. Please check and re-enter.' };
  }

  const tokenHash = record.tokenHash;
  OTP_STORE.delete(key);

  return {
    success: true,
    tokenHash,
    message: 'OTP verified successfully!'
  };
}

/**
 * Impersonate a user (Admin only)
 * Generates a secure session token to log in as the target user.
 */
export async function impersonateUserAdmin(targetUserId) {
  try {
    const actor = await requireAdminUser();
    if (!actor.isMaster && !actor.isAdmin) {
      return { success: false, error: 'Permission denied. Only administrators can log in as other users.' };
    }

    const adminClient = getAdminClient();
    // Retrieve target user including tenant/module_access for cross-tenant & Master Admin shield
    const { data: targetUser, error: targetError } = await adminClient
      .from('user_roles')
      .select('user_id, email, emp_official_mail_id, emp_name, role, emp_id, emp_department, emp_designation, company, tenant_id, module_access')
      .eq('user_id', targetUserId)
      .maybeSingle();

    if (targetError || !targetUser) {
      return { success: false, error: 'Target employee not found.' };
    }

    assertCanManageTargetUser(actor, targetUser, { allowCustomer: false });

    const callerRole = actor.roleRow;
    const user = actor.user;

    const targetEmail = targetUser.email || targetUser.emp_official_mail_id;
    if (!targetEmail) {
      return { success: false, error: 'Target employee does not have a registered email.' };
    }

    // Generate magic link / token hash
    const linkRes = await adminClient.auth.admin.generateLink({
      type: 'magiclink',
      email: targetEmail
    });

    // Generate admin restore token so admin can seamlessly switch back
    const adminEmail = callerRole?.email || user.email;
    let adminRestoreToken = null;
    if (adminEmail) {
      const adminLinkRes = await adminClient.auth.admin.generateLink({
        type: 'magiclink',
        email: adminEmail
      });
      adminRestoreToken = adminLinkRes.data?.properties?.hashed_token || null;
    }

    // Activate target user session in user_sessions to clear any stale termination
    try {
      await adminClient.from('user_sessions')
        .update({ is_active: true, last_active: new Date().toISOString() })
        .eq('user_id', targetUserId);
    } catch (sessionErr) {
      console.error('Failed to pre-activate user session:', sessionErr);
    }

    // Save temporary one-time impersonation key (expires in 5 min, single use)
    const oneTimeKey = saveImpersonateToken({
      tokenHash: linkRes.data.properties.hashed_token,
      adminRestoreToken,
      name: targetUser.emp_name || targetEmail,
      role: targetUser.role || 'agent'
    });

    // Log audit event
    await logAuditAction(
      'User Impersonation',
      `Admin (${callerRole?.emp_name || user.email}) logged in as user: ${targetUser.emp_name || targetEmail} (Role: ${targetUser.role}, ID: ${targetUser.emp_id || targetUserId})`
    );

    return {
      success: true,
      key: oneTimeKey,
      tokenHash: linkRes.data.properties.hashed_token,
      adminRestoreToken,
      email: targetEmail,
      empName: targetUser.emp_name || targetEmail,
      empId: targetUser.emp_id || '',
      empDesignation: targetUser.emp_designation || '',
      empDepartment: targetUser.emp_department || '',
      role: targetUser.role || 'agent',
      targetUserId: targetUser.user_id
    };
  } catch (err) {
    console.error('Error in impersonateUserAdmin:', err);
    return { success: false, error: err.message || 'An unexpected error occurred during user impersonation.' };
  }
}

/**
 * Restore Admin session using a valid restore token
 */
export async function restoreAdminSession(restoreToken) {
  try {
    if (!restoreToken) {
      return { success: false, error: 'No restore token provided.' };
    }

    const supabase = await createClient();
    const { data, error } = await supabase.auth.verifyOtp({
      token_hash: restoreToken,
      type: 'magiclink'
    });

    if (error || !data?.session) {
      return { success: false, error: error?.message || 'Failed to restore admin session.' };
    }

    await logAuditAction('Restore Admin Session', 'Admin session successfully restored after impersonation');

    return { success: true, message: 'Admin session restored successfully!' };
  } catch (err) {
    console.error('Error restoring admin session:', err);
    return { success: false, error: err.message || 'An unexpected error occurred.' };
  }
}

/**
 * Grant Smart Checklist (My Checklists) & Delegation Tasks (To Me, By Me) to all approved users
 */
export async function grantChecklistAndDelegationToAllApprovedUsers() {
  await requireMasterAdmin();
  const adminClient = getAdminClient();
  try {
    const { data: users, error } = await adminClient
      .from('user_roles')
      .select('user_id, emp_name, email, role, module_access, is_approved')
      .eq('is_approved', true);

    if (error) throw error;

    let updatedCount = 0;
    for (const u of (users || [])) {
      const currentAccess = u.module_access || {};
      const isRoleAdminOrMgr = ['admin', 'Admin', 'manager', 'hod'].includes(u.role);

      // Checklist module access
      const existingChecklist = currentAccess.checklist || {};
      const existingChecklistSubs = existingChecklist.sub_items || {};
      const checklistAccess = {
        view: true,
        add: true,
        edit: true,
        delete: existingChecklist.delete === true || isRoleAdminOrMgr,
        sub_items: {
          ...existingChecklistSubs,
          my_checklists: { view: true, add: true, edit: true, delete: false },
          templates: existingChecklistSubs.templates !== undefined ? existingChecklistSubs.templates : { view: isRoleAdminOrMgr, add: isRoleAdminOrMgr, edit: isRoleAdminOrMgr, delete: isRoleAdminOrMgr },
          compliance: existingChecklistSubs.compliance !== undefined ? existingChecklistSubs.compliance : { view: isRoleAdminOrMgr, add: isRoleAdminOrMgr, edit: isRoleAdminOrMgr, delete: false }
        }
      };

      // Delegation module access
      const existingDelegation = currentAccess.delegation || {};
      const existingDelegationSubs = existingDelegation.sub_items || {};
      const delegationAccess = {
        view: true,
        add: true,
        edit: true,
        delete: existingDelegation.delete === true || isRoleAdminOrMgr,
        sub_items: {
          ...existingDelegationSubs,
          dashboard: { view: true, add: true, edit: true, delete: false },
          to_me: { view: true, add: true, edit: true, delete: false },
          by_me: { view: true, add: true, edit: true, delete: false },
          all: existingDelegationSubs.all !== undefined ? existingDelegationSubs.all : { view: isRoleAdminOrMgr, add: isRoleAdminOrMgr, edit: isRoleAdminOrMgr, delete: false }
        }
      };

      const updatedModuleAccess = {
        ...currentAccess,
        checklist: checklistAccess,
        delegation: delegationAccess
      };

      const { error: updateErr } = await adminClient
        .from('user_roles')
        .update({ module_access: updatedModuleAccess })
        .eq('user_id', u.user_id);

      if (!updateErr) updatedCount++;
    }

    return { success: true, updatedCount, totalApprovedUsers: (users || []).length };
  } catch (err) {
    console.error('Error granting checklist and delegation access:', err);
    return { success: false, error: err.message };
  }
}



