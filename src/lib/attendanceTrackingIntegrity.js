import 'server-only';
import { dutyWindows, isGpsDisciplineApplicable } from '@/utils/gpsDisciplinePolicy';
import {
  gpsActive, gpsOffNow, gpsPages, gpsRecipientIds, gpsRows, gpsTenant, gpsTracking,
  matchesGpsEmployee, readGpsPolicies, selectGpsPolicy
} from '@/lib/attendanceGpsDiscipline';
import { claimNotificationEventKey, finalizeNotificationEventLog, sendFcmPushToUsers } from '@/utils/fcmPushSender';
import { getTodayDateString } from '@/utils/attendanceUtils';

const uuid = value => /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(String(value));
const iso = ms => new Date(ms).toISOString();
const own = (row, user, policy) => matchesGpsEmployee(row, user) && isGpsDisciplineApplicable({
  trackingPolicy: gpsTracking(user), email: user.email, policy
}).applicable;

export async function loadTrackingFacts(db, ids) {
  if (!ids.length) return new Map();
  const list = await gpsRows(db.rpc('attendance_tracking_facts', { p_ids: ids }));
  return new Map(list.map(f => [f.attendance_id, f]));
}

// Offline batches can span several punches or arrive after punch-out. A stale
// fix by itself is not permission to persist an off-duty location.
export async function verifiedPingWindows(db, uid, pings, now) {
  const days = [...new Set(pings.map(p => Date.parse(p?.recorded_at))
    .filter(t => Number.isFinite(t) && t > 0 && t <= now)
    .map(t => iso(t + 19800000).slice(0,10)))];
  if (!days.length) return [];
  const [user] = await gpsRows(db.from('user_roles')
    .select('user_id,tenant_id,email,is_approved,tracking_policy,module_access,role,emp_status').eq('user_id',uid).limit(1));
  if (!gpsTenant(user) || !gpsActive(user) || gpsTracking(user) !== 'LIVE_TRACKING') return [];
  const rows = await gpsRows(db.from('attendance_records')
    .select('user_id,tenant_id,email,attendance_date,in_time,out_time,gps_duty_sessions,remarks')
    .eq('tenant_id',gpsTenant(user)).eq('user_id',uid).in('attendance_date',days));
  return rows.filter(r => matchesGpsEmployee(r,user)).flatMap(r => {
    const end = Math.min(now, Date.parse(r.attendance_date + 'T00:00:00+05:30') + 86400000 - 1);
    return dutyWindows(r,end);
  });
}

export function trackingGap(row, fact, health, policy, now) {
  const session = dutyWindows(row, now).at(-1);
  if (!session || !fact || row.out_time || !policy.enabled ||
      (!policy.tracking_missing_enabled && !policy.device_check_enabled)) return null;
  const time = value => {
    const t = Date.parse(value);
    return t >= session.start && t <= now ? t : session.start;
  };
  const fix = time(fact.last_fix);
  const heartbeat = time(health?.last_checked_at);
  const contact = Math.max(fix, heartbeat);
  const gap = Math.floor((now - fix) / 60000);
  const offline = Math.floor((now - contact) / 60000);
  const levels = [policy.alert_1_minutes, policy.alert_2_minutes, policy.alert_3_minutes,
    policy.alert_4_minutes, policy.auto_punch_out_minutes];
  // A heartbeat without coordinates never resets a location gap.
  const stage = policy.tracking_missing_enabled ? levels.filter(m => gap >= m).length : 0;
  const kind = offline >= levels[0] ? 'DEVICE_SILENT' : 'LOCATION_MISSING';
  return { kind, stage, gap, offline, since: iso(fix), session: session.start,
    desktopActive: time(fact.last_desktop) > fix, mock: time(fact.last_mock) > session.start };
}

async function record(db, row, key, kind, stage, details, at = Date.now()) {
  const { error } = await db.from('attendance_tracking_events').upsert({
    attendance_id: row.id, tenant_id: row.tenant_id, user_id: row.user_id,
    event_key: key, kind, stage, occurred_at: iso(at), details
  }, { onConflict: 'tenant_id,attendance_id,event_key', ignoreDuplicates: true });
  if (error) throw error;
}

