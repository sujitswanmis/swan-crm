'use server';

import { createClient } from '@/utils/supabase/server';
import { getAdminClient } from '@/utils/supabase/adminClient';
import { MODULES_CONFIG } from '@/config/modulesConfig';
import { ROLE_PRESETS } from '@/components/UserManagement/utils/rolePresets';
import { logAuditAction } from './audit';
import { assertTenantModuleSeatsAvailable } from '@/lib/saasSeatLimits';

const SWAN_COMPANIES = new Set(['nsmlr', 'nstlp', 'nstl', 'new swan group', 'swan agro', 'nse-1', 'nse-2', 'nse-6', 'nscpl', 'nsacpl']);
const MASTER_EMAILS = new Set(['supujacreations@gmail.com', 'admin@newswangroup.com']);
const MODULE_BY_ID = new Map(MODULES_CONFIG.map(module => [module.id, module]));
const PERMISSION_FLAGS = ['view', 'read', 'write', 'edit', 'export', 'delete'];
const PLATFORM_KEYS = ['web', 'windows', 'android', 'ios'];
const PLATFORM_KEY_SET = new Set(PLATFORM_KEYS);
const EXTRA_GLOBAL_PERMISSION_KEYS = [
  'require_lead_work_checkin',
  'allow_multi_punch',
  'can_decrease_recruiter_stage',
  'can_manage_integrations'
];
const GLOBAL_PERMISSION_KEYS = [...new Set([
  ...Object.keys(ROLE_PRESETS[0].presetData).filter(key => typeof ROLE_PRESETS[0].presetData[key] === 'boolean' && key !== 'is_master_admin'),
  ...EXTRA_GLOBAL_PERMISSION_KEYS
])];

function sanitizePlatformsMap(raw) {
  if (raw === undefined || raw === null) return undefined;
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('Invalid platform permission.');
  }
  if (Object.keys(raw).some(k => !PLATFORM_KEY_SET.has(k))) {
    throw new Error('Invalid platform permission.');
  }
  const normalized = {};
  let hasRestriction = false;
  for (const key of PLATFORM_KEYS) {
    if (raw[key] !== undefined && typeof raw[key] !== 'boolean') {
      throw new Error('Invalid platform permission.');
    }
    const allowed = raw[key] !== false;
    normalized[key] = allowed;
    if (!allowed) hasRestriction = true;
  }
  return hasRestriction ? normalized : undefined;
}
const uuid = value => /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(String(value || ''));
const norm = value => String(value || '').trim().toLowerCase();

function workspaceKey(row) {
  const company = norm(row.company);
  if (company && !SWAN_COMPANIES.has(company)) return `company:${company}`;
  const tenantId = row.tenant_id || row.module_access?._tenantId;
  if (uuid(tenantId)) return `tenant:${tenantId}`;
  if (SWAN_COMPANIES.has(company) || !company) return 'group:swan';
  return null;
}

function isMasterAdmin(row, email) {
  return MASTER_EMAILS.has(norm(email)) || norm(row.role) === 'masteradmin' || row.module_access?.is_master_admin === true;
}

function isAdmin(row, email) {
  return isMasterAdmin(row, email) || ['admin', 'superadmin'].includes(norm(row.role));
}

function isActive(row) {
  return !['inactive', 'trash', 'resigned', 'terminated', 'hold', 'suspended', 'deleted', 'draft'].includes(norm(row.emp_status || row.module_access?.emp_status || 'active'));
}

function sameWorkspace(actor, target) {
  const actorTenant = actor.tenant_id || actor.module_access?._tenantId;
  const targetTenant = target.tenant_id || target.module_access?._tenantId;
  if (uuid(actorTenant) && uuid(targetTenant)) {
    return norm(actorTenant) === norm(targetTenant);
  }
  return workspaceKey(actor) === workspaceKey(target);
}

