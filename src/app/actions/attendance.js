'use server';

import { createClient as createSupabaseClient } from '@supabase/supabase-js';
import { headers } from 'next/headers';
import { createClient as createSessionClient } from '@/utils/supabase/server';
import { getHodTeam, getReportingTeam } from '@/utils/reportingHierarchy';
import { logAuditAction } from './audit';
import { 
  getTodayDateString, 
  getIstDateParts,
  calculateMinutesBetween, 
  formatMinutesToHours,
  evaluateMorningInPunch,
  evaluateEveningOutPunch,
  calculateMonthlyShortLeaveUsage,
  SHIFT_RULES,
  getPolicyBoundaries,
  parseTimeToSeconds,
  formatSecondsToTime,
  resolveShiftFromPolicy,
  matchShiftForPunch
} from '@/utils/attendanceUtils';
import { calculateDistanceMeters } from '@/utils/geoAttendance';
import {
  DEFAULT_GPS_DISCIPLINE_POLICY,
  normalizeGpsDisciplinePolicy,
  computeDutyGpsOffStats,
  evaluateGpsDiscipline,
  dutyWindows,
  nextDutySession
} from '@/utils/gpsDisciplinePolicy';
import {
  PLATFORM_ACCESS_OPTIONS,
  checkIsMasterAdmin,
  getActiveClientPlatformKey,
  isUserPlatformAllowed,
  isPlatformEntryAllowed
} from '@/utils/permissionUtils';
import {
  enforceGps, gpsActive, gpsBranch, gpsPages, gpsRows, gpsSampleEvent, gpsTenant, gpsTracking,
  matchesGpsEmployee, readGpsPolicies, selectGpsPolicy
} from '@/lib/attendanceGpsDiscipline';
import fs from 'fs/promises';
import path from 'path';
import crypto from 'crypto';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isValidUuid(id) {
  return typeof id === 'string' && UUID_REGEX.test(id);
}

function ensureUuid(id) {
  if (isValidUuid(id)) return id;
  return crypto.randomUUID();
}

async function fetchAllPaginatedRows(buildQuery, pageSize = 1000) {
  const rows = [];
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await buildQuery().range(offset, offset + pageSize - 1);
    if (error) return { data: rows, error };
    if (!Array.isArray(data) || data.length === 0) break;
    rows.push(...data);
    if (data.length < pageSize) break;
  }
  return { data: rows, error: null };
}

function cleanAttendanceRecordForDb(rec, tenantId = DEFAULT_TENANT_ID) {
  // Normalize status for database constraint compliance
  // Postgres check constraint allows: ('PRESENT', 'HALF_DAY', 'LATE', 'MISSED_PUNCH', 'REGULARIZED', 'ABSENT', 'ON_LEAVE')
  let dbStatus = rec.status || 'PRESENT';
  let dbRemarks = rec.remarks || null;

  if (rec.status === 'WEEK_OFF' || rec.status === 'WO') {
    dbStatus = 'ON_LEAVE';
    if (!dbRemarks || !dbRemarks.includes('[WEEK_OFF]')) {
      dbRemarks = dbRemarks ? `[WEEK_OFF] ${dbRemarks}` : '[WEEK_OFF] Week Off';
    }
  } else if (rec.status === 'LWP') {
    dbStatus = 'ON_LEAVE';
    if (!dbRemarks || !dbRemarks.includes('[LWP]')) {
      dbRemarks = dbRemarks ? `[LWP] ${dbRemarks}` : '[LWP] Leave Without Pay';
    }
  } else if (rec.status === 'CPL') {
    dbStatus = 'ON_LEAVE';
    if (!dbRemarks || !dbRemarks.includes('[CPL]')) {
      dbRemarks = dbRemarks ? `[CPL] ${dbRemarks}` : '[CPL] Compensatory Off';
    }
  }

  const isNoPunch = rec.status === 'WEEK_OFF' || rec.status === 'WO' || rec.status === 'LWP' || rec.status === 'CPL' || (rec.status === 'ABSENT' && !rec.in_time && !rec.out_time);

  return {
    id: ensureUuid(rec.id),
    tenant_id: rec.tenant_id || tenantId,
    user_id: rec.user_id && isValidUuid(rec.user_id) ? rec.user_id : null,
    emp_code: rec.emp_code || '',
    emp_name: rec.emp_name || '',
    email: (rec.email || '').trim().toLowerCase(),
    department: rec.department || '',
    attendance_date: rec.attendance_date,
    in_time: isNoPunch ? null : (rec.in_time || null),
    out_time: isNoPunch ? null : (rec.out_time || null),
    in_location: isNoPunch ? null : (rec.in_location || 'Office Web Terminal'),
    out_location: isNoPunch ? null : rec.out_location || null,
    in_method: isNoPunch ? 'MANUAL_CORRECTION' : (rec.in_method || 'WEB_PUNCH'),
    out_method: isNoPunch ? null : rec.out_method || null,
    total_working_minutes: isNoPunch ? 0 : (rec.total_working_minutes || 0),
    status: dbStatus,
    short_leave_type: rec.short_leave_type || 'NONE',
    is_grace_applied: !!rec.is_grace_applied,
    shift_name: rec.shift_name || 'Regular Shift',
    is_regularized: (rec.status === 'WEEK_OFF' || rec.status === 'WO' || rec.status === 'LWP' || rec.status === 'ABSENT') ? false : !!rec.is_regularized,
    regularization_id: rec.regularization_id && isValidUuid(rec.regularization_id) ? rec.regularization_id : null,
    branch_name: rec.branch_name || null,
    ...(rec.gps_duty_sessions ? { gps_duty_sessions: rec.gps_duty_sessions } : {}),
    remarks: dbRemarks,
    created_at: rec.created_at || new Date().toISOString(),
    updated_at: rec.updated_at || new Date().toISOString()
  };
}

function cleanRequestForDb(req, tenantId = DEFAULT_TENANT_ID) {
  return {
    id: ensureUuid(req.id),
    tenant_id: req.tenant_id || tenantId,
    user_id: req.user_id && isValidUuid(req.user_id) ? req.user_id : null,
    emp_code: req.emp_code || '',
    emp_name: req.emp_name || '',
    email: (req.email || '').trim().toLowerCase(),
    department: req.department || '',
    attendance_date: req.attendance_date,
    request_type: req.request_type,
    current_in_time: req.current_in_time || null,
    current_out_time: req.current_out_time || null,
    requested_in_time: req.requested_in_time || null,
    requested_out_time: req.requested_out_time || null,
    reason_type: req.reason_type,
    reason_details: req.reason_details,
    assigned_hod_email: req.assigned_hod_email || null,
    assigned_hod_name: req.assigned_hod_name || 'HOD / Manager',
    status: req.status || 'PENDING',
    action_by_user_id: req.action_by_user_id && isValidUuid(req.action_by_user_id) ? req.action_by_user_id : null,
    action_by_name: req.action_by_name || null,
    action_by_email: req.action_by_email || null,
    action_at: req.action_at || null,
    action_remarks: req.action_remarks || null,
    created_at: req.created_at || new Date().toISOString(),
    updated_at: req.updated_at || new Date().toISOString()
  };
}

// Some workspaces still use the original attendance schema. Retry only missing
// optional shift columns; never hide other database errors or overwrite a punch.
async function persistAttendancePunch(adminClient, record, tenantId, existingDb, punchType, isMultiRePunch = false) {
  const payload = cleanAttendanceRecordForDb(record, tenantId);
  const optionalColumns = ['short_leave_type', 'is_grace_applied', 'shift_name', 'branch_name', 'gps_duty_sessions'];
  try {
    for (let attempt = 0; attempt <= optionalColumns.length; attempt++) {
      let query;
      if (existingDb?.id) {
        let updateQuery = adminClient.from('attendance_records').update(payload)
          .eq('id', existingDb.id);
        if (isMultiRePunch) {
          // Multi-punch re-entry: in_time was set during punch #1, out_time is being cleared
        } else {
          updateQuery = updateQuery.is(punchType === 'IN' ? 'in_time' : 'out_time', null);
        }
        query = updateQuery;
      } else if (punchType === 'OUT') {
        query = adminClient.from('attendance_records').update(payload)
          .ilike('email', payload.email)
          .eq('attendance_date', payload.attendance_date)
          .is('out_time', null);
      } else {
        query = adminClient.from('attendance_records').upsert(payload, {
          onConflict: 'email,attendance_date', ignoreDuplicates: true
        });
      }
      const { data, error } = await query.select().maybeSingle();
      if (error) {
        const missingColumn = ['PGRST204', '42703'].includes(error.code)
          && optionalColumns.find(column => Object.hasOwn(payload, column)
            && new RegExp(`\\b${column}\\b`).test(error.message || ''));
        if (!missingColumn) return { error };
        delete payload[missingColumn];
        continue;
      }
      if (data) return { data: { ...record, ...data } };

      // A concurrent tab/device may have saved first. Return its original times.
      const current = await adminClient.from('attendance_records').select('*')
        .ilike('email', payload.email)
        .eq('attendance_date', payload.attendance_date)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      if (current.error) return { error: current.error };
      if (current.data?.[punchType === 'IN' ? 'in_time' : 'out_time'] || (isMultiRePunch && current.data?.in_time)) {
        return { data: current.data, alreadyPunched: true };
      }
      return { error: new Error('Attendance save was not confirmed. Please retry.') };
    }
    return { error: new Error('Attendance schema could not be verified. Please retry.') };
  } catch (error) {
    return { error };
  }
}

let cachedAdminClient = null;
let cachedAdminClientKey = '';

const getAdminClient = () => {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  const cacheKey = `${url}::${key}`;
  if (cachedAdminClient && cachedAdminClientKey === cacheKey) {
    return cachedAdminClient;
  }
  cachedAdminClient = createSupabaseClient(url, key);
  cachedAdminClientKey = cacheKey;
  return cachedAdminClient;
};

const DEFAULT_TENANT_ID = '00000000-0000-0000-0000-000000000001';
const ATTENDANCE_FILE_PATH = path.join(process.cwd(), 'src', 'config', 'attendance_data.json');
const POLICIES_FILE_PATH = path.join(process.cwd(), 'src', 'config', 'tenant_attendance_policies.json');

const DEFAULT_ATTENDANCE_POLICIES = {
  '00000000-0000-0000-0000-000000000001': {
    tenant_id: '00000000-0000-0000-0000-000000000001',
    company_name: 'New Swan Group',
    policy_version: 'v2.4',
    shift_name: 'Regular Shift (NSMLR / New Swan Group)',
    start_time: '09:00',
    end_time: '18:30',
    grace_minutes: 5,
    short_leave_total_monthly: 4,
    max_short_leave_per_day: 1,
    short_leave_1_name: '20-Minute Short Leave',
    short_leave_1_minutes: 20,
    short_leave_1_quota: 2,
    short_leave_2_name: '2-Hour Short Leave',
    short_leave_2_minutes: 120,
    short_leave_2_quota: 2,
    min_half_day_minutes: 270,
    min_full_day_minutes: 450,
    half_day_deduction_credit: 0.5,
    absent_deduction_credit: 0,
    enable_short_leaves: true,
    enable_voice_alerts: true,
    policy_notes: 'Official attendance guidelines for New Swan Group / NSMLR employees. 5-min morning grace period (09:00 - 09:05:59). Maximum 1 short leave per calendar day.',
    leave_policy: {
      enable_min_weekly_days_for_sunday: false,
      min_weekly_working_days: 3,
      enable_sandwich_rule: true,
      sandwich_mode: 'UNAPPROVED_ONLY',
      cl_quota_annual: 8,
      sl_quota_annual: 6,
      el_quota_annual: 15,
      el_lockin_months: 12,
      el_validity_years: 3,
      el_encashable: true
    },
    updated_by: 'system_default'
  },
  '0a37b8e8-1c28-4e19-8891-951fc3f8f8af': {
    tenant_id: '0a37b8e8-1c28-4e19-8891-951fc3f8f8af',
    company_name: 'SuPuja Creations',
    policy_version: 'v1.0',
    shift_name: 'SuPuja General Shift',
    start_time: '09:00',
    end_time: '18:30',
    grace_minutes: 5,
    short_leave_total_monthly: 4,
    max_short_leave_per_day: 1,
    short_leave_1_name: '20-Minute Short Leave',
    short_leave_1_minutes: 20,
    short_leave_1_quota: 2,
    short_leave_2_name: '2-Hour Short Leave',
    short_leave_2_minutes: 120,
    short_leave_2_quota: 2,
    min_half_day_minutes: 270,
    min_full_day_minutes: 450,
    half_day_deduction_credit: 0.5,
    absent_deduction_credit: 0,
    enable_short_leaves: true,
    enable_voice_alerts: true,
    policy_notes: 'SuPuja Creations Enterprise Attendance Guidelines. Fully customizable by company administration.',
    leave_policy: {
      enable_min_weekly_days_for_sunday: false,
      min_weekly_working_days: 3,
      enable_sandwich_rule: true,
      sandwich_mode: 'UNAPPROVED_ONLY',
      cl_quota_annual: 8,
      sl_quota_annual: 6,
      el_quota_annual: 15,
      el_lockin_months: 12,
      el_validity_years: 3,
      el_encashable: true
    },
    updated_by: 'system_default'
  },
  '922d3e72-6588-457f-a562-4f1bdbf10d98': {
    tenant_id: '922d3e72-6588-457f-a562-4f1bdbf10d98',
    company_name: 'Testing New Swan Group',
    policy_version: 'v1.0',
    shift_name: 'Testing Regular Shift',
    start_time: '09:00',
    end_time: '18:30',
    grace_minutes: 5,
    short_leave_total_monthly: 4,
    max_short_leave_per_day: 1,
    short_leave_1_name: '20-Minute Short Leave',
    short_leave_1_minutes: 20,
    short_leave_1_quota: 2,
    short_leave_2_name: '2-Hour Short Leave',
    short_leave_2_minutes: 120,
    short_leave_2_quota: 2,
    min_half_day_minutes: 270,
    min_full_day_minutes: 450,
    half_day_deduction_credit: 0.5,
    absent_deduction_credit: 0,
    enable_short_leaves: true,
    enable_voice_alerts: true,
    policy_notes: 'Testing Sandbox Attendance Policy.',
    leave_policy: {
      enable_min_weekly_days_for_sunday: false,
      min_weekly_working_days: 3,
      enable_sandwich_rule: true,
      sandwich_mode: 'UNAPPROVED_ONLY',
      cl_quota_annual: 8,
      sl_quota_annual: 6,
      el_quota_annual: 15,
      el_lockin_months: 12,
      el_validity_years: 3,
      el_encashable: true
    },
    updated_by: 'system_default'
  }
};

let fallbackPoliciesMemCache = { mtimeMs: 0, ts: 0, data: null };

async function getFallbackPolicies() {
  try {
    const canStat = typeof fs.stat === 'function';
    const stat = canStat ? await fs.stat(POLICIES_FILE_PATH).catch(() => null) : null;
    if (stat && fallbackPoliciesMemCache.data && fallbackPoliciesMemCache.mtimeMs === stat.mtimeMs) {
      return fallbackPoliciesMemCache.data;
    }
    if (!canStat && fallbackPoliciesMemCache.data && (Date.now() - fallbackPoliciesMemCache.ts) < 5000) {
      return fallbackPoliciesMemCache.data;
    }
    const raw = await fs.readFile(POLICIES_FILE_PATH, 'utf8');
    const parsed = JSON.parse(raw);
    const merged = { ...DEFAULT_ATTENDANCE_POLICIES, ...parsed };
    if (stat) {
      fallbackPoliciesMemCache = { mtimeMs: stat.mtimeMs, ts: Date.now(), data: merged };
    }
    return merged;
  } catch {
    return DEFAULT_ATTENDANCE_POLICIES;
  }
}

async function saveFallbackPolicies(data) {
  try {
    await fs.mkdir(path.dirname(POLICIES_FILE_PATH), { recursive: true });
    await fs.writeFile(POLICIES_FILE_PATH, JSON.stringify(data, null, 2), 'utf8');
    const stat = typeof fs.stat === 'function' ? await fs.stat(POLICIES_FILE_PATH).catch(() => null) : null;
    fallbackPoliciesMemCache = { mtimeMs: stat?.mtimeMs || 0, ts: Date.now(), data };
  } catch (err) {
    console.error('Error saving tenant attendance policies:', err);
  }
}

/**
 * Resolve effective tenant_id from company string or tenant code if not an explicit UUID
 */
function resolveTenantId(tenantId, userCompany = '') {
  const comp = (userCompany || '').toLowerCase().trim();
  const rawId = String(tenantId || '').toLowerCase().trim();

  if (
    comp.includes('supuja') || comp.includes('tnt00001') ||
    rawId.includes('supuja') || rawId === 'tnt00001' || rawId === '0a37b8e8-1c28-4e19-8891-951fc3f8f8af'
  ) {
    return '0a37b8e8-1c28-4e19-8891-951fc3f8f8af';
  }
  if (
    comp.includes('testing') || comp.includes('tnt00003') ||
    rawId.includes('testing') || rawId === 'tnt00003' || rawId === '922d3e72-6588-457f-a562-4f1bdbf10d98'
  ) {
    return '922d3e72-6588-457f-a562-4f1bdbf10d98';
  }
  if (
    comp.includes('swan') || comp.includes('nsmlr') || comp.includes('nstl') || comp.includes('tnt00002') ||
    rawId.includes('swan') || rawId.includes('nsmlr') || rawId.includes('nstl') || rawId === 'tnt00002' || rawId === '00000000-0000-0000-0000-000000000001'
  ) {
    return '00000000-0000-0000-0000-000000000001';
  }

  if (tenantId && isValidUuid(tenantId)) {
    return tenantId;
  }
  return DEFAULT_TENANT_ID;
}

// Fast in-memory policy and profile caches for <50ms instant punch response
const tenantPolicyMemCache = new Map();
const userProfileMemCache = new Map();

/**
 * Sanitizes and deduplicates remarks to prevent duplicate sentences and bracket tags
 */
