import { createClient as createAdminClient } from '@supabase/supabase-js';
import { createClient as createServerSessionClient } from '@/utils/supabase/server';
import { getReportingTeam, getHodTeam } from '@/utils/reportingHierarchy';
import { getModulePermissions } from '@/utils/permissionUtils';
import { AuthGuardError, resolveUserTenantId } from '@/lib/serverAuthGuard';

export const DEFAULT_SWAN_TENANT_UUID = '00000000-0000-0000-0000-000000000001';

export const TENANT_UUID_MAP = {
  TNT00001: '0a37b8e8-1c28-4e19-8891-951fc3f8f8af',
  TNT00002: DEFAULT_SWAN_TENANT_UUID,
  TNT00003: '922d3e72-6588-457f-a562-4f1bdbf10d98'
};

export const UUID_TO_TENANT_CODE = {
  '0a37b8e8-1c28-4e19-8891-951fc3f8f8af': 'TNT00001',
  '00000000-0000-0000-0000-000000000001': 'TNT00002',
  '922d3e72-6588-457f-a562-4f1bdbf10d98': 'TNT00003'
};

const SWAN_ALIASES = new Set([
  'tnt00002',
  '00000000-0000-0000-0000-000000000001',
  'swan',
  'new swan',
  'new swan group',
  'new_swan_group',
  'swan agro',
  'nsmlr',
  'nstlp',
  'nstl',
  'nse',
  'nse-1',
  'nse-2',
  'nse-6',
  'nscpl',
  'nsacpl',
  ''
]);

const MASTER_EMAILS = new Set(['supujacreations@gmail.com', 'admin@newswangroup.com']);
const ADMIN_ROLES = new Set(['admin', 'superadmin', 'super_admin', 'tenant_admin', 'masteradmin', 'master_admin']);
const INACTIVE_STATUSES = new Set(['inactive', 'in_active', 'terminated', 'resigned', 'trash', 'deleted', 'suspended']);
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function getAiAdminSupabase() {
  return createAdminClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY,
    { auth: { persistSession: false, autoRefreshToken: false } }
  );
}

export function isUuid(value) {
  return Boolean(value && UUID_REGEX.test(String(value).trim()));
}

export function getTodayIstDate() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
}

export function getIstDateRange(dateStr, endDateStr = null) {
  const datePattern = /^\d{4}-\d{2}-\d{2}$/;
  const today = getTodayIstDate();
  const targetDate = dateStr && datePattern.test(String(dateStr).trim()) ? String(dateStr).trim() : today;
  const endDate = endDateStr && datePattern.test(String(endDateStr).trim()) ? String(endDateStr).trim() : targetDate;
  const safeStart = targetDate <= endDate ? targetDate : endDate;
  const safeEnd = targetDate <= endDate ? endDate : targetDate;

  return {
    targetDate: safeStart,
    endDate: safeEnd,
    startUtc: new Date(`${safeStart}T00:00:00+05:30`).toISOString(),
    endUtc: new Date(`${safeEnd}T23:59:59.999+05:30`).toISOString()
  };
}

export function getIstNowFormatted() {
  return new Date().toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true
  });
}

export function formatIstTime(isoValue) {
  if (!isoValue) return 'N/A';
  const d = new Date(isoValue);
  if (Number.isNaN(d.getTime())) return 'N/A';
  return d.toLocaleTimeString('en-IN', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true
  });
}

export function formatIstDateTime(isoValue) {
  if (!isoValue) return 'N/A';
  const d = new Date(isoValue);
  if (Number.isNaN(d.getTime())) return 'N/A';
  return d.toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true
  });
}