async function getContext(requireAdmin = false, fallbackUserId = null, fallbackEmail = null, fallbackCompany = null) {
  let user = null;
  try {
    const session = await createClient();
    const { data: authData } = await session.auth.getUser();
    user = authData?.user || null;
  } catch (authErr) {
    console.warn('Session auth lookup fallback in roleTemplates:', authErr?.message);
  }

  const db = getAdminClient();
  let actor = null;
  const targetUserId = user?.id || fallbackUserId;
  const targetEmail = user?.email || fallbackEmail;

  if (targetUserId) {
    const { data } = await db.from('user_roles').select('*').eq('user_id', targetUserId).maybeSingle();
    actor = data;
  }
  if (!actor && targetEmail) {
    const { data } = await db.from('user_roles').select('*').ilike('email', targetEmail).maybeSingle();
    actor = data;
  }

  if (!actor && !user) {
    throw new Error('Please sign in again.');
  }
  if (!actor || !isActive(actor)) {
    throw new Error('User Management access unavailable.');
  }

  const emailToCheck = targetEmail || actor.email || '';
  const admin = isAdmin(actor, emailToCheck);
  if (requireAdmin && !admin) throw new Error('Only administrators can manage roles.');
  if (!requireAdmin && !admin && actor.module_access?.user_management_new?.view !== true && actor.module_access?.team?.view !== true) {
    throw new Error('User Management access unavailable.');
  }

  let scope = workspaceKey(actor);
  if (!scope && fallbackCompany) {
    scope = workspaceKey({ company: fallbackCompany });
  }
  if (!scope) throw new Error('Workspace could not be identified for this account.');
  return { db, actor, scope, admin };
}

function sanitizePermissions(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input) || JSON.stringify(input).length > 30000) {
    throw new Error('Choose valid module permissions for this role.');
  }
  if (input.is_draft !== undefined && typeof input.is_draft !== 'boolean') {
    throw new Error('Invalid permission value.');
  }
  const isDraft = input.is_draft === true;
  const clean = {};
  if (isDraft) clean.is_draft = true;
  for (const [key, raw] of Object.entries(input)) {
    if (key === 'is_draft') continue;
    // Explicitly reject privileged Master Admin flag
    if (key === 'is_master_admin') {
      throw new Error('Master Admin privileges cannot be assigned via custom role template.');
    }
    // Support Layer 1 global login platform restrictions
    if (key === 'allowed_platforms') {
      const cleanedPlatforms = sanitizePlatformsMap(raw);
      if (cleanedPlatforms) clean.allowed_platforms = cleanedPlatforms;
      continue;
    }
    // Support global operational powers & privilege overrides
    if (GLOBAL_PERMISSION_KEYS.includes(key) || key === 'can_import_export') {
      if (typeof raw === 'boolean') {
        clean[key] = raw;
      }
      continue;
    }
    const moduleId = key;
    const moduleDef = MODULE_BY_ID.get(moduleId);
    if (!moduleDef || !raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('Unknown role permission.');
    if (moduleDef.roleAssignable === false) throw new Error(`${moduleDef.label || moduleId} cannot be assigned to a staff role.`);
    const allowedFields = new Set([...PERMISSION_FLAGS, 'add', 'sub_items', 'assigned_steps', 'is_manager', 'platforms']);
    if (Object.keys(raw).some(k => !allowedFields.has(k))) throw new Error('Unknown role permission.');
    if (raw.add !== undefined && typeof raw.add !== 'boolean') throw new Error('Invalid permission value.');
    const access = {};
    for (const flag of PERMISSION_FLAGS) {
      if (raw[flag] !== undefined && typeof raw[flag] !== 'boolean') throw new Error('Invalid permission value.');
      access[flag] = raw[flag] === true;
    }
    if (raw.is_manager !== undefined) {
      access.is_manager = raw.is_manager === true;
    }
    if (!access.view && PERMISSION_FLAGS.some(flag => flag !== 'view' && access[flag])) {
      throw new Error('Enable View before other permissions.');
    }
    if (!access.view) continue;
    access.add = access.add ?? access.write;
    if (raw.platforms !== undefined) {
      const cleanedModPlatforms = sanitizePlatformsMap(raw.platforms);
      if (cleanedModPlatforms) access.platforms = cleanedModPlatforms;
    }

    const allowedSubItems = new Set((moduleDef.subItems || []).map(item => item.id));
    if (raw.sub_items !== undefined) {
      if (!raw.sub_items || typeof raw.sub_items !== 'object' || Array.isArray(raw.sub_items)) throw new Error('Invalid role subpages.');
      const subItems = {};
      const allowedSubFlags = new Set(['view', 'read', 'write', 'add', 'edit', 'delete', 'export', 'platforms']);
      for (const [subId, subAccess] of Object.entries(raw.sub_items)) {
        if (!allowedSubItems.has(subId) || !subAccess || typeof subAccess !== 'object' || Array.isArray(subAccess) ||
          Object.keys(subAccess).some(k => !allowedSubFlags.has(k))) {
          throw new Error('Invalid role subpage permission.');
        }
        const nextSub = {
          view: subAccess.view === true,
          add: subAccess.add === true,
          edit: subAccess.edit === true,
          delete: subAccess.delete === true
        };
        if (subAccess.platforms !== undefined) {
          const cleanedSubPlatforms = sanitizePlatformsMap(subAccess.platforms);
          if (cleanedSubPlatforms) nextSub.platforms = cleanedSubPlatforms;
        }
        subItems[subId] = nextSub;
      }
      access.sub_items = subItems;
      if (!isDraft && allowedSubItems.size > 0 && !Object.values(subItems).some(item => item.view)) {
        throw new Error(`Select at least one subpage for ${moduleDef.label || moduleId}.`);
      }
      if (moduleId === 'leads' || moduleId === 'recruiter') {
        access.assigned_steps = Object.keys(subItems).filter(id => subItems[id].view);
      }
    }
    if (!isDraft && allowedSubItems.size > 0 && !access.sub_items) {
      throw new Error(`Select at least one subpage for ${moduleDef.label || moduleId}.`);
    }
    if (raw.assigned_steps !== undefined) {
      if (!Array.isArray(raw.assigned_steps) || raw.assigned_steps.some(id => !allowedSubItems.has(id))) {
        throw new Error('Invalid assigned steps.');
      }
      if (!access.sub_items) {
        access.assigned_steps = [...new Set(raw.assigned_steps)];
      }
    }
    clean[moduleId] = access;
  }
  const moduleKeys = Object.keys(clean).filter(k => MODULE_BY_ID.has(k));
  if (!isDraft && moduleKeys.length === 0) throw new Error('Select at least one module for this role.');
  return clean;
}