function sanitizeAttendanceRemarks(remarksStr) {
  if (!remarksStr) return '';
  // Strip SessionStart tags
  let clean = remarksStr.replace(/\[SessionStart:\s*[^\]]+\]/gi, '').trim();

  // Deduplicate status sentences like "Half Day Marked: ..." or "Shift Completed on Time"
  const statusPhrases = [
    /Half Day Marked:[^\[\|]+/gi,
    /Absent Marked:[^\[\|]+/gi,
    /Shift Completed on Time/gi,
    /2-Hour Short Leave Applied[^\[\|]+/gi,
    /20-Minute Short Leave Applied[^\[\|]+/gi
  ];
  for (const regex of statusPhrases) {
    const matches = clean.match(regex);
    if (matches && matches.length > 1) {
      let first = true;
      clean = clean.replace(regex, (m) => {
        if (first) {
          first = false;
          return m.trim();
        }
        return '';
      });
    }
  }

  // Deduplicate bracketed session tags like [P1 IN: ...], [P1 OUT: ...]
  const tagRegex = /\[P\d+\s+(IN|OUT):[^\]]+\]/gi;
  const seenTags = new Set();
  clean = clean.replace(tagRegex, (fullTag) => {
    const normalizedTag = fullTag.trim().toLowerCase();
    if (seenTags.has(normalizedTag)) return '';
    seenTags.add(normalizedTag);
    return fullTag.trim();
  });

  // Clean extra spaces, pipes, and dangling separators
  clean = clean.replace(/\s*\|\s*\|\s*/g, ' | ')
               .replace(/\|\s*$/g, '')
               .replace(/\s{2,}/g, ' ')
               .trim();

  return clean;
}

/**
 * 0. Get Tenant Attendance Policy (Dynamic for each company/tenant with 60s in-memory cache)
 */
export async function getTenantAttendancePolicy(tenantId = null, userCompany = '', branchName = '') {
  const effectiveTenantId = resolveTenantId(tenantId, userCompany);
  const cleanBranch = branchName && branchName !== 'All Branches' && branchName !== 'All Branches (Default)' ? branchName.trim() : '';
  const cacheKey = `${effectiveTenantId}:${cleanBranch}`;
  const cached = tenantPolicyMemCache.get(cacheKey);
  if (cached && (Date.now() - cached.ts) < 300000) {
    return { success: true, data: cached.data };
  }

  const returnCachedPolicy = (policy) => {
    if (policy) {
      tenantPolicyMemCache.set(cacheKey, { data: policy, ts: Date.now() });
    }
    return { success: true, data: policy };
  };

  const adminClient = getAdminClient();
  const fallbackPolicies = await getFallbackPolicies();

  // Helper to merge DB row and fallback policy cleanly preserving geofence settings
  const mergePolicy = (fb = {}, db = {}) => {
    return {
      ...fb,
      ...db,
      // If DB has geofence fields, use them; otherwise preserve fallback geofence fields
      enable_geofence: db.enable_geofence !== undefined && db.enable_geofence !== null ? Boolean(db.enable_geofence) : Boolean(fb.enable_geofence),
      require_gps: db.require_gps || fb.require_gps || 'OFF',
      geofence_mode: db.geofence_mode || fb.geofence_mode || 'STRICT_BLOCK',
      geofence_locations: (Array.isArray(db.geofence_locations) && db.geofence_locations.length > 0)
        ? db.geofence_locations
        : (Array.isArray(fb.geofence_locations) ? fb.geofence_locations : []),
      leave_policy: db.leave_policy || fb.leave_policy || DEFAULT_ATTENDANCE_POLICIES[effectiveTenantId]?.leave_policy || DEFAULT_ATTENDANCE_POLICIES[DEFAULT_TENANT_ID]?.leave_policy,
      gps_discipline_policy: normalizeGpsDisciplinePolicy(db.gps_discipline_policy || fb.gps_discipline_policy || DEFAULT_GPS_DISCIPLINE_POLICY)
    };
  };

  // 1. If a specific branch is requested, prioritize that branch's configuration
  if (cleanBranch) {
    const branchFallback = fallbackPolicies[`${effectiveTenantId}:${cleanBranch}`] || null;

    // 1a. Try Supabase Database for this specific branch
    try {
      if (adminClient) {
        const { data: dbBranchPolicy, error: branchErr } = await adminClient
          .from('attendance_shift_policies')
          .select('*')
          .eq('tenant_id', effectiveTenantId)
          .eq('branch_name', cleanBranch)
          .maybeSingle();

        if (!branchErr && dbBranchPolicy && dbBranchPolicy.tenant_id) {
          const merged = mergePolicy(branchFallback || fallbackPolicies[effectiveTenantId] || {}, dbBranchPolicy);
          return returnCachedPolicy(merged);
        }
      }
    } catch (err) {
      // Continue to fallback
    }

    // 1b. If not in DB, check local JSON fallback for this specific branch
    if (branchFallback) {
      return returnCachedPolicy(branchFallback);
    }
  }

  // 2. Tenant-Wide Policy (All Branches / Default)
  const tenantFallback = fallbackPolicies[`${effectiveTenantId}:All Branches`] || fallbackPolicies[effectiveTenantId] || null;

  // Helper to aggregate all locations across tenant & branches for "All Branches" view
  const getAllTenantLocations = () => {
    const locMap = new Map();
    // 1. From tenant default
    const baseLocs = tenantFallback?.geofence_locations || fallbackPolicies[effectiveTenantId]?.geofence_locations || [];
    if (Array.isArray(baseLocs)) {
      baseLocs.forEach(l => {
        if (l && (l.id || l.name)) locMap.set(l.id || l.name, { ...l, branch_name: l.branch_name || 'All Branches' });
      });
    }
    // 2. From all branches of this tenant
    for (const [key, pol] of Object.entries(fallbackPolicies)) {
      if (key.startsWith(effectiveTenantId) && key.includes(':') && !key.endsWith(':All Branches')) {
        const bName = pol.branch_name || key.split(':')[1] || 'Branch';
        if (Array.isArray(pol.geofence_locations)) {
          pol.geofence_locations.forEach(l => {
            if (l && (l.id || l.name)) locMap.set(l.id || l.name, { ...l, branch_name: l.branch_name || bName });
          });
        }
      }
    }
    return Array.from(locMap.values());
  };

  try {
    if (adminClient) {
      // First check branch_name IS NULL
      const { data: dbPolicy, error: dbErr } = await adminClient
        .from('attendance_shift_policies')
        .select('*')
        .eq('tenant_id', effectiveTenantId)
        .is('branch_name', null)
        .maybeSingle();

      if (!dbErr && dbPolicy && dbPolicy.tenant_id) {
        const merged = mergePolicy(tenantFallback || {}, dbPolicy);
        if (cleanBranch) {
          merged.branch_name = cleanBranch;
        } else {
          // On All Branches, include aggregated locations across all plants
          const aggregated = getAllTenantLocations();
          if (aggregated.length > 0) merged.geofence_locations = aggregated;
        }
        return returnCachedPolicy(merged);
      }

      // Fallback check: any policy for this tenant
      const { data: fallbackDbPolicy } = await adminClient
        .from('attendance_shift_policies')
        .select('*')
        .eq('tenant_id', effectiveTenantId)
        .maybeSingle();

      if (fallbackDbPolicy && fallbackDbPolicy.tenant_id) {
        const merged = mergePolicy(tenantFallback || {}, fallbackDbPolicy);
        if (cleanBranch) {
          merged.branch_name = cleanBranch;
        } else {
          const aggregated = getAllTenantLocations();
          if (aggregated.length > 0) merged.geofence_locations = aggregated;
        }
        return returnCachedPolicy(merged);
      }
    }
  } catch (err) {
    // Database table not created yet or offline, continue to fallback
  }

  // 3. Try Local File Fallback for Tenant
  if (tenantFallback) {
    const resPolicy = { ...tenantFallback };
    if (cleanBranch) {
      resPolicy.branch_name = cleanBranch;
    } else {
      const aggregated = getAllTenantLocations();
      if (aggregated.length > 0) resPolicy.geofence_locations = aggregated;
    }
    return returnCachedPolicy(resPolicy);
  }

  // 4. Match by company name in fallback
  for (const pol of Object.values(fallbackPolicies)) {
    if (userCompany && matchesCompany(userCompany, pol.company_name)) {
      const resPolicy = { ...pol };
      if (cleanBranch) {
        resPolicy.branch_name = cleanBranch;
      } else {
        const aggregated = getAllTenantLocations();
        if (aggregated.length > 0) resPolicy.geofence_locations = aggregated;
      }
      return returnCachedPolicy(resPolicy);
    }
  }

  // 5. Default Enterprise Template
  const defaultPol = {
    ...DEFAULT_ATTENDANCE_POLICIES['00000000-0000-0000-0000-000000000001'],
    tenant_id: effectiveTenantId,
    company_name: userCompany || 'Enterprise',
    branch_name: cleanBranch || null,
    enable_geofence: false,
    require_gps: 'OFF',
    geofence_mode: 'STRICT_BLOCK',
    geofence_locations: [],
    gps_discipline_policy: DEFAULT_GPS_DISCIPLINE_POLICY
  };

  return returnCachedPolicy(defaultPol);
}

/**
 * Save / Update Tenant Attendance Policy (Admin / Master Admin)
 */
export async function saveTenantAttendancePolicy(tenantId, userCompany, policyData, updatedBy = 'Admin', branchName = '') {
  if (!policyData) return { success: false, error: 'Policy data is required' };
  const effectiveTenantId = resolveTenantId(tenantId, userCompany || policyData.company_name);
  const rawBranch = branchName || policyData.branch_name || '';
  const cleanBranch = (rawBranch && rawBranch !== 'All Branches' && rawBranch !== 'All Branches (Default)') ? rawBranch.trim() : null;

  // Normalize shifts array if provided
  const rawShifts = Array.isArray(policyData.shifts) && policyData.shifts.length > 0 
    ? policyData.shifts 
    : [];

  let cleanShifts = rawShifts.map((s, idx) => ({
    id: s.id || `shift_${idx + 1}`,
    shift_code: s.shift_code || `SHIFT_${idx + 1}`,
    shift_name: s.shift_name || `Shift ${idx + 1}`,
    is_default: !!s.is_default,
    start_time: s.start_time || '09:00',
    end_time: s.end_time || '18:30',
    grace_minutes: Number(s.grace_minutes ?? 5),
    short_leave_1_name: s.short_leave_1_name || '20-Minute Short Leave',
    short_leave_1_minutes: Number(s.short_leave_1_minutes ?? 20),
    short_leave_1_quota: Number(s.short_leave_1_quota ?? 2),
    short_leave_2_name: s.short_leave_2_name || '2-Hour Short Leave',
    short_leave_2_minutes: Number(s.short_leave_2_minutes ?? 120),
    short_leave_2_quota: Number(s.short_leave_2_quota ?? 2),
    min_half_day_minutes: Number(s.min_half_day_minutes ?? 270),
    min_full_day_minutes: Number(s.min_full_day_minutes ?? 450)
  }));

  if (cleanShifts.length > 0 && !cleanShifts.some(s => s.is_default)) {
    cleanShifts[0].is_default = true;
  }

  const defaultShift = cleanShifts.find(s => s.is_default) || cleanShifts[0] || null;

  const fallbackPoliciesForSave = await getFallbackPolicies();
  const existingGpsKey = cleanBranch ? `${effectiveTenantId}:${cleanBranch}` : effectiveTenantId;
  const existingGpsPolicy = fallbackPoliciesForSave[existingGpsKey]?.gps_discipline_policy;

  const cleanPolicy = {
    tenant_id: effectiveTenantId,
    branch_name: cleanBranch || null,
    company_name: policyData.company_name || userCompany || 'Enterprise',
    policy_version: policyData.policy_version || 'v1.0',
    shift_name: defaultShift ? defaultShift.shift_name : (policyData.shift_name || 'Regular Shift'),
    start_time: defaultShift ? defaultShift.start_time : (policyData.start_time || '09:00'),
    end_time: defaultShift ? defaultShift.end_time : (policyData.end_time || '18:30'),
    grace_minutes: defaultShift ? defaultShift.grace_minutes : Number(policyData.grace_minutes ?? 5),
    short_leave_total_monthly: Number(policyData.short_leave_total_monthly ?? 4),
    max_short_leave_per_day: Number(policyData.max_short_leave_per_day ?? 1),
    short_leave_1_name: defaultShift ? defaultShift.short_leave_1_name : (policyData.short_leave_1_name || '20-Minute Short Leave'),
    short_leave_1_minutes: defaultShift ? defaultShift.short_leave_1_minutes : Number(policyData.short_leave_1_minutes ?? 20),
    short_leave_1_quota: defaultShift ? defaultShift.short_leave_1_quota : Number(policyData.short_leave_1_quota ?? 2),
    short_leave_2_name: defaultShift ? defaultShift.short_leave_2_name : (policyData.short_leave_2_name || '2-Hour Short Leave'),
    short_leave_2_minutes: defaultShift ? defaultShift.short_leave_2_minutes : Number(policyData.short_leave_2_minutes ?? 120),
    short_leave_2_quota: defaultShift ? defaultShift.short_leave_2_quota : Number(policyData.short_leave_2_quota ?? 2),
    min_half_day_minutes: defaultShift ? defaultShift.min_half_day_minutes : Number(policyData.min_half_day_minutes ?? 270),
    min_full_day_minutes: defaultShift ? defaultShift.min_full_day_minutes : Number(policyData.min_full_day_minutes ?? 450),
    half_day_deduction_credit: Number(policyData.half_day_deduction_credit ?? 0.5),
    absent_deduction_credit: Number(policyData.absent_deduction_credit ?? 0.0),
    enable_short_leaves: policyData.enable_short_leaves !== false,
    enable_voice_alerts: policyData.enable_voice_alerts !== false,
    shifts: cleanShifts.length > 0 ? cleanShifts : (Array.isArray(policyData.shifts) ? policyData.shifts : []),
    policy_notes: policyData.policy_notes || '',
    enable_geofence: Boolean(policyData.enable_geofence),
    require_gps: (policyData.require_gps === 'AUTO' || policyData.require_gps === 'auto')
      ? 'AUTO'
      : (policyData.require_gps === true || policyData.require_gps === 'ON' || policyData.require_gps === 'true' || policyData.require_gps === 'STRICT')
        ? 'ON'
        : 'OFF',
    geofence_mode: policyData.geofence_mode || 'STRICT_BLOCK',
    geofence_locations: Array.isArray(policyData.geofence_locations) ? policyData.geofence_locations : [],
    updated_by: updatedBy,
    updated_at: new Date().toISOString()
  };

  // 1. Dual-write to local JSON fallback
  const fallbackPolicies = await getFallbackPolicies();
  const fileKey = cleanBranch ? `${effectiveTenantId}:${cleanBranch}` : effectiveTenantId;
  fallbackPolicies[fileKey] = existingGpsPolicy ? { ...cleanPolicy, gps_discipline_policy: existingGpsPolicy } : cleanPolicy;
  if (!cleanBranch) {
    fallbackPolicies[`${effectiveTenantId}:All Branches`] = fallbackPolicies[fileKey];

    // Also sync branch-tagged campuses to their respective branch entries
    if (Array.isArray(cleanPolicy.geofence_locations)) {
      const branchMap = {};
      cleanPolicy.geofence_locations.forEach(loc => {
        if (loc && loc.branch_name && loc.branch_name !== 'All Branches') {
          if (!branchMap[loc.branch_name]) branchMap[loc.branch_name] = [];
          branchMap[loc.branch_name].push(loc);
        }
      });
      for (const [bName, locs] of Object.entries(branchMap)) {
        const bKey = `${effectiveTenantId}:${bName}`;
        const existingBranchPol = fallbackPolicies[bKey] || cleanPolicy;
        fallbackPolicies[bKey] = {
          ...existingBranchPol,
          branch_name: bName,
          enable_geofence: cleanPolicy.enable_geofence,
          require_gps: cleanPolicy.require_gps,
          geofence_mode: cleanPolicy.geofence_mode,
          geofence_locations: locs,
          updated_at: new Date().toISOString()
        };
      }
    }
  }
  await saveFallbackPolicies(fallbackPolicies);
  tenantPolicyMemCache.clear();

  // 2. Dual-write to Supabase DB (Defensive for missing columns & unique constraints)
  try {
    const adminClient = getAdminClient();
    if (adminClient) {
      if (cleanBranch) {
        const { data: existing } = await adminClient
          .from('attendance_shift_policies')
          .select('id')
          .eq('tenant_id', effectiveTenantId)
          .eq('branch_name', cleanBranch)
          .maybeSingle();

        if (existing?.id) {
          const { error: updateErr } = await adminClient
            .from('attendance_shift_policies')
            .update(cleanPolicy)
            .eq('id', existing.id);

          if (updateErr && (updateErr.code === 'PGRST204' || updateErr.message?.includes('column'))) {
            const { enable_geofence, require_gps, geofence_mode, geofence_locations, ...basePolicy } = cleanPolicy;
            await adminClient
              .from('attendance_shift_policies')
              .update(basePolicy)
              .eq('id', existing.id);
          }
        } else {
          const { error: insertErr } = await adminClient
            .from('attendance_shift_policies')
            .insert(cleanPolicy);

          if (insertErr && (insertErr.code === 'PGRST204' || insertErr.message?.includes('column'))) {
            const { enable_geofence, require_gps, geofence_mode, geofence_locations, ...basePolicy } = cleanPolicy;
            await adminClient
              .from('attendance_shift_policies')
              .insert(basePolicy);
          }
        }
      } else {
        // Tenant-wide policy (branch_name IS NULL)
        const { data: existingTenant } = await adminClient
          .from('attendance_shift_policies')
          .select('id')
          .eq('tenant_id', effectiveTenantId)
          .is('branch_name', null)
          .maybeSingle();

        if (existingTenant?.id) {
          const { error: updateErr } = await adminClient
            .from('attendance_shift_policies')
            .update(cleanPolicy)
            .eq('id', existingTenant.id);

          if (updateErr && (updateErr.code === 'PGRST204' || updateErr.message?.includes('column'))) {
            const { enable_geofence, require_gps, geofence_mode, geofence_locations, ...basePolicy } = cleanPolicy;
            await adminClient
              .from('attendance_shift_policies')
              .update(basePolicy)
              .eq('id', existingTenant.id);
          }
        } else {
          const { error: insertErr } = await adminClient
            .from('attendance_shift_policies')
            .insert(cleanPolicy);

          if (insertErr && (insertErr.code === 'PGRST204' || insertErr.message?.includes('column'))) {
            const { enable_geofence, require_gps, geofence_mode, geofence_locations, ...basePolicy } = cleanPolicy;
            await adminClient
              .from('attendance_shift_policies')
              .insert(basePolicy);
          }
        }
      }
    }
  } catch (err) {
    console.warn('Notice: Could not write attendance policy to Supabase table (saved to local config file):', err?.message);
  }
  tenantPolicyMemCache.clear();

  // 3. Log Audit
  try {
    await logAuditAction({
      action: 'UPDATE_ATTENDANCE_POLICY',
      module: 'ATTENDANCE',
      performedBy: updatedBy,
      tenantId: effectiveTenantId,
      details: {
        branch_name: cleanBranch || 'All Branches',
        shift_name: cleanPolicy.shift_name,
        start_time: cleanPolicy.start_time,
        end_time: cleanPolicy.end_time,
        grace_minutes: cleanPolicy.grace_minutes,
        shifts_count: cleanPolicy.shifts.length
      }
    });
  } catch {}

  return { success: true, policy: cleanPolicy };
}

/**
 * Get All Tenant Attendance Policies (Master Admin)
 */
export async function getAllTenantAttendancePolicies() {
  const fallbackPolicies = await getFallbackPolicies();
  try {
    const adminClient = getAdminClient();
    const { data: dbPolicies } = await adminClient
      .from('attendance_shift_policies')
      .select('*');

    if (dbPolicies && dbPolicies.length > 0) {
      const merged = { ...fallbackPolicies };
      dbPolicies.forEach(p => {
        merged[p.tenant_id] = p;
      });
      return { success: true, data: Object.values(merged) };
    }
  } catch {}

  return { success: true, data: Object.values(fallbackPolicies) };
}

/**
 * Helper to match company / workspace branch
 */
function matchesCompany(userComp, targetCompany) {
  if (!targetCompany) return true;
  const target = targetCompany.toLowerCase().trim();
  if (target === 'all' || target === 'all companies' || target === 'default') return true;
  const uComp = (userComp || '').toLowerCase().trim();
  if (target === 'nsmlr') return uComp.includes('nsmlr');
  if (target === 'nstlp' || target.includes('nstl')) return uComp.includes('nstl');
  if (target.startsWith('nse')) return uComp.includes('nse');
  if (target.includes('supuja')) return uComp.includes('supuja');
  if (target.includes('testing')) return uComp.includes('testing');
  if (target.includes('swan') || target.includes('new swan')) {
    return uComp.includes('swan') || ['nsmlr', 'nstlp', 'nse', ''].includes(uComp);
  }
  return uComp === target || uComp.includes(target);
}

/**
 * Unified Multi-Branch / All-Branch Membership Filter for Employees
 */
function matchesEmployeeBranchFilter(userRow, company = '', branchScope = null, matchMembership = null) {
  if (branchScope && typeof branchScope === 'object') {
    const selectedFilter = branchScope.selectedFilter || 'All';
    const isAll = branchScope.scope === 'ALL' || branchScope.isAllBranches;
    if (isAll && String(selectedFilter).toLowerCase() === 'all') {
      return (company && String(company).toLowerCase() !== 'all')
        ? matchesCompany(userRow?.company, company)
        : true;
    }
    return matchMembership ? matchMembership(userRow, branchScope, selectedFilter) : true;
  }
  if (company && String(company).toLowerCase() !== 'all') {
    return matchesCompany(userRow?.company, company);
  }
  return true;
}

let fallbackDataMemCache = { mtimeMs: 0, ts: 0, data: null };

// Helper to read JSON fallback data with mtime validation to avoid re-parsing 650KB JSON on every punch
async function getFallbackData() {
  try {
    const canStat = typeof fs.stat === 'function';
    const stat = canStat ? await fs.stat(ATTENDANCE_FILE_PATH).catch(() => null) : null;
    if (stat && fallbackDataMemCache.data && fallbackDataMemCache.mtimeMs === stat.mtimeMs) {
      return fallbackDataMemCache.data;
    }
    if (!canStat && fallbackDataMemCache.data && (Date.now() - fallbackDataMemCache.ts) < 5000) {
      return fallbackDataMemCache.data;
    }
    const raw = await fs.readFile(ATTENDANCE_FILE_PATH, 'utf8');
    const parsed = JSON.parse(raw);
    const normalized = {
      records: Array.isArray(parsed.records) ? parsed.records : [],
      requests: Array.isArray(parsed.requests) ? parsed.requests : []
    };
    if (stat) {
      fallbackDataMemCache = { mtimeMs: stat.mtimeMs, ts: Date.now(), data: normalized };
    }
    return normalized;
  } catch (err) {
    const initial = { records: [], requests: [] };
    try {
      await fs.mkdir(path.dirname(ATTENDANCE_FILE_PATH), { recursive: true });
      await fs.writeFile(ATTENDANCE_FILE_PATH, JSON.stringify(initial, null, 2), 'utf8');
    } catch {}
    return initial;
  }
}

// Helper to save JSON fallback data
async function saveFallbackData(data) {
  try {
    await fs.mkdir(path.dirname(ATTENDANCE_FILE_PATH), { recursive: true });
    await fs.writeFile(ATTENDANCE_FILE_PATH, JSON.stringify(data, null, 2), 'utf8');
    const stat = typeof fs.stat === 'function' ? await fs.stat(ATTENDANCE_FILE_PATH).catch(() => null) : null;
    fallbackDataMemCache = { mtimeMs: stat?.mtimeMs || 0, ts: Date.now(), data };
  } catch (err) {
    console.error('Error saving fallback attendance data:', err);
  }
}

const LEAVES_FILE_PATH = path.join(process.cwd(), 'src', 'config', 'employee_leaves.json');

// Helper to read JSON leaves fallback data
async function getFallbackLeavesData() {
  try {
    const raw = await fs.readFile(LEAVES_FILE_PATH, 'utf8');
    const parsed = JSON.parse(raw);
    return {
      requests: Array.isArray(parsed.requests) ? parsed.requests : [],
      cpl_grants: Array.isArray(parsed.cpl_grants) ? parsed.cpl_grants : []
    };
  } catch (err) {
    const initial = { requests: [] };
    try {
      await fs.mkdir(path.dirname(LEAVES_FILE_PATH), { recursive: true });
      await fs.writeFile(LEAVES_FILE_PATH, JSON.stringify(initial, null, 2), 'utf8');
    } catch {}
    return initial;
  }
}

// Helper to save JSON leaves fallback data
async function saveFallbackLeavesData(data) {
  try {
    await fs.mkdir(path.dirname(LEAVES_FILE_PATH), { recursive: true });
    await fs.writeFile(LEAVES_FILE_PATH, JSON.stringify(data, null, 2), 'utf8');
  } catch (err) {
    console.error('Error saving fallback leaves data:', err);
  }
}

const LEAVE_DAY_MS = 24 * 60 * 60 * 1000;
const leaveEmail = value => String(value || '').trim().toLowerCase();
const leaveDateKey = value => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(value));
const leaveTenant = employee => {
  const stored = employee?.tenant_id || employee?.module_access?._tenantId;
  return isValidUuid(stored) ? stored : resolveTenantId(null, employee?.company || '');
};
const leaveProfileActive = employee => employee && employee.role !== 'customer' && employee.is_approved !== false
  && !['inactive', 'in_active', 'terminated', 'resigned', 'trash', 'draft']
    .includes(String(employee.emp_status || employee.module_access?.emp_status || 'Active').toLowerCase());

function normalizeLeaveRequest(record) {
  return {
    ...record,
    email: leaveEmail(record.email || record.emp_email),
    tenant_id: record.tenant_id || DEFAULT_TENANT_ID,
    leave_type: record.leave_type === 'HD-L' ? 'HALF_DAY' : record.leave_type,
    total_days: Number(record.total_days ?? record.days_count ?? 0),
    approver_remarks: record.approver_remarks || record.remarks || '',
    // Keep existing HOD views and older clients compatible.
    emp_email: leaveEmail(record.email || record.emp_email),
    days_count: Number(record.total_days ?? record.days_count ?? 0)
  };
}

function leaveDbPayload(record) {
  const normalized = normalizeLeaveRequest(record);
  return {
    id: String(normalized.id), tenant_id: normalized.tenant_id,
    user_id: isValidUuid(normalized.user_id) ? normalized.user_id : null,
    email: normalized.email, emp_name: normalized.emp_name || '',
    emp_code: normalized.emp_code || '', department: normalized.department || '',
    leave_type: normalized.leave_type, from_date: normalized.from_date, to_date: normalized.to_date,
    total_days: normalized.total_days,
    half_day_session: normalized.leave_type === 'HALF_DAY' ? normalized.half_day_session || 'FIRST_HALF' : null,
    reason: normalized.reason || '', status: normalized.status || 'PENDING',
    applied_at: normalized.applied_at || new Date().toISOString(),
    approver_id: isValidUuid(normalized.approver_id) ? normalized.approver_id : null,
    approver_name: normalized.approver_name || null,
    approver_remarks: normalized.approver_remarks || null, action_at: normalized.action_at || null,
    updated_at: new Date().toISOString()
  };
}

function leaveServiceError(error) {
  if (['PGRST205', '42P01', 'PGRST204', '42703'].includes(error?.code)) {
    return 'Leave service setup is pending. Please contact your administrator.';
  }
  if (error?.code === '23505') return 'This leave application is already pending or approved. Please refresh your leave history.';
  return 'Leave service is unavailable. Please retry.';
}

async function getLeaveContext({ tenantId = null, userCompany = '', branchScope = null } = {}) {
  const session = await createSessionClient();
  const { data: { user } = {}, error } = await session.auth.getUser();
  if (error || !user) throw new Error('Please sign in again.');
  const db = getAdminClient();
  const { data: actor, error: profileError } = await db.from('user_roles').select('*').eq('user_id', user.id).maybeSingle();
  if (profileError || !leaveProfileActive(actor)) throw new Error('Employee profile is unavailable.');
  const role = String(actor.role || '').toLowerCase();
  const isAdmin = ['admin', 'superadmin', 'masteradmin', 'super_admin', 'master_admin'].includes(role);
  const actorTenant = leaveTenant(actor);
  const requested = !tenantId || tenantId === 'default' ? actorTenant
    : isValidUuid(tenantId) ? tenantId : resolveTenantId(tenantId, userCompany || actor.company);
  const selectedTenant = requested || actorTenant;
  const canSelectWorkspace = isAdmin && (!actor.company || role.includes('master') || role.includes('super'));
  if (selectedTenant !== actorTenant && !canSelectWorkspace) throw new Error('This workspace is not permitted.');
  const email = leaveEmail(actor.email || user.email);
  if (!email) throw new Error('Employee email is unavailable.');
  return { db, actor, email, tenantId: selectedTenant, isAdmin, userCompany, branchScope,
    canManage: isAdmin || actor.module_access?.attendance?.view !== false
      && (['hod', 'manager'].includes(role) || actor.module_access?.attendance?.is_manager === true) };
}

async function getLeaveTeam(context) {
  if (!context.canManage) throw new Error('Leave approval access is required.');
  const { data: users, error } = await context.db.from('user_roles').select('*');
  if (error || !Array.isArray(users)) throw new Error('Employee team is unavailable.');
  const eligible = users.filter(employee => leaveProfileActive(employee) && leaveTenant(employee) === context.tenantId);
  const needsBranchUtils = !context.isAdmin || Boolean(context.branchScope && typeof context.branchScope === 'object');
  const { getUserBranchAccess, matchesUserBranchMembership } = needsBranchUtils
    ? await import('@/utils/branchAccess')
    : { getUserBranchAccess: null, matchesUserBranchMembership: null };
  const actorBranchAccess = (context.isAdmin || !getUserBranchAccess) ? null : getUserBranchAccess(context.actor, context.tenantId);
  const effectiveScope = (!context.isAdmin && actorBranchAccess && !actorBranchAccess.isAllBranches)
    ? { ...actorBranchAccess, selectedFilter: context.branchScope?.selectedFilter || 'All' }
    : context.branchScope;
  const branchScoped = effectiveScope
    ? eligible.filter(employee => matchesEmployeeBranchFilter(employee, '', effectiveScope, matchesUserBranchMembership))
    : eligible;
  if (context.isAdmin) return branchScoped;
  return String(context.actor.role).toLowerCase() === 'hod'
    ? getHodTeam(branchScoped, context.actor) : getReportingTeam(branchScoped, context.actor);
}

async function readLeaveData(tenantId, { email = null, emails = null } = {}) {
  tenantId = resolveTenantId(tenantId);
  const local = await getFallbackLeavesData();
  const allowed = emails ? new Set(emails.map(leaveEmail)) : null;
  const inScope = record => record.tenant_id === tenantId && (!email || record.email === leaveEmail(email))
    && (!allowed || allowed.has(record.email));
  const records = new Map((local.requests || []).map(normalizeLeaveRequest).filter(inScope).map(record => [String(record.id), record]));
  if (allowed?.size === 0) return { ...local, requests: [], cloudAvailable: true };
  let cloudError = null;
  try {
    const db = getAdminClient();
    for (let offset = 0; ; offset += 500) {
      let query = db.from('employee_leaves').select('*').eq('tenant_id', tenantId).order('applied_at', { ascending: false });
      if (email) query = query.eq('email', leaveEmail(email));
      if (allowed) query = query.in('email', [...allowed]);
      const { data, error } = await query.range(offset, offset + 499);
      if (error) throw error;
      if (!Array.isArray(data)) throw new Error('Leave history could not be verified.');
      data.map(normalizeLeaveRequest).filter(inScope).forEach(record => records.set(String(record.id), record));
      if (data.length < 500) break;
    }
  } catch (error) { cloudError = error; }
  return { ...local, requests: [...records.values()].sort((a, b) => String(b.applied_at).localeCompare(String(a.applied_at))),
    cloudAvailable: !cloudError, warning: cloudError ? leaveServiceError(cloudError) : null };
}

function leaveDateRange(fromDate, toDate, leaveType) {
  const parse = value => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value))) throw new Error('Please select valid leave dates.');
    const date = new Date(`${value}T00:00:00+05:30`);
    if (!Number.isFinite(date.getTime()) || leaveDateKey(date) !== value) throw new Error('Please select valid leave dates.');
    return date.getTime();
  };
  const start = parse(fromDate), end = parse(toDate || fromDate);
  const days = (end - start) / LEAVE_DAY_MS + 1;
  if (days < 1 || days > 366) throw new Error('Leave dates must be in order and span at most 366 days.');
  if (leaveType === 'HALF_DAY' && days !== 1) throw new Error('Half-day leave must be for one date.');
  return { start, end, totalDays: leaveType === 'HALF_DAY' ? 0.5 : days };
}

async function validateLeaveAllowance(context, request, snapshot, profile, userCompany) {
  if (request.leave_type === 'LWP') return;
  const firstYear = Number(request.from_date.slice(0, 4));
  const lastYear = Number(request.to_date.slice(0, 4));
  const bucket = request.leave_type === 'HALF_DAY' ? 'cl' : request.leave_type.toLowerCase();
  for (let year = firstYear; year <= lastYear; year++) {
    const balance = await calculateEmployeeLeaveBalance({ email: request.email, tenantId: context.tenantId, userCompany, targetYear: year }, snapshot, profile);
    if (!balance.success) throw new Error(balance.error);
    if (request.leave_type === 'EL' && balance.data.el.status === 'LOCKED') throw new Error(`Earned Leave is locked until ${balance.data.el.unlockDate || 'completion of probation'}.`);
    const from = request.from_date < `${year}-01-01` ? `${year}-01-01` : request.from_date;
    const to = request.to_date > `${year}-12-31` ? `${year}-12-31` : request.to_date;
    const days = request.leave_type === 'CPL' ? request.total_days : leaveDateRange(from, to, request.leave_type).totalDays;
    if (Number(balance.data[bucket]?.balance || 0) < days) throw new Error(`Insufficient ${request.leave_type} leave balance for ${year}.`);
    if (request.leave_type === 'CPL') break;
  }
}

async function syncApprovedLeaveAttendance(context, request) {
  const range = leaveDateRange(request.from_date, request.to_date, request.leave_type);
  const status = request.leave_type === 'HALF_DAY' ? 'HALF_DAY' : 'ON_LEAVE';
  const remarks = `Approved ${request.leave_type} Leave: ${request.reason || ''}`.trim();
  const rows = [];
  for (let instant = range.start; instant <= range.end; instant += LEAVE_DAY_MS) {
    rows.push({ id: crypto.randomUUID(), tenant_id: request.tenant_id, user_id: isValidUuid(request.user_id) ? request.user_id : null,
      email: request.email, emp_name: request.emp_name || '', emp_code: request.emp_code || '', department: request.department || '',
      attendance_date: leaveDateKey(instant), status, remarks, total_working_minutes: 0 });
  }
  // Existing punches win, including concurrent punch-ins. Only untouched days
  // may be marked on leave; no punch timestamps are written by this flow.
  const inserted = await context.db.from('attendance_records').upsert(rows, { onConflict: 'email,attendance_date', ignoreDuplicates: true });
  if (inserted.error) throw inserted.error;
  const updated = await context.db.from('attendance_records').update({ status, remarks, updated_at: new Date().toISOString() })
    .eq('tenant_id', request.tenant_id).eq('email', request.email)
    .gte('attendance_date', request.from_date).lte('attendance_date', request.to_date)
    .is('in_time', null).is('out_time', null);
  if (updated.error) throw updated.error;
}

/**
 * 1. Get Today's Attendance for Current User
 */
