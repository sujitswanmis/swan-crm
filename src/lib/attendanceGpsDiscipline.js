import 'server-only';
import {
  autoOutMinutes, buildGpsDisciplineAlertCopy, computeDutyGpsOffStats, dutyWindows,
  evaluateGpsDiscipline, GPS_CONFIRMATION_MS, normalizeGpsDisciplinePolicy
} from '@/utils/gpsDisciplinePolicy';
import { evaluateEveningOutPunch, resolveShiftFromPolicy } from '@/utils/attendanceUtils';
import {
  claimNotificationEventKey, finalizeNotificationEventLog, sendFcmPushToUsers
} from '@/utils/fcmPushSender';

const lower = value => String(value || '').trim().toLowerCase();
export const gpsBranch = value => /^All Branches( \(Default\))?$/i.test(String(value).trim()) ? '' : String(value || '').trim();
export const gpsTenant = user => user?.tenant_id || user?.module_access?._tenantId;
export const gpsTracking = user => user?.tracking_policy || user?.module_access?.tracking_policy;
export const gpsActive = user => user?.is_approved === true && !['inactive', 'in_active', 'resigned', 'terminated', 'trash', 'draft']
  .includes(lower(user.emp_status || user.module_access?.emp_status)) && lower(user.role) !== 'customer';

export async function gpsRows(query) {
  const { data, error } = await query;
  if (error || !Array.isArray(data)) throw error || new Error('GPS data unavailable');
  return data;
}

export async function gpsPages(makeQuery) {
  const rows = [];
  for (let i = 0; ; i += 500) {
    const batch = await gpsRows(makeQuery().range(i, i + 499));
    rows.push(...batch);
    if (batch.length < 500) return rows;
  }
}

export async function readGpsPolicies(db, tenantId) {
  const rows = await gpsRows(db.from('attendance_gps_policies').select('branch_name,policy').eq('tenant_id', tenantId));
  return new Map(rows.map(row => [gpsBranch(row.branch_name), row.policy]));
}

export function selectGpsPolicy(policies, branch, legacy) {
  return normalizeGpsDisciplinePolicy(policies.get(gpsBranch(branch)) ?? policies.get('') ?? legacy);
}

export function matchesGpsEmployee(row, user) {
  return gpsActive(user) && gpsTracking(user) === 'LIVE_TRACKING' && row?.user_id === user.user_id &&
    !!row.tenant_id && row.tenant_id === gpsTenant(user) && !!row.email && lower(row.email) === lower(user.email);
}

export function gpsOffNow(health, now) {
  const age = now - Date.parse(health?.last_checked_at);
  return age >= 0 && age <= GPS_CONFIRMATION_MS && health.network_type !== 'offline' &&
    health.internet_validated !== false && (health.gps_provider_enabled === false || health.location_mode === 'denied');
}

export const healthFields = 'tenant_id,user_id,company,last_checked_at,gps_provider_enabled,location_mode,network_type,internet_validated';
export async function latestGpsHealth(db, row) {
  const rows = await gpsRows(db.from('employee_device_health').select(healthFields)
    .eq('tenant_id', row.tenant_id).eq('user_id', row.user_id).order('last_checked_at', { ascending: false }).limit(1));
  return rows[0] || null;
}

export function gpsSampleEvent(sample) {
  return { ...sample, event_type: 'SAMPLE' };
}

// The existing tracker records changes only. Persist one confirmed OFF snapshot per
// cron interval to distinguish a long outage from a continuous violation.
export async function evaluateDuty(db, row, policy, health, saveSample = false) {
  const now = Date.now();
  const windows = dutyWindows(row, now);
  if (!windows.length || row.out_time || !policy.enabled || policy.exempt_emails.includes(lower(row.email))) return null;
  if (!gpsOffNow(health, now) || health.tenant_id !== row.tenant_id || health.user_id !== row.user_id ||
      Date.parse(health.last_checked_at) < windows.at(-1).start) return null;
  if (saveSample) {
    const { error } = await db.from('attendance_gps_samples').upsert({
      attendance_id: row.id, tenant_id: row.tenant_id, user_id: row.user_id,
      recorded_at: health.last_checked_at, gps_enabled: health.gps_provider_enabled, location_mode: health.location_mode
    }, { onConflict: 'attendance_id,recorded_at', ignoreDuplicates: true });
    if (error) throw error;
  }
  const [events, samples] = await Promise.all([
    gpsPages(() => db.from('employee_telemetry_events').select('event_type,recorded_at')
      .eq('user_id', row.user_id).eq('company', health.company)
      .in('event_type', ['GPS_ON','GPS_OFF','PERM_ALL_TIME','PERM_WHILE_USING','PERM_DENIED','NET_OFFLINE'])
      .gte('recorded_at', row.in_time).order('recorded_at').order('id')),
    gpsPages(() => db.from('attendance_gps_samples').select('recorded_at,gps_enabled,location_mode')
      .eq('tenant_id', row.tenant_id).eq('user_id', row.user_id).eq('attendance_id', row.id).order('recorded_at'))
  ]);
  const stats = computeDutyGpsOffStats({ events: [...events, ...samples.map(gpsSampleEvent)], windows,
    deviceHealth: health, nowMs: now });
  if (!stats.currentlyOff) return null;
  const evaluation = evaluateGpsDiscipline({ trackingPolicy: 'LIVE_TRACKING', email: row.email, policy, stats });
  const confirmedAt = Date.parse(health.last_checked_at);
  return { ...evaluation, serverNowMs: now, confirmedAt, validUntil: confirmedAt + GPS_CONFIRMATION_MS };
}

