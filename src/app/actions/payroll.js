'use server';

import {
  getOptionalAuthenticatedUser,
  UUID_RE,
  DEFAULT_SWAN_TENANT_ID,
  SUPUJA_TENANT_ID,
  INACTIVE_STATUSES,
} from '@/lib/serverAuthGuard';
import { getTeamMonthlyMatrix, getTeamLeaveReport } from '@/app/actions/attendance';
import {
  DEFAULT_PAYROLL_TEMPLATES,
  MONTH_SHORT,
  calculateEmployeePayrollRow,
  computeGratuityEligibilityAndAmount,
  computeLeaveEncashmentAmount,
  computeSalaryBreakupFromTemplate,
  getDaysInMonth,
  getISTTodayISO,
  getISTYearMonth,
  round2,
} from '@/lib/payrollCalculations';

function isMissingTableError(err) {
  const msg = String(err?.message || err || '');
  return (
    err?.code === '42P01' ||
    /relation\s+"?public\.payroll_/i.test(msg) ||
    /Could not find the table\s+'public\.payroll_/i.test(msg)
  );
}

function normEmail(val) {
  return String(val || '').trim().toLowerCase();
}

function isEmployeeActiveRow(row) {
  if (!row) return false;
  if (row.is_approved === false) return false;
  if (String(row.role || '').trim().toLowerCase() === 'customer') return false;
  const st = String(row.emp_status || row.module_access?.emp_status || 'active').trim().toLowerCase();
  return !INACTIVE_STATUSES.has(st) && st !== 'draft';
}

async function requirePayrollActor({ write = false, manage = false, selfServiceOnly = false, requestedTenantId = null } = {}) {
  const auth = await getOptionalAuthenticatedUser({ allowCustomer: false });
  if (!auth?.user?.id || auth.isCustomer) {
    throw new Error('Please sign in with an active workplace account.');
  }

  const db = auth.adminClient;
  const mod = auth.roleRow?.module_access?.payroll;
  const isPrivileged = auth.isMaster || auth.isAdmin;
  const canView = isPrivileged || mod === true || mod?.view === true;
  const canWrite = isPrivileged || (canView && (mod?.add === true || mod?.edit === true || mod === true));
  const canManage = isPrivileged || (canView && mod?.is_manager === true);
  const canSelfPayslips =
    canView ||
    mod?.sub_items?.payslips === true ||
    mod?.sub_items?.payslips?.view === true;

  if (selfServiceOnly) {
    if (!canSelfPayslips && !canView) {
      throw new Error('You do not have permission to view payslips.');
    }
  } else {
    if (!canView) {
      throw new Error('You do not have permission to access Payroll & Salary Management.');
    }
    if (write && !canWrite) {
      throw new Error('Read-only payroll access: you cannot create or modify payroll records.');
    }
    if (manage && !canManage) {
      throw new Error('Only Payroll Managers or Administrators can perform this action.');
    }
  }

  let tenantId = auth.tenantId;
  if (auth.isMaster && requestedTenantId && UUID_RE.test(String(requestedTenantId).trim())) {
    tenantId = String(requestedTenantId).trim();
  }

  // Enforce SaaS entitlement for non-HQ/non-default tenants
  const isHqOrDefault = tenantId === DEFAULT_SWAN_TENANT_ID || tenantId === SUPUJA_TENANT_ID;
  if (!auth.isMaster && !isHqOrDefault) {
    const { data: ent } = await db
      .from('tenant_entitlements')
      .select('is_enabled')
      .eq('tenant_id', tenantId)
      .eq('module_key', 'PAYROLL_SALARY')
      .maybeSingle();
    if (ent && ent.is_enabled === false) {
      throw new Error('Payroll & Salary Management add-on is not enabled for this workspace. Contact Master Admin.');
    }
  }

  const actorName = auth.roleRow?.emp_name || auth.roleRow?.name || auth.user.email || 'User';
  const actorRole = auth.isMaster
    ? 'MASTER_ADMIN'
    : auth.isAdmin
      ? 'ADMIN'
      : canManage
        ? 'PAYROLL_MANAGER'
        : canWrite
          ? 'HR_EXECUTIVE'
          : 'EMPLOYEE';

  return {
    db,
    tenantId,
    user: auth.user,
    roleRow: auth.roleRow,
    userCompany: auth.roleRow?.company || auth.roleRow?.company_name || '',
    isMaster: auth.isMaster,
    isAdmin: auth.isAdmin,
    actorName,
    actorRole,
    perms: {
      view: canView,
      add: canWrite,
      edit: canWrite,
      manage: canManage,
      selfOnly: !canWrite && !canManage && !isPrivileged,
    },
  };
}

async function writePayrollAudit(actor, { action, entityType, entityId = null, summary = '', before = null, after = null }) {
  try {
    await actor.db.from('payroll_audit_logs').insert({
      tenant_id: actor.tenantId,
      actor_user_id: actor.user.id,
      actor_email: actor.user.email || null,
      actor_name: actor.actorName,
      actor_role: actor.actorRole,
      action,
      entity_type: entityType,
      entity_id: entityId,
      summary,
      before_json: before,
      after_json: after,
    });
  } catch (err) {
    console.warn('payroll_audit_logs write warning:', err?.message);
  }
}

async function ensurePayrollDefaults(db, tenantId, userId, fallbackCompany = '') {
  const { data: existingSettings, error: sErr } = await db
    .from('payroll_settings')
    .select('*')
    .eq('tenant_id', tenantId)
    .maybeSingle();

  if (sErr) throw sErr;

  let settings = existingSettings;
  if (!settings) {
    const { data: tenantRow } = await db
      .from('tenants')
      .select('name, company_name')
      .eq('id', tenantId)
      .maybeSingle();

    const displayName = tenantRow?.company_name || tenantRow?.name || fallbackCompany || 'SPC Workspace';
    const { data: inserted, error: insErr } = await db
      .from('payroll_settings')
      .upsert(
        {
          tenant_id: tenantId,
          company_display_name: displayName,
          updated_by: userId,
        },
        { onConflict: 'tenant_id' }
      )
      .select('*')
      .single();
    if (insErr) throw insErr;
    settings = inserted;
  }

  const { count: tplCount } = await db
    .from('payroll_salary_templates')
    .select('id', { count: 'exact', head: true })
    .eq('tenant_id', tenantId);

  if (!tplCount || tplCount === 0) {
    await db.from('payroll_salary_templates').insert(
      DEFAULT_PAYROLL_TEMPLATES.map((t) => ({
        ...t,
        tenant_id: tenantId,
        created_by: userId,
      }))
    );
  }

  return settings;
}

async function fetchTenantActiveEmployees(db, tenantId, branchFilter = 'All') {
  const { data: allUsers, error } = await db
    .from('user_roles')
    .select('user_id, email, emp_official_mail_id, emp_name, emp_id, emp_code, emp_department, department, emp_designation, company, company_name, branch_name, role, emp_status, is_approved, salary_amount, date_of_joining, created_at, tenant_id, module_access');

  if (error) throw error;

  const cleanBranch = String(branchFilter || 'All').trim().toLowerCase();
  const isAllBranch = !cleanBranch || cleanBranch === 'all';

  return (allUsers || [])
    .filter((u) => {
      if (!isEmployeeActiveRow(u)) return false;
      const uTenant = String(u.tenant_id || u.module_access?._tenantId || '').trim();
      if (uTenant && uTenant !== tenantId) return false;
      if (!isAllBranch) {
        const uBranch = String(u.branch_name || u.company_name || u.company || '').trim().toLowerCase();
        if (uBranch && uBranch !== cleanBranch) return false;
      }
      return Boolean(normEmail(u.email || u.emp_official_mail_id));
    })
    .map((u) => {
      const rawDoj = u.date_of_joining || u.created_at || null;
      return {
        user_id: u.user_id || null,
        email: normEmail(u.email || u.emp_official_mail_id),
        emp_code: u.emp_code || u.emp_id || '',
        emp_name: u.emp_name || (u.email || '').split('@')[0] || 'Employee',
        department: u.emp_department || u.department || 'General',
        designation: u.emp_designation || u.role || 'Staff',
        branch_name: u.branch_name || u.company_name || u.company || 'Head Office',
        base_salary_hint: Number(u.salary_amount || 0),
        date_of_joining: rawDoj ? String(rawDoj).slice(0, 10) : null,
      };
    })
    .sort((a, b) => a.emp_name.localeCompare(b.emp_name));
}

async function recalculateAndPersistRunTotals(db, runId) {
  const { data: items, error } = await db
    .from('payroll_run_items')
    .select('gross_earnings, total_deductions, pf_employer, esi_employer, employer_statutory_json, net_payable')
    .eq('run_id', runId);
  if (error) throw error;

  const list = items || [];
  const totalGross = round2(list.reduce((s, x) => s + Number(x.gross_earnings || 0), 0));
  const totalDeductions = round2(list.reduce((s, x) => s + Number(x.total_deductions || 0), 0));
  const totalEmployerStatutory = round2(
    list.reduce(
      (s, x) =>
        s +
        Number(x.pf_employer || 0) +
        Number(x.esi_employer || 0) +
        Number(x.employer_statutory_json?.gratuity_employer || 0),
      0
    )
  );
  const totalNetPay = round2(list.reduce((s, x) => s + Number(x.net_payable || 0), 0));

  const { data: updatedRun, error: updErr } = await db
    .from('payroll_runs')
    .update({
      employee_count: list.length,
      total_gross: totalGross,
      total_deductions: totalDeductions,
      total_employer_statutory: totalEmployerStatutory,
      total_net_pay: totalNetPay,
      updated_at: new Date().toISOString(),
    })
    .eq('id', runId)
    .select('*')
    .single();
  if (updErr) throw updErr;
  return updatedRun;
}