export async function getTodayAttendance(userEmail, userId, tenantId = DEFAULT_TENANT_ID, userCompany = '', branchName = '') {
  if (!userEmail) return { success: false, error: 'User email is required' };
  tenantId = resolveTenantId(tenantId, userCompany);
  const adminClient = getAdminClient();
  const today = getTodayDateString();
  const normalizedEmail = userEmail.trim().toLowerCase();

  const now = new Date();
  const { year: nowYear, month: nowMonth } = getIstDateParts(now);
  let monthlyRecords = [];

  // Local fallback first
  const local = await getFallbackData();
  const localRec = local.records.find(r => 
    (r.email || '').toLowerCase() === normalizedEmail && 
    r.attendance_date === today
  );

  try {
    const startDateStr = `${nowYear}-${String(nowMonth).padStart(2, '0')}-01`;
    const lastDay = new Date(Date.UTC(nowYear, nowMonth, 0)).getUTCDate();
    const endDateStr = `${nowYear}-${String(nowMonth).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;

    // Query directly on (email, attendance_date) using unique composite index for <2ms instant response
    const [monthRes, todayRes] = await Promise.all([
      adminClient
        .from('attendance_records')
        .select('*')
        .ilike('email', normalizedEmail)
        .gte('attendance_date', startDateStr)
        .lte('attendance_date', endDateStr),
      adminClient
        .from('attendance_records')
        .select('*')
        .ilike('email', normalizedEmail)
        .eq('attendance_date', today)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle()
    ]);

    if (todayRes.error && todayRes.error.code !== 'PGRST116') throw todayRes.error;
    const dbMonthRecs = monthRes?.data;
    const dbToday = todayRes?.data;

    if (dbMonthRecs && dbMonthRecs.length > 0) {
      monthlyRecords = dbMonthRecs;
    } else {
      monthlyRecords = local.records.filter(r => 
        (r.email || '').toLowerCase() === normalizedEmail
      );
    }

    let tenantPolicy = null;
    try {
      const policyRes = await getTenantAttendancePolicy(tenantId, userCompany, branchName || '');
      tenantPolicy = policyRes?.data || null;
    } catch {}
    const monthlyUsage = calculateMonthlyShortLeaveUsage(monthlyRecords, nowYear, nowMonth, today, tenantPolicy);

    // Confirmed database timestamps are authoritative across refreshes/devices.
    const bestRec = dbToday
      ? { ...(localRec?.in_time === dbToday.in_time ? localRec : {}), ...dbToday }
      : localRec || null;

    // The authenticated GPS action refreshes independently of attendance delta sync.
    const gpsDiscipline = bestRec?.out_time && bestRec.out_method === 'AUTO_GPS_OFF'
      ? { applicable: true, statusCode: 'AUTO_PUNCHED_OUT' } : undefined;

    return {
      success: true,
      data: bestRec,
      date: today,
      monthlyUsage,
      gpsDiscipline,
      source: dbToday ? 'supabase' : 'local'
    };
  } catch (err) {
    const monthlyUsage = calculateMonthlyShortLeaveUsage(local.records.filter(r => (r.tenant_id || DEFAULT_TENANT_ID) === tenantId && (r.email || '').toLowerCase() === normalizedEmail), nowYear, nowMonth, today);
    return {
      success: !!localRec,
      error: localRec ? undefined : 'Attendance status verify nahi ho saka. Kripya dobara try karein.',
      data: localRec || null,
      date: today,
      monthlyUsage,
      source: 'local'
    };
  }
}

async function getAttendancePolicyForUserScope(tenantId, userCompany, primaryBranch = '', moduleAccess = null) {
  const ma = moduleAccess || {};
  const scope = String(ma.assigned_branch_scope || '').trim().toUpperCase();
  const rawTokens = Array.isArray(ma.assigned_branches) ? ma.assigned_branches : [];
  const rawNames = Array.isArray(ma.assigned_branch_names)
    ? ma.assigned_branch_names.map(b => String(b || '').trim()).filter(b => b && b.toLowerCase() !== 'all branches')
    : [];

  const isAllScope = scope === 'ALL' || rawTokens.some(b => String(b || '').trim().toUpperCase() === 'ALL');
  if (isAllScope) {
    return getTenantAttendancePolicy(tenantId, userCompany, 'All Branches');
  }

  const branchNames = Array.from(new Set([primaryBranch, ...rawNames].map(b => String(b || '').trim()).filter(Boolean)));
  if (branchNames.length <= 1) {
    return getTenantAttendancePolicy(tenantId, userCompany, branchNames[0] || primaryBranch || '');
  }

  const results = await Promise.all(
    branchNames.map(bn => getTenantAttendancePolicy(tenantId, userCompany, bn))
  );
  const policies = results.map(r => r?.data).filter(Boolean);
  if (policies.length === 0) {
    return getTenantAttendancePolicy(tenantId, userCompany, primaryBranch || '');
  }

  const locMap = new Map();
  for (const pol of policies) {
    if (!Array.isArray(pol.geofence_locations)) continue;
    for (const loc of pol.geofence_locations) {
      if (!loc) continue;
      const key = loc.id || `${loc.name || ''}:${loc.latitude || ''}:${loc.longitude || ''}`;
      if (!locMap.has(key)) {
        locMap.set(key, { ...loc, branch_name: loc.branch_name || pol.branch_name || '' });
      }
    }
  }

  const base = policies[0];
  return {
    success: true,
    data: {
      ...base,
      enable_geofence: policies.some(p => Boolean(p.enable_geofence)),
      geofence_locations: Array.from(locMap.values())
    }
  };
}

async function getUserRoleAttendanceProfile(adminClient, normalizedEmail) {
  if (!adminClient || !normalizedEmail) return null;
  const cached = userProfileMemCache.get(normalizedEmail);
  if (cached && (Date.now() - cached.ts) < 60000) return cached.data;
  try {
    const { data, error } = await adminClient
      .from('user_roles')
      .select('role, tracking_policy, emp_id, emp_name, emp_department, company, tenant_id, branch_name, assigned_shift, module_access')
      .ilike('email', normalizedEmail)
      .limit(1)
      .maybeSingle();

    if (!error) {
      if (data) userProfileMemCache.set(normalizedEmail, { data, ts: Date.now() });
      return data || null;
    }

    if (error.code === '42703' || String(error.message || '').includes('does not exist')) {
      const { data: fallbackRow } = await adminClient
        .from('user_roles')
        .select('*')
        .ilike('email', normalizedEmail)
        .limit(1)
        .maybeSingle();
      if (fallbackRow) userProfileMemCache.set(normalizedEmail, { data: fallbackRow, ts: Date.now() });
      return fallbackRow || null;
    }
  } catch {}
  return null;
}

async function fetchPunchInitialContext({
  adminClient,
  normalizedEmail,
  today,
  startDateStr,
  endDateStr,
  tenantId,
  userCompany,
  branchName
}) {
  const [local, todayDbRes, monthDbRes, userRole, initialPolicyRes] = await Promise.all([
    getFallbackData(),
    (async () => {
      try {
        return await adminClient
          .from('attendance_records')
          .select('*')
          .ilike('email', normalizedEmail)
          .eq('attendance_date', today)
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle();
      } catch (err) {
        return { error: err };
      }
    })(),
    (async () => {
      try {
        return await adminClient
          .from('attendance_records')
          .select('attendance_date, short_leave_type')
          .ilike('email', normalizedEmail)
          .gte('attendance_date', startDateStr)
          .lte('attendance_date', endDateStr);
      } catch {
        return { data: [] };
      }
    })(),
    getUserRoleAttendanceProfile(adminClient, normalizedEmail),
    getAttendancePolicyForUserScope(tenantId, userCompany, branchName || '').catch(() => null)
  ]);
  return { local, todayDbRes, monthDbRes, userRole, initialPolicyRes };
}

async function resolveEffectivePunchPolicy({
  initialPolicyRes,
  requestedTenantId,
  userCompany,
  requestedBranch,
  effectiveTenant,
  effectiveCompany,
  employeeBranch,
  employeeModuleAccess
}) {
  const ma = employeeModuleAccess || {};
  const hasScopeOverride = Boolean(
    String(ma.assigned_branch_scope || '').trim() ||
    (Array.isArray(ma.assigned_branches) && ma.assigned_branches.length > 0) ||
    (Array.isArray(ma.assigned_branch_names) && ma.assigned_branch_names.length > 0)
  );
  const sameScope = (
    effectiveTenant === requestedTenantId &&
    (effectiveCompany || '') === (userCompany || '') &&
    (employeeBranch || '') === (requestedBranch || '') &&
    !hasScopeOverride
  );
  if (sameScope && initialPolicyRes?.data) {
    return initialPolicyRes.data;
  }
  const policyRes = await getAttendancePolicyForUserScope(effectiveTenant, effectiveCompany, employeeBranch, employeeModuleAccess);
  return policyRes?.data || initialPolicyRes?.data || null;
}

async function validateServerPunchPolicy({ userRole, normalizedEmail, location, method, clientPlatform = null }) {
  const ma = userRole?.module_access && typeof userRole.module_access === 'object' ? userRole.module_access : {};
  const trackingPolicy = userRole?.tracking_policy || ma?.tracking_policy || 'PUNCH_ONLY';
  const roleStr = userRole?.role || '';

  let effectivePlatform = null;
  if (clientPlatform) {
    const key = getActiveClientPlatformKey(clientPlatform);
    if (key && key !== 'all') effectivePlatform = key;
  } else {
    try {
      const hdrs = await headers();
      const ua = String(hdrs?.get('user-agent') || '');
      if (/electron|spcworkspacedesktop/i.test(ua)) {
        effectivePlatform = 'windows';
      } else if (/android|iphone|ipad|ipod|mobile/i.test(ua)) {
        effectivePlatform = null;
      } else if (/windows nt|macintosh|x11|linux x86_64/i.test(ua)) {
        effectivePlatform = 'web';
      }
    } catch {}
  }

  if (effectivePlatform && !checkIsMasterAdmin(ma, roleStr, normalizedEmail)) {
    const isMobileLiveSafe = (effectivePlatform === 'android' || effectivePlatform === 'ios') && trackingPolicy === 'LIVE_TRACKING';
    if (!isMobileLiveSafe) {
      const globalAllowed = isUserPlatformAllowed({ ...ma, tracking_policy: trackingPolicy }, roleStr, effectivePlatform, normalizedEmail);
      const entryAllowed = isPlatformEntryAllowed(
        ma?.attendance?.sub_items?.my_attendance?.platforms,
        ma?.attendance?.platforms,
        effectivePlatform
      );
      if (!globalAllowed || !entryAllowed) {
        const label = PLATFORM_ACCESS_OPTIONS.find((opt) => opt.key === effectivePlatform)?.label || effectivePlatform.toUpperCase();
        return {
          ok: false,
          error: `Smart Attendance punch is not allowed on ${label}. Please punch from an authorized platform (e.g. Android/iOS Mobile App).`
        };
      }
    }
  }

  if (trackingPolicy === 'LIVE_TRACKING') {
    const hasGpsMethod = String(method || '').trim().toUpperCase() === 'GPS_PUNCH';
    const hasGpsCoords = /^GPS\s*\(\s*-?\d+(\.\d+)?\s*,\s*-?\d+(\.\d+)?\s*\)/i.test(String(location || '').trim());
    if (!hasGpsMethod || !hasGpsCoords) {
      return {
        ok: false,
        error: '🚗 Live Tracking (Field Force) ke liye Phone GPS ON aur live GPS coordinates anivarya hain. Bina GPS ke Web/Quick Punch allowed nahi hai.'
      };
    }
  }

  return { ok: true };
}

/**
 * 2. Punch In (Strict 1-Time Punch In per day)
 */
export async function punchIn({
  email,
  userId,
  empName,
  empCode,
  department,
  location = 'Web Terminal',
  method = 'WEB_PUNCH',
  tenantId = DEFAULT_TENANT_ID,
  shiftName = null,
  userCompany = '',
  branchCode = null,
  branchName = null,
  clientPlatform = null
}) {
  try {
    if (!email) return { success: false, error: 'User email is required' };
    tenantId = resolveTenantId(tenantId, userCompany);
    const adminClient = getAdminClient();
    const today = getTodayDateString();
    const nowIso = new Date().toISOString();
    const normalizedEmail = email.trim().toLowerCase();

    const now = new Date();
    const { year: nowYear, month: nowMonth } = getIstDateParts(now);
    const startDateStr = `${nowYear}-${String(nowMonth).padStart(2, '0')}-01`;
    const lastDay = new Date(Date.UTC(nowYear, nowMonth, 0)).getUTCDate();
    const endDateStr = `${nowYear}-${String(nowMonth).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;

    // Execute all independent reads + policy lookup concurrently in 1 batch
    const { local, todayDbRes, monthDbRes, userRole, initialPolicyRes } = await fetchPunchInitialContext({
      adminClient,
      normalizedEmail,
      today,
      startDateStr,
      endDateStr,
      tenantId,
      userCompany,
      branchName
    });

    // maybeSingle returns data: null for a verified empty day. A failed read is not an empty day.
    if (todayDbRes.error) {
      return { success: false, error: 'Aaj ki attendance verify nahi ho saki. Kripya dobara Punch In karein.' };
    }

    const existingDb = todayDbRes.data || null;
    const existingLocal = (local?.records || []).find(r => 
      (r.email || '').toLowerCase() === normalizedEmail && 
      r.attendance_date === today
    );

  const currentTodayRec = existingDb || existingLocal;

  // Resolve user powers & multi-punch privilege
  const allowMultiPunch = Boolean(
    userRole?.module_access?.allow_multi_punch || 
    userRole?.module_access?.powers?.allow_multi_punch
  );

  // Strict 1-Time Punch (Default): Block if already punched in
  if (!allowMultiPunch && currentTodayRec && currentTodayRec.in_time) {
    return {
      success: false,
      error: `Aapka aaj ka Punch In (${new Date(currentTodayRec.in_time).toLocaleTimeString('en-US', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: true })}) pehle se darj hai. Ek din me sirf 1 bar Punch In kiya ja sakta hai.`,
      alreadyPunched: true,
      data: currentTodayRec
    };
  }

  // Multi-Punch: Block if already currently on active duty (haven't punched out yet)
  if (allowMultiPunch && currentTodayRec && currentTodayRec.in_time && !currentTodayRec.out_time) {
    return {
      success: false,
      error: 'Aap pehle se active duty par punched in hain. Naya punch in karne ke liye pehle Punch Out karein.',
      alreadyPunched: true,
      data: currentTodayRec
    };
  }

  const punchPolicyCheck = await validateServerPunchPolicy({
    userRole,
    normalizedEmail,
    location,
    method,
    clientPlatform
  });
  if (!punchPolicyCheck.ok) {
    return { success: false, error: punchPolicyCheck.error };
  }

  const isMultiRePunch = Boolean(allowMultiPunch && currentTodayRec?.in_time && currentTodayRec?.out_time);

  let monthlyRecords = (monthDbRes?.data && monthDbRes.data.length > 0)
    ? monthDbRes.data
    : (local?.records || []).filter(r => 
        (r.email || '').toLowerCase() === normalizedEmail
      );

  // Resolve emp_code and department from user_roles if not provided
  let resolvedEmpCode = empCode || '';
  let resolvedDepartment = department || '';
  let resolvedEmpName = empName || email.split('@')[0];
  let assignedShiftFromDb = null;
  let employeeBranchFromDb = branchName || '';
  let employeeModuleAccess = null;
  let roleCompanyFromDb = '';
  let roleTenantFromDb = null;

  if (userRole) {
    if (!resolvedEmpCode) resolvedEmpCode = userRole.emp_id || '';
    if (!resolvedDepartment) resolvedDepartment = userRole.emp_department || 'General';
    if (!resolvedEmpName || resolvedEmpName === email.split('@')[0]) resolvedEmpName = userRole.emp_name || resolvedEmpName;
    if (userRole.assigned_shift) assignedShiftFromDb = userRole.assigned_shift;
    if (!employeeBranchFromDb && (userRole.branch_name || userRole.module_access?.branch_name)) {
      employeeBranchFromDb = userRole.branch_name || userRole.module_access?.branch_name || '';
    }
    if (userRole.module_access) employeeModuleAccess = userRole.module_access;
    roleCompanyFromDb = userRole.company || userRole.module_access?.company_name || '';
    roleTenantFromDb = userRole.tenant_id || userRole.module_access?._tenantId || null;
  }
  if (!employeeBranchFromDb && branchCode) employeeBranchFromDb = branchCode;

  const effectiveCompany = userCompany || roleCompanyFromDb || '';
  const effectiveTenant = resolveTenantId(tenantId || roleTenantFromDb, effectiveCompany);
  const tenantPolicy = await resolveEffectivePunchPolicy({
    initialPolicyRes,
    requestedTenantId: tenantId,
    userCompany,
    requestedBranch: branchName || '',
    effectiveTenant,
    effectiveCompany,
    employeeBranch: employeeBranchFromDb,
    employeeModuleAccess
  });

  // 1. Mandatory GPS Permission Check (ON / OFF / AUTO)
  const rawGpsMode = tenantPolicy?.require_gps;
  const isStrictGps = rawGpsMode === true || rawGpsMode === 'ON' || rawGpsMode === 'true' || rawGpsMode === 'STRICT';
  const isAutoGps = rawGpsMode === 'AUTO' || rawGpsMode === 'auto';
  const isGpsPunch = location && typeof location === 'string' && location.startsWith('GPS');

  let geofenceRemarks = '';

  if (!isGpsPunch) {
    if (isStrictGps) {
      return {
        success: false,
        error: '⚠️ Mandatory GPS Policy Enforced: Location / GPS permission allow karna anivarya hai. Bina location permission ke Punch In nahi ho sakta.'
      };
    }
    if (isAutoGps) {
      geofenceRemarks = '[⚠️ GPS Unavailable (Punch Allowed via Auto Fallback)]';
    }
  }

  // 2. Geofence Boundary Check
  if (tenantPolicy?.enable_geofence && Array.isArray(tenantPolicy?.geofence_locations) && tenantPolicy.geofence_locations.length > 0) {
    const activeLocations = tenantPolicy.geofence_locations.filter(loc => loc.is_active !== false && loc.latitude && loc.longitude);
    if (activeLocations.length > 0) {
      const gpsMatch = location?.match(/GPS\s*\(\s*([\d.-]+)\s*,\s*([\d.-]+)\s*\)/i);
      if (gpsMatch) {
        const userLat = parseFloat(gpsMatch[1]);
        const userLon = parseFloat(gpsMatch[2]);

        let minDistance = Infinity;
        let nearestOffice = null;

        for (const loc of activeLocations) {
          const dist = calculateDistanceMeters(userLat, userLon, Number(loc.latitude), Number(loc.longitude));
          if (dist < minDistance) {
            minDistance = dist;
            nearestOffice = loc;
          }
        }

        if (nearestOffice) {
          const allowedRadius = Number(nearestOffice.radius_meters || 200);
          const isWithin = minDistance <= allowedRadius;

          if (!isWithin) {
            if (tenantPolicy.geofence_mode === 'FLAG_OUTSIDE') {
              geofenceRemarks = (geofenceRemarks ? geofenceRemarks + ' ' : '') + `[Outside Geofence: ${minDistance}m from ${nearestOffice.name || 'Office'}]`;
            } else {
              return {
                success: false,
                error: `🚫 Office Geofence Violation: Aap "${nearestOffice.name || 'Office'}" se ${minDistance}m door hain (Allowed radius: ${allowedRadius}m). Kripya office campus me aakar punch karein.`
              };
            }
          } else {
            geofenceRemarks = (geofenceRemarks ? geofenceRemarks + ' ' : '') + `[Inside Geofence: ${minDistance}m from ${nearestOffice.name || 'Office'}]`;
          }
        }
      } else if (isStrictGps) {
        return {
          success: false,
          error: '⚠️ Mandatory GPS Policy Enforced: Valid GPS coordinates prapt nahi ho sake. Kripya location check karein.'
        };
      }
    }
  }

  // Multi-Shift Resolution:
  // 1. Explicitly selected shift during punch (shiftName)
  // 2. Employee's assigned shift in user_roles (assignedShiftFromDb)
  // 3. Proximity-based auto-matched shift from tenantPolicy based on current time
  const preferredShift = shiftName || assignedShiftFromDb || null;
  const activeShift = matchShiftForPunch(tenantPolicy, now, preferredShift);
  const resolvedShiftName = activeShift?.shift_name || tenantPolicy?.shift_name || 'Regular Shift';

  const monthlyUsage = calculateMonthlyShortLeaveUsage(monthlyRecords, nowYear, nowMonth, today, activeShift || tenantPolicy);
  const evaluation = evaluateMorningInPunch(now, monthlyUsage, resolvedEmpName, activeShift || tenantPolicy);

  // For re-punch in (resuming duty), canonical in_time MUST remain the original 1st punch in time
  const canonicalInTime = isMultiRePunch ? currentTodayRec.in_time : nowIso;
  const canonicalInLocation = isMultiRePunch ? (currentTodayRec.in_location || location) : location;
  const canonicalInMethod = isMultiRePunch ? (currentTodayRec.in_method || method) : method;

  const inTimeFormatted = new Date(nowIso).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: true });

  // Determine next session number strictly from completed OUT sessions (guarantees consecutive P1, P2, P3...)
  const pOutMatches = Array.from((currentTodayRec?.remarks || '').matchAll(/\[P(\d+)\s+OUT:/gi));
  const completedOutNums = pOutMatches.map(m => parseInt(m[1], 10)).filter(n => !isNaN(n));
  const maxCompletedSession = completedOutNums.length > 0 ? Math.max(...completedOutNums) : (currentTodayRec?.out_time ? 1 : 0);
  const pNum = isMultiRePunch ? Math.max(2, maxCompletedSession + 1) : 1;

  const inLocType = location.startsWith('GPS') ? 'GPS' : 'Web';
  const punchInTag = `[P${pNum} IN: ${inTimeFormatted} (${inLocType})]`;
  let combinedRemarks = '';
  if (isMultiRePunch) {
    const existingRemarks = currentTodayRec?.remarks || '';
    combinedRemarks = sanitizeAttendanceRemarks([existingRemarks, punchInTag].filter(Boolean).join(' '));
    combinedRemarks = [combinedRemarks, `[SessionStart: ${nowIso}]`].join(' ');
  } else {
    combinedRemarks = sanitizeAttendanceRemarks([geofenceRemarks, evaluation.remarks, punchInTag].filter(Boolean).join(' '));
  }

  let resultRecord = {
    id: ensureUuid(existingDb?.id || existingLocal?.id),
    tenant_id: tenantId,
    user_id: userId && isValidUuid(userId) ? userId : null,
    emp_code: resolvedEmpCode,
    emp_name: resolvedEmpName,
    email: normalizedEmail,
    department: resolvedDepartment,
    attendance_date: today,
    ...(isMultiRePunch && gpsTracking(userRole) === 'LIVE_TRACKING'
      ? { gps_duty_sessions: nextDutySession(currentTodayRec, nowIso) } : {}),
    in_time: canonicalInTime,
    out_time: null,
    in_location: canonicalInLocation,
    out_location: null,
    in_method: canonicalInMethod,
    out_method: null,
    total_working_minutes: currentTodayRec?.total_working_minutes || 0,
    status: isMultiRePunch ? (currentTodayRec.status || 'PRESENT') : evaluation.status,
    short_leave_type: isMultiRePunch ? (currentTodayRec.short_leave_type || 'NONE') : evaluation.short_leave_type,
    is_grace_applied: isMultiRePunch ? !!currentTodayRec.is_grace_applied : evaluation.is_grace_applied,
    shift_name: resolvedShiftName,
    is_regularized: false,
    branch_name: branchName || currentTodayRec?.branch_name || employeeBranchFromDb || null,
    remarks: combinedRemarks,
    created_at: currentTodayRec?.created_at || nowIso,
    updated_at: nowIso
  };

  const saved = await persistAttendancePunch(adminClient, resultRecord, tenantId, existingDb, 'IN', isMultiRePunch);
  if (saved.error) {
    console.error('Supabase punchIn save failed:', saved.error);
    return { success: false, error: 'Punch In server par save nahi hua. Kripya dobara try karein.' };
  }
  if (saved.alreadyPunched) return {
    success: false, alreadyPunched: true, data: saved.data,
    error: 'Aapka aaj ka Punch In pehle se saved hai.'
  };
  resultRecord = saved.data;

  // Asynchronous background operations (fire-and-forget for instant <300ms client response)
  (async () => {
    try {
      const gpsMatch = String(location || '').match(/GPS\s*\(\s*([0-9.-]+)\s*,\s*([0-9.-]+)\s*\)/i);
      const resolvedUserId = resultRecord.user_id || (userId && isValidUuid(userId) ? userId : null);
      if (gpsMatch && resolvedUserId) {
        const pLat = parseFloat(gpsMatch[1]);
        const pLng = parseFloat(gpsMatch[2]);
        if (Number.isFinite(pLat) && Number.isFinite(pLng) && pLat >= -90 && pLat <= 90 && pLng >= -180 && pLng <= 180) {
          await adminClient.from('employee_live_locations').insert({
            user_id: resolvedUserId,
            company: userCompany || 'TNT00001',
            branch_code: null,
            latitude: Number(pLat.toFixed(7)),
            longitude: Number(pLng.toFixed(7)),
            accuracy_meters: null,
            speed_kmh: 0,
            battery_pct: null,
            is_charging: false,
            is_moving: false,
            is_mock_gps: false,
            is_offline_synced: false,
            recorded_at: nowIso
          });
        }
      }
    } catch (locErr) {
      console.warn('Could not insert punch-in live location ping:', locErr);
    }

    try {
      const existingIdx = (local?.records || []).findIndex(r => (r.tenant_id || DEFAULT_TENANT_ID) === tenantId && (r.email || '').toLowerCase() === normalizedEmail && r.attendance_date === today);
      if (existingIdx >= 0) {
        local.records[existingIdx] = resultRecord;
      } else {
        local.records.unshift(resultRecord);
      }
      await saveFallbackData(local);
    } catch {}

    try {
      await logAuditAction({
        module: 'attendance',
        action: 'PUNCH_IN',
        details: `Employee ${empName || email} punched in at ${new Date(nowIso).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata' })} on ${today} (${location}) [${evaluation.ruleTitle}]`,
        userEmail: normalizedEmail,
        userName: empName
      });
    } catch {}
  })();

  return {
    success: true,
    message: isMultiRePunch
      ? `Duty Resumed (P${pNum})! Punch In registered at ${inTimeFormatted}`
      : `Punch In (P1) registered: ${evaluation.ruleTitle}`,
    data: resultRecord,
    evaluation,
    monthlyUsage
  };
  } catch (punchInErr) {
    console.error('Fatal unhandled punchIn error:', punchInErr);
    return {
      success: false,
      error: punchInErr?.message ? `Punch In failed: ${punchInErr.message}` : 'Punch In process nahi ho saka. Kripya dobara try karein.'
    };
  }
}

/**
 * 3. Punch Out (Strict 1-Time Punch Out per day)
 */
export async function punchOut({
  email,
  userId,
  empName,
  location = 'Web Terminal',
  method = 'WEB_PUNCH',
  tenantId = DEFAULT_TENANT_ID,
  userCompany = '',
  branchCode = null,
  branchName = null,
  clientPlatform = null
}) {
  try {
    if (!email) return { success: false, error: 'User email is required' };
    tenantId = resolveTenantId(tenantId, userCompany);
    const adminClient = getAdminClient();
    const today = getTodayDateString();
    const nowIso = new Date().toISOString();
    const normalizedEmail = email.trim().toLowerCase();

    const now = new Date();
    const { year: nowYear, month: nowMonth } = getIstDateParts(now);
    const startDateStr = `${nowYear}-${String(nowMonth).padStart(2, '0')}-01`;
    const lastDay = new Date(Date.UTC(nowYear, nowMonth, 0)).getUTCDate();
    const endDateStr = `${nowYear}-${String(nowMonth).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;

    // Execute all independent reads + policy lookup concurrently in 1 batch
    const { local, todayDbRes, monthDbRes, userRole: uRole, initialPolicyRes } = await fetchPunchInitialContext({
      adminClient,
      normalizedEmail,
      today,
      startDateStr,
      endDateStr,
      tenantId,
      userCompany,
      branchName
    });

    if (todayDbRes.error) {
      return { success: false, error: 'Aaj ki attendance verify nahi ho saki. Kripya dobara Punch Out karein.' };
    }

    let existingDb = todayDbRes.data || null;
    let existingLocal = (local?.records || []).find(r => 
      (r.email || '').toLowerCase() === normalizedEmail && 
      r.attendance_date === today
    );

    let existing = existingDb || existingLocal;
    if (existingLocal?.in_time && !existingDb?.in_time) {
      existing = existingLocal;
    }

    if (!existing || !existing.in_time) {
      return {
        success: false,
        error: 'Aapne aaj abhi tak Punch In nahi kiya hai. Punch Out karne ke liye pehle Punch In hona zaroori hai.'
      };
    }

    const punchOutPolicyCheck = await validateServerPunchPolicy({
      userRole: uRole,
      normalizedEmail,
      location,
      method,
      clientPlatform
    });
    if (!punchOutPolicyCheck.ok) {
      return { success: false, error: punchOutPolicyCheck.error };
    }

    const allowMultiPunch = Boolean(
      uRole?.module_access?.allow_multi_punch ||
      uRole?.module_access?.powers?.allow_multi_punch
    );

    if (!allowMultiPunch && existing.out_time) {
      return {
        success: false,
        error: `Aapka aaj ka Final Punch Out (${new Date(existing.out_time).toLocaleTimeString('en-US', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: true })}) pehle hi darj ho chuka hai. Ek din me sirf 1 bar Punch Out allow hai.`,
        alreadyPunchedOut: true,
        data: existing
      };
    }

    if (allowMultiPunch && existing.out_time) {
      return {
        success: false,
        error: `Aap pehle hi Punch Out (${new Date(existing.out_time).toLocaleTimeString('en-US', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: true })}) kar chuke hain. Dobara punch out karne ke liye pehle Punch In karein.`,
        alreadyPunchedOut: true,
        data: existing
      };
    }

    let monthlyRecords = (monthDbRes?.data && monthDbRes.data.length > 0)
      ? monthDbRes.data
      : (local?.records || []).filter(r => 
          (r.email || '').toLowerCase() === normalizedEmail
        );

    let effectiveCompany = userCompany || existing.company_name || '';
    let employeeBranch = branchName || existing.branch_name || '';
    let employeeModuleAccess = null;
    if (uRole) {
      const roleComp = uRole.company || uRole.module_access?.company_name || '';
      const roleBranch = uRole.branch_name || uRole.module_access?.branch_name || '';
      if (roleComp && !effectiveCompany) effectiveCompany = roleComp;
      if (roleBranch && !employeeBranch) employeeBranch = roleBranch;
      if (uRole.module_access) employeeModuleAccess = uRole.module_access;
    }
    if (!employeeBranch && branchCode) employeeBranch = branchCode;
    const effectiveTenant = resolveTenantId(tenantId || uRole?.tenant_id || uRole?.module_access?._tenantId || existing.tenant_id, effectiveCompany);
    const tenantPolicy = await resolveEffectivePunchPolicy({
      initialPolicyRes,
      requestedTenantId: tenantId,
      userCompany,
      requestedBranch: branchName || '',
      effectiveTenant,
      effectiveCompany,
      employeeBranch,
      employeeModuleAccess
    });

    // 1. Mandatory GPS Permission Check (ON / OFF / AUTO)
    const rawGpsMode = tenantPolicy?.require_gps;
    const isStrictGps = rawGpsMode === true || rawGpsMode === 'ON' || rawGpsMode === 'true' || rawGpsMode === 'STRICT';
    const isAutoGps = rawGpsMode === 'AUTO' || rawGpsMode === 'auto';
    const isGpsPunch = location && typeof location === 'string' && location.startsWith('GPS');

    let geofenceRemarks = '';

    if (!isGpsPunch) {
      if (isStrictGps) {
        return {
          success: false,
          error: '⚠️ Mandatory GPS Policy Enforced: Location / GPS permission allow karna anivarya hai. Bina location permission ke Punch Out nahi ho sakta.'
        };
      }
      if (isAutoGps) {
        geofenceRemarks = '[⚠️ GPS Unavailable (Punch Allowed via Auto Fallback)]';
      }
    }

    // 2. Geofence Boundary Check
    if (tenantPolicy?.enable_geofence && Array.isArray(tenantPolicy?.geofence_locations) && tenantPolicy.geofence_locations.length > 0) {
      const activeLocations = tenantPolicy.geofence_locations.filter(loc => loc.is_active !== false && loc.latitude && loc.longitude);
      if (activeLocations.length > 0) {
        const gpsMatch = location?.match(/GPS\s*\(\s*([\d.-]+)\s*,\s*([\d.-]+)\s*\)/i);
        if (gpsMatch) {
          const userLat = parseFloat(gpsMatch[1]);
          const userLon = parseFloat(gpsMatch[2]);

          let minDistance = Infinity;
          let nearestOffice = null;

          for (const loc of activeLocations) {
            const dist = calculateDistanceMeters(userLat, userLon, Number(loc.latitude), Number(loc.longitude));
            if (dist < minDistance) {
              minDistance = dist;
              nearestOffice = loc;
            }
          }

          if (nearestOffice) {
            const allowedRadius = Number(nearestOffice.radius_meters || 200);
            const isWithin = minDistance <= allowedRadius;

            if (!isWithin) {
              if (tenantPolicy.geofence_mode === 'FLAG_OUTSIDE') {
                geofenceRemarks = (geofenceRemarks ? geofenceRemarks + ' ' : '') + `[Outside Geofence: ${minDistance}m from ${nearestOffice.name || 'Office'}]`;
              } else {
                return {
                  success: false,
                  error: `🚫 Office Geofence Violation: Aap "${nearestOffice.name || 'Office'}" se ${minDistance}m door hain (Allowed radius: ${allowedRadius}m). Kripya office campus me aakar punch out karein.`
                };
              }
            } else {
              geofenceRemarks = (geofenceRemarks ? geofenceRemarks + ' ' : '') + `[Inside Geofence: ${minDistance}m from ${nearestOffice.name || 'Office'}]`;
            }
          }
        } else if (isStrictGps) {
          return {
            success: false,
            error: '⚠️ Mandatory GPS Policy Enforced: Valid GPS coordinates prapt nahi ho sake. Kripya location check karein.'
          };
        }
      }
    }

    const activeShift = resolveShiftFromPolicy(tenantPolicy, existing.shift_name);

    const monthlyUsage = calculateMonthlyShortLeaveUsage(monthlyRecords, nowYear, nowMonth, today, activeShift || tenantPolicy);
    const evaluation = evaluateEveningOutPunch(now, existing.in_time, existing, monthlyUsage, empName || email.split('@')[0], activeShift || tenantPolicy);

    // Session duration calculation for multi-punch duty intervals
    let sessionStartMs = new Date(existing.in_time).getTime();
    const sessionMatch = (existing.remarks || '').match(/\[SessionStart:\s*([^\]]+)\]/);
    if (sessionMatch && sessionMatch[1]) {
      const parsedSessionStart = new Date(sessionMatch[1]).getTime();
      if (!isNaN(parsedSessionStart) && parsedSessionStart > sessionStartMs) {
        sessionStartMs = parsedSessionStart;
      }
    }
    const currentSessionMins = Math.max(0, Math.floor((new Date(nowIso).getTime() - sessionStartMs) / 60000));
    const fullDaySpanMins = Math.max(0, Math.floor((new Date(nowIso).getTime() - new Date(existing.in_time).getTime()) / 60000));

    let accumulatedMins = 0;
    if (allowMultiPunch) {
      const prevMins = Number(existing.total_working_minutes) || 0;
      if (prevMins > 0) {
        accumulatedMins = prevMins + currentSessionMins;
      } else {
        accumulatedMins = Math.max(currentSessionMins, evaluation.total_working_minutes || 0, fullDaySpanMins);
      }
      // Safety fallback: if accumulatedMins is suspiciously tiny (<= 1) while fullDaySpanMins is multi-minute,
      // and there's no previous completed P2 session, preserve full day span
      if (accumulatedMins <= 1 && fullDaySpanMins > 1 && (!existing.remarks || !existing.remarks.includes('[P2 OUT:'))) {
        accumulatedMins = Math.max(accumulatedMins, evaluation.total_working_minutes || fullDaySpanMins);
      }
    } else {
      accumulatedMins = evaluation.total_working_minutes || fullDaySpanMins;
    }

    // Determine P number for out punch: strictly match the active session from latest IN punch
    const pInMatches = Array.from((existing.remarks || '').matchAll(/\[P(\d+)\s+IN:/gi));
    const inNums = pInMatches.map(m => parseInt(m[1], 10)).filter(n => !isNaN(n));
    const pNum = inNums.length > 0 ? Math.max(...inNums) : Math.max(1, (existing.out_time ? 2 : 1));

    const sHours = Math.floor(currentSessionMins / 60);
    const sMins = currentSessionMins % 60;
    const sDurationStr = sHours > 0 ? `${sHours}h ${sMins}m` : `${sMins}m`;

    const outLocType = location.startsWith('GPS') ? 'GPS' : 'Web';
    const outTimeFormatted = new Date(nowIso).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: true });
    const punchOutTag = `[P${pNum} OUT: ${outTimeFormatted} (${outLocType}) - P${pNum}: ${sDurationStr}]`;

    // Clean SessionStart tag from remarks and append punch out tag
    let cleanOldRemarks = (existing.remarks || '').replace(/\[SessionStart:\s*[^\]]+\]/g, '').trim();

    // Prevent duplicate evaluation remarks from bloating on multiple punch outs
    let evalRemarksToAdd = evaluation.remarks || '';
    if (evalRemarksToAdd && cleanOldRemarks.includes(evalRemarksToAdd)) {
      evalRemarksToAdd = '';
    }

    const finalRemarks = sanitizeAttendanceRemarks([cleanOldRemarks, geofenceRemarks, evalRemarksToAdd, punchOutTag].filter(Boolean).join(' '));

    let updatedRecord = {
      ...existing,
      email: normalizedEmail,
      out_time: nowIso,
      out_location: location,
      out_method: method,
      total_working_minutes: accumulatedMins,
      status: evaluation.status,
      short_leave_type: evaluation.short_leave_type,
      branch_name: branchName || existing.branch_name || employeeBranch || null,
      remarks: finalRemarks,
      updated_at: nowIso
    };

    let resolvedOutEmpCode = existing.emp_code || '';
    let resolvedOutDept = existing.department || '';
    let resolvedOutEmpName = existing.emp_name || empName || '';

    if ((!resolvedOutEmpCode || !resolvedOutDept || resolvedOutDept === 'General') && uRole) {
      if (!resolvedOutEmpCode) resolvedOutEmpCode = uRole.emp_id || '';
      if (!resolvedOutDept || resolvedOutDept === 'General') resolvedOutDept = uRole.emp_department || 'General';
      if (!resolvedOutEmpName) resolvedOutEmpName = uRole.emp_name || '';
    }

    const resolvedTenantId = existing.tenant_id || tenantId;

    const punchOutRecord = {
      ...updatedRecord,
      id: ensureUuid(existing.id),
      tenant_id: resolvedTenantId,
      user_id: existing.user_id || userId || null,
      emp_code: resolvedOutEmpCode,
      emp_name: resolvedOutEmpName,
      email: normalizedEmail,
      department: resolvedOutDept,
      attendance_date: today,
      in_time: existing.in_time,
      out_time: nowIso,
      in_location: existing.in_location || location,
      out_location: location,
      in_method: existing.in_method || method,
      out_method: method,
      total_working_minutes: accumulatedMins,
      status: evaluation.status,
      branch_name: branchName || existing.branch_name || employeeBranch || null,
      remarks: finalRemarks,
      updated_at: nowIso
    };
    const saved = await persistAttendancePunch(adminClient, punchOutRecord, resolvedTenantId, existingDb, 'OUT');
    if (saved.error) {
      console.error('Supabase punchOut save failed:', saved.error);
      return { success: false, error: 'Punch Out server par save nahi hua. Kripya dobara try karein.' };
    }
    if (saved.alreadyPunched) return {
      success: false, alreadyPunchedOut: true, data: saved.data,
      error: 'Aapka aaj ka Punch Out pehle se saved hai.'
    };
    updatedRecord = saved.data;

    // Fire-and-forget background tasks (location ping, fallback file write, audit log) for <500ms immediate response
    (async () => {
      try {
        const gpsMatch = String(location || '').match(/GPS\s*\(\s*([0-9.-]+)\s*,\s*([0-9.-]+)\s*\)/i);
        const resolvedUserId = updatedRecord.user_id || (userId && isValidUuid(userId) ? userId : null);
        if (gpsMatch && resolvedUserId) {
          const pLat = parseFloat(gpsMatch[1]);
          const pLng = parseFloat(gpsMatch[2]);
          if (Number.isFinite(pLat) && Number.isFinite(pLng) && pLat >= -90 && pLat <= 90 && pLng >= -180 && pLng <= 180) {
            await adminClient.from('employee_live_locations').insert({
              user_id: resolvedUserId,
              company: userCompany || 'TNT00001',
              branch_code: null,
              latitude: Number(pLat.toFixed(7)),
              longitude: Number(pLng.toFixed(7)),
              accuracy_meters: null,
              speed_kmh: 0,
              battery_pct: null,
              is_charging: false,
              is_moving: false,
              is_mock_gps: false,
              is_offline_synced: false,
              recorded_at: nowIso
            });
          }
        }
      } catch (locErr) {
        console.warn('Could not insert punch-out live location ping:', locErr);
      }

      try {
        const existingIdx = (local?.records || []).findIndex(r => (r.email || '').toLowerCase() === normalizedEmail && r.attendance_date === today);
        if (existingIdx >= 0) {
          local.records[existingIdx] = updatedRecord;
        } else {
          local.records.unshift(updatedRecord);
        }
        await saveFallbackData(local);
      } catch {}

      try {
        await logAuditAction({
          module: 'attendance',
          action: 'PUNCH_OUT',
          details: `Employee ${empName || email} punched out at ${new Date(nowIso).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata' })} on ${today} (Worked: ${formatMinutesToHours(evaluation.total_working_minutes)}) [${evaluation.ruleTitle}]`,
          userEmail: normalizedEmail,
          userName: empName
        });
      } catch (aErr) {}
    })();

    return {
      success: true,
      message: allowMultiPunch
        ? `Punch Out (P${pNum}) registered at ${outTimeFormatted}! (P${pNum}: ${sDurationStr}, Total Active: ${formatMinutesToHours(accumulatedMins)})`
        : `Punch Out registered: ${evaluation.ruleTitle}! Total time worked: ${formatMinutesToHours(evaluation.total_working_minutes)}`,
      data: updatedRecord,
      evaluation,
      monthlyUsage
    };
  } catch (fatalErr) {
    console.error('Fatal unhandled punchOut error:', fatalErr);
    return {
      success: false,
      error: fatalErr?.message ? `Punch Out failed: ${fatalErr.message}` : 'Punch Out process nahi ho saka. Kripya dobara try karein.'
    };
  }
}

