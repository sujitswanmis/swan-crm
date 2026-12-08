'use server';

import { createClient as createSupabaseClient } from '@supabase/supabase-js';
import crypto from 'crypto';
import { resolveDbTenantUuid } from './partyMaster';
import { logAuditAction } from './audit';
import { requireAuthenticatedUser, resolveScopedTenantId } from '@/lib/serverAuthGuard';
import {
  ALL_DELEGATION_CATEGORIES,
  DEFAULT_DELEGATION_CATEGORY,
  DELEGATION_CODE_PREFIX,
  formatDelegationTaskCode,
  getDelegationPriorityFilterValues,
  getDelegationPriorityMeta,
  mergeCustomCategories,
  normalizeCustomCategoryName,
  normalizeDelegationPriority
} from '@/config/delegationCategories';

const DEFAULT_TENANT_ID = '00000000-0000-0000-0000-000000000001';

const getAdminClient = () => {
  return createSupabaseClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY
  );
};

function isDelegationTaskCodeDuplicateError(error) {
  if (!error) return false;
  const code = String(error.code || '');
  const msg = String(error.message || '').toLowerCase();
  const details = String(error.details || '').toLowerCase();
  return (
    msg.includes('delegation_tasks_task_code_key') ||
    msg.includes('delegation_tasks_tenant_task_code_key') ||
    (code === '23505' && (msg.includes('task_code') || details.includes('task_code')))
  );
}

function isDelegationPriorityConstraintError(error) {
  if (!error) return false;
  const code = String(error.code || '');
  const msg = String(error.message || '').toLowerCase();
  return code === '23514' && (msg.includes('priority') || msg.includes('delegation_tasks_priority_check'));
}

async function getNextDelegationCodeNumber(adminClient, tenantId, { includeAllTenants = false } = {}) {
  const pattern = new RegExp(`^${DELEGATION_CODE_PREFIX}-(\\d{1,12})$`, 'i');
  let maxNumeric = 0;
  try {
    let query = adminClient
      .from('delegation_tasks')
      .select('task_code')
      .ilike('task_code', `${DELEGATION_CODE_PREFIX}-%`)
      .order('created_at', { ascending: false })
      .limit(1000);

    if (!includeAllTenants && tenantId) {
      query = query.eq('tenant_id', tenantId);
    }

    const { data } = await query;
    for (const row of data || []) {
      const match = String(row?.task_code || '').trim().match(pattern);
      if (!match) continue;
      const num = Number.parseInt(match[1], 10);
      if (Number.isFinite(num) && num > maxNumeric && num < 999999999999) {
        maxNumeric = num;
      }
    }
  } catch (err) {
    console.warn('Could not inspect existing DTSK- task_code values:', err?.message || err);
  }
  return maxNumeric + 1;
}

async function reserveSequentialDelegationCode(adminClient, tenantId, minimum = 0) {
  try {
    const { data, error } = await adminClient.rpc('reserve_delegation_task_code', {
      p_tenant_id: tenantId,
      p_minimum: minimum
    });
    if (!error && data) {
      const row = Array.isArray(data) ? data[0] : data;
      if (row?.task_code) {
        return {
          code: row.task_code,
          num: Number(row.next_value) || minimum + 1,
          viaRpc: true
        };
      }
    }
    if (error && !['PGRST202', '42883'].includes(String(error.code || ''))) {
      console.warn('reserve_delegation_task_code RPC fallback:', error.message);
    }
  } catch (err) {
    console.warn('reserve_delegation_task_code RPC unreachable, using fallback:', err?.message || err);
  }

  const nextNum = Math.max(minimum + 1, await getNextDelegationCodeNumber(adminClient, tenantId));
  return {
    code: formatDelegationTaskCode(nextNum),
    num: nextNum,
    viaRpc: false
  };
}

async function insertDelegationTaskWithSequentialCode(adminClient, basePayload, explicitTaskCode, tenantId) {
  const cleanExplicit = String(explicitTaskCode || '').trim();
  const hasExplicitCode = Boolean(cleanExplicit && cleanExplicit !== 'PENDING-SYNC');

  let reserved = hasExplicitCode
    ? { code: cleanExplicit, num: 0, viaRpc: false }
    : await reserveSequentialDelegationCode(adminClient, tenantId, 0);

  let lastResult = { data: null, error: null };

  for (let attempt = 0; attempt < 6; attempt += 1) {
    const { data, error } = await adminClient
      .from('delegation_tasks')
      .insert([{ ...basePayload, task_code: reserved.code }])
      .select()
      .single();

    if (!error) {
      return { data, error: null };
    }

    lastResult = { data, error };
    if (!isDelegationTaskCodeDuplicateError(error)) {
      return lastResult;
    }

    // If old global UNIQUE(task_code) constraint is still present on DB, inspect across all tenants
    const isGlobalConstraint = String(error.message || '').toLowerCase().includes('delegation_tasks_task_code_key');
    if (isGlobalConstraint) {
      const globalNext = Math.max((reserved.num || 0) + 1, await getNextDelegationCodeNumber(adminClient, tenantId, { includeAllTenants: true }));
      reserved = { code: formatDelegationTaskCode(globalNext), num: globalNext, viaRpc: false };
    } else {
      reserved = await reserveSequentialDelegationCode(adminClient, tenantId, reserved.num || 0);
    }
  }

  return lastResult;
}

// ==========================================
// 1. TASK CRUD & WORKFLOW ACTIONS
// ==========================================

