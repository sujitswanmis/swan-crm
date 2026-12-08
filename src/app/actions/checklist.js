'use server';

import { createClient as createSupabaseClient } from '@supabase/supabase-js';
import fs from 'fs/promises';
import path from 'path';
import { logAuditAction } from './audit';
import {
  getCurrentPeriodKey,
  calculateChecklistCompletion,
  calculateDelayStatus,
  getPeriodCutoffDateTime,
  isDateSunday,
  isDateHoliday,
  generateDefaultDailySlots,
  DEFAULT_HOLIDAYS_LIST,
  serializeTemplateDescription,
  parseTemplateDescription,
  getISTDateParts,
  normalizeBufferMinutes
} from '@/utils/checklistUtils';
import crypto from 'crypto';
import { resolveDbTenantUuid } from './partyMaster';
import { requireAuthenticatedUser, requireAdminUser, resolveScopedTenantId } from '@/lib/serverAuthGuard';

const DEFAULT_TENANT_ID = '00000000-0000-0000-0000-000000000001';
const HOLIDAYS_FILE_PATH = path.join(process.cwd(), 'src', 'config', 'company_holidays.json');

const holidaysCache = new Map();

/**
 * Normalize template completion mode cleanly while preserving 'INDIVIDUAL' default
 * for all existing templates and employees.
 */
const resolveCompletionMode = (tmpl = {}, scheduleMeta = {}) => {
  const raw = String(
    tmpl?.completion_mode ||
    scheduleMeta?.completion_mode ||
    tmpl?.schedule_config?.completion_mode ||
    'INDIVIDUAL'
  ).trim().toUpperCase();
  return raw === 'ANY_ONE' ? 'ANY_ONE' : 'INDIVIDUAL';
};

/**
 * Normalize window mode ('AFTER_START' default for all legacy templates, or 'BEFORE_CUTOFF').
 */
const resolveWindowMode = (tmpl = {}, scheduleMeta = {}) => {
  const raw = String(
    tmpl?.window_mode ||
    scheduleMeta?.window_mode ||
    tmpl?.schedule_config?.window_mode ||
    'AFTER_START'
  ).trim().toUpperCase();
  return raw === 'BEFORE_CUTOFF' ? 'BEFORE_CUTOFF' : 'AFTER_START';
};

const getAdminClient = () => {
  return createSupabaseClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY
  );
};

// ==========================================
// 1. TEMPLATE MASTER ACTIONS
// ==========================================

export async function getChecklistTemplates(filter = {}, tenantId = DEFAULT_TENANT_ID) {
  const actor = await requireAuthenticatedUser();
  tenantId = resolveScopedTenantId(actor, await resolveDbTenantUuid(tenantId));
  const adminClient = getAdminClient();
  try {
    let query = adminClient
      .from('checklist_templates')
      .select('*')
      .eq('tenant_id', tenantId)
      .order('created_at', { ascending: false });

    if (filter.frequency) {
      query = query.eq('frequency', filter.frequency.toUpperCase());
    }
    if (filter.department) {
      query = query.eq('department', filter.department);
    }
    if (filter.assigned_employee_email) {
      query = query.or(`assigned_employee_email.eq.${filter.assigned_employee_email},assigned_type.eq.ALL`);
    }

    const { data, error } = await query;
    if (error) throw error;

    const normalized = (data || []).map(t => {
      const { userDescription, scheduleMeta } = parseTemplateDescription(t.description);

      let status = t.status || scheduleMeta.status;
      if (!status) {
        status = t.is_active ? 'ACTIVE' : 'INACTIVE';
      }

      const repCount = t.daily_repetition_count || scheduleMeta.daily_repetition_count || t.schedule_config?.daily_repetition_count || 1;
      const dailySlots = (Array.isArray(t.daily_slots) && t.daily_slots.length > 0)
        ? t.daily_slots
        : ((Array.isArray(scheduleMeta.daily_slots) && scheduleMeta.daily_slots.length > 0)
          ? scheduleMeta.daily_slots
          : ((Array.isArray(t.schedule_config?.daily_slots) && t.schedule_config.daily_slots.length > 0)
            ? t.schedule_config.daily_slots
            : generateDefaultDailySlots(repCount)));

      const daysOfWeek = (Array.isArray(t.days_of_week) && t.days_of_week.length > 0)
        ? t.days_of_week
        : ((Array.isArray(scheduleMeta.days_of_week) && scheduleMeta.days_of_week.length > 0)
          ? scheduleMeta.days_of_week
          : (Array.isArray(t.schedule_config?.days_of_week) && t.schedule_config.days_of_week.length > 0
            ? t.schedule_config.days_of_week
            : ['Monday']));

      const dayOfMonth = parseInt(t.day_of_month || scheduleMeta.day_of_month || t.schedule_config?.day_of_month, 10) || 1;
      const monthOfYear = parseInt(t.month_of_year || scheduleMeta.month_of_year || t.schedule_config?.month_of_year, 10) || 12;
      const quarterMonth = parseInt(t.quarter_month || scheduleMeta.quarter_month || t.schedule_config?.quarter_month, 10) || 3;
      const halfYearlyMonth = parseInt(t.half_yearly_month || scheduleMeta.half_yearly_month || t.schedule_config?.half_yearly_month, 10) || 6;
      const includeSundays = t.include_sundays !== undefined
        ? (t.include_sundays === true || t.include_sundays === 'true')
        : (scheduleMeta.include_sundays !== undefined
          ? (scheduleMeta.include_sundays === true || scheduleMeta.include_sundays === 'true')
          : (t.schedule_config?.include_sundays !== undefined ? (t.schedule_config.include_sundays === true || t.schedule_config.include_sundays === 'true') : true));

      const includeHolidays = t.include_holidays !== undefined
        ? (t.include_holidays === true || t.include_holidays === 'true')
        : (scheduleMeta.include_holidays !== undefined
          ? (scheduleMeta.include_holidays === true || scheduleMeta.include_holidays === 'true')
          : (t.schedule_config?.include_holidays !== undefined ? (t.schedule_config.include_holidays === true || t.schedule_config.include_holidays === 'true') : false));

      const bufferMinutes = normalizeBufferMinutes(t.buffer_minutes || scheduleMeta.buffer_minutes || t.schedule_config?.buffer_minutes, 20);

      const allowDelayedSubmission = t.allow_delayed_submission !== undefined
        ? Boolean(t.allow_delayed_submission)
        : (scheduleMeta.allow_delayed_submission !== undefined
          ? Boolean(scheduleMeta.allow_delayed_submission)
          : (t.schedule_config?.allow_delayed_submission !== undefined ? Boolean(t.schedule_config.allow_delayed_submission) : false));

      const completionMode = resolveCompletionMode(t, scheduleMeta);
      const windowMode = resolveWindowMode(t, scheduleMeta);
      const enforceOfficeHours = t.enforce_office_hours !== undefined
        ? Boolean(t.enforce_office_hours)
        : (scheduleMeta.enforce_office_hours !== undefined
          ? Boolean(scheduleMeta.enforce_office_hours)
          : Boolean(t.schedule_config?.enforce_office_hours));

      const scheduleConfig = {
        daily_repetition_count: repCount,
        daily_slots: dailySlots,
        days_of_week: daysOfWeek,
        day_of_month: dayOfMonth,
        month_of_year: monthOfYear,
        quarter_month: quarterMonth,
        half_yearly_month: halfYearlyMonth,
        include_sundays: includeSundays,
        include_holidays: includeHolidays,
        buffer_minutes: bufferMinutes,
        window_mode: windowMode,
        enforce_office_hours: enforceOfficeHours,
        allow_delayed_submission: allowDelayedSubmission,
        completion_mode: completionMode,
        status: status.toUpperCase()
      };

      return {
        ...t,
        description: userDescription,
        status: status.toUpperCase(),
        daily_repetition_count: repCount,
        daily_slots: dailySlots,
        days_of_week: daysOfWeek,
        day_of_month: dayOfMonth,
        month_of_year: monthOfYear,
        quarter_month: quarterMonth,
        half_yearly_month: halfYearlyMonth,
        include_sundays: includeSundays,
        include_holidays: includeHolidays,
        buffer_minutes: bufferMinutes,
        window_mode: windowMode,
        enforce_office_hours: enforceOfficeHours,
        allow_delayed_submission: allowDelayedSubmission,
        completion_mode: completionMode,
        schedule_config: scheduleConfig
      };
    });

    return { success: true, data: normalized };
  } catch (err) {
    console.warn('Error fetching checklist templates from Supabase:', err.message);
    return { success: true, data: [] };
  }
}