/**
 * 4. Get Monthly Attendance History for an Employee
 */
export async function getMyAttendanceHistory(userEmail, year, month, tenantId = DEFAULT_TENANT_ID, userCompany = '') {
  if (!userEmail) return { success: false, error: 'User email is required', records: [], summary: {} };
  tenantId = resolveTenantId(tenantId, userCompany);
  const adminClient = getAdminClient();
  const normalizedEmail = (userEmail || '').trim().toLowerCase();

  const targetYear = parseInt(year, 10) || new Date().getFullYear();
  const targetMonth = parseInt(month, 10) || (new Date().getMonth() + 1);

  const startDateStr = `${targetYear}-${String(targetMonth).padStart(2, '0')}-01`;
  const lastDay = new Date(targetYear, targetMonth, 0).getDate();
  const endDateStr = `${targetYear}-${String(targetMonth).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;

  let dbRecords = [];
  try {
    const { data, error } = await adminClient
      .from('attendance_records')
      .select('*')
      .ilike('email', normalizedEmail)
      .eq('tenant_id', tenantId)
      .gte('attendance_date', startDateStr)
      .lte('attendance_date', endDateStr)
      .order('attendance_date', { ascending: false });

    if (!error && data) {
      dbRecords = data;
    }
  } catch (e) {}

  const local = await getFallbackData();
  const localRecords = (local.records || []).filter(r => 
    (r.tenant_id || DEFAULT_TENANT_ID) === tenantId &&
    (r.email || '').toLowerCase() === normalizedEmail &&
    r.attendance_date >= startDateStr &&
    r.attendance_date <= endDateStr
  );

  // Merge map by attendance_date
  const recordsMap = new Map();
  
  // 1. Add DB records first
  dbRecords.forEach(r => {
    recordsMap.set(r.attendance_date, r);
  });

  // 2. Merge local records: if local record has out_time or is newer, replace and sync to DB
  localRecords.forEach(lr => {
    const existing = recordsMap.get(lr.attendance_date);
    if (!existing) {
      recordsMap.set(lr.attendance_date, lr);
    } else {
      if (lr.out_time && !existing.out_time) {
        recordsMap.set(lr.attendance_date, lr);
        // Sync to Supabase
        const cleanPayload = cleanAttendanceRecordForDb(lr, tenantId);
        adminClient.from('attendance_records').upsert(cleanPayload, { onConflict: 'email,attendance_date' }).then(()=>{}).catch(()=>{});
      }
    }
  });

  let records = Array.from(recordsMap.values()).sort((a, b) => b.attendance_date.localeCompare(a.attendance_date));

  let totalPresent = 0;
  let totalLate = 0;
  let totalHalfDay = 0;
  let totalAbsent = 0;
  let totalMissedPunches = 0;
  let totalRegularized = 0;
  let totalMinutesWorked = 0;

  records.forEach(r => {
    if (r.status === 'PRESENT') totalPresent++;
    if (r.status === 'LATE') { totalPresent++; totalLate++; }
    if (r.status === 'HALF_DAY') totalHalfDay++;
    if (r.status === 'ABSENT') totalAbsent++;
    if (r.status === 'REGULARIZED' || r.is_regularized) totalRegularized++;
    if (r.in_time && !r.out_time) totalMissedPunches++;
    totalMinutesWorked += (r.total_working_minutes || 0);
  });

  let tenantPolicy = null;
  try {
    const policyRes = await getTenantAttendancePolicy(tenantId, userCompany);
    if (policyRes?.success && policyRes.data) {
      tenantPolicy = policyRes.data;
    }
  } catch {}
  const shortLeaveUsage = calculateMonthlyShortLeaveUsage(records, targetYear, targetMonth, null, tenantPolicy);

  // Evaluate Sundays in the month with Sunday rules (Min 3 working days & Sandwich rule)
  const recordsMapByDate = new Map(records.map(r => [r.attendance_date, r]));
  const todayStr = getTodayDateString();
  let totalPaidSundays = 0;
  let totalDisallowedSundays = 0;
  let totalSundaysInMonth = 0;

  for (let day = 1; day <= lastDay; day++) {
    const dStr = `${targetYear}-${String(targetMonth).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    const dt = new Date(`${dStr}T00:00:00`);
    if (dt.getDay() === 0) {
      totalSundaysInMonth++;
      const sunEval = evaluateSundayEligibility({
        sundayDateStr: dStr,
        recordsMapByDate,
        todayStr
      });
      if (sunEval.isPaid && sunEval.code !== 'WO-P') {
        totalPaidSundays++;
      } else if (!sunEval.isPaid) {
        totalDisallowedSundays++;
      }
    }
  }

  const totalPayableDays = totalPresent + (totalHalfDay * 0.5) + totalPaidSundays;

  return {
    success: true,
    records,
    startDate: startDateStr,
    endDate: endDateStr,
    summary: {
      totalPresent,
      totalLate,
      totalHalfDay,
      totalAbsent,
      totalMissedPunches,
      totalRegularized,
      totalPaidSundays,
      totalDisallowedSundays,
      totalSundaysInMonth,
      totalPayableDays,
      totalHoursFormatted: formatMinutesToHours(totalMinutesWorked),
      totalMinutesWorked,
      totalLoggedDays: records.length,
      shortLeaveUsage
    }
  };
}

/**
 * 5. Apply for Missing Attendance / Regularization
 */
export async function applyMissingAttendance({
  email,
  userId,
  empName,
  empCode,
  department,
  attendanceDate,
  requestType,
  requestedInTime,
  requestedOutTime,
  reasonType,
  reasonDetails,
  assignedHodEmail,
  assignedHodName,
  tenantId = DEFAULT_TENANT_ID
}) {
  if (!email || !attendanceDate || !requestType || !reasonType || !reasonDetails) {
    return { success: false, error: 'All mandatory fields (Date, Request Type, Reason, Remarks) are required.' };
  }

  const adminClient = getAdminClient();
  const nowIso = new Date().toISOString();
  const cleanEmail = email.trim().toLowerCase();

  const local = await getFallbackData();
  const existingPending = local.requests.find(r => (r.email || '').trim().toLowerCase() === cleanEmail && r.attendance_date === attendanceDate && r.status === 'PENDING');
  if (existingPending) {
    return {
      success: false,
      error: `You already have a pending regularization request for ${attendanceDate}. Please wait for HOD approval.`
    };
  }

  try {
    const { data: dbPending } = await adminClient
      .from('attendance_regularization_requests')
      .select('id')
      .ilike('email', cleanEmail)
      .eq('attendance_date', attendanceDate)
      .eq('status', 'PENDING')
      .eq('tenant_id', tenantId)
      .maybeSingle();
    if (dbPending) {
      return {
        success: false,
        error: `You already have a pending regularization request for ${attendanceDate}. Please wait for HOD approval.`
      };
    }
  } catch {}

  let currentInTime = null;
  let currentOutTime = null;
  try {
    const { data: existingAtt } = await adminClient
      .from('attendance_records')
      .select('in_time, out_time')
      .ilike('email', cleanEmail)
      .eq('attendance_date', attendanceDate)
      .maybeSingle();
    if (existingAtt) {
      currentInTime = existingAtt.in_time || null;
      currentOutTime = existingAtt.out_time || null;
    } else {
      const localAtt = (local.records || []).find(r => (r.email || '').trim().toLowerCase() === cleanEmail && r.attendance_date === attendanceDate);
      if (localAtt) {
        currentInTime = localAtt.in_time || null;
        currentOutTime = localAtt.out_time || null;
      }
    }
  } catch {}

  let finalInIso = null;
  let finalOutIso = null;

  if (requestType === 'MISSED_IN' || requestType === 'BOTH') {
    if (!requestedInTime) throw new Error('Requested In Time is required.');
    const timeClean = requestedInTime.length === 5 ? requestedInTime + ':00' : requestedInTime;
    const inDateObj = new Date(`${attendanceDate}T${timeClean}+05:30`);
    finalInIso = isNaN(inDateObj.getTime()) ? requestedInTime : inDateObj.toISOString();
  }

  if (requestType === 'MISSED_OUT' || requestType === 'BOTH') {
    if (!requestedOutTime) throw new Error('Requested Out Time is required.');
    const timeClean = requestedOutTime.length === 5 ? requestedOutTime + ':00' : requestedOutTime;
    const outDateObj = new Date(`${attendanceDate}T${timeClean}+05:30`);
    finalOutIso = isNaN(outDateObj.getTime()) ? requestedOutTime : outDateObj.toISOString();
  }

  const newRequest = {
    id: ensureUuid(),
    tenant_id: tenantId,
    user_id: userId && isValidUuid(userId) ? userId : null,
    emp_code: empCode || '',
    emp_name: empName || email.split('@')[0],
    email: cleanEmail,
    department: department || '',
    attendance_date: attendanceDate,
    request_type: requestType,
    current_in_time: currentInTime,
    current_out_time: currentOutTime,
    requested_in_time: finalInIso,
    requested_out_time: finalOutIso,
    reason_type: reasonType,
    reason_details: reasonDetails,
    assigned_hod_email: assignedHodEmail || null,
    assigned_hod_name: assignedHodName || 'HOD / Manager',
    status: 'PENDING',
    action_by_user_id: null,
    action_by_name: null,
    action_by_email: null,
    action_at: null,
    action_remarks: null,
    created_at: nowIso,
    updated_at: nowIso
  };

  try {
    const dbPayload = cleanRequestForDb(newRequest, tenantId);
    const { data: dbReq, error: dbErr } = await adminClient
      .from('attendance_regularization_requests')
      .insert([dbPayload])
      .select()
      .single();
    if (dbReq) newRequest.id = dbReq.id;
    if (dbErr) console.error('Supabase applyMissingAttendance insert error:', dbErr);
  } catch (err) {
    console.error('Supabase applyMissingAttendance insert exception:', err);
  }

  local.requests.unshift(newRequest);
  await saveFallbackData(local);

  try {
    await logAuditAction({
      module: 'attendance',
      action: 'REGULARIZATION_APPLIED',
      details: `Missing Attendance applied by ${empName || email} for date ${attendanceDate} (${requestType}: ${reasonType})`,
      userEmail: email,
      userName: empName
    });
  } catch (aErr) {}

  try {
    const { resolveApproverUserIds, triggerPushAlert } = await import('@/utils/fcmPushSender');
    const { buildNotificationUrl } = await import('@/utils/notificationDeepLink');
    const regTenantId = newRequest.tenant_id || tenantId || '';
    const approverIds = await resolveApproverUserIds({
      assignedHodEmail: newRequest.assigned_hod_email,
      tenantId: regTenantId,
      company: newRequest.company,
      department: newRequest.department,
      excludeEmail: cleanEmail
    });
    if (approverIds.length > 0) {
      await triggerPushAlert({
        userIds: approverIds,
        tenantId: regTenantId || null,
        company: newRequest.company || null,
        title: `🕒 Regularization Request: ${newRequest.emp_name}`,
        body: `${attendanceDate} (${requestType}) • Reason: ${reasonType}`,
        url: buildNotificationUrl('/attendance', {
          tab: 'approvals',
          filter: 'regularization',
          requestId: newRequest.id,
          q: newRequest.emp_name || ''
        }),
        tag: `reg-req-${newRequest.id}`,
        data: { type: 'attendance_regularization_applied', requestId: String(newRequest.id) }
      });
    }
  } catch (_) {}

  return {
    success: true,
    message: 'Missing attendance regularization application submitted successfully! Waiting for HOD approval.',
    data: newRequest
  };
}

/**
 * 6. Get User's Regularization Requests
 */
export async function getMyRegularizationRequests(userEmail, tenantId = DEFAULT_TENANT_ID) {
  if (!userEmail) return { success: false, requests: [] };
  tenantId = resolveTenantId(tenantId);
  const adminClient = getAdminClient();
  const normalizedEmail = userEmail.trim().toLowerCase();

  // Always load local fallback
  const local = await getFallbackData();
  const localReqs = local.requests.filter(r => 
    (r.tenant_id || DEFAULT_TENANT_ID) === tenantId &&
    r.email && r.email.trim().toLowerCase() === normalizedEmail
  );
  const localMap = {};
  for (const r of localReqs) localMap[r.id] = r;

  try {
    const { data, error } = await adminClient
      .from('attendance_regularization_requests')
      .select('*')
      .ilike('email', normalizedEmail)
      .eq('tenant_id', tenantId)
      .order('created_at', { ascending: false });

    if (!error && data) {
      // Merge: DB records take priority; add local-only records (newly submitted, not yet synced)
      const dbMap = {};
      for (const r of data) dbMap[r.id] = r;
      // Add local records not yet in DB (e.g., insert failed silently)
      for (const r of localReqs) {
        if (!dbMap[r.id]) dbMap[r.id] = r;
      }
      const merged = Object.values(dbMap).sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
      return { success: true, requests: merged };
    }
  } catch {}

  return { success: true, requests: localReqs };
}

/**
 * 7. Get HOD Pending Regularization Requests
 */
export async function getHodPendingRequests({
  hodEmail,
  userRole = 'agent',
  statusFilter = 'ALL',
  departmentFilter = '',
  tenantId = DEFAULT_TENANT_ID,
  company = '',
  branchScope = null
}) {
  tenantId = resolveTenantId(tenantId, company);
  const adminClient = getAdminClient();
  const isAdmin = userRole === 'admin' || userRole === 'Admin' || userRole === 'Super Admin' || userRole === 'super_admin' || userRole === 'management';

  // Resolve allowed employee emails by company / branch filter if specified
  let allowedEmails = null;
  const shouldFilterBranch = (company && company.toLowerCase() !== 'all')
    || (branchScope && typeof branchScope === 'object' && (!branchScope.isAllBranches || (branchScope.selectedFilter && String(branchScope.selectedFilter).toLowerCase() !== 'all')));
  if (shouldFilterBranch) {
    try {
      const { matchesUserBranchMembership } = (branchScope && typeof branchScope === 'object')
        ? await import('@/utils/branchAccess')
        : { matchesUserBranchMembership: null };
      const { data: uData } = await adminClient
        .from('user_roles')
        .select('email, company, module_access');
      if (uData && Array.isArray(uData)) {
        const matchingUsers = uData.filter(u => matchesEmployeeBranchFilter(u, company, branchScope, matchesUserBranchMembership));
        allowedEmails = new Set(matchingUsers.map(u => (u.email || '').toLowerCase().trim()));
      }
    } catch {}
  }

  // Always load local fallback scoped to tenant and branch
  const local = await getFallbackData();
  const localFiltered = local.requests.filter(r => {
    if ((r.tenant_id || DEFAULT_TENANT_ID) !== tenantId) return false;
    if (departmentFilter && departmentFilter !== 'All' && r.department !== departmentFilter) return false;
    if (allowedEmails && !allowedEmails.has((r.email || '').toLowerCase().trim())) return false;
    if (!isAdmin && hodEmail) {
      return r.assigned_hod_email === hodEmail || (r.assigned_hod_name && r.assigned_hod_name.toLowerCase().includes(hodEmail.split('@')[0].toLowerCase()));
    }
    return true;
  });

  let allRequests = [];

  try {
    let query = adminClient
      .from('attendance_regularization_requests')
      .select('*')
      .eq('tenant_id', tenantId)
      .order('created_at', { ascending: false });

    if (!isAdmin && hodEmail) {
      query = query.or(`assigned_hod_email.eq."${hodEmail}",assigned_hod_name.ilike."%${hodEmail.split('@')[0]}%"`);
    }

    if (departmentFilter && departmentFilter !== 'All') {
      query = query.eq('department', departmentFilter);
    }

    const { data, error } = await query;
    if (!error && data) {
      // Filter DB records by allowed company emails if branch-scoped
      let filteredData = data;
      if (allowedEmails) {
        filteredData = data.filter(r => allowedEmails.has((r.email || '').toLowerCase().trim()));
      }
      // Merge: DB takes priority; add local-only records (newly submitted, not yet synced to DB)
      const dbMap = {};
      for (const r of filteredData) dbMap[r.id] = r;
      for (const r of localFiltered) {
        if (!dbMap[r.id]) dbMap[r.id] = r; // local-only (DB insert may have failed silently)
      }
      allRequests = Object.values(dbMap).sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
    } else {
      allRequests = localFiltered;
    }
  } catch {
    allRequests = localFiltered;
  }

  const counts = {
    all: allRequests.length,
    pending: allRequests.filter(r => r.status === 'PENDING').length,
    approved: allRequests.filter(r => r.status === 'APPROVED').length,
    rejected: allRequests.filter(r => r.status === 'REJECTED').length
  };

  const filtered = allRequests.filter(r => {
    if (statusFilter && statusFilter !== 'ALL') {
      return r.status === statusFilter;
    }
    return true;
  });

  return {
    success: true,
    requests: filtered,
    allRequests,
    counts,
    pendingCount: counts.pending,
    approvedCount: counts.approved,
    rejectedCount: counts.rejected,
    totalCount: counts.all
  };
}

/**
 * 8. HOD Approve Regularization Request -> AUTO UPDATES ATTENDANCE RECORD FOR THAT DATE
 */
export async function approveRegularizationRequest({
  requestId,
  actionByName,
  actionByEmail,
  actionRemarks = '',
  tenantId = DEFAULT_TENANT_ID
}) {
  if (!requestId) return { success: false, error: 'Request ID is required' };
  const adminClient = getAdminClient();
  const nowIso = new Date().toISOString();

  const local = await getFallbackData();
  let reqIdx = local.requests.findIndex(r => r.id === requestId);
  let request = reqIdx >= 0 ? local.requests[reqIdx] : null;

  // If not found in local, fetch from DB
  if (!request) {
    try {
      const { data: dbReq } = await adminClient
        .from('attendance_regularization_requests')
        .select('*')
        .eq('id', requestId)
        .maybeSingle();
      if (dbReq) request = dbReq;
    } catch {}
  }

  if (!request) {
    return { success: false, error: 'Regularization request not found.' };
  }

  if (request.status !== 'PENDING') {
    return {
      success: false,
      error: `This request has already been ${request.status.toLowerCase()}.`
    };
  }

  // Mark request as APPROVED
  request.status = 'APPROVED';
  request.action_by_name = actionByName || actionByEmail || 'HOD Approver';
  request.action_by_email = actionByEmail || '';
  request.action_at = nowIso;
  request.action_remarks = actionRemarks || 'Approved by HOD';
  request.updated_at = nowIso;
  
  if (reqIdx >= 0) {
    local.requests[reqIdx] = request;
  } else {
    local.requests.unshift(request);
  }

  // CRITICAL: Fetch existing attendance record from local + Supabase so existing In/Out punch is NEVER lost on partial regularization (e.g. MISSED_IN preserves existing out_time)
  const cleanEmail = (request.email || '').trim().toLowerCase();
  let attIdx = local.records.findIndex(r => (r.email || '').trim().toLowerCase() === cleanEmail && r.attendance_date === request.attendance_date);
  let dbExistingAtt = null;
  try {
    const { data: dbAtt } = await adminClient
      .from('attendance_records')
      .select('*')
      .ilike('email', cleanEmail)
      .eq('attendance_date', request.attendance_date)
      .maybeSingle();
    if (dbAtt) dbExistingAtt = dbAtt;
  } catch (e) {
    console.warn('Supabase lookup in approveRegularizationRequest warning:', e);
  }

  const existingAtt = dbExistingAtt || (attIdx >= 0 ? local.records[attIdx] : null);
  const reqType = String(request.request_type || '').toUpperCase();
  const hasNewIn = (reqType === 'MISSED_IN' || reqType === 'BOTH' || !reqType) && Boolean(request.requested_in_time);
  const hasNewOut = (reqType === 'MISSED_OUT' || reqType === 'BOTH' || !reqType) && Boolean(request.requested_out_time);

  const finalInTime = hasNewIn
    ? request.requested_in_time
    : (existingAtt?.in_time || request.current_in_time || request.requested_in_time || null);
  const finalOutTime = hasNewOut
    ? request.requested_out_time
    : (existingAtt?.out_time || request.current_out_time || request.requested_out_time || null);
  const totalMinutes = calculateMinutesBetween(finalInTime, finalOutTime);

  const preservedInLocation = hasNewIn ? 'Regularized' : (existingAtt?.in_location || (finalInTime ? 'Regularized' : null));
  const preservedOutLocation = hasNewOut ? 'Regularized' : (existingAtt?.out_location || (finalOutTime ? 'Regularized' : null));
  const preservedInMethod = hasNewIn ? 'REGULARIZED' : (existingAtt?.in_method || (finalInTime ? 'REGULARIZED' : null));
  const preservedOutMethod = hasNewOut ? 'REGULARIZED' : (existingAtt?.out_method || (finalOutTime ? 'REGULARIZED' : null));

  let finalStatus = 'REGULARIZED';
  if (totalMinutes > 0 && totalMinutes < 240) {
    finalStatus = 'HALF_DAY';
  }

  let updatedAtt = null;

  if (existingAtt || attIdx >= 0) {
    const baseRec = existingAtt || local.records[attIdx];
    updatedAtt = {
      ...baseRec,
      id: baseRec.id || ensureUuid(),
      tenant_id: baseRec.tenant_id || tenantId,
      user_id: (baseRec.user_id && isValidUuid(baseRec.user_id)) ? baseRec.user_id : (request.user_id && isValidUuid(request.user_id) ? request.user_id : null),
      emp_code: baseRec.emp_code || request.emp_code || '',
      emp_name: baseRec.emp_name || request.emp_name,
      email: cleanEmail,
      department: baseRec.department || request.department || '',
      attendance_date: request.attendance_date,
      in_time: finalInTime,
      out_time: finalOutTime,
      in_location: preservedInLocation,
      out_location: preservedOutLocation,
      in_method: preservedInMethod,
      out_method: preservedOutMethod,
      total_working_minutes: totalMinutes,
      status: finalStatus,
      is_regularized: true,
      regularization_id: isValidUuid(requestId) ? requestId : null,
      remarks: `Regularized & Approved by HOD: ${request.reason_details}`,
      created_at: baseRec.created_at || nowIso,
      updated_at: nowIso
    };
    if (attIdx >= 0) {
      local.records[attIdx] = updatedAtt;
    } else {
      local.records.unshift(updatedAtt);
    }
  } else {
    updatedAtt = {
      id: ensureUuid(),
      tenant_id: tenantId,
      user_id: request.user_id && isValidUuid(request.user_id) ? request.user_id : null,
      emp_code: request.emp_code || '',
      emp_name: request.emp_name,
      email: cleanEmail,
      department: request.department || '',
      attendance_date: request.attendance_date,
      in_time: finalInTime,
      out_time: finalOutTime,
      in_location: preservedInLocation,
      out_location: preservedOutLocation,
      in_method: preservedInMethod,
      out_method: preservedOutMethod,
      total_working_minutes: totalMinutes,
      status: finalStatus,
      is_regularized: true,
      regularization_id: isValidUuid(requestId) ? requestId : null,
      remarks: `Regularized by HOD: ${request.reason_details}`,
      created_at: nowIso,
      updated_at: nowIso
    };
    local.records.unshift(updatedAtt);
  }

  await saveFallbackData(local);

  // Update Supabase database
  try {
    const { error: reqErr } = await adminClient
      .from('attendance_regularization_requests')
      .update({
        status: 'APPROVED',
        action_by_name: actionByName || 'HOD Approver',
        action_by_email: actionByEmail || '',
        action_at: nowIso,
        action_remarks: actionRemarks || 'Approved by HOD',
        updated_at: nowIso
      })
      .eq('id', ensureUuid(requestId))
      .eq('tenant_id', tenantId);

    if (reqErr) console.error('Supabase approve request error:', reqErr);

    const dbAttPayload = cleanAttendanceRecordForDb({
      id: updatedAtt?.id,
      tenant_id: updatedAtt?.tenant_id || tenantId,
      user_id: updatedAtt?.user_id || request.user_id,
      emp_code: updatedAtt?.emp_code || request.emp_code || '',
      emp_name: updatedAtt?.emp_name || request.emp_name,
      email: cleanEmail,
      department: updatedAtt?.department || request.department || '',
      attendance_date: request.attendance_date,
      in_time: finalInTime,
      out_time: finalOutTime,
      in_location: preservedInLocation,
      out_location: preservedOutLocation,
      in_method: preservedInMethod,
      out_method: preservedOutMethod,
      total_working_minutes: totalMinutes,
      status: finalStatus,
      is_regularized: true,
      regularization_id: isValidUuid(requestId) ? requestId : null,
      remarks: updatedAtt?.remarks || `Regularized by HOD: ${request.reason_details}`,
      updated_at: nowIso
    }, updatedAtt?.tenant_id || tenantId);

    const { error: attErr } = await adminClient
      .from('attendance_records')
      .upsert(dbAttPayload, { onConflict: 'email,attendance_date' });

    if (attErr) {
      console.warn('Supabase approve attendance upsert by email,date warning, retrying by id:', attErr);
      const { error: idErr } = await adminClient
        .from('attendance_records')
        .upsert(dbAttPayload, { onConflict: 'id' });
      if (idErr) console.error('Supabase approve attendance upsert error:', idErr);
    }
  } catch (dbErr) {
    console.error('Supabase approve exception:', dbErr);
  }

  try {
    await logAuditAction({
      module: 'attendance',
      action: 'REGULARIZATION_APPROVED',
      details: `HOD (${actionByName || actionByEmail}) APPROVED regularization for ${request.emp_name} on date ${request.attendance_date}. In: ${finalInTime ? new Date(finalInTime).toLocaleTimeString('en-US', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: true }) : 'N/A'}, Out: ${finalOutTime ? new Date(finalOutTime).toLocaleTimeString('en-US', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: true }) : 'N/A'}`,
      userEmail: actionByEmail,
      userName: actionByName
    });
  } catch (aErr) {}

  try {
    const { triggerPushAlert } = await import('@/utils/fcmPushSender');
    const { buildNotificationUrl } = await import('@/utils/notificationDeepLink');
    const regTenantId = request.tenant_id || tenantId || '';
    await triggerPushAlert({
      userIds: request.user_id ? [request.user_id] : [],
      emails: request.email ? [request.email] : [],
      tenantId: regTenantId || null,
      title: `✅ Regularization Approved (${request.attendance_date})`,
      body: `Approved by ${request.action_by_name}${actionRemarks ? ` • ${actionRemarks}` : ''}`,
      url: buildNotificationUrl('/attendance', {
        tab: 'regularization',
        requestId: request.id
      }),
      tag: `reg-approved-${request.id}`,
      data: { type: 'attendance_regularization_approved', requestId: String(request.id) }
    });
  } catch (_) {}

  return {
    success: true,
    message: `Regularization request for ${request.emp_name} (${request.attendance_date}) approved successfully! Attendance record updated.`,
    request,
    attendance: updatedAtt
  };
}

/**
 * 9. HOD Reject Regularization Request
 */