function databaseError(error) {
  if (['42P01', 'PGRST205'].includes(error?.code)) {
    return 'Role setup required: apply migrations/29_user_management_role_templates.sql in Supabase.';
  }
  if (error?.code === '23505') return 'A role with this name already exists in this workspace.';
  return error?.message || 'Role request failed.';
}

export async function getRoleTemplates(fallbackUserId = null, fallbackEmail = null, fallbackCompany = null) {
  let canManageRoles = false;
  try {
    const { db, scope, admin } = await getContext(false, fallbackUserId, fallbackEmail, fallbackCompany);
    canManageRoles = admin;
    const { data, error } = await db.from('crm_role_templates')
      .select('id,name,description,permissions,created_at')
      .eq('workspace_key', scope)
      .order('name', { ascending: true });
    if (error) throw new Error(databaseError(error));
    return { success: true, roles: data || [], canManageRoles: admin };
  } catch (error) {
    return { success: false, roles: [], canManageRoles, error: error.message };
  }
}

export async function createRoleTemplate(input) {
  try {
    const { db, actor, scope } = await getContext(true);
    const name = String(input?.name || '').trim().replace(/\s+/g, ' ');
    const description = String(input?.description || '').trim();
    if (name.length < 2 || name.length > 60 || description.length > 240) {
      throw new Error('Role name must be 2–60 characters and description at most 240 characters.');
    }
    if (['master admin', 'masteradmin', 'admin'].includes(norm(name))) {
      throw new Error('Admin and Master Admin are protected system role names.');
    }
    const permissions = sanitizePermissions(input?.permissions);
    const { data, error } = await db.from('crm_role_templates')
      .insert({ workspace_key: scope, name, description, permissions, created_by: actor.user_id })
      .select('id,name,description,permissions,created_at')
      .single();
    if (error) throw new Error(databaseError(error));
    try {
      await logAuditAction(
        permissions.is_draft ? 'Save Role Draft' : 'Create Role Template',
        permissions.is_draft ? `Saved draft role template "${name}"` : `Created role template "${name}"`
      );
    } catch (auditError) {
      console.warn('Role audit log unavailable:', auditError);
    }
    return { success: true, role: data };
  } catch (error) {
    return { success: false, error: error.message };
  }
}