export async function saveChecklistTemplate(templateData, tenantId = DEFAULT_TENANT_ID) {
  const actor = await requireAdminUser({ allowModuleKeys: ['checklist', 'attendance', 'settings'], requireWrite: true });
  tenantId = resolveScopedTenantId(actor, await resolveDbTenantUuid(tenantId));
  const adminClient = getAdminClient();
  try {
    const id = templateData.id || crypto.randomUUID();
    const resolvedStatus = (templateData.status || (templateData.is_active === false ? 'INACTIVE' : 'ACTIVE')).toUpperCase();
    const isActive = resolvedStatus === 'ACTIVE';

    const repCount = Math.max(1, parseInt(templateData.daily_repetition_count, 10) || 1);
    const dailySlots = Array.isArray(templateData.daily_slots) && templateData.daily_slots.length > 0
      ? templateData.daily_slots
      : generateDefaultDailySlots(repCount);

    const daysOfWeek = Array.isArray(templateData.days_of_week) && templateData.days_of_week.length > 0
      ? templateData.days_of_week
      : ['Monday'];

    const dayOfMonth = parseInt(templateData.day_of_month, 10) || 1;
    const monthOfYear = parseInt(templateData.month_of_year, 10) || 12;
    const quarterMonth = parseInt(templateData.quarter_month, 10) || 3;
    const halfYearlyMonth = parseInt(templateData.half_yearly_month, 10) || 6;
    const includeSundays = templateData.include_sundays !== undefined ? Boolean(templateData.include_sundays) : true;
    const includeHolidays = templateData.include_holidays !== undefined ? Boolean(templateData.include_holidays) : false;
    const bufferMinutes = normalizeBufferMinutes(templateData.buffer_minutes, 20);
    const allowDelayedSubmission = Boolean(templateData.allow_delayed_submission);
    const completionMode = (templateData.assignment_mode === 'SINGLE')
      ? 'INDIVIDUAL'
      : resolveCompletionMode(templateData);
    const windowMode = resolveWindowMode(templateData);
    const enforceOfficeHours = Boolean(templateData.enforce_office_hours);

    const { userDescription } = parseTemplateDescription(templateData.description);
    const scheduleConfig = {
      daily_repetition_count: repCount,
      daily_slots: dailySlots,
      days_of_week: daysOfWeek,
      day_of_month: dayOfMonth,
      month_of_year: monthOfYear,
      quarter_month: quarterMonth,
      half_yearly_month: halfYearlyMonth,
      include_sundays: includeSundays,
      include_holidays: includeHolidays,
      buffer_minutes: bufferMinutes,
      window_mode: windowMode,
      enforce_office_hours: enforceOfficeHours,
      allow_delayed_submission: allowDelayedSubmission,
      completion_mode: completionMode,
      status: resolvedStatus
    };

    const packedDescription = serializeTemplateDescription(userDescription, scheduleConfig);

    const payload = {
      id,
      tenant_id: tenantId,
      title: (templateData.title || '').trim(),
      description: packedDescription,
      frequency: (templateData.frequency || 'DAILY').toUpperCase(),
      department: templateData.department || 'General',
      category: templateData.category || 'OPERATIONS',
      assigned_type: templateData.assigned_type || 'EMPLOYEE',
      assigned_employee_id: templateData.assigned_employee_id || null,
      assigned_employee_name: templateData.assigned_employee_name || 'All Staff',
      assigned_employee_email: (templateData.assigned_employee_email || '').trim().toLowerCase(),
      due_time: templateData.due_time || (dailySlots[0]?.due_time || '18:00'),
      days_of_week: daysOfWeek,
      day_of_month: dayOfMonth,
      items: Array.isArray(templateData.items) ? templateData.items : [],
      is_active: isActive,
      created_by: templateData.created_by || 'Admin',
      updated_at: new Date().toISOString()
    };

    const { data, error } = await adminClient
      .from('checklist_templates')
      .upsert(payload)
      .select()
      .single();

    if (error) throw error;
    try {
      await logAuditAction(
        templateData.id ? 'Update Checklist Template' : 'Create Checklist Template',
        `Checklist "${payload.title}" (${payload.frequency}) assigned to ${payload.assigned_employee_name}`
      );
    } catch (_) {}

    if (isActive && (!templateData.id || templateData._notifyAssignees)) {
      try {
        const { triggerPushAlert } = await import('@/utils/fcmPushSender');
        let targetUserIds = [];
        let targetEmails = [];
        if (payload.assigned_type === 'ALL') {
          const { data: tenantUsers } = await adminClient
            .from('user_roles')
            .select('user_id')
            .eq('tenant_id', tenantId);
          targetUserIds = (tenantUsers || []).map((u) => u.user_id).filter(Boolean);
        } else {
          if (payload.assigned_employee_id) targetUserIds = [payload.assigned_employee_id];
          if (payload.assigned_employee_email) {
            targetEmails = payload.assigned_employee_email
              .split(',')
              .map((e) => e.trim().toLowerCase())
              .filter(Boolean);
          }
        }
        if (targetUserIds.length > 0 || targetEmails.length > 0) {
          const { buildNotificationUrl } = await import('@/utils/notificationDeepLink');
          await triggerPushAlert({
            userIds: targetUserIds,
            emails: targetEmails,
            tenantId,
            title: `📋 New Checklist Assigned: ${payload.title}`,
            body: `Frequency: ${payload.frequency} • Due: ${payload.due_time} IST`,
            url: buildNotificationUrl('/checklist', {
              tab: 'my_checklists',
              templateId: id,
              filter: 'pending'
            }),
            tag: `checklist-assign-${id}`,
            data: { type: 'checklist_assigned', templateId: String(id) }
          });
        }
      } catch (_) {}
    }

    return {
      success: true,
      data: {
        ...data,
        description: userDescription,
        status: resolvedStatus,
        daily_repetition_count: repCount,
        daily_slots: dailySlots,
        days_of_week: daysOfWeek,
        day_of_month: dayOfMonth,
        include_sundays: includeSundays,
        include_holidays: includeHolidays,
        buffer_minutes: bufferMinutes,
        window_mode: windowMode,
        enforce_office_hours: enforceOfficeHours,
        completion_mode: completionMode,
        schedule_config: scheduleConfig
      }
    };
  } catch (err) {
    console.error('Error saving checklist template:', err.message);
    return { success: false, error: err.message };
  }
}

export async function deleteChecklistTemplate(templateId, tenantId = DEFAULT_TENANT_ID) {
  const actor = await requireAdminUser({ allowModuleKeys: ['checklist', 'attendance', 'settings'], requireWrite: true });
  tenantId = resolveScopedTenantId(actor, await resolveDbTenantUuid(tenantId));
  const adminClient = getAdminClient();
  try {
    const { error } = await adminClient
      .from('checklist_templates')
      .delete()
      .eq('id', templateId)
      .eq('tenant_id', tenantId);

    if (error) throw error;
    try {
      await logAuditAction('Delete Checklist Template', `Deleted checklist template ID: ${templateId}`);
    } catch (_) {}
    return { success: true };
  } catch (err) {
    console.error('Error deleting checklist template:', err.message);
    return { success: false, error: err.message };
  }
}