/**
 * 1. Load complete Payroll Workspace snapshot
 */
export async function getPayrollWorkspaceData({ requestedTenantId = null, branchFilter = 'All' } = {}) {
  try {
    const actor = await requirePayrollActor({ requestedTenantId });
    const { db, tenantId } = actor;

    const settings = await ensurePayrollDefaults(db, tenantId, actor.user.id, actor.userCompany);

    // Self-service-only users get strictly their own locked/disbursed payslips
    if (actor.perms.selfOnly) {
      const myEmail = normEmail(actor.user.email || actor.roleRow?.email);
      const { data: myItems, error: mErr } = await db
        .from('payroll_run_items')
        .select('*, payroll_runs!inner(id, run_code, year, month, period_type, branch_name, status, locked_at, disbursed_at)')
        .eq('tenant_id', tenantId)
        .ilike('emp_email', myEmail)
        .in('payroll_runs.status', ['LOCKED', 'DISBURSED'])
        .order('created_at', { ascending: false })
        .limit(36);
      if (mErr) throw mErr;

      return {
        success: true,
        tenantId,
        perms: actor.perms,
        actor: { name: actor.actorName, role: actor.actorRole, email: myEmail },
        settings,
        templates: [],
        profiles: [],
        employees: [],
        loans: [],
        runs: [],
        auditLogs: [],
        myPayslips: myItems || [],
      };
    }

    const [templatesRes, profilesRes, loansRes, runsRes, auditRes, employees] = await Promise.all([
      db.from('payroll_salary_templates').select('*').eq('tenant_id', tenantId).eq('is_active', true).order('is_default', { ascending: false }).order('template_name'),
      db.from('payroll_employee_profiles').select('*').eq('tenant_id', tenantId).eq('is_active', true).order('emp_name'),
      db.from('payroll_advances_loans').select('*').eq('tenant_id', tenantId).order('created_at', { ascending: false }).limit(300),
      db.from('payroll_runs').select('*').eq('tenant_id', tenantId).neq('status', 'ARCHIVED').order('year', { ascending: false }).order('month', { ascending: false }).order('created_at', { ascending: false }).limit(60),
      db.from('payroll_audit_logs').select('*').eq('tenant_id', tenantId).order('created_at', { ascending: false }).limit(80),
      fetchTenantActiveEmployees(db, tenantId, branchFilter),
    ]);

    const myEmail = normEmail(actor.user.email || actor.roleRow?.email);
    const { data: myItems } = await db
      .from('payroll_run_items')
      .select('*, payroll_runs!inner(id, run_code, year, month, period_type, branch_name, status, locked_at, disbursed_at)')
      .eq('tenant_id', tenantId)
      .ilike('emp_email', myEmail)
      .in('payroll_runs.status', ['LOCKED', 'DISBURSED'])
      .order('created_at', { ascending: false })
      .limit(24);

    return {
      success: true,
      tenantId,
      perms: actor.perms,
      actor: { name: actor.actorName, role: actor.actorRole, email: myEmail },
      settings,
      templates: templatesRes.data || [],
      profiles: profilesRes.data || [],
      employees,
      loans: loansRes.data || [],
      runs: runsRes.data || [],
      auditLogs: auditRes.data || [],
      myPayslips: myItems || [],
    };
  } catch (err) {
    if (isMissingTableError(err)) {
      return {
        success: false,
        schemaPending: true,
        error: 'Payroll database tables are not initialized yet. Please execute migrations/72_payroll_core.sql in Supabase.',
      };
    }
    return { success: false, error: err?.message || 'Failed to load Payroll Workspace.' };
  }
}

/**
 * 2. Save Tenant Payroll Statutory Settings
 */
export async function savePayrollSettings(payload = {}, requestedTenantId = null) {
  try {
    const actor = await requirePayrollActor({ manage: true, requestedTenantId });
    const row = {
      tenant_id: actor.tenantId,
      company_display_name: String(payload.company_display_name || '').trim() || null,
      company_address: String(payload.company_address || '').trim() || null,
      company_pan: String(payload.company_pan || '').trim().toUpperCase() || null,
      company_tan: String(payload.company_tan || '').trim().toUpperCase() || null,
      pf_establishment_code: String(payload.pf_establishment_code || '').trim() || null,
      esic_employer_code: String(payload.esic_employer_code || '').trim() || null,
      default_state: String(payload.default_state || 'Punjab').trim(),
      pf_enabled: Boolean(payload.pf_enabled),
      pf_employee_rate: Math.max(0, Math.min(25, Number(payload.pf_employee_rate ?? 12))),
      pf_employer_rate: Math.max(0, Math.min(25, Number(payload.pf_employer_rate ?? 12))),
      pf_wage_ceiling: Math.max(0, Number(payload.pf_wage_ceiling ?? 15000)),
      pf_on_actual_basic: Boolean(payload.pf_on_actual_basic),
      esi_enabled: Boolean(payload.esi_enabled),
      esi_employee_rate: Math.max(0, Math.min(10, Number(payload.esi_employee_rate ?? 0.75))),
      esi_employer_rate: Math.max(0, Math.min(15, Number(payload.esi_employer_rate ?? 3.25))),
      esi_gross_ceiling: Math.max(0, Number(payload.esi_gross_ceiling ?? 21000)),
      pt_enabled: Boolean(payload.pt_enabled),
      gratuity_enabled: payload.gratuity_enabled !== false,
      gratuity_rate_pct: Math.max(0, Math.min(20, Number(payload.gratuity_rate_pct ?? 4.81))),
      gratuity_min_years: Math.max(0, Number(payload.gratuity_min_years ?? 5)),
      gratuity_max_cap: Math.max(0, Number(payload.gratuity_max_cap ?? 2000000)),
      leave_encashment_enabled: payload.leave_encashment_enabled !== false,
      leave_encashment_formula: ['BASIC_DA_26', 'GROSS_30', 'GROSS_DAYS_IN_MONTH'].includes(payload.leave_encashment_formula)
        ? payload.leave_encashment_formula
        : 'BASIC_DA_26',
      overtime_multiplier: Math.max(0, Math.min(5, Number(payload.overtime_multiplier ?? 1))),
      standard_shift_hours: Math.max(1, Math.min(24, Number(payload.standard_shift_hours ?? 8))),
      rounding_mode: ['NEAREST_1', 'NEAREST_10', 'EXACT'].includes(payload.rounding_mode) ? payload.rounding_mode : 'NEAREST_1',
      payslip_prefix: String(payload.payslip_prefix || 'PAY').trim().toUpperCase().slice(0, 10),
      payslip_footer_note: String(payload.payslip_footer_note || '').trim() || null,
      authorized_signatory: String(payload.authorized_signatory || 'HR & Payroll Department').trim(),
      bank_debit_account: String(payload.bank_debit_account || '').trim() || null,
      updated_by: actor.user.id,
      updated_at: new Date().toISOString(),
    };

    const { data, error } = await actor.db
      .from('payroll_settings')
      .upsert(row, { onConflict: 'tenant_id' })
      .select('*')
      .single();
    if (error) throw error;

    await writePayrollAudit(actor, {
      action: 'UPDATE_SETTINGS',
      entityType: 'payroll_settings',
      entityId: data.id,
      summary: `Updated payroll statutory rules (PF=${row.pf_enabled}, ESI=${row.esi_enabled}, PT=${row.pt_enabled})`,
      after: row,
    });

    return { success: true, settings: data };
  } catch (err) {
    return { success: false, error: err?.message || 'Failed to save payroll settings.' };
  }
}

/**
 * 3. Create / Update Salary Structure Template
 */