export async function rejectRegularizationRequest({
  requestId,
  actionByName,
  actionByEmail,
  actionRemarks = 'Rejected by HOD',
  tenantId = DEFAULT_TENANT_ID
}) {
  if (!requestId) return { success: false, error: 'Request ID is required' };
  const adminClient = getAdminClient();
  const nowIso = new Date().toISOString();

  const local = await getFallbackData();
  let reqIdx = local.requests.findIndex(r => r.id === requestId);
  let request = reqIdx >= 0 ? local.requests[reqIdx] : null;

  if (!request) {
    try {
      const { data: dbReq } = await adminClient
        .from('attendance_regularization_requests')
        .select('*')
        .eq('id', requestId)
        .eq('tenant_id', tenantId)
        .maybeSingle();
      if (dbReq) request = dbReq;
    } catch {}
  }

  if (!request) return { success: false, error: 'Request not found.' };

  if (request.status !== 'PENDING') {
    return {
      success: false,
      error: `Request has already been ${request.status.toLowerCase()}.`
    };
  }

  request.status = 'REJECTED';
  request.action_by_name = actionByName || actionByEmail || 'HOD';
  request.action_by_email = actionByEmail || '';
  request.action_at = nowIso;
  request.action_remarks = actionRemarks;
  request.updated_at = nowIso;

  if (reqIdx >= 0) {
    local.requests[reqIdx] = request;
  } else {
    local.requests.unshift(request);
  }

  await saveFallbackData(local);

  try {
    await adminClient
      .from('attendance_regularization_requests')
      .update({
        status: 'REJECTED',
        action_by_name: actionByName || 'HOD',
        action_by_email: actionByEmail || '',
        action_at: nowIso,
        action_remarks: actionRemarks,
        updated_at: nowIso
      })
      .eq('id', ensureUuid(requestId))
      .eq('tenant_id', tenantId);
  } catch (err) {
    console.error('Supabase reject request error:', err);
  }

  try {
    await logAuditAction({
      module: 'attendance',
      action: 'REGULARIZATION_REJECTED',
      details: `HOD (${actionByName || actionByEmail}) REJECTED missing attendance request for ${request.emp_name} on date ${request.attendance_date}. Reason: ${actionRemarks}`,
      userEmail: actionByEmail,
      userName: actionByName
    });
  } catch (aErr) {}

  try {
    const { triggerPushAlert } = await import('@/utils/fcmPushSender');
    const { buildNotificationUrl } = await import('@/utils/notificationDeepLink');
    const regTenantId = request.tenant_id || tenantId || '';
    await triggerPushAlert({
      userIds: request.user_id ? [request.user_id] : [],
      emails: request.email ? [request.email] : [],
      tenantId: regTenantId || null,
      title: `❌ Regularization Rejected (${request.attendance_date})`,
      body: `Reason: ${actionRemarks}`,
      url: buildNotificationUrl('/attendance', {
        tab: 'regularization',
        requestId: request.id
      }),
      tag: `reg-rejected-${request.id}`,
      data: { type: 'attendance_regularization_rejected', requestId: String(request.id) }
    });
  } catch (_) {}

  return {
    success: true,
    message: `Regularization request for ${request.emp_name} rejected.`,
    request
  };
}

/**
 * 9.0. Employee Cancel Own Pending Regularization Request
 */
export async function cancelRegularizationRequest({
  requestId,
  email,
  tenantId = DEFAULT_TENANT_ID
}) {
  if (!requestId) return { success: false, error: 'Request ID is required.' };
  const cleanEmail = String(email || '').trim().toLowerCase();
  if (!cleanEmail) return { success: false, error: 'Employee email is required.' };

  tenantId = resolveTenantId(tenantId);
  const adminClient = getAdminClient();
  const nowIso = new Date().toISOString();

  const local = await getFallbackData();
  const reqIdx = (local.requests || []).findIndex(r => r.id === requestId);
  let request = reqIdx >= 0 ? local.requests[reqIdx] : null;

  if (!request) {
    try {
      const { data: dbReq } = await adminClient
        .from('attendance_regularization_requests')
        .select('*')
        .eq('id', requestId)
        .eq('tenant_id', tenantId)
        .maybeSingle();
      if (dbReq) request = dbReq;
    } catch {}
  }

  if (!request) {
    return { success: false, error: 'Missing punch application not found.' };
  }

  if ((request.email || '').trim().toLowerCase() !== cleanEmail) {
    return { success: false, error: 'You can only cancel your own missing punch application.' };
  }

  if (request.status !== 'PENDING') {
    return {
      success: false,
      error: `Cannot cancel because this request is already ${String(request.status || '').toLowerCase()}.`
    };
  }

  request.status = 'CANCELLED';
  request.action_remarks = 'Cancelled by employee';
  request.action_at = nowIso;
  request.updated_at = nowIso;

  if (reqIdx >= 0) {
    local.requests[reqIdx] = request;
  } else {
    local.requests.unshift(request);
  }
  await saveFallbackData(local);

  try {
    await adminClient
      .from('attendance_regularization_requests')
      .update({
        status: 'CANCELLED',
        action_remarks: 'Cancelled by employee',
        action_at: nowIso,
        updated_at: nowIso
      })
      .eq('id', ensureUuid(requestId))
      .eq('tenant_id', tenantId)
      .eq('status', 'PENDING');
  } catch (err) {
    console.error('Supabase cancel regularization request error:', err);
  }

  try {
    await logAuditAction({
      module: 'attendance',
      action: 'REGULARIZATION_CANCELLED',
      details: `Employee (${request.emp_name || cleanEmail}) cancelled pending missing attendance request for date ${request.attendance_date}.`,
      userEmail: cleanEmail,
      userName: request.emp_name || cleanEmail
    });
  } catch {}

  return {
    success: true,
    message: `Missing punch application for ${request.attendance_date} cancelled.`,
    request
  };
}

/**
 * 9.1. Bulk Approve Regularization Requests
 */
export async function bulkApproveRegularizationRequests({
  requestIds = [],
  actionByName,
  actionByEmail,
  actionRemarks = 'Bulk Approved by HOD',
  tenantId = DEFAULT_TENANT_ID
}) {
  if (!requestIds || requestIds.length === 0) {
    return { success: false, error: 'No requests selected for bulk approval.' };
  }

  let approvedCount = 0;
  let failedCount = 0;
  const errors = [];

  for (const reqId of requestIds) {
    try {
      const res = await approveRegularizationRequest({
        requestId: reqId,
        actionByName,
        actionByEmail,
        actionRemarks,
        tenantId
      });
      if (res.success) {
        approvedCount++;
      } else {
        failedCount++;
        errors.push(`Request ${reqId}: ${res.error}`);
      }
    } catch (err) {
      failedCount++;
      errors.push(`Request ${reqId}: ${err.message}`);
    }
  }

  return {
    success: approvedCount > 0,
    approvedCount,
    failedCount,
    errors,
    message: `Successfully approved ${approvedCount} request(s).${failedCount > 0 ? ` (${failedCount} failed)` : ''}`
  };
}

/**
 * 9.2. Bulk Reject Regularization Requests
 */
export async function bulkRejectRegularizationRequests({
  requestIds = [],
  actionByName,
  actionByEmail,
  actionRemarks = 'Bulk Rejected by HOD',
  tenantId = DEFAULT_TENANT_ID
}) {
  if (!requestIds || requestIds.length === 0) {
    return { success: false, error: 'No requests selected for bulk rejection.' };
  }

  let rejectedCount = 0;
  let failedCount = 0;
  const errors = [];

  for (const reqId of requestIds) {
    try {
      const res = await rejectRegularizationRequest({
        requestId: reqId,
        actionByName,
        actionByEmail,
        actionRemarks,
        tenantId
      });
      if (res.success) {
        rejectedCount++;
      } else {
        failedCount++;
        errors.push(`Request ${reqId}: ${res.error}`);
      }
    } catch (err) {
      failedCount++;
      errors.push(`Request ${reqId}: ${err.message}`);
    }
  }

  return {
    success: rejectedCount > 0,
    rejectedCount,
    failedCount,
    errors,
    message: `Successfully rejected ${rejectedCount} request(s).${failedCount > 0 ? ` (${failedCount} failed)` : ''}`
  };
}

/**
 * 9.3. Direct Manual Attendance Correction / Override (Admin / HOD)
 */
export async function directCorrectAttendanceRecord({
  tenantId = DEFAULT_TENANT_ID,
  userCompany = '',
  email,
  userId = null,
  empName = '',
  empCode = '',
  department = '',
  attendanceDate,
  inTime = null,
  outTime = null,
  status = 'PRESENT',
  isRegularized = true,
  remarks = '',
  correctedByName = 'Admin',
  correctedByEmail = ''
}) {
  if (!email || !attendanceDate) {
    return { success: false, error: 'Employee email and attendance date are required.' };
  }

  const effectiveTenantId = resolveTenantId(tenantId, userCompany);
  const cleanEmail = email.trim().toLowerCase();
  const adminClient = getAdminClient();
  const nowIso = new Date().toISOString();

  // Convert inTime to ISO in IST
  let finalInIso = null;
  if (inTime && status !== 'ABSENT' && status !== 'WEEK_OFF' && status !== 'LWP' && status !== 'CPL') {
    if (typeof inTime === 'string' && inTime.includes('T')) {
      const d = new Date(inTime);
      finalInIso = isNaN(d.getTime()) ? null : d.toISOString();
    } else if (typeof inTime === 'string' && inTime.trim()) {
      const cleanIn = inTime.trim().length === 5 ? `${inTime.trim()}:00` : inTime.trim();
      const inDateObj = new Date(`${attendanceDate}T${cleanIn}+05:30`);
      finalInIso = isNaN(inDateObj.getTime()) ? null : inDateObj.toISOString();
    }
  }

  // Convert outTime to ISO in IST
  let finalOutIso = null;
  if (outTime && status !== 'ABSENT' && status !== 'WEEK_OFF' && status !== 'LWP' && status !== 'CPL') {
    if (typeof outTime === 'string' && outTime.includes('T')) {
      const d = new Date(outTime);
      finalOutIso = isNaN(d.getTime()) ? null : d.toISOString();
    } else if (typeof outTime === 'string' && outTime.trim()) {
      const cleanOut = outTime.trim().length === 5 ? `${outTime.trim()}:00` : outTime.trim();
      let outDateObj = new Date(`${attendanceDate}T${cleanOut}+05:30`);
      if (finalInIso && !isNaN(outDateObj.getTime())) {
        const inDateObj = new Date(finalInIso);
        if (outDateObj < inDateObj) {
          outDateObj = new Date(outDateObj.getTime() + 24 * 60 * 60 * 1000);
        }
      }
      finalOutIso = isNaN(outDateObj.getTime()) ? null : outDateObj.toISOString();
    }
  }

  // Calculate working minutes
  let totalMinutes = 0;
  if (finalInIso && finalOutIso) {
    totalMinutes = calculateMinutesBetween(finalInIso, finalOutIso);
  }

  // Fallback data
  const local = await getFallbackData();
  let attIdx = (local.records || []).findIndex(r => 
    (r.email || '').toLowerCase() === cleanEmail && 
    r.attendance_date === attendanceDate
  );

  let existingRecord = attIdx >= 0 ? local.records[attIdx] : null;
  let recordId = existingRecord?.id || null;

  // If not found in local, search Supabase
  if (!recordId) {
    try {
      const { data: dbRec } = await adminClient
        .from('attendance_records')
        .select('*')
        .eq('tenant_id', effectiveTenantId)
        .eq('email', cleanEmail)
        .eq('attendance_date', attendanceDate)
        .maybeSingle();

      if (dbRec) {
        existingRecord = dbRec;
        recordId = dbRec.id;
        if (!userId && dbRec.user_id) userId = dbRec.user_id;
        if (!empName && dbRec.emp_name) empName = dbRec.emp_name;
        if (!empCode && dbRec.emp_code) empCode = dbRec.emp_code;
        if (!department && dbRec.department) department = dbRec.department;
      }
    } catch (e) {
      console.warn('Supabase lookup warning in directCorrectAttendanceRecord:', e);
    }
  }

  // If still no user details, resolve from user_roles
  if (!empName || !empCode || !department) {
    try {
      const { data: uData } = await adminClient
        .from('user_roles')
        .select('user_id, emp_name, emp_id, emp_department')
        .eq('email', cleanEmail)
        .maybeSingle();
      if (uData) {
        if (!userId && uData.user_id) userId = uData.user_id;
        if (!empName && uData.emp_name) empName = uData.emp_name;
        if (!empCode && uData.emp_id) empCode = uData.emp_id;
        if (!department && uData.emp_department) department = uData.emp_department;
      }
    } catch {}
  }

  const finalRecordId = ensureUuid(recordId || undefined);

  const isNoPunchStatus = status === 'ABSENT' || status === 'WEEK_OFF' || status === 'LWP' || status === 'CPL';

  const defaultRemarks = status === 'LWP' 
    ? `LWP (Leave Without Pay) applied by ${correctedByName || 'Admin'}` 
    : status === 'CPL' 
    ? `CPL (Compensatory Off) applied by ${correctedByName || 'Admin'}` 
    : `Manually corrected by ${correctedByName || 'Admin'}`;

  const updatedRecord = {
    id: finalRecordId,
    tenant_id: effectiveTenantId,
    user_id: (userId && isValidUuid(userId)) ? userId : (existingRecord?.user_id && isValidUuid(existingRecord.user_id) ? existingRecord.user_id : null),
    emp_code: empCode || existingRecord?.emp_code || '',
    emp_name: empName || existingRecord?.emp_name || cleanEmail.split('@')[0],
    email: cleanEmail,
    department: department || existingRecord?.department || 'General',
    attendance_date: attendanceDate,
    in_time: isNoPunchStatus ? null : finalInIso,
    out_time: isNoPunchStatus ? null : finalOutIso,
    in_location: isNoPunchStatus ? null : 'Manual Correction (Admin/HOD)',
    out_location: isNoPunchStatus ? null : (finalOutIso ? 'Manual Correction (Admin/HOD)' : null),
    in_method: 'MANUAL_CORRECTION',
    out_method: finalOutIso ? 'MANUAL_CORRECTION' : null,
    total_working_minutes: isNoPunchStatus ? 0 : totalMinutes,
    status: status,
    short_leave_type: existingRecord?.short_leave_type || 'NONE',
    is_grace_applied: existingRecord?.is_grace_applied || false,
    shift_name: existingRecord?.shift_name || 'Regular Shift',
    is_regularized: (status === 'LWP' || status === 'WEEK_OFF' || status === 'ABSENT') 
      ? false 
      : Boolean(status === 'REGULARIZED' || isRegularized),
    regularization_id: existingRecord?.regularization_id && isValidUuid(existingRecord.regularization_id) ? existingRecord.regularization_id : null,
    remarks: remarks || defaultRemarks,
    created_at: existingRecord?.created_at || nowIso,
    updated_at: nowIso
  };

  if (attIdx >= 0) {
    local.records[attIdx] = updatedRecord;
  } else {
    local.records.unshift(updatedRecord);
  }
  await saveFallbackData(local);

  // Upsert to Supabase
  try {
    const dbPayload = cleanAttendanceRecordForDb(updatedRecord, effectiveTenantId);
    const { error: attErr } = await adminClient
      .from('attendance_records')
      .upsert(dbPayload, { onConflict: 'email,attendance_date' });

    if (attErr) {
      console.warn('Upsert by email,attendance_date failed, trying by id:', attErr);
      const { error: idErr } = await adminClient
        .from('attendance_records')
        .upsert(dbPayload, { onConflict: 'id' });
      if (idErr) {
        console.error('Supabase directCorrectAttendanceRecord upsert error:', idErr);
      }
    }
  } catch (dbErr) {
    console.error('Supabase directCorrectAttendanceRecord exception:', dbErr);
  }

  // Audit Log
  try {
    const formattedIn = finalInIso ? new Date(finalInIso).toLocaleTimeString('en-US', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: true }) : 'None';
    const formattedOut = finalOutIso ? new Date(finalOutIso).toLocaleTimeString('en-US', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: true }) : 'None';
    await logAuditAction({
      module: 'attendance',
      action: 'ATTENDANCE_MANUALLY_CORRECTED',
      details: `${correctedByName || correctedByEmail || 'Admin'} manually corrected attendance for ${updatedRecord.emp_name} (${cleanEmail}) on ${attendanceDate} to Status: ${status}, In: ${formattedIn}, Out: ${formattedOut}, Duration: ${formatMinutesToHours(totalMinutes)}. Remarks: ${updatedRecord.remarks}`,
      userEmail: correctedByEmail,
      userName: correctedByName
    });
  } catch {}

  return {
    success: true,
    message: `Attendance for ${updatedRecord.emp_name} on ${attendanceDate} has been updated successfully.`,
    record: updatedRecord
  };
}

/**
 * 10. Get Master Team Attendance (for HOD / Admin Reports)
 */
export async function getTeamAttendanceMaster({
  date = getTodayDateString(),
  startDate = '',
  endDate = '',
  department = '',
  tenantId = DEFAULT_TENANT_ID,
  company = '',
  branchScope = null
}) {
  tenantId = resolveTenantId(tenantId, company);
  const adminClient = getAdminClient();
  let dbRecords = [];
  let allUsers = [];

  const isRange = Boolean((startDate && endDate) && (startDate !== endDate));
  const effectiveStart = startDate || date;
  const effectiveEnd = endDate || date;

  try {
    const { matchesUserBranchMembership } = (branchScope && typeof branchScope === 'object')
      ? await import('@/utils/branchAccess')
      : { matchesUserBranchMembership: null };
    const { data: usersData, error: uErr } = await fetchAllPaginatedRows(() =>
      adminClient
        .from('user_roles')
        .select('user_id, emp_name, email, emp_id, emp_department, emp_designation, tracking_policy, module_access, created_at, is_approved, role, company')
        .order('user_id', { ascending: true })
    );
    if (!uErr && Array.isArray(usersData)) {
      const filteredUsers = usersData.filter(u => matchesEmployeeBranchFilter(u, company, branchScope, matchesUserBranchMembership));

      allUsers = filteredUsers
        .filter(u => {
          // Team Management Approval Status = Approved
          if (u.is_approved !== true) return false;
          // Must not be a customer
          if (u.role === 'customer') return false;
          const status = u.module_access?.emp_status;
          return status !== 'InActive' && status !== 'Terminated' && status !== 'Resigned' && status !== 'Trash' && status !== 'Draft';
        })
        .map(u => ({
          user_id: u.user_id,
          emp_name: u.emp_name,
          email: (u.email || '').trim().toLowerCase(),
          emp_code: u.emp_id || '',
          emp_id: u.emp_id || '',
          department: u.emp_department || 'General',
          designation: u.emp_designation || u.module_access?.emp_designation || u.role || 'Staff',
          emp_status: u.module_access?.emp_status || 'Active',
          tracking_policy: u.tracking_policy || u.module_access?.tracking_policy || 'PUNCH_ONLY',
          created_at: u.created_at,
          module_access: u.module_access
        }));
    }
  } catch {}

  const approvedUserEmails = new Set(allUsers.map(u => u.email?.toLowerCase()));
  const approvedUserIds = new Set(allUsers.map(u => u.user_id).filter(Boolean));

  try {
    const { data, error } = await fetchAllPaginatedRows(() => {
      let q = adminClient
        .from('attendance_records')
        .select('*')
        .eq('tenant_id', tenantId);

      if (isRange) {
        q = q.gte('attendance_date', effectiveStart).lte('attendance_date', effectiveEnd);
      } else {
        q = q.eq('attendance_date', effectiveStart);
      }

      if (department && department !== 'All') {
        q = q.eq('department', department);
      }

      return q.order('id', { ascending: true });
    });
    if (!error && data && data.length > 0) {
      // Keep records only for approved team members
      dbRecords = data.filter(r => {
        if (r.user_id && approvedUserIds.has(r.user_id)) return true;
        if (r.email && approvedUserEmails.has((r.email || '').toLowerCase())) return true;
        return false;
      });
    }
  } catch {}

  const local = await getFallbackData();
  const localDayRecs = (local.records || []).filter(r => {
    if ((r.tenant_id || DEFAULT_TENANT_ID) !== tenantId) return false;
    if (isRange) {
      if (r.attendance_date < effectiveStart || r.attendance_date > effectiveEnd) return false;
    } else {
      if (r.attendance_date !== effectiveStart) return false;
    }
    if (department && department !== 'All' && r.department !== department) return false;
    // Only approved team members
    if (r.user_id && approvedUserIds.has(r.user_id)) return true;
    if (r.email && approvedUserEmails.has((r.email || '').toLowerCase())) return true;
    return false;
  });

  const dayMap = new Map();
  dbRecords.forEach(r => dayMap.set(`${(r.email || '').toLowerCase()}_${r.attendance_date}`, r));
  localDayRecs.forEach(lr => {
    const key = `${(lr.email || '').toLowerCase()}_${lr.attendance_date}`;
    const existing = dayMap.get(key);
    if (!existing || (lr.out_time && !existing.out_time)) {
      dayMap.set(key, lr);
    }
  });
  dbRecords = Array.from(dayMap.values());

  const userMapByEmail = new Map((allUsers || []).map(u => [u.email?.toLowerCase(), u]));
  const userMapById = new Map((allUsers || []).map(u => [u.user_id, u]));
  const localMap = new Map((local.records || []).map(lr => [`${(lr.email || '').toLowerCase()}_${lr.attendance_date}`, lr]));

  const enrichedDbRecords = dbRecords.map(r => {
    const user = (r.user_id && userMapById.get(r.user_id)) || userMapByEmail.get(r.email?.toLowerCase());
    const localRec = localMap.get(`${(r.email || '').toLowerCase()}_${r.attendance_date}`);

    // Resolve effective status from DB/local and remarks tags
    let effectiveStatus = r.status || localRec?.status || 'PRESENT';
    const combinedRemarks = r.remarks || localRec?.remarks || '';
    const rem = combinedRemarks.toLowerCase();

    if (effectiveStatus === 'ON_LEAVE' || effectiveStatus === 'WEEK_OFF') {
      if (rem.includes('[week_off]') || rem.includes('week off') || rem.includes('paid week off')) {
        effectiveStatus = 'WEEK_OFF';
      } else if (rem.includes('[lwp]') || rem.includes('leave without pay') || rem.includes('lwp')) {
        effectiveStatus = 'LWP';
      } else if (rem.includes('[cpl]') || rem.includes('comp off') || rem.includes('compensatory') || rem.includes('cpl')) {
        effectiveStatus = 'CPL';
      }
    } else if (rem.includes('[week_off]')) {
      effectiveStatus = 'WEEK_OFF';
    } else if (rem.includes('[lwp]')) {
      effectiveStatus = 'LWP';
    } else if (rem.includes('[cpl]')) {
      effectiveStatus = 'CPL';
    }

    const isNonWorking = effectiveStatus === 'WEEK_OFF' || effectiveStatus === 'LWP' || effectiveStatus === 'CPL' || effectiveStatus === 'ABSENT';

    return {
      ...r,
      status: effectiveStatus,
      in_time: isNonWorking ? null : r.in_time,
      out_time: isNonWorking ? null : r.out_time,
      total_working_minutes: isNonWorking ? 0 : (r.total_working_minutes || 0),
      is_regularized: (effectiveStatus === 'WEEK_OFF' || effectiveStatus === 'LWP' || effectiveStatus === 'ABSENT') ? false : Boolean(r.is_regularized || localRec?.is_regularized),
      short_leave_type: r.short_leave_type || localRec?.short_leave_type || 'NONE',
      is_grace_applied: r.is_grace_applied ?? localRec?.is_grace_applied ?? false,
      remarks: combinedRemarks || null,
      emp_code: r.emp_code || user?.emp_code || user?.emp_id || '',
      emp_name: r.emp_name || user?.emp_name || r.email?.split('@')[0],
      department: r.department || user?.department || user?.emp_department || 'General',
      designation: user?.designation || user?.emp_designation || user?.role || ''
    };
  });

  let combinedRecords = [];
  let absentCount = 0;

  if (!isRange) {
    // Single Day view: include absent employees who didn't punch
    const punchedEmails = new Set(enrichedDbRecords.map(r => r.email?.toLowerCase()));
    const punchedIds = new Set(enrichedDbRecords.map(r => r.user_id).filter(Boolean));
    const absentUsers = (allUsers || [])
      .filter(u => {
        if (department && department !== 'All' && u.department !== department) return false;
        if (u.user_id && punchedIds.has(u.user_id)) return false;
        if (punchedEmails.has(u.email?.toLowerCase())) return false;
        return true;
      })
      .map(u => ({
        id: `absent-${u.email}`,
        user_id: u.user_id,
        email: u.email,
        emp_name: u.emp_name || u.email.split('@')[0],
        emp_code: u.emp_code || '',
        department: u.department || 'General',
        designation: u.designation || '',
        attendance_date: effectiveStart,
        in_time: null,
        out_time: null,
        total_working_minutes: 0,
        status: 'ABSENT',
        is_regularized: false
      }));

    absentCount = absentUsers.length;
    combinedRecords = [...enrichedDbRecords, ...absentUsers];
  } else {
    // Range view: show all records in that range sorted by date desc
    combinedRecords = enrichedDbRecords.sort((a, b) => b.attendance_date.localeCompare(a.attendance_date));
    absentCount = enrichedDbRecords.filter(r => r.status === 'ABSENT').length;
  }

  const activeEmployeesCount = (department && department !== 'All') 
    ? allUsers.filter(u => u.department === department).length 
    : allUsers.length;

  // Batch-enrich GPS Discipline status for LIVE_TRACKING employees (single query, zero N+1)
  try {
    const teamPolicyRes = await getTenantAttendancePolicy(tenantId, company, '').catch(() => null);
    const legacyGps = teamPolicyRes?.data?.gps_discipline_policy;
    const liveUserIds = Array.from(new Set(
      combinedRecords
        .map(r => {
          const u = (r.user_id && userMapById.get(r.user_id)) || userMapByEmail.get((r.email || '').toLowerCase());
          const tp = u?.tracking_policy || u?.module_access?.tracking_policy || 'PUNCH_ONLY';
          return String(tp).toUpperCase() === 'LIVE_TRACKING' && r.user_id && isValidUuid(r.user_id) ? r.user_id : null;
        })
        .filter(Boolean)
    ));

    const eventsByUser = new Map();
    const samplesByRow = new Map();
    const healthByUser = new Map();
    const policies = liveUserIds.length ? await readGpsPolicies(adminClient, tenantId) : new Map();
    if (liveUserIds.length > 0 && adminClient) {
      const rangeStartIso = `${effectiveStart}T00:00:00+05:30`;
      const rangeEndIso = `${effectiveEnd}T23:59:59+05:30`;
      for (let offset = 0; offset < liveUserIds.length; offset += 80) {
        const ids = liveUserIds.slice(offset, offset + 80);
        const [changes, samples, phones] = await Promise.all([
          gpsPages(() => adminClient.from('employee_telemetry_events')
            .select('user_id,company,event_type,recorded_at').in('user_id', ids)
            .in('event_type', ['GPS_OFF','GPS_ON','PERM_DENIED','PERM_ALL_TIME','PERM_WHILE_USING','NET_OFFLINE','MOCK_GPS_DETECTED'])
            .gte('recorded_at', rangeStartIso).lte('recorded_at', rangeEndIso).order('recorded_at').order('id')),
          gpsPages(() => adminClient.from('attendance_gps_samples').select('attendance_id,recorded_at,gps_enabled,location_mode')
            .eq('tenant_id', tenantId).in('user_id', ids).gte('recorded_at', rangeStartIso)
            .lte('recorded_at', rangeEndIso).order('attendance_id').order('recorded_at')),
          gpsPages(() => adminClient.from('employee_device_health')
            .select('user_id,company,gps_provider_enabled,location_mode,last_checked_at,network_type,internet_validated')
            .eq('tenant_id', tenantId).in('user_id', ids).order('id'))
        ]);
        for (const h of phones) {
          const old = healthByUser.get(h.user_id);
          if (!old || Date.parse(h.last_checked_at) > Date.parse(old.last_checked_at)) healthByUser.set(h.user_id, h);
        }
        for (const ev of changes) {
          if (healthByUser.get(ev.user_id)?.company !== ev.company) continue;
          if (!eventsByUser.has(ev.user_id)) eventsByUser.set(ev.user_id, []);
          eventsByUser.get(ev.user_id).push(ev);
        }
        for (const sample of samples) {
          if (!samplesByRow.has(sample.attendance_id)) samplesByRow.set(sample.attendance_id, []);
          samplesByRow.get(sample.attendance_id).push(gpsSampleEvent(sample));
        }
      }
    }

    const nowMs = Date.now();
    combinedRecords = combinedRecords.map(r => {
      const u = (r.user_id && userMapById.get(r.user_id)) || userMapByEmail.get((r.email || '').toLowerCase());
      const tp = u?.tracking_policy || u?.module_access?.tracking_policy || 'PUNCH_ONLY';
      const isAutoOut = r.out_time && r.out_method === 'AUTO_GPS_OFF';
      if (String(tp).toUpperCase() !== 'LIVE_TRACKING') {
        return {
          ...r,
          tracking_policy: tp,
          gps_off_minutes: 0,
          gps_off_count: 0,
          gps_discipline_status: 'OFFICE',
          gps_discipline_stage: 0,
          gps_has_offline: false,
          gps_has_mock: false
        };
      }
      if (!r.in_time) {
        return {
          ...r,
          tracking_policy: tp,
          gps_off_minutes: 0,
          gps_off_count: 0,
          gps_discipline_status: 'OFFICE',
          gps_discipline_stage: 0,
          gps_has_offline: false,
          gps_has_mock: false
        };
      }
      const inMs = Date.parse(r.in_time);
      const outMs = r.out_time ? Date.parse(r.out_time) : null;
      const stats = computeDutyGpsOffStats({
        windows: dutyWindows(r, nowMs),
        events: [...(eventsByUser.get(r.user_id) || []), ...(samplesByRow.get(r.id) || [])],
        deviceHealth: !outMs ? (healthByUser.get(r.user_id) || null) : null,
        inTimeMs: inMs,
        outTimeMs: outMs,
        nowMs
      });
      const evalRes = evaluateGpsDiscipline({
        trackingPolicy: tp,
        email: r.email || '',
        policy: selectGpsPolicy(policies, r.branch_name || u?.module_access?.branch_name, legacyGps),
        stats,
        isOnDuty: !outMs,
        alreadyAutoPunchedOut: isAutoOut
      });
      return {
        ...r,
        tracking_policy: tp,
        gps_off_minutes: isAutoOut ? (r.gps_duty_sessions?.deducted ?? evalRes.effectiveOffMinutes) : evalRes.effectiveOffMinutes,
        gps_off_count: evalRes.offCount,
        gps_discipline_status: evalRes.statusCode,
        gps_discipline_stage: evalRes.stage,
        gps_has_offline: evalRes.hasOfflineEvents,
        gps_has_mock: evalRes.hasMockGps
      };
    });
  } catch {
    // Non-blocking: missing telemetry tables must never break Team Attendance Report
  }

  return {
    success: true,
    date: effectiveStart,
    startDate: effectiveStart,
    endDate: effectiveEnd,
    isRange,
    records: combinedRecords,
    roster: allUsers,
    summary: {
      totalEmployees: activeEmployeesCount > 0 ? activeEmployeesCount : combinedRecords.length,
      totalRecords: combinedRecords.length,
      totalPresent: enrichedDbRecords.filter(r => r.status === 'PRESENT' || r.status === 'LATE' || r.status === 'REGULARIZED').length,
      totalHalfDay: enrichedDbRecords.filter(r => r.status === 'HALF_DAY').length,
      totalLate: enrichedDbRecords.filter(r => r.status === 'LATE').length,
      totalAbsent: absentCount,
      totalRegularized: enrichedDbRecords.filter(r => r.is_regularized).length,
      totalWeekOff: enrichedDbRecords.filter(r => r.status === 'WEEK_OFF').length,
      totalLwp: enrichedDbRecords.filter(r => r.status === 'LWP').length,
      totalCpl: enrichedDbRecords.filter(r => r.status === 'CPL').length
    }
  };
}