export async function resolveAiTenantContext(supabase, rawTenantOrCompany, userRoleRow = null) {
  const candidates = [
    rawTenantOrCompany,
    userRoleRow?.tenant_id,
    userRoleRow?.module_access?._tenantId,
    userRoleRow?.company
  ].map(v => String(v || '').trim()).filter(Boolean);

  for (const raw of candidates) {
    const upper = raw.toUpperCase();
    const lower = raw.toLowerCase();

    if (TENANT_UUID_MAP[upper]) {
      const dbTenantId = TENANT_UUID_MAP[upper];
      return {
        dbTenantId,
        tenantCode: upper,
        companyName: userRoleRow?.company || raw,
        companyLower: lower,
        isSwanWorkspace: dbTenantId === DEFAULT_SWAN_TENANT_UUID
      };
    }

    if (lower.includes('supuja') || lower === 'tnt00001') {
      return {
        dbTenantId: TENANT_UUID_MAP.TNT00001,
        tenantCode: 'TNT00001',
        companyName: userRoleRow?.company || 'SuPuja Creations',
        companyLower: lower,
        isSwanWorkspace: false
      };
    }

    if (lower.includes('testing') || lower === 'tnt00003') {
      return {
        dbTenantId: TENANT_UUID_MAP.TNT00003,
        tenantCode: 'TNT00003',
        companyName: userRoleRow?.company || 'Testing New Swan Group',
        companyLower: lower,
        isSwanWorkspace: false
      };
    }

    if (SWAN_ALIASES.has(lower) || lower.includes('swan') || lower.includes('nsmlr') || lower.includes('nstl')) {
      return {
        dbTenantId: DEFAULT_SWAN_TENANT_UUID,
        tenantCode: 'TNT00002',
        companyName: userRoleRow?.company || 'New Swan Group',
        companyLower: lower,
        isSwanWorkspace: true
      };
    }

    if (isUuid(raw)) {
      let tenantCode = UUID_TO_TENANT_CODE[raw] || '';
      let tenantName = userRoleRow?.company || raw;
      try {
        const { data: tenantRow } = await supabase
          .from('tenants')
          .select('id, tenant_code, name')
          .eq('id', raw)
          .maybeSingle();
        if (tenantRow) {
          tenantCode = tenantRow.tenant_code || tenantCode;
          tenantName = tenantRow.name || tenantName;
        }
      } catch (_) {}

      return {
        dbTenantId: raw,
        tenantCode: tenantCode || raw,
        companyName: tenantName,
        companyLower: String(tenantName || '').toLowerCase(),
        isSwanWorkspace: raw === DEFAULT_SWAN_TENANT_UUID
      };
    }
  }

  return {
    dbTenantId: DEFAULT_SWAN_TENANT_UUID,
    tenantCode: 'TNT00002',
    companyName: userRoleRow?.company || 'New Swan Group',
    companyLower: String(userRoleRow?.company || 'swan').toLowerCase(),
    isSwanWorkspace: true
  };
}

function isSwanIdentifier(val) {
  const lower = String(val || '').trim().toLowerCase();
  if (!lower) return true;
  if (SWAN_ALIASES.has(lower)) return true;
  return lower.includes('swan') || lower.includes('nsmlr') || lower.includes('nstl') || lower.includes('nse');
}

export function rowMatchesWorkspace(row, ctxOrTenant) {
  if (!row || !ctxOrTenant) return true;
  const tenant = ctxOrTenant?.tenant || ctxOrTenant;
  if (!tenant) return true;

  const workspaceUsers = Array.isArray(ctxOrTenant?.workspaceUsers) ? ctxOrTenant.workspaceUsers : null;
  const hasTenantProp = Object.prototype.hasOwnProperty.call(row, 'tenant_id') || Boolean(row.module_access?._tenantId);
  const rowTenant = row.tenant_id || row.module_access?._tenantId || null;
  const rowCompany = row.company ?? row.our_company ?? null;
  const rowCompanyLower = rowCompany != null ? String(rowCompany).trim().toLowerCase() : '';

  if (tenant.isSwanWorkspace) {
    if (rowTenant && rowTenant !== tenant.dbTenantId) {
      return false;
    }
    if (rowCompanyLower) {
      if (rowCompanyLower.includes('supuja') || rowCompanyLower.includes('tnt00001') ||
          rowCompanyLower.includes('testing') || rowCompanyLower.includes('tnt00003')) {
        return false;
      }
      return isSwanIdentifier(rowCompanyLower);
    }
    return true;
  }

  if (rowTenant) {
    return rowTenant === tenant.dbTenantId;
  }
  if (rowCompanyLower) {
    return rowCompanyLower === String(tenant.tenantCode || '').toLowerCase() ||
      Boolean(tenant.companyLower && rowCompanyLower.includes(tenant.companyLower));
  }
  if (!hasTenantProp && rowCompany == null && workspaceUsers && workspaceUsers.length > 0) {
    const uid = row.user_id ? String(row.user_id) : '';
    const email = row.email ? String(row.email).trim().toLowerCase() : '';
    const empName = (row.emp_name || row.created_by) ? String(row.emp_name || row.created_by).trim().toLowerCase() : '';
    return workspaceUsers.some(u =>
      (uid && String(u.user_id) === uid) ||
      (email && String(u.email || '').trim().toLowerCase() === email) ||
      (empName && String(u.emp_name || '').trim().toLowerCase() === empName)
    );
  }
  return false;
}