export async function saveSalaryTemplate(payload = {}, requestedTenantId = null) {
  try {
    const actor = await requirePayrollActor({ write: true, requestedTenantId });
    const name = String(payload.template_name || '').trim();
    if (!name) return { success: false, error: 'Template name is required.' };

    const record = {
      tenant_id: actor.tenantId,
      template_name: name,
      description: String(payload.description || '').trim() || null,
      basic_pct: Math.max(0, Math.min(100, Number(payload.basic_pct ?? 50))),
      hra_pct: Math.max(0, Math.min(100, Number(payload.hra_pct ?? 20))),
      da_pct: Math.max(0, Math.min(100, Number(payload.da_pct ?? 0))),
      conveyance_fixed: Math.max(0, Number(payload.conveyance_fixed ?? 1600)),
      medical_fixed: Math.max(0, Number(payload.medical_fixed ?? 1250)),
      pf_applicable: payload.pf_applicable !== false,
      esi_applicable: payload.esi_applicable !== false,
      pt_applicable: Boolean(payload.pt_applicable),
      is_default: Boolean(payload.is_default),
      is_active: payload.is_active !== false,
      updated_at: new Date().toISOString(),
    };

    let data;
    if (payload.id && UUID_RE.test(String(payload.id))) {
      const { data: upd, error } = await actor.db
        .from('payroll_salary_templates')
        .update(record)
        .eq('id', payload.id)
        .eq('tenant_id', actor.tenantId)
        .select('*')
        .single();
      if (error) throw error;
      data = upd;
    } else {
      const { data: ins, error } = await actor.db
        .from('payroll_salary_templates')
        .insert({ ...record, created_by: actor.user.id })
        .select('*')
        .single();
      if (error) throw error;
      data = ins;
    }

    await writePayrollAudit(actor, {
      action: payload.id ? 'UPDATE_TEMPLATE' : 'CREATE_TEMPLATE',
      entityType: 'payroll_salary_templates',
      entityId: data.id,
      summary: `Saved salary template "${name}"`,
    });

    return { success: true, template: data };
  } catch (err) {
    return { success: false, error: err?.message || 'Failed to save salary template.' };
  }
}

/**
 * 4. Save / Revise Employee Payroll Profile (CTC + Bank + Statutory)
 */
export async function saveEmployeePayrollProfile(payload = {}, requestedTenantId = null) {
  try {
    const actor = await requirePayrollActor({ write: true, requestedTenantId });
    const email = normEmail(payload.emp_email);
    const empName = String(payload.emp_name || '').trim();
    if (!email || !empName) {
      return { success: false, error: 'Employee email and name are required.' };
    }

    const { data: existing } = await actor.db
      .from('payroll_employee_profiles')
      .select('*')
      .eq('tenant_id', actor.tenantId)
      .ilike('emp_email', email)
      .maybeSingle();

    const basic = Math.max(0, round2(payload.basic_amount || 0));
    const hra = Math.max(0, round2(payload.hra_amount || 0));
    const da = Math.max(0, round2(payload.da_amount || 0));
    const conveyance = Math.max(0, round2(payload.conveyance_amount || 0));
    const medical = Math.max(0, round2(payload.medical_amount || 0));
    const special = Math.max(0, round2(payload.special_allowance || 0));
    const otherFixed = Math.max(0, round2(payload.other_fixed_allowance || 0));
    const computedSum = round2(basic + hra + da + conveyance + medical + special + otherFixed);
    const monthlyGross = Math.max(0, round2(payload.monthly_gross ?? computedSum));

    const prevHistory = Array.isArray(existing?.revision_history) ? existing.revision_history : [];
    const nextHistory = [...prevHistory];
    if (existing && Number(existing.monthly_gross || 0) !== monthlyGross) {
      nextHistory.unshift({
        revised_at_ist: getISTTodayISO(),
        revised_by: actor.actorName,
        previous_gross: Number(existing.monthly_gross || 0),
        new_gross: monthlyGross,
        effective_from: payload.effective_from || getISTTodayISO(),
        note: String(payload.revision_note || 'Salary structure updated').trim(),
      });
    }

    const record = {
      tenant_id: actor.tenantId,
      user_id: payload.user_id && UUID_RE.test(String(payload.user_id)) ? payload.user_id : (existing?.user_id || null),
      emp_email: email,
      emp_code: String(payload.emp_code || existing?.emp_code || '').trim() || null,
      emp_name: empName,
      department: String(payload.department || existing?.department || 'General').trim(),
      designation: String(payload.designation || existing?.designation || 'Staff').trim(),
      branch_name: String(payload.branch_name || existing?.branch_name || 'Head Office').trim(),
      template_id: payload.template_id && UUID_RE.test(String(payload.template_id)) ? payload.template_id : null,
      effective_from: payload.effective_from || getISTTodayISO(),
      monthly_gross: monthlyGross,
      basic_amount: basic,
      hra_amount: hra,
      da_amount: da,
      conveyance_amount: conveyance,
      medical_amount: medical,
      special_allowance: special,
      other_fixed_allowance: otherFixed,
      pf_applicable: payload.pf_applicable !== false,
      pf_on_actual_basic: Boolean(payload.pf_on_actual_basic),
      esi_applicable: payload.esi_applicable !== false,
      pt_applicable: Boolean(payload.pt_applicable),
      gratuity_applicable: payload.gratuity_applicable !== false,
      date_of_joining: payload.date_of_joining || existing?.date_of_joining || null,
      pt_state: String(payload.pt_state || '').trim() || null,
      pt_override: payload.pt_override === '' || payload.pt_override === null || payload.pt_override === undefined
        ? null
        : Math.max(0, Number(payload.pt_override)),
      monthly_tds: Math.max(0, round2(payload.monthly_tds || 0)),
      payment_mode: ['NEFT', 'IMPS', 'UPI', 'CASH', 'CHEQUE'].includes(payload.payment_mode) ? payload.payment_mode : 'NEFT',
      bank_name: String(payload.bank_name || '').trim() || null,
      bank_account_holder: String(payload.bank_account_holder || empName).trim(),
      bank_account_number: String(payload.bank_account_number || '').trim() || null,
      bank_ifsc: String(payload.bank_ifsc || '').trim().toUpperCase() || null,
      upi_id: String(payload.upi_id || '').trim() || null,
      pan_number: String(payload.pan_number || '').trim().toUpperCase() || null,
      uan_number: String(payload.uan_number || '').trim() || null,
      esic_number: String(payload.esic_number || '').trim() || null,
      revision_history: nextHistory.slice(0, 30),
      is_active: true,
      updated_by: actor.user.id,
      updated_at: new Date().toISOString(),
    };

    const { data, error } = await actor.db
      .from('payroll_employee_profiles')
      .upsert(record, { onConflict: 'tenant_id,emp_email' })
      .select('*')
      .single();

    // Fallback when unique index is expression-based (lower(btrim(emp_email)))
    let saved = data;
    if (error) {
      if (existing?.id) {
        const { data: upd, error: uErr } = await actor.db
          .from('payroll_employee_profiles')
          .update(record)
          .eq('id', existing.id)
          .eq('tenant_id', actor.tenantId)
          .select('*')
          .single();
        if (uErr) throw uErr;
        saved = upd;
      } else {
        const { data: ins, error: iErr } = await actor.db
          .from('payroll_employee_profiles')
          .insert(record)
          .select('*')
          .single();
        if (iErr) throw iErr;
        saved = ins;
      }
    }

    await writePayrollAudit(actor, {
      action: existing ? 'UPDATE_EMPLOYEE_CTC' : 'CREATE_EMPLOYEE_CTC',
      entityType: 'payroll_employee_profiles',
      entityId: saved.id,
      summary: `Saved payroll profile for ${empName} (Monthly Gross ₹${monthlyGross})`,
      before: existing ? { monthly_gross: existing.monthly_gross } : null,
      after: { monthly_gross: monthlyGross },
    });

    return { success: true, profile: saved };
  } catch (err) {
    return { success: false, error: err?.message || 'Failed to save employee payroll profile.' };
  }
}

/**
 * 5. One-Click Sync Active Employees from user_roles into Payroll Profiles
 */
export async function bulkSyncEmployeesToPayroll({ requestedTenantId = null, branchFilter = 'All', templateId = null } = {}) {
  try {
    const actor = await requirePayrollActor({ write: true, requestedTenantId });
    const { db, tenantId } = actor;

    const [employees, profilesRes, templatesRes] = await Promise.all([
      fetchTenantActiveEmployees(db, tenantId, branchFilter),
      db.from('payroll_employee_profiles').select('emp_email').eq('tenant_id', tenantId),
      db.from('payroll_salary_templates').select('*').eq('tenant_id', tenantId).eq('is_active', true),
    ]);

    const existingEmails = new Set((profilesRes.data || []).map((p) => normEmail(p.emp_email)));
    const templates = templatesRes.data || [];
    const chosenTpl =
      (templateId && templates.find((t) => t.id === templateId)) ||
      templates.find((t) => t.is_default) ||
      templates[0] ||
      DEFAULT_PAYROLL_TEMPLATES[0];

    const missing = employees.filter((e) => !existingEmails.has(e.email));
    if (missing.length === 0) {
      return { success: true, addedCount: 0, message: 'All active employees already have payroll profiles.' };
    }

    const todayIso = getISTTodayISO();
    const rowsToInsert = missing.map((emp) => {
      const breakup = computeSalaryBreakupFromTemplate(emp.base_salary_hint || 0, chosenTpl);
      return {
        tenant_id: tenantId,
        user_id: emp.user_id,
        emp_email: emp.email,
        emp_code: emp.emp_code || null,
        emp_name: emp.emp_name,
        department: emp.department,
        designation: emp.designation,
        branch_name: emp.branch_name,
        template_id: chosenTpl?.id || null,
        effective_from: todayIso,
        ...breakup,
        pf_applicable: chosenTpl?.pf_applicable !== false,
        esi_applicable: chosenTpl?.esi_applicable !== false,
        pt_applicable: Boolean(chosenTpl?.pt_applicable),
        gratuity_applicable: true,
        date_of_joining: emp.date_of_joining || null,
        bank_account_holder: emp.emp_name,
        updated_by: actor.user.id,
      };
    });

    const { error: insErr } = await db.from('payroll_employee_profiles').insert(rowsToInsert);
    if (insErr) throw insErr;

    await writePayrollAudit(actor, {
      action: 'BULK_SYNC_EMPLOYEES',
      entityType: 'payroll_employee_profiles',
      summary: `Synced ${rowsToInsert.length} active employees from CRM directory into Payroll profiles`,
    });

    return {
      success: true,
      addedCount: rowsToInsert.length,
      message: `Added ${rowsToInsert.length} employee payroll profiles.`,
    };
  } catch (err) {
    return { success: false, error: err?.message || 'Failed to sync employees.' };
  }
}