/**
 * 11. Reset Today's Punch (Helper for Testing)
 */
export async function resetTodayPunchForTesting(email) {
  if (!email) return { success: false, error: 'Email is required' };
  const adminClient = getAdminClient();
  const today = getTodayDateString();

  const local = await getFallbackData();
  local.records = local.records.filter(r => !(r.email === email && r.attendance_date === today));
  await saveFallbackData(local);

  try {
    await adminClient
      .from('attendance_records')
      .delete()
      .eq('email', email)
      .eq('attendance_date', today);
  } catch {}

  return { success: true, message: "Today's punch reset successfully for testing!" };
}

/**
 * Helper to match an official holiday against an employee based on company / branch scope.
 * Handles both "All Branches" (applies to all employees of tenant) and single branch (e.g. NSMLR, NSTLP, branch codes, work location).
 */
function matchesHolidayForEmployee(holiday, employee) {
  if (!holiday) return false;
  const isOfficial = holiday.is_holiday !== false && holiday.is_holiday !== 'false';
  if (!isOfficial) return false;

  const holidayBranch = String(holiday.branch_name || 'All Branches').trim();
  if (
    !holidayBranch || 
    holidayBranch === 'All Branches' || 
    holidayBranch.toLowerCase() === 'all' || 
    holidayBranch.toLowerCase() === 'all branches (default)'
  ) {
    return true;
  }

  const cleanHb = holidayBranch.toLowerCase();
  const empBranchTokens = [
    employee.branch_name,
    employee.branch_code,
    employee.work_location_name,
    employee.company,
    employee.company_name,
    ...(Array.isArray(employee.assigned_branch_names) ? employee.assigned_branch_names : []),
    ...(Array.isArray(employee.assigned_branch_codes) ? employee.assigned_branch_codes : []),
    ...(Array.isArray(employee.module_access?.assigned_branch_names) ? employee.module_access.assigned_branch_names : []),
    ...(Array.isArray(employee.module_access?.assigned_branch_codes) ? employee.module_access.assigned_branch_codes : []),
    ...(Array.isArray(employee.module_access?.assigned_branches) ? employee.module_access.assigned_branches : []),
    employee.module_access?.branch_name,
    employee.module_access?.work_location_name
  ].map(v => String(v || '').trim().toLowerCase()).filter(Boolean);

  return empBranchTokens.some(tok => tok === cleanHb || tok.includes(cleanHb) || cleanHb.includes(tok));
}

/**
 * Evaluate Sunday Policy:
 * Rule 1: Minimum 3 days Present mandatory in that week (Monday to Saturday); otherwise Sunday is Absent (Unpaid).
 * Rule 2: Sandwich Leave Rule: If employee is Absent/On Leave on BOTH Saturday (day before) AND Monday (day after), Sunday is Absent.
 */
function evaluateSundayEligibility({
  sundayDateStr,
  recordsMapByDate,
  todayStr,
  policy = null
}) {
  const getOffsetDateStr = (baseDateStr, dayOffset) => {
    const [y, m, d] = baseDateStr.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d + dayOffset, 12, 0, 0));
    return dt.toISOString().split('T')[0];
  };

  const sunRec = recordsMapByDate.get(sundayDateStr);
  const sunRemarks = (sunRec?.remarks || '').toLowerCase();

  // 1. Explicit Week Off / Approved Manual Entry Override
  const isExplicitWeekOff = sunRec && (
    sunRec.status === 'WEEK_OFF' ||
    sunRemarks.includes('[week_off]') ||
    sunRemarks.includes('week off')
  );
  if (isExplicitWeekOff) {
    return {
      isPaid: true,
      code: 'WO',
      status: 'WEEK_OFF',
      label: sunRec.remarks || 'Paid Week Off (Approved/Manual)',
      reason: null,
      record: sunRec
    };
  }

  // 2. If employee actually punched / worked on Sunday
  if (sunRec && (sunRec.status === 'PRESENT' || (sunRec.total_working_minutes || 0) > 0 || (sunRec.in_time && sunRec.out_time))) {
    return {
      isPaid: true,
      code: 'WO-P',
      status: 'PRESENT',
      label: 'Sunday Work (Present)',
      reason: null,
      record: sunRec
    };
  }

  // 3. If Sunday is in the future
  if (sundayDateStr > todayStr) {
    return {
      isPaid: true,
      code: 'WO',
      status: 'WEEK_OFF',
      label: 'Week Off (Upcoming)',
      reason: null,
      record: null
    };
  }

  // 4. Rule 1: Weekly Min Working Days Rule (OPTIONAL TOGGLE: Configurable by company)
  const minWeeklyEnabled = policy?.leave_policy?.enable_min_weekly_days_for_sunday === true;
  const minRequiredSetting = Number(policy?.leave_policy?.min_weekly_working_days ?? 3);

  if (minWeeklyEnabled) {
    let weeklyPresentDays = 0;
    let totalDaysEvaluated = 0;

    for (let offset = 6; offset >= 1; offset--) {
      const dayDateStr = getOffsetDateStr(sundayDateStr, -offset);

      // Only evaluate days up to today
      if (dayDateStr <= todayStr) {
        totalDaysEvaluated++;
        const dayRec = recordsMapByDate.get(dayDateStr);
        if (dayRec) {
          const dRem = (dayRec.remarks || '').toLowerCase();
          if (
            dayRec.status === 'PRESENT' || 
            dayRec.status === 'LATE' || 
            dayRec.status === 'REGULARIZED' || 
            dayRec.is_regularized || 
            dayRec.is_paid_leave ||
            dayRec.status === 'WEEK_OFF' ||
            dRem.includes('[week_off]')
          ) {
            weeklyPresentDays += 1;
          } else if (dayRec.status === 'HALF_DAY') {
            weeklyPresentDays += 0.5;
          }
        }
      }
    }

    const requiredMinDays = Math.min(minRequiredSetting, totalDaysEvaluated);
    if (totalDaysEvaluated >= requiredMinDays && weeklyPresentDays < requiredMinDays) {
      return {
        isPaid: false,
        code: 'A',
        status: 'ABSENT',
        label: `Absent (Min ${requiredMinDays} working days not met: only ${weeklyPresentDays} days present in week)`,
        reason: `Min ${requiredMinDays} days present rule: Only ${weeklyPresentDays} days present in week`,
        record: sunRec || null
      };
    }
  }

  // 5. Rule 2: Sandwich Rule
  const sandwichMode = policy?.leave_policy?.sandwich_mode || (policy?.leave_policy?.enable_sandwich_rule !== false ? 'UNAPPROVED_ONLY' : 'OFF');
  if (sandwichMode !== 'OFF') {
    const satDateStr = getOffsetDateStr(sundayDateStr, -1);
    const monDateStr = getOffsetDateStr(sundayDateStr, 1);

    const satRec = recordsMapByDate.get(satDateStr);
    const monRec = recordsMapByDate.get(monDateStr);

    let isSatAbsent = false;
    let isMonAbsent = false;

    if (satDateStr <= todayStr) {
      const sundayMonth = sundayDateStr.slice(0, 7);
      const satMonth = satDateStr.slice(0, 7);
      // If Saturday was in previous month and no record exists in loaded history, do NOT assume absent
      if (!satRec && satMonth !== sundayMonth) {
        isSatAbsent = false;
      } else if (!satRec || (!satRec.in_time && !satRec.out_time)) {
        isSatAbsent = true;
      } else if (satRec.status === 'ABSENT' || satRec.status === 'LWP') {
        isSatAbsent = true;
      } else if (sandwichMode === 'STRICT' && satRec.status === 'ON_LEAVE') {
        isSatAbsent = true;
      }
    }

    if (monDateStr <= todayStr) {
      if (!monRec || (!monRec.in_time && !monRec.out_time)) {
        isMonAbsent = true;
      } else if (monRec.status === 'ABSENT' || monRec.status === 'LWP') {
        isMonAbsent = true;
      } else if (sandwichMode === 'STRICT' && monRec.status === 'ON_LEAVE') {
        isMonAbsent = true;
      }
    }

    if (isSatAbsent && isMonAbsent) {
      return {
        isPaid: false,
        code: 'A',
        status: 'ABSENT',
        label: 'Absent (Sandwich Rule: Sat & Mon Absent)',
        reason: 'Sandwich Rule: Absent on both Saturday and Monday',
        record: sunRec || null
      };
    }
  }

  // 6. Default: Eligible for Paid Sunday Week Off
  return {
    isPaid: true,
    code: 'WO',
    status: 'WEEK_OFF',
    label: 'Paid Week Off (Sunday)',
    reason: null,
    record: sunRec || null
  };
}

/**
 * 12. Get Team Monthly Matrix (1st to Last Day Grid for All Employees)
 */
