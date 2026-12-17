'use server';

import { createClient as createSupabaseClient } from '@supabase/supabase-js';
import { getLeadFieldAssignmentSummaries } from './fieldTasks';
import { requireAuthenticatedUser, resolveScopedTenantId } from '@/lib/serverAuthGuard';

const DEFAULT_ACTIONS_SUMMARY = {
  status_changed: false,
  remark_added: false,
  field_updated: false,
  followup_updated: false,
  field_visit_assigned: false,
  profile_edited: false,
  action_count: 0
};

function getAdminClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createSupabaseClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false }
  });
}

function getTodayISTDate() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(new Date());
}

function normalizeTenantCode(tenantId) {
  const raw = String(tenantId || '').trim();
  return raw || 'TNT00001';
}

const SWAN_TENANT_ALIASES = [
  'NSMLR', 'NSTLP', 'NSTL', 'New Swan Group', 'New Swan', 'SWAN',
  'TNT00002', '00000000-0000-0000-0000-000000000001'
];
const SUPUJA_TENANT_ALIASES = [
  'SuPuja', 'SuPuja Creations', 'SUPUJA',
  'TNT00001', '0a37b8e8-1c28-4e19-8891-951fc3f8f8af'
];
const TESTING_TENANT_ALIASES = [
  'Testing', 'TESTING',
  'TNT00003', '922d3e72-6588-457f-a562-4f1bdbf10d98'
];

function resolveTenantFilterValues(tenantId) {
  const raw = String(tenantId || '').trim();
  if (!raw) return null;
  const lower = raw.toLowerCase();
  if (
    lower.includes('nsmlr') ||
    lower.includes('nstl') ||
    lower.includes('swan') ||
    lower === 'tnt00002' ||
    lower === '00000000-0000-0000-0000-000000000001'
  ) {
    return Array.from(new Set([...SWAN_TENANT_ALIASES, raw]));
  }
  if (
    lower.includes('supuja') ||
    lower === 'tnt00001' ||
    lower === '0a37b8e8-1c28-4e19-8891-951fc3f8f8af'
  ) {
    return Array.from(new Set([...SUPUJA_TENANT_ALIASES, raw]));
  }
  if (
    lower.includes('testing') ||
    lower === 'tnt00003' ||
    lower === '922d3e72-6588-457f-a562-4f1bdbf10d98'
  ) {
    return Array.from(new Set([...TESTING_TENANT_ALIASES, raw]));
  }
  return [raw];
}

function sanitizeActionsSummary(raw) {
  const src = (raw && typeof raw === 'object') ? raw : {};
  const count = Number.isFinite(Number(src.action_count))
    ? Math.max(0, Math.floor(Number(src.action_count)))
    : 0;
  return {
    status_changed: Boolean(src.status_changed),
    remark_added: Boolean(src.remark_added),
    field_updated: Boolean(src.field_updated),
    followup_updated: Boolean(src.followup_updated),
    field_visit_assigned: Boolean(src.field_visit_assigned),
    profile_edited: Boolean(src.profile_edited),
    action_count: count
  };
}

function isMissingTableError(err) {
  if (!err) return false;
  const code = String(err.code || '').toUpperCase();
  const msg = String(err.message || '').toLowerCase();
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    msg.includes('lead_work_sessions') && (msg.includes('does not exist') || msg.includes('not found') || msg.includes('schema cache'))
  );
}

function clampNonNegativeInt(val) {
  const n = Number(val);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.floor(n);
}

