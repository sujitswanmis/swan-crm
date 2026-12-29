import { NextResponse } from 'next/server';
import { getAdminClient } from '@/utils/supabase/adminClient';
import { getTenantAttendancePolicy } from '@/app/actions/attendance';
import { getTodayDateString } from '@/utils/attendanceUtils';
import {
  enforceGps, gpsOffNow, gpsPages, healthFields, matchesGpsEmployee, readGpsPolicies, selectGpsPolicy
} from '@/lib/attendanceGpsDiscipline';
import { loadTrackingFacts, monitorGap } from '@/lib/attendanceTrackingIntegrity';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

async function runGpsDisciplineSweep(db) {
  const today = getTodayDateString();
  const rows = await gpsPages(() => db.from('attendance_records').select('*')
    .eq('attendance_date', today).not('in_time', 'is', null).is('out_time', null)
    .not('user_id', 'is', null).order('id'));
  const totals = { checked: rows.length, liveChecked: 0, alertsSent: 0, autoPunchedOut: 0, failed: 0 };
  const shifts = new Map();
  const policyCache = new Map();
  for (let i = 0; i < rows.length; i += 80) {
    const batch = rows.slice(i, i + 80);
    const ids = batch.map(r => r.user_id);
    const [users, devices] = await Promise.all([
      gpsPages(() => db.from('user_roles')
        .select('user_id,email,role,emp_name,emp_department,tenant_id,company,branch_name,is_approved,tracking_policy,module_access,emp_status,primary_reporting_person,secondary_reporting_person,hod_person')
        .in('user_id', ids).order('user_id')),
      gpsPages(() => db.from('employee_device_health').select(healthFields).in('user_id', ids).order('id'))
    ]);
    const profiles = new Map(users.map(u => [u.user_id, u]));
    const pending = batch.filter(row => {
      if (!matchesGpsEmployee(row, profiles.get(row.user_id))) return false;
      totals.liveChecked++;
      return true;
    });
    // A monitoring outage must not disable the existing confirmed-GPS policy.
    let facts = new Map();
    try {
      facts = await loadTrackingFacts(db, pending.map(row => row.id));
    } catch (error) {
      totals.failed++;
      console.warn('[tracking] Facts unavailable', error?.message);
    }
    for (let j = 0; j < pending.length; j += 6) {
      await Promise.all(pending.slice(j, j + 6).map(async row => {
        try {
          const user = profiles.get(row.user_id);
          const branch = row.branch_name || user.branch_name || user.module_access?.branch_name || '';
          const key = row.tenant_id + ':' + branch;
          if (!shifts.has(key)) shifts.set(key, getTenantAttendancePolicy(row.tenant_id, user.company, branch));
          const shift = await shifts.get(key);
          if (!shift?.success || !shift.data) throw new Error('Shift unavailable');
          const health = devices.filter(h => h.tenant_id === row.tenant_id && h.user_id === row.user_id)
            .sort((a,b) => Date.parse(b.last_checked_at) - Date.parse(a.last_checked_at))[0];
          if (gpsOffNow(health, Date.now())) {
            const result = await enforceGps(db, row, user, shift.data, { cron: true });
            if (result.record) totals.autoPunchedOut++;
            if (result.sent) totals.alertsSent++;
            if (result.record) return;
          }
          if (!facts.has(row.id)) return;
          if (!policyCache.has(row.tenant_id)) policyCache.set(row.tenant_id, readGpsPolicies(db, row.tenant_id));
          const policy = selectGpsPolicy(await policyCache.get(row.tenant_id), branch, shift.data.gps_discipline_policy);
          const sends = await monitorGap(db, row, user, policy, facts.get(row.id), health);
          if (sends) totals.alertsSent++;
        } catch (error) {
          totals.failed++;
          console.warn('[gps] Duty evaluation skipped', error?.message);
        }
      }));
    }
  }
  return totals;
}

export async function GET(request) {
  const secret = String(process.env.CRON_SECRET || '').trim();
  if (!secret || request.headers.get('authorization') !== 'Bearer ' + secret) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }
  try {
    const result = await runGpsDisciplineSweep(getAdminClient());
    return NextResponse.json({ success: !result.failed, ...result }, { status: result.failed ? 503 : 200 });
  } catch (error) {
    console.warn('[gps] Cron failed', error?.message);
    return NextResponse.json({ success: false, error: 'GPS data unavailable' }, { status: 503 });
  }
}

export async function POST(request) {
  return GET(request);
}