async function dispatch(db, row, user, info, key, localShown) {
  const { stage, kind, gap } = info;
  const label = kind === 'DEVICE_SILENT' ? 'Device update missing' :
    kind === 'MOCK_FLAG' ? 'Mock location reported' : kind === 'DEVICE_CHANGED' ? 'New app installation' : 'Location update missing';
  const audience = stage >= 3 ? await gpsPages(() => db.from('user_roles')
    .select('user_id,tenant_id,email,emp_name,name,emp_id,emp_code,emp_official_mail_id,role,emp_department,is_approved,emp_status,module_access')
    .eq('tenant_id', row.tenant_id).order('user_id')) : [];
  const leads = gpsRecipientIds(audience, user, stage);
  const title = stage === 5 ? 'Tracking review required' : 'Tracking alert ' + stage + '/4';
  const suffix = gap == null ? '' : ' • ' + gap + ' min';
  const send = async (ids, manager) => {
    if (!ids.length) return 0;
    const eventKey = 'attendance_tracking:' + row.id + ':' + key + (manager ? ':team' : ':self');
    if (!await claimNotificationEventKey(eventKey, { module: 'attendance', title, userId: user.user_id })) return 0;
    let res;
    try {
      res = await sendFcmPushToUsers(ids, {
        title: manager ? title + ' • ' + row.emp_name : title, company: user.company, tenantId: row.tenant_id,
        body: label + suffix + (manager ? '. Please review. No automatic deduction.' : '. GPS, internet aur app permissions check karein.'),
        tag: 'tracking-' + row.id + '-' + stage, url: manager ? '/attendance/team_report' : '/attendance/my_attendance',
        data: { type: 'TRACKING_GAP', stage: String(stage), attendanceId: row.id }
      });
    } catch { res = { sent: 0, failed: ids.length }; }
    await finalizeNotificationEventLog(eventKey, res);
    await record(db, row, key + (manager ? ':team' : ':employee'), 'PUSH_RESULT', stage,
      { recipient: manager ? (stage >= 4 ? 'Manager/HOD/Admin' : 'Manager/HOD') : 'Employee',
        sent: res.sent || 0, failed: res.failed ?? (res.success === false ? ids.length : 0) });
    return res.sent || 0;
  };
  const [employee, team] = await Promise.all([send(localShown ? [] : [row.user_id], false), send(leads, true)]);
  return employee + team;
}