export async function createDelegationTask(taskData, tenantId = DEFAULT_TENANT_ID) {
  const actor = await requireAuthenticatedUser();
  tenantId = resolveScopedTenantId(actor, await resolveDbTenantUuid(tenantId));
  const adminClient = getAdminClient();
  try {
    const id = taskData.id || crypto.randomUUID();
    const normalizedPriority = normalizeDelegationPriority(taskData.priority);
    const priorityMeta = getDelegationPriorityMeta(normalizedPriority);

    const basePayload = {
      id,
      tenant_id: tenantId,
      title: (taskData.title || '').trim(),
      description: taskData.description || '',
      priority: normalizedPriority,
      category: String(taskData.category || '').trim() || DEFAULT_DELEGATION_CATEGORY,
      delegated_by_id: taskData.delegated_by_id || null,
      delegated_by_name: taskData.delegated_by_name || 'Delegator',
      delegated_by_email: (taskData.delegated_by_email || '').trim().toLowerCase(),
      assigned_to_id: taskData.assigned_to_id || null,
      assigned_to_name: taskData.assigned_to_name || 'Assignee',
      assigned_to_email: (taskData.assigned_to_email || '').trim().toLowerCase(),
      assigned_to_department: taskData.assigned_to_department || 'General',
      start_date: taskData.start_date || new Date().toISOString(),
      deadline: taskData.deadline || new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
      status: 'PENDING',
      subtasks: Array.isArray(taskData.subtasks) ? taskData.subtasks : [],
      attachments: Array.isArray(taskData.attachments) ? taskData.attachments : [],
      is_overdue: false,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    };

    const { data, error } = await insertDelegationTaskWithSequentialCode(
      adminClient,
      basePayload,
      taskData.task_code,
      tenantId
    );

    if (error) {
      if (isDelegationPriorityConstraintError(error)) {
        throw new Error(
          'Priority P1-P5 database setup pending: Please apply migrations/63_delegation_priority_p1_p5_and_task_code_seq.sql in Supabase SQL Editor.'
        );
      }
      throw error;
    }

    const assignedCode = data?.task_code || basePayload.task_code;

    // Auto-sync any custom category into tenant's synced category list
    if (basePayload.category && !ALL_DELEGATION_CATEGORIES.some(c => c.toLowerCase() === basePayload.category.toLowerCase())) {
      try {
        await addTenantCustomDelegationCategory({
          categoryName: basePayload.category,
          createdByName: basePayload.delegated_by_name,
          createdByEmail: basePayload.delegated_by_email
        }, tenantId);
      } catch (_) {}
    }

    // Log creation activity
    await logTaskActivity({
      taskId: id,
      actorName: taskData.delegated_by_name || 'Delegator',
      actorEmail: taskData.delegated_by_email || '',
      activityType: 'CREATED',
      message: `Task ${assignedCode} delegated to ${taskData.assigned_to_name} (${priorityMeta.label}) with deadline ${new Date(basePayload.deadline).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}`,
      metadata: { priority: normalizedPriority, task_code: assignedCode, deadline: basePayload.deadline },
      tenantId
    });

    try {
      await logAuditAction({
        action: 'Create Delegation Task',
        target: `Delegated "${basePayload.title}" (${assignedCode}) to ${basePayload.assigned_to_name} [Priority: ${priorityMeta.label}]`,
        userEmail: basePayload.delegated_by_email,
        userName: basePayload.delegated_by_name
      });
    } catch (_) {}

    try {
      const { triggerPushAlert } = await import('@/utils/fcmPushSender');
      const { buildNotificationUrl } = await import('@/utils/notificationDeepLink');
      const istDue = basePayload.deadline
        ? new Date(basePayload.deadline).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'short', timeStyle: 'short' })
        : '';
      const isSelfAssigned =
        Boolean(basePayload.assigned_to_email && basePayload.delegated_by_email) &&
        String(basePayload.assigned_to_email).trim().toLowerCase() === String(basePayload.delegated_by_email).trim().toLowerCase();
      await triggerPushAlert({
        userIds: basePayload.assigned_to_id ? [basePayload.assigned_to_id] : [],
        emails: basePayload.assigned_to_email ? [basePayload.assigned_to_email] : [],
        names: basePayload.assigned_to_name ? [basePayload.assigned_to_name] : [],
        excludeEmails: !isSelfAssigned && basePayload.delegated_by_email ? [basePayload.delegated_by_email] : [],
        tenantId,
        title: `🎯 New Task Assigned (${assignedCode}): ${basePayload.title}`,
        body: `By ${basePayload.delegated_by_name} • ${priorityMeta.icon} ${priorityMeta.label}${istDue ? ` • Due: ${istDue}` : ''}`,
        url: buildNotificationUrl('/delegation', {
          tab: 'to_me',
          taskId: id,
          q: assignedCode,
          filter: 'pending'
        }),
        tag: `delegation-new-${id}`,
        data: { type: 'delegation_assigned', taskId: String(id), taskCode: assignedCode }
      });
    } catch (_) {}

    // Non-blocking Official Email Stage Automation for New Delegation Task Assignment
    try {
      if (basePayload.assigned_to_email) {
        const { triggerEmailAutomationForModule } = await import('@/app/actions/emailConfig');
        const istDueStr = basePayload.deadline
          ? new Date(basePayload.deadline).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'short', timeStyle: 'short' })
          : '';
        await triggerEmailAutomationForModule({
          moduleId: 'delegation',
          stageName: 'Task Assigned to Assignee',
          company: tenantId,
          entityId: id,
          recipientEmails: [basePayload.assigned_to_email],
          recipientName: basePayload.assigned_to_name || 'Team Member',
          entityData: {
            task_title: basePayload.title || '',
            task_code: assignedCode || '',
            stage: 'Task Assigned to Assignee',
            due_date: istDueStr,
            delegated_by: basePayload.delegated_by_name || ''
          }
        });
      }
    } catch (_) {}

    return { success: true, data };
  } catch (err) {
    console.error('Error creating delegation task:', err.message);
    return { success: false, error: err.message };
  }
}