export async function setChecklistTemplateStatus(templateId, newStatus, tenantId = DEFAULT_TENANT_ID) {
  const actor = await requireAdminUser({ allowModuleKeys: ['checklist', 'attendance', 'settings'], requireWrite: true });
  tenantId = resolveScopedTenantId(actor, await resolveDbTenantUuid(tenantId));
  const adminClient = getAdminClient();
  try {
    const statusClean = ['ACTIVE', 'INACTIVE', 'DRAFT'].includes(String(newStatus).toUpperCase())
      ? String(newStatus).toUpperCase()
      : (newStatus ? 'ACTIVE' : 'INACTIVE');

    const isActive = statusClean === 'ACTIVE';

    // Fetch existing template description so we update the embedded metadata too
    const { data: existingTmpl } = await adminClient
      .from('checklist_templates')
      .select('description')
      .eq('id', templateId)
      .single();

    let updatedDescription = undefined;
    if (existingTmpl) {
      const { userDescription, scheduleMeta } = parseTemplateDescription(existingTmpl.description);
      scheduleMeta.status = statusClean;
      updatedDescription = serializeTemplateDescription(userDescription, scheduleMeta);
    }

    const updatePayload = {
      is_active: isActive,
      ...(updatedDescription !== undefined ? { description: updatedDescription } : {}),
      updated_at: new Date().toISOString()
    };

    const { error } = await adminClient
      .from('checklist_templates')
      .update(updatePayload)
      .eq('id', templateId)
      .eq('tenant_id', tenantId);

    if (error) throw error;

    try {
      await logAuditAction('Update Checklist Status', `Updated checklist template ${templateId} status to ${statusClean}`);
    } catch (_) {}

    return { success: true, status: statusClean, is_active: isActive };
  } catch (err) {
    console.error('Error setting template status:', err.message);
    return { success: false, error: err.message };
  }
}

// ==========================================
// 2. EMPLOYEE DASHBOARD & EXECUTION ACTIONS
// ==========================================

