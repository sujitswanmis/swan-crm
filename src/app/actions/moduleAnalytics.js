'use server';

import { createHash } from 'node:crypto';
import { getAdminClient } from '@/utils/supabase/adminClient';
import { requireAuthenticatedUser } from '@/lib/serverAuthGuard';
import { COMPLAINT_DATE_PRESETS, getComplaintDateRange, getComplaintISTDay } from '@/utils/complaintFilters';

const PRESETS = new Set(COMPLAINT_DATE_PRESETS.map(([id]) => id));
const UUID_RE = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;
const DAY_MS = 86_400_000;
const MAX_DENSE_DAYS = 90;
const IST_FMT = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' });

const KNOWN_TENANTS = [
  { id: '0a37b8e8-1c28-4e19-8891-951fc3f8f8af', code: 'TNT00001', aliases: ['supuja', 'tnt00001'] },
  { id: '00000000-0000-0000-0000-000000000001', code: 'TNT00002', aliases: ['nsmlr', 'swan', 'nstl', 'nstlp', 'nsg', 'tnt00002'] },
  { id: '922d3e72-6588-457f-a562-4f1bdbf10d98', code: 'TNT00003', aliases: ['testing', 'tnt00003'] },
];

const SUPPORTED_PAGES = new Set([
  'call-center-analytics',
  'ai-voice-analytics',
  'field-force-analytics',
  'task-planner-analytics',
  'sales-targets-analytics',
  'finance-gst-analytics',
  'payroll-analytics',
  'compliance-assets-analytics',
  'messaging-analytics',
]);

function toISTDay(val) {
  if (!val) return '';
  if (typeof val === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(val.trim())) return val.trim();
  const d = getComplaintISTDay(val);
  return d || '';
}

function addCount(map, rawLabel, amount = 1) {
  const label = String(rawLabel || 'Unspecified').trim() || 'Unspecified';
  map.set(label, (map.get(label) || 0) + amount);
}