export async function assignRoleTemplate(userId, roleId) {
  try {
    if (!uuid(userId) || !uuid(roleId)) throw new Error('Select a valid employee and role.');
    const { db, scope, actor } = await getContext(true);
    const { data: template, error: roleError } = await db.from('crm_role_templates')
      .select('id,name,permissions').eq('id', roleId).eq('workspace_key', scope).maybeSingle();
    if (roleError) throw new Error(databaseError(roleError));
    if (!template) throw new Error('Role not found in this workspace.');
    if (template.permissions?.is_draft === true) {
      throw new Error('Publish this draft role before assigning it to staff.');
    }
    const permissions = sanitizePermissions(template.permissions);
    const { data: target, error: targetError } = await db.from('user_roles')
      .select('*')
      .eq('user_id', userId).maybeSingle();
    if (targetError) throw new Error(targetError.message);
    if (!target || !sameWorkspace(actor, target)) throw new Error('Employee not found in this workspace.');
    if (!isActive(target) || norm(target.role) === 'customer' || isMasterAdmin(target, target.email) ||
      norm(target.emp_id) === 'masteradmin' || norm(target.emp_designation) === 'master admin') {
      throw new Error('Only active staff accounts can receive a custom role.');
    }

    const nextAccess = { ...(target.module_access || {}) };
    for (const moduleDef of MODULES_CONFIG) delete nextAccess[moduleDef.id];
    for (const flag of GLOBAL_PERMISSION_KEYS) delete nextAccess[flag];
    delete nextAccess.allowed_platforms;
    delete nextAccess.is_draft;
    delete nextAccess.can_import_export;
    delete nextAccess.role_template_id;
    delete nextAccess.role_template_name;
    delete nextAccess.role_preset_key;
    delete nextAccess.role_preset_name;
    delete nextAccess.is_custom_access;
    delete nextAccess.custom_access_updated_at;
    delete nextAccess.custom_access_base_role;
    Object.assign(nextAccess, permissions, { role_template_id: template.id, role_template_name: template.name });

    await assertTenantModuleSeatsAvailable(
      db,
      target.tenant_id || target.module_access?._tenantId,
      [{ beforeUser: target, afterUser: { ...target, module_access: nextAccess } }]
    );

    const updateTarget = payload => {
      let query = db.from('user_roles').update(payload).eq('user_id', target.user_id);
      if (target.company) query = query.eq('company', target.company);
      return query.select('user_id').maybeSingle();
    };
    const hasBoth = permissions.can_import_data === true && permissions.can_export_data === true;
    let { data: updatedUser, error: updateError } = await updateTarget({
      module_access: nextAccess,
      can_self_reset_password: permissions.can_self_reset_password === true,
      can_import_export: hasBoth
    });
    if (updateError && ['42703', 'PGRST204'].includes(updateError.code)) {
      ({ data: updatedUser, error: updateError } = await updateTarget({ module_access: nextAccess }));
    }
    if (updateError) throw new Error(updateError.message);
    if (!updatedUser) throw new Error('Employee role changed before assignment. Please refresh and try again.');
    try {
      await logAuditAction('Assign Role Template', `Assigned "${template.name}" to ${target.emp_name || target.email || target.user_id} by ${actor.emp_name || actor.email || actor.user_id}`);
    } catch (auditError) {
      console.warn('Role assignment audit log unavailable:', auditError);
    }
    return { success: true, moduleAccess: nextAccess };
  } catch (error) {
    return { success: false, error: error.message };
  }
}

