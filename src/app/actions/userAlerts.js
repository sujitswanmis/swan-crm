'use server';

import { createClient as createSupabaseClient } from '@supabase/supabase-js';
import { getEmployeeChecklistDashboard } from './checklist';

const DEFAULT_TENANT_ID = '00000000-0000-0000-0000-000000000001';
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const getAdminClient = () => {
  return createSupabaseClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY
  );
};

/**
 * Lightweight, non-blocking fetcher for active user alerts:
 * 1. Active delegation tasks assigned to current user
 * 2. Today's unsubmitted / due checklist slots for current user
 * 3. Today's recruiter interviews & joining due candidates
 * 4. Active complaints tickets (SLA breached / assigned)
 * 5. Recent active broadcast notices
 */
export async function getUserPendingAlerts({
  userEmail = '',
  tenantId = '',
  userRole = '',
  userDepartment = ''
} = {}) {
  const emailClean = (userEmail || '').trim().toLowerCase();
  const emptyResult = {
    success: true,
    delegationTasks: [],
    checklistSlots: [],
    recruiterAlerts: [],
    complaintAlerts: [],
    broadcastAlerts: [],
    taskPlannerAlerts: [],
    orderDeskAlerts: [],
    checkedAt: new Date().toISOString()
  };
  if (!emailClean) {
    return emptyResult;
  }

  const adminClient = getAdminClient();
  let delegationTasks = [];
  let checklistSlots = [];
  let recruiterAlerts = [];
  let complaintAlerts = [];
  let broadcastAlerts = [];
  let taskPlannerAlerts = [];
  let orderDeskAlerts = [];

  let currentUserId = null;
  let uRow = null;
  let resolvedRole = String(userRole || '').trim().toLowerCase();
  try {
    const { data: roleRow } = await adminClient
      .from('user_roles')
      .select('user_id, emp_name, role, tenant_id, company, emp_department, department, module_access')
      .ilike('email', emailClean)
      .maybeSingle();
    uRow = roleRow || null;
    if (uRow?.user_id) currentUserId = uRow.user_id;
    if (uRow?.role) resolvedRole = String(uRow.role).trim().toLowerCase();
  } catch {}

  const passedTenantId = String(tenantId || '').trim();
  const userOwnTenantId = String(uRow?.tenant_id || uRow?.module_access?._tenantId || '').trim();
  const effectiveTenantId = UUID_REGEX.test(userOwnTenantId)
    ? userOwnTenantId
    : (UUID_REGEX.test(passedTenantId) ? passedTenantId : '');

  if (!effectiveTenantId) {
    return emptyResult;
  }

  let effectiveTenantCode = '';
  try {
    const { data: tenantRow } = await adminClient
      .from('tenants')
      .select('id, tenant_code, name')
      .eq('id', effectiveTenantId)
      .maybeSingle();
    effectiveTenantCode = String(tenantRow?.tenant_code || '').trim().toUpperCase();
  } catch {}

  const isTenantAdmin = Boolean(
    uRow?.module_access?.is_master_admin === true
    || ['admin', 'masteradmin', 'owner'].some((r) => resolvedRole.includes(r))
  );
  const empDeptLower = String(uRow?.emp_department || uRow?.department || userDepartment || '').trim().toLowerCase();
  const empNameLower = String(uRow?.emp_name || '').trim().toLowerCase();
  const empNameStripped = empNameLower.replace(/\s*-\s*\d+$/, '').trim();
  const isHrUser = isTenantAdmin
    || resolvedRole.includes('hr')
    || resolvedRole.includes('recruit')
    || empDeptLower.includes('hr');
  const isOpsUser = isTenantAdmin
    || resolvedRole.includes('operat')
    || resolvedRole.includes('dispatch');

  // 1. Fetch active delegation tasks
  try {
    const { data: tasks, error: taskErr } = await adminClient
      .from('delegation_tasks')
      .select('id, task_code, title, description, priority, category, delegated_by_name, delegated_by_email, deadline, status, created_at, updated_at')
      .eq('tenant_id', effectiveTenantId)
      .ilike('assigned_to_email', emailClean)
      .in('status', ['PENDING', 'IN_PROGRESS', 'REOPENED'])
      .order('created_at', { ascending: false })
      .limit(20);

    if (!taskErr && Array.isArray(tasks)) {
      const now = new Date();
      delegationTasks = tasks.map(t => {
        const isPastDeadline = t.deadline ? new Date(t.deadline) < now : false;
        return {
          id: t.id,
          task_code: t.task_code,
          title: t.title,
          description: t.description,
          priority: t.priority || 'MEDIUM',
          category: t.category || 'OPERATIONS',
          delegated_by_name: t.delegated_by_name || 'Delegator',
          delegated_by_email: t.delegated_by_email || '',
          deadline: t.deadline,
          status: t.status,
          created_at: t.created_at,
          updated_at: t.updated_at,
          is_overdue: isPastDeadline
        };
      });
    }
  } catch (err) {
    console.warn('Error fetching user delegation alerts:', err.message);
  }

  // 2. Fetch today's pending/due checklist slots
  try {
    const checkRes = await getEmployeeChecklistDashboard({
      employeeEmail: emailClean,
      frequency: 'ALL',
      targetDate: new Date(),
      tenantId: effectiveTenantId
    });

    if (checkRes.success && Array.isArray(checkRes.data)) {
      checklistSlots = checkRes.data
        .filter(item => {
          if (item.status === 'COMPLETED' || item.submission?.status === 'COMPLETED') return false;
          if (item.delayInfo?.isBeforeStart) return false;
          if (item.delayInfo?.isExpired) return false;
          if (item.delayInfo?.canExecute === false) return false;
          return true;
        })
        .map(item => ({
          templateId: item.template?.id,
          templateTitle: item.template?.title || 'Checklist',
          baseTitle: item.template?.base_title || item.template?.title,
          slotLabel: item.template?.slot_label || item.slotInfo?.label || 'Slot',
          slotId: item.template?.slot_id || item.slotInfo?.slot_id || 'S1',
          dueTime: item.template?.due_time || '18:00',
          bufferMinutes: item.template?.buffer_minutes || 20,
          periodKey: item.currentPeriodKey,
          status: item.status,
          isDelayed: item.delayInfo?.isDelayed || false,
          delayMinutes: item.delayInfo?.delayMinutes || 0,
          isExpired: item.delayInfo?.isExpired || false,
          isBeforeStart: item.delayInfo?.isBeforeStart || false,
          canExecute: item.delayInfo?.canExecute !== false,
          canSubmit: item.delayInfo?.canSubmit !== false
        }));
    }
  } catch (err) {
    console.warn('Error fetching user checklist alerts:', err.message);
  }

  // 3. Fetch recruiter alerts (Scheduled interviews & Joining due today in IST, tenant & role isolated)
  try {
    const todayIST = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
    const { data: candidates, error: candErr } = await adminClient
      .from('recruitment_candidates')
      .select('id, tenant_id, tenant_code, company, candidate_code, name, phone, email, current_stage, candidate_status, interviewer_name, joining_date, joining_details, position_id, recruitment_positions(title)')
      .neq('current_stage', 'S09')
      .limit(60);

    if (!candErr && Array.isArray(candidates)) {
      recruiterAlerts = candidates
        .filter(c => {
          const sameTenant = c.tenant_id
            ? String(c.tenant_id) === String(effectiveTenantId)
            : Boolean(effectiveTenantCode && String(c.tenant_code || '').trim().toUpperCase() === effectiveTenantCode);
          if (!sameTenant) return false;

          if (!isHrUser) {
            const ivLower = String(c.interviewer_name || '').trim().toLowerCase();
            if (!ivLower) return false;
            const matchesMe = ivLower === emailClean
              || (empNameLower && ivLower === empNameLower)
              || (empNameStripped && (ivLower === empNameStripped || empNameStripped.startsWith(`${ivLower} `)));
            if (!matchesMe) return false;
          }

          let interviewDateStr = '';
          if (c.joining_details) {
            try {
              const jd = typeof c.joining_details === 'string' ? JSON.parse(c.joining_details) : c.joining_details;
              interviewDateStr = jd?.interview_date ? String(jd.interview_date).substring(0, 10) : '';
            } catch {}
          }
          const joiningDateStr = c.joining_date ? String(c.joining_date).substring(0, 10) : '';
          const isInterviewToday = Boolean(interviewDateStr && interviewDateStr === todayIST);
          const isJoiningTodayOrDue = Boolean(joiningDateStr && joiningDateStr <= todayIST && c.current_stage !== 'S09');
          return isInterviewToday || isJoiningTodayOrDue;
        })
        .map(c => {
          let interviewDateStr = '';
          if (c.joining_details) {
            try {
              const jd = typeof c.joining_details === 'string' ? JSON.parse(c.joining_details) : c.joining_details;
              interviewDateStr = jd?.interview_date ? String(jd.interview_date).substring(0, 10) : '';
            } catch {}
          }
          const joiningDateStr = c.joining_date ? String(c.joining_date).substring(0, 10) : '';
          const isJoining = Boolean(joiningDateStr && joiningDateStr <= todayIST && c.current_stage !== 'S09');
          return {
            id: c.id,
            candidate_code: c.candidate_code || 'CAND',
            name: c.name || 'Candidate',
            phone: c.phone || '',
            position_title: c.recruitment_positions?.title || 'Open Position',
            type: isJoining ? 'joining' : 'interview',
            title: isJoining ? `🎉 Joining Due: ${c.name}` : `👥 Interview Due: ${c.name}`,
            subtitle: `${c.recruitment_positions?.title || 'Candidate'} (${c.candidate_status || c.current_stage || 'Stage'})`,
            scheduled_date: isJoining ? c.joining_date : (interviewDateStr || c.joining_date),
            interviewer_name: c.interviewer_name || 'Assigned Interviewer',
            current_stage: c.current_stage
          };
        });
    }
  } catch (err) {
    console.warn('Error fetching recruiter alerts:', err.message);
  }

  // 4. Fetch complaint alerts (SLA breached / open assigned tickets, strictly tenant & employee scoped)
  try {
    const now = Date.now();
    const { data: tickets, error: ticketErr } = await adminClient
      .from('party_complaints')
      .select('id, ticket_number, category, ticket_status, stage_id, sla_deadline, sla_breached, assigned_department, assigned_employee_id, assigned_employee_name, party:party_master(firm_name, primary_mobile)')
      .eq('tenant_id', effectiveTenantId)
      .neq('ticket_status', 'RESOLVED_CLOSED')
      .neq('ticket_status', 'REJECTED')
      .neq('stage_id', 'C06')
      .order('created_at', { ascending: false })
      .limit(30);

    if (!ticketErr && Array.isArray(tickets)) {
      complaintAlerts = tickets
        .filter(t => {
          if (!isTenantAdmin) {
            const assignedUidMatch = Boolean(currentUserId && t.assigned_employee_id && String(t.assigned_employee_id) === String(currentUserId));
            const assignedNameLower = String(t.assigned_employee_name || '').trim().toLowerCase();
            const assignedNameMatch = Boolean(assignedNameLower && empNameStripped && assignedNameLower.includes(empNameStripped));
            const deptMatch = Boolean(empDeptLower && t.assigned_department && String(t.assigned_department).trim().toLowerCase() === empDeptLower);
            if (!assignedUidMatch && !assignedNameMatch && !deptMatch) return false;
          }
          const deadlineMs = t.sla_deadline ? new Date(t.sla_deadline).getTime() : null;
          const isBreached = Boolean(t.sla_breached || (deadlineMs && deadlineMs < now));
          return isBreached || t.stage_id === 'C01' || t.stage_id === 'C02';
        })
        .map(t => {
          const deadlineMs = t.sla_deadline ? new Date(t.sla_deadline).getTime() : null;
          const isBreached = Boolean(t.sla_breached || (deadlineMs && deadlineMs < now));
          return {
            id: t.id,
            ticket_number: t.ticket_number || 'TICKET',
            category: t.category || 'General',
            party_name: t.party?.firm_name || 'Customer',
            party_mobile: t.party?.primary_mobile || '',
            stage_id: t.stage_id || 'C01',
            is_breached: isBreached,
            sla_deadline: t.sla_deadline,
            title: isBreached ? `🚨 SLA Breached: #${t.ticket_number}` : `🛠️ Action Required: #${t.ticket_number}`,
            subtitle: `${t.party?.firm_name || 'Party'} - ${t.category || 'Complaint'}`
          };
        });
    }
  } catch (err) {
    console.warn('Error fetching complaint alerts:', err.message);
  }

  // 5. Fetch recent active broadcast notices (strictly tenant & audience isolated)
  try {
    const { data: broadcasts, error: broadErr } = await adminClient
      .from('crm_broadcasts')
      .select('id, title, message, notification_type, created_at, expires_at, created_by, audience, is_test, employee_filter')
      .order('created_at', { ascending: false })
      .limit(20);

    if (!broadErr && Array.isArray(broadcasts) && broadcasts.length > 0) {
      const creatorIds = [...new Set(broadcasts.map((b) => String(b.created_by || '').trim()).filter((id) => UUID_REGEX.test(id)))];
      const creatorTenantMap = new Map();
      if (creatorIds.length > 0) {
        const { data: creatorRows } = await adminClient
          .from('user_roles')
          .select('user_id, tenant_id, module_access')
          .in('user_id', creatorIds);
        for (const cr of creatorRows || []) {
          const cTid = String(cr.tenant_id || cr.module_access?._tenantId || '').trim();
          if (cr.user_id && cTid) creatorTenantMap.set(String(cr.user_id), cTid);
        }
      }

      const nowMs = Date.now();
      broadcastAlerts = broadcasts
        .filter(b => {
          if (b.audience?.broadcast_status === 'cancelled' || b.audience?.cancelled_at) return false;
          if (b.expires_at && new Date(b.expires_at).getTime() < nowMs) return false;
          if (b.is_test || b.audience?.is_test) {
            if (!currentUserId || String(b.created_by || '') !== String(currentUserId)) return false;
          }
          const ws = String(b.audience?.workspace || '').trim();
          if (ws) {
            if (ws !== String(effectiveTenantId)) return false;
          } else {
            const creatorTid = creatorTenantMap.get(String(b.created_by || '').trim());
            if (!creatorTid || creatorTid !== String(effectiveTenantId)) return false;
          }
          if (Array.isArray(b.employee_filter) && b.employee_filter.length > 0 && !isTenantAdmin) {
            const allowedIds = b.employee_filter.map(String);
            if (!currentUserId || !allowedIds.includes(String(currentUserId))) return false;
          }
          return true;
        })
        .slice(0, 10)
        .map(b => ({
          id: b.id,
          title: b.title,
          message: b.message,
          priority: 'medium',
          type: b.notification_type || 'broadcast',
          created_at: b.created_at
        }));
    }
  } catch (err) {
    console.warn('Error fetching broadcast notices:', err.message);
  }

  // 6. Fetch due/overdue Task Planner items
  try {
    const todayIST = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
    const { data: tpRows, error: tpErr } = await adminClient
      .from('task_planner_items')
      .select('id, title, description, planned_date, time_slot_start, time_slot_end, priority, status, employee_email, employee_name')
      .eq('tenant_id', effectiveTenantId)
      .ilike('employee_email', emailClean)
      .in('status', ['PLANNED', 'IN_PROGRESS', 'CARRIED_FORWARD'])
      .lte('planned_date', todayIST)
      .order('planned_date', { ascending: false })
      .limit(20);

    if (!tpErr && Array.isArray(tpRows)) {
      taskPlannerAlerts = tpRows.map((item) => ({
        id: item.id,
        title: item.title || 'Planner Task',
        description: item.description || '',
        planned_date: item.planned_date,
        time_slot_start: item.time_slot_start || '',
        time_slot_end: item.time_slot_end || '',
        priority: item.priority || 'IMPORTANT_NOT_URGENT',
        status: item.status || 'PLANNED',
        is_overdue: Boolean(item.planned_date && item.planned_date < todayIST)
      }));
    }
  } catch (err) {
    console.warn('Error fetching task planner alerts:', err.message);
  }

  // 7. Fetch today's due Order Desk calling schedules & callbacks
  try {
    const todayIST = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
    const [{ data: schedRows }, { data: todayCalls }] = await Promise.all([
      adminClient
        .from('party_order_schedules')
        .select('id, party_id, frequency_type, next_due_date, preferred_time_slot, assigned_caller_id, is_active')
        .eq('tenant_id', effectiveTenantId)
        .eq('is_active', true)
        .lte('next_due_date', todayIST)
        .order('next_due_date', { ascending: true })
        .limit(30),
      adminClient
        .from('party_order_followups')
        .select('party_id, call_status, rescheduled_time')
        .eq('tenant_id', effectiveTenantId)
        .gte('created_at', `${todayIST}T00:00:00+05:30`)
    ]);

    const completedPartiesToday = new Set();
    for (const c of todayCalls || []) {
      const st = String(c?.call_status || '').toUpperCase();
      if (c?.party_id && !['RESCHEDULED', 'UNREACHABLE'].includes(st)) {
        completedPartiesToday.add(c.party_id);
      }
    }

    const filteredScheds = (schedRows || []).filter((s) => {
      if (!s?.party_id || completedPartiesToday.has(s.party_id)) return false;
      if (s.assigned_caller_id) {
        if (currentUserId && String(s.assigned_caller_id) === String(currentUserId)) return true;
        return isTenantAdmin;
      }
      return isOpsUser;
    }).slice(0, 20);

    if (filteredScheds.length > 0) {
      const partyIds = [...new Set(filteredScheds.map((s) => s.party_id).filter(Boolean))];
      const partyMap = new Map();
      if (partyIds.length > 0) {
        const { data: parties } = await adminClient
          .from('party_master')
          .select('id, firm_name, primary_mobile')
          .eq('tenant_id', effectiveTenantId)
          .in('id', partyIds);
        for (const p of parties || []) {
          partyMap.set(p.id, p);
        }
      }
      orderDeskAlerts = filteredScheds.map((s) => {
        const party = partyMap.get(s.party_id);
        return {
          id: s.id,
          party_id: s.party_id,
          party_name: party?.firm_name || 'Channel Partner',
          party_mobile: party?.primary_mobile || '',
          frequency_type: s.frequency_type || 'MONTHLY',
          next_due_date: s.next_due_date,
          preferred_time_slot: s.preferred_time_slot || 'ANYTIME',
          is_overdue: Boolean(s.next_due_date && s.next_due_date < todayIST)
        };
      });
    }
  } catch (err) {
    console.warn('Error fetching order desk alerts:', err.message);
  }

  return {
    success: true,
    delegationTasks,
    checklistSlots,
    recruiterAlerts,
    complaintAlerts,
    broadcastAlerts,
    taskPlannerAlerts,
    orderDeskAlerts,
    checkedAt: new Date().toISOString()
  };
}