export async function safeTenantQuery(supabase, tableName, selectCols, ctxOrTenant, buildExtra = null) {
  const tenant = ctxOrTenant?.tenant || ctxOrTenant || {};
  const isColError = (err) => {
    if (!err) return false;
    const code = String(err.code || '').toUpperCase();
    const msg = String(err.message || '').toLowerCase();
    return ['42703', 'PGRST204'].includes(code) || msg.includes('column') || msg.includes('does not exist') || msg.includes('schema cache');
  };

  const runAttempt = async (cols, filterTenantSql) => {
    let q = supabase.from(tableName).select(cols);
    if (typeof buildExtra === 'function') {
      q = buildExtra(q);
    }
    if (filterTenantSql && !tenant.isSwanWorkspace && tenant.dbTenantId) {
      q = q.eq('tenant_id', tenant.dbTenantId);
    }
    return await q;
  };

  try {
    let res = await runAttempt(selectCols, true);
    if (res.error && isColError(res.error)) {
      res = await runAttempt(selectCols, false);
    }
    if (res.error && selectCols !== '*' && isColError(res.error)) {
      res = await runAttempt('*', !tenant.isSwanWorkspace);
      if (res.error && isColError(res.error)) {
        res = await runAttempt('*', false);
      }
    }
    if (res.error) {
      return { data: [], error: res.error };
    }
    return { data: (res.data || []).filter(r => rowMatchesWorkspace(r, ctxOrTenant)), error: null };
  } catch (err) {
    return { data: [], error: err };
  }
}

export function isActiveEmployeeRow(u) {
  if (!u || !u.is_approved) return false;
  const roleLower = String(u.role || '').trim().toLowerCase();
  if (roleLower === 'customer') return false;
  const st = String(u.emp_status || u.module_access?.emp_status || 'Active').trim().toLowerCase();
  return !INACTIVE_STATUSES.has(st);
}

/**
 * Build complete workspace, user, role, reporting-team, and permission context for AI Chat
 */