export async function startLeadWorkSession({
  leadId,
  leadRefId,
  leadName,
  leadCompany,
  userId,
  userName,
  userRole,
  tenantId
}) {
  try {
    const actor = await requireAuthenticatedUser();
    tenantId = resolveScopedTenantId(actor, tenantId);
    userId = actor.user.id;
    userName = actor.roleRow?.emp_name || actor.user.email || userName;
    if (!leadId || !userName) {
      return { success: false, data: null, error: 'Missing leadId or userName' };
    }
    const admin = getAdminClient();
    if (!admin) {
      return { success: false, data: null, error: 'Supabase admin client unavailable' };
    }

    const now = new Date();
    const nowIso = now.toISOString();
    const cleanUserName = String(userName).trim();
    const cleanUserId = userId ? String(userId).trim() : null;
    const cleanTenant = normalizeTenantCode(tenantId);

    // Single fast batch auto-close for any active session left open by this user
    let closeQuery = admin
      .from('lead_work_sessions')
      .update({
        status: 'auto_closed',
        checkout_reason: 'auto_switch_lead',
        check_out_at: nowIso,
        updated_at: nowIso
      })
      .eq('status', 'active');

    if (cleanUserId) {
      closeQuery = closeQuery.or(`user_id.eq.${JSON.stringify(cleanUserId)},user_name.eq.${JSON.stringify(cleanUserName)}`);
    } else {
      closeQuery = closeQuery.eq('user_name', cleanUserName);
    }
    if (cleanTenant && !actor?.isMaster) {
      closeQuery = closeQuery.eq('tenant_id', cleanTenant);
    }

    const { error: closeErr } = await closeQuery;
    if (closeErr) {
      return {
        success: false,
        data: null,
        error: closeErr.message,
        tableMissing: isMissingTableError(closeErr)
      };
    }

    const payload = {
      tenant_id: cleanTenant,
      lead_id: String(leadId),
      lead_ref_id: leadRefId ? String(leadRefId) : null,
      lead_name: leadName ? String(leadName) : null,
      lead_company: leadCompany ? String(leadCompany) : null,
      user_id: cleanUserId,
      user_name: cleanUserName,
      user_role: userRole ? String(userRole) : null,
      session_date_ist: getTodayISTDate(),
      check_in_at: nowIso,
      last_heartbeat_at: nowIso,
      total_seconds: 0,
      active_seconds: 0,
      idle_seconds: 0,
      status: 'active',
      actions_summary: DEFAULT_ACTIONS_SUMMARY,
      created_at: nowIso,
      updated_at: nowIso
    };

    const { data: inserted, error: insertErr } = await admin
      .from('lead_work_sessions')
      .insert([payload])
      .select()
      .single();

    if (insertErr) {
      return {
        success: false,
        data: null,
        error: insertErr.message,
        tableMissing: isMissingTableError(insertErr)
      };
    }

    return { success: true, data: inserted };
  } catch (err) {
    return {
      success: false,
      data: null,
      error: err?.message || 'Failed to start lead work session',
      tableMissing: isMissingTableError(err)
    };
  }
}

export async function heartbeatLeadWorkSession({
  sessionId,
  activeSeconds = 0,
  idleSeconds = 0,
  actionsSummary
}) {
  try {
    const actor = await requireAuthenticatedUser();
    if (!sessionId) {
      return { success: false, data: null, error: 'Missing sessionId' };
    }
    const admin = getAdminClient();
    if (!admin) {
      return { success: false, data: null, error: 'Supabase admin client unavailable' };
    }
    if (!actor.isMaster && !actor.isAdmin) {
      const { data: ownCheck } = await admin
        .from('lead_work_sessions')
        .select('user_id')
        .eq('id', sessionId)
        .maybeSingle();
      if (ownCheck?.user_id && String(ownCheck.user_id) !== String(actor.user.id)) {
        return { success: false, data: null, error: 'Forbidden' };
      }
    }

    const nowIso = new Date().toISOString();
    const cleanActive = clampNonNegativeInt(activeSeconds);
    const cleanIdle = clampNonNegativeInt(idleSeconds);
    const updatePayload = {
      last_heartbeat_at: nowIso,
      active_seconds: cleanActive,
      idle_seconds: cleanIdle,
      total_seconds: cleanActive + cleanIdle,
      updated_at: nowIso
    };
    if (actionsSummary !== undefined) {
      updatePayload.actions_summary = sanitizeActionsSummary(actionsSummary);
    }

    const { data, error } = await admin
      .from('lead_work_sessions')
      .update(updatePayload)
      .eq('id', sessionId)
      .eq('status', 'active')
      .select()
      .maybeSingle();

    if (error) {
      return {
        success: false,
        data: null,
        error: error.message,
        tableMissing: isMissingTableError(error)
      };
    }

    return { success: true, data };
  } catch (err) {
    return {
      success: false,
      data: null,
      error: err?.message || 'Heartbeat update failed',
      tableMissing: isMissingTableError(err)
    };
  }
}

