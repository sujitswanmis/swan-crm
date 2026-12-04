'use server';

import { createClient as createSupabaseClient } from '@supabase/supabase-js';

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
      closeQuery = closeQuery.or(`user_id.eq.${cleanUserId},user_name.eq.${cleanUserName}`);
    } else {
      closeQuery = closeQuery.eq('user_name', cleanUserName);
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
    if (!sessionId) {
      return { success: false, data: null, error: 'Missing sessionId' };
    }
    const admin = getAdminClient();
    if (!admin) {
      return { success: false, data: null, error: 'Supabase admin client unavailable' };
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

    let query = admin
      .from('lead_work_sessions')
      .select('*')
      .eq('lead_id', String(leadId))
      .order('check_in_at', { ascending: false })
      .limit(Math.min(100, Math.max(1, Number(limit) || 50)));

    if (tenantId) {
      query = query.eq('tenant_id', normalizeTenantCode(tenantId));
    }

    const { data, error } = await query;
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

    if (tenantId) {
      query = query.eq('tenant_id', normalizeTenantCode(tenantId));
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
    const cleanTenant = tenantId ? normalizeTenantCode(tenantId) : null;

    for (let i = 0; i < cleanIds.length; i += CHUNK_SIZE) {
      const chunk = cleanIds.slice(i, i + CHUNK_SIZE);
      let query = admin
        .from('lead_work_sessions')
        .select('lead_id, check_in_at, check_out_at, total_seconds, active_seconds, status, checkout_reason')
        .in('lead_id', chunk)
        .order('check_in_at', { ascending: false });

      if (cleanTenant) {
        query = query.eq('tenant_id', cleanTenant);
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