export async function getTeamMonthlyMatrix({
  year = new Date().getFullYear(),
  month = new Date().getMonth() + 1,
  department = '',
  tenantId = DEFAULT_TENANT_ID,
  company = '',
  periodType = 'FULL_MONTH',
  adjustLeaves = true,
  branchScope = null,
  customStartDay = 1,
  customEndDay = null
}) {
  const adminClient = getAdminClient();
  const now = new Date();
  const targetYear = parseInt(year, 10) || now.getFullYear();
  const targetMonth = parseInt(month, 10) || (now.getMonth() + 1);
  const effectiveTenantId = resolveTenantId(tenantId, company);

  const daysInMonth = new Date(targetYear, targetMonth, 0).getDate();
  const startDateStr = `${targetYear}-${String(targetMonth).padStart(2, '0')}-01`;
  const endDateStr = `${targetYear}-${String(targetMonth).padStart(2, '0')}-${String(daysInMonth).padStart(2, '0')}`;

  // 7-day lookback before month start to evaluate Sunday min-days & sandwich rules across month boundary
  const lookbackStart = new Date(Date.UTC(targetYear, targetMonth - 1, 1 - 7, 12, 0, 0));
  const queryStartDateStr = lookbackStart.toISOString().split('T')[0];

  let allUsers = [];
  try {
    const { matchesUserBranchMembership } = (branchScope && typeof branchScope === 'object')
      ? await import('@/utils/branchAccess')
      : { matchesUserBranchMembership: null };
    const { data: usersData, error: uErr } = await fetchAllPaginatedRows(() =>
      adminClient
        .from('user_roles')
        .select('user_id, emp_name, email, emp_id, emp_department, module_access, created_at, is_approved, role, company, salary_amount')
        .order('user_id', { ascending: true })
    );
    if (!uErr && Array.isArray(usersData)) {
      const filteredUsers = usersData.filter(u => matchesEmployeeBranchFilter(u, company, branchScope, matchesUserBranchMembership));

      allUsers = filteredUsers
        .filter(u => {
          // Team Management Approval Status = Approved
          if (u.is_approved !== true) return false;
          // Must not be a customer
          if (u.role === 'customer') return false;
          const status = String(u.emp_status || u.module_access?.emp_status || 'Active').toLowerCase();
          return !['inactive', 'in_active', 'terminated', 'resigned', 'trash', 'draft'].includes(status);
        })
        .map(u => ({
          user_id: u.user_id,
          emp_name: u.emp_name,
          email: (u.email || '').trim().toLowerCase(),
          emp_code: u.emp_id || '',
          emp_id: u.emp_id || '',
          department: u.emp_department || 'General',
          created_at: u.created_at,
          module_access: u.module_access,
          company: u.company,
          branch_name: u.branch_name || u.work_location_name || u.module_access?.branch_name || u.module_access?.work_location_name || '',
          branch_code: u.branch_code || (Array.isArray(u.assigned_branch_codes) ? u.assigned_branch_codes[0] : (u.module_access?.assigned_branch_codes?.[0] || '')),
          assigned_branch_codes: Array.isArray(u.assigned_branch_codes) ? u.assigned_branch_codes : (u.module_access?.assigned_branch_codes || []),
          assigned_branch_names: Array.isArray(u.assigned_branch_names) ? u.assigned_branch_names : (u.module_access?.assigned_branch_names || []),
          work_location_name: u.work_location_name || u.module_access?.work_location_name || '',
          salary_amount: Number(u.salary_amount || u.module_access?.emp_salary || 0)
        }));
    }
  } catch {}

  const approvedUserEmails = new Set(allUsers.map(u => u.email?.toLowerCase()));
  const approvedUserIds = new Set(allUsers.map(u => u.user_id).filter(Boolean));

  let allRecords = [];
  try {
    const { data, error } = await fetchAllPaginatedRows(() =>
      adminClient
        .from('attendance_records')
        .select('*')
        .eq('tenant_id', effectiveTenantId)
        .gte('attendance_date', queryStartDateStr)
        .lte('attendance_date', endDateStr)
        .order('id', { ascending: true })
    );

    if (!error && data && data.length > 0) {
      allRecords = data.filter(r => {
        if (r.user_id && approvedUserIds.has(r.user_id)) return true;
        if (r.email && approvedUserEmails.has((r.email || '').toLowerCase())) return true;
        return false;
      });
    }
  } catch {}

  const local = await getFallbackData();
  const localMonthRecs = (local.records || []).filter(r => {
    if ((r.tenant_id || DEFAULT_TENANT_ID) !== effectiveTenantId) return false;
    if (r.attendance_date < queryStartDateStr || r.attendance_date > endDateStr) return false;
    if (r.user_id && approvedUserIds.has(r.user_id)) return true;
    if (r.email && approvedUserEmails.has((r.email || '').toLowerCase())) return true;
    return false;
  });

  const matrixMap = new Map();
  allRecords.forEach(r => matrixMap.set(`${(r.email || '').toLowerCase()}_${r.attendance_date}`, r));
  localMonthRecs.forEach(lr => {
    const key = `${(lr.email || '').toLowerCase()}_${lr.attendance_date}`;
    const existing = matrixMap.get(key);
    if (!existing || (lr.out_time && !existing.out_time)) {
      matrixMap.set(key, lr);
    }
  });
  allRecords = Array.from(matrixMap.values());

  // Filter users by department if specified
  let targetUsers = allUsers;
  if (department && department !== 'All') {
    targetUsers = targetUsers.filter(u => u.department === department);
  }

  // If no user_roles found at all, synthesize from unique emails in allRecords as emergency fallback
  if (allUsers.length === 0 && targetUsers.length === 0) {
    const uniqueEmails = [...new Set(allRecords.map(r => r.email))];
    targetUsers = uniqueEmails.map(em => {
      const sample = allRecords.find(r => r.email === em);
      return {
        user_id: sample?.user_id || em,
        emp_name: sample?.emp_name || em.split('@')[0],
        email: em,
        emp_code: sample?.emp_code || '',
        department: sample?.department || 'General',
        company: sample?.company || '',
        branch_name: sample?.branch_name || ''
      };
    });
  }

  // Period boundaries: FULL_MONTH (1 to daysInMonth), ADVANCE_HALF / FIRST_HALF (1 to 15), SECOND_HALF (16 to daysInMonth), TILL_TODAY, CUSTOM_DAYS
  let startDay = 1;
  let endDay = daysInMonth;
  if (periodType === 'ADVANCE_HALF' || periodType === 'FIRST_HALF' || periodType === '1_TO_15') {
    startDay = 1;
    endDay = Math.min(15, daysInMonth);
  } else if (periodType === 'SECOND_HALF' || periodType === '16_TO_END') {
    startDay = 16;
    endDay = daysInMonth;
  } else if (periodType === 'TILL_TODAY') {
    startDay = 1;
    const nowIST = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Kolkata' }));
    if (nowIST.getFullYear() === targetYear && (nowIST.getMonth() + 1) === targetMonth) {
      endDay = Math.min(nowIST.getDate(), daysInMonth);
    } else {
      endDay = daysInMonth;
    }
  } else if (periodType === 'CUSTOM_DAYS') {
    const s = parseInt(customStartDay, 10);
    const e = parseInt(customEndDay, 10);
    startDay = Number.isInteger(s) ? Math.max(1, Math.min(s, daysInMonth)) : 1;
    endDay = Number.isInteger(e) ? Math.max(startDay, Math.min(e, daysInMonth)) : daysInMonth;
  }

  // Load official company holidays for target month from Holidays Calendar Config
  let monthHolidays = [];
  try {
    const { getCompanyHolidays } = await import('./checklist');
    const holRes = await getCompanyHolidays(effectiveTenantId, 'All Branches');
    const allHols = Array.isArray(holRes?.data) ? holRes.data : (Array.isArray(holRes?.allTenantHolidays) ? holRes.allTenantHolidays : []);
    monthHolidays = allHols.filter(h => {
      if (!h || !h.date) return false;
      const isOfficial = h.is_holiday !== false && h.is_holiday !== 'false';
      if (!isOfficial) return false;
      return h.date >= startDateStr && h.date <= endDateStr;
    });
  } catch (hErr) {
    console.warn('Error fetching company holidays in getTeamMonthlyMatrix:', hErr);
  }

  // Build dates array for the chosen period
  const monthDates = [];
  for (let day = startDay; day <= endDay; day++) {
    const dateStr = `${targetYear}-${String(targetMonth).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    const d = new Date(`${dateStr}T12:00:00+05:30`);
    const dayOfWeek = d.getDay(); // 0 is Sunday
    const dayHolidays = monthHolidays.filter(h => h.date === dateStr);
    const isHoliday = dayHolidays.length > 0;
    const holidayName = dayHolidays.map(h => h.name).filter(Boolean).join(', ');
    monthDates.push({
      dayNumber: day,
      dateStr,
      dayOfWeek,
      dayNameShort: d.toLocaleDateString('en-US', { timeZone: 'Asia/Kolkata', weekday: 'narrow' }),
      isSunday: dayOfWeek === 0,
      isHoliday,
      holidayName,
      holidays: dayHolidays
    });
  }

  const todayStr = getTodayDateString();

  // Fetch tenant policy for optional Sunday and Sandwich rules
  let activePolicy = null;
  try {
    const policyRes = await getTenantAttendancePolicy(effectiveTenantId, company);
    if (policyRes?.success && policyRes.data) {
      activePolicy = policyRes.data;
    }
  } catch {}

  // Load approved leaves for this month
  let approvedLeaves = [];
  try {
    const localLeaves = await readLeaveData(effectiveTenantId);
    const allLeaveReqs = Array.isArray(localLeaves?.requests) ? localLeaves.requests : [];
    approvedLeaves = allLeaveReqs.filter(r => r.status === 'APPROVED');
  } catch (e) {
    console.warn('Error reading leave data in monthly matrix:', e);
  }
  const leavesByEmpDate = new Map();

  approvedLeaves.forEach(l => {
    const lEmail = (l.email || '').toLowerCase();
    if (l.tenant_id && l.tenant_id !== effectiveTenantId) return;
    const start = new Date(`${l.from_date}T00:00:00+05:30`).getTime();
    const end = new Date(`${l.to_date}T00:00:00+05:30`).getTime();
    if (!Number.isFinite(start) || !Number.isFinite(end) || end - start > 366 * LEAVE_DAY_MS) return;
    for (let instant = start; instant <= end; instant += LEAVE_DAY_MS) {
      leavesByEmpDate.set(`${lEmail}_${leaveDateKey(instant)}`, l);
    }
  });

  // Process matrix rows with Sunday Rules (Min 3 working days & Sandwich Leave Rule)
  const matrixRows = targetUsers.map(user => {
    const userEmail = user.email?.toLowerCase();
    const userId = user.user_id;
    const userRecords = allRecords.filter(r => {
      if (userId && r.user_id) {
        return r.user_id === userId;
      }
      return (r.email || '').toLowerCase() === userEmail;
    });
    const recordsMapByDate = new Map(userRecords.map(r => [r.attendance_date, r]));

    // Determine effective joining date to avoid marking pre-joining days as absent
    const userCreatedAtStr = user.created_at ? user.created_at.slice(0, 10) : null;
    const explicitJoinDate = user.emp_joining_date || user.module_access?.emp_joining_date;
    const sortedRecordDates = userRecords.map(r => r.attendance_date).filter(Boolean).sort();
    const earliestRecordDate = sortedRecordDates.length > 0 ? sortedRecordDates[0] : null;

    let effectiveJoinDate = explicitJoinDate;
    if (!effectiveJoinDate) {
      if (earliestRecordDate && userCreatedAtStr) {
        effectiveJoinDate = earliestRecordDate < userCreatedAtStr ? earliestRecordDate : userCreatedAtStr;
      } else {
        effectiveJoinDate = earliestRecordDate || userCreatedAtStr;
      }
    }

    let totalPresent = 0;
    let totalHalfDays = 0;
    let totalAbsent = 0;
    let totalShortLeaves = 0;
    let totalPaidSundays = 0;
    let totalDisallowedSundays = 0;
    let totalPaidHolidays = 0;
    let totalMinutesWorked = 0;
    let totalApprovedLeaves = 0;
    let totalLeavePayableDays = 0;

    const rawDays = monthDates.map(mDate => {
      const rec = recordsMapByDate.get(mDate.dateStr);
      const isPastOrToday = mDate.dateStr <= todayStr;
      const isBeforeJoin = effectiveJoinDate && mDate.dateStr < effectiveJoinDate;

      // 1. Check if date is an Official Paid Holiday for this employee's branch / tenant
      const empHoliday = (mDate.holidays || []).find(h => matchesHolidayForEmployee(h, user));

      if (mDate.isSunday) {
        // If Sunday is before employee's joining date, do not penalize as Absent
        if (isBeforeJoin && !rec) {
          return {
            code: '—',
            status: 'NOT_JOINED',
            label: 'Not Joined Yet (Sunday)',
            reason: 'Before joining date',
            record: null
          };
        }

        // If employee actually punched / worked on Sunday
        if (rec && (rec.status === 'PRESENT' || (rec.total_working_minutes || 0) > 0 || (rec.in_time && rec.out_time))) {
          totalPresent++;
          totalMinutesWorked += (rec.total_working_minutes || 0);
          return {
            code: empHoliday ? 'H-P' : 'WO-P',
            status: 'PRESENT',
            label: empHoliday ? `Holiday & Sunday Work: Present (${empHoliday.name})` : 'Sunday Work (Present)',
            reason: null,
            record: rec
          };
        }

        // If Sunday is also an official holiday for this employee and employee did NOT work
        if (empHoliday) {
          totalPaidHolidays++;
          return {
            code: 'H',
            status: 'HOLIDAY',
            label: `Paid Holiday (Sunday): ${empHoliday.name}`,
            isPaid: true,
            record: rec || null
          };
        }

        const sunEval = evaluateSundayEligibility({
          sundayDateStr: mDate.dateStr,
          recordsMapByDate,
          todayStr,
          policy: activePolicy
        });

        if (sunEval.isPaid) {
          if (sunEval.code === 'WO-P') {
            totalPresent++;
            totalMinutesWorked += (sunEval.record?.total_working_minutes || 0);
          } else {
            totalPaidSundays++;
          }
        } else {
          totalAbsent++;
          totalDisallowedSundays++;
        }

        return {
          code: sunEval.code,
          status: sunEval.status,
          label: sunEval.label,
          reason: sunEval.reason,
          record: sunEval.record
        };
      }

      // 2. Weekday Official Holiday Check (Monday to Saturday)
      if (empHoliday) {
        if (isBeforeJoin && !rec) {
          return {
            code: '—',
            status: 'NOT_JOINED',
            label: `Not Joined Yet (Holiday: ${empHoliday.name})`,
            record: null
          };
        }

        // If employee punched / worked on this holiday
        if (rec && (rec.status === 'PRESENT' || (rec.total_working_minutes || 0) > 0 || (rec.in_time && rec.out_time))) {
          totalPresent++;
          totalMinutesWorked += (rec.total_working_minutes || 0);
          if (rec.short_leave_type && rec.short_leave_type !== 'NONE') {
            totalShortLeaves++;
          }
          return {
            code: 'H-P',
            status: 'PRESENT',
            label: `Holiday Work: Present (${empHoliday.name})`,
            isPaid: true,
            record: rec
          };
        }

        // If employee has a manual week off or approved leave on holiday
        const recRem = (rec?.remarks || '').toLowerCase();
        if (rec && (rec.status === 'WEEK_OFF' || recRem.includes('[week_off]') || recRem.includes('week off'))) {
          totalPaidHolidays++;
          return {
            code: 'H',
            status: 'HOLIDAY',
            label: `Holiday: ${empHoliday.name} (${rec.remarks || 'Week Off'})`,
            isPaid: true,
            record: rec
          };
        }

        // Employee did not punch on this official holiday -> Paid Holiday!
        totalPaidHolidays++;
        return {
          code: 'H',
          status: 'HOLIDAY',
          label: `Official Paid Holiday: ${empHoliday.name}`,
          isPaid: true,
          record: rec || null
        };
      }

      // 3. Check if employee has an Approved Leave for this date
      const approvedLeave = leavesByEmpDate.get(`${userEmail}_${mDate.dateStr}`);
      if (approvedLeave) {
        const isPaidLeave = approvedLeave.leave_type !== 'LWP';
        const leaveDays = approvedLeave.leave_type === 'HALF_DAY' ? 0.5 : 1;
        totalApprovedLeaves += leaveDays;

        if (adjustLeaves && isPaidLeave) {
          totalLeavePayableDays += leaveDays;
        }

        const leaveCode = approvedLeave.leave_type === 'HALF_DAY' ? 'HD-L' : (approvedLeave.leave_type || 'CL');
        return {
          code: leaveCode,
          status: 'ON_LEAVE',
          label: `Approved ${approvedLeave.leave_type} (${adjustLeaves ? (isPaidLeave ? 'Paid Adjusted' : 'Unpaid LWP') : 'Raw / Unadjusted'})`,
          isPaid: adjustLeaves && isPaidLeave,
          record: rec || null
        };
      }

      // 4. Regular Attendance Record on Weekday
      if (rec) {
        totalMinutesWorked += (rec.total_working_minutes || 0);
        if (rec.short_leave_type && rec.short_leave_type !== 'NONE') {
          totalShortLeaves++;
        }

        const recRem = (rec.remarks || '').toLowerCase();
        if (rec.status === 'WEEK_OFF' || recRem.includes('[week_off]') || recRem.includes('week off')) {
          totalPaidSundays++; // Counts as Paid Week Off
          return {
            code: 'WO',
            status: 'WEEK_OFF',
            label: rec.remarks || 'Paid Week Off (Approved/Manual)',
            isPaid: true,
            record: rec
          };
        } else if (rec.status === 'LWP' || recRem.includes('leave without pay') || recRem.includes('lwp')) {
          return {
            code: 'LWP',
            status: 'LWP',
            label: rec.remarks || 'Leave Without Pay (LWP)',
            record: rec
          };
        } else if (rec.status === 'CPL' || recRem.includes('compensatory') || recRem.includes('comp off') || recRem.includes('cpl')) {
          return {
            code: 'CPL',
            status: 'CPL',
            label: rec.remarks || 'Compensatory Off (CPL)',
            record: rec
          };
        } else if (rec.is_regularized || rec.status === 'REGULARIZED') {
          totalPresent++;
          return {
            code: 'PR',
            status: 'REGULARIZED',
            label: 'Present (Regularized)',
            record: rec
          };
        } else if (rec.status === 'ON_LEAVE') {
          const isPaid = rec.is_paid_leave !== false && rec.leave_type !== 'LWP';
          const lDays = rec.leave_type === 'HALF_DAY' ? 0.5 : 1;
          totalApprovedLeaves += lDays;
          if (adjustLeaves && isPaid) {
            totalLeavePayableDays += lDays;
          }
          const lCode = rec.leave_type || 'L';
          return {
            code: lCode,
            status: 'ON_LEAVE',
            label: rec.remarks || `Approved Leave (${adjustLeaves ? 'Paid Adjusted' : 'Raw / Unadjusted'})`,
            isPaid: adjustLeaves && isPaid,
            record: rec
          };
        } else if (rec.status === 'PRESENT') {
          totalPresent++;
          const slCode = (rec.short_leave_type === '20_MIN_IN' || rec.short_leave_type === '20_MIN_OUT') ? 'SL20' : ((rec.short_leave_type === '2_HR_IN' || rec.short_leave_type === '2_HR_OUT') ? 'SL2H' : 'P');
          return {
            code: slCode,
            status: 'PRESENT',
            label: rec.short_leave_type && rec.short_leave_type !== 'NONE' ? 'Short Leave Present' : 'Present',
            record: rec
          };
        } else if (rec.status === 'LATE') {
          totalPresent++;
          return {
            code: 'L',
            status: 'LATE',
            label: 'Late In',
            record: rec
          };
        } else if (rec.status === 'HALF_DAY') {
          totalHalfDays++;
          return {
            code: 'HD',
            status: 'HALF_DAY',
            label: 'Half Day',
            record: rec
          };
        } else {
          totalAbsent++;
          return {
            code: 'A',
            status: 'ABSENT',
            label: rec.remarks || 'Absent',
            record: rec
          };
        }
      } else {
        // No record
        if (isBeforeJoin) {
          return {
            code: '—',
            status: 'NOT_JOINED',
            label: 'Not Joined Yet',
            record: null
          };
        } else if (isPastOrToday) {
          totalAbsent++;
          return {
            code: 'A',
            status: 'ABSENT',
            label: 'Absent (No Punch)',
            record: null
          };
        } else {
          return {
            code: '—',
            status: 'UPCOMING',
            label: 'Upcoming',
            record: null
          };
        }
      }
    });

    const days = rawDays.map((d, dIdx) => ({
      ...d,
      dateStr: monthDates[dIdx]?.dateStr || '',
      dayNumber: monthDates[dIdx]?.dayNumber,
      dayNameShort: monthDates[dIdx]?.dayNameShort
    }));

    const totalPayableDays = totalPresent + (totalHalfDays * 0.5) + totalPaidSundays + totalPaidHolidays + (adjustLeaves ? totalLeavePayableDays : 0);
    const baseSalary = Number(user.salary_amount || 0);
    const perDayRate = baseSalary > 0 ? (baseSalary / daysInMonth) : 0;
    const calculatedSalary = Math.round(perDayRate * totalPayableDays);

    return {
      emp_id: user.emp_code || '',
      emp_name: user.emp_name || user.email?.split('@')[0],
      email: user.email,
      department: user.department || 'General',
      days,
      summary: {
        totalPresent,
        totalHalfDays,
        totalAbsent,
        totalShortLeaves,
        totalSundays: totalPaidSundays,
        totalDisallowedSundays,
        totalHolidays: totalPaidHolidays,
        totalApprovedLeaves,
        totalLeavePayableDays,
        leavesAdjusted: adjustLeaves,
        totalPayableDays,
        totalMinutesWorked,
        totalHoursFormatted: formatMinutesToHours(totalMinutesWorked),
        baseSalary,
        perDayRate: Math.round(perDayRate),
        calculatedSalary,
        periodType,
        periodDays: (endDay - startDay + 1)
      }
    };
  });

  const totalPayrollAmount = matrixRows.reduce((sum, r) => sum + (r.summary?.calculatedSalary || 0), 0);
  const totalApprovedLeavesCount = matrixRows.reduce((sum, r) => sum + (r.summary?.totalApprovedLeaves || 0), 0);
  const grandTotalMinutes = matrixRows.reduce((sum, r) => sum + (r.summary?.totalMinutesWorked || 0), 0);

  return {
    success: true,
    computedDate: todayStr,
    year: targetYear,
    month: targetMonth,
    daysInMonth,
    periodType,
    startDay,
    endDay,
    periodDays: (endDay - startDay + 1),
    monthDates,
    rows: matrixRows,
    summary: {
      totalEmployees: matrixRows.length,
      daysInMonth,
      periodDays: (endDay - startDay + 1),
      totalDepartmentCount: new Set(matrixRows.map(r => r.department)).size,
      totalHoursLoggedFormatted: formatMinutesToHours(grandTotalMinutes),
      totalAdvanceAmount: periodType === 'ADVANCE_HALF' ? totalPayrollAmount : 0,
      totalPayrollAmount,
      totalApprovedLeavesCount,
      totalHolidaysCount: monthDates.filter(d => d.isHoliday).length,
      totalSundaysCount: monthDates.filter(d => d.isSunday).length,
      startDay,
      endDay,
      leavesAdjustedInReport: adjustLeaves
    }
  };
}

async function getHodReportContext() {
  try {
    const session = await createSessionClient();
    const { data: { user }, error: authError } = await session.auth.getUser();
    if (authError || !user) return { success: false, error: 'Please sign in again.' };

    const db = getAdminClient();
    const { data: actor, error: actorError } = await db.from('user_roles').select('*').eq('user_id', user.id).maybeSingle();
    if (actorError || !actor) return { success: false, error: 'Employee profile unavailable.' };
    const actorStatus = String(actor.emp_status || actor.module_access?.emp_status || 'Active').toLowerCase();
    if (['inactive', 'in_active', 'terminated', 'resigned', 'trash', 'draft'].includes(actorStatus)) {
      return { success: false, error: 'Employee profile unavailable.' };
    }

    const { data: users, error: usersError } = await db.from('user_roles').select('*');
    if (usersError || !Array.isArray(users)) return { success: false, error: 'HOD team unavailable.' };
    const actorTenant = actor.tenant_id || actor.module_access?._tenantId;
    const eligible = users.filter(employee => {
      if (employee.is_approved !== true || employee.role === 'customer') return false;
      const status = String(employee.emp_status || employee.module_access?.emp_status || 'Active').toLowerCase();
      if (['inactive', 'in_active', 'terminated', 'resigned', 'trash', 'draft'].includes(status)) return false;
      if (!matchesCompany(employee.company, actor.company)) return false;
      const employeeTenant = employee.tenant_id || employee.module_access?._tenantId;
      return !actorTenant || !employeeTenant || actorTenant === employeeTenant;
    });
    const team = getHodTeam(eligible.some(employee => employee.user_id === actor.user_id) ? eligible : [actor, ...eligible], actor);
    return { success: true, team };
  } catch {
    return { success: false, error: 'HOD team unavailable.' };
  }
}

export async function getHodTeamReportAccess() {
  const context = await getHodReportContext();
  return context.success
    ? { success: true, hasTeam: context.team.length > 0 }
    : { success: false, hasTeam: false, error: context.error };
}

export async function getHodTeamAttendanceMaster(options = {}) {
  const context = await getHodReportContext();
  if (!context.success) return { success: false, error: context.error };
  const report = await getTeamAttendanceMaster(options);
  if (!report.success) return report;

  const team = context.team.filter(employee =>
    (!options.department || options.department === 'All' || employee.emp_department === options.department) &&
    (!options.company || matchesCompany(employee.company, options.company))
  );
  const ids = new Set(team.map(employee => employee.user_id).filter(Boolean));
  const emails = new Set(team.map(employee => String(employee.email || '').trim().toLowerCase()).filter(Boolean));
  const records = report.records.filter(record =>
    (record.user_id && ids.has(record.user_id)) || emails.has(String(record.email || '').trim().toLowerCase())
  );
  return {
    ...report,
    records,
    summary: {
      ...report.summary,
      totalEmployees: team.length,
      totalRecords: records.length,
      totalPresent: records.filter(record => ['PRESENT', 'LATE', 'REGULARIZED'].includes(record.status)).length,
      totalHalfDay: records.filter(record => record.status === 'HALF_DAY').length,
      totalLate: records.filter(record => record.status === 'LATE').length,
      totalAbsent: records.filter(record => record.status === 'ABSENT').length,
      totalRegularized: records.filter(record => record.is_regularized).length
    }
  };
}

export async function getHodTeamMonthlyMatrix(options = {}) {
  const context = await getHodReportContext();
  if (!context.success) return { success: false, error: context.error };
  const report = await getTeamMonthlyMatrix(options);
  if (!report.success) return report;

  const emails = new Set(context.team.filter(employee =>
    (!options.department || options.department === 'All' || employee.emp_department === options.department) &&
    (!options.company || matchesCompany(employee.company, options.company))
  ).map(employee => String(employee.email || '').trim().toLowerCase()).filter(Boolean));
  const rows = report.rows.filter(row => emails.has(String(row.email || '').trim().toLowerCase()));
  return { ...report, rows, summary: { ...report.summary, totalEmployees: rows.length } };
}

/**
 * Assign Employee Default Shift (Admin / HR)
 */
export async function assignEmployeeShift({ email, shiftCodeOrName, assignedBy = 'Admin' }) {
  if (!email) return { success: false, error: 'Employee email is required' };
  const adminClient = getAdminClient();
  const normalizedEmail = email.trim().toLowerCase();

  try {
    const { data, error } = await adminClient
      .from('user_roles')
      .update({ assigned_shift: shiftCodeOrName || null })
      .ilike('email', normalizedEmail)
      .select('id, email, emp_name, assigned_shift')
      .maybeSingle();

    if (error) {
      console.error('Supabase error assigning employee shift:', error);
      return { success: false, error: error.message };
    }

    try {
      await logAuditAction({
        module: 'attendance',
        action: 'ASSIGN_EMPLOYEE_SHIFT',
        details: `Assigned shift "${shiftCodeOrName || 'Default'}" to employee ${normalizedEmail} by ${assignedBy}`,
        userEmail: normalizedEmail,
        userName: data?.emp_name || normalizedEmail
      });
    } catch {}

    return {
      success: true,
      message: `Shift "${shiftCodeOrName || 'Default'}" successfully assigned to ${normalizedEmail}`,
      data
    };
  } catch (err) {
    return { success: false, error: err?.message || 'Failed to assign shift' };
  }
}

/**
 * 13. Get Employee Leave Balance & Ledger (with CL, SL, and EL 1-Year Lock-in status)
 */
export async function getEmployeeLeaveBalance({
  email, tenantId = null, userCompany = '', targetYear = null
}) {
  try {
    const context = await getLeaveContext({ tenantId, userCompany });
    const targetEmail = leaveEmail(email);
    let profile = context.actor;
    if (targetEmail !== context.email) {
      profile = (await getLeaveTeam(context)).find(employee => leaveEmail(employee.email) === targetEmail);
      if (!profile) throw new Error('This employee is not in your permitted team.');
    }
    const snapshot = await readLeaveData(context.tenantId, { email: targetEmail });
    const balance = await calculateEmployeeLeaveBalance({ email: targetEmail, tenantId: context.tenantId, userCompany, targetYear }, snapshot, profile);
    return { ...balance, warning: snapshot.warning };
  } catch (error) {
    return { success: false, error: error.message || 'Leave balance is unavailable.' };
  }
}

async function calculateEmployeeLeaveBalance({
  email,
  tenantId = null,
  userCompany = '',
  targetYear = null
}, snapshot = null, profile = null, activePolicy = null) {
  if (!email) return { success: false, error: 'Employee email is required' };
  const normalizedEmail = email.trim().toLowerCase();
  const effectiveTenantId = isValidUuid(tenantId) ? tenantId : resolveTenantId(tenantId, userCompany);
  const currentYear = Number(targetYear) || getIstDateParts().year;

  try {
    const policy = activePolicy || (await getTenantAttendancePolicy(effectiveTenantId, userCompany))?.data || {};
    const leavePolicy = policy.leave_policy || {
      cl_quota_annual: 8,
      sl_quota_annual: 6,
      el_quota_annual: 15,
      el_lockin_months: 12,
      el_validity_years: 3,
      el_encashable: true
    };

    // Get employee joining date from user_roles
    let doj = null;
    let empName = '';
    let empCode = '';
    let department = '';
    const adminClient = getAdminClient();
    try {
      const userRole = profile || (await adminClient.from('user_roles').select('*').ilike('email', normalizedEmail).maybeSingle()).data;

      if (userRole) {
        doj = userRole.date_of_joining || userRole.created_at || null;
        empName = userRole.emp_name || '';
        empCode = userRole.emp_id || userRole.emp_code || '';
        department = userRole.emp_department || userRole.department || '';
      }
    } catch {}

    // Evaluate EL 1-Year Lock-in
    let isElLocked = false;
    let elUnlockDateStr = null;
    let tenureMonths = 0;
    const lockinMonths = Number(leavePolicy.el_lockin_months ?? 12);

    if (doj && lockinMonths > 0) {
      const joined = getIstDateParts(new Date(String(doj).length === 10 ? `${doj}T00:00:00+05:30` : doj));
      const now = getIstDateParts();
      tenureMonths = Math.max(0, (now.year - joined.year) * 12 + now.month - joined.month - (now.day < joined.day ? 1 : 0));
      const monthIndex = joined.month - 1 + lockinMonths;
      const unlockYear = joined.year + Math.floor(monthIndex / 12);
      const unlockMonth = monthIndex % 12 + 1;
      const unlockDay = Math.min(joined.day, new Date(Date.UTC(unlockYear, unlockMonth, 0)).getUTCDate());
      elUnlockDateStr = `${unlockYear}-${String(unlockMonth).padStart(2, '0')}-${String(unlockDay).padStart(2, '0')}`;
      isElLocked = getTodayDateString() < elUnlockDateStr;
    }

    const localLeaves = snapshot || await readLeaveData(effectiveTenantId, { email: normalizedEmail });
    const allRequests = Array.isArray(localLeaves?.requests) ? localLeaves.requests : [];
    const userLeavesThisYear = allRequests.filter(req => {
      if ((req.email || '').toLowerCase() !== normalizedEmail) return false;
      if (req.tenant_id !== effectiveTenantId) return false;
      if (req.status !== 'APPROVED') return false;
      return req.from_date <= `${currentYear}-12-31` && req.to_date >= `${currentYear}-01-01`;
    });

    let clAvailed = 0;
    let slAvailed = 0;
    let elAvailed = 0;
    let cplAvailed = 0;
    let lwpAvailed = 0;

    userLeavesThisYear.forEach(req => {
      const clippedFrom = req.from_date < `${currentYear}-01-01` ? `${currentYear}-01-01` : req.from_date;
      const clippedTo = req.to_date > `${currentYear}-12-31` ? `${currentYear}-12-31` : req.to_date;
      const days = leaveDateRange(clippedFrom, clippedTo, req.leave_type).totalDays;
      if (req.leave_type === 'CL') clAvailed += days;
      else if (req.leave_type === 'SL') slAvailed += days;
      else if (req.leave_type === 'EL') elAvailed += days;
      else if (req.leave_type === 'CPL') cplAvailed += days;
      else if (req.leave_type === 'LWP') lwpAvailed += days;
      else if (req.leave_type === 'HALF_DAY') clAvailed += 0.5;
    });

    const clQuota = Number(leavePolicy.cl_quota_annual ?? 8);
    const slQuota = Number(leavePolicy.sl_quota_annual ?? 6);
    const elQuota = Number(leavePolicy.el_quota_annual ?? 15);

    const clBalance = Math.max(0, clQuota - clAvailed);
    const slBalance = Math.max(0, slQuota - slAvailed);
    const elBalance = isElLocked ? 0 : Math.max(0, elQuota - elAvailed);

    // Calculate CPL (Compensatory Off)
    const cplPolicy = leavePolicy.cpl_policy || {
      enabled: true,
      validity_days: 60,
      min_work_hours_full_cpl: 8.0,
      min_work_hours_half_cpl: 4.5,
      auto_credit_on_sunday_work: true,
      max_cpl_accumulation: 10
    };

    let cplEarned = 0;
    const nowMs = Date.now();
    const validityDays = Number(cplPolicy.validity_days ?? 60);
    const validityWindowMs = validityDays * 24 * 60 * 60 * 1000;

    // 1. Manual Grants from employee_leaves.json
    const allCplGrants = Array.isArray(localLeaves?.cpl_grants) ? localLeaves.cpl_grants : [];
    const userGrants = allCplGrants.filter(g => {
      if ((g.email || '').toLowerCase() !== normalizedEmail) return false;
      if ((g.tenant_id || DEFAULT_TENANT_ID) !== effectiveTenantId) return false;
      if (g.status && g.status !== 'ACTIVE') return false;
      const grantedTime = new Date(g.granted_at || g.work_date).getTime();
      return (nowMs - grantedTime) <= validityWindowMs;
    });

    userGrants.forEach(g => {
      cplEarned += Number(g.days || 1);
    });

    // 2. Auto-credit on Sunday / Holiday work if enabled
    if (cplPolicy.enabled && cplPolicy.auto_credit_on_sunday_work) {
      try {
        const attData = await getFallbackData();
        const userRecs = (attData.records || []).filter(r => (r.tenant_id || DEFAULT_TENANT_ID) === effectiveTenantId && (r.email || '').toLowerCase() === normalizedEmail);
        userRecs.forEach(r => {
          if (!r.attendance_date) return;
          const recTime = new Date(`${r.attendance_date}T00:00:00+05:30`).getTime();
          if ((nowMs - recTime) > validityWindowMs) return; // Expired
          
          const d = new Date(`${r.attendance_date}T00:00:00+05:30`);
          const isSunday = getIstDateParts(d).isSunday;
          if (isSunday && (r.status === 'PRESENT' || r.in_time)) {
            const alreadyGranted = userGrants.some(g => g.work_date === r.attendance_date);
            if (!alreadyGranted) {
              const workMins = r.total_working_minutes || 0;
              const fullMins = (cplPolicy.min_work_hours_full_cpl || 8.0) * 60;
              const halfMins = (cplPolicy.min_work_hours_half_cpl || 4.5) * 60;
              if (workMins >= fullMins || r.status === 'PRESENT') {
                cplEarned += 1.0;
              } else if (workMins >= halfMins) {
                cplEarned += 0.5;
              }
            }
          }
        });
      } catch {}
    }

    if (cplPolicy.max_cpl_accumulation && cplEarned > cplPolicy.max_cpl_accumulation) {
      cplEarned = cplPolicy.max_cpl_accumulation;
    }

    const cplBalance = Math.max(0, cplEarned - cplAvailed);

    return {
      success: true,
      data: {
        email: normalizedEmail,
        empName,
        empCode,
        department,
        doj,
        currentYear,
        tenureMonths,
        cl: {
          quota: clQuota,
          availed: clAvailed,
          balance: clBalance,
          remaining: clBalance,
          status: 'UNLOCKED',
          statusLabel: '🟢 Unlocked (Day 1 Available)'
        },
        sl: {
          quota: slQuota,
          availed: slAvailed,
          balance: slBalance,
          remaining: slBalance,
          status: 'UNLOCKED',
          statusLabel: '🟢 Unlocked'
        },
        el: {
          quota: elQuota,
          availed: elAvailed,
          balance: elBalance,
          remaining: elBalance,
          isLocked: isElLocked,
          unlocksOn: elUnlockDateStr,
          lockReason: isElLocked ? `Unlocks on ${elUnlockDateStr}` : null,
          status: isElLocked ? 'LOCKED' : 'UNLOCKED',
          statusLabel: isElLocked 
            ? `🔒 Blocked (1-Year Probation Lock: Unlocks on ${elUnlockDateStr})`
            : `🟢 Unlocked (Valid for ${leavePolicy.el_validity_years || 3} Yrs / Encashable)`,
          unlockDate: elUnlockDateStr,
          isEncashable: leavePolicy.el_encashable !== false,
          validityYears: leavePolicy.el_validity_years || 3
        },
        cpl: {
          earned: cplEarned,
          availed: cplAvailed,
          balance: cplBalance,
          status: cplBalance > 0 ? 'AVAILABLE' : 'ZERO_BALANCE',
          statusLabel: cplBalance > 0
            ? `🎉 ${cplBalance} Day(s) Available (Valid ${validityDays} Days)`
            : '⚪ 0 Days (Earned from Sunday/Holiday Work)',
          validityDays,
          grants: userGrants
        },
        lwp: {
          availed: lwpAvailed,
          statusLabel: '⚪ Leave Without Pay (Unpaid Deduction)'
        },
        policy: leavePolicy
      }
    };
  } catch (err) {
    console.error('Error fetching employee leave balance:', err);
    return { success: false, error: err.message };
  }
}

/**
 * 14. Apply for Employee Leave (Single day or Date range)
 */
export async function applyEmployeeLeave({
  userId, email, empName, empCode, department, tenantId = null, userCompany = '',
  leaveType = 'CL', fromDate, toDate, reason = '', halfDaySession = 'FIRST_HALF'
}) {
  try {
    const context = await getLeaveContext({ tenantId, userCompany });
    if (leaveEmail(email) !== context.email) throw new Error('You may apply leave only for your own account.');
    const type = leaveType === 'HD-L' ? 'HALF_DAY' : leaveType;
    if (!['CL', 'SL', 'EL', 'CPL', 'HALF_DAY', 'LWP'].includes(type)) throw new Error('Please select a valid leave type.');
    const endDate = toDate || fromDate;
    const { totalDays } = leaveDateRange(fromDate, endDate, type);
    if (type === 'HALF_DAY' && !['FIRST_HALF', 'SECOND_HALF'].includes(halfDaySession)) throw new Error('Please select the half-day session.');
    const cleanReason = String(reason || '').trim();
    if (!cleanReason || cleanReason.length > 2000) throw new Error('Please provide a leave reason (up to 2000 characters).');
    const snapshot = await readLeaveData(context.tenantId, { email: context.email });
    if (!snapshot.cloudAvailable) throw new Error(snapshot.warning);
    const overlap = snapshot.requests.some(request => ['PENDING', 'APPROVED'].includes(request.status)
      && request.from_date <= endDate && request.to_date >= fromDate
      && !(type === 'HALF_DAY' && request.leave_type === 'HALF_DAY' && request.half_day_session !== halfDaySession));
    if (overlap) throw new Error('A pending or approved leave already covers these dates. Please check your leave history.');
    await validateLeaveAllowance(context, { email: context.email, leave_type: type, from_date: fromDate, to_date: endDate, total_days: totalDays }, snapshot, context.actor, userCompany);
    const request = leaveDbPayload({
      id: crypto.randomUUID(), tenant_id: context.tenantId, user_id: context.actor.user_id,
      email: context.email, emp_name: context.actor.emp_name || empName || context.email,
      emp_code: context.actor.emp_id || context.actor.emp_code || empCode || '',
      department: context.actor.emp_department || context.actor.department || department || '',
      leave_type: type, from_date: fromDate, to_date: endDate, total_days: totalDays,
      half_day_session: type === 'HALF_DAY' ? halfDaySession : null,
      reason: cleanReason, status: 'PENDING', applied_at: new Date().toISOString()
    });
    const { data, error } = await context.db.from('employee_leaves').insert(request).select('*').maybeSingle();
    if (error) throw error;
    if (!data) throw new Error('Leave save was not confirmed. Please refresh your history before retrying.');
    try {
      await logAuditAction({ module: 'attendance', action: 'APPLY_LEAVE',
        details: `${request.emp_name} applied for ${totalDays} day(s) ${type} from ${fromDate} to ${endDate}`,
        userEmail: context.email, userName: request.emp_name });
    } catch {}
    try {
      const { resolveApproverUserIds, triggerPushAlert } = await import('@/utils/fcmPushSender');
      const { buildNotificationUrl } = await import('@/utils/notificationDeepLink');
      const leaveTenantId = request.tenant_id || context.tenantId || '';
      const leaveCompany = userCompany || context.actor?.company || '';
      const approverIds = await resolveApproverUserIds({
        tenantId: leaveTenantId,
        company: leaveCompany,
        department: request.department,
        excludeEmail: context.email
      });
      if (approverIds.length > 0) {
        await triggerPushAlert({
          userIds: approverIds,
          tenantId: leaveTenantId || null,
          company: leaveCompany || null,
          title: `🏖️ Leave Application: ${request.emp_name}`,
          body: `${totalDays} day(s) ${type} (${fromDate} to ${endDate}) • ${cleanReason.slice(0, 80)}`,
          url: buildNotificationUrl('/attendance', {
            tab: 'approvals',
            filter: 'leave',
            requestId: request.id,
            q: request.emp_name || ''
          }),
          tag: `leave-req-${request.id}`,
          data: { type: 'leave_applied', requestId: String(request.id) }
        });
      }
    } catch {}
    // Non-blocking Official Email Stage Automation for Leave Application Submitted
    try {
      const recEmails = [];
      if (request.email) recEmails.push(request.email);
      try {
        const { resolveApproverUserIds } = await import('@/utils/fcmPushSender');
        const approverIds = await resolveApproverUserIds({
          tenantId: request.tenant_id || context.tenantId || '',
          company: userCompany || context.actor?.company,
          department: request.department,
          excludeEmail: context.email
        });
        if (Array.isArray(approverIds) && approverIds.length > 0) {
          const { data: appRows } = await context.db
            .from('user_roles')
            .select('email, emp_official_mail_id')
            .in('user_id', approverIds);
          (appRows || []).forEach(r => {
            if (r?.emp_official_mail_id) recEmails.push(r.emp_official_mail_id);
            if (r?.email) recEmails.push(r.email);
          });
        }
      } catch (_) {}
      const uniqueEmails = Array.from(new Set(recEmails.filter(Boolean)));
      if (uniqueEmails.length > 0) {
        const { triggerEmailAutomationForModule } = await import('@/app/actions/emailConfig');
        await triggerEmailAutomationForModule({
          moduleId: 'leaves',
          stageName: 'Leave / Regularization Applied',
          company: userCompany || context.actor?.company || context.tenantId || 'All',
          entityId: request.id,
          recipientEmails: uniqueEmails,
          recipientName: request.emp_name || request.email,
          entityData: {
            leave_type: type,
            from_date: fromDate || '',
            to_date: endDate || '',
            total_days: String(totalDays || ''),
            stage: 'Leave / Regularization Applied',
            remarks: cleanReason
          }
        });
      }
    } catch (_) {}
    return { success: true, data: normalizeLeaveRequest(data),
      message: `Leave application for ${totalDays} day(s) (${type}) saved. Awaiting HOD approval.` };
  } catch (error) {
    console.error('Leave application failed:', error);
    return { success: false, error: error.code ? leaveServiceError(error) : error.message || 'Leave could not be saved.' };
  }
}

/** Employee history is scoped to the signed-in employee and workspace. */
export async function getMyLeaveRequests({ email, tenantId = null, userCompany = '' }) {
  try {
    const context = await getLeaveContext({ tenantId, userCompany });
    if (leaveEmail(email) !== context.email) throw new Error('You may view only your own leave applications.');
    const snapshot = await readLeaveData(context.tenantId, { email: context.email });
    return { success: snapshot.cloudAvailable || snapshot.requests.length > 0,
      data: snapshot.requests, warning: snapshot.warning, error: snapshot.warning };
  } catch (error) { return { success: false, error: error.message || 'Leave history is unavailable.' }; }
}

/** HOD/managers see their mapped team; admins see the permitted workspace. */
export async function getHodPendingLeaveRequests({ tenantId = null, userCompany = '', department = 'All', branchScope = null } = {}) {
  try {
    const context = await getLeaveContext({ tenantId, userCompany, branchScope });
    const team = (await getLeaveTeam(context)).filter(employee => department === 'All'
      || (employee.emp_department || employee.department) === department);
    const snapshot = await readLeaveData(context.tenantId, { emails: team.map(employee => employee.email) });
    return { success: snapshot.cloudAvailable || snapshot.requests.length > 0,
      data: snapshot.requests, warning: snapshot.warning, error: snapshot.warning };
  } catch (error) { return { success: false, error: error.message || 'Leave approvals are unavailable.' }; }
}

async function processLeaveDecision({ requestId, tenantId = null, userCompany = '', remarks = '' }, status) {
  try {
    if (!requestId) throw new Error('Leave request ID is required.');
    const context = await getLeaveContext({ tenantId, userCompany });
    const team = await getLeaveTeam(context);
    const allowed = new Set(team.map(employee => leaveEmail(employee.email)));
    let current = await context.db.from('employee_leaves').select('*').eq('tenant_id', context.tenantId).eq('id', requestId).maybeSingle();
    if (current.error) throw current.error;
    if (!current.data) {
      // Import only this permitted historical application, without rewriting local files.
      const snapshot = await readLeaveData(context.tenantId, { emails: [...allowed] });
      const legacy = snapshot.requests.find(request => String(request.id) === String(requestId));
      if (!legacy) throw new Error('Leave application not found in your permitted team.');
      current = await context.db.from('employee_leaves').upsert(leaveDbPayload(legacy), { onConflict: 'id', ignoreDuplicates: true }).select('*').maybeSingle();
      if (current.error) throw current.error;
      if (!current.data) current = await context.db.from('employee_leaves').select('*').eq('tenant_id', context.tenantId).eq('id', requestId).maybeSingle();
      if (current.error) throw current.error;
    }
    let request = current.data && normalizeLeaveRequest(current.data);
    if (!request || !allowed.has(request.email)) throw new Error('Leave application not found in your permitted team.');
    if (!['PENDING', status].includes(request.status)) throw new Error('This application has already been processed. Please refresh.');
    const cleanRemarks = String(remarks || '').trim();
    if (cleanRemarks.length > 2000 || status === 'REJECTED' && !cleanRemarks) throw new Error('Please provide valid decision remarks (up to 2000 characters).');
    if (request.status === 'PENDING') {
      if (status === 'APPROVED' && request.leave_type !== 'LWP') {
        const snapshot = await readLeaveData(context.tenantId, { email: request.email });
        if (!snapshot.cloudAvailable) throw new Error(snapshot.warning);
        const employee = team.find(employee => leaveEmail(employee.email) === request.email);
        await validateLeaveAllowance(context, request, snapshot, employee, userCompany);
      }
      const action = { status, approver_id: context.actor.user_id, approver_name: context.actor.emp_name || context.email,
        approver_remarks: cleanRemarks || 'Approved by HOD', action_at: new Date().toISOString(), updated_at: new Date().toISOString() };
      const changed = await context.db.from('employee_leaves').update(action).eq('tenant_id', context.tenantId)
        .eq('id', requestId).eq('status', 'PENDING').select('*').maybeSingle();
      if (changed.error) throw changed.error;
      if (!changed.data) throw new Error('This application was processed elsewhere. Please refresh.');
      request = normalizeLeaveRequest(changed.data);
    }
    let warning = null;
    if (status === 'APPROVED') {
      try { await syncApprovedLeaveAttendance(context, request); }
      catch (error) {
        console.error('Approved leave attendance sync failed:', error);
        warning = 'Leave is approved; attendance sync is pending. Retry approval to sync it.';
      }
    }
    try {
      await logAuditAction({ module: 'attendance', action: status === 'APPROVED' ? 'APPROVE_LEAVE' : 'REJECT_LEAVE',
        details: `${request.emp_name}: ${request.leave_type} ${request.from_date} to ${request.to_date}; ${status}`,
        userEmail: context.email, userName: context.actor.emp_name });
    } catch {}
    try {
      const { triggerPushAlert } = await import('@/utils/fcmPushSender');
      const { buildNotificationUrl } = await import('@/utils/notificationDeepLink');
      await triggerPushAlert({
        userIds: request.user_id ? [request.user_id] : [],
        emails: request.email ? [request.email] : [],
        tenantId: request.tenant_id || context.tenantId || null,
        title: status === 'APPROVED'
          ? `✅ Leave Approved (${request.from_date})`
          : `❌ Leave Rejected (${request.from_date})`,
        body: `${request.total_days} day(s) ${request.leave_type}${cleanRemarks ? ` • ${cleanRemarks}` : ''}`,
        url: buildNotificationUrl('/attendance', {
          tab: 'leaves',
          requestId: request.id
        }),
        tag: `leave-${status.toLowerCase()}-${request.id}`,
        data: { type: `leave_${status.toLowerCase()}`, requestId: String(request.id) }
      });
    } catch (_) {}
    // Non-blocking Official Email Stage Automation for Leave Approval / Rejection
    try {
      if (request?.email) {
        const { triggerEmailAutomationForModule } = await import('@/app/actions/emailConfig');
        const leaveStage = status === 'APPROVED' ? 'Leave Approved by HOD' : 'Leave Rejected by HOD';
        await triggerEmailAutomationForModule({
          moduleId: 'leaves',
          stageName: leaveStage,
          company: userCompany || context.tenantId || 'All',
          entityId: request.id,
          recipientEmails: [request.email],
          recipientName: request.emp_name || request.email,
          entityData: {
            leave_type: request.leave_type || 'Leave',
            from_date: request.from_date || '',
            to_date: request.to_date || '',
            total_days: String(request.total_days || ''),
            stage: leaveStage,
            approved_by: context.actor?.emp_name || context.email || 'HOD',
            remarks: cleanRemarks || ''
          }
        });
      }
    } catch (_) {}
    return { success: true, data: request, warning,
      message: warning || `Leave application ${status === 'APPROVED' ? 'approved' : 'rejected'} successfully.` };
  } catch (error) {
    console.error('Leave decision failed:', error);
    return { success: false, error: error.code ? leaveServiceError(error) : error.message || 'Leave decision failed.' };
  }
}

export async function approveLeaveRequest(options) { return processLeaveDecision(options, 'APPROVED'); }
export async function rejectLeaveRequest(options) { return processLeaveDecision(options, 'REJECTED'); }

/**
 * 18.1. Employee Cancel Own Pending Leave Application
 */
export async function cancelEmployeeLeave({ requestId, email, tenantId = null, userCompany = '' }) {
  try {
    if (!requestId) throw new Error('Leave request ID is required.');
    const context = await getLeaveContext({ tenantId, userCompany });
    if (email && leaveEmail(email) !== context.email) {
      throw new Error('You may cancel only your own leave applications.');
    }

    const current = await context.db
      .from('employee_leaves')
      .select('*')
      .eq('tenant_id', context.tenantId)
      .eq('id', requestId)
      .maybeSingle();

    if (current.error) throw current.error;
    const row = current.data;
    if (!row) throw new Error('Leave application not found.');
    if (leaveEmail(row.email) !== context.email) {
      throw new Error('You may cancel only your own leave applications.');
    }
    if (row.status !== 'PENDING') {
      throw new Error(`Cannot cancel because this leave application is already ${String(row.status || '').toLowerCase()}.`);
    }

    const nowIso = new Date().toISOString();
    let updatedRow = null;
    const updateRes = await context.db
      .from('employee_leaves')
      .update({
        status: 'CANCELLED',
        approver_remarks: 'Cancelled by employee',
        action_at: nowIso,
        updated_at: nowIso
      })
      .eq('tenant_id', context.tenantId)
      .eq('id', requestId)
      .eq('email', context.email)
      .eq('status', 'PENDING')
      .select('*')
      .maybeSingle();

    if (updateRes.error) {
      if (String(updateRes.error.code || '') === '23514') {
        const delRes = await context.db
          .from('employee_leaves')
          .delete()
          .eq('tenant_id', context.tenantId)
          .eq('id', requestId)
          .eq('email', context.email)
          .eq('status', 'PENDING');
        if (delRes.error) throw delRes.error;
      } else {
        throw updateRes.error;
      }
    } else {
      updatedRow = updateRes.data ? normalizeLeaveRequest(updateRes.data) : null;
    }

    try {
      const localLeaves = await getFallbackLeavesData();
      if (Array.isArray(localLeaves.leaves)) {
        const idx = localLeaves.leaves.findIndex(l => String(l.id) === String(requestId));
        if (idx >= 0) {
          localLeaves.leaves[idx] = {
            ...localLeaves.leaves[idx],
            status: 'CANCELLED',
            approver_remarks: 'Cancelled by employee',
            action_at: nowIso,
            updated_at: nowIso
          };
          await saveFallbackLeavesData(localLeaves);
        }
      }
    } catch {}

    try {
      await logAuditAction({
        module: 'attendance',
        action: 'CANCEL_LEAVE',
        details: `${row.emp_name || context.email} cancelled pending ${row.leave_type} leave (${row.from_date} to ${row.to_date}).`,
        userEmail: context.email,
        userName: row.emp_name || context.actor?.emp_name
      });
    } catch {}

    return {
      success: true,
      data: updatedRow,
      message: 'Pending leave application cancelled successfully.'
    };
  } catch (error) {
    console.error('Cancel leave failed:', error);
    return { success: false, error: error.code ? leaveServiceError(error) : error.message || 'Could not cancel leave application.' };
  }
}

/**
 * 19. Grant Employee CPL (Compensatory Off) Credit (Admin / HOD)
 */
export async function grantEmployeeCPLCredit({
  tenantId = null,
  userCompany = '',
  email,
  empName = '',
  days = 1.0,
  reason = '',
  workDate = null,
  validityDays = 60,
  grantedBy = null,
  grantedByName = 'HOD / Admin'
}) {
  if (!email) return { success: false, error: 'Employee email is required' };
  const numDays = Number(days);
  if (isNaN(numDays) || numDays <= 0) return { success: false, error: 'Valid days (> 0) required' };

  const effectiveTenantId = resolveTenantId(tenantId, userCompany);
  const normalizedEmail = email.trim().toLowerCase();
  const valDays = Number(validityDays || 60);

  const grantRecord = {
    id: `cpl_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
    tenant_id: effectiveTenantId,
    email: normalizedEmail,
    emp_name: empName || normalizedEmail.split('@')[0],
    days: numDays,
    reason: (reason || 'Sunday / Holiday work credit').trim(),
    work_date: workDate || new Date().toISOString().split('T')[0],
    granted_at: new Date().toISOString(),
    expires_at: new Date(Date.now() + valDays * 24 * 60 * 60 * 1000).toISOString(),
    granted_by: grantedBy,
    granted_by_name: grantedByName,
    status: 'ACTIVE'
  };

  const localLeaves = await getFallbackLeavesData();
  localLeaves.cpl_grants = localLeaves.cpl_grants || [];
  localLeaves.cpl_grants.unshift(grantRecord);
  await saveFallbackLeavesData(localLeaves);

  try {
    await logAuditAction({
      module: 'attendance',
      action: 'GRANT_CPL_CREDIT',
      details: `Granted ${numDays} CPL day(s) to ${normalizedEmail} by ${grantedByName}. Reason: ${grantRecord.reason}`,
      userEmail: normalizedEmail,
      userName: empName || normalizedEmail
    });
  } catch {}

  return {
    success: true,
    message: `Successfully credited ${numDays} CPL day(s) to ${empName || normalizedEmail}. Valid for ${valDays} days.`,
    data: grantRecord
  };
}