function normalizeReportingRef(value) {
  if (typeof value === 'string') {
    const clean = value.trim();
    return ['none', 'null', 'undefined'].includes(clean.toLowerCase()) ? '' : clean;
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return '';
  for (const key of ['email', 'emp_official_mail_id', 'work_email', 'user_id', 'emp_name', 'name']) {
    if (typeof value[key] === 'string' && value[key].trim()) return value[key].trim();
  }
  return '';
}

function matchesReportingRef(ref, candidate) {
  const key = lower(ref);
  if (!key) return false;
  const legacyCode = key.match(/\s+-\s+([a-z0-9_-]+)$/i)?.[1];
  const ids = [
    candidate.user_id, candidate.email, candidate.emp_official_mail_id, candidate.module_access?.emp_official_mail_id
  ].map(lower).filter(Boolean);
  if (ids.includes(key)) return true;
  const name = lower(candidate.emp_name || candidate.name || candidate.module_access?.emp_name);
  const code = lower(candidate.emp_id || candidate.emp_code || candidate.module_access?.emp_id || candidate.module_access?.emp_code);
  if (name && key === name) return true;
  if (name && code && key === `${name} - ${code}`) return true;
  if (legacyCode && code && legacyCode === code) return true;
  return false;
}

export function gpsRecipientIds(profiles, employee, stage) {
  const ma = employee.module_access || {};
  const reportingRefs = [...new Set([
    employee.primary_reporting_person, ma.primary_reporting_person,
    employee.secondary_reporting_person, ma.secondary_reporting_person,
    employee.hod_person, ma.hod_person,
    employee.reporting_manager_email, ma.reporting_manager_email, ma.assigned_hod_email
  ].map(normalizeReportingRef).filter(Boolean))];
  const hasAssigned = reportingRefs.length > 0;
  const dept = lower(employee.emp_department || ma.emp_department);
  const ids = new Set();
  for (const u of profiles) {
    if (!gpsActive(u) || !u.user_id || u.user_id === employee.user_id || gpsTenant(u) !== gpsTenant(employee)) continue;
    const role = lower(u.role).replace(/[ _-]/g, '');
    const admin = ['admin','masteradmin','superadmin','owner'].includes(role) || u.module_access?.is_master_admin === true;
    const assigned = reportingRefs.some(ref => matchesReportingRef(ref, u));
    const sameDept = dept && dept === lower(u.emp_department || u.module_access?.emp_department);
    const isManagerOrHod = assigned || (!admin && sameDept && (role === 'hod' || (!hasAssigned && role === 'manager')));
    if (stage >= 3 && (isManagerOrHod || (admin && stage >= 4))) {
      ids.add(u.user_id);
    }
  }
  return [...ids];
}

export async function notifyGps(db, row, user, result, stage, profiles) {
  const { employee, manager } = buildGpsDisciplineAlertCopy({
    stage, empName: row.emp_name || user.emp_name, department: row.department || user.emp_department,
    offMinutes: result.effectiveOffMinutes, offCount: result.offCount, remainingSeconds: result.remainingSeconds,
    remainingMinutes: Math.ceil(result.remainingSeconds / 60), autoEnabled: result.policy.auto_punch_out_enabled,
    timeIST: row.out_time && new Date(row.out_time).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata' })
  });
  const key = 'gps_discipline:' + row.id + ':stage' + (stage === 5 ? '5_auto_out' : stage);
  if (!await claimNotificationEventKey(key, { module: 'attendance', userId: row.user_id, title: employee.title })) return false;
  const send = (users, copy, type) => sendFcmPushToUsers(users, {
    ...copy, company: user.company, tenantId: row.tenant_id,
    data: { type, attendanceId: row.id, stage: String(stage) }
  });
  const jobs = [send([row.user_id], employee, stage === 5 ? 'GPS_AUTO_PUNCH_OUT' : 'GPS_DISCIPLINE_STAGE_' + stage)];
  if (manager) jobs.push((async () => {
    const team = profiles || await gpsPages(() => db.from('user_roles')
      .select('user_id,tenant_id,email,emp_name,name,emp_id,emp_code,emp_official_mail_id,role,emp_department,is_approved,emp_status,module_access')
      .eq('tenant_id', row.tenant_id).order('user_id'));
    const ids = gpsRecipientIds(team, user, stage);
    if (ids.length) return send(ids, manager, stage === 5 ? 'GPS_AUTO_PUNCH_OUT_MGR' : 'GPS_DISCIPLINE_MGR_STAGE_' + stage);
  })());
  const sent = await Promise.allSettled(jobs);
  const totals = sent.reduce((a, job) => ({
    sent: a.sent + (job.value?.sent || 0), failed: a.failed + (job.status === 'rejected' ? 1 : job.value?.failed || 0)
  }), { sent: 0, failed: 0 });
  await finalizeNotificationEventLog(key, totals);
  return totals.sent > 0;
}

// Called only by the authenticated employee action or the secret-protected cron.
// Never accept a client-supplied evaluation or client-selected attendance row.
export async function enforceGps(db, row, user, shift, { cron = false, profiles } = {}) {
  if (!matchesGpsEmployee(row, user) || row.out_time || !row.in_time) return { skipped: true };
  const branch = row.branch_name || user.branch_name || user.module_access?.branch_name;
  const [policies, health] = await Promise.all([readGpsPolicies(db, row.tenant_id), latestGpsHealth(db, row)]);
  const policy = selectGpsPolicy(policies, branch, shift?.gps_discipline_policy);
  const state = await evaluateDuty(db, row, policy, health, cron);
  if (!state) return { skipped: true };
  const view = { ...state, policy: { ...policy, exempt_emails: [] } };
  if (!state.shouldAutoPunchOut && (!cron || !state.stage || (state.policy.auto_punch_out_enabled && !state.remainingSeconds))) return { view };
  const [check, current] = await Promise.all([
    latestGpsHealth(db, row),
    gpsRows(db.from('attendance_records').select('id,updated_at').eq('tenant_id', row.tenant_id)
      .eq('id', row.id).eq('user_id', user.user_id).is('out_time', null))
  ]);
  if (!current.length || current[0].updated_at !== row.updated_at || !gpsOffNow(check, Date.now())) return { skipped: true };
  if (!state.shouldAutoPunchOut) {
    return { view, sent: await notifyGps(db, row, user, state, state.stage, profiles) };
  }
  const now = new Date();
  const off = state.effectiveOffMinutes;
  const minutes = autoOutMinutes(row, now.getTime(), off);
  if (minutes === null || !row.updated_at) return { skipped: true };
  const activeShift = resolveShiftFromPolicy(shift, row.shift_name) || shift;
  const result = evaluateEveningOutPunch(now, new Date(now.getTime() - minutes * 60000), row,
    undefined, row.emp_name, activeShift);
  const tag = '[AUTO_GPS_OFF: GPS OFF ' + off + 'm (' + state.offCount + 'x) at ' +
    now.toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata' }) + ' IST • Pending HOD Review]';
  const old = String(row.remarks || '').replace(/\[SessionStart:\s*[^\]]+\]/g, '').trim();
  const ledger = { ...row.gps_duty_sessions, start: dutyWindows(row, now.getTime()).at(-1).start, deducted: off };
  const { data, error } = await db.from('attendance_records').update({
    out_time: now.toISOString(), updated_at: now.toISOString(), out_method: 'AUTO_GPS_OFF',
    out_location: 'Auto Punch-Out (GPS OFF ' + off + 'm)', gps_duty_sessions: ledger,
    total_working_minutes: minutes, status: result.status || row.status,
    remarks: [old, result.remarks, tag].filter(Boolean).join(' ')
  }).eq('tenant_id', row.tenant_id).eq('id', row.id).eq('user_id', row.user_id)
    .eq('updated_at', row.updated_at).is('out_time', null).select('*').maybeSingle();
  if (error) throw error;
  if (!data) return { skipped: true };
  let sent = false;
  try {
    sent = await notifyGps(db, data, user, state, 5, profiles);
  } catch (error) {
    console.warn('[gps] Saved automatic punch, notification failed', error?.message);
  }
  return { record: data, sent };
}