export async function updateRoleTemplate(input) {
  try {
    const roleId = input?.id || input?.roleId;
    if (!uuid(roleId)) throw new Error('Select a valid role template to update.');
    const { db, actor, scope } = await getContext(true);
    const name = String(input?.name || '').trim().replace(/\s+/g, ' ');
    const description = String(input?.description || '').trim();
    if (name.length < 2 || name.length > 60 || description.length > 240) {
      throw new Error('Role name must be 2–60 characters and description at most 240 characters.');
    }
    if (['master admin', 'masteradmin', 'admin'].includes(norm(name))) {
      throw new Error('Admin and Master Admin are protected system role names.');
    }
    const permissions = sanitizePermissions(input?.permissions);

    const { data: existing, error: findError } = await db.from('crm_role_templates')
      .select('id, name, permissions')
      .eq('id', roleId)
      .eq('workspace_key', scope)
      .maybeSingle();

    if (findError) throw new Error(databaseError(findError));
    if (!existing) throw new Error('Role template not found in this workspace.');

    // Pre-validate module seat limits across all workspace users currently holding this role template (skip for drafts)
    if (!permissions.is_draft) {
      const { data: preAssignedUsers } = await db.from('user_roles')
        .select('*')
        .contains('module_access', { role_template_id: roleId });
      const scopedAssigned = (preAssignedUsers || []).filter(u => sameWorkspace(actor, u) && u.module_access?.is_custom_access !== true);
      if (scopedAssigned.length > 0) {
        const proposedChanges = scopedAssigned.map(u => {
          const nextAccess = { ...(u.module_access || {}) };
          for (const moduleDef of MODULES_CONFIG) delete nextAccess[moduleDef.id];
          for (const flag of GLOBAL_PERMISSION_KEYS) delete nextAccess[flag];
          delete nextAccess.allowed_platforms;
          delete nextAccess.is_draft;
          delete nextAccess.can_import_export;
          Object.assign(nextAccess, permissions, { role_template_id: roleId, role_template_name: name });
          return { beforeUser: u, afterUser: { ...u, module_access: nextAccess } };
        });
        await assertTenantModuleSeatsAvailable(
          db,
          actor.tenant_id || actor.module_access?._tenantId || scopedAssigned[0]?.tenant_id,
          proposedChanges
        );
      }
    }

    const { data, error } = await db.from('crm_role_templates')
      .update({ name, description, permissions })
      .eq('id', roleId)
      .eq('workspace_key', scope)
      .select('id,name,description,permissions,created_at')
      .single();

    if (error) throw new Error(databaseError(error));

    // Sync updated permissions to any users currently assigned this role template (never push draft state to staff)
    if (!permissions.is_draft) {
      try {
        const { data: assignedUsers } = await db.from('user_roles')
          .select('user_id, module_access, company')
          .contains('module_access', { role_template_id: roleId });

        if (Array.isArray(assignedUsers) && assignedUsers.length > 0) {
          for (const u of assignedUsers) {
            if (u.module_access?.is_custom_access === true) continue;
            const nextAccess = { ...(u.module_access || {}) };
            for (const moduleDef of MODULES_CONFIG) delete nextAccess[moduleDef.id];
            for (const flag of GLOBAL_PERMISSION_KEYS) delete nextAccess[flag];
            delete nextAccess.allowed_platforms;
            delete nextAccess.is_draft;
            delete nextAccess.can_import_export;
            Object.assign(nextAccess, permissions, { role_template_id: roleId, role_template_name: name });

            await db.from('user_roles')
              .update({
                module_access: nextAccess,
                can_self_reset_password: permissions.can_self_reset_password === true
              })
              .eq('user_id', u.user_id);
          }
        }
      } catch (syncErr) {
        console.warn('Sync assigned users on role template update:', syncErr);
      }
    }

    try {
      await logAuditAction(
        permissions.is_draft ? 'Save Role Draft' : 'Update Role Template',
        permissions.is_draft
          ? `Saved draft role template "${name}" by ${actor.emp_name || actor.email}`
          : `Updated role template "${name}" by ${actor.emp_name || actor.email}`
      );
    } catch (auditError) {
      console.warn('Role audit log unavailable:', auditError);
    }
    return { success: true, role: data };
  } catch (error) {
    return { success: false, error: error.message };
  }
}

export async function deleteRoleTemplate(roleId) {
  try {
    if (!uuid(roleId)) throw new Error('Select a valid role template to delete.');
    const { db, actor, scope } = await getContext(true);

    const { data: existing, error: findError } = await db.from('crm_role_templates')
      .select('id, name')
      .eq('id', roleId)
      .eq('workspace_key', scope)
      .maybeSingle();

    if (findError) throw new Error(databaseError(findError));
    if (!existing) throw new Error('Role template not found in this workspace.');

    const { error: delError } = await db.from('crm_role_templates')
      .delete()
      .eq('id', roleId)
      .eq('workspace_key', scope);

    if (delError) throw new Error(databaseError(delError));

    // Clear role_template_id from any users that had it
    try {
      const { data: assignedUsers } = await db.from('user_roles')
        .select('user_id, module_access')
        .contains('module_access', { role_template_id: roleId });

      if (Array.isArray(assignedUsers) && assignedUsers.length > 0) {
        for (const u of assignedUsers) {
          const nextAccess = { ...(u.module_access || {}) };
          delete nextAccess.role_template_id;
          delete nextAccess.role_template_name;
          await db.from('user_roles').update({ module_access: nextAccess }).eq('user_id', u.user_id);
        }
      }
    } catch (unlinkErr) {
      console.warn('Unlink role template from users notice:', unlinkErr);
    }

    try {
      await logAuditAction('Delete Role Template', `Deleted role template "${existing.name}" by ${actor.emp_name || actor.email}`);
    } catch (auditError) {
      console.warn('Role audit log unavailable:', auditError);
    }
    return { success: true };
  } catch (error) {
    return { success: false, error: error.message };
  }
}