export async function endLeadWorkSession({
  sessionId,
  checkoutReason = 'manual',
  activeSeconds = 0,
  idleSeconds = 0,
  actionsSummary
}) {
  try {
    const actor = await requireAuthenticatedUser();
    if (!sessionId) {
      return { success: false, data: null, error: 'Missing sessionId' };
    }
    const admin = getAdminClient();
    if (!admin) {
      return { success: false, data: null, error: 'Supabase admin client unavailable' };
    }

    const { data: existing, error: fetchErr } = await admin
      .from('lead_work_sessions')
      .select('*')
      .eq('id', sessionId)
      .maybeSingle();
    if (!actor.isMaster && !actor.isAdmin && existing?.user_id && String(existing.user_id) !== String(actor.user.id)) {
      return { success: false, data: null, error: 'Forbidden' };
    }

    if (fetchErr) {
      return {
        success: false,
        data: null,
        error: fetchErr.message,
        tableMissing: isMissingTableError(fetchErr)
      };
    }
    if (!existing) {
      return { success: false, data: null, error: 'Session not found' };
    }
    if (existing.status !== 'active') {
      return { success: true, data: existing };
    }

    const now = new Date();
    const nowIso = now.toISOString();
    const checkInMs = new Date(existing.check_in_at || nowIso).getTime();
    const wallSeconds = Math.max(0, Math.round((now.getTime() - checkInMs) / 1000));

    const cleanActive = clampNonNegativeInt(activeSeconds);
    const cleanIdle = clampNonNegativeInt(idleSeconds);
    const totalSeconds = Math.max(wallSeconds, cleanActive + cleanIdle);
    const safeActive = cleanActive > 0
      ? Math.min(cleanActive, totalSeconds)
      : Math.max(0, totalSeconds - cleanIdle);
    const safeIdle = Math.max(0, Math.min(cleanIdle, totalSeconds - safeActive));

    const nextStatus = checkoutReason === 'manual' ? 'checked_out' : 'auto_closed';
    const updatePayload = {
      check_out_at: nowIso,
      last_heartbeat_at: nowIso,
      total_seconds: totalSeconds,
      active_seconds: safeActive,
      idle_seconds: safeIdle,
      status: nextStatus,
      checkout_reason: checkoutReason || 'manual',
      updated_at: nowIso
    };
    if (actionsSummary !== undefined) {
      updatePayload.actions_summary = sanitizeActionsSummary(actionsSummary);
    }

    const { data: updated, error: updateErr } = await admin
      .from('lead_work_sessions')
      .update(updatePayload)
      .eq('id', sessionId)
      .select()
      .maybeSingle();

    if (updateErr) {
      return {
        success: false,
        data: null,
        error: updateErr.message,
        tableMissing: isMissingTableError(updateErr)
      };
    }

    return { success: true, data: updated };
  } catch (err) {
    return {
      success: false,
      data: null,
      error: err?.message || 'Failed to end lead work session',
      tableMissing: isMissingTableError(err)
    };
  }
}

export async function getLeadWorkSessions({ leadId, tenantId, limit = 50 }) {
  try {
    const actor = await requireAuthenticatedUser();
    tenantId = resolveScopedTenantId(actor, tenantId);
    if (!leadId) {
      return {
        success: true,
        data: [],
        totals: { totalSeconds: 0, totalActiveSeconds: 0, sessionCount: 0 }
      };
    }
    const admin = getAdminClient();
    if (!admin) {
      return {
        success: false,
        data: [],
        totals: { totalSeconds: 0, totalActiveSeconds: 0, sessionCount: 0 },
        error: 'Supabase admin client unavailable'
      };
    }

    let sessionsQuery = admin
      .from('lead_work_sessions')
      .select('*')
      .eq('lead_id', String(leadId));
    if (!actor?.isMaster && tenantId) {
      sessionsQuery = sessionsQuery.eq('tenant_id', normalizeTenantCode(tenantId));
    }
    const { data, error } = await sessionsQuery
      .order('check_in_at', { ascending: false })
      .limit(Math.min(100, Math.max(1, Number(limit) || 50)));
    if (error) {
      return {
        success: false,
        data: [],
        totals: { totalSeconds: 0, totalActiveSeconds: 0, sessionCount: 0 },
        error: error.message,
        tableMissing: isMissingTableError(error)
      };
    }

    const rows = Array.isArray(data) ? data : [];
    let totalSeconds = 0;
    let totalActiveSeconds = 0;
    for (const r of rows) {
      totalSeconds += clampNonNegativeInt(r.total_seconds);
      totalActiveSeconds += clampNonNegativeInt(r.active_seconds);
    }

    return {
      success: true,
      data: rows,
      totals: {
        totalSeconds,
        totalActiveSeconds,
        sessionCount: rows.length
      }
    };
  } catch (err) {
    return {
      success: false,
      data: [],
      totals: { totalSeconds: 0, totalActiveSeconds: 0, sessionCount: 0 },
      error: err?.message || 'Failed to fetch lead work sessions',
      tableMissing: isMissingTableError(err)
    };
  }
}