export async function getEmployeeChecklistDashboard({
  employeeEmail = '',
  frequency = 'DAILY',
  targetDate = new Date(),
  tenantId = DEFAULT_TENANT_ID
}) {
  const actor = await requireAuthenticatedUser();
  tenantId = resolveScopedTenantId(actor, await resolveDbTenantUuid(tenantId));
  const adminClient = getAdminClient();
  const emailClean = (employeeEmail || '').trim().toLowerCase();
  const targetObj = new Date(targetDate);
  const isSunday = isDateSunday(targetObj);

  let companyHolidays = [];
  try {
    const holRes = await getCompanyHolidays(tenantId);
    companyHolidays = holRes.data || [];
  } catch (e) {
    console.warn('Could not fetch company holidays:', e.message);
  }

  const holidayInfo = isDateHoliday(targetObj, companyHolidays);
  const todayDayName = targetObj.toLocaleDateString('en-US', { weekday: 'long' });

  try {
    // 1. Fetch active templates applicable to this employee or ALL
    let templatesQuery = adminClient
      .from('checklist_templates')
      .select('*')
      .eq('tenant_id', tenantId)
      .eq('is_active', true);

    if (frequency && frequency !== 'ALL') {
      templatesQuery = templatesQuery.eq('frequency', frequency.toUpperCase());
    }

    const { data: rawTemplates, error: tmplErr } = await templatesQuery;
    if (tmplErr) throw tmplErr;

    const templates = (rawTemplates || []).map(tmpl => {
      const { userDescription, scheduleMeta } = parseTemplateDescription(tmpl.description);
      const repCount = tmpl.daily_repetition_count || scheduleMeta.daily_repetition_count || tmpl.schedule_config?.daily_repetition_count || 1;
      const dailySlots = (Array.isArray(tmpl.daily_slots) && tmpl.daily_slots.length > 0)
        ? tmpl.daily_slots
        : ((Array.isArray(scheduleMeta.daily_slots) && scheduleMeta.daily_slots.length > 0)
          ? scheduleMeta.daily_slots
          : ((Array.isArray(tmpl.schedule_config?.daily_slots) && tmpl.schedule_config.daily_slots.length > 0)
            ? tmpl.schedule_config.daily_slots
            : generateDefaultDailySlots(repCount)));
      const daysOfWeek = (Array.isArray(tmpl.days_of_week) && tmpl.days_of_week.length > 0)
        ? tmpl.days_of_week
        : ((Array.isArray(scheduleMeta.days_of_week) && scheduleMeta.days_of_week.length > 0)
          ? scheduleMeta.days_of_week
          : (Array.isArray(tmpl.schedule_config?.days_of_week) && tmpl.schedule_config.days_of_week.length > 0
            ? tmpl.schedule_config.days_of_week
            : ['Monday']));
      const dayOfMonth = tmpl.day_of_month || scheduleMeta.day_of_month || tmpl.schedule_config?.day_of_month || 1;
      const includeSundays = tmpl.include_sundays !== undefined
        ? Boolean(tmpl.include_sundays)
        : (scheduleMeta.include_sundays !== undefined
          ? Boolean(scheduleMeta.include_sundays)
          : (tmpl.schedule_config?.include_sundays !== undefined ? Boolean(tmpl.schedule_config.include_sundays) : true));
      const includeHolidays = tmpl.include_holidays !== undefined
        ? Boolean(tmpl.include_holidays)
        : (scheduleMeta.include_holidays !== undefined
          ? Boolean(scheduleMeta.include_holidays)
          : (tmpl.schedule_config?.include_holidays !== undefined ? Boolean(tmpl.schedule_config.include_holidays) : false));

      const bufferMinutes = normalizeBufferMinutes(tmpl.buffer_minutes || scheduleMeta.buffer_minutes || tmpl.schedule_config?.buffer_minutes, 20);
      const allowDelayedSubmission = tmpl.allow_delayed_submission !== undefined
        ? Boolean(tmpl.allow_delayed_submission)
        : (scheduleMeta.allow_delayed_submission !== undefined
          ? Boolean(scheduleMeta.allow_delayed_submission)
          : (tmpl.schedule_config?.allow_delayed_submission !== undefined ? Boolean(tmpl.schedule_config.allow_delayed_submission) : false));

      const completionMode = resolveCompletionMode(tmpl, scheduleMeta);
      const windowMode = resolveWindowMode(tmpl, scheduleMeta);
      const enforceOfficeHours = tmpl.enforce_office_hours !== undefined
        ? Boolean(tmpl.enforce_office_hours)
        : (scheduleMeta.enforce_office_hours !== undefined
          ? Boolean(scheduleMeta.enforce_office_hours)
          : Boolean(tmpl.schedule_config?.enforce_office_hours));

      const scheduleConfig = {
        daily_repetition_count: repCount,
        daily_slots: dailySlots,
        days_of_week: daysOfWeek,
        day_of_month: dayOfMonth,
        include_sundays: includeSundays,
        include_holidays: includeHolidays,
        buffer_minutes: bufferMinutes,
        window_mode: windowMode,
        enforce_office_hours: enforceOfficeHours,
        allow_delayed_submission: allowDelayedSubmission,
        completion_mode: completionMode
      };

      return {
        ...tmpl,
        description: userDescription,
        daily_repetition_count: repCount,
        daily_slots: dailySlots,
        days_of_week: daysOfWeek,
        day_of_month: dayOfMonth,
        include_sundays: includeSundays,
        include_holidays: includeHolidays,
        buffer_minutes: bufferMinutes,
        window_mode: windowMode,
        enforce_office_hours: enforceOfficeHours,
        allow_delayed_submission: allowDelayedSubmission,
        completion_mode: completionMode,
        schedule_config: scheduleConfig
      };
    });

    // Filter by assigned employee, Sunday rule, and Holiday rule
    const filteredTemplates = templates.filter(tmpl => {
      // 1. Assignment check
      if (tmpl.assigned_type !== 'ALL' && emailClean) {
        const assignedEmails = (tmpl.assigned_employee_email || '')
          .toLowerCase()
          .split(',')
          .map(e => e.trim())
          .filter(Boolean);
        if (!assignedEmails.includes(emailClean)) return false;
      }

      // 2. Sunday exclusion check
      if (isSunday && tmpl.include_sundays === false) {
        return false;
      }

      // 3. Holiday exclusion check
      if (holidayInfo && tmpl.include_holidays === false) {
        return false;
      }

      return true;
    });

    if (filteredTemplates.length === 0) {
      return {
        success: true,
        data: [],
        periodKey: getCurrentPeriodKey(frequency, targetObj),
        isSunday,
        holidayInfo
      };
    }

    // 2. Fetch existing submissions for these templates in the current period
    const templateIds = filteredTemplates.map(t => t.id);
    const sharedTemplateIdSet = new Set(
      filteredTemplates.filter(t => t.completion_mode === 'ANY_ONE').map(t => t.id)
    );
    const hasSharedTemplates = sharedTemplateIdSet.size > 0;

    let subQuery = adminClient
      .from('checklist_submissions')
      .select('*')
      .eq('tenant_id', tenantId)
      .in('template_id', templateIds);

    // Only restrict SQL query to current user's email when NO shared ANY_ONE templates exist;
    // when mixed, filter INDIVIDUAL submissions strictly to current user in memory to keep them private.
    if (emailClean && !hasSharedTemplates) {
      subQuery = subQuery.eq('employee_email', emailClean);
    }

    const { dateStr } = getISTDateParts(targetObj);
    const targetDateStr = dateStr;
    const weeklyKey = getCurrentPeriodKey('WEEKLY', targetObj);
    const fortnightlyKey = getCurrentPeriodKey('FORTNIGHTLY', targetObj);
    const monthlyKey = getCurrentPeriodKey('MONTHLY', targetObj);
    const quarterlyKey = getCurrentPeriodKey('QUARTERLY', targetObj);
    const halfYearlyKey = getCurrentPeriodKey('HALF_YEARLY', targetObj);
    const yearlyKey = getCurrentPeriodKey('YEARLY', targetObj);

    if (frequency === 'DAILY') {
      subQuery = subQuery.like('period_key', `${targetDateStr}%`);
    } else if (frequency === 'WEEKLY') {
      subQuery = subQuery.eq('period_key', weeklyKey);
    } else if (frequency === 'FORTNIGHTLY') {
      subQuery = subQuery.eq('period_key', fortnightlyKey);
    } else if (frequency === 'MONTHLY') {
      subQuery = subQuery.eq('period_key', monthlyKey);
    } else if (frequency === 'QUARTERLY') {
      subQuery = subQuery.eq('period_key', quarterlyKey);
    } else if (frequency === 'HALF_YEARLY') {
      subQuery = subQuery.eq('period_key', halfYearlyKey);
    } else if (frequency === 'YEARLY') {
      subQuery = subQuery.eq('period_key', yearlyKey);
    } else {
      // frequency === 'ALL' or multi-frequency dashboard: match today's daily slots OR current recurrence period keys
      const relevantKeys = [weeklyKey, fortnightlyKey, monthlyKey, quarterlyKey, halfYearlyKey, yearlyKey];
      subQuery = subQuery.or(`period_key.like.${targetDateStr}%,period_key.in.(${relevantKeys.join(',')})`);
    }

    subQuery = subQuery.order('submitted_at', { ascending: false });

    const { data: submissions, error: subErr } = await subQuery;
    if (subErr) throw subErr;

    const submissionMap = new Map();
    const sharedCandidatesMap = new Map();

    (submissions || []).forEach(sub => {
      const key = `${sub.template_id}_${sub.period_key}`;
      const subEmail = String(sub.employee_email || '').trim().toLowerCase();

      if (sharedTemplateIdSet.has(sub.template_id)) {
        if (!sharedCandidatesMap.has(key)) {
          sharedCandidatesMap.set(key, { ownCompleted: null, anyCompleted: null, ownPartial: null });
        }
        const bucket = sharedCandidatesMap.get(key);
        if (emailClean && subEmail === emailClean) {
          if (sub.status === 'COMPLETED' && !bucket.ownCompleted) bucket.ownCompleted = sub;
          else if (sub.status !== 'COMPLETED' && !bucket.ownPartial) bucket.ownPartial = sub;
        } else if (sub.status === 'COMPLETED' && !bucket.anyCompleted) {
          bucket.anyCompleted = sub;
        }
      } else {
        // Strict privacy isolation for INDIVIDUAL checklists
        if (emailClean && subEmail !== emailClean) return;
        if (!submissionMap.has(key)) {
          submissionMap.set(key, sub);
        }
      }
    });

    sharedCandidatesMap.forEach((bucket, key) => {
      const chosen = bucket.ownCompleted || bucket.anyCompleted || bucket.ownPartial || null;
      if (chosen) submissionMap.set(key, chosen);
    });

    // 3. Expand templates (e.g. Daily Multi-Slots) and merge with submission state
    const result = [];

    filteredTemplates.forEach(tmpl => {
      const items = Array.isArray(tmpl.items) ? tmpl.items : [];
      const scheduleConfig = tmpl.schedule_config || {};
      const freq = (tmpl.frequency || 'DAILY').toUpperCase();
      const bufferMins = normalizeBufferMinutes(tmpl.buffer_minutes || scheduleConfig.buffer_minutes, 20);
      const windowMode = resolveWindowMode(tmpl, scheduleConfig);

      if (freq === 'DAILY') {
        const repCount = tmpl.daily_repetition_count || scheduleConfig.daily_repetition_count || 1;
        const dailySlots = (Array.isArray(tmpl.daily_slots) && tmpl.daily_slots.length > 0)
          ? tmpl.daily_slots
          : (Array.isArray(scheduleConfig.daily_slots) && scheduleConfig.daily_slots.length > 0)
            ? scheduleConfig.daily_slots
            : generateDefaultDailySlots(repCount);

        if (repCount > 1 || dailySlots.length > 1) {
          // Multiple Daily Repetitions (e.g. 8 slots)
          dailySlots.forEach((slot, sIdx) => {
            const slotPeriodKey = getCurrentPeriodKey('DAILY', targetObj, slot.slot_id);
            const subKey = `${tmpl.id}_${slotPeriodKey}`;
            const sub = submissionMap.get(subKey) || null;

            const responses = sub?.responses || {};
            const stats = calculateChecklistCompletion(items, responses);
            const isDone = sub && sub.status === 'COMPLETED';
            const status = isDone ? 'COMPLETED' : stats.completedCount > 0 ? 'PARTIAL' : 'PENDING';
            const slotDueTime = slot.due_time || tmpl.due_time || '18:00';
            const completedByEmail = isDone ? String(sub.employee_email || '').trim().toLowerCase() : null;
            const completedByName = isDone ? (sub.employee_name || completedByEmail) : null;
            const isCompletedByTeammate = Boolean(
              tmpl.completion_mode === 'ANY_ONE' &&
              isDone &&
              emailClean &&
              completedByEmail &&
              completedByEmail !== emailClean
            );

            const delayInfo = calculateDelayStatus({
              frequency: 'DAILY',
              periodKey: slotPeriodKey,
              dueTime: slotDueTime,
              bufferMinutes: bufferMins,
              windowMode,
              dayOfMonth: tmpl.day_of_month || 1,
              submittedAt: sub?.submitted_at || null,
              isCompleted: isDone,
              allowDelayedSubmission: tmpl.allow_delayed_submission,
              now: new Date()
            });

            result.push({
              template: {
                ...tmpl,
                title: `${tmpl.title} (${slot.label || `Slot ${sIdx + 1}`} - ${slotDueTime})`,
                base_title: tmpl.title,
                slot_label: slot.label || `Slot ${sIdx + 1}`,
                slot_id: slot.slot_id,
                due_time: slotDueTime,
                buffer_minutes: bufferMins,
                window_mode: windowMode
              },
              slotInfo: slot,
              slotIndex: sIdx + 1,
              totalSlots: dailySlots.length,
              currentPeriodKey: slotPeriodKey,
              submission: sub,
              completion_mode: tmpl.completion_mode,
              window_mode: windowMode,
              completedByEmail,
              completedByName,
              isCompletedByTeammate,
              items,
              responses,
              stats,
              status,
              delayInfo
            });
          });
          return;
        }
      }

      // Single slot (DAILY 1 time, WEEKLY, FORTNIGHTLY, MONTHLY, etc.)
      const currentKey = getCurrentPeriodKey(tmpl.frequency, targetObj);
      const subKey = `${tmpl.id}_${currentKey}`;
      const sub = submissionMap.get(subKey) || null;

      const responses = sub?.responses || {};
      const stats = calculateChecklistCompletion(items, responses);
      const isDone = sub && sub.status === 'COMPLETED';
      const status = isDone ? 'COMPLETED' : stats.completedCount > 0 ? 'PARTIAL' : 'PENDING';
      const completedByEmail = isDone ? String(sub.employee_email || '').trim().toLowerCase() : null;
      const completedByName = isDone ? (sub.employee_name || completedByEmail) : null;
      const isCompletedByTeammate = Boolean(
        tmpl.completion_mode === 'ANY_ONE' &&
        isDone &&
        emailClean &&
        completedByEmail &&
        completedByEmail !== emailClean
      );

      const delayInfo = calculateDelayStatus({
        frequency: tmpl.frequency,
        periodKey: currentKey,
        dueTime: tmpl.due_time || '18:00',
        bufferMinutes: bufferMins,
        windowMode,
        dayOfMonth: tmpl.day_of_month || scheduleConfig.day_of_month || 1,
        monthOfYear: tmpl.month_of_year || scheduleConfig.month_of_year || 12,
        quarterMonth: tmpl.quarter_month || scheduleConfig.quarter_month || 3,
        halfYearlyMonth: tmpl.half_yearly_month || scheduleConfig.half_yearly_month || 6,
        submittedAt: sub?.submitted_at || null,
        isCompleted: isDone,
        allowDelayedSubmission: tmpl.allow_delayed_submission,
        now: new Date()
      });

      result.push({
        template: {
          ...tmpl,
          buffer_minutes: bufferMins,
          window_mode: windowMode
        },
        currentPeriodKey: currentKey,
        submission: sub,
        completion_mode: tmpl.completion_mode,
        window_mode: windowMode,
        completedByEmail,
        completedByName,
        isCompletedByTeammate,
        items,
        responses,
        stats,
        status,
        delayInfo
      });
    });

    return {
      success: true,
      data: result,
      periodKey: getCurrentPeriodKey(frequency, targetObj),
      isSunday,
      holidayInfo
    };
  } catch (err) {
    console.warn('Error fetching checklist dashboard:', err.message);
    return { success: true, data: [], periodKey: getCurrentPeriodKey(frequency, targetObj) };
  }
}

