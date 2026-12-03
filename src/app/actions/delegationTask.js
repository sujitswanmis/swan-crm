'use server';

import { createClient as createSupabaseClient } from '@supabase/supabase-js';
import crypto from 'crypto';
import { resolveDbTenantUuid } from './partyMaster';
import { logAuditAction } from './audit';

const DEFAULT_TENANT_ID = '00000000-0000-0000-0000-000000000001';

const getAdminClient = () => {
  return createSupabaseClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY
  );
};

// ==========================================
// 1. TASK CRUD & WORKFLOW ACTIONS
// ==========================================

export async function createDelegationTask(taskData, tenantId = DEFAULT_TENANT_ID) {
  tenantId = await resolveDbTenantUuid(tenantId);
  const adminClient = getAdminClient();
  try {
    const id = taskData.id || crypto.randomUUID();
    const taskCode = taskData.task_code || `TSK-${Math.floor(10000 + Math.random() * 90000)}`;

    const payload = {
      id,
      tenant_id: tenantId,
      task_code: taskCode,
      title: (taskData.title || '').trim(),
      description: taskData.description || '',
      priority: (taskData.priority || 'MEDIUM').toUpperCase(),
      category: taskData.category || 'OPERATIONS',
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

    const { data, error } = await adminClient
      .from('delegation_tasks')
      .insert([payload])
      .select()
      .single();

    if (error) throw error;

    // Log creation activity
    await logTaskActivity({
      taskId: id,
      actorName: taskData.delegated_by_name || 'Delegator',
      actorEmail: taskData.delegated_by_email || '',
      activityType: 'CREATED',
      message: `Task delegated to ${taskData.assigned_to_name} with deadline ${new Date(payload.deadline).toLocaleString('en-IN')}`,
      metadata: { priority: payload.priority, deadline: payload.deadline },
      tenantId
    });

    try {
      await logAuditAction({
        action: 'Create Delegation Task',
        target: `Delegated "${payload.title}" (${payload.task_code}) to ${payload.assigned_to_name} [Priority: ${payload.priority}]`,
        userEmail: payload.delegated_by_email,
        userName: payload.delegated_by_name
      });
    } catch (_) {}

    try {
      const { triggerPushAlert } = await import('@/utils/fcmPushSender');
      const istDue = payload.deadline
        ? new Date(payload.deadline).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'short', timeStyle: 'short' })
        : '';
      await triggerPushAlert({
        userIds: payload.assigned_to_id ? [payload.assigned_to_id] : [],
        emails: payload.assigned_to_email ? [payload.assigned_to_email] : [],
        excludeEmails: payload.delegated_by_email ? [payload.delegated_by_email] : [],
        title: `🎯 New Task Assigned: ${payload.title}`,
        body: `By ${payload.delegated_by_name} • Priority: ${payload.priority}${istDue ? ` • Due: ${istDue}` : ''}`,
        url: '/delegation',
        tag: `delegation-new-${id}`,
        data: { type: 'delegation_assigned', taskId: String(id), taskCode }
      });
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
  tenantId = null
} = {}) {
  const isAllTenants = String(tenantId || '').toUpperCase() === 'ALL';
  const resolvedTenantUuid = isAllTenants ? null : await resolveDbTenantUuid(tenantId || DEFAULT_TENANT_ID);
  const adminClient = getAdminClient();
  const emailClean = (userEmail || '').trim().toLowerCase();
  const teamEmailsClean = (teamMemberEmails || []).map(e => (e || '').trim().toLowerCase()).filter(Boolean);

  try {
    let query = adminClient
      .from('delegation_tasks')
      .select('*')
      .order('deadline', { ascending: true });

    if (!isAllTenants && resolvedTenantUuid) {
      query = query.eq('tenant_id', resolvedTenantUuid);
    }

    if (viewType === 'to_me' && emailClean) {
      query = query.ilike('assigned_to_email', emailClean);
    } else if (viewType === 'by_me' && emailClean) {
      query = query.ilike('delegated_by_email', emailClean);
    }

    if (status && status !== 'ALL') {
      query = query.eq('status', status.toUpperCase());
    }

    if (priority && priority !== 'ALL') {
      query = query.eq('priority', priority.toUpperCase());
    }

    const { data, error } = await query;
    if (error) throw error;

    let tasks = data || [];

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

    // Calculate overdue status dynamically
    const now = new Date();
    tasks = tasks.map(t => {
      const isPastDeadline = new Date(t.deadline) < now;
      const isClosed = ['COMPLETED', 'CANCELLED'].includes(t.status);
      const isOverdue = !isClosed && isPastDeadline;
      return {
        ...t,
        tenant_code: resolveTenantCode(t.tenant_id),
        is_overdue: isOverdue
      };
    });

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

    return { success: true, data: tasks };
  } catch (err) {
    console.warn('Error fetching delegation tasks from Supabase:', err.message);
    return { success: true, data: [] };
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
  tenantId = await resolveDbTenantUuid(tenantId);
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
      const upperStatus = status.toUpperCase();
      if (upperStatus === 'SUBMITTED') {
        await triggerPushAlert({
          userIds: data?.delegated_by_id ? [data.delegated_by_id] : [],
          emails: data?.delegated_by_email ? [data.delegated_by_email] : [],
          excludeEmails: user?.email ? [user.email] : [],
          title: `✅ Task Submitted for Review: ${data?.title || 'Task'}`,
          body: `${user?.name || data?.assigned_to_name || 'Assignee'} ne task submit kiya hai.`,
          url: '/delegation',
          tag: `delegation-submit-${taskId}`,
          data: { type: 'delegation_submitted', taskId: String(taskId) }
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
  tenantId = await resolveDbTenantUuid(tenantId);
  const adminClient = getAdminClient();
  try {
    const updatePayload = {
      status: 'COMPLETED',
      rating: parseInt(rating, 10) || 5,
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
      message: `Task approved and closed with ${rating}★ rating. Feedback: "${feedbackRemarks || 'Excellent work'}"`,
      metadata: { rating, feedbackRemarks },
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
  tenantId = await resolveDbTenantUuid(tenantId);
  const adminClient = getAdminClient();
  try {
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
      message: `Task reopened by delegator. Reason: "${remarks}". ${newDeadline ? `New Deadline: ${new Date(newDeadline).toLocaleString('en-IN')}` : ''}`,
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
      await triggerPushAlert({
        userIds: data?.assigned_to_id ? [data.assigned_to_id] : [],
        emails: data?.assigned_to_email ? [data.assigned_to_email] : [],
        excludeEmails: user?.email ? [user.email] : [],
        title: `🔄 Task Reopened: ${data?.title || 'Task'}`,
        body: remarks ? `Reason: ${remarks}` : 'Delegator ne task reopen kiya hai.',
        url: '/delegation',
        tag: `delegation-reopen-${taskId}`,
        data: { type: 'delegation_reopened', taskId: String(taskId) }
      });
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
        .select('title, assigned_to_id, assigned_to_email, delegated_by_id, delegated_by_email')
        .eq('id', taskId)
        .eq('tenant_id', resolvedTenantId)
        .maybeSingle();
      if (taskRow) {
        const { triggerPushAlert } = await import('@/utils/fcmPushSender');
        await triggerPushAlert({
          userIds: [taskRow.assigned_to_id, taskRow.delegated_by_id].filter(Boolean),
          emails: [taskRow.assigned_to_email, taskRow.delegated_by_email].filter(Boolean),
          excludeEmails: user?.email ? [user.email] : [],
          title: `💬 Task Comment: ${taskRow.title || 'Delegation'}`,
          body: `${user?.name || 'Team Member'}: ${String(comment || '').slice(0, 140)}`,
          url: '/delegation',
          tag: `delegation-comment-${taskId}`,
          data: { type: 'delegation_comment', taskId: String(taskId) }
        });
      }
    } catch (_) {}

    return { success: true, data: result };
  } catch (err) {
    console.error('Error adding task comment:', err.message);
    return { success: false, error: err.message };
  }
}

export async function getTaskActivities(taskId, tenantId = DEFAULT_TENANT_ID) {
  tenantId = await resolveDbTenantUuid(tenantId);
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
  tenantId = await resolveDbTenantUuid(tenantId);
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
      assignedOverdue: myAssigned.filter(t => !['COMPLETED', 'CANCELLED'].includes(t.status) && new Date(t.deadline) < now).length,

      delegatedTotal: myDelegated.length,
      delegatedPendingReview: myDelegated.filter(t => t.status === 'SUBMITTED').length,
      delegatedCompleted: myDelegated.filter(t => t.status === 'COMPLETED').length,
      delegatedOverdue: myDelegated.filter(t => !['COMPLETED', 'CANCELLED'].includes(t.status) && new Date(t.deadline) < now).length,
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