export async function getLeadWorkSessionSummary({
  tenantId,
  dateFromIST,
  dateToIST,
  userName
}) {
  try {
    const actor = await requireAuthenticatedUser();
    tenantId = resolveScopedTenantId(actor, tenantId);
    const admin = getAdminClient();
    if (!admin) {
      return { success: false, summary: [], sessions: [], error: 'Supabase admin client unavailable' };
    }

    const todayIST = getTodayISTDate();
    const fromDate = dateFromIST || todayIST;
    const toDate = dateToIST || fromDate;

    let query = admin
      .from('lead_work_sessions')
      .select('*')
      .gte('session_date_ist', fromDate)
      .lte('session_date_ist', toDate)
      .order('check_in_at', { ascending: false })
      .limit(1000);

    const tenantValues = resolveTenantFilterValues(tenantId);
    if (tenantValues && tenantValues.length > 0) {
      query = query.in('tenant_id', tenantValues);
    }
    if (userName && String(userName).trim()) {
      query = query.eq('user_name', String(userName).trim());
    }

    const { data, error } = await query;
    if (error) {
      return {
        success: false,
        summary: [],
        sessions: [],
        error: error.message,
        tableMissing: isMissingTableError(error)
      };
    }

    const rows = Array.isArray(data) ? data : [];
    const byUser = new Map();

    for (const r of rows) {
      const key = r.user_name || 'Unknown';
      if (!byUser.has(key)) {
        byUser.set(key, {
          userName: key,
          userRole: r.user_role || '',
          sessionsCount: 0,
          leadIds: new Set(),
          totalSeconds: 0,
          activeSeconds: 0,
          idleSeconds: 0,
          actionsCount: 0,
          activeNowCount: 0
        });
      }
      const bucket = byUser.get(key);
      bucket.sessionsCount += 1;
      if (r.lead_id) bucket.leadIds.add(String(r.lead_id));
      bucket.totalSeconds += clampNonNegativeInt(r.total_seconds);
      bucket.activeSeconds += clampNonNegativeInt(r.active_seconds);
      bucket.idleSeconds += clampNonNegativeInt(r.idle_seconds);
      bucket.actionsCount += clampNonNegativeInt(r.actions_summary?.action_count);
      if (r.status === 'active') bucket.activeNowCount += 1;
    }

    const summary = Array.from(byUser.values())
      .map(item => {
        const uniqueLeadsCount = item.leadIds.size;
        return {
          userName: item.userName,
          userRole: item.userRole,
          sessionsCount: item.sessionsCount,
          uniqueLeadsCount,
          totalSeconds: item.totalSeconds,
          activeSeconds: item.activeSeconds,
          idleSeconds: item.idleSeconds,
          avgSecondsPerLead: uniqueLeadsCount > 0 ? Math.round(item.totalSeconds / uniqueLeadsCount) : 0,
          actionsCount: item.actionsCount,
          activeNowCount: item.activeNowCount
        };
      })
      .sort((a, b) => b.totalSeconds - a.totalSeconds);

    return {
      success: true,
      summary,
      sessions: rows.slice(0, 100),
      dateFromIST: fromDate,
      dateToIST: toDate
    };
  } catch (err) {
    return {
      success: false,
      summary: [],
      sessions: [],
      error: err?.message || 'Failed to load work session summary',
      tableMissing: isMissingTableError(err)
    };
  }
}