/**
 * 6. Issue Staff Advance / Loan
 */
export async function createAdvanceOrLoan(payload = {}, requestedTenantId = null) {
  try {
    const actor = await requirePayrollActor({ write: true, requestedTenantId });
    const email = normEmail(payload.emp_email);
    const empName = String(payload.emp_name || '').trim();
    const principal = round2(payload.principal_amount || 0);
    const emi = round2(payload.emi_amount || 0);

    if (!email || !empName) return { success: false, error: 'Select an employee first.' };
    if (principal <= 0 || emi <= 0) return { success: false, error: 'Principal and monthly EMI must be greater than 0.' };

    const refNo = `ADV-${String(Date.now()).slice(-6)}`;
    const record = {
      tenant_id: actor.tenantId,
      user_id: payload.user_id && UUID_RE.test(String(payload.user_id)) ? payload.user_id : null,
      emp_email: email,
      emp_code: String(payload.emp_code || '').trim() || null,
      emp_name: empName,
      branch_name: String(payload.branch_name || 'Head Office').trim(),
      loan_type: ['SALARY_ADVANCE', 'STAFF_LOAN', 'FESTIVAL_ADVANCE', 'EMERGENCY_LOAN'].includes(payload.loan_type)
        ? payload.loan_type
        : 'SALARY_ADVANCE',
      reference_no: String(payload.reference_no || refNo).trim(),
      principal_amount: principal,
      emi_amount: Math.min(principal, emi),
      recovered_amount: 0,
      remaining_balance: principal,
      disbursed_date: payload.disbursed_date || getISTTodayISO(),
      start_year: Number(payload.start_year || new Date().getFullYear()),
      start_month: Number(payload.start_month || new Date().getMonth() + 1),
      status: 'ACTIVE',
      remarks: String(payload.remarks || '').trim() || null,
      approved_by: actor.user.id,
      approved_by_name: actor.actorName,
      created_by: actor.user.id,
    };

    const { data, error } = await actor.db
      .from('payroll_advances_loans')
      .insert(record)
      .select('*')
      .single();
    if (error) throw error;

    await writePayrollAudit(actor, {
      action: 'CREATE_ADVANCE_LOAN',
      entityType: 'payroll_advances_loans',
      entityId: data.id,
      summary: `Issued ${record.loan_type} of ₹${principal} (EMI ₹${record.emi_amount}/mo) to ${empName}`,
    });

    return { success: true, loan: data };
  } catch (err) {
    return { success: false, error: err?.message || 'Failed to create advance/loan.' };
  }
}

/**
 * 7. Update Loan Status (Pause / Resume / Manual Repayment / Close)
 */
export async function updateLoanStatus({
  loanId,
  status = null,
  manualRepaymentAmount = 0,
  repaymentMode = 'MANUAL_BANK',
  notes = '',
  requestedTenantId = null,
} = {}) {
  try {
    const actor = await requirePayrollActor({ write: true, requestedTenantId });
    if (!loanId || !UUID_RE.test(String(loanId))) return { success: false, error: 'Invalid loan ID.' };

    const { data: loan, error: lErr } = await actor.db
      .from('payroll_advances_loans')
      .select('*')
      .eq('id', loanId)
      .eq('tenant_id', actor.tenantId)
      .single();
    if (lErr || !loan) return { success: false, error: 'Advance/Loan record not found.' };

    let recovered = Number(loan.recovered_amount || 0);
    let remaining = Number(loan.remaining_balance || 0);
    let nextStatus = status || loan.status;

    const repayAmt = round2(manualRepaymentAmount || 0);
    if (repayAmt > 0 && remaining > 0) {
      const applied = Math.min(remaining, repayAmt);
      recovered = round2(recovered + applied);
      remaining = round2(Math.max(0, remaining - applied));
      if (remaining <= 0) nextStatus = 'CLOSED';

      const todayParts = getISTTodayISO().split('-');
      await actor.db.from('payroll_loan_repayments').insert({
        tenant_id: actor.tenantId,
        loan_id: loan.id,
        year: parseInt(todayParts[0], 10),
        month: parseInt(todayParts[1], 10),
        amount: applied,
        repayment_mode: ['MANUAL_CASH', 'MANUAL_BANK', 'WAIVED'].includes(repaymentMode) ? repaymentMode : 'MANUAL_BANK',
        notes: String(notes || 'Manual repayment').trim(),
        recorded_by: actor.user.id,
      });
    }

    if (!['ACTIVE', 'PAUSED', 'CLOSED', 'CANCELLED'].includes(nextStatus)) {
      nextStatus = loan.status;
    }

    const { data: updated, error: uErr } = await actor.db
      .from('payroll_advances_loans')
      .update({
        recovered_amount: recovered,
        remaining_balance: remaining,
        status: nextStatus,
        updated_at: new Date().toISOString(),
      })
      .eq('id', loan.id)
      .eq('tenant_id', actor.tenantId)
      .select('*')
      .single();
    if (uErr) throw uErr;

    await writePayrollAudit(actor, {
      action: repayAmt > 0 ? 'LOAN_MANUAL_REPAYMENT' : 'UPDATE_LOAN_STATUS',
      entityType: 'payroll_advances_loans',
      entityId: loan.id,
      summary: `Updated loan ${loan.reference_no} (${loan.emp_name}): status=${nextStatus}, remaining=₹${remaining}`,
    });

    return { success: true, loan: updated };
  } catch (err) {
    return { success: false, error: err?.message || 'Failed to update loan.' };
  }
}

/**
 * 8. Generate or Re-Sync Monthly Payroll Run (Read-Only Attendance Pull)
 */
