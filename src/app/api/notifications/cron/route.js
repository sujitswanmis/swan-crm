import { NextResponse } from 'next/server';
import { createClient } from '@/utils/supabase/server';
import { getAdminClient } from '@/utils/supabase/adminClient';
import {
  sendFcmPushToUsers,
  claimNotificationEventKey
} from '@/utils/fcmPushSender';
import {
  getCurrentPeriodKey,
  calculateDelayStatus,
  generateDefaultDailySlots,
  parseTemplateDescription,
  getISTDateParts,
  isDateSunday
} from '@/utils/checklistUtils';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const INACTIVE_STATUSES = new Set(['resigned', 'inactive', 'trash', 'draft', 'deleted', 'terminated', 'hold', 'suspended']);

async function isAuthorizedRequest(request) {
  const cronSecret = String(process.env.CRON_SECRET || '').trim().replace(/^['"]|['"]$/g, '');
  const authHeader = request.headers.get('authorization') || '';
  if (cronSecret && authHeader === `Bearer ${cronSecret}`) {
    return true;
  }

  try {
    const session = await createClient();
    const { data: { user } } = await session.auth.getUser();
    if (!user) return false;
    const db = getAdminClient();
    const { data: role } = await db.from('user_roles').select('role,is_approved,module_access').eq('user_id', user.id).maybeSingle();
    if (!role || role.is_approved === false) return false;
    const r = String(role.role || '').trim().toLowerCase();
    return (
      String(user.email || '').toLowerCase() === 'supujacreations@gmail.com' ||
      role.module_access?.is_master_admin === true ||
      r.includes('admin') ||
      r === 'owner'
    );
  } catch {
    return false;
  }
}

function getISTClock() {
  const now = new Date();
  const { dateStr: todayIST } = getISTDateParts(now);
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Kolkata',
    hour: 'numeric',
    minute: 'numeric',
    hour12: false
  }).formatToParts(now);
  let hour = 0;
  let minute = 0;
  for (const p of parts) {
    if (p.type === 'hour') hour = parseInt(p.value, 10) || 0;
    if (p.type === 'minute') minute = parseInt(p.value, 10) || 0;
  }
  return { now, todayIST, nowMinutes: hour * 60 + minute };
}

function parseTimeToMinutes(timeStr, fallback) {
  if (!timeStr || typeof timeStr !== 'string') return fallback;
  try {
    const clean = timeStr.trim().toLowerCase();
    const isPM = clean.includes('pm');
    const isAM = clean.includes('am');
    const [hStr, mStr] = clean.replace(/[^\d:]/g, '').split(':');
    let h = parseInt(hStr, 10) || 0;
    const m = parseInt(mStr, 10) || 0;
    if (isPM && h < 12) h += 12;
    if (isAM && h === 12) h = 0;
    return h * 60 + m;
  } catch {
    return fallback;
  }
}