export async function getLeadWorkSessionSummariesForLeads({ leadIds = [], tenantId }) {
  try {
    const actor = await requireAuthenticatedUser();
    tenantId = resolveScopedTenantId(actor, tenantId);
    const cleanIds = Array.from(
      new Set((Array.isArray(leadIds) ? leadIds : []).map(id => String(id || '').trim()).filter(Boolean))
    );
    if (cleanIds.length === 0) {
      return { success: true, map: {} };
    }

    const admin = getAdminClient();
    if (!admin) {
      return { success: false, map: {}, error: 'Supabase admin client unavailable' };
    }

    const map = {};
    const CHUNK_SIZE = 200;

    for (let i = 0; i < cleanIds.length; i += CHUNK_SIZE) {
      const chunk = cleanIds.slice(i, i + CHUNK_SIZE);
      let chunkQuery = admin
        .from('lead_work_sessions')
        .select('lead_id, check_in_at, check_out_at, total_seconds, active_seconds, status, checkout_reason')
        .in('lead_id', chunk);
      if (!actor?.isMaster && tenantId) {
        chunkQuery = chunkQuery.eq('tenant_id', normalizeTenantCode(tenantId));
      }
      const { data, error } = await chunkQuery.order('check_in_at', { ascending: false });
      if (error) {
        return {
          success: false,
          map: {},
          error: error.message,
          tableMissing: isMissingTableError(error)
        };
      }

      for (const row of (data || [])) {
        const lid = String(row.lead_id || '').trim();
        if (!lid) continue;
        if (!map[lid]) {
          map[lid] = {
            lastCheckInAt: row.check_in_at || null,
            lastCheckOutAt: row.check_out_at || null,
            lastStatus: row.status || null,
            lastCheckoutReason: row.checkout_reason || null,
            totalSeconds: 0,
            activeSeconds: 0,
            sessionCount: 0,
            hasActiveSession: false
          };
        }
        const entry = map[lid];
        entry.totalSeconds += clampNonNegativeInt(row.total_seconds);
        entry.activeSeconds += clampNonNegativeInt(row.active_seconds);
        entry.sessionCount += 1;
        if (row.status === 'active') {
          entry.hasActiveSession = true;
        }
      }
    }

    return { success: true, map };
  } catch (err) {
    return {
      success: false,
      map: {},
      error: err?.message || 'Failed to load batch work session summaries',
      tableMissing: isMissingTableError(err)
    };
  }
}

export async function getAllLeadWorkSessionSummaries({ tenantId }) {
  try {
    const actor = await requireAuthenticatedUser();
    tenantId = resolveScopedTenantId(actor, tenantId);
    const admin = getAdminClient();
    if (!admin) {
      return { success: false, map: {}, error: 'Supabase admin client unavailable' };
    }

    const tenantValues = resolveTenantFilterValues(tenantId);
    let query = admin
      .from('lead_work_sessions')
      .select('lead_id, check_in_at, check_out_at, total_seconds, active_seconds, status, checkout_reason')
      .order('check_in_at', { ascending: false })
      .limit(5000);

    if (tenantValues && tenantValues.length > 0) {
      query = query.in('tenant_id', tenantValues);
    }

    const { data, error } = await query;
    if (error) {
      return {
        success: false,
        map: {},
        error: error.message,
        tableMissing: isMissingTableError(error)
      };
    }

    const map = {};
    for (const row of (data || [])) {
      const lid = String(row.lead_id || '').trim();
      if (!lid) continue;
      if (!map[lid]) {
        map[lid] = {
          lastCheckInAt: row.check_in_at || null,
          lastCheckOutAt: row.check_out_at || null,
          lastStatus: row.status || null,
          lastCheckoutReason: row.checkout_reason || null,
          totalSeconds: 0,
          activeSeconds: 0,
          sessionCount: 0,
          hasActiveSession: false
        };
      }
      const entry = map[lid];
      entry.totalSeconds += clampNonNegativeInt(row.total_seconds);
      entry.activeSeconds += clampNonNegativeInt(row.active_seconds);
      entry.sessionCount += 1;
      if (row.status === 'active') {
        entry.hasActiveSession = true;
      }
    }

    return { success: true, map };
  } catch (err) {
    return {
      success: false,
      map: {},
      error: err?.message || 'Failed to load all work session summaries',
      tableMissing: isMissingTableError(err)
    };
  }
}