export async function submitChecklistResponse(submissionData, tenantId = DEFAULT_TENANT_ID) {
  const actor = await requireAuthenticatedUser();
  tenantId = resolveScopedTenantId(actor, await resolveDbTenantUuid(tenantId));
  const adminClient = getAdminClient();
  try {
    const {
      template_id,
      template_title,
      frequency,
      period_key,
      employee_id,
      employee_name,
      employee_email,
      department,
      responses = {},
      submission_notes = '',
      items = []
    } = submissionData;

    const isValidUUID = (str) => typeof str === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(str);
    if (!template_id || !isValidUUID(template_id)) {
      return { success: false, error: 'Invalid template_id: Must be a valid UUID' };
    }

    const emailClean = (employee_email || '').trim().toLowerCase();
    const finalEmpName = (employee_name && typeof employee_name === 'string' && employee_name.trim() !== '')
      ? employee_name.trim()
      : (emailClean ? emailClean.split('@')[0] : 'Employee');

    // 1. Enforce Time-Window Expiration Check
    const { data: tmplDoc } = await adminClient
      .from('checklist_templates')
      .select('*')
      .eq('id', template_id)
      .single();

    if (tmplDoc) {
      const { scheduleMeta } = parseTemplateDescription(tmplDoc.description);
      const bufferMins = normalizeBufferMinutes(tmplDoc.buffer_minutes || scheduleMeta.buffer_minutes || tmplDoc.schedule_config?.buffer_minutes, 20);
      const allowDelayedSubmission = tmplDoc.allow_delayed_submission !== undefined
        ? Boolean(tmplDoc.allow_delayed_submission)
        : (scheduleMeta.allow_delayed_submission !== undefined
          ? Boolean(scheduleMeta.allow_delayed_submission)
          : (tmplDoc.schedule_config?.allow_delayed_submission !== undefined ? Boolean(tmplDoc.schedule_config.allow_delayed_submission) : false));
      const completionMode = resolveCompletionMode(tmplDoc, scheduleMeta);
      const windowMode = resolveWindowMode(tmplDoc, scheduleMeta);
      const resolvedPeriodKey = period_key || getCurrentPeriodKey(tmplDoc.frequency || frequency);

      // Shared pool guard: prevent duplicate completion if a teammate already completed this ANY_ONE slot
      if (completionMode === 'ANY_ONE') {
        const { data: existingTeamDone } = await adminClient
          .from('checklist_submissions')
          .select('id, employee_name, employee_email, submitted_at')
          .eq('tenant_id', tenantId)
          .eq('template_id', template_id)
          .eq('period_key', resolvedPeriodKey)
          .eq('status', 'COMPLETED')
          .neq('employee_email', emailClean)
          .order('submitted_at', { ascending: true })
          .limit(1)
          .maybeSingle();

        if (existingTeamDone) {
          const doneBy = existingTeamDone.employee_name || existingTeamDone.employee_email || 'a teammate';
          return {
            success: false,
            alreadyCompletedByTeam: true,
            completedBy: doneBy,
            error: `✅ Already completed by ${doneBy}! Shared group checklist is already marked complete for this slot.`
          };
        }
      }

      let slotDueTime = tmplDoc.due_time || '18:00';
      if (period_key && period_key.includes('_S')) {
        const slotId = period_key.split('_')[1];
        const slots = Array.isArray(tmplDoc.daily_slots) && tmplDoc.daily_slots.length > 0
          ? tmplDoc.daily_slots
          : (scheduleMeta.daily_slots || []);
        const matched = slots.find(s => s.slot_id === slotId);
        if (matched?.due_time) slotDueTime = matched.due_time;
      }

      const isOfflineSync = submissionData.isOfflineSync === true;
      const submissionTimestamp = submissionData.submitted_at ? new Date(submissionData.submitted_at) : new Date();

      const delayCheck = calculateDelayStatus({
        frequency: tmplDoc.frequency || frequency,
        periodKey: period_key,
        dueTime: slotDueTime,
        bufferMinutes: bufferMins,
        windowMode,
        dayOfMonth: tmplDoc.day_of_month || scheduleMeta.day_of_month || 1,
        monthOfYear: tmplDoc.month_of_year || scheduleMeta.month_of_year || 12,
        quarterMonth: tmplDoc.quarter_month || scheduleMeta.quarter_month || 3,
        halfYearlyMonth: tmplDoc.half_yearly_month || scheduleMeta.half_yearly_month || 6,
        allowDelayedSubmission,
        now: isOfflineSync ? submissionTimestamp : new Date()
      });

      if (!isOfflineSync) {
        if (delayCheck.isExpired) {
          return {
            success: false,
            error: `❌ Submission Window Closed: This checklist slot closed at ${delayCheck.formattedExpire}. Expired checklists cannot be submitted.`
          };
        }

        if (delayCheck.isBeforeStart) {
          return {
            success: false,
            error: `🔒 Checklist is Locked: This checklist slot opens at ${delayCheck.formattedStart}. Premature submissions are not permitted.`
          };
        }
      }
    }

    const stats = calculateChecklistCompletion(items, responses);
    const status = stats.isAllDone ? 'COMPLETED' : 'PARTIAL';

    const subId = (submissionData.id && isValidUUID(submissionData.id)) ? submissionData.id : crypto.randomUUID();

    const payload = {
      id: subId,
      tenant_id: tenantId,
      template_id,
      template_title: template_title || 'Checklist',
      frequency: (frequency || 'DAILY').toUpperCase(),
      period_key: period_key || getCurrentPeriodKey(frequency),
      employee_id: employee_id || null,
      employee_name: finalEmpName,
      employee_email: emailClean,
      department: department || 'General',
      status,
      items_completed_count: stats.completedCount,
      items_total_count: stats.totalCount,
      responses,
      submitted_at: submissionData.submitted_at || new Date().toISOString(),
      submission_notes,
      verification_status: 'PENDING',
      updated_at: new Date().toISOString()
    };

    const { data: saved, error: saveErr } = await adminClient
      .from('checklist_submissions')
      .upsert(payload, { onConflict: 'template_id,employee_email,period_key' })
      .select()
      .single();

    if (saveErr) throw saveErr;
    try {
      await logAuditAction({
        action: 'Submit Checklist',
        target: `${finalEmpName} submitted "${payload.template_title}" (${payload.period_key}) — ${stats.completedCount}/${stats.totalCount} items (${status})`,
        userEmail: emailClean,
        userName: finalEmpName
      });
    } catch (_) {}
    return { success: true, data: saved };
  } catch (err) {
    console.error('Error submitting checklist response:', err.message);
    return { success: false, error: err.message };
  }
}