export async function buildAiChatContext({ reqUserId, reqCompany = null, reqTenantId = null, verifiedActor = null } = {}) {
  const supabase = getAiAdminSupabase();

  // Strictly require a verified server session (never trust unauthenticated reqUserId from body)
  let sessionUser = verifiedActor?.user || null;
  let isVerifiedSession = Boolean(sessionUser?.id);
  if (!sessionUser?.id) {
    try {
      const serverSupabase = await createServerSessionClient();
      const { data } = await serverSupabase.auth.getUser();
      if (data?.user?.id) {
        sessionUser = data.user;
        isVerifiedSession = true;
      }
    } catch (_) {}
  }

  if (!sessionUser?.id) {
    throw new AuthGuardError(401, 'Authentication required.');
  }

  let sessionActorRow = verifiedActor?.roleRow || null;
  if (!sessionActorRow) {
    const { data } = await supabase
      .from('user_roles')
      .select('role, email, company, tenant_id, module_access, is_approved, emp_status')
      .eq('user_id', sessionUser.id)
      .maybeSingle();
    sessionActorRow = data || null;
  }

  const actorRole = String(sessionActorRow?.role || '').toLowerCase();
  const actorEmail = String(sessionActorRow?.email || sessionUser.email || '').toLowerCase();
  const actorIsMaster =
    Boolean(verifiedActor?.isMaster) ||
    actorRole === 'masteradmin' ||
    actorRole === 'master_admin' ||
    sessionActorRow?.module_access?.is_master_admin === true ||
    MASTER_EMAILS.has(actorEmail);
  const actorIsAdmin = actorIsMaster || Boolean(verifiedActor?.isAdmin) || ADMIN_ROLES.has(actorRole);
  const actorTenantId = verifiedActor?.tenantId || resolveUserTenantId(sessionActorRow, actorEmail);

  let effectiveUserId = sessionUser.id;
  if (reqUserId && reqUserId !== sessionUser.id && actorIsAdmin) {
    // Allow cross-user lookup (impersonation) only for Master Admin or same-tenant Admin
    if (actorIsMaster) {
      effectiveUserId = reqUserId;
    } else {
      const { data: targetRow } = await supabase
        .from('user_roles')
        .select('user_id, email, company, tenant_id, module_access')
        .eq('user_id', reqUserId)
        .maybeSingle();
      if (targetRow && resolveUserTenantId(targetRow, targetRow.email) === actorTenantId) {
        effectiveUserId = reqUserId;
      }
    }
  }

  let userRoleData = null;
  if (effectiveUserId) {
    const { data } = await supabase
      .from('user_roles')
      .select('*')
      .eq('user_id', effectiveUserId)
      .maybeSingle();
    userRoleData = data || null;
  }

  // Only Master Admin may switch workspace context via client-supplied reqTenantId/reqCompany
  const tenantOverride = actorIsMaster ? (reqTenantId || reqCompany) : null;
  const tenant = await resolveAiTenantContext(supabase, tenantOverride, userRoleData || sessionActorRow);

  const emailLower = String(userRoleData?.email || sessionUser?.email || '').trim().toLowerCase();
  const roleLower = String(userRoleData?.role || 'user').trim().toLowerCase();
  const moduleAccess = userRoleData?.module_access || {};

  const isMasterAdmin =
    roleLower === 'masteradmin' ||
    roleLower === 'master_admin' ||
    moduleAccess.is_master_admin === true ||
    MASTER_EMAILS.has(emailLower);

  const isAdmin = isMasterAdmin || ADMIN_ROLES.has(roleLower);
  const isCustomer = roleLower === 'customer';
  const isApproved = userRoleData ? userRoleData.is_approved !== false : false;

  // Fetch workspace employees for Team / HOD reporting resolution
  let workspaceUsers = [];
  try {
    const { data: allUsers } = await supabase
      .from('user_roles')
      .select('user_id, emp_id, emp_name, email, emp_official_mail_id, role, emp_department, emp_designation, emp_mobile, emp_status, company, tenant_id, is_approved, can_read, can_write, module_access, created_at')
      .neq('role', 'customer');

    workspaceUsers = (allUsers || []).filter(u => rowMatchesWorkspace(u, tenant));
  } catch (_) {}

  const activeWorkspaceEmployees = workspaceUsers.filter(isActiveEmployeeRow);

  // Resolve direct + HOD reportees using existing reportingHierarchy utility
  let teamMembers = [];
  if (userRoleData && !isCustomer) {
    try {
      const reporting = getReportingTeam(workspaceUsers, userRoleData) || [];
      const hod = getHodTeam(workspaceUsers, userRoleData) || [];
      const map = new Map();
      [...reporting, ...hod].forEach(member => {
        const key = member.user_id || member.email;
        if (key && !map.has(key)) map.set(key, member);
      });
      teamMembers = Array.from(map.values());
    } catch (_) {}
  }

  const isManagerOrHod = !isAdmin && !isCustomer && teamMembers.length > 0;
  const maxScope = isAdmin ? 'all' : (isManagerOrHod ? 'team' : 'me');

  const teamUserIds = new Set(
    [effectiveUserId, ...teamMembers.map(m => m.user_id)].filter(Boolean).map(String)
  );
  const teamEmails = new Set(
    [emailLower, ...teamMembers.map(m => String(m.email || '').trim().toLowerCase())].filter(Boolean)
  );
  const teamNames = new Set(
    [userRoleData?.emp_name, ...teamMembers.map(m => m.emp_name)].filter(Boolean).map(n => String(n).trim().toLowerCase())
  );

  const resolveEffectiveScope = (requestedScope) => {
    if (isCustomer) return 'me';
    const reqS = String(requestedScope || '').trim().toLowerCase();
    if (isAdmin) {
      if (reqS === 'me') return 'me';
      if (reqS === 'team' && teamMembers.length > 0) return 'team';
      return 'all';
    }
    if (isManagerOrHod) {
      if (reqS === 'me') return 'me';
      return 'team';
    }
    return 'me';
  };

  const canViewModule = (moduleId) => {
    if (isCustomer) return false;
    if (isAdmin) return true;
    const perms = getModulePermissions(moduleAccess, userRoleData?.role, moduleId);
    if (perms.view) return true;
    // General personal employee modules remain accessible unless explicitly disabled
    if (['attendance', 'checklist', 'delegation', 'task_planner'].includes(moduleId)) {
      return moduleAccess?.[moduleId]?.view !== false;
    }
    return false;
  };

  const canWriteModule = (moduleId) => {
    if (isCustomer || !isApproved || userRoleData?.can_write === false) return false;
    if (isAdmin) return true;
    const perms = getModulePermissions(moduleAccess, userRoleData?.role, moduleId);
    if (perms.add || perms.edit) return true;
    if (['delegation', 'task_planner'].includes(moduleId)) {
      return moduleAccess?.[moduleId]?.view !== false;
    }
    return false;
  };

  const matchesScopedIdentity = (row, scope, fields = {}) => {
    if (scope === 'all') return true;
    const idFields = fields.userIds || ['user_id', 'assigned_to', 'field_user_id', 'assigned_to_user_id'];
    const emailFields = fields.emails || ['email', 'employee_email', 'assigned_to_email', 'delegated_by_email'];
    const nameFields = fields.names || ['emp_name', 'employee_name', 'created_by', 'assigned_to_name', 'delegated_by_name', 'assigned_caller_name'];

    if (scope === 'me') {
      for (const f of idFields) {
        if (row?.[f] && String(row[f]) === String(effectiveUserId)) return true;
      }
      for (const f of emailFields) {
        if (row?.[f] && String(row[f]).trim().toLowerCase() === emailLower && emailLower) return true;
      }
      const myNameLower = String(userRoleData?.emp_name || '').trim().toLowerCase();
      if (myNameLower) {
        for (const f of nameFields) {
          if (row?.[f] && String(row[f]).trim().toLowerCase() === myNameLower) return true;
        }
      }
      return false;
    }

    // scope === 'team'
    for (const f of idFields) {
      if (row?.[f] && teamUserIds.has(String(row[f]))) return true;
    }
    for (const f of emailFields) {
      if (row?.[f] && teamEmails.has(String(row[f]).trim().toLowerCase())) return true;
    }
    for (const f of nameFields) {
      if (row?.[f] && teamNames.has(String(row[f]).trim().toLowerCase())) return true;
    }
    return false;
  };

  const clientActions = [];
  const pushClientAction = (action) => {
    if (action && typeof action === 'object') {
      clientActions.push(action);
    }
  };

  return {
    supabase,
    isVerifiedSession,
    user: {
      userId: effectiveUserId,
      name: userRoleData?.emp_name || sessionUser?.email?.split('@')[0] || 'User',
      email: emailLower,
      emp_id: userRoleData?.emp_id || '',
      department: userRoleData?.emp_department || 'General',
      designation: userRoleData?.emp_designation || '',
      role: userRoleData?.role || 'user',
      company: userRoleData?.company || tenant.companyName,
      isApproved,
      moduleAccess,
      rawRoleRow: userRoleData
    },
    isMasterAdmin,
    isAdmin,
    isManagerOrHod,
    isCustomer,
    maxScope,
    tenant,
    workspaceUsers,
    activeWorkspaceEmployees,
    teamMembers,
    teamUserIds,
    teamEmails,
    teamNames,
    resolveEffectiveScope,
    canViewModule,
    canWriteModule,
    matchesScopedIdentity,
    clientActions,
    pushClientAction
  };
}
