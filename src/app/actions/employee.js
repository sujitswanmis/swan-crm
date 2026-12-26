'use server';

import { createClient as createSupabaseClient } from '@supabase/supabase-js';
import { getReportingFields } from '@/utils/reportingHierarchy';
import { resolveDbTenantUuid } from './partyMaster';
import {
  requireAuthenticatedUser,
  requireAdminUser,
  resolveScopedTenantId,
  isSwanTenantOrCompany,
} from '@/lib/serverAuthGuard';
import { logAuditAction } from '@/app/actions/audit';

const getAdminClient = () => {
  return createSupabaseClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY
  );
};

const DEFAULT_TENANT_ID = '00000000-0000-0000-0000-000000000001';

const cleanUUID = (val) => (val && typeof val === 'string' && val.trim() !== '' ? val : null);

export async function getEmployeesMaster(tenantId = DEFAULT_TENANT_ID, company = null) {
  const actor = await requireAuthenticatedUser();
  if (!actor.isMaster) {
    tenantId = resolveScopedTenantId(actor, tenantId);
    const actorIsSwan = isSwanTenantOrCompany(actor.tenantId, actor.company);
    const compNorm = String(company || '').toLowerCase().trim();
    if (!(actorIsSwan && (!compNorm || compNorm === 'all' || isSwanTenantOrCompany('', compNorm)))) {
      company = actor.company;
    }
  }
  const adminClient = getAdminClient();
  const employeeMap = new Map();
  let dbTenantUuid = await resolveDbTenantUuid(tenantId || company || DEFAULT_TENANT_ID);

  // 1. Fetch all team members & employees from user_roles (Primary CRM User Store)
  try {
    const { data: userRoles, error: rolesErr } = await adminClient
      .from('user_roles')
      .select('*')
      .order('emp_name', { ascending: true });

    if (!rolesErr && Array.isArray(userRoles)) {
      let filteredRoles = userRoles;
      if (tenantId && tenantId !== DEFAULT_TENANT_ID) {
        let tenantName = '';
        let tenantCode = '';
        let tenantAdminEmail = '';
        try {
          const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(tenantId);
          const { data: tenant } = await adminClient
            .from('tenants')
            .select('id, name, tenant_code, primary_contact_email')
            .eq(isUuid ? 'id' : 'tenant_code', tenantId)
            .maybeSingle();
          if (tenant) {
            if (tenant.id) dbTenantUuid = tenant.id;
            tenantName = String(tenant.name || '').toLowerCase().trim();
            tenantCode = String(tenant.tenant_code || '').toLowerCase().trim();
            tenantAdminEmail = String(tenant.primary_contact_email || '').toLowerCase().trim();
          }
        } catch (tErr) {
          console.warn('Error fetching tenant in getEmployeesMaster:', tErr.message);
        }

        const compLower = String(company || '').toLowerCase().trim();
        filteredRoles = userRoles.filter(u => {
          const userComp = String(u.company || '').toLowerCase().trim();
          const uEmail = String(u.email || '').toLowerCase().trim();
          const uOfficialEmail = String(u.emp_official_mail_id || '').toLowerCase().trim();

          if (u.tenant_id && u.tenant_id === tenantId) return true;
          if (tenantAdminEmail && (uEmail === tenantAdminEmail || uOfficialEmail === tenantAdminEmail)) return true;
          if (tenantName && userComp === tenantName) return true;
          if (tenantCode && userComp === tenantCode) return true;
          if (compLower && userComp === compLower) return true;
          return false;
        });
      } else if (company && company !== 'all') {
        const cLower = company.toLowerCase().trim();
        const isSwan = cLower.includes('swan') || ['nsmlr', 'nstlp', 'nse'].includes(cLower);
        filteredRoles = userRoles.filter(u => {
          const uComp = (u.company || '').toLowerCase().trim();
          if (isSwan) {
            return uComp.includes('swan') || ['nsmlr', 'nstlp', 'nse', ''].includes(uComp);
          }
          return uComp === cLower;
        });
      }

      filteredRoles.forEach(u => {
        const email = (u.email || '').trim().toLowerCase();
        if (!email) return;

        // Only active & approved users, skip customers
        if (u.role === 'customer') return;
        if (u.is_approved === false) return;

        const name = u.emp_name || u.name || u.email.split('@')[0];
        const status = u.emp_status || (u.module_access && u.module_access.emp_status) || 'Active';
        const normStatus = String(status).toLowerCase().trim();
        if (['inactive', 'trash', 'terminated', 'resigned', 'draft'].includes(normStatus)) return;

        const empObj = {
          id: u.user_id || u.id || email,
          user_id: u.user_id || u.id,
          emp_code: u.emp_id || u.emp_code || '',
          emp_name: name,
          name: name,
          email: email,
          emp_official_mail_id: u.emp_official_mail_id || '',
          department: u.emp_department || u.department || 'General',
          emp_department: u.emp_department || u.department || 'General',
          designation: u.emp_designation || u.designation || u.role || 'Staff',
          emp_designation: u.emp_designation || u.designation || u.role || 'Staff',
          role: u.role || 'agent',
          status: status,
          tenant_id: u.tenant_id,
          ...getReportingFields(u)
        };

        employeeMap.set(email, empObj);

        const officialEmail = (u.emp_official_mail_id || '').trim().toLowerCase();
        if (officialEmail && officialEmail !== email && !employeeMap.has(officialEmail)) {
          employeeMap.set(officialEmail, {
            ...empObj,
            email: officialEmail
          });
        }
      });
    }
  } catch (e) {
    console.warn('Error fetching from user_roles in getEmployeesMaster:', e.message);
  }

  // 2. Fetch from employees master table and merge
  try {
    const { data: empData, error: empErr } = await adminClient
      .from('employees')
      .select('*, designation:designations(designation_name, designation_level, category)')
      .eq('tenant_id', dbTenantUuid)
      .order('emp_name', { ascending: true });

    if (!empErr && Array.isArray(empData)) {
      empData.forEach(e => {
        const eStatus = String(e.status || 'Active').toLowerCase().trim();
        if (['inactive', 'trash', 'terminated', 'resigned', 'draft'].includes(eStatus)) return;
        const email = (e.work_email || e.personal_email || e.email || '').trim().toLowerCase();
        const fullName = e.emp_name || [e.first_name, e.last_name].filter(Boolean).join(' ') || e.name || email;
        const desigName = e.designation?.designation_name || e.designation || 'Staff';

        if (email) {
          const existing = employeeMap.get(email) || {};
          employeeMap.set(email, {
            ...existing,
            id: e.id || existing.id || email,
            emp_code: e.emp_code || existing.emp_code || '',
            emp_name: existing.emp_name || fullName,
            name: existing.name || fullName,
            email: email,
            department: existing.department || e.department || 'General',
            emp_department: existing.emp_department || e.department || 'General',
            designation: existing.designation || desigName,
            emp_designation: existing.emp_designation || desigName,
            status: e.status || existing.status || 'Active'
          });
        }
      });
    }
  } catch (e) {
    console.warn('Error fetching from employees table in getEmployeesMaster:', e.message);
  }

  const list = Array.from(employeeMap.values());
  // Sort alphabetically by employee name
  list.sort((a, b) => (a.name || a.emp_name || '').localeCompare(b.name || b.emp_name || ''));
  return list;
}