export async function getDelegatedTasks({
  userEmail = '',
  viewType = 'to_me', // 'to_me' | 'by_me' | 'team' | 'all'
  teamMemberEmails = [],
  status = 'ALL',
  priority = 'ALL',
  search = '',
  tenantId = null,
  since = null,
  includeActiveIds = false
} = {}) {
  const actor = await requireAuthenticatedUser();
  const isAllTenants = actor.isMaster && String(tenantId || '').toUpperCase() === 'ALL';
  const resolvedTenantUuid = isAllTenants ? null : resolveScopedTenantId(actor, await resolveDbTenantUuid(tenantId || DEFAULT_TENANT_ID));
  const adminClient = getAdminClient();
  const emailClean = (userEmail || '').trim().toLowerCase();
  const teamEmailsClean = (teamMemberEmails || []).map(e => (e || '').trim().toLowerCase()).filter(Boolean);
  const parsedSince = since ? Date.parse(since) : NaN;
  const deltaIso = Number.isFinite(parsedSince)
    ? new Date(Math.max(0, parsedSince - 2 * 60 * 1000)).toISOString()
    : null;
  const serverCursor = new Date().toISOString();

  try {
    let query = adminClient
      .from('delegation_tasks')
      .select('*')
      .order('deadline', { ascending: true });

    let idQuery = (deltaIso && includeActiveIds)
      ? adminClient.from('delegation_tasks').select('id')
      : null;

    if (!isAllTenants && resolvedTenantUuid) {
      query = query.eq('tenant_id', resolvedTenantUuid);
      if (idQuery) idQuery = idQuery.eq('tenant_id', resolvedTenantUuid);
    }

    if (viewType === 'to_me' && emailClean) {
      query = query.ilike('assigned_to_email', emailClean);
      if (idQuery) idQuery = idQuery.ilike('assigned_to_email', emailClean);
    } else if (viewType === 'by_me' && emailClean) {
      query = query.ilike('delegated_by_email', emailClean);
      if (idQuery) idQuery = idQuery.ilike('delegated_by_email', emailClean);
    }

    const upperStatusFilter = status ? String(status).trim().toUpperCase() : 'ALL';
    if (upperStatusFilter && upperStatusFilter !== 'ALL' && upperStatusFilter !== 'OVERDUE') {
      query = query.eq('status', upperStatusFilter);
    }

    if (priority && priority !== 'ALL') {
      query = query.in('priority', getDelegationPriorityFilterValues(priority));
    }

    if (deltaIso) {
      query = query.or(`updated_at.gte.${deltaIso},created_at.gte.${deltaIso}`);
    }

    const [{ data, error }, idResult] = await Promise.all([
      query,
      idQuery ? idQuery : Promise.resolve({ data: null, error: null })
    ]);
    if (error) throw error;
    if (idResult?.error) {
      console.warn('Delta ID check failed, skipping prune:', idResult.error.message);
    }

    let tasks = data || [];
    const allIds = Array.isArray(idResult?.data)
      ? idResult.data.map(r => String(r.id))
      : null;

    // If viewing team tasks specifically (for Primary/Secondary reporting managers and HODs)
    if (viewType === 'team' && teamEmailsClean.length > 0) {
      tasks = tasks.filter(t => {
        const assign = (t.assigned_to_email || '').toLowerCase();
        const deleg = (t.delegated_by_email || '').toLowerCase();
        return teamEmailsClean.includes(assign) || teamEmailsClean.includes(deleg) || assign === emailClean || deleg === emailClean;
      });
    }

    const resolveTenantCode = (tid) => {
      if (tid === '0a37b8e8-1c28-4e19-8891-951fc3f8f8af') return 'TNT00001';
      if (tid === '922d3e72-6588-457f-a562-4f1bdbf10d98') return 'TNT00003';
      return 'TNT00002';
    };

    // Calculate overdue status dynamically (exclude completed, cancelled, and already-submitted tasks)
    const now = new Date();
    tasks = tasks.map(t => {
      const isPastDeadline = t.deadline ? new Date(t.deadline) < now : false;
      const isClosed = ['COMPLETED', 'CANCELLED', 'SUBMITTED'].includes(String(t.status || '').toUpperCase());
      const isOverdue = !isClosed && isPastDeadline;
      return {
        ...t,
        tenant_code: resolveTenantCode(t.tenant_id),
        is_overdue: isOverdue
      };
    });

    if (upperStatusFilter === 'OVERDUE') {
      tasks = tasks.filter(t => t.is_overdue);
    }

    // Client-side text search filter
    if (search && search.trim()) {
      const q = search.trim().toLowerCase();
      tasks = tasks.filter(t => 
        (t.title && t.title.toLowerCase().includes(q)) ||
        (t.task_code && t.task_code.toLowerCase().includes(q)) ||
        (t.assigned_to_name && t.assigned_to_name.toLowerCase().includes(q)) ||
        (t.delegated_by_name && t.delegated_by_name.toLowerCase().includes(q)) ||
        (t.category && t.category.toLowerCase().includes(q))
      );
    }

    return {
      success: true,
      data: tasks,
      isDelta: Boolean(deltaIso),
      allIds,
      serverCursor
    };
  } catch (err) {
    console.warn('Error fetching delegation tasks from Supabase:', err.message);
    return { success: true, data: [], isDelta: false, allIds: null, serverCursor };
  }
}

export async function updateTaskStatus({
  taskId,
  status,
  completionNotes = '',
  completionProof = '',
  subtasks = null,
  user = {},
  tenantId = DEFAULT_TENANT_ID
}) {
  const actor = await requireAuthenticatedUser();
  tenantId = resolveScopedTenantId(actor, await resolveDbTenantUuid(tenantId));
  const adminClient = getAdminClient();
  try {
    const updatePayload = {
      status: status.toUpperCase(),
      updated_at: new Date().toISOString()
    };

    if (subtasks) {
      updatePayload.subtasks = subtasks;
    }

    if (status.toUpperCase() === 'SUBMITTED') {
      updatePayload.completion_notes = completionNotes;
      updatePayload.completion_proof = completionProof;
      updatePayload.completed_at = new Date().toISOString();
    }

    const { data, error } = await adminClient
      .from('delegation_tasks')
      .update(updatePayload)
      .eq('id', taskId)
      .eq('tenant_id', tenantId)
      .select()
      .single();

    if (error) throw error;

    await logTaskActivity({
      taskId,
      actorName: user.name || 'User',
      actorEmail: user.email || '',
      activityType: status === 'SUBMITTED' ? 'SUBMISSION' : 'STATUS_CHANGE',
      message: status === 'SUBMITTED' 
        ? `Task submitted for review with note: "${completionNotes || 'Completed'}"`
        : `Status changed to ${status}`,
      metadata: { status, completionProof },
      tenantId
    });

    try {
      await logAuditAction({
        action: 'Update Delegation Status',
        target: `Updated delegation "${data?.title || taskId}" (${data?.task_code || ''}) status to ${status.toUpperCase()}`,
        userEmail: user?.email,
        userName: user?.name
      });
    } catch (_) {}

    try {
      const { triggerPushAlert } = await import('@/utils/fcmPushSender');
      const { buildNotificationUrl } = await import('@/utils/notificationDeepLink');
      const upperStatus = status.toUpperCase();
      if (['SUBMITTED', 'COMPLETED', 'IN_PROGRESS'].includes(upperStatus)) {
        const isSelfActor =
          Boolean(data?.delegated_by_email && user?.email) &&
          String(data.delegated_by_email).trim().toLowerCase() === String(user.email).trim().toLowerCase();
        const statusTitle = upperStatus === 'SUBMITTED'
          ? `✅ Task Submitted for Review: ${data?.title || 'Task'}`
          : upperStatus === 'COMPLETED'
            ? `🏁 Task Marked Completed: ${data?.title || 'Task'}`
            : `🚀 Task In Progress: ${data?.title || 'Task'}`;
        await triggerPushAlert({
          userIds: data?.delegated_by_id ? [data.delegated_by_id] : [],
          emails: data?.delegated_by_email ? [data.delegated_by_email] : [],
          names: data?.delegated_by_name ? [data.delegated_by_name] : [],
          excludeEmails: !isSelfActor && user?.email ? [user.email] : [],
          tenantId,
          title: statusTitle,
          body: `${user?.name || data?.assigned_to_name || 'Assignee'} updated status to ${upperStatus}.`,
          url: buildNotificationUrl('/delegation', {
            tab: 'by_me',
            taskId,
            q: data?.task_code || ''
          }),
          tag: `delegation-status-${taskId}-${upperStatus.toLowerCase()}`,
          data: { type: `delegation_${upperStatus.toLowerCase()}`, taskId: String(taskId) }
        });
      }
    } catch (_) {}

    // Non-blocking Official Email Stage Automation for Delegation Tasks
    try {
      const upperStatus = String(status || '').toUpperCase();
      const stageMap = {
        COMPLETED: 'Task Completed / Closed',
        REOPENED: 'Task Sent Back / Reopened',
        REJECTED: 'Task Sent Back / Reopened',
        SUBMITTED: 'Task Submitted for Verification'
      };
      const delegationStage = stageMap[upperStatus];
      const recEmails = upperStatus === 'SUBMITTED'
        ? [data?.delegated_by_email, data?.assigned_to_email].filter(Boolean)
        : [data?.assigned_to_email, data?.delegated_by_email].filter(Boolean);
      const uniqueEmails = Array.from(new Set(recEmails));
      if (delegationStage && uniqueEmails.length > 0) {
        const { triggerEmailAutomationForModule } = await import('@/app/actions/emailConfig');
        await triggerEmailAutomationForModule({
          moduleId: 'delegation',
          stageName: delegationStage,
          company: tenantId,
          entityId: data?.id || taskId,
          recipientEmails: uniqueEmails,
          recipientName: data?.assigned_to_name || user?.name || 'Team Member',
          entityData: {
            task_title: data?.title || '',
            task_code: data?.task_code || String(taskId),
            stage: delegationStage,
            due_date: data?.deadline
              ? new Date(data.deadline).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'short', timeStyle: 'short' })
              : '',
            delegated_by: data?.delegated_by_name || user?.name || ''
          }
        });
      }
    } catch (_) {}

    return { success: true, data };
  } catch (err) {
    console.error('Error updating task status:', err.message);
    return { success: false, error: err.message };
  }
}