function toBreakdown(title, map, format = 'count', limit = 10) {
  const rows = [...map.entries()]
    .map(([label, count]) => ({ label, count: format === 'currency' ? Math.round(count * 100) / 100 : count }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
  return { title, format, rows: rows.slice(0, limit) };
}

function createTrendAccumulator(range) {
  const map = new Map();
  if (range.startDate && range.endDate) {
    const startMs = Date.parse(`${range.startDate}T00:00:00+05:30`);
    const endMs = Date.parse(`${range.endDate}T00:00:00+05:30`);
    if (Number.isFinite(startMs) && Number.isFinite(endMs) && (endMs - startMs) / DAY_MS < MAX_DENSE_DAYS) {
      for (let t = startMs; t <= endMs; t += DAY_MS) {
        const day = IST_FMT.format(new Date(t));
        map.set(day, { day, value: 0, secondary: 0 });
      }
    }
  }
  return {
    add(dayOrTs, v = 1, s = 0) {
      const day = toISTDay(dayOrTs);
      if (!day) return;
      const pt = map.get(day) || { day, value: 0, secondary: 0 };
      pt.value += v;
      pt.secondary += s;
      map.set(day, pt);
    },
    list() {
      return [...map.values()].sort((a, b) => a.day.localeCompare(b.day));
    },
  };
}

function formatHumanLabel(str) {
  return String(str || '')
    .trim()
    .replace(/_/g, ' ')
    .replace(/\b\w/g, c => c.toUpperCase()) || 'Unspecified';
}

async function resolveTenantId(db, { tenantId, userCompany, branch }) {
  if (branch && String(branch).trim().toLowerCase() !== 'all') {
    const b = String(branch).trim().toLowerCase();
    const hit = KNOWN_TENANTS.find(t => t.id === b || t.code.toLowerCase() === b || t.aliases.some(a => b.includes(a)));
    if (hit) return hit.id;
    if (UUID_RE.test(b)) return b;
  }
  if (tenantId && UUID_RE.test(String(tenantId).trim())) {
    return String(tenantId).trim();
  }
  const c = String(userCompany || '').trim().toLowerCase();
  if (c) {
    const hit = KNOWN_TENANTS.find(t => t.aliases.some(a => c.includes(a)));
    if (hit) return hit.id;
    try {
      const { data } = await db.from('tenants').select('id').ilike('name', `%${c}%`).limit(1).maybeSingle();
      if (data?.id) return data.id;
    } catch {}
  }
  return '00000000-0000-0000-0000-000000000001';
}

function inRange(dateVal, range) {
  if (!range.startDate || !range.endDate) return true;
  const d = toISTDay(dateVal);
  return Boolean(d && d >= range.startDate && d <= range.endDate);
}

const DEFAULT_TENANT_ID = '00000000-0000-0000-0000-000000000001';

const applyAiTenantFilter = (query, tid) => (
  tid === DEFAULT_TENANT_ID
    ? query.or(`tenant_id.eq.${tid},tenant_id.is.null`)
    : query.eq('tenant_id', tid)
);

const applyFieldForceTenantFilter = (query, tid) => (
  tid === DEFAULT_TENANT_ID
    ? query.or(`tenant_id.eq.${tid},and(tenant_id.is.null,company.ilike.%swan%),and(tenant_id.is.null,company.ilike.%nsmlr%),and(tenant_id.is.null,company.ilike.%nstl%),and(tenant_id.is.null,company.ilike.%tnt00002%)`)
    : query.eq('tenant_id', tid)
);

async function computeModuleWatermark(db, page, tid, range, todayIST) {
  try {
    const hash = createHash('sha256');
    const bucket5m = Math.floor(Date.now() / 300_000);
    hash.update(`mv2|${page}|${tid}|${range.startDate || ''}|${range.endDate || ''}|${todayIST}|b:${bucket5m}`);

    const countOnly = (table, filterFn) => {
      let q = db.from(table).select('id', { count: 'exact', head: true });
      if (filterFn) q = filterFn(q);
      return q;
    };
    const latestCol = (table, col, filterFn) => {
      let q = db.from(table).select(col);
      if (filterFn) q = filterFn(q);
      return q.order(col, { ascending: false, nullsFirst: false }).limit(1);
    };

    if (page === 'call-center-analytics') {
      const { data: roleRows } = await db.from('user_roles').select('user_id').eq('tenant_id', tid).limit(2000);
      const uids = (roleRows || []).map(r => r.user_id).filter(Boolean);
      if (!uids.length) {
        hash.update('|0');
        return hash.digest('hex');
      }
      const { data: agents } = await db.from('call_agents').select('id').in('user_id', uids).limit(1000);
      const aids = (agents || []).map(a => a.id).filter(Boolean);
      if (!aids.length) {
        hash.update(`|r:${uids.length}|a:0`);
        return hash.digest('hex');
      }
      const [cRes, lRes] = await Promise.all([
        countOnly('call_sessions', q => q.in('agent_id', aids)),
        latestCol('call_sessions', 'created_at', q => q.in('agent_id', aids)),
      ]);
      if (cRes.error || lRes.error) return null;
      hash.update(`|a:${aids.length}|c:${cRes.count ?? 0}|l:${lRes.data?.[0]?.created_at || ''}`);
      return hash.digest('hex');
    }

    if (page === 'ai-voice-analytics') {
      const [cRes, lRes, campRes] = await Promise.all([
        countOnly('ai_call_logs', q => applyAiTenantFilter(q, tid)),
        latestCol('ai_call_logs', 'created_at', q => applyAiTenantFilter(q, tid)),
        countOnly('ai_campaigns', q => applyAiTenantFilter(q, tid)),
      ]);
      if (cRes.error || lRes.error || campRes.error) return null;
      hash.update(`|c:${cRes.count ?? 0}|l:${lRes.data?.[0]?.created_at || ''}|camp:${campRes.count ?? 0}`);
      return hash.digest('hex');
    }

    if (page === 'field-force-analytics') {
      const [cRes, lRes] = await Promise.all([
        countOnly('field_tasks', q => applyFieldForceTenantFilter(q, tid)),
        latestCol('field_tasks', 'updated_at', q => applyFieldForceTenantFilter(q, tid)),
      ]);
      if (cRes.error || lRes.error) return null;
      hash.update(`|c:${cRes.count ?? 0}|u:${lRes.data?.[0]?.updated_at || ''}`);
      return hash.digest('hex');
    }

    if (page === 'task-planner-analytics') {
      const [cRes, lRes] = await Promise.all([
        countOnly('task_planner_items', q => q.eq('tenant_id', tid)),
        latestCol('task_planner_items', 'updated_at', q => q.eq('tenant_id', tid)),
      ]);
      if (cRes.error || lRes.error) return null;
      hash.update(`|c:${cRes.count ?? 0}|u:${lRes.data?.[0]?.updated_at || ''}`);
      return hash.digest('hex');
    }

    if (page === 'sales-targets-analytics') {
      const [locRes, assignRes, tgtRes, lRes] = await Promise.all([
        countOnly('sales_target_locations', q => q.eq('tenant_id', tid)),
        countOnly('sales_target_location_assignments', q => q.eq('tenant_id', tid)),
        countOnly('salesperson_area_targets', q => q.eq('tenant_id', tid)),
        latestCol('salesperson_area_targets', 'updated_at', q => q.eq('tenant_id', tid)),
      ]);
      if (locRes.error || assignRes.error || tgtRes.error || lRes.error) return null;
      hash.update(`|l:${locRes.count ?? 0}|a:${assignRes.count ?? 0}|t:${tgtRes.count ?? 0}|u:${lRes.data?.[0]?.updated_at || ''}`);
      return hash.digest('hex');
    }

    if (page === 'finance-gst-analytics') {
      const [dRes, duRes, pRes, plRes] = await Promise.all([
        countOnly('fin_documents', q => q.eq('tenant_id', tid)),
        latestCol('fin_documents', 'updated_at', q => q.eq('tenant_id', tid)),
        countOnly('fin_payments', q => q.eq('tenant_id', tid)),
        latestCol('fin_payments', 'created_at', q => q.eq('tenant_id', tid)),
      ]);
      if (dRes.error || duRes.error || pRes.error || plRes.error) return null;
      hash.update(`|d:${dRes.count ?? 0}|du:${duRes.data?.[0]?.updated_at || ''}|p:${pRes.count ?? 0}|pl:${plRes.data?.[0]?.created_at || ''}`);
      return hash.digest('hex');
    }

    if (page === 'payroll-analytics') {
      const [rRes, ruRes, pRes, aRes] = await Promise.all([
        countOnly('payroll_runs', q => q.eq('tenant_id', tid)),
        latestCol('payroll_runs', 'updated_at', q => q.eq('tenant_id', tid)),
        countOnly('payroll_employee_profiles', q => q.eq('tenant_id', tid)),
        countOnly('payroll_advances_loans', q => q.eq('tenant_id', tid)),
      ]);
      if (rRes.error || ruRes.error || pRes.error || aRes.error) return null;
      hash.update(`|r:${rRes.count ?? 0}|ru:${ruRes.data?.[0]?.updated_at || ''}|p:${pRes.count ?? 0}|a:${aRes.count ?? 0}`);
      return hash.digest('hex');
    }

    if (page === 'compliance-assets-analytics') {
      const [cRes, cuRes, aRes, auRes] = await Promise.all([
        countOnly('compliance_items', q => q.eq('tenant_id', tid).eq('is_archived', false)),
        latestCol('compliance_items', 'updated_at', q => q.eq('tenant_id', tid)),
        countOnly('company_assets', q => q.eq('tenant_id', tid).eq('is_archived', false)),
        latestCol('company_assets', 'updated_at', q => q.eq('tenant_id', tid)),
      ]);
      if (cRes.error || cuRes.error || aRes.error || auRes.error) return null;
      hash.update(`|c:${cRes.count ?? 0}|cu:${cuRes.data?.[0]?.updated_at || ''}|a:${aRes.count ?? 0}|au:${auRes.data?.[0]?.updated_at || ''}`);
      return hash.digest('hex');
    }

    if (page === 'messaging-analytics') {
      const [waCountRes, waLastRes, emRes] = await Promise.all([
        db.from('whatsapp_message_logs')
          .select('id, lead:leads!inner(tenant_id)', { count: 'exact', head: true })
          .eq('lead.tenant_id', tid)
          .not('status', 'ilike', '[CAMPAIGN_SUMMARY]%'),
        db.from('whatsapp_message_logs')
          .select('created_at, lead:leads!inner(tenant_id)')
          .eq('lead.tenant_id', tid)
          .not('status', 'ilike', '[CAMPAIGN_SUMMARY]%')
          .order('created_at', { ascending: false, nullsFirst: false })
          .limit(1),
        db.from('system_settings')
          .select('updated_at')
          .ilike('key', 'messaging_email_campaigns%')
          .order('updated_at', { ascending: false, nullsFirst: false })
          .limit(1),
      ]);
      if (waCountRes.error || waLastRes.error || emRes.error) return null;
      hash.update(`|w:${waCountRes.count ?? 0}|wl:${waLastRes.data?.[0]?.created_at || ''}|e:${emRes.data?.[0]?.updated_at || ''}`);
      return hash.digest('hex');
    }

    return null;
  } catch {
    return null;
  }
}

export async function getModuleAnalytics({
  page,
  tenantId = null,
  userCompany = '',
  branch = 'All',
  preset = 'this_month',
  startDate = '',
  endDate = '',
  ifNoneMatch = null,
} = {}) {
  await requireAuthenticatedUser();

  if (ifNoneMatch !== null && (typeof ifNoneMatch !== 'string' || ifNoneMatch.length > 128)) {
    return { success: false, error: 'Invalid cache watermark.' };
  }
  if (!SUPPORTED_PAGES.has(page)) {
    return { success: false, error: 'Unsupported analytics module page.' };
  }

  const safePreset = PRESETS.has(preset) ? preset : 'this_month';
  const now = new Date();
  const todayIST = IST_FMT.format(now);
  const range = getComplaintDateRange(safePreset, startDate, endDate, now);
  if (range.error) return { success: false, error: range.error };

  const rangeStartIso = range.startDate ? `${range.startDate}T00:00:00+05:30` : null;
  const rangeEndIso = range.endDate ? `${range.endDate}T23:59:59.999+05:30` : null;

  try {
    const db = getAdminClient();
    const tid = await resolveTenantId(db, { tenantId, userCompany, branch });
    const trend = createTrendAccumulator(range);
    const nowMs = now.getTime();
    const syncedAt = now.toISOString();

    let watermark = null;
    let watermarkPromise = null;
    if (ifNoneMatch) {
      watermark = await computeModuleWatermark(db, page, tid, range, todayIST);
      if (watermark && watermark === ifNoneMatch) {
        return { success: true, unchanged: true, watermark, syncedAt };
      }
    } else {
      watermarkPromise = computeModuleWatermark(db, page, tid, range, todayIST);
    }

    const result = await (async () => {

    // ------------------------------------------------------------------
    // 1. CALL CENTER & TELECALLING
    // ------------------------------------------------------------------
    if (page === 'call-center-analytics') {
      const { data: roleRows } = await db
        .from('user_roles')
        .select('user_id, emp_name, email')
        .eq('tenant_id', tid)
        .limit(2000);
      const userMap = new Map((roleRows || []).map(r => [r.user_id, r.emp_name || r.email || 'Agent']));
      const tenantUserIds = [...userMap.keys()].filter(Boolean);

      let agents = [];
      if (tenantUserIds.length) {
        const { data } = await db
          .from('call_agents')
          .select('id, user_id, display_name, plivo_username')
          .in('user_id', tenantUserIds)
          .limit(1000);
        agents = data || [];
      }
      const agentMap = new Map(agents.map(a => [a.id, a.display_name || userMap.get(a.user_id) || a.plivo_username || 'Agent']));
      const agentIds = [...agentMap.keys()];

      let sessions = [];
      let exactTotalCount = null;
      let exactAnsweredCount = null;
      if (agentIds.length) {
        let q = db.from('call_sessions').select('id, agent_id, customer_number, call_direction, status, talk_duration_sec, ringing_duration_sec, created_at').in('agent_id', agentIds);
        let tQ = db.from('call_sessions').select('id', { count: 'exact', head: true }).in('agent_id', agentIds);
        let aQ = db.from('call_sessions').select('id', { count: 'exact', head: true }).in('agent_id', agentIds)
          .or('talk_duration_sec.gt.0,status.ilike.%completed%,status.ilike.%answered%,status.ilike.%in-progress%,status.ilike.%connected%');
        if (rangeStartIso) {
          q = q.gte('created_at', rangeStartIso);
          tQ = tQ.gte('created_at', rangeStartIso);
          aQ = aQ.gte('created_at', rangeStartIso);
        }
        if (rangeEndIso) {
          q = q.lte('created_at', rangeEndIso);
          tQ = tQ.lte('created_at', rangeEndIso);
          aQ = aQ.lte('created_at', rangeEndIso);
        }
        const [dataRes, totalRes, ansRes] = await Promise.all([
          q.order('created_at', { ascending: false }).limit(3000),
          tQ,
          aQ,
        ]);
        sessions = dataRes.data || [];
        if (typeof totalRes?.count === 'number') exactTotalCount = totalRes.count;
        if (typeof ansRes?.count === 'number') exactAnsweredCount = ansRes.count;
      }

      let sampleAnswered = 0, sampleMissed = 0, totalSec = 0;
      const byStatus = new Map();
      const byDir = new Map();
      const byAgent = new Map();

      for (const s of sessions) {
        const st = String(s.status || 'unknown').toLowerCase();
        const dur = Number(s.talk_duration_sec) || 0;
        totalSec += dur;
        const isAns = dur > 0 || ['completed', 'answered', 'in-progress', 'connected'].some(k => st.includes(k));
        if (isAns) sampleAnswered++;
        else if (!['ringing', 'initiated', 'dialing', 'queued'].some(k => st.includes(k))) sampleMissed++;

        trend.add(s.created_at, 1, isAns ? 1 : 0);
        addCount(byStatus, formatHumanLabel(st));
        addCount(byDir, formatHumanLabel(s.call_direction || 'outbound'));
        addCount(byAgent, agentMap.get(s.agent_id) || 'Unknown Agent');
      }

      const isSampled = exactTotalCount !== null && exactTotalCount > sessions.length;
      const total = isSampled ? exactTotalCount : sessions.length;
      const answered = (isSampled && exactAnsweredCount !== null) ? exactAnsweredCount : sampleAnswered;
      const missed = (isSampled && exactAnsweredCount !== null) ? Math.max(0, total - answered) : sampleMissed;
      const answerRate = total ? Math.round((answered / total) * 100) : 0;
      return {
        success: true,
        page,
        range,
        syncedAt,
        chart: { title: 'Daily calling volume', primary: 'Total calls', secondary: 'Answered' },
        kpis: [
          { key: 'total', label: 'Total Calls', value: total, format: 'count', tone: 'info', ...(isSampled ? { subtext: 'Exact DB total' } : {}) },
          { key: 'answered', label: 'Answered', value: answered, format: 'count', tone: 'success' },
          { key: 'missed', label: 'Missed / Failed', value: missed, format: 'count', tone: 'danger' },
          { key: 'rate', label: 'Answer Rate', value: answerRate, format: 'percent', tone: 'violet' },
          { key: 'talk', label: 'Talk Time', value: Math.round(totalSec / 60), format: 'minutes', tone: 'warning', ...(isSampled ? { subtext: 'Latest 3,000 calls' } : {}) },
        ],
        trend: trend.list(),
        breakdowns: [
          toBreakdown('Calls by status', byStatus),
          toBreakdown('Calls by direction', byDir),
          toBreakdown('Top agents', byAgent),
        ],
        columns: [
          { key: 'time', label: 'Call Time (IST)', type: 'date' },
          { key: 'agent', label: 'Agent' },
          { key: 'customer', label: 'Customer #' },
          { key: 'direction', label: 'Direction', type: 'badge' },
          { key: 'duration', label: 'Duration (s)', align: 'right', type: 'number' },
          { key: 'status', label: 'Status', type: 'badge' },
        ],
        records: sessions.slice(0, 1000).map(s => ({
          id: s.id,
          time: s.created_at,
          agent: agentMap.get(s.agent_id) || '—',
          customer: s.customer_number || '—',
          direction: formatHumanLabel(s.call_direction || 'outbound'),
          duration: Number(s.talk_duration_sec) || 0,
          status: formatHumanLabel(s.status || 'unknown'),
        })),
      };
    }

    // ------------------------------------------------------------------
    // 2. AI VOICE CALL CENTER
    // ------------------------------------------------------------------
    if (page === 'ai-voice-analytics') {
      let logQ = applyAiTenantFilter(db.from('ai_call_logs').select('*'), tid);
      if (rangeStartIso) logQ = logQ.gte('created_at', rangeStartIso);
      if (rangeEndIso) logQ = logQ.lte('created_at', rangeEndIso);

      const [logRes, campRes] = await Promise.all([
        logQ.order('created_at', { ascending: false }).limit(2000),
        applyAiTenantFilter(db.from('ai_campaigns').select('id, campaign_name, status, created_at'), tid).limit(500),
      ]);

      const logs = logRes.data || [];
      const campaigns = campRes.data || [];
      const campNameMap = new Map(campaigns.map(c => [c.id, c.campaign_name || 'AI Campaign']));
      const activeCamps = campaigns.filter(c => ['active', 'running', 'in_progress'].includes(String(c.status || '').toLowerCase())).length;

      let completed = 0, failed = 0, totalSec = 0;
      const byStatus = new Map();
      const byCampStatus = new Map();

      for (const l of logs) {
        const st = String(l.call_status || l.status || 'unknown').toLowerCase();
        const dur = Number(l.duration_seconds ?? l.duration ?? 0) || 0;
        totalSec += dur;
        const ok = ['completed', 'answered', 'success', 'connected'].some(k => st.includes(k));
        if (ok) completed++;
        else if (['fail', 'miss', 'no_answer', 'no-answer', 'busy'].some(k => st.includes(k))) failed++;

        trend.add(l.created_at, 1, ok ? 1 : 0);
        addCount(byStatus, formatHumanLabel(st));
      }
      for (const c of campaigns) addCount(byCampStatus, formatHumanLabel(c.status || 'draft'));

      const avgMins = logs.length ? Math.round((totalSec / logs.length / 60) * 10) / 10 : 0;
      return {
        success: true,
        page,
        range,
        syncedAt,
        chart: { title: 'Daily AI call logs', primary: 'Total AI calls', secondary: 'Completed' },
        kpis: [
          { key: 'total', label: 'AI Calls', value: logs.length, format: 'count', tone: 'info' },
          { key: 'completed', label: 'Completed', value: completed, format: 'count', tone: 'success' },
          { key: 'failed', label: 'Failed / Missed', value: failed, format: 'count', tone: 'danger' },
          { key: 'campaigns', label: 'Active Campaigns', value: activeCamps, format: 'count', tone: 'violet', subtext: `${campaigns.length} total` },
          { key: 'avg', label: 'Avg Duration', value: avgMins, format: 'minutes', tone: 'warning' },
        ],
        trend: trend.list(),
        breakdowns: [
          toBreakdown('Calls by status', byStatus),
          toBreakdown('Campaigns by status', byCampStatus),
        ],
        columns: [
          { key: 'time', label: 'Time (IST)', type: 'date' },
          { key: 'phone', label: 'Phone / Contact' },
          { key: 'agent', label: 'AI Agent / Camp' },
          { key: 'duration', label: 'Duration (s)', align: 'right', type: 'number' },
          { key: 'status', label: 'Status', type: 'badge' },
          { key: 'summary', label: 'Summary' },
        ],
        records: logs.slice(0, 1000).map(l => ({
          id: l.id,
          time: l.created_at,
          phone: l.receiver_number || l.caller_number || l.phone_number || l.customer_number || '—',
          agent: campNameMap.get(l.campaign_id) || l.agent_name || l.campaign_name || (l.call_direction ? formatHumanLabel(l.call_direction) : 'AI Voice'),
          duration: Number(l.duration_seconds ?? l.duration ?? 0) || 0,
          status: formatHumanLabel(l.call_status || l.status || 'unknown'),
          summary: String(l.ai_summary || l.summary || '—').slice(0, 90),
        })),
      };
    }

    // ------------------------------------------------------------------
    // 3. FIELD FORCE & VISITS
    // ------------------------------------------------------------------
    if (page === 'field-force-analytics') {
      const { data } = await applyFieldForceTenantFilter(
        db
          .from('field_tasks')
          .select('id, task_code, task_type, status, priority, party_name, scheduled_start_time, created_at'),
        tid
      )
        .order('created_at', { ascending: false })
        .limit(3000);
      const rows = (data || []).filter(r => inRange(r.scheduled_start_time || r.created_at, range));

      let active = 0, completed = 0, overdue = 0;
      const byStatus = new Map();
      const byType = new Map();
      const byPriority = new Map();

      for (const t of rows) {
        const st = String(t.status || 'SCHEDULED').toUpperCase();
        const isAct = ['SCHEDULED', 'PENDING', 'IN_PROGRESS', 'IN_TRANSIT'].includes(st);
        const isDone = st === 'COMPLETED';
        if (isAct) {
          active++;
          if (t.scheduled_start_time && Date.parse(t.scheduled_start_time) < nowMs) overdue++;
        }
        if (isDone) completed++;
        trend.add(t.scheduled_start_time || t.created_at, 1, isDone ? 1 : 0);
        addCount(byStatus, formatHumanLabel(st));
        addCount(byType, t.task_type || 'General Visit');
        addCount(byPriority, formatHumanLabel(t.priority || 'MEDIUM'));
      }

      const compRate = rows.length ? Math.round((completed / rows.length) * 100) : 0;
      return {
        success: true,
        page,
        range,
        syncedAt,
        chart: { title: 'Daily field visits & tasks', primary: 'Total tasks', secondary: 'Completed' },
        kpis: [
          { key: 'total', label: 'Total Visits', value: rows.length, format: 'count', tone: 'info' },
          { key: 'active', label: 'Active / Scheduled', value: active, format: 'count', tone: 'violet' },
          { key: 'completed', label: 'Completed', value: completed, format: 'count', tone: 'success' },
          { key: 'overdue', label: 'Overdue', value: overdue, format: 'count', tone: 'danger' },
          { key: 'rate', label: 'Completion Rate', value: compRate, format: 'percent', tone: 'warning' },
        ],
        trend: trend.list(),
        breakdowns: [
          toBreakdown('Tasks by status', byStatus),
          toBreakdown('Tasks by type', byType),
          toBreakdown('Tasks by priority', byPriority),
        ],
        columns: [
          { key: 'code', label: 'Code' },
          { key: 'party', label: 'Party / Site' },
          { key: 'type', label: 'Visit Type' },
          { key: 'priority', label: 'Priority', type: 'badge' },
          { key: 'scheduled', label: 'Scheduled (IST)', type: 'date' },
          { key: 'status', label: 'Status', type: 'badge' },
        ],
        records: rows.slice(0, 1000).map(t => ({
          id: t.id,
          code: t.task_code || '—',
          party: t.party_name || 'Field Task',
          type: t.task_type || 'General',
          priority: formatHumanLabel(t.priority || 'MEDIUM'),
          scheduled: t.scheduled_start_time || t.created_at,
          status: formatHumanLabel(t.status || 'SCHEDULED'),
        })),
      };
    }

    // ------------------------------------------------------------------
    // 4. TASK PLANNER
    // ------------------------------------------------------------------
    if (page === 'task-planner-analytics') {
      const { data } = await db
        .from('task_planner_items')
        .select('id, title, status, priority, source_type, department, employee_name, planned_date, carry_forward_count, created_at')
        .eq('tenant_id', tid)
        .order('planned_date', { ascending: false })
        .limit(3000);
      const rows = (data || []).filter(r => {
        if (String(r.status || '').toUpperCase() === 'CANCELLED') return false;
        return inRange(r.planned_date || r.created_at, range);
      });

      let open = 0, completed = 0, carried = 0;
      const byStatus = new Map();
      const byPriority = new Map();
      const bySource = new Map();

      for (const r of rows) {
        const st = String(r.status || 'PLANNED').toUpperCase();
        const isDone = st === 'COMPLETED' || st === 'DONE';
        if (isDone) completed++;
        else open++;
        if (st === 'CARRIED_FORWARD' || (Number(r.carry_forward_count) || 0) > 0) carried++;
        trend.add(r.planned_date || r.created_at, 1, isDone ? 1 : 0);
        addCount(byStatus, formatHumanLabel(st));
        addCount(byPriority, formatHumanLabel(r.priority || 'MEDIUM'));
        addCount(bySource, formatHumanLabel(r.source_type || 'STANDALONE'));
      }

      const rate = rows.length ? Math.round((completed / rows.length) * 100) : 0;
      return {
        success: true,
        page,
        range,
        syncedAt,
        chart: { title: 'Daily planned tasks', primary: 'Planned', secondary: 'Completed' },
        kpis: [
          { key: 'total', label: 'Total Tasks', value: rows.length, format: 'count', tone: 'info' },
          { key: 'open', label: 'Open / Planned', value: open, format: 'count', tone: 'violet' },
          { key: 'completed', label: 'Completed', value: completed, format: 'count', tone: 'success' },
          { key: 'carried', label: 'Carried Forward', value: carried, format: 'count', tone: 'warning' },
          { key: 'rate', label: 'Completion Rate', value: rate, format: 'percent', tone: 'success' },
        ],
        trend: trend.list(),
        breakdowns: [
          toBreakdown('By status', byStatus),
          toBreakdown('By priority', byPriority),
          toBreakdown('By source type', bySource),
        ],
        columns: [
          { key: 'date', label: 'Planned Date' },
          { key: 'title', label: 'Task Title' },
          { key: 'owner', label: 'Employee' },
          { key: 'source', label: 'Source' },
          { key: 'priority', label: 'Priority', type: 'badge' },
          { key: 'carry', label: 'Carry Fwd', align: 'center', type: 'number' },
          { key: 'status', label: 'Status', type: 'badge' },
        ],
        records: rows.slice(0, 1000).map(r => ({
          id: r.id,
          date: r.planned_date || toISTDay(r.created_at) || '—',
          title: r.title || 'Untitled Task',
          owner: r.employee_name || '—',
          source: formatHumanLabel(r.source_type || 'STANDALONE'),
          priority: formatHumanLabel(r.priority || 'MEDIUM'),
          carry: Number(r.carry_forward_count) || 0,
          status: formatHumanLabel(r.status || 'PLANNED'),
        })),
      };
    }

    // ------------------------------------------------------------------
    // 5. SALES TARGETS & LOCATIONS
    // ------------------------------------------------------------------
    if (page === 'sales-targets-analytics') {
      const [locRes, assignRes, tgtRes] = await Promise.all([
        db.from('sales_target_locations').select('id, location_name, state_name, district_name, status, created_at').eq('tenant_id', tid).limit(3000),
        db.from('sales_target_location_assignments').select('id').eq('tenant_id', tid).limit(3000),
        db.from('salesperson_area_targets').select('*').eq('tenant_id', tid).order('created_at', { ascending: false }).limit(2000),
      ]);

      const locs = locRes.data || [];
      const activeLocs = locs.filter(l => String(l.status || 'ACTIVE').toUpperCase() === 'ACTIVE');
      const assigns = assignRes.data || [];
      const targets = (tgtRes.data || []).filter(t => inRange(t.created_at, range));

      let targetSalesAmt = 0, targetLeadsTotal = 0, targetOrdersTotal = 0, targetPartiesTotal = 0;
      const byState = new Map();
      const byPeriod = new Map();

      for (const l of locs) addCount(byState, l.state_name || 'Unspecified');
      for (const t of targets) {
        targetSalesAmt += Number(t.target_sales_amount ?? t.target_revenue ?? 0) || 0;
        targetLeadsTotal += Number(t.target_leads ?? 0) || 0;
        targetOrdersTotal += Number(t.target_orders ?? 0) || 0;
        targetPartiesTotal += Number(t.target_new_parties ?? 0) || 0;
        addCount(byPeriod, formatHumanLabel(t.period_type || 'MONTH'));
        trend.add(t.created_at, 1, 0);
      }

      return {
        success: true,
        page,
        range,
        syncedAt,
        chart: { title: 'Target records created', primary: 'Targets' },
        kpis: [
          { key: 'locs', label: 'Target Locations', value: activeLocs.length, format: 'count', tone: 'info', subtext: `${locs.length} total` },
          { key: 'assigns', label: 'Area Assignments', value: assigns.length, format: 'count', tone: 'violet' },
          { key: 'target', label: 'Target Sales', value: targetSalesAmt, format: 'currency', tone: 'warning' },
          { key: 'leads', label: 'Target Leads', value: targetLeadsTotal, format: 'count', tone: 'info' },
          { key: 'orders', label: 'Target Orders', value: targetOrdersTotal, format: 'count', tone: 'success', subtext: `${targetPartiesTotal} new parties` },
        ],
        trend: trend.list(),
        breakdowns: [
          toBreakdown('Locations by state', byState),
          toBreakdown('Targets by period type', byPeriod),
        ],
        columns: [
          { key: 'employee', label: 'Employee' },
          { key: 'period', label: 'Period' },
          { key: 'type', label: 'Type', type: 'badge' },
          { key: 'tLeads', label: 'Target Leads', align: 'right', type: 'number' },
          { key: 'tOrders', label: 'Target Orders', align: 'right', type: 'number' },
          { key: 'tSales', label: 'Target Sales', align: 'right', type: 'currency' },
        ],
        records: targets.slice(0, 1000).map(t => ({
          id: t.id,
          employee: t.employee_name || t.employee_id || '—',
          period: t.period_value || toISTDay(t.created_at) || '—',
          type: formatHumanLabel(t.period_type || 'MONTH'),
          tLeads: Number(t.target_leads ?? 0) || 0,
          tOrders: Number(t.target_orders ?? 0) || 0,
          tSales: Number(t.target_sales_amount ?? t.target_revenue ?? 0) || 0,
        })),
      };
    }

    // ------------------------------------------------------------------
    // 6. BILLING & GST BOOK
    // ------------------------------------------------------------------
    if (page === 'finance-gst-analytics') {
      const [docRes, payRes] = await Promise.all([
        db.from('fin_documents').select('id, doc_number, doc_type, doc_date, status, total_amount, created_at').eq('tenant_id', tid).order('doc_date', { ascending: false }).limit(3000),
        db.from('fin_payments').select('id, direction, amount, status, payment_date').eq('tenant_id', tid).limit(3000),
      ]);

      const docs = (docRes.data || []).filter(d => {
        const st = String(d.status || '').toUpperCase();
        return st !== 'CANCELLED' && st !== 'REVERSED' && inRange(d.doc_date || d.created_at, range);
      });
      const pays = (payRes.data || []).filter(p => String(p.status || '').toUpperCase() !== 'REVERSED' && inRange(p.payment_date, range));

      let salesVal = 0, purchaseVal = 0, receipts = 0, pending = 0;
      const byType = new Map();
      const valByType = new Map();
      const byStatus = new Map();

      for (const d of docs) {
        const dt = String(d.doc_type || 'DOCUMENT').toUpperCase();
        const st = String(d.status || 'DRAFT').toUpperCase();
        const amt = Number(d.total_amount) || 0;
        const isSales = dt.includes('SALES') || dt.includes('INVOICE');
        if (isSales) salesVal += amt;
        else purchaseVal += amt;
        if (['DRAFT', 'POSTED', 'PARTIALLY_PAID'].includes(st)) pending++;

        trend.add(d.doc_date || d.created_at, 1, st === 'PAID' ? 1 : 0);
        addCount(byType, formatHumanLabel(dt));
        addCount(valByType, formatHumanLabel(dt), amt);
        addCount(byStatus, formatHumanLabel(st));
      }
      for (const p of pays) {
        if (String(p.direction || '').toUpperCase().includes('RECEIPT')) {
          receipts += Number(p.amount) || 0;
        }
      }

      return {
        success: true,
        page,
        range,
        syncedAt,
        chart: { title: 'Daily billing documents', primary: 'Documents', secondary: 'Paid' },
        kpis: [
          { key: 'sales', label: 'Sales Value', value: salesVal, format: 'currency', tone: 'success' },
          { key: 'purchase', label: 'Purchases & Exp.', value: purchaseVal, format: 'currency', tone: 'warning' },
          { key: 'receipts', label: 'Receipts Collected', value: receipts, format: 'currency', tone: 'info' },
          { key: 'docs', label: 'Documents', value: docs.length, format: 'count', tone: 'violet' },
          { key: 'pending', label: 'Pending / Unpaid', value: pending, format: 'count', tone: 'danger' },
        ],
        trend: trend.list(),
        breakdowns: [
          toBreakdown('Documents by type', byType),
          toBreakdown('Value by type (INR)', valByType, 'currency'),
          toBreakdown('By status', byStatus),
        ],
        columns: [
          { key: 'date', label: 'Doc Date' },
          { key: 'number', label: 'Doc #' },
          { key: 'type', label: 'Type', type: 'badge' },
          { key: 'amount', label: 'Amount', align: 'right', type: 'currency' },
          { key: 'status', label: 'Status', type: 'badge' },
        ],
        records: docs.slice(0, 1000).map(d => ({
          id: d.id,
          date: d.doc_date || toISTDay(d.created_at) || '—',
          number: d.doc_number || '—',
          type: formatHumanLabel(d.doc_type || 'DOCUMENT'),
          amount: Number(d.total_amount) || 0,
          status: formatHumanLabel(d.status || 'DRAFT'),
        })),
      };
    }

    // ------------------------------------------------------------------
    // 7. PAYROLL & SALARY
    // ------------------------------------------------------------------
    if (page === 'payroll-analytics') {
      const [runsRes, profRes, advRes] = await Promise.all([
        db.from('payroll_runs').select('*').eq('tenant_id', tid).neq('status', 'ARCHIVED').order('year', { ascending: false }).order('month', { ascending: false }).limit(200),
        db.from('payroll_employee_profiles').select('id, emp_name, department, is_active').eq('tenant_id', tid).eq('is_active', true).limit(2000),
        db.from('payroll_advances_loans').select('id, principal_amount, recovered_amount, remaining_balance, status, created_at').eq('tenant_id', tid).limit(1000),
      ]);

      const runs = runsRes.data || [];
      const profiles = profRes.data || [];
      const advances = (advRes.data || []).filter(a => String(a.status || '').toUpperCase() === 'ACTIVE');

      let totalGross = 0, totalNet = 0, activeAdvBal = 0;
      const byRunStatus = new Map();
      const byDept = new Map();

      for (const r of runs) {
        totalGross += Number(r.total_gross ?? r.gross_total ?? 0) || 0;
        totalNet += Number(r.total_net_pay ?? r.total_net ?? r.net_total ?? 0) || 0;
        addCount(byRunStatus, formatHumanLabel(r.status || 'DRAFT'));
        trend.add(r.created_at, 1, 0);
      }
      for (const p of profiles) addCount(byDept, p.department || 'General');
      for (const a of advances) activeAdvBal += Number(a.remaining_balance ?? a.principal_amount ?? 0) || 0;

      return {
        success: true,
        page,
        range,
        syncedAt,
        chart: { title: 'Payroll runs created', primary: 'Runs' },
        kpis: [
          { key: 'profiles', label: 'Salary Profiles', value: profiles.length, format: 'count', tone: 'info' },
          { key: 'runs', label: 'Payroll Runs', value: runs.length, format: 'count', tone: 'violet' },
          { key: 'net', label: 'Total Net Payout', value: totalNet, format: 'currency', tone: 'success' },
          { key: 'gross', label: 'Total Gross', value: totalGross, format: 'currency', tone: 'warning' },
          { key: 'adv', label: 'Active Advances', value: activeAdvBal, format: 'currency', tone: 'danger' },
        ],
        trend: trend.list(),
        breakdowns: [
          toBreakdown('Runs by status', byRunStatus),
          toBreakdown('Profiles by department', byDept),
        ],
        columns: [
          { key: 'period', label: 'Period' },
          { key: 'employees', label: 'Employees', align: 'right', type: 'number' },
          { key: 'gross', label: 'Gross', align: 'right', type: 'currency' },
          { key: 'net', label: 'Net Payout', align: 'right', type: 'currency' },
          { key: 'status', label: 'Status', type: 'badge' },
        ],
        records: runs.slice(0, 1000).map(r => ({
          id: r.id,
          period: r.month && r.year ? `${String(r.month).padStart(2, '0')}/${r.year}` : (toISTDay(r.created_at) || '—'),
          employees: Number(r.employee_count ?? r.total_employees ?? 0) || 0,
          gross: Number(r.total_gross ?? r.gross_total ?? 0) || 0,
          net: Number(r.total_net_pay ?? r.total_net ?? r.net_total ?? 0) || 0,
          status: formatHumanLabel(r.status || 'DRAFT'),
        })),
      };
    }

    // ------------------------------------------------------------------
    // 8. COMPLIANCE & ASSETS
    // ------------------------------------------------------------------
    if (page === 'compliance-assets-analytics') {
      const soonIST = IST_FMT.format(new Date(nowMs + 30 * DAY_MS));
      const [compRes, assetRes] = await Promise.all([
        db.from('compliance_items').select('id, title, record_kind, category, workflow_status, expiry_date, created_at').eq('tenant_id', tid).eq('is_archived', false).limit(3000),
        db.from('company_assets').select('id, asset_tag, asset_name, asset_category, status, assigned_emp_name, created_at').eq('tenant_id', tid).eq('is_archived', false).limit(3000),
      ]);

      const comps = (compRes.data || []).filter(c => String(c.workflow_status || '').toUpperCase() !== 'ARCHIVED');
      const assets = assetRes.data || [];

      let expiringSoon = 0, expired = 0, inCustody = 0;
      const byCompStatus = new Map();
      const byAssetCat = new Map();
      const byAssetStatus = new Map();

      for (const c of comps) {
        const exp = toISTDay(c.expiry_date);
        const ws = String(c.workflow_status || 'ACTIVE').toUpperCase();
        if (ws === 'EXPIRED' || (exp && exp < todayIST)) expired++;
        else if (exp && exp >= todayIST && exp <= soonIST) expiringSoon++;
        addCount(byCompStatus, formatHumanLabel(ws));
        trend.add(c.created_at, 1, 0);
      }
      for (const a of assets) {
        const st = String(a.status || 'AVAILABLE').toUpperCase();
        if (['ASSIGNED', 'ISSUED', 'IN_USE', 'IN_CUSTODY'].some(k => st.includes(k))) inCustody++;
        addCount(byAssetCat, formatHumanLabel(a.asset_category || 'General'));
        addCount(byAssetStatus, formatHumanLabel(st));
      }

      const combinedRows = [
        ...comps.slice(0, 500).map(c => ({
          id: `c-${c.id}`,
          name: c.title || 'Compliance Item',
          kind: formatHumanLabel(c.record_kind || 'Compliance'),
          category: formatHumanLabel(c.category || 'General'),
          ref: c.expiry_date ? toISTDay(c.expiry_date) : '—',
          status: formatHumanLabel(c.workflow_status || 'ACTIVE'),
        })),
        ...assets.slice(0, 500).map(a => ({
          id: `a-${a.id}`,
          name: a.asset_name || 'Company Asset',
          kind: 'Asset',
          category: formatHumanLabel(a.asset_category || 'General'),
          ref: a.asset_tag || '—',
          status: formatHumanLabel(a.status || 'AVAILABLE'),
        })),
      ];

      return {
        success: true,
        page,
        range,
        syncedAt,
        chart: { title: 'Compliance records added', primary: 'Items' },
        kpis: [
          { key: 'comps', label: 'Active Compliances', value: comps.length, format: 'count', tone: 'info' },
          { key: 'expiring', label: 'Expiring (30d)', value: expiringSoon, format: 'count', tone: 'warning' },
          { key: 'expired', label: 'Expired', value: expired, format: 'count', tone: 'danger' },
          { key: 'assets', label: 'Company Assets', value: assets.length, format: 'count', tone: 'violet' },
          { key: 'custody', label: 'Issued / In Use', value: inCustody, format: 'count', tone: 'success' },
        ],
        trend: trend.list(),
        breakdowns: [
          toBreakdown('Compliances by status', byCompStatus),
          toBreakdown('Assets by category', byAssetCat),
          toBreakdown('Assets by status', byAssetStatus),
        ],
        columns: [
          { key: 'name', label: 'Title / Asset' },
          { key: 'kind', label: 'Type', type: 'badge' },
          { key: 'category', label: 'Category' },
          { key: 'ref', label: 'Expiry / Tag' },
          { key: 'status', label: 'Status', type: 'badge' },
        ],
        records: combinedRows,
      };
    }

    // ------------------------------------------------------------------
    // 9. WHATSAPP & EMAIL MESSAGING ANALYTICS
    // ------------------------------------------------------------------
    if (page === 'messaging-analytics') {
      let waRows = [];
      let exactWaTotal = null;
      let exactWaFailed = null;
      try {
        let q = db
          .from('whatsapp_message_logs')
          .select('id, lead_id, status, sent_at, created_at, lead:leads!inner(tenant_id, name)')
          .eq('lead.tenant_id', tid)
          .not('status', 'ilike', '[CAMPAIGN_SUMMARY]%');
        let tQ = db
          .from('whatsapp_message_logs')
          .select('id, lead:leads!inner(tenant_id)', { count: 'exact', head: true })
          .eq('lead.tenant_id', tid)
          .not('status', 'ilike', '[CAMPAIGN_SUMMARY]%');
        let fQ = db
          .from('whatsapp_message_logs')
          .select('id, lead:leads!inner(tenant_id)', { count: 'exact', head: true })
          .eq('lead.tenant_id', tid)
          .ilike('status', 'failed%');
        if (rangeStartIso) {
          q = q.gte('created_at', rangeStartIso);
          tQ = tQ.gte('created_at', rangeStartIso);
          fQ = fQ.gte('created_at', rangeStartIso);
        }
        if (rangeEndIso) {
          q = q.lte('created_at', rangeEndIso);
          tQ = tQ.lte('created_at', rangeEndIso);
          fQ = fQ.lte('created_at', rangeEndIso);
        }
        const [dataRes, totalRes, failRes] = await Promise.all([
          q.order('created_at', { ascending: false }).limit(2000),
          tQ,
          fQ,
        ]);
        waRows = dataRes.data || [];
        if (typeof totalRes?.count === 'number') exactWaTotal = totalRes.count;
        if (typeof failRes?.count === 'number') exactWaFailed = failRes.count;
      } catch {}

      let emailCampaigns = [];
      try {
        const { data: settingRows } = await db
          .from('system_settings')
          .select('key, value')
          .ilike('key', 'messaging_email_campaigns%')
          .limit(50);
        emailCampaigns = (settingRows || [])
          .flatMap(row => (Array.isArray(row?.value?.campaigns) ? row.value.campaigns : []))
          .filter(c => c && (!c.tenantId || c.tenantId === tid) && inRange(c.sentAt || c.createdAt, range));
      } catch {}

      let sampleWaSent = 0, sampleWaFailed = 0, emailSent = 0, emailFailed = 0;
      const byWaStatus = new Map();
      const byChannel = new Map();

      for (const w of waRows) {
        const st = String(w.status || 'sent').toLowerCase();
        const isFail = st.startsWith('failed');
        if (isFail) sampleWaFailed++;
        else sampleWaSent++;
        trend.add(w.sent_at || w.created_at, isFail ? 0 : 1, isFail ? 1 : 0);
        addCount(byWaStatus, isFail ? 'Failed' : formatHumanLabel(st.slice(0, 24)));
      }
      const waTotal = exactWaTotal !== null ? exactWaTotal : (sampleWaSent + sampleWaFailed);
      const waFailed = exactWaFailed !== null ? exactWaFailed : sampleWaFailed;
      const waSent = Math.max(0, waTotal - waFailed);
      const isWaSampled = exactWaTotal !== null && exactWaTotal > waRows.length;
      if (waTotal > 0) addCount(byChannel, 'WhatsApp', waTotal);
      for (const c of emailCampaigns) {
        const sc = Number(c.sentCount) || 0;
        const fc = Number(c.failedCount) || 0;
        emailSent += sc;
        emailFailed += fc;
      }
      if (emailSent > 0 || emailCampaigns.length > 0) {
        addCount(byChannel, 'Email', emailSent > 0 ? emailSent : emailCampaigns.length);
      }

      const deliveryPct = waTotal ? Math.round((waSent / waTotal) * 100) : 0;

      const records = [
        ...waRows.slice(0, 700).map(w => ({
          id: `wa-${w.id}`,
          time: w.sent_at || w.created_at,
          channel: 'WhatsApp',
          recipient: w.lead?.name || 'Lead',
          status: String(w.status || '').toLowerCase().startsWith('failed') ? 'Failed' : 'Sent',
        })),
        ...emailCampaigns.slice(0, 300).map((c, idx) => ({
          id: `em-${c.id || idx}`,
          time: c.sentAt || c.createdAt,
          channel: 'Email',
          recipient: c.campaignName || 'Email Campaign',
          status: `${formatHumanLabel(c.status || 'Draft')} (${Number(c.sentCount) || 0} sent)`,
        })),
      ].sort((a, b) => Date.parse(b.time || 0) - Date.parse(a.time || 0));

      return {
        success: true,
        page,
        range,
        syncedAt,
        chart: { title: 'Daily WhatsApp delivery', primary: 'Sent', secondary: 'Failed' },
        kpis: [
          { key: 'waSent', label: 'WhatsApp Sent', value: waSent, format: 'count', tone: 'success', ...(isWaSampled ? { subtext: 'Exact DB total' } : {}) },
          { key: 'waFail', label: 'WhatsApp Failed', value: waFailed, format: 'count', tone: 'danger' },
          { key: 'delivery', label: 'WA Delivery Rate', value: deliveryPct, format: 'percent', tone: 'info' },
          { key: 'emails', label: 'Emails Sent', value: emailSent, format: 'count', tone: 'violet', subtext: `${emailCampaigns.length} campaigns${emailFailed ? ` · ${emailFailed} failed` : ''}` },
          { key: 'total', label: 'Total Messages', value: waTotal + emailSent, format: 'count', tone: 'warning', ...(isWaSampled ? { subtext: 'Latest 2,000 in chart/table' } : {}) },
        ],
        trend: trend.list(),
        breakdowns: [
          toBreakdown('WhatsApp by status', byWaStatus),
          toBreakdown('Messages by channel', byChannel),
        ],
        columns: [
          { key: 'time', label: 'Time (IST)', type: 'date' },
          { key: 'channel', label: 'Channel', type: 'badge' },
          { key: 'recipient', label: 'Recipient / Lead' },
          { key: 'status', label: 'Status', type: 'badge' },
        ],
        records,
      };
    }

    return { success: false, error: 'Unsupported analytics module page.' };
    })();

    if (result?.success) {
      const resolvedWatermark = watermarkPromise ? await watermarkPromise : watermark;
      return { ...result, watermark: resolvedWatermark };
    }
    return result;
  } catch (err) {
    console.error('getModuleAnalytics error:', page, err?.message || err);
    return { success: false, error: 'Unable to load module analytics. Please retry.' };
  }
}