async function runNotificationCronSweep() {
  const admin = getAdminClient();
  if (!admin) {
    return { success: false, error: 'Admin client unavailable' };
  }

  const { now, todayIST, nowMinutes } = getISTClock();
  const stats = {
    todayIST,
    nowMinutes,
    attendanceSent: 0,
    checklistSent: 0,
    followUpSent: 0,
    complaintSlaSent: 0,
    recruiterSent: 0
  };

  // 1. Load active users and active push token owners once
  const [usersRes, tokensRes] = await Promise.all([
    admin.from('user_roles').select('user_id, email, emp_name, role, company, tenant_id, emp_status, module_access'),
    admin.from('user_push_tokens').select('user_id').eq('is_active', true)
  ]);

  const tokenOwnerIds = new Set((tokensRes.data || []).map((t) => String(t.user_id || '').trim()).filter(Boolean));
  const activeUsers = [];
  const byEmail = new Map();
  const byName = new Map();
  const byId = new Map();

  for (const u of usersRes.data || []) {
    if (!u?.user_id || !UUID_REGEX.test(u.user_id)) continue;
    const st = String(u.emp_status || u.module_access?.emp_status || 'active').trim().toLowerCase();
    if (INACTIVE_STATUSES.has(st)) continue;
    const email = String(u.email || '').trim().toLowerCase();
    const name = String(u.emp_name || '').trim().toLowerCase();
    activeUsers.push({ ...u, cleanEmail: email, cleanName: name });
    byId.set(u.user_id, u);
    if (email) byEmail.set(email, u);
    if (name) byName.set(name, u);
  }

  const resolveSingleUserId = (rawVal) => {
    if (!rawVal) return null;
    const s = String(rawVal).trim();
    if (UUID_REGEX.test(s) && byId.has(s)) return s;
    const lower = s.toLowerCase();
    if (lower.includes('@') && byEmail.has(lower)) return byEmail.get(lower).user_id;
    if (byName.has(lower)) return byName.get(lower).user_id;
    return null;
  };

  // 2. Attendance Shift Punch-In / Punch-Out Reminders (IST)
  try {
    const isSunday = isDateSunday(now);
    if (!isSunday && ((nowMinutes >= 520 && nowMinutes <= 615) || (nowMinutes >= 1065 && nowMinutes <= 1200))) {
      const [{ data: todayAtt }, { data: shiftPolicies }] = await Promise.all([
        admin.from('attendance_records').select('email, in_time, out_time').eq('attendance_date', todayIST),
        admin.from('attendance_shift_policies').select('tenant_id, shift_start_time, shift_end_time')
      ]);

      const attByEmail = new Map();
      for (const rec of todayAtt || []) {
        const em = String(rec.email || '').trim().toLowerCase();
        if (em) attByEmail.set(em, rec);
      }

      const defaultPolicy = (shiftPolicies || [])[0] || { shift_start_time: '09:00', shift_end_time: '18:00' };
      const policyMap = new Map();
      for (const p of shiftPolicies || []) {
        if (p?.tenant_id) policyMap.set(String(p.tenant_id), p);
      }

      const punchInTargets = [];
      const punchOutTargets = [];

      for (const u of activeUsers) {
        if (!tokenOwnerIds.has(u.user_id)) continue;
        const tId = u.tenant_id || u.module_access?._tenantId || '';
        const pol = policyMap.get(String(tId)) || defaultPolicy;
        const startMins = parseTimeToMinutes(pol?.shift_start_time || '09:00', 540);
        const endMins = parseTimeToMinutes(pol?.shift_end_time || '18:00', 1080);
        const rec = attByEmail.get(u.cleanEmail);

        if (nowMinutes >= startMins - 15 && nowMinutes <= startMins + 45 && !rec?.in_time) {
          const ok = await claimNotificationEventKey(`att_in:${todayIST}:${u.user_id}`, {
            module: 'attendance',
            userId: u.user_id,
            title: 'Shift Punch In Reminder'
          });
          if (ok) punchInTargets.push(u.user_id);
        }

        if (nowMinutes >= endMins && nowMinutes <= endMins + 90 && rec?.in_time && !rec?.out_time) {
          const ok = await claimNotificationEventKey(`att_out:${todayIST}:${u.user_id}`, {
            module: 'attendance',
            userId: u.user_id,
            title: 'Shift Punch Out Reminder'
          });
          if (ok) punchOutTargets.push(u.user_id);
        }
      }

      if (punchInTargets.length) {
        const r = await sendFcmPushToUsers(punchInTargets, {
          title: '⏰ Shift Punch In Reminder',
          body: 'Aapki shift shuru hone wali hai. Kripya samay par Punch In karein!',
          url: '/attendance',
          tag: `att-in-${todayIST}`,
          data: { type: 'attendance_punch_in_reminder' }
        });
        stats.attendanceSent += Number(r?.sent || 0);
      }
      if (punchOutTargets.length) {
        const r = await sendFcmPushToUsers(punchOutTargets, {
          title: '⏰ Shift Punch Out Reminder',
          body: 'Aapka shift samay pura ho chuka hai. Kripya Punch Out karna na bhoolein!',
          url: '/attendance',
          tag: `att-out-${todayIST}`,
          data: { type: 'attendance_punch_out_reminder' }
        });
        stats.attendanceSent += Number(r?.sent || 0);
      }
    }
  } catch (err) {
    console.warn('[notifications/cron] Attendance sweep warning:', err?.message);
  }

  // 3. Checklist Due Slots (DAILY Active & Executable Right Now)
  try {
    const [{ data: rawTemplates }, { data: subs }] = await Promise.all([
      admin.from('checklist_templates').select('*').eq('is_active', true).eq('frequency', 'DAILY'),
      admin.from('checklist_submissions').select('template_id, employee_email, period_key, status').like('period_key', `${todayIST}%`)
    ]);

    const completedMap = new Set();
    for (const s of subs || []) {
      if (s?.status === 'COMPLETED' && s.template_id && s.period_key && s.employee_email) {
        completedMap.add(`${s.template_id}::${s.period_key}::${String(s.employee_email).trim().toLowerCase()}`);
      }
    }

    const isSunday = isDateSunday(now);

    for (const tmpl of rawTemplates || []) {
      const { scheduleMeta } = parseTemplateDescription(tmpl.description);
      const includeSundays = tmpl.include_sundays !== undefined ? Boolean(tmpl.include_sundays) : (scheduleMeta.include_sundays !== false);
      if (isSunday && !includeSundays) continue;

      const repCount = tmpl.daily_repetition_count || scheduleMeta.daily_repetition_count || tmpl.schedule_config?.daily_repetition_count || 1;
      const dailySlots = (Array.isArray(tmpl.daily_slots) && tmpl.daily_slots.length > 0)
        ? tmpl.daily_slots
        : ((Array.isArray(scheduleMeta.daily_slots) && scheduleMeta.daily_slots.length > 0)
          ? scheduleMeta.daily_slots
          : generateDefaultDailySlots(repCount));
      const bufferMins = parseInt(tmpl.buffer_minutes || scheduleMeta.buffer_minutes || 20, 10) || 20;
      const allowDelayed = Boolean(tmpl.allow_delayed_submission ?? scheduleMeta.allow_delayed_submission ?? false);

      const slotsToCheck = (repCount > 1 || dailySlots.length > 1)
        ? dailySlots.map((slot, idx) => ({
            slotId: slot.slot_id || `S${idx + 1}`,
            label: slot.label || `Slot ${idx + 1}`,
            dueTime: slot.due_time || tmpl.due_time || '18:00',
            periodKey: getCurrentPeriodKey('DAILY', now, slot.slot_id)
          }))
        : [{
            slotId: 'MAIN',
            label: 'Daily',
            dueTime: tmpl.due_time || '18:00',
            periodKey: getCurrentPeriodKey('DAILY', now)
          }];

      for (const slot of slotsToCheck) {
        const delayInfo = calculateDelayStatus({
          frequency: 'DAILY',
          periodKey: slot.periodKey,
          dueTime: slot.dueTime,
          bufferMinutes: bufferMins,
          dayOfMonth: 1,
          submittedAt: null,
          isCompleted: false,
          allowDelayedSubmission: allowDelayed,
          now
        });

        if (delayInfo.isBeforeStart || delayInfo.isExpired || delayInfo.canExecute === false) continue;

        let targetUsers = [];
        if (tmpl.assigned_type === 'ALL') {
          targetUsers = activeUsers.filter((u) => !tmpl.tenant_id || !u.tenant_id || String(u.tenant_id) === String(tmpl.tenant_id));
        } else {
          const emails = String(tmpl.assigned_employee_email || '')
            .split(',')
            .map((e) => e.trim().toLowerCase())
            .filter(Boolean);
          targetUsers = emails.map((em) => byEmail.get(em)).filter(Boolean);
        }

        const pendingUserIds = [];
        for (const u of targetUsers) {
          if (!tokenOwnerIds.has(u.user_id)) continue;
          if (completedMap.has(`${tmpl.id}::${slot.periodKey}::${u.cleanEmail}`)) continue;
          const ok = await claimNotificationEventKey(`checklist:${tmpl.id}:${slot.periodKey}:${u.user_id}`, {
            module: 'checklist',
            userId: u.user_id,
            title: tmpl.title
          });
          if (ok) pendingUserIds.push(u.user_id);
        }

        if (pendingUserIds.length) {
          const r = await sendFcmPushToUsers(pendingUserIds, {
            title: `📋 Checklist Due: ${tmpl.title}`,
            body: `${slot.label} • Due by ${slot.dueTime} IST`,
            url: '/checklist',
            tag: `checklist-${tmpl.id}-${slot.periodKey}`,
            data: { type: 'checklist_due', templateId: String(tmpl.id), periodKey: slot.periodKey }
          });
          stats.checklistSent += Number(r?.sent || 0);
        }
      }
    }
  } catch (err) {
    console.warn('[notifications/cron] Checklist sweep warning:', err?.message);
  }

  // 4. Lead Follow-ups Due Today / Now (IST)
  try {
    const windowHorizonIso = new Date(now.getTime() + 20 * 60 * 1000).toISOString();
    const { data: dueLeads } = await admin
      .from('leads')
      .select('id, name, company, phone, assigned_to, follow_up_date, status, lead_ref_id')
      .not('follow_up_date', 'is', null)
      .lte('follow_up_date', windowHorizonIso)
      .order('follow_up_date', { ascending: false })
      .limit(120);

    for (const lead of dueLeads || []) {
      const st = String(lead.status || '').trim().toUpperCase();
      if (['CONVERTED', 'CLOSED', 'DROPPED', 'LOST', 'JUNK'].includes(st)) continue;
      if (!lead.follow_up_date) continue;

      const { dateStr: leadDateIST } = getISTDateParts(new Date(lead.follow_up_date));
      if (leadDateIST !== todayIST) continue;

      const targetUid = resolveSingleUserId(lead.assigned_to);
      if (!targetUid || !tokenOwnerIds.has(targetUid)) continue;

      const ok = await claimNotificationEventKey(`lead_fu:${lead.id}:${todayIST}`, {
        module: 'leads',
        userId: targetUid,
        title: lead.company || lead.name
      });
      if (!ok) continue;

      const dueTimeStr = new Date(lead.follow_up_date).toLocaleTimeString('en-IN', {
        timeZone: 'Asia/Kolkata',
        hour: '2-digit',
        minute: '2-digit'
      });
      const r = await sendFcmPushToUsers([targetUid], {
        title: `📞 Follow-up Due: ${lead.company || lead.name || 'Lead'}`,
        body: `Time: ${dueTimeStr} IST${lead.phone ? ` • ${lead.phone}` : ''}`,
        url: '/leads',
        tag: `lead-fu-${lead.id}`,
        data: { type: 'lead_followup_due', leadId: String(lead.id) }
      });
      stats.followUpSent += Number(r?.sent || 0);
    }
  } catch (err) {
    console.warn('[notifications/cron] Lead follow-up sweep warning:', err?.message);
  }

  // 5. Complaint SLA Breaches
  try {
    const nowIso = now.toISOString();
    const { data: tickets } = await admin
      .from('party_complaints')
      .select('id, ticket_number, category, sla_deadline, sla_breached, assigned_employee_id, assigned_employee_name, customer_name, stage_id, ticket_status')
      .neq('ticket_status', 'RESOLVED_CLOSED')
      .neq('ticket_status', 'REJECTED')
      .neq('stage_id', 'C06')
      .lte('sla_deadline', nowIso)
      .limit(40);

    for (const t of tickets || []) {
      const targetUid = resolveSingleUserId(t.assigned_employee_id || t.assigned_employee_name);
      if (!targetUid || !tokenOwnerIds.has(targetUid)) continue;
      const ok = await claimNotificationEventKey(`cmp_sla:${t.id}:${todayIST}`, {
        module: 'complaints',
        userId: targetUid,
        title: t.ticket_number
      });
      if (!ok) continue;

      const r = await sendFcmPushToUsers([targetUid], {
        title: `🚨 Complaint SLA Breached: #${t.ticket_number}`,
        body: `${t.customer_name || 'Customer'} • ${t.category || 'Support Ticket'} needs urgent action.`,
        url: '/channel_ops',
        tag: `complaint-sla-${t.id}`,
        data: { type: 'complaint_sla_breach', complaintId: String(t.id) }
      });
      stats.complaintSlaSent += Number(r?.sent || 0);
    }
  } catch (err) {
    console.warn('[notifications/cron] Complaints sweep warning:', err?.message);
  }

  // 6. Recruiter Interviews & Joining Due Today (IST Morning 09:00-12:00)
  try {
    if (nowMinutes >= 540 && nowMinutes <= 720) {
      const { data: candidates } = await admin
        .from('recruitment_candidates')
        .select('id, name, phone, current_stage, interviewer_name, joining_date, joining_details, recruitment_positions(title)')
        .neq('current_stage', 'S09')
        .limit(60);

      for (const c of candidates || []) {
        let interviewDate = '';
        if (c.joining_details) {
          try {
            const jd = typeof c.joining_details === 'string' ? JSON.parse(c.joining_details) : c.joining_details;
            interviewDate = jd?.interview_date ? String(jd.interview_date).slice(0, 10) : '';
          } catch {}
        }
        const joiningDate = c.joining_date ? String(c.joining_date).slice(0, 10) : '';
        const isInterviewToday = interviewDate === todayIST;
        const isJoiningDue = Boolean(joiningDate && joiningDate <= todayIST);
        if (!isInterviewToday && !isJoiningDue) continue;

        const targetUid = resolveSingleUserId(c.interviewer_name);
        if (!targetUid || !tokenOwnerIds.has(targetUid)) continue;
        const ok = await claimNotificationEventKey(`recruiter:${c.id}:${todayIST}`, {
          module: 'recruiter',
          userId: targetUid,
          title: c.name
        });
        if (!ok) continue;

        const r = await sendFcmPushToUsers([targetUid], {
          title: isJoiningDue ? `🎉 Joining Due Today: ${c.name}` : `👥 Interview Today: ${c.name}`,
          body: `${c.recruitment_positions?.title || 'Open Role'}${c.phone ? ` • ${c.phone}` : ''}`,
          url: '/recruiter',
          tag: `recruiter-${c.id}`,
          data: { type: isJoiningDue ? 'recruiter_joining' : 'recruiter_interview', candidateId: String(c.id) }
        });
        stats.recruiterSent += Number(r?.sent || 0);
      }
    }
  } catch (err) {
    console.warn('[notifications/cron] Recruiter sweep warning:', err?.message);
  }

  return { success: true, ...stats };
}

export async function GET(request) {
  if (!(await isAuthorizedRequest(request))) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }
  const result = await runNotificationCronSweep();
  return NextResponse.json(result, { status: result.success ? 200 : 500 });
}

export async function POST(request) {
  if (!(await isAuthorizedRequest(request))) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }
  const result = await runNotificationCronSweep();
  return NextResponse.json(result, { status: result.success ? 200 : 500 });
}