export async function verifyAndCompleteTask({
  taskId,
  rating = 5,
  feedbackRemarks = '',
  user = {},
  tenantId = DEFAULT_TENANT_ID
}) {
  const actor = await requireAuthenticatedUser();
  tenantId = resolveScopedTenantId(actor, await resolveDbTenantUuid(tenantId));
  const adminClient = getAdminClient();
  try {
    const { data: existing, error: fetchErr } = await adminClient
      .from('delegation_tasks')
      .select('id, status, title, task_code')
      .eq('id', taskId)
      .eq('tenant_id', tenantId)
      .maybeSingle();

    if (fetchErr) throw fetchErr;
    if (!existing) {
      return { success: false, error: 'Task not found.' };
    }
    if (['COMPLETED', 'CANCELLED'].includes(String(existing.status || '').toUpperCase())) {
      return { success: false, error: `Task is already ${String(existing.status).toLowerCase()}.`, alreadyClosed: true };
    }

    const parsedRating = Math.min(5, Math.max(1, parseInt(rating, 10) || 5));
    const updatePayload = {
      status: 'COMPLETED',
      rating: parsedRating,
      feedback_remarks: feedbackRemarks,
      completed_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    };

    const { data, error } = await adminClient
      .from('delegation_tasks')
      .update(updatePayload)
      .eq('id', taskId)
      .eq('tenant_id', tenantId)
      .select()
      .single();

    if (error) throw error;

    await logTaskActivity({
      taskId,
      actorName: user.name || 'Delegator',
      actorEmail: user.email || '',
      activityType: 'VERIFIED',
      message: `Task approved and closed with ${parsedRating}★ rating. Feedback: "${feedbackRemarks || 'Excellent work'}"`,
      metadata: { rating: parsedRating, feedbackRemarks },
      tenantId
    });

    try {
      await logAuditAction({
        action: 'Verify Delegation Task',
        target: `Approved & closed delegation "${data?.title || taskId}" (${rating}★ rating)`,
        userEmail: user?.email,
        userName: user?.name
      });
    } catch (_) {}

    try {
      const { triggerPushAlert } = await import('@/utils/fcmPushSender');
      const { buildNotificationUrl } = await import('@/utils/notificationDeepLink');
      const isSelfVerify =
        Boolean(data?.assigned_to_email && user?.email) &&
        String(data.assigned_to_email).trim().toLowerCase() === String(user.email).trim().toLowerCase();
      await triggerPushAlert({
        userIds: data?.assigned_to_id ? [data.assigned_to_id] : [],
        emails: data?.assigned_to_email ? [data.assigned_to_email] : [],
        names: data?.assigned_to_name ? [data.assigned_to_name] : [],
        excludeEmails: !isSelfVerify && user?.email ? [user.email] : [],
        tenantId,
        title: `🌟 Task Verified (${rating}★): ${data?.title || 'Task'}`,
        body: feedbackRemarks ? `${feedbackRemarks}` : 'Delegator ne aapka task approve kar diya hai.',
        url: buildNotificationUrl('/delegation', {
          tab: 'to_me',
          taskId,
          q: data?.task_code || ''
        }),
        tag: `delegation-verified-${taskId}`,
        data: { type: 'delegation_verified', taskId: String(taskId) }
      });
    } catch (_) {}

    // Non-blocking Official Email Stage Automation for Delegation Completed / Closed
    try {
      const recEmails = Array.from(new Set([data?.assigned_to_email, data?.delegated_by_email].filter(Boolean)));
      if (recEmails.length > 0) {
        const { triggerEmailAutomationForModule } = await import('@/app/actions/emailConfig');
        await triggerEmailAutomationForModule({
          moduleId: 'delegation',
          stageName: 'Task Completed / Closed',
          company: tenantId,
          entityId: data?.id || taskId,
          recipientEmails: recEmails,
          recipientName: data?.assigned_to_name || user?.name || 'Team Member',
          entityData: {
            task_title: data?.title || '',
            task_code: data?.task_code || String(taskId),
            stage: 'Task Completed / Closed',
            due_date: data?.due_date || '',
            delegated_by: data?.delegated_by_name || user?.name || '',
            remarks: feedbackRemarks || ''
          }
        });
      }
    } catch (_) {}

    return { success: true, data };
  } catch (err) {
    console.error('Error verifying task:', err.message);
    return { success: false, error: err.message };
  }
}