export async function createEmployeeMaster(employeeData, tenantId = DEFAULT_TENANT_ID) {
  const actor = await requireAdminUser({ allowModuleKeys: ['user_management_new', 'team'], requireWrite: true });
  tenantId = resolveScopedTenantId(actor, tenantId);
  const adminClient = getAdminClient();
  const empCode = employeeData.emp_code || `EMP-${Date.now().toString(36).toUpperCase()}`;

  const payload = {
    ...employeeData,
    emp_code: empCode,
    tenant_id: tenantId,
    company_id: cleanUUID(employeeData.company_id),
    department_id: cleanUUID(employeeData.department_id),
    designation_id: cleanUUID(employeeData.designation_id),
    reporting_manager_id: cleanUUID(employeeData.reporting_manager_id)
  };

  const { data, error } = await adminClient
    .from('employees')
    .insert([payload])
    .select()
    .single();

  if (error) throw new Error(error.message);
  logAuditAction('Create Employee', `Created employee: ${data?.emp_name || empCode} (${empCode})`).catch(() => {});

  // Record history
  try {
    await adminClient.from('employee_designation_history').insert([{
      tenant_id: tenantId,
      employee_id: data.id,
      new_designation_id: cleanUUID(data.designation_id),
      new_department_id: cleanUUID(data.department_id),
      new_reporting_manager_id: cleanUUID(data.reporting_manager_id),
      change_type: 'New Joining',
      change_reason: 'Initial Employee Onboarding'
    }]);
  } catch (hErr) {
    console.warn('History insert warning:', hErr.message);
  }

  return data;
}