export async function monitorGap(db, row, user, policy, fact, health) {
  if (!own(row, user, policy)) return 0;
  const info = trackingGap(row, fact, health, policy, Date.now());
  if (!info || (fact.has_events === false && !info.stage && !info.mock)) return 0;
  const base = String(info.session);
  const history = await gpsRows(db.from('attendance_tracking_events').select('event_key,kind,stage,occurred_at,details')
    .eq('tenant_id', row.tenant_id).eq('attendance_id', row.id).gte('occurred_at', iso(info.session))
    .order('occurred_at', { ascending: false }).limit(100));
  const latest = history.find(e => ['DEVICE_SILENT','LOCATION_MISSING','RECOVERED'].includes(e.kind));
  if (latest && latest.kind !== 'RECOVERED' && Date.parse(info.since) > Date.parse(latest.occurred_at)) {
    await record(db, row, latest.event_key + ':end', 'RECOVERED', 0, { since: latest.details.since }, Date.parse(info.since));
  }
  const reviews = policy.device_check_enabled ? ['MOCK_FLAG','DEVICE_CHANGED'].filter(kind =>
    ((kind === 'MOCK_FLAG' && info.mock) || history.some(e => e.kind === kind)) &&
    !history.some(e => e.event_key === base + ':' + kind)) : [];
  const prefix = base + ':' + info.since + ':' + info.stage;
  const sentTo = target => history.some(e => e.event_key === prefix + ':' + target && e.details?.sent > 0);
  const done = sentTo('employee') && (info.stage < 3 || sentTo('team'));
  if (!reviews.length && (done || !info.stage || gpsOffNow(health, Date.now()))) return 0;
  // Recheck punch, phone and latest fix immediately before sending.
  const [active, latestFacts, phones] = await Promise.all([
    gpsRows(db.from('attendance_records').select('id,updated_at').eq('id',row.id).eq('tenant_id',row.tenant_id)
      .eq('user_id',row.user_id).is('out_time', null)),
    loadTrackingFacts(db, [row.id]),
    gpsRows(db.from('employee_device_health').select('last_checked_at,gps_provider_enabled,location_mode,network_type,internet_validated')
      .eq('user_id',row.user_id).eq('tenant_id',row.tenant_id).order('last_checked_at',{ascending:false}).limit(1))
  ]);
  if (!active.length || active[0].updated_at !== row.updated_at) return 0;
  const check = trackingGap(row, latestFacts.get(row.id), phones[0], policy, Date.now());
  if (!check) return 0;
  let sent = 0;
  for (const review of reviews) {
    const key = base + ':' + review;
    await record(db, row, key, 'REVIEW_REQUIRED', 5, { reason: review });
    sent += await dispatch(db, row, user, { stage: 5, kind: review }, key, false);
  }
  if (!check.stage || check.since !== info.since || gpsOffNow(phones[0], Date.now()) ||
      (done && check.stage === info.stage)) return sent;
  const key = base + ':' + check.since + ':' + check.stage;
  const localShown = history.some(e => e.kind === 'LOCAL_POSTED' && e.details?.reason !== 'GPS' && e.stage === check.stage &&
    Date.parse(e.occurred_at) >= Date.parse(check.since));
  // Recovery changes the event key. Rate-limit only successful employee gap
  // notices for this stage, independently of manager and review messages.
  const now = Date.now();
  // Older sends may be buried under batches of newly synced device events.
  const reminders = history.length === 100 && Date.parse(history.at(-1).occurred_at) > now - 15 * 60000
    ? await gpsPages(() => db.from('attendance_tracking_events').select('event_key,kind,stage,occurred_at,details')
      .eq('tenant_id', row.tenant_id).eq('attendance_id', row.id).eq('stage', check.stage)
      .in('kind', ['LOCAL_POSTED', 'PUSH_RESULT']).gte('occurred_at', iso(Math.max(check.session, now - 15 * 60000)))
      .order('occurred_at').order('event_key'))
    : history;
  const recentReminder = reminders.some(e => {
    const age = now - Date.parse(e.occurred_at);
    if (e.stage !== check.stage || !(age >= 0 && age < 15 * 60000)) return false;
    if (e.kind === 'LOCAL_POSTED') return ['MISSING', 'OFFLINE'].includes(e.details?.reason);
    return e.kind === 'PUSH_RESULT' && e.details?.recipient === 'Employee' && e.details.sent > 0 &&
      e.event_key.startsWith(base + ':') && e.event_key.endsWith(':' + check.stage + ':employee');
  });
  await record(db, row, key, check.kind, check.stage, check);
  return sent + await dispatch(db, row, user, check, key, localShown || recentReminder);
}

const localKinds = new Set(['GPS_OFF','GPS_ON','PERM_DENIED','PERM_RESTORED','OFFLINE','ONLINE',
  'SERVICE_STOPPED','SERVICE_STARTED','LOCAL_POSTED','LOCAL_BLOCKED','FIX_MISSING','FIX_RESTORED',
  'CLOCK_CHANGED','REBOOT','MOCK_FLAG','BACKGROUND_LIMITED','BACKGROUND_RESTORED',
  'BATTERY_RESTRICTED','BATTERY_RESTORED','NOTIFICATIONS_OFF','NOTIFICATIONS_ON','NOTIFICATION_OPENED']);

