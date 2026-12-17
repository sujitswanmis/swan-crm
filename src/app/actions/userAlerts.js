'use server';

import { createClient as createSupabaseClient } from '@supabase/supabase-js';
import { getEmployeeChecklistDashboard } from './checklist';
import { buildNotificationUrl } from '@/utils/notificationDeepLink';
import { requireAuthenticatedUser } from '@/lib/serverAuthGuard';

const DEFAULT_TENANT_ID = '00000000-0000-0000-0000-000000000001';
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const DEFAULT_RECRUITER_STAGE_TAT_HOURS = {
  S00: 24, S01: 48, S02: 24, S03: 48, S04: 24, S05: 48,
  S06: 24, S07: 24, S08: 24, S09: 48, S10: 48, S11: 24, S12: 720
};
const DEFAULT_ORDER_STAGE_TAT_HOURS = {
  S01: 4, S02: 8, S03: 24, S04: 24, S05: 24, S06: 24,
  S07: 48, S08: 24, S09: 12, S10: 24, S11: 12, S12: 72
};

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
  const actor = await requireAuthenticatedUser();
  const emailClean = (actor.isMaster || actor.isAdmin)
    ? (userEmail || actor.user.email || '').trim().toLowerCase()
    : (actor.user.email || '').trim().toLowerCase();
  const emptyResult = {
    success: true,
    delegationTasks: [],
    checklistSlots: [],
    recruiterAlerts: [],
    complaintAlerts: [],
    broadcastAlerts: [],
    taskPlannerAlerts: [],
    orderDeskAlerts: [],
    attendanceApprovals: [],
    orderPipelineAlerts: [],
    workflowSlaAlerts: [],
    complianceAlerts: [],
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
  let attendanceApprovals = [];
  let orderPipelineAlerts = [];
  let workflowSlaAlerts = [];
  let complianceAlerts = [];

  let currentUserId = null;
  let uRow = null;
  let resolvedRole = String(userRole || '').trim().toLowerCase();
  try {
    const { data: roleRow } = await adminClient
      .from('user_roles')
      .select('user_id, emp_name, emp_code, role, tenant_id, company, emp_department, department, module_access')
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

  // 3. Fetch recruiter alerts (S00-S01 positions SLA + S02-S12 candidates interviews, joining & stage TAT SLA)
  try {
    const todayIST = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
    const nowMs = Date.now();
    const terminalCandRegex = /\b(?:reject(?:ed)?|fail(?:ed)?|drop(?:ped)?|declin(?:ed|e)|withdrawn|no[\s-]*show|not joined|handover completed|confirmed \(good\)|resigned)\b/i;

    const [{ data: positions }, { data: candidates, error: candErr }] = await Promise.all([
      adminClient
        .from('recruitment_positions')
        .select('id, tenant_id, tenant_code, branch_code, title, department, status, recruiter_assigned, created_at, deadline_date')
        .in('status', ['S00', 'S01'])
        .limit(50),
      adminClient
        .from('recruitment_candidates')
        .select('id, tenant_id, tenant_code, candidate_code, name, phone, email, current_stage, candidate_status, interviewer_name, joining_date, actual_joining_date, joining_details, created_at, updated_at, position_id, recruitment_positions(title, recruiter_assigned)')
        .limit(100)
    ]);

    const matchesSameTenant = (row) => (
      row?.tenant_id
        ? String(row.tenant_id) === String(effectiveTenantId)
        : Boolean(effectiveTenantCode && String(row?.tenant_code || '').trim().toUpperCase() === effectiveTenantCode)
    );
    const matchesRecruiterPerson = (val) => {
      const clean = String(val || '').trim().toLowerCase();
      if (!clean) return false;
      return clean === emailClean
        || (empNameLower && clean === empNameLower)
        || (empNameStripped && (clean === empNameStripped || empNameStripped.startsWith(`${clean} `) || clean.includes(empNameStripped)));
    };

    const collectedRecruiter = [];

    // 3A. Position Stages S00 & S01 (Planned vs Actual SLA)
    for (const pos of positions || []) {
      if (!matchesSameTenant(pos)) continue;
      if (!isHrUser && !matchesRecruiterPerson(pos.recruiter_assigned)) continue;

      const stageCode = String(pos.status || 'S00').toUpperCase();
      const tatHours = DEFAULT_RECRUITER_STAGE_TAT_HOURS[stageCode] || 24;
      const anchorMs = pos.created_at ? new Date(pos.created_at).getTime() : 0;
      const explicitDeadlineMs = pos.deadline_date ? new Date(pos.deadline_date).getTime() : 0;
      const plannedMs = explicitDeadlineMs > 0 ? explicitDeadlineMs : (anchorMs ? anchorMs + tatHours * 3600000 : 0);
      if (!plannedMs) continue;

      const isDelayed = nowMs >= plannedMs;
      const warnWindowMs = Math.min(4 * 3600000, tatHours * 0.25 * 3600000);
      const isWarn = !isDelayed && (plannedMs - nowMs) <= warnWindowMs;
      if (!isDelayed && !isWarn) continue;

      collectedRecruiter.push({
        id: `pos_${pos.id}`,
        position_id: pos.id,
        candidate_code: `POS-${String(pos.id).substring(0, 8).toUpperCase()}`,
        name: pos.title || 'Open Position',
        position_title: `${pos.department || 'HR'} • ${stageCode}`,
        type: isDelayed ? 'sla_breached' : 'sla_warning',
        is_delayed: isDelayed,
        title: isDelayed
          ? `🔴 ${stageCode} SLA Delayed: ${pos.title || 'Position'}`
          : `⏳ ${stageCode} SLA Due Soon: ${pos.title || 'Position'}`,
        subtitle: `${pos.department || 'HR'} • Planned TAT ${tatHours}h`,
        scheduled_date: pos.deadline_date || pos.created_at,
        interviewer_name: pos.recruiter_assigned || 'Assigned Recruiter',
        current_stage: stageCode,
        url: buildNotificationUrl('/recruiter', {
          stage: stageCode,
          positionId: pos.id,
          q: pos.title || '',
          filter: isDelayed ? 'delayed' : 'pending'
        })
      });
    }

    // 3B. Candidate Stages S02-S12 (Interviews, Joining Due & Stage Planned vs Actual SLA)
    if (!candErr && Array.isArray(candidates)) {
      for (const c of candidates) {
        if (!matchesSameTenant(c)) continue;
        const statusStr = String(c.candidate_status || '').trim();
        if (terminalCandRegex.test(statusStr)) continue;

        if (!isHrUser) {
          const matchesMe = matchesRecruiterPerson(c.interviewer_name)
            || matchesRecruiterPerson(c.recruitment_positions?.recruiter_assigned);
          if (!matchesMe) continue;
        }

        const stageCode = String(c.current_stage || 'S02').toUpperCase();
        const stageNum = parseInt(stageCode.replace(/\D/g, ''), 10) || 2;
        const tatHours = DEFAULT_RECRUITER_STAGE_TAT_HOURS[stageCode] || 24;

        let interviewDateStr = '';
        if (c.joining_details) {
          try {
            const jd = typeof c.joining_details === 'string' ? JSON.parse(c.joining_details) : c.joining_details;
            interviewDateStr = jd?.interview_date ? String(jd.interview_date).substring(0, 10) : '';
          } catch {}
        }
        const joiningDateStr = c.joining_date ? String(c.joining_date).substring(0, 10) : '';
        const isInterviewToday = Boolean(interviewDateStr && interviewDateStr === todayIST);
        const isJoiningTodayOrDue = Boolean(joiningDateStr && joiningDateStr <= todayIST && !c.actual_joining_date && stageNum <= 9);

        const anchorIso = c.updated_at || c.created_at;
        const anchorMs = anchorIso ? new Date(anchorIso).getTime() : 0;
        const plannedMs = anchorMs ? anchorMs + tatHours * 3600000 : 0;
        const isStageDelayed = Boolean(plannedMs && nowMs >= plannedMs && stageNum < 12);
        const warnWindowMs = Math.min(4 * 3600000, tatHours * 0.25 * 3600000);
        const isStageWarn = Boolean(!isStageDelayed && plannedMs && (plannedMs - nowMs) <= warnWindowMs && stageNum < 12);

        if (!isInterviewToday && !isJoiningTodayOrDue && !isStageDelayed && !isStageWarn) continue;

        const alertType = isJoiningTodayOrDue
          ? 'joining'
          : isInterviewToday
            ? 'interview'
            : (isStageDelayed ? 'sla_breached' : 'sla_warning');

        collectedRecruiter.push({
          id: c.id,
          candidate_code: c.candidate_code || 'CAND',
          name: c.name || 'Candidate',
          phone: c.phone || '',
          position_title: c.recruitment_positions?.title || 'Open Position',
          type: alertType,
          is_delayed: isStageDelayed,
          title: isJoiningTodayOrDue
            ? `🎉 Joining Due (${stageCode}): ${c.name}`
            : isInterviewToday
              ? `👥 Interview Due (${stageCode}): ${c.name}`
              : isStageDelayed
                ? `🔴 ${stageCode} SLA Delayed: ${c.name}`
                : `⏳ ${stageCode} SLA Due Soon: ${c.name}`,
          subtitle: `${c.recruitment_positions?.title || 'Candidate'} • ${statusStr || stageCode} (TAT ${tatHours}h)`,
          scheduled_date: isJoiningTodayOrDue ? c.joining_date : (interviewDateStr || c.updated_at || c.created_at),
          interviewer_name: c.interviewer_name || c.recruitment_positions?.recruiter_assigned || 'Recruiter',
          current_stage: stageCode,
          url: buildNotificationUrl('/recruiter', {
            stage: stageCode,
            candidateId: c.id,
            q: c.candidate_code || c.name || c.phone || '',
            filter: isStageDelayed ? 'delayed' : 'pending'
          })
        });
      }
    }

    recruiterAlerts = collectedRecruiter.slice(0, 30);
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

  // 8. Fetch pending HOD / Admin Attendance Approvals (Leaves + Missing Punch Regularizations)
  try {
    const canHodApprovals = isTenantAdmin
      || resolvedRole.includes('hod')
      || resolvedRole.includes('manager')
      || resolvedRole.includes('hr')
      || uRow?.module_access?.attendance?.sub_items?.hod_approvals?.view === true;

    let subordinateEmails = null;
    if (!isTenantAdmin) {
      try {
        const { data: teamRows } = await adminClient
          .from('user_roles')
          .select('email, emp_name, primary_reporting_person, secondary_reporting_person, hod_person, module_access')
          .eq('tenant_id', effectiveTenantId);
        const matches = new Set();
        const isMgrValMatch = (val) => {
          const v = String(val || '').trim().toLowerCase();
          if (!v) return false;
          return v === emailClean
            || (empNameLower && v === empNameLower)
            || (empNameStripped && (v === empNameStripped || v.startsWith(`${empNameStripped} `) || empNameStripped.startsWith(`${v} `)));
        };
        for (const tr of teamRows || []) {
          const ma = tr.module_access || {};
          const mgrMatch = [
            tr.primary_reporting_person,
            tr.secondary_reporting_person,
            tr.hod_person,
            ma.primary_reporting_person,
            ma.reporting_manager_email,
            ma.primary_hod_email,
            ma.hod_email
          ].some(isMgrValMatch);
          if (mgrMatch && tr.email) {
            matches.add(String(tr.email).trim().toLowerCase());
          }
        }
        if (matches.size > 0) subordinateEmails = matches;
      } catch {}
    }

    if (canHodApprovals || subordinateEmails) {
      const [{ data: regRows }, { data: leaveRows }] = await Promise.all([
        adminClient
          .from('attendance_regularization_requests')
          .select('id, tenant_id, email, emp_name, attendance_date, request_type, reason_type, status, assigned_hod_email, assigned_hod_name, created_at')
          .eq('tenant_id', effectiveTenantId)
          .eq('status', 'PENDING')
          .order('created_at', { ascending: false })
          .limit(25),
        adminClient
          .from('employee_leaves')
          .select('id, tenant_id, email, emp_name, leave_type, from_date, to_date, total_days, reason, status, applied_at')
          .eq('tenant_id', effectiveTenantId)
          .eq('status', 'PENDING')
          .order('applied_at', { ascending: false })
          .limit(25)
      ]);

      const mergedApprovals = [];
      for (const r of regRows || []) {
        const rEmail = String(r.email || '').trim().toLowerCase();
        if (rEmail && rEmail === emailClean) continue;
        if (!isTenantAdmin) {
          const directHod = String(r.assigned_hod_email || '').trim().toLowerCase() === emailClean;
          const hodNameMatch = Boolean(empNameStripped && String(r.assigned_hod_name || '').trim().toLowerCase().includes(empNameStripped));
          const isSub = Boolean(subordinateEmails && rEmail && subordinateEmails.has(rEmail));
          if (!directHod && !hodNameMatch && !isSub) continue;
        }
        mergedApprovals.push({
          id: `reg_${r.id}`,
          request_id: r.id,
          type: 'regularization',
          emp_name: r.emp_name || r.email?.split('@')[0] || 'Employee',
          email: r.email || '',
          date_label: r.attendance_date || '',
          title: `⏱️ Missing Punch: ${r.emp_name || r.email?.split('@')[0] || 'Employee'}`,
          subtitle: `${r.request_type || 'Punch Correction'} • ${r.attendance_date || ''}${r.reason_type ? ` (${r.reason_type})` : ''}`,
          created_at: r.created_at,
          url: buildNotificationUrl('/attendance', {
            tab: 'approvals',
            filter: 'regularization',
            requestId: r.id,
            q: r.emp_name || r.email || ''
          })
        });
      }

      for (const lv of leaveRows || []) {
        const lvEmail = String(lv.email || '').trim().toLowerCase();
        if (lvEmail && lvEmail === emailClean) continue;
        if (!isTenantAdmin) {
          const isSub = Boolean(subordinateEmails && lvEmail && subordinateEmails.has(lvEmail));
          const hrLeaveRole = resolvedRole.includes('hr') || uRow?.module_access?.attendance?.sub_items?.hod_approvals?.view === true;
          if (!isSub && !hrLeaveRole) continue;
        }
        mergedApprovals.push({
          id: `leave_${lv.id}`,
          request_id: lv.id,
          type: 'leave',
          emp_name: lv.emp_name || lv.email?.split('@')[0] || 'Employee',
          email: lv.email || '',
          date_label: lv.from_date === lv.to_date ? lv.from_date : `${lv.from_date || ''} → ${lv.to_date || ''}`,
          title: `🏖️ Leave Request (${lv.leave_type || 'Leave'}): ${lv.emp_name || lv.email?.split('@')[0] || 'Employee'}`,
          subtitle: `${lv.total_days || 1} day(s) • ${lv.from_date || ''}${lv.to_date && lv.to_date !== lv.from_date ? ` to ${lv.to_date}` : ''}`,
          created_at: lv.applied_at,
          url: buildNotificationUrl('/attendance', {
            tab: 'approvals',
            filter: 'leave',
            requestId: lv.id,
            q: lv.emp_name || lv.email || ''
          })
        });
      }

      attendanceApprovals = mergedApprovals.slice(0, 25);
    }
  } catch (err) {
    console.warn('Error fetching attendance approvals alerts:', err.message);
  }

  // 9. Fetch Order Pipeline S01-S12 Stage SLA alerts (tenant & ops isolated)
  try {
    const canOrderPipeline = isTenantAdmin
      || isOpsUser
      || uRow?.module_access?.channel_ops?.sub_items?.order_pipeline?.view === true;
    if (canOrderPipeline) {
      const nowMs = Date.now();
      const { data: activeOrders } = await adminClient
        .from('sales_orders')
        .select('id, tenant_id, order_number, party_id, order_status, delivery_status, stage_history, created_at, updated_at')
        .eq('tenant_id', effectiveTenantId)
        .not('delivery_status', 'in', '("DELIVERED","S13","CANCELLED")')
        .not('order_status', 'in', '("CANCELLED","DELIVERED")')
        .limit(50);

      const collectedOrders = [];
      for (const ord of activeOrders || []) {
        const hist = Array.isArray(ord.stage_history) ? ord.stage_history : [];
        const latestHist = hist.length > 0 ? hist[hist.length - 1] : null;
        const rawStage = String(ord.delivery_status || latestHist?.stage_id || 'S01').toUpperCase();
        const stageMatch = rawStage.match(/^(S\d{2})/);
        const stageId = stageMatch ? stageMatch[1] : 'S01';
        if (stageId === 'S13') continue;

        const tatHours = DEFAULT_ORDER_STAGE_TAT_HOURS[stageId] || 24;
        const plannedTs = latestHist?.planned_timestamp ? new Date(latestHist.planned_timestamp).getTime() : 0;
        const anchorIso = latestHist?.executed_at || ord.updated_at || ord.created_at;
        const anchorMs = anchorIso ? new Date(anchorIso).getTime() : 0;
        const plannedMs = plannedTs > 0 ? plannedTs : (anchorMs ? anchorMs + tatHours * 3600000 : 0);
        if (!plannedMs) continue;

        const isBreached = nowMs >= plannedMs;
        const warnMs = Math.min(2 * 3600000, tatHours * 0.25 * 3600000);
        const isWarn = !isBreached && (plannedMs - nowMs) <= warnMs;
        if (!isBreached && !isWarn) continue;

        collectedOrders.push({
          id: ord.id,
          order_number: ord.order_number || 'ORDER',
          stage_id: stageId,
          is_breached: isBreached,
          sla_deadline: new Date(plannedMs).toISOString(),
          title: isBreached
            ? `🚨 Order ${stageId} SLA Breached: #${ord.order_number}`
            : `⏳ Order ${stageId} SLA Due Soon: #${ord.order_number}`,
          subtitle: `Stage ${stageId} • Planned TAT ${tatHours}h`,
          url: buildNotificationUrl('/channel_ops', {
            tab: 'order_pipeline',
            stage: stageId,
            orderNo: ord.order_number || '',
            q: ord.order_number || '',
            filter: isBreached ? 'sla_breached' : 'sla_due'
          })
        });
      }
      orderPipelineAlerts = collectedOrders.slice(0, 25);
    }
  } catch (err) {
    console.warn('Error fetching order pipeline SLA alerts:', err.message);
  }

  // 10. Fetch Custom Workflow Stage SLA alerts (workflow_instances + stage_instances)
  try {
    const nowMs = Date.now();
    const { data: instances } = await adminClient
      .from('workflow_instances')
      .select('id, tenant_id, instance_code, current_stage_id, instance_status, s00_context_json, started_at, stage_instances(*)')
      .eq('tenant_id', effectiveTenantId)
      .in('instance_status', ['ACTIVE', 'IN_PROGRESS', 'RUNNING'])
      .limit(40);

    const collectedWorkflows = [];
    for (const inst of instances || []) {
      const ctxJson = inst.s00_context_json || {};
      const snapshot = Array.isArray(ctxJson.workflow_snapshot) ? ctxJson.workflow_snapshot : [];
      const runs = Array.isArray(inst.stage_instances) ? inst.stage_instances : [];
      const currentStageId = inst.current_stage_id;
      const stageDef = snapshot.find((s) => s.id === currentStageId) || {};
      const stageRun = runs.find((r) => r.stage_id === currentStageId && r.status !== 'COMPLETED') || null;

      if (!isTenantAdmin) {
        const assigneeId = String(stageRun?.assigned_employee_id || stageDef?.assigned_employee_id || '').trim().toLowerCase();
        const startedBy = String(ctxJson.started_by || '').trim().toLowerCase();
        const isMine = Boolean(
          (currentUserId && assigneeId === String(currentUserId).toLowerCase()) ||
          assigneeId === emailClean ||
          (startedBy && (startedBy === emailClean || (currentUserId && startedBy === String(currentUserId).toLowerCase())))
        );
        if (!isMine) continue;
      }

      const tatHours = Number(stageRun?.planned_tat_hours || stageDef?.planned_tat_hours || 0);
      const explicitPlannedMs = stageRun?.planned_at
        ? new Date(stageRun.planned_at).getTime()
        : (stageRun?.planned_deadline ? new Date(stageRun.planned_deadline).getTime() : 0);
      const stageStartIso = stageRun?.started_at || stageRun?.created_at || inst.started_at;
      const stageStartMs = stageStartIso ? new Date(stageStartIso).getTime() : 0;
      const plannedMs = explicitPlannedMs > 0
        ? explicitPlannedMs
        : (tatHours > 0 && stageStartMs ? stageStartMs + tatHours * 3600000 : 0);
      if (!plannedMs) continue;

      const isBreached = nowMs >= plannedMs;
      const warnMs = Math.min(2 * 3600000, Math.max(1, tatHours) * 0.25 * 3600000);
      const isWarn = !isBreached && (plannedMs - nowMs) <= warnMs;
      if (!isBreached && !isWarn) continue;

      const stageLabel = stageDef?.stage_name || stageDef?.name || currentStageId || 'Stage';
      collectedWorkflows.push({
        id: inst.id,
        instance_code: inst.instance_code || ctxJson.reference_no || 'WF',
        workflow_name: ctxJson.workflow_name || stageLabel,
        stage_name: stageLabel,
        is_breached: isBreached,
        planned_end: new Date(plannedMs).toISOString(),
        title: isBreached
          ? `🚨 Workflow SLA Overdue: ${inst.instance_code || stageLabel}`
          : `⏳ Workflow SLA Due Soon: ${inst.instance_code || stageLabel}`,
        subtitle: `${stageLabel}${ctxJson.customer_name ? ` • ${ctxJson.customer_name}` : ''}`,
        url: buildNotificationUrl('/workplace', {
          tab: 'tracker',
          instanceId: inst.id,
          q: inst.instance_code || ctxJson.reference_no || '',
          filter: isBreached ? 'overdue' : 'pending'
        })
      });
    }
    workflowSlaAlerts = collectedWorkflows.slice(0, 20);
  } catch (err) {
    console.warn('Error fetching workflow SLA alerts:', err.message);
  }

  // 11. Compliance, Contracts & Asset Alerts (Assigned Ack Pending + Due/Expired Expiries)
  try {
    const modComp = uRow?.module_access?.compliance_assets;
    const isComplianceMgr = isTenantAdmin || modComp === true || modComp?.is_manager === true || modComp?.manage === true;
    const canSeeCompliance = key => {
      if (isTenantAdmin || modComp === true) return true;
      const grant = modComp?.sub_items?.[key] ?? modComp?.[key];
      if (key === 'monthly_billing' && grant === undefined) return canSeeCompliance('contracts_renewals');
      return modComp?.view === true && (grant === true || grant?.view === true);
    };
    const empCodeClean = String(uRow?.emp_code || '').trim().toUpperCase();
    const istTodayStr = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
    const istTodayMs = Date.parse(`${istTodayStr}T00:00:00+05:30`);
    const calcDaysLeft = (dateVal) => {
      const clean = String(dateVal || '').trim().slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(clean)) return null;
      const ms = Date.parse(`${clean}T00:00:00+05:30`);
      return Number.isFinite(ms) ? Math.round((ms - istTodayMs) / 86400000) : null;
    };

    const [{ data: compItems }, { data: compAssets }] = await Promise.all([
      adminClient
        .from('compliance_items')
        .select('id, title, category, record_kind, branch_name, expiry_date, snoozed_until, workflow_status, owner_user_id, owner_email, escalation_user_id, escalation_email')
        .eq('tenant_id', effectiveTenantId)
        .eq('is_archived', false)
        .neq('workflow_status', 'ARCHIVED')
        .not('expiry_date', 'is', null),
      adminClient
        .from('company_assets')
        .select('id, asset_tag, asset_name, asset_category, branch_name, status, assigned_user_id, assigned_email, assigned_emp_code, assigned_emp_name, purchase_cost, current_value, acknowledged_at, warranty_expiry, insurance_expiry, next_service_due')
        .eq('tenant_id', effectiveTenantId)
        .eq('is_archived', false),
    ]);

    const collectedComp = [];
    for (const a of compAssets || []) {
      const isMyAsset =
        (currentUserId && a.assigned_user_id && String(a.assigned_user_id) === String(currentUserId)) ||
        (empCodeClean && a.assigned_emp_code && String(a.assigned_emp_code).trim().toUpperCase() === empCodeClean) ||
        (emailClean && a.assigned_email && String(a.assigned_email).trim().toLowerCase() === emailClean);

      if (a.status === 'ASSIGNED' && !a.acknowledged_at && isMyAsset) {
        collectedComp.push({
          id: `asset_ack_${a.id}`,
          kind: 'asset_ack',
          is_overdue: true,
          days_left: 0,
          title: `Sign Asset Handover: ${a.asset_tag} (${a.asset_name})`,
          subtitle: `${a.asset_category || 'Company Asset'} • ${a.branch_name || 'Head Office'} • Ack Pending`,
          badge: 'Ack Pending',
          url: buildNotificationUrl('/compliance-assets/asset_custody', { sub: 'my_assets', signAsset: a.asset_tag }),
        });
      }

      if (isComplianceMgr && canSeeCompliance('assets_register') && !['RETIRED', 'LOST', 'DEREGISTERED', 'INACTIVE'].includes(a.status)) {
        const assetDates = [
          { key: 'warranty_expiry', label: 'Warranty' },
          { key: 'insurance_expiry', label: 'Insurance' },
          { key: 'next_service_due', label: 'Service/AMC' },
        ];
        for (const df of assetDates) {
          const dl = calcDaysLeft(a[df.key]);
          if (dl === null || dl > 15) continue;
          collectedComp.push({
            id: `asset_exp_${a.id}_${df.key}`,
            kind: 'asset_expiry',
            is_overdue: dl < 0,
            days_left: dl,
            title: `${a.asset_tag} (${a.asset_name}) ${df.label}`,
            subtitle: `${a.branch_name || 'Head Office'} • ${dl < 0 ? `Overdue ${Math.abs(dl)}d` : dl === 0 ? 'Due Today' : `Due in ${dl}d`} (${a[df.key]})`,
            badge: dl < 0 ? `Overdue ${Math.abs(dl)}d` : dl === 0 ? 'Due Today' : `${dl}d left`,
            url: buildNotificationUrl('/compliance-assets/alerts_calendar'),
          });
        }
      }
    }

    // Exit Clearance Asset Recovery Alerts for Resigned / Terminated / Inactive Staff
    try {
      const assignedCompAssets = (compAssets || []).filter((a) => a.status === 'ASSIGNED');
      if (assignedCompAssets.length > 0 && (isComplianceMgr || canSeeCompliance('asset_custody'))) {
        const { data: tenantUsers } = await adminClient
          .from('user_roles')
          .select('user_id, email, emp_official_mail_id, emp_name, emp_code, emp_status, is_approved, tenant_id, module_access');
        const inactiveUid = new Map();
        const inactiveCode = new Map();
        const inactiveEmail = new Map();
        for (const tu of tenantUsers || []) {
          const uTenant = String(tu.tenant_id || tu.module_access?._tenantId || '').trim();
          if (uTenant && uTenant !== String(effectiveTenantId)) continue;
          const rawSt = String(tu.emp_status || tu.module_access?.emp_status || 'Active').trim();
          const stLower = rawSt.toLowerCase();
          const isExitStaff = tu.is_approved === false || ['inactive', 'in_active', 'terminated', 'resigned', 'hold', 'suspended', 'trash', 'deleted'].includes(stLower);
          if (!isExitStaff) continue;
          const info = {
            name: tu.emp_name || tu.emp_code || tu.email || 'Inactive Staff',
            code: String(tu.emp_code || '').trim(),
            status: tu.is_approved === false && stLower === 'active' ? 'Unapproved' : rawSt,
          };
          if (tu.user_id) inactiveUid.set(String(tu.user_id), info);
          if (info.code) inactiveCode.set(info.code.toUpperCase(), info);
          const em1 = String(tu.email || '').trim().toLowerCase();
          const em2 = String(tu.emp_official_mail_id || '').trim().toLowerCase();
          if (em1) inactiveEmail.set(em1, info);
          if (em2) inactiveEmail.set(em2, info);
        }
        const recoveryGroups = new Map();
        for (const a of assignedCompAssets) {
          const match =
            (a.assigned_user_id && inactiveUid.get(String(a.assigned_user_id))) ||
            (a.assigned_emp_code && inactiveCode.get(String(a.assigned_emp_code).trim().toUpperCase())) ||
            (a.assigned_email && inactiveEmail.get(String(a.assigned_email).trim().toLowerCase()));
          if (!match) continue;
          const gKey = match.code ? `c:${match.code}` : `n:${match.name}`;
          if (!recoveryGroups.has(gKey)) recoveryGroups.set(gKey, { info: match, tags: [], totalVal: 0 });
          const g = recoveryGroups.get(gKey);
          g.tags.push(a.asset_tag);
          g.totalVal += Number(a.current_value ?? a.purchase_cost ?? 0);
        }
        for (const [gKey, grp] of recoveryGroups.entries()) {
          collectedComp.push({
            id: `exit_clear_${gKey}`,
            kind: 'exit_clearance',
            is_overdue: true,
            days_left: -1,
            title: `Exit Clearance Due: ${grp.info.name} (${grp.info.status})`,
            subtitle: `${grp.tags.length} asset(s) pending recovery (${grp.tags.slice(0, 3).join(', ')}${grp.tags.length > 3 ? '…' : ''}) • ₹${grp.totalVal.toLocaleString('en-IN')}`,
            badge: 'Recovery Due',
            url: buildNotificationUrl('/compliance-assets/asset_custody', { exitFilter: '1' }),
          });
        }
      }
    } catch {}

    for (const it of compItems || []) {
      const snoozeLeft = it.snoozed_until ? calcDaysLeft(it.snoozed_until) : null;
      if (snoozeLeft !== null && snoozeLeft > 0) continue;
      const isAssignedUser =
        (currentUserId && (it.owner_user_id === currentUserId || it.escalation_user_id === currentUserId)) ||
        (emailClean && (String(it.owner_email || '').toLowerCase() === emailClean || String(it.escalation_email || '').toLowerCase() === emailClean));
      const section = ['LICENSE', 'VEHICLE_DOC'].includes(it.record_kind) ? 'compliance_vault' : 'contracts_renewals';
      if (!canSeeCompliance(section) || (!isComplianceMgr && !isAssignedUser)) continue;

      const dl = calcDaysLeft(it.expiry_date);
      if (dl === null || dl > 30) continue;
      collectedComp.push({
        id: `comp_exp_${it.id}`,
        kind: 'compliance_expiry',
        is_overdue: dl < 0,
        days_left: dl,
        title: `${it.title}`,
        subtitle: `${it.category || it.record_kind} • ${it.branch_name || 'Head Office'} • ${dl < 0 ? `Expired ${Math.abs(dl)}d ago` : dl === 0 ? 'Expires Today' : `Due in ${dl}d`} (${it.expiry_date})`,
        badge: dl < 0 ? `Expired ${Math.abs(dl)}d` : dl === 0 ? 'Expires Today' : `${dl}d left`,
        url: buildNotificationUrl('/compliance-assets/alerts_calendar'),
      });
    }

    // Monthly Telecom & Utility Outstanding/Overdue Bill Alerts
    try {
      const { data: unpaidBills } = await adminClient
        .from('compliance_monthly_invoices')
        .select('id, invoice_id, billable_id, due_date, outstanding_amount, status')
        .eq('tenant_id', effectiveTenantId)
        .eq('is_archived', false)
        .in('status', ['OUTSTANDING', 'PARTIAL', 'OVERDUE'])
        .gt('outstanding_amount', 0)
        .not('due_date', 'is', null);

      if (isComplianceMgr && canSeeCompliance('monthly_billing')) {
        for (const inv of unpaidBills || []) {
          const dl = calcDaysLeft(inv.due_date);
          if (dl === null || dl > 7) continue;
          collectedComp.push({
            id: `bill_due_${inv.id}`,
            kind: 'monthly_bill',
            is_overdue: dl < 0,
            days_left: dl,
            title: `Pay Monthly Bill: ${inv.invoice_id}`,
            subtitle: `Billable ID ${inv.billable_id} • ₹${Number(inv.outstanding_amount || 0).toLocaleString('en-IN')} • ${dl < 0 ? `Overdue ${Math.abs(dl)}d` : dl === 0 ? 'Due Today' : `Due in ${dl}d`} (${inv.due_date})`,
            badge: dl < 0 ? `Overdue ${Math.abs(dl)}d` : dl === 0 ? 'Due Today' : `${dl}d left`,
            url: buildNotificationUrl('/compliance-assets/monthly_billing'),
          });
        }
      }
    } catch {}

    collectedComp.sort((x, y) => {
      if (x.is_overdue !== y.is_overdue) return x.is_overdue ? -1 : 1;
      return (x.days_left ?? 999) - (y.days_left ?? 999);
    });
    complianceAlerts = collectedComp.slice(0, 25);
  } catch (err) {
    // Graceful no-op if compliance tables not yet provisioned
    if (!/relation|table/i.test(String(err?.message || ''))) {
      console.warn('Error fetching compliance alerts:', err?.message || err);
    }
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
    attendanceApprovals,
    orderPipelineAlerts,
    workflowSlaAlerts,
    complianceAlerts,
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
  status = '',
  assignedTo = '',
  assignedBy = ''
} = {}) {
  try {
    const actor = await requireAuthenticatedUser();
    const cleanTarget = String(assignedTo || '').trim();
    if (!cleanTarget) return { success: true, sent: 0, reason: 'Unassigned lead' };
    let resolvedTenantId = actor.isMaster ? String(tenantId || '').trim() : actor.tenantId;
    let resolvedCompany = '';
    let resolvedStatus = String(status || '').trim();
    if ((!resolvedTenantId || !resolvedStatus) && leadId) {
      try {
        const adminClient = getAdminClient();
        const { data: leadRow } = await adminClient
          .from('leads')
          .select('tenant_id, our_company, status')
          .eq('id', leadId)
          .maybeSingle();
        if (!resolvedTenantId) resolvedTenantId = String(leadRow?.tenant_id || '').trim();
        resolvedCompany = String(leadRow?.our_company || '').trim();
        if (!resolvedStatus) resolvedStatus = String(leadRow?.status || '').trim();
      } catch {}
    }
    const { triggerPushAlert } = await import('@/utils/fcmPushSender');
    const { buildNotificationUrl, mapLeadStatusToStageCode } = await import('@/utils/notificationDeepLink');
    const leadTitle = String(company || name || leadRefId || 'Lead').trim();
    const stageCode = mapLeadStatusToStageCode(resolvedStatus);
    return await triggerPushAlert({
      userIds: [cleanTarget],
      tenantId: resolvedTenantId || null,
      company: resolvedCompany || null,
      title: `🎯 New Lead Assigned (${stageCode}): ${leadTitle}`,
      body: `${assignedBy ? `By ${assignedBy} • ` : ''}${phone ? `📞 ${phone}` : 'Tap to view lead details'}`,
      url: buildNotificationUrl('/leads', {
        stage: stageCode,
        leadId: leadId || '',
        q: leadRefId || phone || company || name || '',
        filter: 'followup'
      }),
      tag: `lead-assign-${leadId || Date.now()}`,
      data: {
        type: 'lead_assigned',
        leadId: String(leadId || ''),
        leadRefId: String(leadRefId || ''),
        stage: stageCode
      }
    });
  } catch (err) {
    console.warn('[userAlerts] notifyAssignedLead warning:', err?.message || err);
    return { success: false, sent: 0 };
  }
}
