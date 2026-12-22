import { NextResponse } from 'next/server';
import { createClient as createSupabaseClient } from '@supabase/supabase-js';
import { createClient as createServerAuthClient } from '@/utils/supabase/server';
import {
  getTodayUserAttendanceStatus,
  getActiveFieldVisit,
  getFieldTasksForUser,
  getUserCompletedVisitsToday,
} from '@/app/actions/fieldTasks';
import { getPublishedForms } from '@/app/actions/fieldFormStudio';

export const dynamic = 'force-dynamic';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isUuid = (v) => Boolean(v && UUID_REGEX.test(String(v).trim()));

function getAdminClient() {
  return createSupabaseClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY
  );
}

/**
 * Authenticated Field Executive App bootstrap endpoint.
 * Runs outside Next.js Server Action FIFO queue so attendance status and field cockpit data load in parallel (<300ms).
 */
export async function POST(request) {
  try {
    const authClient = await createServerAuthClient();
    const { data: { user }, error: authError } = await authClient.auth.getUser();
    if (authError || !user) {
      return NextResponse.json(
        { success: false, error: 'Unauthorized' },
        { status: 401, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    const body = await request.json().catch(() => ({}));
    const requestedUserId = isUuid(body?.userId) ? String(body.userId).trim() : user.id;
    const requestedEmail = typeof body?.userEmail === 'string' ? body.userEmail.trim() : '';
    const company = typeof body?.company === 'string' && body.company.trim() ? body.company.trim() : 'TNT00001';
    const attendanceOnly = Boolean(body?.attendanceOnly);

    let effectiveUserId = user.id;
    let effectiveEmail = user.email || requestedEmail || '';
    const admin = getAdminClient();

    if (requestedUserId !== user.id) {
      const { data: callerRole } = await admin
        .from('user_roles')
        .select('role, module_access')
        .eq('user_id', user.id)
        .limit(1)
        .maybeSingle();

      const roleLower = String(callerRole?.role || '').trim().toLowerCase();
      const isSupervisor =
        ['masteradmin', 'master_admin', 'admin', 'superadmin', 'hr', 'manager', 'hod'].includes(roleLower) ||
        callerRole?.module_access?.is_master_admin === true ||
        String(user.email || '').trim().toLowerCase() === 'supujacreations@gmail.com';

      if (isSupervisor) {
        effectiveUserId = requestedUserId;
        effectiveEmail = requestedEmail || '';
      }
    }

    const buildAccessPolicy = (roleRow) => {
      const ma = roleRow?.module_access && typeof roleRow.module_access === 'object' ? roleRow.module_access : {};
      return {
        userRole: roleRow?.role || '',
        trackingPolicy: roleRow?.tracking_policy || ma?.tracking_policy || 'PUNCH_ONLY',
        isMasterAdmin: ma?.is_master_admin === true,
        allowedPlatforms: ma?.allowed_platforms || null,
        attendancePlatforms: ma?.attendance?.platforms || null,
        myAttendancePlatforms: ma?.attendance?.sub_items?.my_attendance?.platforms || null,
      };
    };

    const effectiveRolePromise = admin
      .from('user_roles')
      .select('role, tracking_policy, module_access')
      .eq('user_id', effectiveUserId)
      .limit(1)
      .maybeSingle();

    if (attendanceOnly) {
      const [attendance, roleQueryRes] = await Promise.all([
        getTodayUserAttendanceStatus(effectiveUserId, effectiveEmail),
        effectiveRolePromise,
      ]);
      const accessPolicy = buildAccessPolicy(roleQueryRes?.data || null);
      return NextResponse.json(
        { success: true, attendance, accessPolicy, syncedAt: new Date().toISOString() },
        { status: 200, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    const [attRes, activeRes, tasksRes, visitsRes, formsRes, roleRes] = await Promise.allSettled([
      getTodayUserAttendanceStatus(effectiveUserId, effectiveEmail),
      getActiveFieldVisit(effectiveUserId, company),
      getFieldTasksForUser(effectiveUserId),
      getUserCompletedVisitsToday(effectiveUserId, company),
      getPublishedForms(company),
      effectiveRolePromise,
    ]);

    const accessPolicy = buildAccessPolicy(
      roleRes.status === 'fulfilled' ? roleRes.value?.data || null : null
    );

    return NextResponse.json(
      {
        success: true,
        attendance: attRes.status === 'fulfilled' ? attRes.value : null,
        accessPolicy,
        activeVisit: activeRes.status === 'fulfilled' ? activeRes.value : null,
        tasks: tasksRes.status === 'fulfilled' && Array.isArray(tasksRes.value) ? tasksRes.value : [],
        completedVisits: visitsRes.status === 'fulfilled' && Array.isArray(visitsRes.value) ? visitsRes.value : [],
        forms: formsRes.status === 'fulfilled' && Array.isArray(formsRes.value) ? formsRes.value : [],
        syncedAt: new Date().toISOString(),
      },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    console.error('Field mobile bootstrap API error:', err);
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to bootstrap field console' },
      { status: 500, headers: { 'Cache-Control': 'no-store' } }
    );
  }
}