/**
 * 20. Update Tenant Leave & CPL Policy (Admin / HOD)
 */
export async function updateTenantLeavePolicy({
  tenantId = null,
  userCompany = '',
  branch = 'All Branches',
  leavePolicy = {},
  updatedBy = 'Admin'
}) {
  const effectiveTenantId = resolveTenantId(tenantId, userCompany);
  const cleanBranch = (branch && branch !== 'All Branches') ? branch.trim() : null;

  try {
    let allPolicies = {};
    try {
      const raw = await fs.readFile(POLICIES_FILE_PATH, 'utf8');
      allPolicies = JSON.parse(raw);
    } catch {
      allPolicies = { ...DEFAULT_ATTENDANCE_POLICIES };
    }

    if (!allPolicies[effectiveTenantId]) {
      allPolicies[effectiveTenantId] = {
        tenant_id: effectiveTenantId,
        company_name: userCompany || 'Default Company',
        ...DEFAULT_ATTENDANCE_POLICIES[DEFAULT_TENANT_ID]
      };
    }

    const currentTenantPolicy = allPolicies[effectiveTenantId];
    const targetLeavePolicy = {
      ...(currentTenantPolicy.leave_policy || {}),
      ...leavePolicy,
      cpl_policy: {
        ...(currentTenantPolicy.leave_policy?.cpl_policy || {}),
        ...(leavePolicy.cpl_policy || {})
      }
    };

    if (cleanBranch) {
      const branchKey = `${effectiveTenantId}:${cleanBranch}`;
      if (!allPolicies[branchKey]) {
        allPolicies[branchKey] = {
          tenant_id: effectiveTenantId,
          company_name: userCompany || 'Default Company',
          branch_name: cleanBranch,
          ...currentTenantPolicy
        };
      }
      allPolicies[branchKey].leave_policy = targetLeavePolicy;
      allPolicies[branchKey].updated_by = updatedBy;
      allPolicies[branchKey].updated_at = new Date().toISOString();
    } else {
      currentTenantPolicy.leave_policy = targetLeavePolicy;
      currentTenantPolicy.updated_by = updatedBy;
      currentTenantPolicy.updated_at = new Date().toISOString();

      // Also sync to branch keys if they exist
      for (const key of Object.keys(allPolicies)) {
        if (key.startsWith(`${effectiveTenantId}:`)) {
          allPolicies[key].leave_policy = currentTenantPolicy.leave_policy;
        }
      }
    }

    await fs.writeFile(POLICIES_FILE_PATH, JSON.stringify(allPolicies, null, 2) + '\n', 'utf8');

    // Dual-write attempt to Supabase DB if table/column exists
    try {
      const adminClient = getAdminClient();
      let query = adminClient
        .from('attendance_shift_policies')
        .update({
          leave_policy: targetLeavePolicy,
          updated_by: updatedBy,
          updated_at: new Date().toISOString()
        })
        .eq('tenant_id', effectiveTenantId);

      if (cleanBranch) {
        query = query.eq('branch_name', cleanBranch);
      }
      await query;
    } catch {}

    try {
      await logAuditAction({
        module: 'attendance',
        action: 'UPDATE_LEAVE_POLICY',
        details: `Updated leave policy for tenant ${effectiveTenantId} (branch: ${cleanBranch || 'All Branches'}) by ${updatedBy}`,
        userEmail: updatedBy,
        userName: updatedBy
      });
    } catch {}

    return {
      success: true,
      message: `${userCompany || 'Company'} leave policy updated successfully!`,
      data: targetLeavePolicy
    };
  } catch (err) {
    console.error('Error updating tenant leave policy:', err);
    return { success: false, error: err.message };
  }
}

/**
 * 20B. Get All Tenant Leave Policies (for Tab 7 Master Directory Table)
 */
export async function getAllTenantLeavePolicies() {
  try {
    const fallbackPolicies = await getFallbackPolicies();
    const tenantsMap = {};

    const knownTenants = [
      { id: '00000000-0000-0000-0000-000000000001', code: 'TNT00002', name: 'New Swan Group' },
      { id: '0a37b8e8-1c28-4e19-8891-951fc3f8f8af', code: 'TNT00001', name: 'SuPuja Creations' },
      { id: '922d3e72-6588-457f-a562-4f1bdbf10d98', code: 'TNT00003', name: 'Testing New Swan Group' }
    ];

    knownTenants.forEach(kt => {
      const pol = fallbackPolicies[kt.id] || DEFAULT_ATTENDANCE_POLICIES[kt.id] || DEFAULT_ATTENDANCE_POLICIES[DEFAULT_TENANT_ID] || {};
      tenantsMap[kt.id] = {
        tenant_id: kt.id,
        tenant_code: kt.code,
        company_name: pol.company_name || kt.name,
        branch_name: 'All Branches (Default)',
        leave_policy: pol.leave_policy || DEFAULT_ATTENDANCE_POLICIES[kt.id]?.leave_policy || DEFAULT_ATTENDANCE_POLICIES[DEFAULT_TENANT_ID]?.leave_policy || {},
        updated_at: pol.updated_at || null,
        updated_by: pol.updated_by || 'Default System'
      };
    });

    for (const [key, pol] of Object.entries(fallbackPolicies)) {
      if (!key.includes(':') && !tenantsMap[key]) {
        tenantsMap[key] = {
          tenant_id: pol.tenant_id || key,
          tenant_code: pol.tenant_code || 'TNT00004',
          company_name: pol.company_name || 'Enterprise',
          branch_name: 'All Branches (Default)',
          leave_policy: pol.leave_policy || DEFAULT_ATTENDANCE_POLICIES[DEFAULT_TENANT_ID]?.leave_policy || {},
          updated_at: pol.updated_at || null,
          updated_by: pol.updated_by || 'Admin'
        };
      }
    }

    return {
      success: true,
      data: Object.values(tenantsMap)
    };
  } catch (err) {
    console.error('Error fetching all tenant leave policies:', err);
    return { success: false, error: err.message, data: [] };
  }
}

/**
 * 21. Get Comprehensive Team Leave Report & Balances Ledger (Admin / HOD)
 */
export async function getTeamLeaveReport({ tenantId = null, userCompany = '', department = 'All', year = null, branchScope = null }) {
  try {
    const context = await getLeaveContext({ tenantId, userCompany, branchScope });
    const targetYear = Number(year) || getIstDateParts().year;
    const team = (await getLeaveTeam(context)).filter(employee => department === 'All'
      || (employee.emp_department || employee.department) === department);
    const snapshot = await readLeaveData(context.tenantId, { emails: team.map(employee => employee.email) });
    const policy = (await getTenantAttendancePolicy(context.tenantId, userCompany))?.data || {};
    const roster = [];
    // Reuse one cloud snapshot and one policy, avoiding parallel duplicate reads.
    for (const employee of team) {
      const balance = await calculateEmployeeLeaveBalance({ email: employee.email, tenantId: context.tenantId, userCompany, targetYear }, snapshot, employee, policy);
      if (!balance.success) throw new Error(balance.error);
      const data = balance.data;
      roster.push({ userId: employee.user_id || employee.id, email: employee.email,
        empName: employee.emp_name || employee.email, empCode: employee.emp_id || employee.emp_code || '',
        department: employee.emp_department || employee.department || 'General', role: employee.role || 'employee',
        doj: data.doj, tenureMonths: data.tenureMonths, cl: data.cl, sl: data.sl, el: data.el, cpl: data.cpl, lwp: data.lwp,
        totalLeavesAvailed: data.cl.availed + data.sl.availed + data.el.availed + data.cpl.availed,
        pendingRequestsCount: snapshot.requests.filter(request => request.email === leaveEmail(employee.email) && request.status === 'PENDING').length });
    }
    const history = snapshot.requests.filter(request => request.from_date <= `${targetYear}-12-31` && request.to_date >= `${targetYear}-01-01`);
    return { success: snapshot.cloudAvailable || history.length > 0, warning: snapshot.warning, error: snapshot.warning,
      data: { year: targetYear, department, roster, history, kpis: {
        totalEmployees: roster.length,
        totalLeavesTaken: roster.reduce((sum, employee) => sum + employee.totalLeavesAvailed, 0),
        pendingApprovals: history.filter(request => request.status === 'PENDING').length,
        activeCplPool: roster.reduce((sum, employee) => sum + employee.cpl.balance, 0)
      } } };
  } catch (error) {
    console.error('Error fetching team leave report:', error);
    return { success: false, error: error.message || 'Leave report is unavailable.' };
  }
}

/**
 * 22. Lightweight Delta Sync Digest for Smart Attendance (Conserves Egress & Enables 0ms Refresh)
 * Checks only updated_at >= sinceIso - 90s across attendance_records, attendance_regularization_requests, and employee_leaves.
 */
export async function getAttendanceDeltaDigest({
  tenantId = DEFAULT_TENANT_ID,
  userCompany = '',
  email = '',
  sinceIso = '',
  isHodOrManager = false
} = {}) {
  const serverNow = new Date().toISOString();
  const parsedSince = Date.parse(sinceIso);
  if (!sinceIso || !Number.isFinite(parsedSince)) {
    return { success: true, requiresFullSync: true, serverNow, hasChanges: true };
  }

  // 90s safety overlap to avoid clock skew or mid-flight write misses
  const lookbackIso = new Date(Math.max(0, parsedSince - 90 * 1000)).toISOString();
  const effectiveTenantId = resolveTenantId(tenantId, userCompany);
  const cleanEmail = String(email || '').trim().toLowerCase();
  const adminClient = getAdminClient();

  try {
    let attQuery = adminClient
      .from('attendance_records')
      .select('id, email, attendance_date, updated_at')
      .gte('updated_at', lookbackIso)
      .limit(500);
    if (!isHodOrManager && cleanEmail) {
      attQuery = attQuery.ilike('email', cleanEmail);
    } else {
      attQuery = attQuery.eq('tenant_id', effectiveTenantId);
    }

    let regQuery = adminClient
      .from('attendance_regularization_requests')
      .select('id, email, attendance_date, status, updated_at')
      .eq('tenant_id', effectiveTenantId)
      .gte('updated_at', lookbackIso)
      .limit(500);
    if (!isHodOrManager && cleanEmail) {
      regQuery = regQuery.ilike('email', cleanEmail);
    }

    let leaveQuery = adminClient
      .from('employee_leaves')
      .select('id, email, from_date, to_date, status, updated_at')
      .eq('tenant_id', effectiveTenantId)
      .gte('updated_at', lookbackIso)
      .limit(500);
    if (!isHodOrManager && cleanEmail) {
      leaveQuery = leaveQuery.ilike('email', cleanEmail);
    }

    const [attRes, regRes, leaveRes] = await Promise.all([attQuery, regQuery, leaveQuery]);

    if (attRes.error || regRes.error || leaveRes.error) {
      return {
        success: false,
        requiresFullSync: true,
        serverNow,
        hasChanges: true,
        error: attRes.error?.message || regRes.error?.message || leaveRes.error?.message
      };
    }

    const attRows = Array.isArray(attRes.data) ? attRes.data : [];
    const regRows = Array.isArray(regRes.data) ? regRes.data : [];
    const leaveRows = Array.isArray(leaveRes.data) ? leaveRes.data : [];

    // Also include any recent local fallback mutations (e.g. dev/hybrid JSON records)
    let localChangedAtt = false;
    let localChangedReg = false;
    try {
      const local = await getFallbackData();
      const lookbackMs = Date.parse(lookbackIso);
      localChangedAtt = (local.records || []).some(r => {
        if ((r.tenant_id || DEFAULT_TENANT_ID) !== effectiveTenantId) return false;
        if (!isHodOrManager && cleanEmail && (r.email || '').trim().toLowerCase() !== cleanEmail) return false;
        const ts = Date.parse(r.updated_at || r.created_at || 0);
        return Number.isFinite(ts) && ts >= lookbackMs;
      });
      localChangedReg = (local.requests || []).some(r => {
        if ((r.tenant_id || DEFAULT_TENANT_ID) !== effectiveTenantId) return false;
        if (!isHodOrManager && cleanEmail && (r.email || '').trim().toLowerCase() !== cleanEmail) return false;
        const ts = Date.parse(r.updated_at || r.created_at || 0);
        return Number.isFinite(ts) && ts >= lookbackMs;
      });
    } catch {}

    const hasAttendanceChanges = attRows.length > 0 || localChangedAtt;
    const hasRegularizationChanges = regRows.length > 0 || localChangedReg;
    const hasLeaveChanges = leaveRows.length > 0;
    const hasChanges = hasAttendanceChanges || hasRegularizationChanges || hasLeaveChanges;

    const changedDatesSet = new Set();
    for (const r of attRows) {
      if (r?.attendance_date) changedDatesSet.add(r.attendance_date);
    }
    for (const r of regRows) {
      if (r?.attendance_date) changedDatesSet.add(r.attendance_date);
    }

    return {
      success: true,
      requiresFullSync: false,
      serverNow,
      hasChanges,
      hasAttendanceChanges,
      hasRegularizationChanges,
      hasLeaveChanges,
      changedDates: Array.from(changedDatesSet),
      counts: {
        attendance: attRows.length,
        regularizations: regRows.length,
        leaves: leaveRows.length
      }
    };
  } catch (err) {
    console.warn('Attendance delta digest fallback:', err);
    return { success: false, requiresFullSync: true, serverNow, hasChanges: true };
  }
}

async function gpsSession() {
  const session = await createSessionClient();
  const { data, error } = await session.auth.getUser();
  if (error || !data?.user?.id) throw new Error('Sign in required');
  const db = getAdminClient();
  const profile = await db.from('user_roles').select('*').eq('user_id', data.user.id).maybeSingle();
  const actor = profile.data;
  if (profile.error || !gpsActive(actor) || actor.user_id !== data.user.id) throw new Error('Unauthorized');
  return { actor, db };
}

async function gpsPolicyContext(tenantId, branchName) {
  const { actor, db } = await gpsSession();
  const master = checkIsMasterAdmin(actor.module_access, actor.role, actor.email);
  const role = String(actor.role || '').trim().toLowerCase();
  const rights = actor.module_access?.attendance;
  if (!isValidUuid(tenantId) || (!master && gpsTenant(actor) !== tenantId)) throw new Error('Workspace mismatch');
  const branch = gpsBranch(branchName);
  if (!master && !['admin', 'superadmin', 'super_admin'].includes(role)) {
    if (rights?.full !== true || rights?.view === false || rights?.tabs?.shift_rules === false) {
      throw new Error('Admin access required');
    }
    const { getUserBranchAccess } = await import('@/utils/branchAccess');
    const scope = getUserBranchAccess(actor, tenantId);
    if (!scope.isAllBranches && (!branch || !scope.allowedBranchNames?.includes(branch))) throw new Error('Branch mismatch');
  }
  return { actor, db, branch };
}

export async function getGpsDisciplineSettings(tenantId, branchName = '') {
  try {
    const { db, branch } = await gpsPolicyContext(tenantId, branchName);
    const [policies, legacy] = await Promise.all([
      readGpsPolicies(db, tenantId), getTenantAttendancePolicy(tenantId, '', branch)
    ]);
    return { success: true, policy: selectGpsPolicy(policies, branch, legacy?.data?.gps_discipline_policy) };
  } catch {
    return { success: false, error: 'GPS policy unavailable. Check permissions and database setup.' };
  }
}

export async function saveGpsDisciplinePolicy(tenantId, userCompany, gpsPolicyData, updatedBy = 'Admin', branchName = '') {
  try {
    const { actor, db, branch } = await gpsPolicyContext(tenantId, branchName);
    if (typeof gpsPolicyData?.enabled !== 'boolean' || typeof gpsPolicyData?.auto_punch_out_enabled !== 'boolean') {
      return { success: false, error: 'Invalid GPS policy.' };
    }
    const policy = normalizeGpsDisciplinePolicy(gpsPolicyData);
    const { data, error } = await db.from('attendance_gps_policies').upsert({
      tenant_id: tenantId, branch_name: branch, policy, updated_by: actor.user_id, updated_at: new Date().toISOString()
    }, { onConflict: 'tenant_id,branch_name' }).select('tenant_id,branch_name,policy').maybeSingle();
    if (error || data?.tenant_id !== tenantId || data?.branch_name !== branch ||
        JSON.stringify(normalizeGpsDisciplinePolicy(data?.policy)) !== JSON.stringify(policy) || !data.policy) {
      throw new Error('GPS policy not confirmed');
    }
    try {
      await logAuditAction({ action: 'UPDATE_GPS_DISCIPLINE_POLICY', module: 'ATTENDANCE',
        performedBy: actor.email, tenantId, details: { branch_name: branch, enabled: policy.enabled,
          auto_punch_out_enabled: policy.auto_punch_out_enabled } });
    } catch {}
    return { success: true, gps_discipline_policy: policy };
  } catch {
    return { success: false, error: 'GPS policy save confirm nahi hua. Access aur database setup check karein.' };
  }
}

// Resolve identity and workspace from the signed-in profile, never from a client email.
export async function enforceMyGpsDisciplineAutoPunchOut({ attendanceId } = {}) {
  try {
    if (!isValidUuid(attendanceId)) return { success: false };
    const { actor, db } = await gpsSession();
    const tenant = gpsTenant(actor);
    if (!isValidUuid(tenant) || gpsTracking(actor) !== 'LIVE_TRACKING') return { success: false };
    const { data: row, error } = await db.from('attendance_records').select('*')
      .eq('tenant_id', tenant).eq('user_id', actor.user_id).eq('id', attendanceId)
      .eq('attendance_date', getTodayDateString()).maybeSingle();
    if (error || !matchesGpsEmployee(row, actor)) return { success: false };
    if (row.out_time) return { success: true, closed: true };
    const shift = await getTenantAttendancePolicy(tenant, actor.company, row.branch_name || actor.branch_name || actor.module_access?.branch_name);
    if (!shift?.success || !shift.data) return { success: false };
    const result = await enforceGps(db, row, actor, shift.data);
    return { success: true, closed: !!result.record, gpsDiscipline: result.view || null };
  } catch {
    return { success: false, error: 'GPS confirmation unavailable.' };
  }
}

// Scoped independently from cached attendance lists. Never trust browser-supplied
// employee, tenant, department or permission values for evidence or reviews.
async function trackingAccess(ids) {
  if (!Array.isArray(ids) || !ids.length || ids.length > 60 || !ids.every(isValidUuid)) throw new Error('Invalid scope');
  const { db, actor } = await gpsSession();
  const tenant = gpsTenant(actor);
  if (!isValidUuid(tenant)) throw new Error('Missing workspace');
  const rows = await gpsPages(() => db.from('attendance_records')
    .select('id,tenant_id,user_id,email,attendance_date,branch_name,in_time,out_time,gps_duty_sessions,remarks')
    .eq('tenant_id', tenant).in('id', ids).order('id'));
  const rights = actor.module_access?.attendance;
  const admin = checkIsMasterAdmin(actor.module_access, actor.role, actor.email) || String(actor.role).toLowerCase() === 'admin';
  const report = rights?.sub_items?.team_report ?? rights?.tabs?.team_report;
  const team = new Set();
  if (!admin && rows.some(r => r.user_id !== actor.user_id) &&
      rights?.view !== false && rights?.tabs?.team_report !== false && report !== false && report?.view !== false &&
      (rights?.full === true || (rights?.view === true && (report === true || report?.view === true)))) {
    const ctx = await getHodReportContext();
    if (ctx.success) ctx.team.forEach(u => team.add(u.user_id));
  }
  const { getUserBranchAccess } = await import('@/utils/branchAccess');
  const scope = getUserBranchAccess(actor, tenant);
  const scoped = rows.filter(r => r.user_id && r.in_time && (r.user_id === actor.user_id ||
    ((admin || team.has(r.user_id)) && (scope.isAllBranches || scope.allowedBranchNames?.includes(r.branch_name)))));
  const otherIds = [...new Set(scoped.map(r => r.user_id).filter(id => id !== actor.user_id))];
  const profiles = otherIds.length ? await gpsRows(db.from('user_roles')
    .select('user_id,email,tenant_id,tracking_policy,module_access,is_approved,emp_status,role')
    .eq('tenant_id',tenant).in('user_id',otherIds)) : [];
  const allowed = scoped.filter(r => matchesGpsEmployee(r, r.user_id === actor.user_id
    ? actor : profiles.find(p => p.user_id === r.user_id)));
  return { db, actor, tenant, allowed, approve: admin || rights?.approve === true || rights?.full === true };
}

export async function getAttendanceTrackingReport(ids) {
  try {
    const { db, actor, tenant, allowed, approve } = await trackingAccess(ids);
    if (!allowed.length) return { success: false };
    const { loadTrackingFacts } = await import('@/lib/attendanceTrackingIntegrity');
    const keys = allowed.map(r => r.id);
    const userIds = [...new Set(allowed.map(r => r.user_id))];
    const [facts, events, devices, changes, alerts] = await Promise.all([
      loadTrackingFacts(db, keys),
      gpsPages(() => db.from('attendance_tracking_events').select('attendance_id,kind,stage,occurred_at,details,event_key')
        .eq('tenant_id', tenant).in('attendance_id', keys).order('occurred_at', { ascending: false }).order('event_key')),
      gpsPages(() => db.from('employee_device_health')
        .select('user_id,last_checked_at,location_mode,service_running,network_type,internet_validated,gps_provider_enabled,battery_pct,notifications_enabled,company')
        .eq('tenant_id', tenant).in('user_id', userIds).order('last_checked_at',{ascending:false}).order('id')),
      ids.length !== 1 ? [] : gpsPages(() => db.from('employee_telemetry_events')
        .select('event_type,recorded_at,company').eq('user_id',userIds[0]).gte('recorded_at',allowed[0].in_time)
        .lte('recorded_at',allowed[0].out_time || new Date().toISOString()).order('recorded_at').order('id')),
      ids.length !== 1 ? [] : gpsPages(() => db.from('notification_dispatch_logs')
        .select('event_key,sent_count,failed_count,dispatched_at').eq('user_id',userIds[0])
        .like('event_key','gps_discipline:' + keys[0] + ':stage%').order('event_key'))
    ]);
    const now = Date.now();
    const records = allowed.map(row => {
      const fact = facts.get(row.id);
      const history = events.filter(e => e.attendance_id === row.id);
      const phone = devices.find(d => d.user_id === row.user_id);
      const session = dutyWindows(row,now).at(-1);
      const last = Math.max(Date.parse(fact?.last_fix) || 0, session?.start || 0);
      const current = !row.out_time && row.attendance_date === getTodayDateString() && !!session && !!fact;
      const fresh = current && Date.parse(phone?.last_checked_at) >= Math.max(session.start,now - 100000);
      const incidents = history.filter(e => e.kind === 'REVIEW_REQUIRED' ||
        (e.stage === 5 && ['DEVICE_SILENT','LOCATION_MISSING'].includes(e.kind)));
      const incident = incidents.find(item => !history.some(e => e.details?.incident === item.event_key &&
        ['APPROVED','REJECTED'].includes(e.kind))) || incidents[0];
      const review = incident && history.find(e => e.details?.incident === incident.event_key &&
        ['APPROVED','REJECTED'].includes(e.kind));
      const self = row.user_id === actor.user_id;
      const timeline = ids.length === 1 ? [
        ...history.map(e => ({ at:e.occurred_at, kind:e.kind, stage:e.stage, note:e.details?.note,
          reason:e.details?.reason, recipient:e.details?.recipient, sent:e.details?.sent, failed:e.details?.failed })),
        ...changes.filter(e => e.company === phone?.company && dutyWindows(row,now).some(w =>
          Date.parse(e.recorded_at) >= w.start && Date.parse(e.recorded_at) <= w.end))
          .map(e => ({ at:e.recorded_at, kind:e.event_type })),
        ...alerts.map(e => ({ at:e.dispatched_at, kind:'GPS_PUSH', sent:e.sent_count, failed:e.failed_count,
          stage:Number(e.event_key.split(':stage')[1]?.[0]) }))
      ].sort((a,b) => Date.parse(b.at)-Date.parse(a.at)) : [];
      return { id:row.id, lastFix:fact?.last_fix, desktop:fact?.last_desktop, mock:fact?.last_mock,
        gap:current ? Math.floor((now-last)/60000) : null,
        phoneAt:current ? phone?.last_checked_at : null, gps:fresh ? phone.gps_provider_enabled : null,
        service:fresh ? phone.service_running : null, network:fresh ? (phone.internet_validated === false ? 'Offline' : phone.network_type) : null,
        battery:fresh ? phone.battery_pct : null, permission:fresh ? phone.location_mode : null,
        notifications:fresh ? phone.notifications_enabled : null,
        review:review?.kind || (incident ? 'PENDING' : null), incident:incident?.event_key,
        reviewReason:incident?.details?.reason || incident?.kind, reviewAt:incident?.occurred_at,
        stage:current ? history.find(e => ['LOCATION_MISSING','DEVICE_SILENT'].includes(e.kind) &&
          Date.parse(e.occurred_at) >= last)?.stage || 0 : 0,
        self, canApprove:approve && !self, timeline };
    });
    return { success:true, records };
  } catch { return { success:false }; }
}

export async function reviewTrackingIncident(id, incident, decision, comment) {
  try {
    const { db, actor, tenant, allowed, approve } = await trackingAccess([id]);
    const row = allowed[0];
    const self = actor.user_id === row?.user_id;
    const note = String(comment || '').trim().slice(0,500);
    if (!row || !note || !(self ? decision === 'EXPLANATION' :
        approve && ['APPROVED','REJECTED'].includes(decision))) return { success:false };
    const check = await db.from('attendance_tracking_events').select('kind,stage')
      .eq('tenant_id',tenant).eq('attendance_id',id).eq('event_key',incident).maybeSingle();
    if (check.error || check.data?.stage !== 5 ||
        !['REVIEW_REQUIRED','DEVICE_SILENT','LOCATION_MISSING'].includes(check.data.kind)) return { success:false };
    const key = (self ? 'explanation:' : 'decision:') + incident;
    const { error } = await db.from('attendance_tracking_events').insert({
      tenant_id:tenant, attendance_id:id, user_id:row.user_id, event_key:key,
      occurred_at:new Date().toISOString(), kind:decision, details:{ actor:actor.user_id, incident, note }
    });
    return { success:!error };
  } catch { return { success:false }; }
}