// Device reports are evidence for review only. Never convert them into server GPS_OFF time.
export async function syncIntegrity(db, uid, client) {
  if (!uuid(client?.installation)) return null;
  const [user] = await gpsRows(db.from('user_roles').select('user_id,tenant_id,email,is_approved,tracking_policy,module_access,role,branch_name,emp_status')
    .eq('user_id', uid).limit(1));
  const tenant = gpsTenant(user);
  const disabled = { active: false, accepted: [] };
  if (!tenant || !gpsActive(user) || gpsTracking(user) !== 'LIVE_TRACKING') return disabled;
  const events = Array.isArray(client.events) ? client.events.slice(0, 40) : [];
  const old = [...new Set(events.map(e => e?.attendanceId).filter(uuid))];
  const [policies, today, past] = await Promise.all([
    readGpsPolicies(db, tenant),
    gpsRows(db.from('attendance_records').select('id,tenant_id,user_id,email,branch_name,in_time,out_time,gps_duty_sessions,remarks')
      .eq('user_id', uid).eq('tenant_id',tenant).eq('attendance_date', getTodayDateString()).is('out_time',null).not('in_time','is',null)),
    old.length ? gpsRows(db.from('attendance_records').select('id,tenant_id,user_id,email,branch_name,in_time,out_time,gps_duty_sessions,remarks')
      .eq('user_id',uid).eq('tenant_id',tenant).in('id',old)) : []
  ]);
  const now = Date.now();
  const accepted = [];
  const pending = [];
  for (const e of events) {
    const duty = past.find(r => r.id === e?.attendanceId);
    if (!duty || !uuid(e.id) || !localKinds.has(e.kind) || !Number.isSafeInteger(e.time) ||
        !own(duty,user,selectGpsPolicy(policies, duty.branch_name || user.branch_name || user.module_access?.branch_name)) ||
        !dutyWindows(duty, now).some(w => e.time >= w.start && e.time <= w.end)) continue;
    pending.push({ tenant_id: tenant, attendance_id: duty.id, user_id: uid, event_key: 'local:' + e.id,
      kind: e.kind, stage: Number.isInteger(e.stage) && e.stage >= 0 && e.stage <= 5 ? e.stage : 0,
      occurred_at: iso(e.time), details: { source: 'Android', reason: ['GPS','MISSING','OFFLINE'].includes(e.reason) ? e.reason : null } });
    accepted.push(e.id);
  }
  if (pending.length) {
    const { error } = await db.from('attendance_tracking_events').upsert(pending,
      { onConflict:'tenant_id,attendance_id,event_key', ignoreDuplicates:true });
    if (error) throw error;
  }
  const row = today[0];
  if (!row || today.length !== 1) return { ...disabled, accepted };
  const policy = selectGpsPolicy(policies, row.branch_name || user.branch_name || user.module_access?.branch_name);
  const session = dutyWindows(row, now).at(-1);
  if (!session || !own(row, user, policy)) return { ...disabled, accepted };
  if (policy.device_check_enabled) {
    const devices = () => gpsRows(db.from('attendance_tracking_devices').select('installation')
      .eq('tenant_id',tenant).eq('user_id',uid));
    let [device] = await devices();
    if (!device) {
      const { error } = await db.from('attendance_tracking_devices').upsert({
        tenant_id:tenant, user_id:uid, installation:client.installation
      }, { onConflict:'tenant_id,user_id', ignoreDuplicates:true });
      if (error) throw error;
      [device] = await devices();
    }
    if (device && device.installation !== client.installation) {
      await record(db,row,'installation:' + session.start,'DEVICE_CHANGED',0,{ source:'Android' });
    }
  }
  const expires = Date.parse(getTodayDateString() + 'T00:00:00+05:30') + 86400000;
  return { active: policy.local_alerts_enabled, accepted, attendanceId: row.id, sessionStart:session.start,
    serverTime:now, expires, missing:policy.tracking_missing_enabled, maxOff:policy.max_off_count,
    limits:[policy.alert_1_minutes,policy.alert_2_minutes,policy.alert_3_minutes,policy.alert_4_minutes,policy.auto_punch_out_minutes] };
}