export async function getDeltaLeadWorkSessionSummaries({ tenantId, sinceIso }) {
  const serverNowIso = new Date().toISOString();
  try {
    const actor = await requireAuthenticatedUser();
    tenantId = resolveScopedTenantId(actor, tenantId);
    if (!sinceIso) {
      const fullRes = await getAllLeadWorkSessionSummaries({ tenantId });
      const map = fullRes?.map || {};
      return {
        success: Boolean(fullRes?.success),
        map,
        serverNowIso,
        isFullSync: true,
        deltaCount: Object.keys(map).length,
        error: fullRes?.error
      };
    }

    const admin = getAdminClient();
    if (!admin) {
      return { success: false, map: {}, serverNowIso, isFullSync: false, deltaCount: 0, error: 'Supabase admin client unavailable' };
    }

    const tenantValues = resolveTenantFilterValues(tenantId);
    let deltaQuery = admin
      .from('lead_work_sessions')
      .select('lead_id')
      .gte('updated_at', sinceIso)
      .limit(2000);

    if (tenantValues && tenantValues.length > 0) {
      deltaQuery = deltaQuery.in('tenant_id', tenantValues);
    }

    const { data, error } = await deltaQuery;
    if (error) {
      return {
        success: false,
        map: {},
        serverNowIso,
        isFullSync: false,
        deltaCount: 0,
        error: error.message,
        tableMissing: isMissingTableError(error)
      };
    }

    const changedIds = Array.from(
      new Set((data || []).map(r => String(r?.lead_id || '').trim()).filter(Boolean))
    );
    if (changedIds.length === 0) {
      return { success: true, map: {}, serverNowIso, isFullSync: false, deltaCount: 0 };
    }

    const batchRes = await getLeadWorkSessionSummariesForLeads({ leadIds: changedIds });
    const map = batchRes?.map || {};
    return {
      success: Boolean(batchRes?.success),
      map,
      serverNowIso,
      isFullSync: false,
      deltaCount: Object.keys(map).length,
      error: batchRes?.error
    };
  } catch (err) {
    return {
      success: false,
      map: {},
      serverNowIso,
      isFullSync: false,
      deltaCount: 0,
      error: err?.message || 'Failed to delta-sync work sessions'
    };
  }
}

export async function getDeltaLeadFieldAssignmentSummaries({ tenantId, sinceIso }) {
  const serverNowIso = new Date().toISOString();
  try {
    const actor = await requireAuthenticatedUser();
    tenantId = resolveScopedTenantId(actor, tenantId);
    const admin = getAdminClient();
    if (!admin) {
      return { success: false, map: {}, serverNowIso, isFullSync: !sinceIso, deltaCount: 0, error: 'Supabase admin client unavailable' };
    }

    let tasksQuery = admin
      .from('field_tasks')
      .select('lead_id')
      .not('lead_id', 'is', null)
      .limit(5000);

    let subsQuery = admin
      .from('field_form_submissions')
      .select('lead_id')
      .not('lead_id', 'is', null)
      .limit(5000);

    if (sinceIso) {
      tasksQuery = tasksQuery.or(`updated_at.gte.${sinceIso},created_at.gte.${sinceIso}`);
      subsQuery = subsQuery.gte('created_at', sinceIso);
    }

    const [tasksRes, subsRes] = await Promise.all([tasksQuery, subsQuery]);
    if (tasksRes.error && subsRes.error) {
      return {
        success: false,
        map: {},
        serverNowIso,
        isFullSync: !sinceIso,
        deltaCount: 0,
        error: tasksRes.error.message || subsRes.error.message
      };
    }

    const changedLeadIds = Array.from(
      new Set([
        ...(tasksRes.data || []).map(r => String(r?.lead_id || '').trim()).filter(Boolean),
        ...(subsRes.data || []).map(r => String(r?.lead_id || '').trim()).filter(Boolean)
      ])
    );

    if (changedLeadIds.length === 0) {
      return { success: true, map: {}, serverNowIso, isFullSync: !sinceIso, deltaCount: 0 };
    }

    const summaries = await getLeadFieldAssignmentSummaries(changedLeadIds);
    const map = (summaries && typeof summaries === 'object') ? summaries : {};
    return {
      success: true,
      map,
      serverNowIso,
      isFullSync: !sinceIso,
      deltaCount: Object.keys(map).length
    };
  } catch (err) {
    return {
      success: false,
      map: {},
      serverNowIso,
      isFullSync: !sinceIso,
      deltaCount: 0,
      error: err?.message || 'Failed to delta-sync field assignments'
    };
  }
}