export async function generateOrSyncPayrollRun({
  year,
  month,
  periodType = 'FULL_MONTH',
  branchName = 'All',
  departmentFilter = 'All',
  requestedTenantId = null,
} = {}) {
  try {
    const actor = await requirePayrollActor({ write: true, requestedTenantId });
    const { db, tenantId } = actor;

    const targetYear = Number(year);
    const targetMonth = Number(month);
    const safePeriod = periodType === 'ADVANCE_HALF' ? 'ADVANCE_HALF' : 'FULL_MONTH';
    const cleanBranch = String(branchName || 'All').trim() || 'All';
    const cleanDept = String(departmentFilter || 'All').trim() || 'All';

    if (!targetYear || targetYear < 2020 || targetMonth < 1 || targetMonth > 12) {
      return { success: false, error: 'Please select a valid payroll year and month.' };
    }

    const settings = await ensurePayrollDefaults(db, tenantId, actor.user.id, actor.userCompany);

    // Check existing non-archived run for this tenant + period + branch
    const { data: existingRun } = await db
      .from('payroll_runs')
      .select('*')
      .eq('tenant_id', tenantId)
      .eq('year', targetYear)
      .eq('month', targetMonth)
      .eq('period_type', safePeriod)
      .ilike('branch_name', cleanBranch)
      .neq('status', 'ARCHIVED')
      .maybeSingle();

    if (existingRun && ['LOCKED', 'DISBURSED'].includes(existingRun.status)) {
      return {
        success: false,
        error: `Payroll run ${existingRun.run_code} is already ${existingRun.status}. Unlock it first (Admin only) to re-sync attendance.`,
      };
    }

    // READ-ONLY Attendance Pull via existing Smart Attendance matrix engine
    let attendanceMatrix = null;
    try {
      attendanceMatrix = await getTeamMonthlyMatrix({
        year: targetYear,
        month: targetMonth,
        department: cleanDept,
        tenantId,
        company: cleanBranch !== 'All' ? cleanBranch : actor.userCompany,
        periodType: safePeriod,
        adjustLeaves: true,
      });
    } catch (attErr) {
      console.warn('Payroll read-only attendance matrix fallback warning:', attErr?.message);
    }

    const daysInMonth = attendanceMatrix?.daysInMonth || getDaysInMonth(targetYear, targetMonth);
    const attendanceByEmail = new Map();
    for (const row of attendanceMatrix?.rows || []) {
      const em = normEmail(row.email);
      if (em) attendanceByEmail.set(em, row);
    }

    // Read-only pending leave/regularization warning counts
    let pendingLeavesCount = 0;
    try {
      const { count } = await db
        .from('employee_leaves')
        .select('id', { count: 'exact', head: true })
        .eq('tenant_id', tenantId)
        .eq('status', 'PENDING');
      pendingLeavesCount = count || 0;
    } catch {}

    // Load employee payroll profiles, active directory & active loans
    const [profilesRes, loansRes, activeEmps] = await Promise.all([
      db.from('payroll_employee_profiles').select('*').eq('tenant_id', tenantId).eq('is_active', true),
      db.from('payroll_advances_loans').select('*').eq('tenant_id', tenantId).eq('status', 'ACTIVE'),
      fetchTenantActiveEmployees(db, tenantId, cleanBranch),
    ]);

    const profileByEmail = new Map();
    for (const p of profilesRes.data || []) {
      profileByEmail.set(normEmail(p.emp_email), p);
    }

    const loansByEmail = new Map();
    const targetPeriodSerial = targetYear * 12 + targetMonth;
    for (const l of loansRes.data || []) {
      const startSerial = Number(l.start_year || 0) * 12 + Number(l.start_month || 0);
      if (startSerial > targetPeriodSerial) continue;
      if (Number(l.remaining_balance || 0) <= 0) continue;
      const em = normEmail(l.emp_email);
      if (!loansByEmail.has(em)) loansByEmail.set(em, []);
      loansByEmail.get(em).push(l);
    }

    // Load approved Leave Encashments & Gratuity Claims queued for this Year/Month (graceful if migration 74 not run yet)
    const encashByEmail = new Map();
    const gratuityByEmail = new Map();
    try {
      const [encRes, gratRes] = await Promise.all([
        db
          .from('payroll_leave_encashments')
          .select('*')
          .eq('tenant_id', tenantId)
          .eq('payout_year', targetYear)
          .eq('payout_month', targetMonth)
          .in('status', ['APPROVED', 'SETTLED']),
        db
          .from('payroll_gratuity_claims')
          .select('*')
          .eq('tenant_id', tenantId)
          .eq('payout_year', targetYear)
          .eq('payout_month', targetMonth)
          .in('status', ['APPROVED', 'SETTLED']),
      ]);
      for (const ec of encRes.data || []) {
        const em = normEmail(ec.emp_email);
        const cur = encashByEmail.get(em) || { days: 0, amount: 0 };
        cur.days = round2(cur.days + Number(ec.encash_days || 0));
        cur.amount = round2(cur.amount + Number(ec.encash_amount || 0));
        encashByEmail.set(em, cur);
      }
      for (const gc of gratRes.data || []) {
        const em = normEmail(gc.emp_email);
        gratuityByEmail.set(em, round2((gratuityByEmail.get(em) || 0) + Number(gc.approved_payout || 0)));
      }
    } catch {}

    // Create or reuse DRAFT/REVIEWED run
    const runCode = existingRun?.run_code ||
      `${settings.payslip_prefix || 'PAY'}-${targetYear}${String(targetMonth).padStart(2, '0')}${safePeriod === 'ADVANCE_HALF' ? '-ADV' : ''}`;

    let run = existingRun;
    if (!run) {
      const { data: insertedRun, error: rErr } = await db
        .from('payroll_runs')
        .insert({
          tenant_id: tenantId,
          run_code: runCode,
          branch_name: cleanBranch,
          department_filter: cleanDept,
          year: targetYear,
          month: targetMonth,
          period_type: safePeriod,
          days_in_month: daysInMonth,
          status: 'DRAFT',
          attendance_synced_at: new Date().toISOString(),
          created_by: actor.user.id,
          created_by_name: actor.actorName,
        })
        .select('*')
        .single();
      if (rErr) throw rErr;
      run = insertedRun;
    } else {
      const { data: updRun, error: uErr } = await db
        .from('payroll_runs')
        .update({
          days_in_month: daysInMonth,
          department_filter: cleanDept,
          attendance_synced_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        })
        .eq('id', run.id)
        .select('*')
        .single();
      if (uErr) throw uErr;
      run = updRun;
    }

    // Preserve any existing inline adjustments / hold flags on re-sync
    const { data: prevItems } = await db
      .from('payroll_run_items')
      .select('*')
      .eq('run_id', run.id);
    const prevByEmail = new Map((prevItems || []).map((it) => [normEmail(it.emp_email), it]));

    // Build unified employee universe (profiles + active employees + attendance rows)
    const empMap = new Map();
    for (const emp of activeEmps) {
      if (cleanDept !== 'All' && String(emp.department || '').toLowerCase() !== cleanDept.toLowerCase()) continue;
      empMap.set(emp.email, emp);
    }
    for (const [em, prof] of profileByEmail.entries()) {
      if (cleanBranch !== 'All' && String(prof.branch_name || '').toLowerCase() !== cleanBranch.toLowerCase()) continue;
      if (cleanDept !== 'All' && String(prof.department || '').toLowerCase() !== cleanDept.toLowerCase()) continue;
      if (!empMap.has(em)) {
        empMap.set(em, {
          user_id: prof.user_id,
          email: em,
          emp_code: prof.emp_code || '',
          emp_name: prof.emp_name,
          department: prof.department || 'General',
          designation: prof.designation || 'Staff',
          branch_name: prof.branch_name || 'Head Office',
          base_salary_hint: Number(prof.monthly_gross || 0),
        });
      }
    }

    const itemRows = [];
    for (const [em, emp] of empMap.entries()) {
      const profile = profileByEmail.get(em) || {
        monthly_gross: emp.base_salary_hint || 0,
        pf_applicable: settings.pf_enabled,
        esi_applicable: settings.esi_enabled,
        pt_applicable: settings.pt_enabled,
        payment_mode: 'NEFT',
      };
      const attRow = attendanceByEmail.get(em);
      const attSummary = attRow?.summary || {
        totalPresent: 0,
        totalHalfDays: 0,
        totalAbsent: 0,
        totalSundays: 0,
        totalHolidays: 0,
        totalLeavePayableDays: 0,
        totalPayableDays: 0,
        totalMinutesWorked: 0,
        baseSalary: Number(profile.monthly_gross || emp.base_salary_hint || 0),
      };

      const prev = prevByEmail.get(em);
      const queuedEncash = encashByEmail.get(em);
      const queuedGratuity = gratuityByEmail.get(em);
      const mergedAdj = {
        ...(prev?.adjustments_json || {}),
        leave_encashment_days: queuedEncash ? queuedEncash.days : Number(prev?.adjustments_json?.leave_encashment_days || 0),
        leave_encashment_amount: queuedEncash ? queuedEncash.amount : Number(prev?.adjustments_json?.leave_encashment_amount || 0),
        gratuity_payout_amount: queuedGratuity || Number(prev?.adjustments_json?.gratuity_payout_amount || 0),
      };
      const calc = calculateEmployeePayrollRow({
        profile,
        attendanceSummary: attSummary,
        adjustments: mergedAdj,
        activeLoans: loansByEmail.get(em) || [],
        settings,
        daysInMonth,
        month: targetMonth,
        periodType: safePeriod,
      });

      const isOnHold = Boolean(prev?.is_on_hold);
      itemRows.push({
        tenant_id: tenantId,
        run_id: run.id,
        user_id: profile.user_id || emp.user_id || null,
        emp_email: em,
        emp_code: profile.emp_code || emp.emp_code || attRow?.emp_id || null,
        emp_name: profile.emp_name || emp.emp_name,
        department: profile.department || emp.department || 'General',
        designation: profile.designation || emp.designation || 'Staff',
        branch_name: profile.branch_name || emp.branch_name || 'Head Office',
        ...calc,
        is_on_hold: isOnHold,
        hold_reason: prev?.hold_reason || null,
        payment_status: isOnHold ? 'HOLD' : 'PENDING',
        payment_mode: profile.payment_mode || 'NEFT',
        bank_snapshot_json: {
          bank_name: profile.bank_name || '',
          account_holder: profile.bank_account_holder || emp.emp_name,
          account_number: profile.bank_account_number || '',
          ifsc: profile.bank_ifsc || '',
          upi_id: profile.upi_id || '',
        },
        statutory_snapshot_json: {
          pan: profile.pan_number || '',
          uan: profile.uan_number || '',
          esic: profile.esic_number || '',
        },
        updated_at: new Date().toISOString(),
      });
    }

    // Upsert items cleanly by checking existing item IDs
    for (const row of itemRows) {
      const prev = prevByEmail.get(row.emp_email);
      if (prev?.id) {
        await db.from('payroll_run_items').update(row).eq('id', prev.id);
      } else {
        await db.from('payroll_run_items').insert(row);
      }
    }

    const updatedRun = await recalculateAndPersistRunTotals(db, run.id);
    const { data: finalItems } = await db
      .from('payroll_run_items')
      .select('*')
      .eq('run_id', run.id)
      .order('emp_name');

    await writePayrollAudit(actor, {
      action: existingRun ? 'SYNC_PAYROLL_RUN' : 'CREATE_PAYROLL_RUN',
      entityType: 'payroll_runs',
      entityId: run.id,
      summary: `${existingRun ? 'Synced' : 'Generated'} ${run.run_code} for ${itemRows.length} employees (Net ₹${updatedRun.total_net_pay})`,
    });

    return {
      success: true,
      run: updatedRun,
      items: finalItems || [],
      warnings: {
        pendingLeavesCount,
        missingSalaryCount: (finalItems || []).filter((x) => Number(x.fixed_monthly_gross || 0) <= 0).length,
        missingBankCount: (finalItems || []).filter((x) => !x.bank_snapshot_json?.account_number).length,
      },
    };
  } catch (err) {
    return { success: false, error: err?.message || 'Failed to generate payroll run.' };
  }
}