export async function verifyChecklistSubmission({
  submissionId,
  verificationStatus = 'APPROVED',
  verifiedBy = 'Manager',
  verificationRemarks = '',
  tenantId = DEFAULT_TENANT_ID
}) {
  const actor = await requireAuthenticatedUser();
  tenantId = resolveScopedTenantId(actor, tenantId);
  const isValidUUID = (str) => typeof str === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(str);
  if (!submissionId || !isValidUUID(submissionId)) {
    return { success: false, error: 'Invalid submissionId: Must be a valid UUID' };
  }

  tenantId = await resolveDbTenantUuid(tenantId);
  const adminClient = getAdminClient();
  try {
    const payload = {
      verification_status: verificationStatus,
      verified_by: verifiedBy,
      verified_at: new Date().toISOString(),
      verification_remarks: verificationRemarks,
      updated_at: new Date().toISOString()
    };

    const { data, error } = await adminClient
      .from('checklist_submissions')
      .update(payload)
      .eq('id', submissionId)
      .eq('tenant_id', tenantId)
      .select()
      .single();

    if (error) throw error;
    try {
      await logAuditAction(
        'Verify Checklist Submission',
        `${verifiedBy} marked checklist submission ${submissionId} as ${verificationStatus}${verificationRemarks ? ` (${verificationRemarks})` : ''}`
      );
    } catch (_) {}
    return { success: true, data };
  } catch (err) {
    console.error('Error verifying checklist submission:', err.message);
    return { success: false, error: err.message };
  }
}

export async function getChecklistComplianceReport({
  frequency,
  periodKey,
  department,
  tenantId = DEFAULT_TENANT_ID
} = {}) {
  const actor = await requireAuthenticatedUser();
  tenantId = resolveScopedTenantId(actor, await resolveDbTenantUuid(tenantId));
  const adminClient = getAdminClient();
  try {
    let subQuery = adminClient
      .from('checklist_submissions')
      .select('*')
      .eq('tenant_id', tenantId)
      .order('submitted_at', { ascending: false });

    if (frequency && frequency !== 'ALL') {
      subQuery = subQuery.eq('frequency', frequency.toUpperCase());
    }
    if (periodKey) {
      subQuery = subQuery.eq('period_key', periodKey);
    }
    if (department && department !== 'ALL') {
      subQuery = subQuery.eq('department', department);
    }

    const { data, error } = await subQuery;
    if (error) throw error;

    // Enrich with templates for cutoff check (read description for schedule config)
    const { data: templates } = await adminClient
      .from('checklist_templates')
      .select('id, due_time, day_of_month, frequency, description')
      .eq('tenant_id', tenantId);

    const tmplMap = new Map((templates || []).map(t => [t.id, t]));

    const enriched = (data || []).map(sub => {
      const tmpl = tmplMap.get(sub.template_id);
      let bufferMins = 20;
      let slotDueTime = tmpl?.due_time || '18:00';
      let allowDelayed = false;
      let dMonth = 1;
      let mYear = 12;
      let qMonth = 3;
      let hMonth = 6;
      let completionMode = 'INDIVIDUAL';
      let windowMode = 'AFTER_START';

      if (tmpl) {
        const { scheduleMeta } = parseTemplateDescription(tmpl.description);
        completionMode = resolveCompletionMode(tmpl, scheduleMeta);
        windowMode = resolveWindowMode(tmpl, scheduleMeta);
        bufferMins = normalizeBufferMinutes(tmpl.buffer_minutes || scheduleMeta.buffer_minutes, 20);
        allowDelayed = tmpl.allow_delayed_submission !== undefined
          ? Boolean(tmpl.allow_delayed_submission)
          : (scheduleMeta.allow_delayed_submission !== undefined ? Boolean(scheduleMeta.allow_delayed_submission) : false);

        dMonth = tmpl.day_of_month || scheduleMeta.day_of_month || 1;
        mYear = tmpl.month_of_year || scheduleMeta.month_of_year || 12;
        qMonth = tmpl.quarter_month || scheduleMeta.quarter_month || 3;
        hMonth = tmpl.half_yearly_month || scheduleMeta.half_yearly_month || 6;

        if (sub.period_key && sub.period_key.includes('_S')) {
          const slotId = sub.period_key.split('_')[1];
          const slots = Array.isArray(tmpl.daily_slots) && tmpl.daily_slots.length > 0
            ? tmpl.daily_slots
            : (scheduleMeta.daily_slots || []);
          const matched = slots.find(s => s.slot_id === slotId);
          if (matched?.due_time) slotDueTime = matched.due_time;
        }
      }

      const delayInfo = calculateDelayStatus({
        frequency: sub.frequency || tmpl?.frequency || 'DAILY',
        periodKey: sub.period_key,
        dueTime: slotDueTime,
        bufferMinutes: bufferMins,
        windowMode,
        dayOfMonth: dMonth,
        monthOfYear: mYear,
        quarterMonth: qMonth,
        halfYearlyMonth: hMonth,
        submittedAt: sub.submitted_at,
        isCompleted: sub.status === 'COMPLETED',
        allowDelayedSubmission: allowDelayed
      });

      return {
        ...sub,
        completion_mode: completionMode,
        delayInfo
      };
    });

    return { success: true, data: enriched };
  } catch (err) {
    console.warn('Error fetching compliance report:', err.message);
    return { success: true, data: [] };
  }
}