export async function reopenTask({
  taskId,
  remarks = '',
  newDeadline = null,
  user = {},
  tenantId = DEFAULT_TENANT_ID
}) {
  const actor = await requireAuthenticatedUser();
  tenantId = resolveScopedTenantId(actor, await resolveDbTenantUuid(tenantId));
  const adminClient = getAdminClient();
  try {
    const { data: existing, error: fetchErr } = await adminClient
      .from('delegation_tasks')
      .select('id, status')
      .eq('id', taskId)
      .eq('tenant_id', tenantId)
      .maybeSingle();

    if (fetchErr) throw fetchErr;
    if (!existing) {
      return { success: false, error: 'Task not found.' };
    }
    if (String(existing.status || '').toUpperCase() === 'CANCELLED') {
      return { success: false, error: 'Cancelled tasks cannot be reopened.' };
    }

    const updatePayload = {
      status: 'REOPENED',
      feedback_remarks: remarks,
      updated_at: new Date().toISOString()
    };

    if (newDeadline) {
      updatePayload.deadline = newDeadline;
    }

    const { data, error } = await adminClient
      .from('delegation_tasks')
      .update(updatePayload)
      .eq('id', taskId)
      .eq('tenant_id', tenantId)
      .select()
      .single();

    if (error) throw error;

    await logTaskActivity({
      taskId,
      actorName: user.name || 'Delegator',
      actorEmail: user.email || '',
      activityType: 'REOPENED',
      message: `Task reopened by delegator. Reason: "${remarks}". ${newDeadline ? `New Deadline: ${new Date(newDeadline).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' })} IST` : ''}`,
      metadata: { remarks, newDeadline },
      tenantId
    });

    try {
      await logAuditAction({
        action: 'Reopen Delegation Task',
        target: `Reopened delegation "${data?.title || taskId}". Reason: "${remarks}"`,
        userEmail: user?.email,
        userName: user?.name
      });
    } catch (_) {}

    try {
      const { triggerPushAlert } = await import('@/utils/fcmPushSender');
      const { buildNotificationUrl } = await import('@/utils/notificationDeepLink');
      const isSelfReopen =
        Boolean(data?.assigned_to_email && user?.email) &&
        String(data.assigned_to_email).trim().toLowerCase() === String(user.email).trim().toLowerCase();
      await triggerPushAlert({
        userIds: data?.assigned_to_id ? [data.assigned_to_id] : [],
        emails: data?.assigned_to_email ? [data.assigned_to_email] : [],
        names: data?.assigned_to_name ? [data.assigned_to_name] : [],
        excludeEmails: !isSelfReopen && user?.email ? [user.email] : [],
        tenantId,
        title: `🔄 Task Reopened: ${data?.title || 'Task'}`,
        body: remarks ? `Reason: ${remarks}` : 'Delegator ne task reopen kiya hai.',
        url: buildNotificationUrl('/delegation', {
          tab: 'to_me',
          taskId,
          q: data?.task_code || '',
          filter: 'pending'
        }),
        tag: `delegation-reopen-${taskId}`,
        data: { type: 'delegation_reopened', taskId: String(taskId) }
      });
    } catch (_) {}

    // Non-blocking Official Email Stage Automation for Delegation Reopened
    try {
      const recEmails = Array.from(new Set([data?.assigned_to_email, data?.delegated_by_email].filter(Boolean)));
      if (recEmails.length > 0) {
        const { triggerEmailAutomationForModule } = await import('@/app/actions/emailConfig');
        await triggerEmailAutomationForModule({
          moduleId: 'delegation',
          stageName: 'Task Sent Back / Reopened',
          company: tenantId,
          entityId: data?.id || taskId,
          recipientEmails: recEmails,
          recipientName: data?.assigned_to_name || user?.name || 'Team Member',
          entityData: {
            task_title: data?.title || '',
            task_code: data?.task_code || String(taskId),
            stage: 'Task Sent Back / Reopened',
            due_date: data?.due_date || '',
            delegated_by: data?.delegated_by_name || user?.name || '',
            remarks: remarks || ''
          }
        });
      }
    } catch (_) {}

    return { success: true, data };
  } catch (err) {
    console.error('Error reopening task:', err.message);
    return { success: false, error: err.message };
  }
}

export async function addTaskComment({
  taskId,
  comment,
  user = {},
  tenantId = DEFAULT_TENANT_ID
}) {
  const actor = await requireAuthenticatedUser();
  tenantId = resolveScopedTenantId(actor, tenantId);
  const adminClient = getAdminClient();
  try {
    const result = await logTaskActivity({
      taskId,
      actorName: user.name || 'User',
      actorEmail: user.email || '',
      activityType: 'COMMENT',
      message: comment,
      tenantId
    });

    try {
      const resolvedTenantId = await resolveDbTenantUuid(tenantId);
      const { data: taskRow } = await adminClient
        .from('delegation_tasks')
        .select('title, task_code, assigned_to_id, assigned_to_email, delegated_by_id, delegated_by_email')
        .eq('id', taskId)
        .eq('tenant_id', resolvedTenantId)
        .maybeSingle();
      if (taskRow) {
        const { triggerPushAlert } = await import('@/utils/fcmPushSender');
        const { buildNotificationUrl } = await import('@/utils/notificationDeepLink');
        const senderEmail = String(user?.email || '').trim().toLowerCase();
        const senderId = String(user?.id || '').trim();
        const isSenderAssignee = Boolean(
          (senderId && taskRow.assigned_to_id && senderId === String(taskRow.assigned_to_id))
          || (senderEmail && taskRow.assigned_to_email && senderEmail === String(taskRow.assigned_to_email).trim().toLowerCase())
        );
        const isSenderDelegator = Boolean(
          (senderId && taskRow.delegated_by_id && senderId === String(taskRow.delegated_by_id))
          || (senderEmail && taskRow.delegated_by_email && senderEmail === String(taskRow.delegated_by_email).trim().toLowerCase())
        );
        const excludeEmails = senderEmail ? [senderEmail] : [];
        const excludeUserIds = senderId ? [senderId] : [];
        const msgTitle = `💬 Task Comment: ${taskRow.title || 'Delegation'}`;
        const msgBody = `${user?.name || 'Team Member'}: ${String(comment || '').slice(0, 140)}`;

        if (!isSenderAssignee && (taskRow.assigned_to_id || taskRow.assigned_to_email)) {
          await triggerPushAlert({
            userIds: taskRow.assigned_to_id ? [taskRow.assigned_to_id] : [],
            emails: taskRow.assigned_to_email ? [taskRow.assigned_to_email] : [],
            excludeUserIds,
            excludeEmails,
            tenantId: resolvedTenantId,
            title: msgTitle,
            body: msgBody,
            url: buildNotificationUrl('/delegation', {
              tab: 'to_me',
              taskId,
              q: taskRow.task_code || '',
              openChat: '1'
            }),
            tag: `delegation-comment-${taskId}`,
            data: { type: 'delegation_comment', taskId: String(taskId), openChat: '1' }
          });
        }
        if (!isSenderDelegator && (taskRow.delegated_by_id || taskRow.delegated_by_email)) {
          await triggerPushAlert({
            userIds: taskRow.delegated_by_id ? [taskRow.delegated_by_id] : [],
            emails: taskRow.delegated_by_email ? [taskRow.delegated_by_email] : [],
            excludeUserIds,
            excludeEmails,
            tenantId: resolvedTenantId,
            title: msgTitle,
            body: msgBody,
            url: buildNotificationUrl('/delegation', {
              tab: 'by_me',
              taskId,
              q: taskRow.task_code || '',
              openChat: '1'
            }),
            tag: `delegation-comment-${taskId}`,
            data: { type: 'delegation_comment', taskId: String(taskId), openChat: '1' }
          });
        }
      }
    } catch (_) {}

    return { success: true, data: result };
  } catch (err) {
    console.error('Error adding task comment:', err.message);
    return { success: false, error: err.message };
  }
}

export async function getTaskActivities(taskId, tenantId = DEFAULT_TENANT_ID) {
  const actor = await requireAuthenticatedUser();
  tenantId = resolveScopedTenantId(actor, await resolveDbTenantUuid(tenantId));
  const adminClient = getAdminClient();
  try {
    const { data, error } = await adminClient
      .from('delegation_task_activities')
      .select('*')
      .eq('task_id', taskId)
      .eq('tenant_id', tenantId)
      .order('created_at', { ascending: true });

    if (error) throw error;
    return { success: true, data: data || [] };
  } catch (err) {
    console.warn('Error fetching task activities:', err.message);
    return { success: true, data: [] };
  }
}

async function logTaskActivity({
  taskId,
  actorName = 'User',
  actorEmail = '',
  activityType = 'COMMENT',
  message = '',
  metadata = {},
  tenantId = DEFAULT_TENANT_ID
}) {
  tenantId = await resolveDbTenantUuid(tenantId);
  const adminClient = getAdminClient();
  try {
    const payload = {
      id: crypto.randomUUID(),
      tenant_id: tenantId,
      task_id: taskId,
      actor_name: actorName,
      actor_email: (actorEmail || '').trim().toLowerCase(),
      activity_type: activityType,
      message,
      metadata,
      created_at: new Date().toISOString()
    };

    const { data, error } = await adminClient
      .from('delegation_task_activities')
      .insert([payload])
      .select()
      .single();

    if (error) throw error;
    return data;
  } catch (err) {
    console.warn('Failed to log delegation task activity:', err.message);
    return null;
  }
}

export async function getDelegationAnalytics(userEmail = '', tenantId = DEFAULT_TENANT_ID) {
  const actor = await requireAuthenticatedUser();
  tenantId = resolveScopedTenantId(actor, await resolveDbTenantUuid(tenantId));
  const adminClient = getAdminClient();
  const emailClean = (userEmail || '').trim().toLowerCase();

  try {
    const { data: allTasks, error } = await adminClient
      .from('delegation_tasks')
      .select('*')
      .eq('tenant_id', tenantId);

    if (error) throw error;
    const tasks = allTasks || [];

    const myAssigned = emailClean ? tasks.filter(t => (t.assigned_to_email || '').toLowerCase() === emailClean) : tasks;
    const myDelegated = emailClean ? tasks.filter(t => (t.delegated_by_email || '').toLowerCase() === emailClean) : tasks;

    const now = new Date();

    const stats = {
      assignedTotal: myAssigned.length,
      assignedPending: myAssigned.filter(t => t.status === 'PENDING').length,
      assignedInProgress: myAssigned.filter(t => t.status === 'IN_PROGRESS').length,
      assignedSubmitted: myAssigned.filter(t => t.status === 'SUBMITTED').length,
      assignedCompleted: myAssigned.filter(t => t.status === 'COMPLETED').length,
      assignedOverdue: myAssigned.filter(t => !['COMPLETED', 'CANCELLED', 'SUBMITTED'].includes(String(t.status || '').toUpperCase()) && t.deadline && new Date(t.deadline) < now).length,

      delegatedTotal: myDelegated.length,
      delegatedPendingReview: myDelegated.filter(t => t.status === 'SUBMITTED').length,
      delegatedCompleted: myDelegated.filter(t => t.status === 'COMPLETED').length,
      delegatedOverdue: myDelegated.filter(t => !['COMPLETED', 'CANCELLED', 'SUBMITTED'].includes(String(t.status || '').toUpperCase()) && t.deadline && new Date(t.deadline) < now).length,
    };

    return { success: true, stats };
  } catch (err) {
    console.warn('Error calculating delegation analytics:', err.message);
    return {
      success: true,
      stats: {
        assignedTotal: 0, assignedPending: 0, assignedInProgress: 0, assignedSubmitted: 0, assignedCompleted: 0, assignedOverdue: 0,
        delegatedTotal: 0, delegatedPendingReview: 0, delegatedCompleted: 0, delegatedOverdue: 0
      }
    };
  }
}

// ==========================================
// 5. TENANT CUSTOM CATEGORIES (AUTO-SYNC)
// ==========================================

function getDelegationCategoryStorageKey(tenantUuid) {
  return `delegation_custom_categories_${tenantUuid}`;
}

export async function getTenantCustomDelegationCategories(tenantId = DEFAULT_TENANT_ID) {
  const actor = await requireAuthenticatedUser();
  const resolvedTenant = resolveScopedTenantId(actor, await resolveDbTenantUuid(tenantId));
  const adminClient = getAdminClient();
  try {
    const { data, error } = await adminClient
      .from('system_settings')
      .select('value')
      .eq('key', getDelegationCategoryStorageKey(resolvedTenant))
      .maybeSingle();

    if (error) {
      console.warn('Could not load custom delegation categories:', error.message);
      return { success: true, categories: [] };
    }

    const categories = mergeCustomCategories(data?.value?.categories || []);
    return { success: true, categories };
  } catch (err) {
    console.warn('Error fetching custom delegation categories:', err.message);
    return { success: true, categories: [] };
  }
}

export async function addTenantCustomDelegationCategory(
  { categoryName = '', createdByName = '', createdByEmail = '' } = {},
  tenantId = DEFAULT_TENANT_ID
) {
  const actor = await requireAuthenticatedUser();
  tenantId = resolveScopedTenantId(actor, tenantId);
  const cleanName = normalizeCustomCategoryName(categoryName);
  if (!cleanName) {
    return { success: false, error: 'Category name cannot be empty.' };
  }

  const coreMatch = ALL_DELEGATION_CATEGORIES.find(c => c.toLowerCase() === cleanName.toLowerCase());
  const resolvedTenant = await resolveDbTenantUuid(tenantId);
  const adminClient = getAdminClient();
  const storageKey = getDelegationCategoryStorageKey(resolvedTenant);

  try {
    const { data: existingRow } = await adminClient
      .from('system_settings')
      .select('value')
      .eq('key', storageKey)
      .maybeSingle();

    const existingList = mergeCustomCategories(existingRow?.value?.categories || []);
    if (coreMatch) {
      return { success: true, category: coreMatch, categories: existingList, alreadyExists: true };
    }

    const customMatch = existingList.find(c => c.toLowerCase() === cleanName.toLowerCase());
    if (customMatch) {
      return { success: true, category: customMatch, categories: existingList, alreadyExists: true };
    }

    const updatedCategories = mergeCustomCategories([...existingList, cleanName]);
    const nowIso = new Date().toISOString();

    const { error: upsertErr } = await adminClient
      .from('system_settings')
      .upsert({
        key: storageKey,
        value: {
          tenant_id: resolvedTenant,
          categories: updatedCategories,
          updated_at: nowIso,
          last_added_by: createdByName || createdByEmail || 'Employee'
        },
        updated_at: nowIso
      }, { onConflict: 'key' });

    if (upsertErr) throw upsertErr;

    return { success: true, category: cleanName, categories: updatedCategories, alreadyExists: false };
  } catch (err) {
    console.warn('Error saving custom delegation category:', err.message);
    return { success: false, error: err.message };
  }
}

// ==========================================
// 6. TASK LIFECYCLE: EDIT, REASSIGN, CANCEL, REMIND & ATTACHMENTS
// ==========================================

export async function updateDelegationTaskDetails({
  taskId,
  updates = {},
  user = {},
  tenantId = DEFAULT_TENANT_ID
}) {
  const actor = await requireAuthenticatedUser();
  tenantId = resolveScopedTenantId(actor, await resolveDbTenantUuid(tenantId));
  const adminClient = getAdminClient();
  try {
    const { data: existing, error: fetchErr } = await adminClient
      .from('delegation_tasks')
      .select('*')
      .eq('id', taskId)
      .eq('tenant_id', tenantId)
      .maybeSingle();

    if (fetchErr) throw fetchErr;
    if (!existing) return { success: false, error: 'Task not found.' };
    if (['COMPLETED', 'CANCELLED'].includes(String(existing.status || '').toUpperCase())) {
      return { success: false, error: `Cannot edit a ${String(existing.status).toLowerCase()} task.` };
    }

    const cleanTitle = typeof updates.title === 'string' ? updates.title.trim() : existing.title;
    if (!cleanTitle) {
      return { success: false, error: 'Task title cannot be empty.' };
    }

    const nextPriority = updates.priority ? normalizeDelegationPriority(updates.priority) : existing.priority;
    const nextCategory = typeof updates.category === 'string' && updates.category.trim()
      ? updates.category.trim()
      : existing.category;
    const nextAssignedEmail = typeof updates.assigned_to_email === 'string' && updates.assigned_to_email.trim()
      ? updates.assigned_to_email.trim().toLowerCase()
      : (existing.assigned_to_email || '').trim().toLowerCase();
    const nextAssignedName = typeof updates.assigned_to_name === 'string' && updates.assigned_to_name.trim()
      ? updates.assigned_to_name.trim()
      : existing.assigned_to_name;
    const nextAssignedDept = typeof updates.assigned_to_department === 'string' && updates.assigned_to_department.trim()
      ? updates.assigned_to_department.trim()
      : (existing.assigned_to_department || 'General');
    const nextDeadline = updates.deadline || existing.deadline;
    const nextSubtasks = Array.isArray(updates.subtasks) ? updates.subtasks : existing.subtasks;
    const nextAttachments = Array.isArray(updates.attachments) ? updates.attachments : existing.attachments;

    const updatePayload = {
      title: cleanTitle,
      description: typeof updates.description === 'string' ? updates.description : existing.description,
      priority: nextPriority,
      category: nextCategory || DEFAULT_DELEGATION_CATEGORY,
      assigned_to_id: updates.assigned_to_id !== undefined ? (updates.assigned_to_id || null) : existing.assigned_to_id,
      assigned_to_name: nextAssignedName,
      assigned_to_email: nextAssignedEmail,
      assigned_to_department: nextAssignedDept,
      deadline: nextDeadline,
      subtasks: nextSubtasks,
      attachments: nextAttachments,
      updated_at: new Date().toISOString()
    };

    const { data, error } = await adminClient
      .from('delegation_tasks')
      .update(updatePayload)
      .eq('id', taskId)
      .eq('tenant_id', tenantId)
      .select()
      .single();

    if (error) {
      if (isDelegationPriorityConstraintError(error)) {
        throw new Error(
          'Priority P1-P5 database setup pending: Please apply migrations/63_delegation_priority_p1_p5_and_task_code_seq.sql in Supabase SQL Editor.'
        );
      }
      throw error;
    }

    if (nextCategory && !ALL_DELEGATION_CATEGORIES.some(c => c.toLowerCase() === nextCategory.toLowerCase())) {
      try {
        await addTenantCustomDelegationCategory({
          categoryName: nextCategory,
          createdByName: user?.name || existing.delegated_by_name,
          createdByEmail: user?.email || existing.delegated_by_email
        }, tenantId);
      } catch (_) {}
    }

    const oldAssigneeEmail = String(existing.assigned_to_email || '').trim().toLowerCase();
    const isReassigned = Boolean(nextAssignedEmail && nextAssignedEmail !== oldAssigneeEmail);
    const changedParts = [];
    if (cleanTitle !== existing.title) changedParts.push('title');
    if (nextPriority !== existing.priority) changedParts.push(`priority → ${getDelegationPriorityMeta(nextPriority).label}`);
    if (nextCategory !== existing.category) changedParts.push(`category → ${nextCategory}`);
    if (nextDeadline !== existing.deadline) {
      changedParts.push(`deadline → ${new Date(nextDeadline).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'short', timeStyle: 'short' })} IST`);
    }
    if (isReassigned) {
      changedParts.push(`reassigned to ${nextAssignedName}`);
    }

    await logTaskActivity({
      taskId,
      actorName: user?.name || 'Delegator',
      actorEmail: user?.email || '',
      activityType: isReassigned ? 'REASSIGNED' : 'UPDATED',
      message: changedParts.length > 0
        ? `Task updated (${changedParts.join(', ')}).`
        : 'Task details & checkpoints updated.',
      metadata: { isReassigned, previousAssignee: existing.assigned_to_email, nextAssignee: nextAssignedEmail },
      tenantId
    });

    try {
      await logAuditAction({
        action: isReassigned ? 'Reassign Delegation Task' : 'Edit Delegation Task',
        target: `${isReassigned ? 'Reassigned' : 'Updated'} delegation "${cleanTitle}" (${data?.task_code || ''})`,
        userEmail: user?.email,
        userName: user?.name
      });
    } catch (_) {}

    if (isReassigned && nextAssignedEmail) {
      try {
        const { triggerPushAlert } = await import('@/utils/fcmPushSender');
        const { buildNotificationUrl } = await import('@/utils/notificationDeepLink');
        const prioMeta = getDelegationPriorityMeta(nextPriority);
        await triggerPushAlert({
          userIds: updatePayload.assigned_to_id ? [updatePayload.assigned_to_id] : [],
          emails: [nextAssignedEmail],
          names: nextAssignedName ? [nextAssignedName] : [],
          excludeEmails: user?.email && String(user.email).trim().toLowerCase() !== nextAssignedEmail ? [user.email] : [],
          tenantId,
          title: `🔁 Task Reassigned (${data?.task_code || ''}): ${cleanTitle}`,
          body: `By ${user?.name || existing.delegated_by_name} • ${prioMeta.icon} ${prioMeta.label}`,
          url: buildNotificationUrl('/delegation', {
            tab: 'to_me',
            taskId,
            q: data?.task_code || ''
          }),
          tag: `delegation-reassign-${taskId}`,
          data: { type: 'delegation_reassigned', taskId: String(taskId) }
        });
      } catch (_) {}
    }

    return { success: true, data };
  } catch (err) {
    console.error('Error updating delegation task details:', err.message);
    return { success: false, error: err.message };
  }
}

export async function cancelDelegationTask({
  taskId,
  reason = '',
  user = {},
  tenantId = DEFAULT_TENANT_ID
}) {
  const actor = await requireAuthenticatedUser();
  tenantId = resolveScopedTenantId(actor, await resolveDbTenantUuid(tenantId));
  const adminClient = getAdminClient();
  try {
    const { data: existing, error: fetchErr } = await adminClient
      .from('delegation_tasks')
      .select('*')
      .eq('id', taskId)
      .eq('tenant_id', tenantId)
      .maybeSingle();

    if (fetchErr) throw fetchErr;
    if (!existing) return { success: false, error: 'Task not found.' };
    if (['COMPLETED', 'CANCELLED'].includes(String(existing.status || '').toUpperCase())) {
      return { success: false, error: `Task is already ${String(existing.status).toLowerCase()}.` };
    }

    const cleanReason = String(reason || '').trim() || 'Cancelled by delegator';
    const { data, error } = await adminClient
      .from('delegation_tasks')
      .update({
        status: 'CANCELLED',
        feedback_remarks: cleanReason,
        updated_at: new Date().toISOString()
      })
      .eq('id', taskId)
      .eq('tenant_id', tenantId)
      .select()
      .single();

    if (error) throw error;

    await logTaskActivity({
      taskId,
      actorName: user?.name || 'Delegator',
      actorEmail: user?.email || '',
      activityType: 'CANCELLED',
      message: `Task cancelled. Reason: "${cleanReason}"`,
      metadata: { reason: cleanReason },
      tenantId
    });

    try {
      await logAuditAction({
        action: 'Cancel Delegation Task',
        target: `Cancelled delegation "${data?.title || taskId}" (${data?.task_code || ''})`,
        userEmail: user?.email,
        userName: user?.name
      });
    } catch (_) {}

    try {
      if (data?.assigned_to_email) {
        const { triggerPushAlert } = await import('@/utils/fcmPushSender');
        const { buildNotificationUrl } = await import('@/utils/notificationDeepLink');
        const isSelf = user?.email && String(data.assigned_to_email).trim().toLowerCase() === String(user.email).trim().toLowerCase();
        await triggerPushAlert({
          userIds: data?.assigned_to_id ? [data.assigned_to_id] : [],
          emails: [data.assigned_to_email],
          names: data?.assigned_to_name ? [data.assigned_to_name] : [],
          excludeEmails: !isSelf && user?.email ? [user.email] : [],
          tenantId,
          title: `🚫 Task Cancelled (${data?.task_code || ''}): ${data?.title || 'Task'}`,
          body: cleanReason,
          url: buildNotificationUrl('/delegation', {
            tab: 'to_me',
            taskId,
            q: data?.task_code || ''
          }),
          tag: `delegation-cancel-${taskId}`,
          data: { type: 'delegation_cancelled', taskId: String(taskId) }
        });
      }
    } catch (_) {}

    return { success: true, data };
  } catch (err) {
    console.error('Error cancelling delegation task:', err.message);
    return { success: false, error: err.message };
  }
}

export async function sendDelegationReminder({
  taskId,
  customNote = '',
  user = {},
  tenantId = DEFAULT_TENANT_ID
}) {
  const actor = await requireAuthenticatedUser();
  tenantId = resolveScopedTenantId(actor, await resolveDbTenantUuid(tenantId));
  const adminClient = getAdminClient();
  try {
    const { data: taskRow, error: fetchErr } = await adminClient
      .from('delegation_tasks')
      .select('*')
      .eq('id', taskId)
      .eq('tenant_id', tenantId)
      .maybeSingle();

    if (fetchErr) throw fetchErr;
    if (!taskRow) return { success: false, error: 'Task not found.' };
    if (['COMPLETED', 'CANCELLED'].includes(String(taskRow.status || '').toUpperCase())) {
      return { success: false, error: 'Cannot send reminder for a closed task.' };
    }
    if (!taskRow.assigned_to_email) {
      return { success: false, error: 'No assignee email found on this task.' };
    }

    const istDue = taskRow.deadline
      ? new Date(taskRow.deadline).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'short', timeStyle: 'short' })
      : '';
    const noteClean = String(customNote || '').trim();

    await logTaskActivity({
      taskId,
      actorName: user?.name || 'Delegator',
      actorEmail: user?.email || '',
      activityType: 'REMINDER',
      message: noteClean ? `🔔 Reminder sent: "${noteClean}"` : `🔔 Reminder sent to ${taskRow.assigned_to_name || taskRow.assigned_to_email}.`,
      metadata: { customNote: noteClean },
      tenantId
    });

    try {
      const { triggerPushAlert } = await import('@/utils/fcmPushSender');
      const { buildNotificationUrl } = await import('@/utils/notificationDeepLink');
      const isSelf = user?.email && String(taskRow.assigned_to_email).trim().toLowerCase() === String(user.email).trim().toLowerCase();
      await triggerPushAlert({
        userIds: taskRow.assigned_to_id ? [taskRow.assigned_to_id] : [],
        emails: [taskRow.assigned_to_email],
        names: taskRow.assigned_to_name ? [taskRow.assigned_to_name] : [],
        excludeEmails: !isSelf && user?.email ? [user.email] : [],
        tenantId,
        title: `⏰ Task Reminder (${taskRow.task_code || ''}): ${taskRow.title}`,
        body: noteClean || `From ${user?.name || taskRow.delegated_by_name || 'Delegator'}${istDue ? ` • Due ${istDue} IST` : ''}`,
        url: buildNotificationUrl('/delegation', {
          tab: 'to_me',
          taskId,
          q: taskRow.task_code || ''
        }),
        tag: `delegation-reminder-${taskId}`,
        data: { type: 'delegation_reminder', taskId: String(taskId) }
      });
    } catch (_) {}

    return { success: true };
  } catch (err) {
    console.error('Error sending delegation reminder:', err.message);
    return { success: false, error: err.message };
  }
}