/**
 * 9. Fetch Single Payroll Run + All Employee Items
 */
export async function getPayrollRunDetails(runId, requestedTenantId = null) {
  try {
    const actor = await requirePayrollActor({ requestedTenantId });
    if (!runId || !UUID_RE.test(String(runId))) return { success: false, error: 'Invalid payroll run ID.' };

    const { data: run, error: rErr } = await actor.db
      .from('payroll_runs')
      .select('*')
      .eq('id', runId)
      .eq('tenant_id', actor.tenantId)
      .single();
    if (rErr || !run) return { success: false, error: 'Payroll run not found.' };

    const { data: items, error: iErr } = await actor.db
      .from('payroll_run_items')
      .select('*')
      .eq('run_id', run.id)
      .order('emp_name');
    if (iErr) throw iErr;

    return { success: true, run, items: items || [] };
  } catch (err) {
    return { success: false, error: err?.message || 'Failed to load payroll run details.' };
  }
}

/**
 * 10. Inline Update Employee Adjustments / Hold Status in DRAFT or REVIEWED Run
 */
export async function updatePayrollRunItem({
  runItemId,
  adjustments = {},
  isOnHold = false,
  holdReason = '',
  requestedTenantId = null,
} = {}) {
  try {
    const actor = await requirePayrollActor({ write: true, requestedTenantId });
    const { db, tenantId } = actor;

    const { data: item, error: iErr } = await db
      .from('payroll_run_items')
      .select('*, payroll_runs!inner(*)')
      .eq('id', runItemId)
      .eq('tenant_id', tenantId)
      .single();
    if (iErr || !item) return { success: false, error: 'Payroll item not found.' };

    const run = item.payroll_runs;
    if (!['DRAFT', 'REVIEWED'].includes(run.status)) {
      return { success: false, error: `Cannot edit items because run is ${run.status}.` };
    }

    const [settings, profRes, loansRes] = await Promise.all([
      ensurePayrollDefaults(db, tenantId, actor.user.id, actor.userCompany),
      db.from('payroll_employee_profiles').select('*').eq('tenant_id', tenantId).ilike('emp_email', item.emp_email).maybeSingle(),
      db.from('payroll_advances_loans').select('*').eq('tenant_id', tenantId).ilike('emp_email', item.emp_email).eq('status', 'ACTIVE'),
    ]);

    const profile = profRes.data || {
      monthly_gross: item.fixed_monthly_gross,
      pf_applicable: settings.pf_enabled,
      esi_applicable: settings.esi_enabled,
      pt_applicable: settings.pt_enabled,
    };

    const calc = calculateEmployeePayrollRow({
      profile,
      attendanceSummary: {
        totalPresent: item.present_days,
        totalHalfDays: item.half_days,
        totalAbsent: item.absent_days,
        totalSundays: item.paid_sundays,
        totalHolidays: item.paid_holidays,
        totalLeavePayableDays: item.paid_leaves,
        totalPayableDays: item.payable_days,
        totalMinutesWorked: item.total_minutes_worked,
        baseSalary: item.fixed_monthly_gross,
      },
      adjustments,
      activeLoans: loansRes.data || [],
      settings,
      daysInMonth: run.days_in_month,
      month: run.month,
      periodType: run.period_type,
    });

    const { data: updatedItem, error: uErr } = await db
      .from('payroll_run_items')
      .update({
        ...calc,
        is_on_hold: Boolean(isOnHold),
        hold_reason: isOnHold ? String(holdReason || 'Held by HR').trim() : null,
        payment_status: isOnHold ? 'HOLD' : 'PENDING',
        updated_at: new Date().toISOString(),
      })
      .eq('id', item.id)
      .select('*')
      .single();
    if (uErr) throw uErr;

    const updatedRun = await recalculateAndPersistRunTotals(db, run.id);

    return { success: true, item: updatedItem, run: updatedRun };
  } catch (err) {
    return { success: false, error: err?.message || 'Failed to update employee payroll row.' };
  }
}

/**
 * 11. Transition Payroll Run Lifecycle (DRAFT -> REVIEWED -> LOCKED -> DISBURSED / UNLOCK / ARCHIVE)
 */
export async function transitionPayrollRunStatus({
  runId,
  targetStatus,
  paymentUtrBatch = '',
  notes = '',
  requestedTenantId = null,
} = {}) {
  try {
    const needsManage = ['LOCKED', 'DISBURSED', 'REVIEWED', 'ARCHIVED'].includes(targetStatus);
    const actor = await requirePayrollActor({ write: true, manage: needsManage, requestedTenantId });
    const { db, tenantId } = actor;

    const { data: run, error: rErr } = await db
      .from('payroll_runs')
      .select('*')
      .eq('id', runId)
      .eq('tenant_id', tenantId)
      .single();
    if (rErr || !run) return { success: false, error: 'Payroll run not found.' };

    const nowIso = new Date().toISOString();
    const settings = await ensurePayrollDefaults(db, tenantId, actor.user.id, actor.userCompany);

    if (targetStatus === 'LOCKED') {
      if (!['DRAFT', 'REVIEWED'].includes(run.status)) {
        return { success: false, error: `Only DRAFT or REVIEWED runs can be locked (current: ${run.status}).` };
      }

      const { data: items } = await db
        .from('payroll_run_items')
        .select('*')
        .eq('run_id', run.id)
        .order('emp_name');

      const prefix = settings.payslip_prefix || 'PAY';
      const mShort = MONTH_SHORT[Math.max(0, Math.min(11, run.month - 1))];

      // Assign permanent payslip numbers & post loan EMI deductions idempotently
      let seq = 1;
      for (const it of items || []) {
        const slipNo = it.payslip_number || `${prefix}-${mShort}${run.year}-${String(seq).padStart(3, '0')}`;
        seq += 1;
        await db
          .from('payroll_run_items')
          .update({ payslip_number: slipNo, updated_at: nowIso })
          .eq('id', it.id);

        const emiCut = round2(it.loan_emi_deduction || 0);
        if (emiCut > 0) {
          const { data: empLoans } = await db
            .from('payroll_advances_loans')
            .select('*')
            .eq('tenant_id', tenantId)
            .ilike('emp_email', it.emp_email)
            .eq('status', 'ACTIVE')
            .order('created_at', { ascending: true });

          let leftToApply = emiCut;
          for (const loan of empLoans || []) {
            if (leftToApply <= 0) break;
            const rem = round2(loan.remaining_balance || 0);
            if (rem <= 0) continue;
            const applyAmt = round2(Math.min(rem, leftToApply));

            const { error: repErr } = await db.from('payroll_loan_repayments').insert({
              tenant_id: tenantId,
              loan_id: loan.id,
              run_id: run.id,
              run_item_id: it.id,
              year: run.year,
              month: run.month,
              amount: applyAmt,
              repayment_mode: 'PAYROLL_EMI',
              notes: `Auto-deducted in ${run.run_code}`,
              recorded_by: actor.user.id,
            });
            if (!repErr) {
              const newRem = round2(Math.max(0, rem - applyAmt));
              const newRec = round2(Number(loan.recovered_amount || 0) + applyAmt);
              await db
                .from('payroll_advances_loans')
                .update({
                  recovered_amount: newRec,
                  remaining_balance: newRem,
                  status: newRem <= 0 ? 'CLOSED' : 'ACTIVE',
                  updated_at: nowIso,
                })
                .eq('id', loan.id);
              leftToApply = round2(leftToApply - applyAmt);
            }
          }
        }
      }

      const { data: lockedRun, error: lErr } = await db
        .from('payroll_runs')
        .update({
          status: 'LOCKED',
          locked_at: nowIso,
          locked_by: actor.user.id,
          locked_by_name: actor.actorName,
          notes: notes || run.notes,
          updated_at: nowIso,
        })
        .eq('id', run.id)
        .select('*')
        .single();
      if (lErr) throw lErr;

      // Mark queued Leave Encashments & Gratuity Claims as SETTLED
      try {
        await Promise.all([
          db
            .from('payroll_leave_encashments')
            .update({ status: 'SETTLED', run_id: run.id, updated_at: nowIso })
            .eq('tenant_id', tenantId)
            .eq('payout_year', run.year)
            .eq('payout_month', run.month)
            .eq('status', 'APPROVED'),
          db
            .from('payroll_gratuity_claims')
            .update({ status: 'SETTLED', run_id: run.id, updated_at: nowIso })
            .eq('tenant_id', tenantId)
            .eq('payout_year', run.year)
            .eq('payout_month', run.month)
            .eq('status', 'APPROVED'),
        ]);
      } catch {}

      await writePayrollAudit(actor, {
        action: 'LOCK_PAYROLL_RUN',
        entityType: 'payroll_runs',
        entityId: run.id,
        summary: `Locked payroll run ${run.run_code} (Net ₹${lockedRun.total_net_pay}, ${lockedRun.employee_count} employees)`,
      });

      return { success: true, run: lockedRun };
    }

    if (targetStatus === 'DISBURSED') {
      if (run.status !== 'LOCKED') {
        return { success: false, error: 'Lock the payroll run first before marking as DISBURSED.' };
      }
      const cleanUtr = String(paymentUtrBatch || '').trim() || `BATCH-${run.run_code}`;
      await db
        .from('payroll_run_items')
        .update({
          payment_status: 'PAID',
          payment_utr: cleanUtr,
          paid_at: nowIso,
          updated_at: nowIso,
        })
        .eq('run_id', run.id)
        .eq('is_on_hold', false);

      const { data: disbursedRun, error: dErr } = await db
        .from('payroll_runs')
        .update({
          status: 'DISBURSED',
          disbursed_at: nowIso,
          disbursed_by: actor.user.id,
          disbursed_by_name: actor.actorName,
          payment_utr_batch: cleanUtr,
          notes: notes || run.notes,
          updated_at: nowIso,
        })
        .eq('id', run.id)
        .select('*')
        .single();
      if (dErr) throw dErr;

      await writePayrollAudit(actor, {
        action: 'DISBURSE_PAYROLL_RUN',
        entityType: 'payroll_runs',
        entityId: run.id,
        summary: `Marked ${run.run_code} as DISBURSED (Batch UTR: ${cleanUtr})`,
      });

      return { success: true, run: disbursedRun };
    }

    if (targetStatus === 'REVIEWED' && run.status === 'LOCKED') {
      // Unlock: reverse linked loan repayments cleanly
      const { data: reps } = await db
        .from('payroll_loan_repayments')
        .select('*')
        .eq('run_id', run.id);

      for (const rep of reps || []) {
        const { data: loan } = await db
          .from('payroll_advances_loans')
          .select('*')
          .eq('id', rep.loan_id)
          .maybeSingle();
        if (loan) {
          const restoredRem = round2(Number(loan.remaining_balance || 0) + Number(rep.amount || 0));
          const restoredRec = round2(Math.max(0, Number(loan.recovered_amount || 0) - Number(rep.amount || 0)));
          await db
            .from('payroll_advances_loans')
            .update({
              recovered_amount: restoredRec,
              remaining_balance: restoredRem,
              status: restoredRem > 0 ? 'ACTIVE' : 'CLOSED',
              updated_at: nowIso,
            })
            .eq('id', loan.id);
        }
      }
      if ((reps || []).length > 0) {
        await db.from('payroll_loan_repayments').delete().eq('run_id', run.id);
      }
      try {
        await Promise.all([
          db.from('payroll_leave_encashments').update({ status: 'APPROVED', run_id: null, updated_at: nowIso }).eq('run_id', run.id).eq('status', 'SETTLED'),
          db.from('payroll_gratuity_claims').update({ status: 'APPROVED', run_id: null, updated_at: nowIso }).eq('run_id', run.id).eq('status', 'SETTLED'),
        ]);
      } catch {}
    }

    if (!['DRAFT', 'REVIEWED', 'ARCHIVED'].includes(targetStatus)) {
      return { success: false, error: 'Unsupported status transition.' };
    }
    if (targetStatus === 'ARCHIVED' && ['LOCKED', 'DISBURSED'].includes(run.status)) {
      return { success: false, error: 'Cannot archive a LOCKED or DISBURSED payroll run.' };
    }

    const { data: updRun, error: uErr } = await db
      .from('payroll_runs')
      .update({
        status: targetStatus,
        notes: notes || run.notes,
        updated_at: nowIso,
      })
      .eq('id', run.id)
      .select('*')
      .single();
    if (uErr) throw uErr;

    await writePayrollAudit(actor, {
      action: `RUN_STATUS_${targetStatus}`,
      entityType: 'payroll_runs',
      entityId: run.id,
      summary: `Changed ${run.run_code} status from ${run.status} to ${targetStatus}`,
    });

    return { success: true, run: updRun };
  } catch (err) {
    return { success: false, error: err?.message || 'Failed to update payroll run status.' };
  }
}