// ==========================================
// 4. MANUAL COMPANY HOLIDAYS MANAGEMENT
// ==========================================

export async function getCompanyHolidays(tenantId = DEFAULT_TENANT_ID, branchName = 'All Branches') {
  const actor = await requireAuthenticatedUser();
  tenantId = resolveScopedTenantId(actor, await resolveDbTenantUuid(tenantId));
  const now = Date.now();
  const cacheKey = `${tenantId}:${branchName || 'All Branches'}`;
  const cached = holidaysCache.get(cacheKey);
  if (cached && now < cached.expires) {
    return { success: true, data: cached.data };
  }

  const cleanBranch = branchName && branchName !== 'All Branches' ? branchName.trim() : '';

  // 1. Try local JSON first
  let list = [];
  try {
    const raw = await fs.readFile(HOLIDAYS_FILE_PATH, 'utf8');
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length > 0) {
      list = parsed;
    }
  } catch (_) {}

  const adminClient = getAdminClient();
  try {
    const { data: dbHolidays, error } = await adminClient
      .from('holiday_master')
      .select('*')
      .eq('tenant_id', tenantId)
      .order('holiday_date', { ascending: true });

    if (!error && Array.isArray(dbHolidays)) {
      // Map existing local list for branch and description metadata
      const localMap = new Map();
      list.forEach(l => {
        if (l.id) localMap.set(l.id, l);
        if (l.date) localMap.set(l.date, l);
      });

      // Deduplicate DB rows by holiday_date so multiple duplicate entries don't clutter the UI
      const seenDates = new Set();
      const dedupedDb = [];
      for (const h of dbHolidays) {
        if (!seenDates.has(h.holiday_date)) {
          seenDates.add(h.holiday_date);
          dedupedDb.push(h);
        }
      }

      if (dedupedDb.length > 0) {
        list = dedupedDb.map(h => {
          const local = localMap.get(h.id) || localMap.get(h.holiday_date) || {};
          const isHolidayVal = h.is_holiday !== undefined && h.is_holiday !== null
            ? (h.is_holiday === true || h.is_holiday === 'true')
            : (local.is_holiday !== undefined && local.is_holiday !== null ? (local.is_holiday === true || local.is_holiday === 'true') : true);

          return {
            id: h.id,
            tenant_id: tenantId,
            date: h.holiday_date,
            name: h.holiday_name,
            type: local.type || h.holiday_type || 'COMPANY',
            branch_name: h.branch_name || local.branch_name || 'All Branches',
            description: h.description || local.description || '',
            is_holiday: isHolidayVal
          };
        });

        list.sort((a, b) => (a.date || '').localeCompare(b.date || ''));
        try {
          await fs.writeFile(HOLIDAYS_FILE_PATH, JSON.stringify(list, null, 2), 'utf8');
        } catch (_) {}
      } else if (list.length === 0) {
        // Seed if completely empty
        const seedPayload = DEFAULT_HOLIDAYS_LIST.map(h => ({
          tenant_id: tenantId,
          holiday_date: h.date,
          holiday_name: h.name,
          holiday_type: 'NATIONAL'
        }));
        const { data: seeded, error: seedErr } = await adminClient
          .from('holiday_master')
          .insert(seedPayload)
          .select();

        if (!seedErr && Array.isArray(seeded) && seeded.length > 0) {
          list = seeded.map(h => ({
            id: h.id,
            tenant_id: tenantId,
            date: h.holiday_date,
            name: h.holiday_name,
            type: h.holiday_type || 'NATIONAL',
            branch_name: 'All Branches',
            description: '',
            is_holiday: true
          }));
          try {
            await fs.writeFile(HOLIDAYS_FILE_PATH, JSON.stringify(list, null, 2), 'utf8');
          } catch (_) {}
        }
      }
    }
  } catch (dbErr) {
    console.warn('Supabase holiday_master fetch error, using local fallback:', dbErr.message);
  }

  if (list.length === 0) {
    list = DEFAULT_HOLIDAYS_LIST.map(h => ({ ...h, branch_name: 'All Branches', description: '', is_holiday: true }));
  }

  // Filter by branch if specific branch requested
  let filtered = list;
  if (cleanBranch) {
    filtered = list.filter(h => {
      const b = (h.branch_name || 'All Branches').trim();
      return b === 'All Branches' || b.toLowerCase() === cleanBranch.toLowerCase();
    });
  }

  holidaysCache.set(cacheKey, { data: filtered, expires: now + 5 * 60 * 1000 });
  return { success: true, data: filtered, allTenantHolidays: list };
}