export async function uploadDelegationAttachment({
  fileName = 'file',
  contentType = 'application/octet-stream',
  base64Data = '',
  folder = 'proofs',
  tenantId = DEFAULT_TENANT_ID
}) {
  const actor = await requireAuthenticatedUser();
  const resolvedTenant = resolveScopedTenantId(actor, await resolveDbTenantUuid(tenantId));
  const adminClient = getAdminClient();
  const BUCKET = 'delegation_files';
  const MAX_BYTES = 8 * 1024 * 1024; // 8 MB safe limit

  try {
    const rawB64 = String(base64Data || '').replace(/^data:[^;]+;base64,/, '');
    if (!rawB64) {
      return { success: false, error: 'Empty file payload.' };
    }
    const buffer = Buffer.from(rawB64, 'base64');
    if (buffer.byteLength === 0) {
      return { success: false, error: 'Invalid empty file.' };
    }
    if (buffer.byteLength > MAX_BYTES) {
      return { success: false, error: 'File exceeds 8 MB upload limit.' };
    }

    const { data: buckets } = await adminClient.storage.listBuckets();
    if (!Array.isArray(buckets) || !buckets.some(b => b.name === BUCKET)) {
      await adminClient.storage.createBucket(BUCKET, {
        public: true,
        fileSizeLimit: MAX_BYTES
      }).catch(() => {});
    }

    const safeFolder = String(folder || 'proofs').replace(/[^a-z0-9_-]/gi, '') || 'proofs';
    const safeName = String(fileName || 'file').replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 80) || 'file';
    const storagePath = `${resolvedTenant}/${safeFolder}/${crypto.randomUUID()}_${safeName}`;

    const { error: uploadErr } = await adminClient.storage
      .from(BUCKET)
      .upload(storagePath, buffer, {
        contentType: contentType || 'application/octet-stream',
        upsert: false
      });

    if (uploadErr) throw uploadErr;

    const { data: urlData } = adminClient.storage.from(BUCKET).getPublicUrl(storagePath);
    return {
      success: true,
      url: urlData?.publicUrl || '',
      name: safeName,
      contentType: contentType || 'application/octet-stream',
      size: buffer.byteLength
    };
  } catch (err) {
    console.error('Error uploading delegation attachment:', err.message);
    return { success: false, error: err.message || 'Upload failed' };
  }
}