/**
 * 12. Release Hold / Mark Single Employee Payslip as Paid
 */
export async function markPayslipItemPaid({ runItemId, paymentUtr = '', releaseHold = false, requestedTenantId = null } = {}) {
  try {
    const actor = await requirePayrollActor({ manage: true, requestedTenantId });
    const nowIso = new Date().toISOString();
    const { data, error } = await actor.db
      .from('payroll_run_items')
      .update({
        is_on_hold: releaseHold ? false : undefined,
        hold_reason: releaseHold ? null : undefined,
        payment_status: 'PAID',
        payment_utr: String(paymentUtr || '').trim() || `PAID-${String(Date.now()).slice(-6)}`,
        paid_at: nowIso,
        updated_at: nowIso,
      })
      .eq('id', runItemId)
      .eq('tenant_id', actor.tenantId)
      .select('*')
      .single();
    if (error) throw error;

    await writePayrollAudit(actor, {
      action: 'MARK_PAYSLIP_PAID',
      entityType: 'payroll_run_items',
      entityId: data.id,
      summary: `Marked ${data.emp_name} payslip ${data.payslip_number || ''} as PAID (UTR: ${data.payment_utr})`,
    });

    return { success: true, item: data };
  } catch (err) {
    return { success: false, error: err?.message || 'Failed to mark payslip paid.' };
  }
}


/**
 * 13. Read-Only Leave Balance & Gratuity Eligibility Overview (linked to Smart Attendance Leave Policy)
 */
export async function getPayrollLeaveAndGratuityOverview({
  year = null,
  branchFilter = 'All',
  requestedTenantId = null,
} = {}) {
  try {
    const actor = await requirePayrollActor({ requestedTenantId });
    const { db, tenantId } = actor;
    const istNow = getISTYearMonth();
    const targetYear = Number(year || istNow.year);
    const settings = await ensurePayrollDefaults(db, tenantId, actor.user.id, actor.userCompany);

    const [employees, profilesRes, leaveReportRes] = await Promise.all([
      fetchTenantActiveEmployees(db, tenantId, branchFilter),
      db.from('payroll_employee_profiles').select('*').eq('tenant_id', tenantId).eq('is_active', true),
      getTeamLeaveReport({
        tenantId,
        userCompany: branchFilter !== 'All' ? branchFilter : actor.userCompany,
        year: targetYear,
      }).catch(() => ({ success: false, data: { roster: [] } })),
    ]);

    let encashments = [];
    let gratuityClaims = [];
    let migration74Pending = false;
    try {
      const [encRes, gratRes] = await Promise.all([
        db.from('payroll_leave_encashments').select('*').eq('tenant_id', tenantId).order('created_at', { ascending: false }).limit(200),
        db.from('payroll_gratuity_claims').select('*').eq('tenant_id', tenantId).order('created_at', { ascending: false }).limit(200),
      ]);
      if (encRes.error && isMissingTableError(encRes.error)) migration74Pending = true;
      else encashments = encRes.data || [];
      if (gratRes.error && isMissingTableError(gratRes.error)) migration74Pending = true;
      else gratuityClaims = gratRes.data || [];
    } catch {
      migration74Pending = true;
    }

    const profileByEmail = new Map((profilesRes.data || []).map((p) => [normEmail(p.emp_email), p]));
    const leaveByEmail = new Map((leaveReportRes?.data?.roster || []).map((r) => [normEmail(r.email), r]));

    // Track already encashed days in targetYear per employee+type (non-cancelled)
    const encashedByEmp = new Map();
    for (const ec of encashments) {
      if (ec.status === 'CANCELLED' || Number(ec.payout_year) !== targetYear) continue;
      const key = `${normEmail(ec.emp_email)}::${ec.leave_type}`;
      encashedByEmp.set(key, round2((encashedByEmp.get(key) || 0) + Number(ec.encash_days || 0)));
    }

    const rows = employees.map((emp) => {
      const prof = profileByEmail.get(emp.email) || {};
      const lv = leaveByEmail.get(emp.email) || {};
      const doj = prof.date_of_joining || (lv.doj ? String(lv.doj).slice(0, 10) : null) || emp.date_of_joining || null;
      const basicDa = round2(Number(prof.basic_amount || 0) + Number(prof.da_amount || 0));
      const fixedGross = round2(Number(prof.monthly_gross || emp.base_salary_hint || 0));

      const gratuity = computeGratuityEligibilityAndAmount({
        doj,
        basicPlusDa: basicDa > 0 ? basicDa : fixedGross * 0.5,
        minYears: settings.gratuity_min_years ?? 5,
        maxCap: settings.gratuity_max_cap ?? 2000000,
      });

      const elRaw = Number(lv.el?.balance ?? 0);
      const cplRaw = Number(lv.cpl?.balance ?? 0);
      const alreadyElEncashed = encashedByEmp.get(`${emp.email}::EL`) || 0;
      const alreadyCplEncashed = encashedByEmp.get(`${emp.email}::CPL`) || 0;

      const elAvailable = Math.max(0, round2(elRaw - alreadyElEncashed));
      const cplAvailable = Math.max(0, round2(cplRaw - alreadyCplEncashed));

      const encashPreview = computeLeaveEncashmentAmount({
        fixedMonthlyGross: fixedGross,
        basicPlusDa: basicDa,
        days: 1,
        formula: settings.leave_encashment_formula || 'BASIC_DA_26',
      });

      return {
        user_id: emp.user_id,
        emp_email: emp.email,
        emp_code: prof.emp_code || emp.emp_code || '',
        emp_name: prof.emp_name || emp.emp_name,
        department: prof.department || emp.department || 'General',
        branch_name: prof.branch_name || emp.branch_name || 'Head Office',
        date_of_joining: doj,
        fixed_monthly_gross: fixedGross,
        basic_plus_da: basicDa,
        gratuity_applicable: prof.gratuity_applicable !== false,
        gratuity,
        el_raw: elRaw,
        el_encashed_ytd: alreadyElEncashed,
        el_available: elAvailable,
        el_locked: Boolean(lv.el?.isLocked),
        cpl_available: cplAvailable,
        daily_encash_rate: encashPreview.dailyRate,
      };
    });

    return {
      success: true,
      migration74Pending,
      year: targetYear,
      settings,
      rows,
      encashments,
      gratuityClaims,
    };
  } catch (err) {
    return { success: false, error: err?.message || 'Failed to load Gratuity & Leave Encashment overview.' };
  }
}