export async function saveCompanyHoliday(holidayData, tenantId = DEFAULT_TENANT_ID, branchName = 'All Branches') {
  const actor = await requireAdminUser({ allowModuleKeys: ['checklist', 'attendance', 'settings'], requireWrite: true });
  tenantId = resolveScopedTenantId(actor, await resolveDbTenantUuid(tenantId));
  const adminClient = getAdminClient();
  try {
    if (!holidayData.date || !holidayData.name?.trim()) {
      return { success: false, error: 'Holiday date and name are required' };
    }

    const assignedBranch = holidayData.branch_name || branchName || 'All Branches';
    const requestedType = (holidayData.type || 'COMPANY').toUpperCase();
    const cleanName = (holidayData.name || '').trim();
    const cleanDate = holidayData.date;
    const cleanDesc = holidayData.description || '';
    const isHoliday = holidayData.is_holiday !== false && holidayData.is_holiday !== 'false';

    // 1. Dual-Write to Supabase
    let savedDbId = holidayData.id;

    if (adminClient) {
      try {
        // Check if row already exists for this tenant and date (or given id)
        let existingQuery = adminClient
          .from('holiday_master')
          .select('id, holiday_date, holiday_type')
          .eq('tenant_id', tenantId);

        if (savedDbId && typeof savedDbId === 'string' && savedDbId.includes('-')) {
          existingQuery = existingQuery.eq('id', savedDbId);
        } else {
          existingQuery = existingQuery.eq('holiday_date', cleanDate);
        }

        const { data: existingRows } = await existingQuery;
        const existingRow = existingRows && existingRows.length > 0 ? existingRows[0] : null;

        // Prepare full payload
        const fullPayload = {
          tenant_id: tenantId,
          holiday_date: cleanDate,
          holiday_name: cleanName,
          holiday_type: requestedType,
          branch_name: assignedBranch,
          description: cleanDesc,
          is_holiday: isHoliday
        };

        const executeSupabaseWrite = async (payloadToUse) => {
          if (existingRow?.id) {
            return await adminClient
              .from('holiday_master')
              .update(payloadToUse)
              .eq('id', existingRow.id)
              .select('*')
              .single();
          } else {
            return await adminClient
              .from('holiday_master')
              .insert(payloadToUse)
              .select('*')
              .single();
          }
        };

        // Attempt 1: Full payload with is_holiday, branch_name, description
        let dbRes = await executeSupabaseWrite(fullPayload);

        // Attempt 2: If column error 42703 (e.g. is_holiday column doesn't exist yet on DB)
        if (dbRes?.error && dbRes.error.code === '42703') {
          const corePayload = {
            tenant_id: tenantId,
            holiday_date: cleanDate,
            holiday_name: cleanName,
            holiday_type: requestedType,
            branch_name: assignedBranch,
            description: cleanDesc
          };
          dbRes = await executeSupabaseWrite(corePayload);

          if (dbRes?.error && dbRes.error.code === '42703') {
            const minPayload = {
              tenant_id: tenantId,
              holiday_date: cleanDate,
              holiday_name: cleanName,
              holiday_type: requestedType
            };
            dbRes = await executeSupabaseWrite(minPayload);
          }
        }

        // Attempt 3: If check constraint error 23514 (COMPANY not allowed by legacy check constraint)
        if (dbRes?.error && dbRes.error.code === '23514') {
          const fallbackPayload = {
            tenant_id: tenantId,
            holiday_date: cleanDate,
            holiday_name: cleanName,
            holiday_type: 'OPTIONAL'
          };
          dbRes = await executeSupabaseWrite(fallbackPayload);
        }

        if (dbRes?.data?.id) {
          savedDbId = dbRes.data.id;
        }
      } catch (dbErr) {
        console.warn('Supabase holiday_master save error:', dbErr.message);
      }
    }

    // 2. Persist to local JSON with exact DB ID, branch_name, description, original type and is_holiday
    let localList = [];
    try {
      const raw = await fs.readFile(HOLIDAYS_FILE_PATH, 'utf8');
      localList = JSON.parse(raw);
      if (!Array.isArray(localList)) localList = [];
    } catch (_) {}

    const resolvedId = savedDbId || holidayData.id || crypto.randomUUID();
    const holidayItem = {
      id: resolvedId,
      tenant_id: tenantId,
      date: cleanDate,
      name: cleanName,
      type: requestedType,
      branch_name: assignedBranch,
      description: cleanDesc,
      is_holiday: isHoliday
    };

    // Deduplicate in localList: match by id or by (date + tenant)
    const existingIdx = localList.findIndex(h => 
      (h.id && h.id === resolvedId) || 
      (h.date === cleanDate && (!h.tenant_id || h.tenant_id === tenantId))
    );

    if (existingIdx >= 0) {
      localList[existingIdx] = { ...localList[existingIdx], ...holidayItem };
    } else {
      localList.push(holidayItem);
    }

    // Clean duplicate rows with same date for same tenant in localList if any
    const uniqueLocal = [];
    const seenLocalKeys = new Set();
    for (const item of localList) {
      const k = `${item.tenant_id || tenantId}:${item.date}`;
      if (!seenLocalKeys.has(k)) {
        seenLocalKeys.add(k);
        uniqueLocal.push(item);
      }
    }
    uniqueLocal.sort((a, b) => (a.date || '').localeCompare(b.date || ''));

    try {
      await fs.writeFile(HOLIDAYS_FILE_PATH, JSON.stringify(uniqueLocal, null, 2), 'utf8');
    } catch (_) {}

    holidaysCache.clear();
    try {
      await logAuditAction('Save Company Holiday', `Saved holiday "${cleanName}" (${cleanDate}, Branch: ${assignedBranch})`);
    } catch (_) {}
    return await getCompanyHolidays(tenantId, branchName);
  } catch (err) {
    console.error('Error saving holiday:', err.message);
    return { success: false, error: err.message };
  }
}

export async function deleteCompanyHoliday(holidayId, tenantId = DEFAULT_TENANT_ID, branchName = 'All Branches') {
  const actor = await requireAdminUser({ allowModuleKeys: ['checklist', 'attendance', 'settings'], requireWrite: true });
  tenantId = resolveScopedTenantId(actor, await resolveDbTenantUuid(tenantId));
  const adminClient = getAdminClient();
  try {
    if (adminClient) {
      if (holidayId && typeof holidayId === 'string' && holidayId.includes('-')) {
        await adminClient
          .from('holiday_master')
          .delete()
          .eq('tenant_id', tenantId)
          .eq('id', holidayId);
      } else {
        await adminClient
          .from('holiday_master')
          .delete()
          .eq('tenant_id', tenantId)
          .eq('holiday_date', holidayId);
      }
    }

    // Also remove from local JSON
    try {
      const raw = await fs.readFile(HOLIDAYS_FILE_PATH, 'utf8');
      const localList = JSON.parse(raw);
      if (Array.isArray(localList)) {
        const filtered = localList.filter(h => h.id !== holidayId && h.date !== holidayId);
        await fs.writeFile(HOLIDAYS_FILE_PATH, JSON.stringify(filtered, null, 2), 'utf8');
      }
    } catch (_) {}

    holidaysCache.clear();
    try {
      await logAuditAction('Delete Company Holiday', `Deleted holiday "${holidayId}" (Branch: ${branchName})`);
    } catch (_) {}
    return await getCompanyHolidays(tenantId, branchName);
  } catch (err) {
    console.error('Error deleting holiday:', err.message);
    return { success: false, error: err.message };
  }
}

export async function resetCompanyHolidaysToDefault(tenantId = DEFAULT_TENANT_ID, branchName = 'All Branches') {
  const actor = await requireAdminUser({ allowModuleKeys: ['checklist', 'attendance', 'settings'], requireWrite: true });
  tenantId = resolveScopedTenantId(actor, await resolveDbTenantUuid(tenantId));
  const adminClient = getAdminClient();
  try {
    await adminClient
      .from('holiday_master')
      .delete()
      .eq('tenant_id', tenantId);

    const seedPayload = DEFAULT_HOLIDAYS_LIST.map(h => ({
      tenant_id: tenantId,
      holiday_date: h.date,
      holiday_name: h.name,
      holiday_type: h.type || 'NATIONAL'
    }));

    await adminClient
      .from('holiday_master')
      .insert(seedPayload);

    // Save to local JSON
    const localSeed = DEFAULT_HOLIDAYS_LIST.map(h => ({
      id: crypto.randomUUID(),
      tenant_id: tenantId,
      date: h.date,
      name: h.name,
      type: h.type || 'NATIONAL',
      branch_name: 'All Branches',
      description: ''
    }));
    try {
      await fs.writeFile(HOLIDAYS_FILE_PATH, JSON.stringify(localSeed, null, 2), 'utf8');
    } catch (_) {}

    holidaysCache.clear();
    try {
      await logAuditAction('Reset Company Holidays', `Reset company holidays to defaults (Branch: ${branchName})`);
    } catch (_) {}
    return await getCompanyHolidays(tenantId, branchName);
  } catch (err) {
    console.error('Error resetting holidays:', err.message);
    return { success: false, error: err.message };
  }
}

// ==========================================
// 5. MANAGED DEPARTMENTS RETRIEVAL
// ==========================================

export async function getCompanyDepartmentsList() {
  await requireAuthenticatedUser();
  const adminClient = getAdminClient();
  try {
    const { data, error } = await adminClient
      .from('departments')
      .select('id, name')
      .order('name', { ascending: true });

    if (!error && Array.isArray(data) && data.length > 0) {
      return { success: true, data: data.map(d => d.name).filter(Boolean) };
    }
  } catch (err) {
    console.warn('Error fetching departments from Supabase:', err.message);
  }

  return {
    success: true,
    data: [
      'Accounts & Finance',
      'Administration',
      'Audit',
      'Corporate Strategy and Planning',
      'Director',
      'Dispatch',
      'Electrical & Maintenance',
      'Human Resource',
      'Human Resource & Administration',
      'Information Technology',
      'Logistics',
      'Manufacturing Engineering',
      'Marketing',
      'Operations',
      'Production',
      'Production Planning and Control',
      'Purchase',
      'Quality Assurance',
      'Research & Development',
      'Sales',
      'Sales & Marketing',
      'Security',
      'Service',
      'Store',
      'Testing',
      'Tool Room',
      'Training and Development',
      'Transport',
      'Vendor Development'
    ]
  };
}