/**
 * Non-blocking push notification trigger for client-triggered single lead assignment/creation.
 */
export async function notifyAssignedLead({
  leadId = '',
  leadRefId = '',
  tenantId = '',
  company = '',
  name = '',
  phone = '',
  assignedTo = '',
  assignedBy = ''
} = {}) {
  try {
    const cleanTarget = String(assignedTo || '').trim();
    if (!cleanTarget) return { success: true, sent: 0, reason: 'Unassigned lead' };
    let resolvedTenantId = String(tenantId || '').trim();
    let resolvedCompany = '';
    if (!resolvedTenantId && leadId) {
      try {
        const adminClient = getAdminClient();
        const { data: leadRow } = await adminClient
          .from('leads')
          .select('tenant_id, our_company')
          .eq('id', leadId)
          .maybeSingle();
        resolvedTenantId = String(leadRow?.tenant_id || '').trim();
        resolvedCompany = String(leadRow?.our_company || '').trim();
      } catch {}
    }
    const { triggerPushAlert } = await import('@/utils/fcmPushSender');
    const leadTitle = String(company || name || leadRefId || 'Lead').trim();
    return await triggerPushAlert({
      userIds: [cleanTarget],
      tenantId: resolvedTenantId || null,
      company: resolvedCompany || null,
      title: `🎯 New Lead Assigned: ${leadTitle}`,
      body: `${assignedBy ? `By ${assignedBy} • ` : ''}${phone ? `📞 ${phone}` : 'Tap to view lead details'}`,
      url: '/leads',
      tag: `lead-assign-${leadId || Date.now()}`,
      data: {
        type: 'lead_assigned',
        leadId: String(leadId || ''),
        leadRefId: String(leadRefId || '')
      }
    });
  } catch (err) {
    console.warn('[userAlerts] notifyAssignedLead warning:', err?.message || err);
    return { success: false, sent: 0 };
  }
}