export async function transferEmployeeDesignation(employeeId, transferData, tenantId = DEFAULT_TENANT_ID) {
  const actor = await requireAdminUser({ allowModuleKeys: ['user_management_new', 'team'], requireWrite: true });
  tenantId = resolveScopedTenantId(actor, tenantId);
  const adminClient = getAdminClient();

  // Fetch current details
  const { data: currentEmp, error: fetchErr } = await adminClient
    .from('employees')
    .select('*')
    .eq('id', employeeId)
    .single();

  if (fetchErr || !currentEmp) throw new Error('Employee record not found');
  if (!actor.isMaster && currentEmp.tenant_id && currentEmp.tenant_id !== actor.tenantId) {
    throw new Error('Cross-tenant employee modification is not permitted');
  }

  const newDesigId = cleanUUID(transferData.new_designation_id) || currentEmp.designation_id;
  const newDeptId = cleanUUID(transferData.new_department_id) || currentEmp.department_id;
  const newMgrId = cleanUUID(transferData.new_reporting_manager_id) || currentEmp.reporting_manager_id;

  // Insert history entry
  try {
    await adminClient.from('employee_designation_history').insert([{
      tenant_id: tenantId,
      employee_id: employeeId,
      old_designation_id: currentEmp.designation_id,
      new_designation_id: newDesigId,
      old_department_id: currentEmp.department_id,
      new_department_id: newDeptId,
      old_reporting_manager_id: currentEmp.reporting_manager_id,
      new_reporting_manager_id: newMgrId,
      change_type: transferData.change_type || 'Transfer',
      change_reason: transferData.change_reason || 'Department / Designation Transfer',
      effective_from: transferData.effective_from || new Date().toISOString().split('T')[0]
    }]);
  } catch (hErr) {
    console.warn('History record insert warning:', hErr.message);
  }

  // Update employee record
  const { data: updatedEmp, error: updateErr } = await adminClient
    .from('employees')
    .update({
      designation_id: newDesigId,
      designation_name: transferData.new_designation_name || currentEmp.designation_name,
      department_id: newDeptId,
      department_name: transferData.new_department_name || currentEmp.department_name,
      reporting_manager_id: newMgrId,
      reporting_manager_name: transferData.new_reporting_manager_name || currentEmp.reporting_manager_name,
      updated_at: new Date().toISOString()
    })
    .eq('id', employeeId)
    .select()
    .single();

  if (updateErr) throw new Error(updateErr.message);
  logAuditAction(
    'Transfer Employee Designation',
    `Employee: ${updatedEmp?.emp_name || currentEmp?.emp_name || employeeId} | Type: ${transferData.change_type || 'Transfer'} | Designation: ${updatedEmp?.designation_name || ''} | Department: ${updatedEmp?.department_name || ''}`
  ).catch(() => {});
  return updatedEmp;
}

export async function getEmployeeHistory(employeeId) {
  const actor = await requireAuthenticatedUser();
  const adminClient = getAdminClient();
  let query = adminClient
    .from('employee_designation_history')
    .select('*')
    .eq('employee_id', employeeId)
    .order('created_at', { ascending: false });
  if (!actor.isMaster) {
    query = query.eq('tenant_id', actor.tenantId);
  }
  const { data, error } = await query;

  if (error) return [];
  return data || [];
}