/**
 * 14. Approve & Queue Leave Encashment for a Monthly Payroll Run
 */
export async function createLeaveEncashment(payload = {}, requestedTenantId = null) {
  try {
    const actor = await requirePayrollActor({ write: true, requestedTenantId });
    const { db, tenantId } = actor;
    const email = normEmail(payload.emp_email);
    const empName = String(payload.emp_name || '').trim();
    const encashDays = round2(payload.encash_days || 0);
    const payoutYear = Number(payload.payout_year);
    const payoutMonth = Number(payload.payout_month);

    if (!email || !empName) return { success: false, error: 'Select an employee first.' };
    if (encashDays <= 0) return { success: false, error: 'Encash days must be greater than 0.' };
    if (!payoutYear || payoutMonth < 1 || payoutMonth > 12) return { success: false, error: 'Select valid payout month & year.' };

    const settings = await ensurePayrollDefaults(db, tenantId, actor.user.id, actor.userCompany);
    const { data: prof } = await db
      .from('payroll_employee_profiles')
      .select('*')
      .eq('tenant_id', tenantId)
      .ilike('emp_email', email)
      .maybeSingle();

    const fixedGross = Number(prof?.monthly_gross || payload.fixed_monthly_gross || 0);
    const basicDa = round2(Number(prof?.basic_amount || 0) + Number(prof?.da_amount || 0));
    const formula = settings.leave_encashment_formula || 'BASIC_DA_26';

    const { dailyRate, amount } = computeLeaveEncashmentAmount({
      fixedMonthlyGross: fixedGross,
      basicPlusDa: basicDa,
      days: encashDays,
      formula,
      daysInMonth: getDaysInMonth(payoutYear, payoutMonth),
    });

    const finalAmount = payload.amount_override !== undefined && payload.amount_override !== '' && Number(payload.amount_override) > 0
      ? Math.round(Number(payload.amount_override))
      : amount;

    if (finalAmount <= 0) {
      return { success: false, error: 'Calculated encashment amount is ₹0. Configure employee CTC first or provide override amount.' };
    }

    const { data, error } = await db
      .from('payroll_leave_encashments')
      .insert({
        tenant_id: tenantId,
        user_id: prof?.user_id || payload.user_id || null,
        emp_email: email,
        emp_code: prof?.emp_code || payload.emp_code || null,
        emp_name: empName,
        department: prof?.department || payload.department || 'General',
        branch_name: prof?.branch_name || payload.branch_name || 'Head Office',
        leave_type: ['EL', 'CPL', 'OTHER'].includes(payload.leave_type) ? payload.leave_type : 'EL',
        encash_days: encashDays,
        available_balance_snapshot: Number(payload.available_balance_snapshot || 0),
        daily_rate: dailyRate,
        encash_amount: finalAmount,
        formula_used: formula,
        payout_year: payoutYear,
        payout_month: payoutMonth,
        status: 'APPROVED',
        remarks: String(payload.remarks || '').trim() || null,
        approved_by: actor.user.id,
        approved_by_name: actor.actorName,
      })
      .select('*')
      .single();
    if (error) throw error;

    await writePayrollAudit(actor, {
      action: 'CREATE_LEAVE_ENCASHMENT',
      entityType: 'payroll_leave_encashments',
      entityId: data.id,
      summary: `Approved ${encashDays} ${data.leave_type} encashment (₹${finalAmount}) for ${empName} (${payoutMonth}/${payoutYear})`,
    });

    return { success: true, encashment: data };
  } catch (err) {
    return { success: false, error: err?.message || 'Failed to create leave encashment.' };
  }
}

export async function cancelLeaveEncashment(id, requestedTenantId = null) {
  try {
    const actor = await requirePayrollActor({ write: true, requestedTenantId });
    const { data, error } = await actor.db
      .from('payroll_leave_encashments')
      .update({ status: 'CANCELLED', updated_at: new Date().toISOString() })
      .eq('id', id)
      .eq('tenant_id', actor.tenantId)
      .eq('status', 'APPROVED')
      .select('*')
      .single();
    if (error || !data) return { success: false, error: 'Only un-settled APPROVED encashments can be cancelled.' };
    return { success: true, encashment: data };
  } catch (err) {
    return { success: false, error: err?.message || 'Failed to cancel leave encashment.' };
  }
}

/**
 * 15. Approve & Queue Gratuity Settlement / Payout for a Monthly Payroll Run
 */
export async function createGratuityClaim(payload = {}, requestedTenantId = null) {
  try {
    const actor = await requirePayrollActor({ manage: true, requestedTenantId });
    const { db, tenantId } = actor;
    const email = normEmail(payload.emp_email);
    const empName = String(payload.emp_name || '').trim();
    const payoutYear = Number(payload.payout_year);
    const payoutMonth = Number(payload.payout_month);

    if (!email || !empName) return { success: false, error: 'Select an employee first.' };
    if (!payoutYear || payoutMonth < 1 || payoutMonth > 12) return { success: false, error: 'Select valid payout month & year.' };

    const settings = await ensurePayrollDefaults(db, tenantId, actor.user.id, actor.userCompany);
    const { data: prof } = await db
      .from('payroll_employee_profiles')
      .select('*')
      .eq('tenant_id', tenantId)
      .ilike('emp_email', email)
      .maybeSingle();

    const doj = payload.date_of_joining || prof?.date_of_joining || null;
    const basicDa = round2(Number(prof?.basic_amount || 0) + Number(prof?.da_amount || 0)) || Number(payload.last_basic_da || 0);
    const calc = computeGratuityEligibilityAndAmount({
      doj,
      asOfDate: payload.exit_or_calc_date || getISTTodayISO(),
      basicPlusDa: basicDa,
      minYears: settings.gratuity_min_years ?? 5,
      maxCap: settings.gratuity_max_cap ?? 2000000,
    });

    const approvedPayout = payload.approved_payout !== undefined && payload.approved_payout !== ''
      ? Math.max(0, Math.round(Number(payload.approved_payout)))
      : calc.computedAmount;

    if (approvedPayout <= 0) {
      return { success: false, error: 'Approved Gratuity payout must be greater than ₹0.' };
    }

    const { data, error } = await db
      .from('payroll_gratuity_claims')
      .insert({
        tenant_id: tenantId,
        user_id: prof?.user_id || payload.user_id || null,
        emp_email: email,
        emp_code: prof?.emp_code || payload.emp_code || null,
        emp_name: empName,
        department: prof?.department || payload.department || 'General',
        branch_name: prof?.branch_name || payload.branch_name || 'Head Office',
        date_of_joining: doj,
        exit_or_calc_date: payload.exit_or_calc_date || getISTTodayISO(),
        completed_years: calc.completedYears,
        tenure_months: calc.tenureMonths,
        last_basic_da: basicDa,
        computed_gratuity: calc.computedAmount,
        approved_payout: approvedPayout,
        payout_year: payoutYear,
        payout_month: payoutMonth,
        status: 'APPROVED',
        remarks: String(payload.remarks || '').trim() || null,
        approved_by: actor.user.id,
        approved_by_name: actor.actorName,
      })
      .select('*')
      .single();
    if (error) throw error;

    await writePayrollAudit(actor, {
      action: 'CREATE_GRATUITY_CLAIM',
      entityType: 'payroll_gratuity_claims',
      entityId: data.id,
      summary: `Approved Gratuity settlement ₹${approvedPayout} for ${empName} (${payoutMonth}/${payoutYear})`,
    });

    return { success: true, claim: data };
  } catch (err) {
    return { success: false, error: err?.message || 'Failed to record gratuity payout.' };
  }
}

export async function cancelGratuityClaim(id, requestedTenantId = null) {
  try {
    const actor = await requirePayrollActor({ manage: true, requestedTenantId });
    const { data, error } = await actor.db
      .from('payroll_gratuity_claims')
      .update({ status: 'CANCELLED', updated_at: new Date().toISOString() })
      .eq('id', id)
      .eq('tenant_id', actor.tenantId)
      .eq('status', 'APPROVED')
      .select('*')
      .single();
    if (error || !data) return { success: false, error: 'Only un-settled APPROVED gratuity claims can be cancelled.' };
    return { success: true, claim: data };
  } catch (err) {
    return { success: false, error: err?.message || 'Failed to cancel gratuity claim.' };
  }
}
