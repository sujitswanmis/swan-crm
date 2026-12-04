import { NextResponse } from 'next/server';
import { createClient } from '@/utils/supabase/server';
import { getAdminClient } from '@/utils/supabase/adminClient';
import {
  sendFcmPushToUsers,
  claimNotificationEventKey,
  finalizeNotificationEventLog,
  resolveApproverUserIds
} from '@/utils/fcmPushSender';
import {
  getCurrentPeriodKey,
  calculateDelayStatus,
  generateDefaultDailySlots,
  parseTemplateDescription,
  getISTDateParts,
  isDateSunday,
  isDateHoliday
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
    recruiterSent: 0,
    delegationSent: 0,
    taskPlannerSent: 0,
    orderDeskSent: 0,
    fieldTaskSent: 0
  };

  // 1. Load active users, tenants, and active push token / desktop app owners once
  const [usersRes, tenantsRes, tokensRes, desktopHealthRes] = await Promise.all([
    admin.from('user_roles').select('user_id, email, emp_name, role, emp_department, department, company, tenant_id, emp_status, module_access'),
    admin.from('tenants').select('id, tenant_code, name'),
    admin.from('user_push_tokens').select('user_id').eq('is_active', true),
    admin.from('employee_device_health').select('user_id, platform, last_checked_at').in('platform', ['Windows App', 'macOS App', 'iOS App'])
  ]);

  const tenantLookup = new Map();
  for (const tn of tenantsRes.data || []) {
    const tId = String(tn?.id || '').trim();
    if (!UUID_REGEX.test(tId)) continue;
    tenantLookup.set(tId.toLowerCase(), tId);
    const tCode = String(tn?.tenant_code || '').trim().toLowerCase();
    const tName = String(tn?.name || '').trim().toLowerCase();
    if (tCode) tenantLookup.set(tCode, tId);
    if (tName) tenantLookup.set(tName, tId);
  }

  const companyTenantCounts = new Map();
  for (const u of usersRes.data || []) {
    const comp = String(u?.company || '').trim().toLowerCase();
    const tid = String(u?.tenant_id || u?.module_access?._tenantId || '').trim();
    if (!comp || !UUID_REGEX.test(tid)) continue;
    if (!companyTenantCounts.has(comp)) companyTenantCounts.set(comp, new Map());
    const cMap = companyTenantCounts.get(comp);
    cMap.set(tid, (cMap.get(tid) || 0) + 1);
  }
  const companyTenantLookup = new Map();
  for (const [comp, cMap] of companyTenantCounts.entries()) {
    let bestTid = null;
    let bestCount = -1;
    for (const [tid, cnt] of cMap.entries()) {
      if (cnt > bestCount) {
        bestTid = tid;
        bestCount = cnt;
      }
    }
    if (bestTid) companyTenantLookup.set(comp, bestTid);
  }

  const tokenOwnerIds = new Set((tokensRes.data || []).map((t) => String(t.user_id || '').trim()).filter(Boolean));
  const sevenDaysAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
  for (const h of desktopHealthRes.data || []) {
    if (h?.user_id && h?.last_checked_at && new Date(h.last_checked_at).getTime() >= sevenDaysAgo) {
      tokenOwnerIds.add(String(h.user_id).trim());
    }
  }

  const activeUsers = [];
  const byEmail = new Map();
  const byTenantEmail = new Map();
  const byId = new Map();
  const adminsByTenant = new Map();
  const hrOrAdminsByTenant = new Map();

  for (const u of usersRes.data || []) {
    if (!u?.user_id || !UUID_REGEX.test(u.user_id)) continue;
    const st = String(u.emp_status || u.module_access?.emp_status || 'active').trim().toLowerCase();
    if (INACTIVE_STATUSES.has(st)) continue;
    const email = String(u.email || '').trim().toLowerCase();
    const name = String(u.emp_name || '').trim().toLowerCase();
    const roleLower = String(u.role || '').trim().toLowerCase();
    const deptLower = String(u.emp_department || u.department || '').trim().toLowerCase();
    const rawTid = String(u.tenant_id || u.module_access?._tenantId || '').trim();
    const effectiveTenantId = UUID_REGEX.test(rawTid)
      ? rawTid
      : (tenantLookup.get(rawTid.toLowerCase()) || companyTenantLookup.get(String(u.company || '').trim().toLowerCase()) || '');
    const cleanUser = { ...u, cleanEmail: email, cleanName: name, roleLower, deptLower, effectiveTenantId };
    activeUsers.push(cleanUser);
    byId.set(u.user_id, cleanUser);
    if (email) {
      byEmail.set(email, cleanUser);
      if (effectiveTenantId) byTenantEmail.set(`${effectiveTenantId}::${email}`, cleanUser);
    }

    if (tokenOwnerIds.has(u.user_id) && effectiveTenantId) {
      const isAdmin = u.module_access?.is_master_admin === true
        || roleLower.includes('admin')
        || roleLower.includes('masteradmin')
        || roleLower === 'owner';
      const isHr = roleLower.includes('hr') || roleLower.includes('recruit') || deptLower.includes('hr');
      if (isAdmin) {
        if (!adminsByTenant.has(effectiveTenantId)) adminsByTenant.set(effectiveTenantId, []);
        adminsByTenant.get(effectiveTenantId).push(u.user_id);
      }
      if (isAdmin || isHr) {
        if (!hrOrAdminsByTenant.has(effectiveTenantId)) hrOrAdminsByTenant.set(effectiveTenantId, []);
        hrOrAdminsByTenant.get(effectiveTenantId).push(u.user_id);
      }
    }
  }

  const getTenantAdmins = (tId) => (tId && adminsByTenant.get(String(tId))) ? [...adminsByTenant.get(String(tId))] : [];
  const getTenantHrOrAdmins = (tId) => (tId && hrOrAdminsByTenant.get(String(tId))) ? [...hrOrAdminsByTenant.get(String(tId))] : [];

  const resolveRecordTenantId = (rec = {}, fallbackUserId = null) => {
    const rawTid = String(rec?.tenant_id || '').trim();
    if (UUID_REGEX.test(rawTid)) return rawTid;
    if (rawTid && tenantLookup.has(rawTid.toLowerCase())) return tenantLookup.get(rawTid.toLowerCase());
    const rawCode = String(rec?.tenant_code || '').trim().toLowerCase();
    if (rawCode && tenantLookup.has(rawCode)) return tenantLookup.get(rawCode);
    const rawComp = String(rec?.our_company || rec?.company || '').trim().toLowerCase();
    if (rawComp) {
      if (tenantLookup.has(rawComp)) return tenantLookup.get(rawComp);
      if (companyTenantLookup.has(rawComp)) return companyTenantLookup.get(rawComp);
    }
    if (fallbackUserId && byId.has(fallbackUserId)) {
      return byId.get(fallbackUserId).effectiveTenantId || null;
    }
    return null;
  };

  const resolveSingleUserId = (rawVal, expectedTenantId = null) => {
    if (!rawVal) return null;
    const s = String(rawVal).trim();
    const matchesTenant = (u) => !expectedTenantId || (u?.effectiveTenantId && String(u.effectiveTenantId) === String(expectedTenantId));
    if (UUID_REGEX.test(s) && byId.has(s)) {
      const u = byId.get(s);
      return matchesTenant(u) ? s : null;
    }
    const lower = s.toLowerCase();
    if (lower.includes('@')) {
      if (expectedTenantId) {
        const hit = byTenantEmail.get(`${expectedTenantId}::${lower}`);
        return hit ? hit.user_id : null;
      }
      return byEmail.has(lower) ? byEmail.get(lower).user_id : null;
    }

    const pool = expectedTenantId
      ? activeUsers.filter((u) => u.effectiveTenantId === String(expectedTenantId))
      : activeUsers;

    const exactName = pool.find((u) => u.cleanName === lower);
    if (exactName) return exactName.user_id;

    const stripped = lower.replace(/\s*-\s*\d+$/, '').trim();
    const strippedMatch = pool.find((u) => u.cleanName.replace(/\s*-\s*\d+$/, '').trim() === stripped);
    if (strippedMatch) return strippedMatch.user_id;

    if (stripped.length >= 3) {
      const prefixHits = pool.filter((u) => {
        const uStripped = u.cleanName.replace(/\s*-\s*\d+$/, '').trim();
        return uStripped.startsWith(`${stripped} `) || u.cleanName.startsWith(`${stripped} `);
      });
      if (prefixHits.length === 1) return prefixHits[0].user_id;
      const withToken = prefixHits.filter((u) => tokenOwnerIds.has(u.user_id));
      if (withToken.length === 1) return withToken[0].user_id;
    }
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

      const defaultPolicy = { shift_start_time: '09:00', shift_end_time: '18:00' };
      const policyMap = new Map();
      for (const p of shiftPolicies || []) {
        if (p?.tenant_id) policyMap.set(String(p.tenant_id), p);
      }

      const punchInTargets = [];
      const punchOutTargets = [];

      for (const u of activeUsers) {
        if (!tokenOwnerIds.has(u.user_id)) continue;
        const tId = u.effectiveTenantId || '';
        const pol = (tId && policyMap.get(String(tId))) || defaultPolicy;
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
        await Promise.all(punchInTargets.map((uid) => finalizeNotificationEventLog(`att_in:${todayIST}:${uid}`, r)));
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
        await Promise.all(punchOutTargets.map((uid) => finalizeNotificationEventLog(`att_out:${todayIST}:${uid}`, r)));
      }
    }
  } catch (err) {
    console.warn('[notifications/cron] Attendance sweep warning:', err?.message);
  }

  // 3. Checklist Due Slots (ALL Active Frequencies + Delayed Cutoff 2nd Reminder)
  try {
    const weeklyKey = getCurrentPeriodKey('WEEKLY', now);
    const fortnightlyKey = getCurrentPeriodKey('FORTNIGHTLY', now);
    const monthlyKey = getCurrentPeriodKey('MONTHLY', now);
    const quarterlyKey = getCurrentPeriodKey('QUARTERLY', now);
    const halfYearlyKey = getCurrentPeriodKey('HALF_YEARLY', now);
    const yearlyKey = getCurrentPeriodKey('YEARLY', now);
    const relevantKeys = [weeklyKey, fortnightlyKey, monthlyKey, quarterlyKey, halfYearlyKey, yearlyKey];

    const [{ data: rawTemplates }, { data: subs }] = await Promise.all([
      admin.from('checklist_templates').select('*').eq('is_active', true),
      admin
        .from('checklist_submissions')
        .select('template_id, employee_email, period_key, status')
        .or(`period_key.like.${todayIST}%,period_key.in.(${relevantKeys.join(',')})`)
    ]);

    const completedMap = new Set();
    for (const s of subs || []) {
      if (s?.status === 'COMPLETED' && s.template_id && s.period_key && s.employee_email) {
        completedMap.add(`${s.template_id}::${s.period_key}::${String(s.employee_email).trim().toLowerCase()}`);
      }
    }

    const isSunday = isDateSunday(now);
    const holidayInfo = isDateHoliday(now, null);

    for (const tmpl of rawTemplates || []) {
      const { scheduleMeta } = parseTemplateDescription(tmpl.description);
      const includeSundays = tmpl.include_sundays !== undefined ? Boolean(tmpl.include_sundays) : (scheduleMeta.include_sundays !== false);
      const includeHolidays = tmpl.include_holidays !== undefined ? Boolean(tmpl.include_holidays) : Boolean(scheduleMeta.include_holidays);
      if (isSunday && !includeSundays) continue;
      if (holidayInfo && !includeHolidays) continue;

      const freq = String(tmpl.frequency || 'DAILY').toUpperCase();
      const bufferMins = parseInt(tmpl.buffer_minutes || scheduleMeta.buffer_minutes || 20, 10) || 20;
      const allowDelayed = Boolean(tmpl.allow_delayed_submission ?? scheduleMeta.allow_delayed_submission ?? false);
      const dayOfMonth = parseInt(tmpl.day_of_month || scheduleMeta.day_of_month || 1, 10) || 1;
      const monthOfYear = parseInt(tmpl.month_of_year || scheduleMeta.month_of_year || 12, 10) || 12;
      const quarterMonth = parseInt(tmpl.quarter_month || scheduleMeta.quarter_month || 3, 10) || 3;
      const halfYearlyMonth = parseInt(tmpl.half_yearly_month || scheduleMeta.half_yearly_month || 6, 10) || 6;

      let slotsToCheck = [];
      if (freq === 'DAILY') {
        const repCount = tmpl.daily_repetition_count || scheduleMeta.daily_repetition_count || tmpl.schedule_config?.daily_repetition_count || 1;
        const dailySlots = (Array.isArray(tmpl.daily_slots) && tmpl.daily_slots.length > 0)
          ? tmpl.daily_slots
          : ((Array.isArray(scheduleMeta.daily_slots) && scheduleMeta.daily_slots.length > 0)
            ? scheduleMeta.daily_slots
            : generateDefaultDailySlots(repCount));
        slotsToCheck = (repCount > 1 || dailySlots.length > 1)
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
      } else {
        slotsToCheck = [{
          slotId: 'MAIN',
          label: freq,
          dueTime: tmpl.due_time || '18:00',
          periodKey: getCurrentPeriodKey(freq, now)
        }];
      }

      for (const slot of slotsToCheck) {
        const delayInfo = calculateDelayStatus({
          frequency: freq,
          periodKey: slot.periodKey,
          dueTime: slot.dueTime,
          bufferMinutes: bufferMins,
          dayOfMonth,
          monthOfYear,
          quarterMonth,
          halfYearlyMonth,
          submittedAt: null,
          isCompleted: false,
          allowDelayedSubmission: allowDelayed,
          now
        });

        if (delayInfo.isBeforeStart || delayInfo.isExpired || delayInfo.canExecute === false) continue;

        const tmplTenantId = resolveRecordTenantId(tmpl);
        if (!tmplTenantId) continue;

        let targetUsers = [];
        if (tmpl.assigned_type === 'ALL') {
          targetUsers = activeUsers.filter((u) => u.effectiveTenantId === tmplTenantId);
        } else {
          const emails = String(tmpl.assigned_employee_email || '')
            .split(',')
            .map((e) => e.trim().toLowerCase())
            .filter(Boolean);
          targetUsers = emails
            .map((em) => byTenantEmail.get(`${tmplTenantId}::${em}`))
            .filter(Boolean);
        }

        const initialUserIds = [];
        const overdueUserIds = [];
        const dueMins = parseTimeToMinutes(slot.dueTime, 1080);
        const needsOverdueEscalation = nowMinutes >= 540 && nowMinutes <= 1260 && (delayInfo.isDelayed || nowMinutes >= dueMins);

        for (const u of targetUsers) {
          if (!tokenOwnerIds.has(u.user_id)) continue;
          if (completedMap.has(`${tmpl.id}::${slot.periodKey}::${u.cleanEmail}`)) continue;
          const initialKey = `checklist:${tmpl.id}:${slot.periodKey}:${u.user_id}`;
          const ok = await claimNotificationEventKey(initialKey, {
            module: 'checklist',
            userId: u.user_id,
            title: tmpl.title
          });
          if (ok) initialUserIds.push(u.user_id);

          if (needsOverdueEscalation) {
            const overdueKey = freq === 'DAILY'
              ? `checklist_overdue:${tmpl.id}:${slot.periodKey}:${u.user_id}`
              : `checklist_overdue:${tmpl.id}:${slot.periodKey}:${todayIST}:${u.user_id}`;
            const okOverdue = await claimNotificationEventKey(overdueKey, {
              module: 'checklist',
              userId: u.user_id,
              title: `${tmpl.title} (Overdue)`
            });
            if (okOverdue) overdueUserIds.push({ uid: u.user_id, key: overdueKey });
          }
        }

        if (initialUserIds.length) {
          const r = await sendFcmPushToUsers(initialUserIds, {
            title: `📋 Checklist Due: ${tmpl.title}`,
            body: `${slot.label} • Due by ${slot.dueTime} IST`,
            url: '/checklist',
            tag: `checklist-${tmpl.id}-${slot.periodKey}`,
            data: { type: 'checklist_due', templateId: String(tmpl.id), periodKey: slot.periodKey }
          });
          stats.checklistSent += Number(r?.sent || 0);
          await Promise.all(
            initialUserIds.map((uid) => finalizeNotificationEventLog(`checklist:${tmpl.id}:${slot.periodKey}:${uid}`, r))
          );
        }

        const onlyEscalationEntries = overdueUserIds.filter((entry) => !initialUserIds.includes(entry.uid));
        if (onlyEscalationEntries.length) {
          const onlyEscalationUsers = onlyEscalationEntries.map((entry) => entry.uid);
          const r2 = await sendFcmPushToUsers(onlyEscalationUsers, {
            title: `⚠️ Checklist Pending / Overdue: ${tmpl.title}`,
            body: `${slot.label} (${slot.dueTime} IST cutoff) abhi submit nahi hua hai.`,
            url: '/checklist',
            tag: `checklist-overdue-${tmpl.id}-${slot.periodKey}`,
            data: { type: 'checklist_overdue', templateId: String(tmpl.id), periodKey: slot.periodKey }
          });
          stats.checklistSent += Number(r2?.sent || 0);
          await Promise.all(
            onlyEscalationEntries.map((entry) => finalizeNotificationEventLog(entry.key, r2))
          );
        }
      }
    }
  } catch (err) {
    console.warn('[notifications/cron] Checklist sweep warning:', err?.message);
  }

  // 4. Lead Follow-ups Due Today / Now (IST) + Unreached-Assignee Admin Digest
  try {
    const windowHorizonIso = new Date(now.getTime() + 20 * 60 * 1000).toISOString();
    const { data: dueLeads } = await admin
      .from('leads')
      .select('id, name, company, our_company, tenant_id, phone, assigned_to, follow_up_date, status, lead_ref_id')
      .not('follow_up_date', 'is', null)
      .lte('follow_up_date', windowHorizonIso)
      .order('follow_up_date', { ascending: false })
      .limit(120);

    const closedKeywords = ['converted', 'closed', 'order received', 'won', 'lost', 'dropped', 'junk'];
    const unreachedDueLeadsByTenant = new Map();
    const overdueAssigneeCounts = new Map();

    for (const lead of dueLeads || []) {
      const stLower = String(lead.status || '').trim().toLowerCase();
      if (closedKeywords.some((kw) => stLower.includes(kw))) continue;
      if (!lead.follow_up_date) continue;

      const { dateStr: leadDateIST } = getISTDateParts(new Date(lead.follow_up_date));
      const tentativeUid = resolveSingleUserId(lead.assigned_to, lead.tenant_id || null);
      const leadTenantId = resolveRecordTenantId(lead, tentativeUid);
      if (!leadTenantId) continue;

      const targetUid = resolveSingleUserId(lead.assigned_to, leadTenantId);

      if (leadDateIST < todayIST) {
        if (targetUid && tokenOwnerIds.has(targetUid)) {
          overdueAssigneeCounts.set(targetUid, (overdueAssigneeCounts.get(targetUid) || 0) + 1);
        }
        continue;
      }
      if (leadDateIST !== todayIST) continue;

      if (!targetUid || !tokenOwnerIds.has(targetUid)) {
        if (!unreachedDueLeadsByTenant.has(leadTenantId)) unreachedDueLeadsByTenant.set(leadTenantId, []);
        unreachedDueLeadsByTenant.get(leadTenantId).push(lead);
        continue;
      }

      const eventKey = `lead_fu:${lead.id}:${todayIST}`;
      const ok = await claimNotificationEventKey(eventKey, {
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
      await finalizeNotificationEventLog(eventKey, r);
    }

    if (unreachedDueLeadsByTenant.size > 0 && nowMinutes >= 570 && nowMinutes <= 1200) {
      const slotTag = nowMinutes >= 900 ? 'PM' : 'AM';
      for (const [tId, tenantLeads] of unreachedDueLeadsByTenant.entries()) {
        const tenantAdmins = getTenantAdmins(tId);
        if (!tenantLeads.length || !tenantAdmins.length) continue;
        const topNames = tenantLeads
          .slice(0, 2)
          .map((l) => l.company || l.name || l.lead_ref_id || 'Lead')
          .join(', ');
        const suffix = tenantLeads.length > 2 ? ` +${tenantLeads.length - 2} more` : '';
        for (const adminUid of tenantAdmins) {
          const digestKey = `lead_fu_digest:${tId}:${todayIST}_${slotTag}:${adminUid}`;
          const ok = await claimNotificationEventKey(digestKey, {
            module: 'leads',
            userId: adminUid,
            title: `Lead Follow-ups Digest (${tenantLeads.length})`
          });
          if (!ok) continue;

          const r = await sendFcmPushToUsers([adminUid], {
            title: `📞 ${tenantLeads.length} Team Follow-up(s) Due Today`,
            body: `${topNames}${suffix} — open Bell/Leads to review pending calls.`,
            url: '/leads',
            tag: `lead-digest-${tId}-${todayIST}-${slotTag}`,
            data: { type: 'lead_followup_digest', count: String(tenantLeads.length) }
          });
          stats.followUpSent += Number(r?.sent || 0);
          await finalizeNotificationEventLog(digestKey, r);
        }
      }
    }

    if (overdueAssigneeCounts.size > 0 && nowMinutes >= 570 && nowMinutes <= 1200) {
      for (const [uid, count] of overdueAssigneeCounts.entries()) {
        const overdueKey = `lead_overdue_daily:${todayIST}:${uid}`;
        const ok = await claimNotificationEventKey(overdueKey, {
          module: 'leads',
          userId: uid,
          title: `Overdue Lead Follow-ups (${count})`
        });
        if (!ok) continue;

        const r = await sendFcmPushToUsers([uid], {
          title: `📞 ${count} Overdue Lead Follow-up(s) Pending`,
          body: `Aapki ${count} purani follow-up call(s) pending hain — Leads open karke update karein.`,
          url: '/leads',
          tag: `lead-overdue-${todayIST}`,
          data: { type: 'lead_overdue_daily', count: String(count) }
        });
        stats.followUpSent += Number(r?.sent || 0);
        await finalizeNotificationEventLog(overdueKey, r);
      }
    }
  } catch (err) {
    console.warn('[notifications/cron] Lead follow-up sweep warning:', err?.message);
  }

  // 5. Complaint SLA Breaches & Open Action Tickets (IST Daytime 09:00-20:30 + Tenant Admin/HOD Fallback)
  try {
    if (nowMinutes >= 540 && nowMinutes <= 1230) {
      const nowMs = now.getTime();
      const { data: tickets } = await admin
        .from('party_complaints')
        .select('id, tenant_id, ticket_number, category, sla_deadline, sla_breached, assigned_employee_id, assigned_employee_name, assigned_department, technician_name, customer_name, stage_id, ticket_status, party:party_master(firm_name)')
        .neq('ticket_status', 'RESOLVED_CLOSED')
        .neq('ticket_status', 'REJECTED')
        .neq('stage_id', 'C06')
        .limit(50);

      for (const t of tickets || []) {
        const cmpTenantId = resolveRecordTenantId(t);
        if (!cmpTenantId) continue;

        const deadlineMs = t.sla_deadline ? new Date(t.sla_deadline).getTime() : null;
        const isBreached = Boolean(t.sla_breached || (deadlineMs && deadlineMs <= nowMs));
        if (!isBreached && t.stage_id !== 'C01' && t.stage_id !== 'C02') continue;

        const primaryUid = resolveSingleUserId(t.assigned_employee_id || t.assigned_employee_name || t.technician_name, cmpTenantId);
        let targetUids = [];
        if (primaryUid && tokenOwnerIds.has(primaryUid)) {
          targetUids = [primaryUid];
        } else {
          const fallbackIds = await resolveApproverUserIds({ tenantId: cmpTenantId, department: t.assigned_department || '' });
          targetUids = fallbackIds.filter((uid) => tokenOwnerIds.has(uid));
          if (!targetUids.length) targetUids = getTenantAdmins(cmpTenantId);
        }
        if (!targetUids.length) continue;

        const kindKey = isBreached ? 'sla' : (t.stage_id || 'open');
        const partyTitle = t.party?.firm_name || t.customer_name || 'Customer';

        for (const uid of targetUids) {
          const eventKey = `cmp_alert:${t.id}:${kindKey}:${todayIST}:${uid}`;
          const ok = await claimNotificationEventKey(eventKey, {
            module: 'complaints',
            userId: uid,
            title: t.ticket_number || 'Complaint'
          });
          if (!ok) continue;

          const r = await sendFcmPushToUsers([uid], {
            title: isBreached
              ? `🚨 Complaint SLA Breached: #${t.ticket_number}`
              : `🛠️ Complaint Action Needed: #${t.ticket_number}`,
            body: `${partyTitle} • ${t.category || 'Support Ticket'} (${t.stage_id || 'OPEN'})`,
            url: '/channel_ops?tab=complaints',
            tag: `complaint-alert-${t.id}`,
            data: { type: isBreached ? 'complaint_sla_breach' : 'complaint_action', complaintId: String(t.id) }
          });
          stats.complaintSlaSent += Number(r?.sent || 0);
          await finalizeNotificationEventLog(eventKey, r);
        }
      }
    }
  } catch (err) {
    console.warn('[notifications/cron] Complaints sweep warning:', err?.message);
  }

  // 6. Recruiter Interviews & Joining Due Today (IST Work Hours 09:00-20:00 + Tenant HR/Admin Fallback)
  try {
    if (nowMinutes >= 540 && nowMinutes <= 1200) {
      const { data: candidates } = await admin
        .from('recruitment_candidates')
        .select('id, tenant_id, tenant_code, company, name, phone, current_stage, interviewer_name, joining_date, joining_details, recruitment_positions(title)')
        .neq('current_stage', 'S09')
        .limit(60);

      for (const c of candidates || []) {
        const candTenantId = resolveRecordTenantId(c);
        if (!candTenantId) continue;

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

        const primaryUid = resolveSingleUserId(c.interviewer_name, candTenantId);
        const recipientSet = new Set();
        if (primaryUid && tokenOwnerIds.has(primaryUid)) {
          recipientSet.add(primaryUid);
        } else {
          getTenantHrOrAdmins(candTenantId).forEach((uid) => recipientSet.add(uid));
        }
        if (isJoiningDue) {
          getTenantAdmins(candTenantId).forEach((uid) => recipientSet.add(uid));
        }
        const recipients = [...recipientSet];
        if (!recipients.length) continue;

        for (const uid of recipients) {
          const eventKey = `recruiter:${c.id}:${todayIST}:${uid}`;
          const ok = await claimNotificationEventKey(eventKey, {
            module: 'recruiter',
            userId: uid,
            title: c.name
          });
          if (!ok) continue;

          const r = await sendFcmPushToUsers([uid], {
            title: isJoiningDue ? `🎉 Joining Due: ${c.name}` : `👥 Interview Today: ${c.name}`,
            body: `${c.recruitment_positions?.title || 'Open Role'}${c.phone ? ` • ${c.phone}` : ''}`,
            url: '/recruiter',
            tag: `recruiter-${c.id}`,
            data: { type: isJoiningDue ? 'recruiter_joining' : 'recruiter_interview', candidateId: String(c.id) }
          });
          stats.recruiterSent += Number(r?.sent || 0);
          await finalizeNotificationEventLog(eventKey, r);
        }
      }
    }
  } catch (err) {
    console.warn('[notifications/cron] Recruiter sweep warning:', err?.message);
  }

  // 7. Delegation Tasks Due Soon / Overdue Sweep (IST Work Hours 09:00-20:30)
  try {
    if (nowMinutes >= 540 && nowMinutes <= 1230) {
      const soonIso = new Date(now.getTime() + 60 * 60 * 1000).toISOString();
      const { data: delTasks } = await admin
        .from('delegation_tasks')
        .select('id, tenant_id, task_code, title, priority, status, deadline, assigned_to_id, assigned_to_email, assigned_to_name, delegated_by_name')
        .in('status', ['PENDING', 'IN_PROGRESS', 'REOPENED'])
        .not('deadline', 'is', null)
        .lte('deadline', soonIso)
        .order('deadline', { ascending: true })
        .limit(80);

      for (const t of delTasks || []) {
        const delTenantId = resolveRecordTenantId(t);
        if (!delTenantId) continue;

        const deadlineMs = new Date(t.deadline).getTime();
        if (Number.isNaN(deadlineMs)) continue;
        const isOverdue = deadlineMs <= now.getTime();
        const primaryUid = resolveSingleUserId(t.assigned_to_id || t.assigned_to_email || t.assigned_to_name, delTenantId);
        let recipients = [];
        if (primaryUid && tokenOwnerIds.has(primaryUid)) {
          recipients = [primaryUid];
        } else if (isOverdue && ['URGENT', 'HIGH'].includes(String(t.priority || '').toUpperCase())) {
          recipients = getTenantAdmins(delTenantId);
        }
        if (!recipients.length) continue;

        const dueStr = new Date(t.deadline).toLocaleTimeString('en-IN', {
          timeZone: 'Asia/Kolkata',
          hour: '2-digit',
          minute: '2-digit'
        });

        for (const uid of recipients) {
          const eventKey = `delegation_${isOverdue ? 'overdue' : 'due'}:${t.id}:${todayIST}:${uid}`;
          const ok = await claimNotificationEventKey(eventKey, {
            module: 'delegation',
            userId: uid,
            title: t.title || t.task_code || 'Task'
          });
          if (!ok) continue;

          const r = await sendFcmPushToUsers([uid], {
            title: isOverdue
              ? `⏰ Task Overdue (${t.task_code || 'Task'}): ${t.title}`
              : `🎯 Task Due Soon (${t.task_code || 'Task'}): ${t.title}`,
            body: `By ${t.delegated_by_name || 'Delegator'} • Deadline: ${dueStr} IST`,
            url: '/delegation',
            tag: `delegation-${isOverdue ? 'overdue' : 'due'}-${t.id}`,
            data: { type: isOverdue ? 'delegation_overdue' : 'delegation_due', taskId: String(t.id) }
          });
          stats.delegationSent += Number(r?.sent || 0);
          await finalizeNotificationEventLog(eventKey, r);
        }
      }
    }
  } catch (err) {
    console.warn('[notifications/cron] Delegation sweep warning:', err?.message);
  }

  // 8. Task Planner Due Slots & Daily Pending/Overdue Sweep (IST Work Hours 09:00-20:30)
  try {
    if (nowMinutes >= 540 && nowMinutes <= 1230) {
      const { data: tpItems } = await admin
        .from('task_planner_items')
        .select('id, tenant_id, tenant_code, title, description, planned_date, time_slot_start, time_slot_end, priority, status, employee_id, employee_email, employee_name')
        .in('status', ['PLANNED', 'IN_PROGRESS', 'CARRIED_FORWARD'])
        .lte('planned_date', todayIST)
        .order('planned_date', { ascending: true })
        .limit(80);

      for (const item of tpItems || []) {
        const tpTenantId = resolveRecordTenantId(item);
        if (!tpTenantId) continue;

        const uid = resolveSingleUserId(item.employee_id || item.employee_email || item.employee_name, tpTenantId);
        if (!uid || !tokenOwnerIds.has(uid)) continue;

        if (item.planned_date === todayIST && item.time_slot_start) {
          const slotStartMins = parseTimeToMinutes(item.time_slot_start, -1);
          if (slotStartMins >= 0 && nowMinutes < slotStartMins - 15) continue;
        }

        const slotEndMins = item.time_slot_end ? parseTimeToMinutes(item.time_slot_end, 1440) : 1440;
        const isOverdue = Boolean(item.planned_date < todayIST || (item.time_slot_end && nowMinutes > slotEndMins));
        const kind = isOverdue ? 'overdue' : 'due';
        const eventKey = `task_planner:${item.id}:${kind}:${todayIST}:${uid}`;
        const ok = await claimNotificationEventKey(eventKey, {
          module: 'task_planner',
          userId: uid,
          title: item.title || 'Planner Task'
        });
        if (!ok) continue;

        const r = await sendFcmPushToUsers([uid], {
          title: isOverdue
            ? `⏰ Pending Planner Task: ${item.title}`
            : `🗓️ Planner Task Due: ${item.title}`,
          body: `Planned: ${item.planned_date}${item.time_slot_start ? ` (${item.time_slot_start})` : ''} • Status: ${item.status}`,
          url: '/task_planner',
          tag: `planner-${item.id}-${todayIST}`,
          data: { type: isOverdue ? 'task_planner_overdue' : 'task_planner_due', itemId: String(item.id) }
        });
        stats.taskPlannerSent += Number(r?.sent || 0);
        await finalizeNotificationEventLog(eventKey, r);
      }
    }
  } catch (err) {
    console.warn('[notifications/cron] Task Planner sweep warning:', err?.message);
  }

  // 9. Order Desk Calling Sweep: Exact Rescheduled Callbacks + Daily Calling Queue (IST 09:00-20:00)
  try {
    if (nowMinutes >= 540 && nowMinutes <= 1200) {
      const horizonIso = new Date(now.getTime() + 15 * 60 * 1000).toISOString();
      const todayStartIso = `${todayIST}T00:00:00+05:30`;

      const [{ data: callbacks }, { data: schedules }, { data: todayFollowups }] = await Promise.all([
        admin
          .from('party_order_followups')
          .select('id, tenant_id, party_id, assigned_caller_id, assigned_caller_name, call_status, rescheduled_time, notes')
          .in('call_status', ['RESCHEDULED', 'UNREACHABLE'])
          .not('rescheduled_time', 'is', null)
          .lte('rescheduled_time', horizonIso)
          .gte('rescheduled_time', todayStartIso)
          .limit(50),
        admin
          .from('party_order_schedules')
          .select('id, tenant_id, party_id, frequency_type, next_due_date, preferred_time_slot, assigned_caller_id, is_active')
          .eq('is_active', true)
          .lte('next_due_date', todayIST)
          .limit(120),
        admin
          .from('party_order_followups')
          .select('tenant_id, party_id, call_status')
          .gte('created_at', todayStartIso)
      ]);

      const allPartyIds = new Set();
      for (const cb of callbacks || []) if (cb?.party_id) allPartyIds.add(cb.party_id);
      for (const sc of schedules || []) if (sc?.party_id) allPartyIds.add(sc.party_id);

      const partyMap = new Map();
      if (allPartyIds.size > 0) {
        const { data: parties } = await admin
          .from('party_master')
          .select('id, firm_name, primary_mobile')
          .in('id', [...allPartyIds]);
        for (const p of parties || []) {
          partyMap.set(p.id, p);
        }
      }

      // 9A. Rescheduled Callback Alerts
      for (const cb of callbacks || []) {
        const cbTenantId = resolveRecordTenantId(cb);
        if (!cbTenantId) continue;

        const callerUid = resolveSingleUserId(cb.assigned_caller_id || cb.assigned_caller_name, cbTenantId);
        const recipients = callerUid && tokenOwnerIds.has(callerUid) ? [callerUid] : getTenantAdmins(cbTenantId);
        if (!recipients.length) continue;

        const partyInfo = partyMap.get(cb.party_id);
        const firmName = partyInfo?.firm_name || 'Channel Partner';
        const cbTimeStr = cb.rescheduled_time
          ? new Date(cb.rescheduled_time).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' })
          : '';

        for (const uid of recipients) {
          const eventKey = `order_cb:${cb.id}:${todayIST}:${uid}`;
          const ok = await claimNotificationEventKey(eventKey, {
            module: 'order_desk',
            userId: uid,
            title: `Order Callback: ${firmName}`
          });
          if (!ok) continue;

          const r = await sendFcmPushToUsers([uid], {
            title: `📞 Order Callback Due: ${firmName}`,
            body: `${cb.call_status}${cbTimeStr ? ` • Callback: ${cbTimeStr} IST` : ''}${partyInfo?.primary_mobile ? ` • ${partyInfo.primary_mobile}` : ''}`,
            url: '/channel_ops?tab=order_followup',
            tag: `order-cb-${cb.id}`,
            data: { type: 'order_callback_due', partyId: String(cb.party_id || ''), followupId: String(cb.id) }
          });
          stats.orderDeskSent += Number(r?.sent || 0);
          await finalizeNotificationEventLog(eventKey, r);
        }
      }

      // 9B. Daily Calling Queue Summary (repeats AM >= 09:30 & PM >= 15:00 IST until called, tenant-isolated)
      if (nowMinutes >= 570) {
        const calledPartiesToday = new Set();
        for (const tf of todayFollowups || []) {
          const st = String(tf?.call_status || '').toUpperCase();
          if (tf?.party_id && !['RESCHEDULED', 'UNREACHABLE'].includes(st)) {
            const tfTid = resolveRecordTenantId(tf) || '';
            calledPartiesToday.add(`${tfTid}::${tf.party_id}`);
          }
        }

        const slotTag = nowMinutes >= 900 ? 'PM' : 'AM';
        const byCaller = new Map();
        const unassignedQueueByTenant = new Map();

        for (const sc of schedules || []) {
          const scTenantId = resolveRecordTenantId(sc);
          if (!sc?.party_id || !scTenantId) continue;
          if (calledPartiesToday.has(`${scTenantId}::${sc.party_id}`)) continue;

          const cUid = resolveSingleUserId(sc.assigned_caller_id, scTenantId);
          if (cUid && tokenOwnerIds.has(cUid)) {
            if (!byCaller.has(cUid)) byCaller.set(cUid, []);
            byCaller.get(cUid).push(sc);
          } else {
            if (!unassignedQueueByTenant.has(scTenantId)) unassignedQueueByTenant.set(scTenantId, []);
            unassignedQueueByTenant.get(scTenantId).push(sc);
          }
        }

        for (const [tId, tenantQueue] of unassignedQueueByTenant.entries()) {
          for (const adminUid of getTenantAdmins(tId)) {
            if (!byCaller.has(adminUid)) byCaller.set(adminUid, []);
            byCaller.get(adminUid).push(...tenantQueue);
          }
        }

        for (const [uid, list] of byCaller.entries()) {
          if (!list.length) continue;
          const eventKey = `order_queue:${todayIST}_${slotTag}:${uid}`;
          const ok = await claimNotificationEventKey(eventKey, {
            module: 'order_desk',
            userId: uid,
            title: `Order Calling Queue (${list.length})`
          });
          if (!ok) continue;

          const topFirms = list
            .slice(0, 2)
            .map((sc) => partyMap.get(sc.party_id)?.firm_name || 'Partner')
            .join(', ');
          const more = list.length > 2 ? ` +${list.length - 2} more` : '';

          const r = await sendFcmPushToUsers([uid], {
            title: `📦 ${list.length} Order Desk Call(s) Due Today`,
            body: `${topFirms}${more} — pending in Daily Order Follow-ups.`,
            url: '/channel_ops?tab=order_followup',
            tag: `order-queue-${todayIST}-${slotTag}`,
            data: { type: 'order_queue_due', count: String(list.length) }
          });
          stats.orderDeskSent += Number(r?.sent || 0);
          await finalizeNotificationEventLog(eventKey, r);
        }
      }
    }
  } catch (err) {
    console.warn('[notifications/cron] Order Desk sweep warning:', err?.message);
  }

  // 10. Field Force Scheduled Visits Due / Overdue Sweep (IST Work Hours 09:00-20:00)
  try {
    if (nowMinutes >= 540 && nowMinutes <= 1200) {
      const soonVisitIso = new Date(now.getTime() + 45 * 60 * 1000).toISOString();
      const { data: visits } = await admin
        .from('field_tasks')
        .select('id, tenant_id, company, task_code, task_type, party_name, party_phone, assigned_to_user_id, scheduled_start_time, status')
        .in('status', ['SCHEDULED', 'IN_PROGRESS', 'PENDING'])
        .lte('scheduled_start_time', soonVisitIso)
        .limit(50);

      for (const ft of visits || []) {
        const ftTenantId = resolveRecordTenantId(ft);
        if (!ftTenantId) continue;

        const assignedUid = resolveSingleUserId(ft.assigned_to_user_id, ftTenantId);
        const startMs = ft.scheduled_start_time ? new Date(ft.scheduled_start_time).getTime() : 0;
        const isOverdue = Boolean(startMs && startMs < now.getTime());
        const recipients = assignedUid && tokenOwnerIds.has(assignedUid)
          ? [assignedUid]
          : (isOverdue ? getTenantAdmins(ftTenantId) : []);
        if (!recipients.length) continue;

        for (const uid of recipients) {
          const eventKey = `field_task:${ft.id}:${todayIST}:${uid}`;
          const ok = await claimNotificationEventKey(eventKey, {
            module: 'field_force',
            userId: uid,
            title: ft.party_name || ft.task_code || 'Field Visit'
          });
          if (!ok) continue;

          const r = await sendFcmPushToUsers([uid], {
            title: isOverdue
              ? `📍 Overdue Field Visit (${ft.task_code || 'Visit'}): ${ft.party_name || ft.task_type}`
              : `📍 Field Visit Due (${ft.task_code || 'Visit'}): ${ft.party_name || ft.task_type}`,
            body: `${ft.task_type || 'Field Task'}${ft.party_phone ? ` • ${ft.party_phone}` : ''}`,
            url: '/field_force',
            tag: `field-task-${ft.id}`,
            data: { type: 'field_visit_due', taskId: String(ft.id) }
          });
          stats.fieldTaskSent += Number(r?.sent || 0);
          await finalizeNotificationEventLog(eventKey, r);
        }
      }
    }
  } catch (err) {
    console.warn('[notifications/cron] Field Tasks sweep warning:', err?.message);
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
