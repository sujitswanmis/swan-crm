'use server';

import { getAdminClient } from '@/utils/supabase/adminClient';
import {
  DEFAULT_DELEGATION_PRIORITY,
  isHighDelegationPriority,
  normalizeDelegationPriority
} from '@/config/delegationCategories';
import { requireAuthenticatedUser } from '@/lib/serverAuthGuard';
import {
  getCurrentPeriodKey,
  calculateDelayStatus,
  parseTemplateDescription
} from '@/utils/checklistUtils';

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const UUID_RE = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;
const IST_DAY_FMT = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' });

const KNOWN_TENANTS = [
  {
    tenantId: '0a37b8e8-1c28-4e19-8891-951fc3f8f8af',
    tenantCode: 'TNT00001',
    aliases: ['supuja', 'tnt00001', '0a37b8e8-1c28-4e19-8891-951fc3f8f8af']
  },
  {
    tenantId: '00000000-0000-0000-0000-000000000001',
    tenantCode: 'TNT00002',
    aliases: ['nsmlr', 'swan', 'nstl', 'nstlp', 'nsg', 'tnt00002', '00000000-0000-0000-0000-000000000001']
  },
  {
    tenantId: '922d3e72-6588-457f-a562-4f1bdbf10d98',
    tenantCode: 'TNT00003',
    aliases: ['testing', 'tnt00003', '922d3e72-6588-457f-a562-4f1bdbf10d98']
  }
];

const safeDateParam = (val) => {
  if (typeof val !== 'string') return null;
  const trimmed = val.trim();
  return ISO_DATE_RE.test(trimmed) ? trimmed : null;
};

const toISTDateStr = (val) => {
  if (!val) return '';
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (!trimmed) return '';
    if (ISO_DATE_RE.test(trimmed)) return trimmed;
    const ms = Date.parse(trimmed);
    return Number.isNaN(ms) ? '' : IST_DAY_FMT.format(new Date(ms));
  }
  const d = val instanceof Date ? val : new Date(val);
  return Number.isNaN(d.getTime()) ? '' : IST_DAY_FMT.format(d);
};

function matchKnownTenant(token) {
  const lower = String(token || '').trim().toLowerCase();
  if (!lower) return null;
  return KNOWN_TENANTS.find(t =>
    t.tenantId.toLowerCase() === lower ||
    t.tenantCode.toLowerCase() === lower ||
    t.aliases.some(a => lower.includes(a))
  ) || null;
}

async function resolveAnalyticsTenant(supabase, { tenantId = null, userCompany = null, adminCompanyFilter = null } = {}) {
  // 1. Explicit navbar company / branch / tenant filter
  if (adminCompanyFilter && String(adminCompanyFilter).trim().toLowerCase() !== 'all') {
    const filt = String(adminCompanyFilter).trim();
    const known = matchKnownTenant(filt);
    if (known) return { tenantId: known.tenantId, tenantCode: known.tenantCode };
    if (UUID_RE.test(filt)) {
      try {
        const { data } = await supabase.from('tenants').select('id, tenant_code').eq('id', filt).maybeSingle();
        if (data?.id) return { tenantId: data.id, tenantCode: data.tenant_code || '' };
      } catch {}
      return { tenantId: filt, tenantCode: '' };
    }
    if (/^TNT\d{4,}$/i.test(filt)) {
      try {
        const { data } = await supabase.from('tenants').select('id, tenant_code').eq('tenant_code', filt.toUpperCase()).maybeSingle();
        if (data?.id) return { tenantId: data.id, tenantCode: data.tenant_code || filt.toUpperCase() };
      } catch {}
    } else {
      try {
        const { data } = await supabase.from('tenants').select('id, tenant_code').ilike('name', `%${filt}%`).limit(1).maybeSingle();
        if (data?.id) return { tenantId: data.id, tenantCode: data.tenant_code || '' };
      } catch {}
    }
  }

  // 2. Provided tenantId UUID
  if (tenantId && typeof tenantId === 'string' && UUID_RE.test(tenantId.trim())) {
    const tid = tenantId.trim();
    const known = KNOWN_TENANTS.find(t => t.tenantId.toLowerCase() === tid.toLowerCase());
    if (known) return { tenantId: known.tenantId, tenantCode: known.tenantCode };
    try {
      const { data } = await supabase.from('tenants').select('id, tenant_code').eq('id', tid).maybeSingle();
      if (data?.id) return { tenantId: data.id, tenantCode: data.tenant_code || '' };
    } catch {}
    return { tenantId: tid, tenantCode: '' };
  }

  // 3. Fallback from userCompany string
  const compStr = String(userCompany || '').trim();
  if (compStr) {
    const known = matchKnownTenant(compStr);
    if (known) return { tenantId: known.tenantId, tenantCode: known.tenantCode };
    try {
      const { data } = await supabase.from('tenants').select('id, tenant_code').ilike('name', `%${compStr}%`).limit(1).maybeSingle();
      if (data?.id) return { tenantId: data.id, tenantCode: data.tenant_code || '' };
    } catch {}
  }

  return { tenantId: '00000000-0000-0000-0000-000000000001', tenantCode: 'TNT00002' };
}

export async function getDashboardMetrics(input, dateFilter = 'Today') {
  await requireAuthenticatedUser();
  let leadIds = [];
  let filter = dateFilter;
  let isGlobal = false;
  let startDateParam = null;
  let endDateParam = null;
  let isAllTimeParam = false;
  let tenantIdParam = null;
  let userCompanyParam = null;
  let adminCompanyFilterParam = null;

  if (input && typeof input === 'object' && !Array.isArray(input)) {
    leadIds = Array.isArray(input.leadIds) ? input.leadIds : [];
    filter = input.dateFilter || dateFilter;
    isGlobal = !!input.isGlobal;
    startDateParam = input.startDate || null;
    endDateParam = input.endDate || null;
    isAllTimeParam = !!input.isAllTime;
    tenantIdParam = input.tenantId || null;
    userCompanyParam = input.userCompany || null;
    adminCompanyFilterParam = input.adminCompanyFilter || null;
  } else if (Array.isArray(input)) {
    leadIds = input;
    filter = dateFilter;
  }

  if (!isGlobal && (!leadIds || leadIds.length === 0)) {
    return { success: true, data: { employeeActivity: [], whatsappStats: { period: 0, total: 0 } } };
  }

  try {
    const supabase = getAdminClient();

    const safeStart = safeDateParam(startDateParam);
    const safeEnd = safeDateParam(endDateParam);

    let rangeStartIso = null;
    let rangeEndIso = null;
    if (isAllTimeParam || filter === 'All Time') {
      rangeStartIso = null;
      rangeEndIso = null;
    } else if (safeStart && safeEnd) {
      rangeStartIso = `${safeStart}T00:00:00+05:30`;
      rangeEndIso = `${safeEnd}T23:59:59.999+05:30`;
    } else {
      const now = new Date();
      const todayIst = toISTDateStr(now);
      if (filter === 'Today') {
        rangeStartIso = `${todayIst}T00:00:00+05:30`;
        rangeEndIso = `${todayIst}T23:59:59.999+05:30`;
      } else if (filter === 'Last 7 Days') {
        const d7 = new Date(Date.now() - 6 * 86400000);
        rangeStartIso = `${toISTDateStr(d7)}T00:00:00+05:30`;
        rangeEndIso = `${todayIst}T23:59:59.999+05:30`;
      } else if (filter === 'This Month') {
        rangeStartIso = `${todayIst.slice(0, 7)}-01T00:00:00+05:30`;
        rangeEndIso = `${todayIst}T23:59:59.999+05:30`;
      }
    }

    const hasTenantContext = Boolean(tenantIdParam || userCompanyParam || (adminCompanyFilterParam && adminCompanyFilterParam !== 'All'));
    const effectiveTenantId = hasTenantContext
      ? (await resolveAnalyticsTenant(supabase, {
          tenantId: tenantIdParam,
          userCompany: userCompanyParam,
          adminCompanyFilter: adminCompanyFilterParam
        })).tenantId
      : null;

    // Fetch WhatsApp stats using Chunking to prevent 414 URI Too Long
    let totalWaCount = 0;
    let periodWaCount = 0;
    const chunkSize = 200; // Small chunk to be super safe with URL length

    const applyWaRange = (q, col) => {
      if (rangeStartIso) q = q.gte(col, rangeStartIso);
      if (rangeEndIso) q = q.lte(col, rangeEndIso);
      return q;
    };

    // Optimization: For large/global queries, scope by tenant_id via inner join to leads when tenant context is available
    if (isGlobal || leadIds.length > 1000) {
      try {
        if (effectiveTenantId) {
          const { count: tCount, error: err1 } = await supabase
            .from('whatsapp_message_logs')
            .select('id, lead:leads!inner(tenant_id)', { count: 'exact', head: true })
            .eq('lead.tenant_id', effectiveTenantId)
            .not('status', 'ilike', 'failed%')
            .not('status', 'ilike', '[CAMPAIGN_SUMMARY]%');

          if (!err1) {
            totalWaCount = tCount || 0;
          } else {
            const fallback = await supabase
              .from('whatsapp_message_logs')
              .select('id', { count: 'estimated', head: true })
              .not('status', 'ilike', 'failed%')
              .not('status', 'ilike', '[CAMPAIGN_SUMMARY]%');
            if (!fallback.error) totalWaCount = fallback.count || 0;
          }

          if (rangeStartIso || rangeEndIso) {
            let pQuery = supabase
              .from('whatsapp_message_logs')
              .select('id, lead:leads!inner(tenant_id)', { count: 'exact', head: true })
              .eq('lead.tenant_id', effectiveTenantId)
              .not('status', 'ilike', 'failed%')
              .not('status', 'ilike', '[CAMPAIGN_SUMMARY]%');
            pQuery = applyWaRange(pQuery, 'sent_at');
            const { count: pCount, error: err2 } = await pQuery;

            if (err2 && err2.code === '42703') {
              let fbQ = supabase
                .from('whatsapp_message_logs')
                .select('id, lead:leads!inner(tenant_id)', { count: 'exact', head: true })
                .eq('lead.tenant_id', effectiveTenantId)
                .not('status', 'ilike', 'failed%')
                .not('status', 'ilike', '[CAMPAIGN_SUMMARY]%');
              fbQ = applyWaRange(fbQ, 'created_at');
              const res = await fbQ;
              periodWaCount = res.count || 0;
            } else if (!err2) {
              periodWaCount = pCount || 0;
            }
          } else {
            periodWaCount = totalWaCount;
          }
        } else {
          const { count: tCount, error: err1 } = await supabase
            .from('whatsapp_message_logs')
            .select('id', { count: 'estimated', head: true })
            .not('status', 'ilike', 'failed%')
            .not('status', 'ilike', '[CAMPAIGN_SUMMARY]%');
          if (!err1) totalWaCount = tCount || 0;

          if (rangeStartIso || rangeEndIso) {
            let pQuery = supabase
              .from('whatsapp_message_logs')
              .select('id', { count: 'estimated', head: true })
              .not('status', 'ilike', 'failed%')
              .not('status', 'ilike', '[CAMPAIGN_SUMMARY]%');
            pQuery = applyWaRange(pQuery, 'sent_at');
            const { count: pCount, error: err2 } = await pQuery;

            if (err2 && err2.code === '42703') {
              let fbQ = supabase
                .from('whatsapp_message_logs')
                .select('id', { count: 'estimated', head: true })
                .not('status', 'ilike', 'failed%')
                .not('status', 'ilike', '[CAMPAIGN_SUMMARY]%');
              fbQ = applyWaRange(fbQ, 'created_at');
              const res = await fbQ;
              periodWaCount = res.count || 0;
            } else if (!err2) {
              periodWaCount = pCount || 0;
            }
          } else {
            periodWaCount = totalWaCount;
          }
        }
      } catch (err) {
        console.warn('Global WhatsApp stats query warning:', err);
      }
    } else {
      for (let i = 0; i < leadIds.length; i += chunkSize) {
        const chunk = leadIds.slice(i, i + chunkSize);

        // Total
        const { count: tCount, error: err1 } = await supabase
          .from('whatsapp_message_logs')
          .select('*', { count: 'exact', head: true })
          .in('lead_id', chunk)
          .not('status', 'ilike', 'failed%')
          .not('status', 'ilike', '[CAMPAIGN_SUMMARY]%');

        if (!err1) totalWaCount += (tCount || 0);

        // Period (using sent_at with created_at fallback)
        if (rangeStartIso || rangeEndIso) {
          let pQuery = supabase
            .from('whatsapp_message_logs')
            .select('*', { count: 'exact', head: true })
            .in('lead_id', chunk)
            .not('status', 'ilike', 'failed%')
            .not('status', 'ilike', '[CAMPAIGN_SUMMARY]%');
          pQuery = applyWaRange(pQuery, 'sent_at');
          const { count: pCount, error: err2 } = await pQuery;

          if (err2 && err2.code === '42703') {
            let fbQ = supabase
              .from('whatsapp_message_logs')
              .select('*', { count: 'exact', head: true })
              .in('lead_id', chunk)
              .not('status', 'ilike', 'failed%')
              .not('status', 'ilike', '[CAMPAIGN_SUMMARY]%');
            fbQ = applyWaRange(fbQ, 'created_at');
            const res = await fbQ;
            if (!res.error) periodWaCount += (res.count || 0);
          } else if (!err2) {
            periodWaCount += (pCount || 0);
          }
        } else {
          periodWaCount += (tCount || 0);
        }
      }
    }

    return {
      success: true,
      data: {
        employeeActivity: [], // Handled on client now
        whatsappStats: { period: periodWaCount, total: totalWaCount }
      }
    };

  } catch (error) {
    console.error('Error fetching analytics:', error);
    return { success: false, error: error.message };
  }
}

export async function getUserAssignedWorkSummary({
  userEmail = '',
  targetEmail = '',
  targetEmails = null,
  isAllSelected = false,
  targetDate = new Date(),
  startDate = null,
  endDate = null,
  isAllTime = false,
  tenantId = null,
  userCompany = null,
  adminCompanyFilter = null
} = {}) {
  await requireAuthenticatedUser();
  try {
    const { getDelegatedTasks } = await import('@/app/actions/delegationTask');
    const { getEmployeeChecklistDashboard } = await import('@/app/actions/checklist');

    const supabase = getAdminClient();
    const { tenantId: effectiveTenantId, tenantCode: effectiveTenantCode } = await resolveAnalyticsTenant(supabase, {
      tenantId,
      userCompany,
      adminCompanyFilter
    });

    const rawEmailList = Array.isArray(targetEmails)
      ? targetEmails
      : String(targetEmail || '').split(',');
    const selectedEmailList = [...new Set(rawEmailList.map(e => String(e || '').trim().toLowerCase()).filter(Boolean))];
    const selectedEmailSet = new Set(selectedEmailList);
    const isMultiEmployee = selectedEmailSet.size > 1;
    const singleSelectedEmail = selectedEmailSet.size === 1 ? selectedEmailList[0] : '';
    const effectiveEmail = singleSelectedEmail || (userEmail || '').trim().toLowerCase();

    const safeStart = safeDateParam(startDate);
    const safeEnd = safeDateParam(endDate);

    // 1. Fetch Delegation Tasks
    let delegationRes = { success: true, data: [] };
    try {
      const useAllView = isAllSelected || isMultiEmployee || selectedEmailSet.size === 0;
      delegationRes = await getDelegatedTasks({
        userEmail: useAllView ? effectiveEmail : singleSelectedEmail,
        viewType: useAllView ? 'all' : 'to_me',
        tenantId: effectiveTenantId
      });
    } catch (e) {
      console.warn('Error fetching delegated tasks for analytics:', e.message);
    }

    let tasks = delegationRes.data || [];

    // Multi-employee in-memory filtering (avoids broken comma-separated .ilike)
    if (isMultiEmployee) {
      tasks = tasks.filter(t => selectedEmailSet.has(String(t.assigned_to_email || '').trim().toLowerCase()));
    }

    // Apply Date Range Filter when not All Time — ALWAYS keep open/overdue tasks so active work never vanishes on Today view
    if (!isAllTime && safeStart && safeEnd) {
      tasks = tasks.filter(t => {
        const statusUp = String(t.status || '').toUpperCase();
        const isOpen = !['COMPLETED', 'CANCELLED'].includes(statusUp);
        const dDeadline = toISTDateStr(t.deadline);
        const dCreated = toISTDateStr(t.created_at);
        const dUpdated = toISTDateStr(t.updated_at);
        const inRange = (dDeadline && dDeadline >= safeStart && dDeadline <= safeEnd) ||
                        (dCreated && dCreated >= safeStart && dCreated <= safeEnd) ||
                        (dUpdated && dUpdated >= safeStart && dUpdated <= safeEnd);
        if (inRange) return true;
        if (isOpen && (!dCreated || dCreated <= safeEnd)) return true;
        return false;
      });
    }

    const now = new Date();
    const resolveCode = (t) => {
      if (t.tenant_code) return t.tenant_code;
      const known = KNOWN_TENANTS.find(k => k.tenantId === t.tenant_id);
      return known ? known.tenantCode : (effectiveTenantCode || 'TNT00002');
    };

    const delegation = {
      total: tasks.length,
      active: tasks.filter(t => !['COMPLETED', 'CANCELLED'].includes(t.status)).length,
      pending: tasks.filter(t => t.status === 'PENDING').length,
      inProgress: tasks.filter(t => t.status === 'IN_PROGRESS').length,
      submitted: tasks.filter(t => t.status === 'SUBMITTED').length,
      reopened: tasks.filter(t => t.status === 'REOPENED').length,
      completed: tasks.filter(t => t.status === 'COMPLETED').length,
      cancelled: tasks.filter(t => t.status === 'CANCELLED').length,
      overdue: tasks.filter(t => !['COMPLETED', 'CANCELLED'].includes(t.status) && (t.is_overdue || (t.deadline && new Date(t.deadline) < now))).length,
      priorityBreakdown: {
        high: tasks.filter(t => isHighDelegationPriority(t.priority)).length,
        medium: tasks.filter(t => normalizeDelegationPriority(t.priority) === 'P4').length,
        low: tasks.filter(t => normalizeDelegationPriority(t.priority) === 'P5').length
      },
      recentTasks: tasks.slice(0, 1000).map(t => ({
        id: t.id,
        task_code: t.task_code,
        title: t.title,
        priority: t.priority || DEFAULT_DELEGATION_PRIORITY,
        category: t.category || 'GENERAL',
        deadline: t.deadline,
        status: t.status,
        tenant_code: resolveCode(t),
        is_overdue: !['COMPLETED', 'CANCELLED'].includes(t.status) && (t.is_overdue || (t.deadline && new Date(t.deadline) < now)),
        delegated_by_name: t.delegated_by_name || 'Delegator',
        delegated_by_email: t.delegated_by_email,
        assigned_to_name: t.assigned_to_name,
        assigned_to_email: t.assigned_to_email
      }))
    };

    // 2. Fetch Checklists Dashboard for target date
    let checklistRes = { success: true, data: [] };
    try {
      const useEmptyChecklistEmail = isAllSelected || isMultiEmployee || selectedEmailSet.size === 0;
      checklistRes = await getEmployeeChecklistDashboard({
        employeeEmail: useEmptyChecklistEmail ? '' : singleSelectedEmail,
        targetDate: targetDate || new Date(),
        tenantId: effectiveTenantId
      });
    } catch (e) {
      console.warn('Error fetching employee checklists for analytics:', e.message);
    }

    let checkItems = checklistRes.data || [];
    if (isMultiEmployee) {
      checkItems = checkItems.filter(c => {
        const assignedType = c.template?.assigned_type || 'ALL';
        if (assignedType === 'ALL') return true;
        const emails = String(c.template?.assigned_employee_email || '')
          .toLowerCase()
          .split(',')
          .map(e => e.trim())
          .filter(Boolean);
        return emails.some(em => selectedEmailSet.has(em));
      });
    }

    const completedChecklists = checkItems.filter(c => c.status === 'COMPLETED').length;
    const completedLate = checkItems.filter(c => c.status === 'COMPLETED' && c.delayInfo?.isDelayed).length;
    const pendingChecklists = checkItems.filter(c => c.status !== 'COMPLETED').length;
    const totalSlots = checkItems.length;
    const complianceRate = totalSlots > 0 ? Math.round((completedChecklists / totalSlots) * 100) : 0;

    const checklists = {
      totalSlots,
      completed: completedChecklists,
      completedLate,
      pending: pendingChecklists,
      complianceRate,
      isSunday: checklistRes.isSunday || false,
      holidayInfo: checklistRes.holidayInfo || null,
      items: checkItems.map(c => ({
        id: c.template?.id || c.id || Math.random().toString(),
        slot_id: c.template?.slot_id || c.slotInfo?.slot_id || (c.slotIndex ? `Slot ${c.slotIndex}` : 'Daily Slot'),
        title: c.template?.title || c.template?.base_title || 'Daily Checklist',
        base_title: c.template?.base_title || c.template?.title || 'Daily Checklist',
        frequency: c.template?.frequency || 'DAILY',
        due_time: c.template?.due_time || c.slotInfo?.due_time || '18:00',
        status: c.status || 'PENDING',
        isDelayed: c.delayInfo?.isDelayed || false,
        department: c.template?.department || 'General',
        assigned_type: c.template?.assigned_type || 'ALL',
        assigned_employee_email: c.template?.assigned_employee_email || '',
        submitted_at: c.submission?.submitted_at || null,
        submitted_by: c.submission?.submitted_by_name || c.submission?.employee_email || null
      }))
    };

    return {
      success: true,
      data: {
        delegation,
        checklists,
        effectiveEmail
      }
    };
  } catch (error) {
    console.error('Error fetching user assigned work summary:', error);
    return {
      success: false,
      error: error.message,
      data: {
        delegation: { total: 0, pending: 0, inProgress: 0, submitted: 0, completed: 0, cancelled: 0, overdue: 0, priorityBreakdown: { high: 0, medium: 0, low: 0 }, recentTasks: [] },
        checklists: { totalSlots: 0, completed: 0, completedLate: 0, pending: 0, complianceRate: 0, items: [] },
        effectiveEmail: ''
      }
    };
  }
}

/**
 * Fetch Attendance + Checklist Compliance + Recruitment summaries for Dashboard
 */
export async function getDashboardSummaries({ targetDate = null, startDate = null, endDate = null, isAllTime = false, tenantId = null, userCompany = null, branchCode = null, adminCompanyFilter = null } = {}) {
  await requireAuthenticatedUser();
  try {
    const { getTeamAttendanceMaster } = await import('@/app/actions/attendance');
    const supabase = getAdminClient();

    const { tenantId: effectiveTenantId, tenantCode: effectiveTenantCode } = await resolveAnalyticsTenant(supabase, {
      tenantId,
      userCompany,
      adminCompanyFilter
    });

    const parsePositionWorkspace = (pos) => {
      const text = pos.jd_text || '';
      const match = text.match(/<!--WORKSPACE:(\{.*?\})-->/);
      let meta = {};
      if (match) {
        try { meta = JSON.parse(match[1]); } catch (_) {}
      }
      const tid = pos.tenant_id || meta.tenant_id || '00000000-0000-0000-0000-000000000001';
      const known = KNOWN_TENANTS.find(k => k.tenantId.toLowerCase() === String(tid).toLowerCase());
      const tcode = pos.tenant_code || meta.tenant_code || (known ? known.tenantCode : 'TNT00002');
      const company = pos.company || meta.company || (tcode === 'TNT00001' ? 'SuPuja Creations' : 'NSMLR');
      const bcode = pos.branch_code || meta.branch_code || (company === 'NSMLR' ? 'TNT00002-B0002' : `${tcode}-B0001`);
      const cleanJd = match ? text.replace(match[0], '').trim() : text;
      return { tenant_id: tid, tenant_code: tcode, branch_code: bcode, company, cleanJd };
    };

    // IST today date (strict YYYY-MM-DD, never parsed via toLocaleString -> Date)
    const todayIST = IST_DAY_FMT.format(new Date());
    const safeTargetDate = safeDateParam(targetDate);
    const safeStartDate = safeDateParam(startDate);
    const safeEndDate = safeDateParam(endDate);
    const isAllTimeFlag = Boolean(isAllTime || (!safeStartDate && !safeEndDate && !safeTargetDate));
    const useDate = safeTargetDate || safeStartDate || todayIST;

    // 1. Attendance summary (today, period, or rolling 365 days for All Time)
    let attendanceSummary = { totalEmployees: 0, totalPresent: 0, totalAbsent: 0, totalLate: 0, totalHalfDay: 0, totalRegularized: 0, presentPercent: 0, records: [] };
    try {
      const attStart = isAllTimeFlag
        ? IST_DAY_FMT.format(new Date(Date.now() - 365 * 86400000))
        : (safeStartDate || useDate);
      const attEnd = isAllTimeFlag ? todayIST : (safeEndDate || useDate);
      const attCompany = (adminCompanyFilter && String(adminCompanyFilter).trim().toLowerCase() !== 'all')
        ? String(adminCompanyFilter).trim()
        : (userCompany || '');

      const attRes = await getTeamAttendanceMaster({
        date: useDate,
        startDate: attStart,
        endDate: attEnd,
        tenantId: effectiveTenantId,
        company: attCompany
      });
      if (attRes?.success && attRes.summary) {
        const s = attRes.summary;
        attendanceSummary = {
          ...s,
          records: Array.isArray(attRes.records) ? attRes.records : [],
          presentPercent: s.totalEmployees > 0 ? Math.round(((s.totalPresent + s.totalHalfDay + (s.totalRegularized || 0)) / s.totalEmployees) * 100) : 0
        };
      }
    } catch (e) {
      console.warn('Attendance summary error:', e.message);
    }

    // 2. Real Checklist compliance across ALL frequencies + real late/onTime + slotCompletionMap
    let checklistSummary = {
      totalSlots: 0,
      completed: 0,
      pending: 0,
      late: 0,
      onTime: 0,
      complianceRate: 0,
      workingDays: 1,
      isAllTime: isAllTimeFlag,
      submissionsByEmail: {},
      slotCompletionMap: {},
      items: []
    };
    try {
      const { data: tmplsData } = await supabase
        .from('checklist_templates')
        .select('*')
        .eq('is_active', true)
        .eq('tenant_id', effectiveTenantId);

      const tmpls = tmplsData || [];
      const effStart = safeStartDate || useDate;
      const effEnd = safeEndDate || useDate;

      // Calculate working days in period (excluding Sundays)
      let workingDays = 1;
      if (!isAllTimeFlag && effStart && effEnd && effStart !== effEnd) {
        workingDays = 0;
        const cur = new Date(`${effStart}T12:00:00+05:30`);
        const end = new Date(`${effEnd}T12:00:00+05:30`);
        while (cur <= end) {
          if (cur.getDay() !== 0) workingDays++; // Mon-Sat
          cur.setDate(cur.getDate() + 1);
        }
        workingDays = Math.max(1, workingDays);
      }

      // Collect all submissions (daily + weekly/fortnightly/monthly/quarterly/half-yearly/yearly)
      let subs = [];
      if (isAllTimeFlag) {
        const allSubs = [];
        for (let offset = 0; offset < 10000; offset += 1000) {
          const { data: batch, error: bErr } = await supabase
            .from('checklist_submissions')
            .select('id, template_id, period_key, status, employee_email, submitted_at')
            .eq('tenant_id', effectiveTenantId)
            .order('submitted_at', { ascending: false })
            .range(offset, offset + 999);
          if (bErr || !Array.isArray(batch) || batch.length === 0) break;
          allSubs.push(...batch);
          if (batch.length < 1000) break;
        }
        subs = allSubs;
      } else {
        const nonDailyKeysSet = new Set();
        const cur = new Date(`${effStart}T12:00:00+05:30`);
        const end = new Date(`${effEnd}T12:00:00+05:30`);
        let guard = 0;
        while (cur <= end && guard < 366) {
          nonDailyKeysSet.add(getCurrentPeriodKey('WEEKLY', cur));
          nonDailyKeysSet.add(getCurrentPeriodKey('FORTNIGHTLY', cur));
          nonDailyKeysSet.add(getCurrentPeriodKey('MONTHLY', cur));
          nonDailyKeysSet.add(getCurrentPeriodKey('QUARTERLY', cur));
          nonDailyKeysSet.add(getCurrentPeriodKey('HALF_YEARLY', cur));
          nonDailyKeysSet.add(getCurrentPeriodKey('YEARLY', cur));
          cur.setDate(cur.getDate() + 1);
          guard++;
        }
        const nonDailyKeys = [...nonDailyKeysSet];

        let dailyQuery = supabase
          .from('checklist_submissions')
          .select('id, template_id, period_key, status, employee_email, submitted_at')
          .eq('tenant_id', effectiveTenantId);

        if (effStart !== effEnd) {
          dailyQuery = dailyQuery
            .gte('period_key', effStart)
            .lte('period_key', `${effEnd}_zz`);
        } else {
          dailyQuery = dailyQuery.like('period_key', `${useDate}%`);
        }

        const queries = [dailyQuery];
        for (let i = 0; i < nonDailyKeys.length; i += 200) {
          const keyBatch = nonDailyKeys.slice(i, i + 200);
          queries.push(
            supabase
              .from('checklist_submissions')
              .select('id, template_id, period_key, status, employee_email, submitted_at')
              .eq('tenant_id', effectiveTenantId)
              .in('period_key', keyBatch)
          );
        }

        const results = await Promise.all(queries);
        const dedup = new Map();
        results.forEach(res => {
          (res?.data || []).forEach(s => {
            if (s?.id && !dedup.has(s.id)) dedup.set(s.id, s);
          });
        });
        subs = [...dedup.values()];
      }

      const submissionsByEmail = {};
      subs.forEach(s => {
        if (s.status !== 'COMPLETED') return;
        const em = (s.employee_email || '').toLowerCase().trim();
        if (em) submissionsByEmail[em] = (submissionsByEmail[em] || 0) + 1;
      });

      // Expand slot definitions and metadata lookup map
      const templateSlots = [];
      const sharedTemplateIds = new Set();
      const templateMetaMap = new Map();

      tmpls.forEach(t => {
        const { scheduleMeta } = parseTemplateDescription(t.description);
        const dailySlots = (Array.isArray(t.daily_slots) && t.daily_slots.length > 0)
          ? t.daily_slots
          : ((Array.isArray(scheduleMeta.daily_slots) && scheduleMeta.daily_slots.length > 0)
            ? scheduleMeta.daily_slots
            : ((Array.isArray(t.schedule_config?.daily_slots) && t.schedule_config.daily_slots.length > 0)
              ? t.schedule_config.daily_slots
              : [{ slot_id: 'S1', label: 'Daily Cutoff', due_time: t.due_time || '18:00' }]));

        const rawMode = String(
          t.completion_mode ||
          scheduleMeta.completion_mode ||
          t.schedule_config?.completion_mode ||
          'INDIVIDUAL'
        ).trim().toUpperCase();
        const completionMode = rawMode === 'ANY_ONE' ? 'ANY_ONE' : 'INDIVIDUAL';
        if (completionMode === 'ANY_ONE') sharedTemplateIds.add(t.id);

        const bufferMinutes = Number(t.buffer_minutes || scheduleMeta.buffer_minutes || t.schedule_config?.buffer_minutes) || 20;
        const windowMode = String(t.window_mode || scheduleMeta.window_mode || t.schedule_config?.window_mode || 'AFTER_START').trim().toUpperCase();
        const dayOfMonth = Number(t.day_of_month || scheduleMeta.day_of_month || t.schedule_config?.day_of_month) || 1;
        const monthOfYear = Number(t.month_of_year || scheduleMeta.month_of_year || t.schedule_config?.month_of_year) || 12;
        const quarterMonth = Number(t.quarter_month || scheduleMeta.quarter_month || t.schedule_config?.quarter_month) || 3;
        const halfYearlyMonth = Number(t.half_yearly_month || scheduleMeta.half_yearly_month || t.schedule_config?.half_yearly_month) || 6;

        const slotDueMap = {};
        dailySlots.forEach((s, idx) => {
          const slotIdKey = s.slot_id || `S${idx + 1}`;
          const slotLabel = s.label || `Slot ${idx + 1}`;
          const dueTime = s.due_time || t.due_time || '18:00';
          slotDueMap[slotIdKey] = dueTime;

          templateSlots.push({
            id: `${t.id}_${slotIdKey}`,
            template_id: t.id,
            raw_slot_id: slotIdKey,
            slot_id: `${slotLabel} (${dueTime})`,
            title: t.title,
            base_title: t.title,
            frequency: t.frequency || 'DAILY',
            department: t.department || 'General',
            assigned_type: t.assigned_type || 'ALL',
            assigned_employee_email: t.assigned_employee_email || '',
            completion_mode: completionMode,
            due_time: dueTime,
            status: 'PENDING'
          });
        });

        templateMetaMap.set(t.id, {
          frequency: (t.frequency || 'DAILY').toUpperCase(),
          defaultDueTime: t.due_time || dailySlots[0]?.due_time || '18:00',
          bufferMinutes,
          windowMode,
          dayOfMonth,
          monthOfYear,
          quarterMonth,
          halfYearlyMonth,
          slotDueMap,
          firstSlotId: dailySlots[0]?.slot_id || 'S1'
        });
      });

      // Compute real on-time vs late counts & accurate per-slot completion map
      let lateCount = 0;
      let onTimeCount = 0;
      const slotCompletionMap = {};
      const sharedDoneSeen = new Set();
      let totalCompletedSubs = 0;

      subs.forEach(s => {
        if (s.status !== 'COMPLETED') return;
        const meta = templateMetaMap.get(s.template_id);
        const pk = String(s.period_key || '');
        const slotPart = pk.includes('_') ? pk.split('_')[1] : (meta?.firstSlotId || 'S1');
        const mapKey = `${s.template_id}::${slotPart}`;
        const dueTime = meta?.slotDueMap?.[slotPart] || meta?.defaultDueTime || '18:00';

        let isDelayed = false;
        if (meta && s.submitted_at) {
          try {
            const delayInfo = calculateDelayStatus({
              frequency: meta.frequency,
              periodKey: pk,
              dueTime,
              bufferMinutes: meta.bufferMinutes,
              windowMode: meta.windowMode,
              dayOfMonth: meta.dayOfMonth,
              monthOfYear: meta.monthOfYear,
              quarterMonth: meta.quarterMonth,
              halfYearlyMonth: meta.halfYearlyMonth,
              submittedAt: s.submitted_at,
              isCompleted: true
            });
            isDelayed = Boolean(delayInfo?.isDelayed);
          } catch {}
        }

        const em = String(s.employee_email || '').trim().toLowerCase();
        if (!slotCompletionMap[mapKey]) {
          slotCompletionMap[mapKey] = { completedEmails: [], count: 0, isLateCount: 0 };
        }
        if (em && !slotCompletionMap[mapKey].completedEmails.includes(em)) {
          slotCompletionMap[mapKey].completedEmails.push(em);
        }
        slotCompletionMap[mapKey].count += 1;
        if (isDelayed) slotCompletionMap[mapKey].isLateCount += 1;

        if (sharedTemplateIds.has(s.template_id)) {
          const dedupKey = `${s.template_id}::${pk || s.id}`;
          if (sharedDoneSeen.has(dedupKey)) return;
          sharedDoneSeen.add(dedupKey);
        }
        totalCompletedSubs += 1;
        if (isDelayed) lateCount += 1;
        else onTimeCount += 1;
      });

      // Populate per-slot status for overall default view
      templateSlots.forEach(slot => {
        const sc = slotCompletionMap[`${slot.template_id}::${slot.raw_slot_id}`];
        if (sc && sc.count > 0) {
          slot.status = 'COMPLETED';
          slot.isDelayed = sc.isLateCount > 0;
        }
      });

      const totalSlots = templateSlots.length;

      // Calculate realistic total expected slots based on template assignment scopes & frequency
      // NOTE: checklist_templates.assigned_type defaults to 'EMPLOYEE' (not 'SPECIFIC').
      let expectedTotalSubs = 0;
      templateSlots.forEach(slot => {
        const isDaily = String(slot.frequency || 'DAILY').toUpperCase() === 'DAILY';
        const multiplier = isDaily ? workingDays : 1;
        const isAllType = String(slot.assigned_type || 'ALL').trim().toUpperCase() === 'ALL';
        if (slot.completion_mode === 'ANY_ONE') {
          expectedTotalSubs += 1 * multiplier;
        } else if (!isAllType && slot.assigned_employee_email) {
          const count = slot.assigned_employee_email.split(',').map(e => e.trim()).filter(Boolean).length;
          expectedTotalSubs += Math.max(1, count) * multiplier;
        } else if (!isAllType) {
          expectedTotalSubs += 1 * multiplier;
        } else {
          expectedTotalSubs += Math.max(1, attendanceSummary.totalEmployees || 1) * multiplier;
        }
      });
      if (expectedTotalSubs === 0) expectedTotalSubs = totalSlots;

      const complianceRate = expectedTotalSubs > 0 ? Math.min(100, Math.round((totalCompletedSubs / expectedTotalSubs) * 100)) : 0;

      checklistSummary = {
        totalSlots,
        expectedSlots: expectedTotalSubs,
        completed: totalCompletedSubs,
        pending: Math.max(0, expectedTotalSubs - totalCompletedSubs),
        late: lateCount,
        onTime: onTimeCount,
        complianceRate,
        workingDays,
        isAllTime: isAllTimeFlag,
        submissionsByEmail,
        slotCompletionMap,
        items: templateSlots
      };
    } catch (e) {
      console.warn('Checklist summary error:', e.message);
    }

    // 3. Recruitment summary — positions, candidates pipeline, recent activity (dynamic tenant, untruncated)
    let recruitmentSummary = {
      openPositions: 0,
      totalPositions: 0,
      totalApplications: 0,
      totalCandidates: 0,
      newToday: 0,
      newInPeriod: 0,
      inInterview: 0,
      shortlisted: 0,
      hired: 0,
      rejected: 0,
      positions: [],
      candidates: []
    };
    try {
      const [posRes, canRes] = await Promise.all([
        supabase
          .from('recruitment_positions')
          .select('*')
          .order('created_at', { ascending: false }),
        supabase
          .from('recruitment_candidates')
          .select('id, name, email, phone, candidate_code, current_stage, candidate_status, position_id, resume_url, created_by, created_at, actual_joining_date, expected_salary_min, expected_salary_max, recruitment_positions(title, department, jd_text)')
          .order('created_at', { ascending: false })
      ]);

      const rawPositions = posRes.data || [];
      const rawCandidates = canRes.data || [];

      const parsedPositions = rawPositions.map(pos => {
        const meta = parsePositionWorkspace(pos);
        return {
          ...pos,
          cleanJd: meta.cleanJd,
          workspace_tenant_id: meta.tenant_id,
          workspace_tenant_code: meta.tenant_code,
          workspace_company: meta.company,
          workspace_branch_code: meta.branch_code
        };
      });

      const effectiveFilter = String(adminCompanyFilter || '').trim();
      const isAllCompanies = !effectiveFilter || effectiveFilter.toLowerCase() === 'all';

      const filteredPositions = parsedPositions.filter(p => {
        const matchTenantId = p.workspace_tenant_id && String(p.workspace_tenant_id).toLowerCase() === String(effectiveTenantId).toLowerCase();
        const matchTenantCode = effectiveTenantCode && p.workspace_tenant_code && String(p.workspace_tenant_code).toUpperCase() === String(effectiveTenantCode).toUpperCase();
        if (!matchTenantId && !matchTenantCode) {
          return false;
        }

        if (!isAllCompanies) {
          const filtLower = effectiveFilter.toLowerCase();
          const matchCompany = String(p.workspace_company || '').toLowerCase() === filtLower;
          const matchBranch = String(p.workspace_branch_code || '').toLowerCase() === filtLower;
          const matchTenant = String(p.workspace_tenant_code || '').toLowerCase() === filtLower;
          return matchCompany || matchBranch || matchTenant;
        }

        return true;
      });

      const allowedPosMap = new Map(filteredPositions.map(p => [p.id, p]));
      const candidates = rawCandidates
        .filter(c => allowedPosMap.has(c.position_id))
        .map(c => {
          const parentPos = allowedPosMap.get(c.position_id);
          return {
            ...c,
            workspace_tenant_id: parentPos?.workspace_tenant_id || effectiveTenantId,
            workspace_tenant_code: parentPos?.workspace_tenant_code || effectiveTenantCode,
            workspace_company: parentPos?.workspace_company || (effectiveTenantCode === 'TNT00001' ? 'SuPuja Creations' : 'NSMLR'),
            workspace_branch_code: parentPos?.workspace_branch_code || (effectiveTenantCode === 'TNT00001' ? 'TNT00001-B0001' : `${effectiveTenantCode || 'TNT00002'}-B0002`),
            recruiter_assigned: parentPos?.recruiter_assigned || ''
          };
        });

      const positions = filteredPositions;

      const openPositions = positions.filter(p => p.status !== 'CLOSED' && p.status !== 'S12');
      const inInterview = candidates.filter(c => c.current_stage === 'S03' || (c.candidate_status || '').toLowerCase().includes('interview'));
      const shortlisted = candidates.filter(c => c.current_stage === 'S07' || (c.candidate_status || '').toLowerCase().includes('shortlist'));
      const hired = candidates.filter(c =>
        c.current_stage === 'S09' ||
        c.current_stage === 'S10' ||
        c.current_stage === 'S11' ||
        (c.candidate_status || '').toLowerCase().includes('joined') ||
        c.current_stage === 'S08' ||
        (c.candidate_status || '').toLowerCase().includes('loi')
      );
      const rejected = candidates.filter(c =>
        (c.candidate_status || '').toLowerCase().includes('reject') ||
        (c.candidate_status || '').toLowerCase().includes('dropped') ||
        (c.candidate_status || '').toLowerCase().includes('no show')
      );

      const isDateInRange = (dateStr) => {
        if (!dateStr) return false;
        if (isAllTimeFlag) return true;
        const d = toISTDateStr(dateStr);
        if (!d) return false;
        if (safeStartDate && safeEndDate) {
          return d >= safeStartDate && d <= safeEndDate;
        }
        return d === useDate;
      };
      const newInPeriod = candidates.filter(c => isDateInRange(c.created_at));

      recruitmentSummary = {
        openPositions: openPositions.length,
        totalPositions: positions.length,
        totalApplications: candidates.length,
        totalCandidates: candidates.length,
        newToday: newInPeriod.length,
        newInPeriod: newInPeriod.length,
        inInterview: inInterview.length,
        shortlisted: shortlisted.length,
        hired: hired.length,
        rejected: rejected.length,
        positions: positions.slice(0, 2000),
        candidates: candidates.slice(0, 2000)
      };
    } catch (e) {
      console.warn('Recruitment summary error:', e.message);
    }

    // 4. All-Module Live Executive Summaries (parallel, fault-isolated per module)
    const moduleSummaries = {
      partyMaster: { total: 0, active: 0, onboarding: 0, newInPeriod: 0 },
      orderDesk: { callsLogged: 0, ordersPlaced: 0, callbacks: 0, conversionRate: 0, dueSchedule: 0 },
      orderPipeline: { ordersBooked: 0, bookedValue: 0, openOrders: 0, deliveredOrders: 0 },
      complaints: { total: 0, open: 0, closed: 0, breached: 0, newInPeriod: 0 },
      callCenter: { totalCalls: 0, answered: 0, missed: 0, talkMinutes: 0 },
      fieldForce: { total: 0, active: 0, completed: 0, overdue: 0 },
      taskPlanner: { total: 0, open: 0, completed: 0, carriedForward: 0 },
      financeGst: { docsInPeriod: 0, salesValue: 0, pendingCount: 0 },
      complianceAssets: { activeCompliances: 0, expiringSoon: 0, expired: 0, totalAssets: 0 }
    };

    try {
      const effStart = safeStartDate || useDate;
      const effEnd = safeEndDate || useDate;
      const rangeStartIso = isAllTimeFlag ? null : `${effStart}T00:00:00+05:30`;
      const rangeEndIso = isAllTimeFlag ? null : `${effEnd}T23:59:59.999+05:30`;
      const nowMs = Date.now();
      const soonDateIST = IST_DAY_FMT.format(new Date(nowMs + 30 * 86400000));

      const inPeriodDate = (val) => {
        if (!val) return false;
        if (isAllTimeFlag) return true;
        const d = toISTDateStr(val);
        return Boolean(d && d >= effStart && d <= effEnd);
      };

      const safeTask = async (label, fn) => {
        try { await fn(); } catch (err) {
          console.warn(`Executive module summary (${label}) skipped:`, err?.message || err);
        }
      };

      await Promise.all([
        safeTask('partyMaster', async () => {
          const { data } = await supabase
            .from('party_master')
            .select('id, party_status, onboarding_stage, business_nature, created_at')
            .eq('tenant_id', effectiveTenantId)
            .limit(5000);
          const rows = data || [];
          let active = 0, onboarding = 0, newInPeriod = 0;
          for (const r of rows) {
            let actStatus = '';
            if (typeof r.business_nature === 'string' && r.business_nature.startsWith('SWAN_PARTY_META:')) {
              try { actStatus = JSON.parse(r.business_nature.slice(16))?.activation_status || ''; } catch {}
            }
            const status = String(actStatus || r.party_status || '').trim().toLowerCase();
            const stage = String(r.onboarding_stage || '').slice(0, 3).toUpperCase();
            if (status === 'active') active++;
            else if (/^S0[0-7]$/.test(stage) && !['hold', 'inactive', 'blacklisted', 'rejected', 'closed'].includes(status)) onboarding++;
            if (inPeriodDate(r.created_at)) newInPeriod++;
          }
          moduleSummaries.partyMaster = { total: rows.length, active, onboarding, newInPeriod };
        }),

        safeTask('orderDesk', async () => {
          let fQ = supabase
            .from('party_order_followups')
            .select('id, call_status, is_order_placed, created_at')
            .eq('tenant_id', effectiveTenantId);
          if (rangeStartIso) fQ = fQ.gte('created_at', rangeStartIso);
          if (rangeEndIso) fQ = fQ.lte('created_at', rangeEndIso);

          const [fRes, sRes] = await Promise.all([
            fQ.limit(5000),
            supabase
              .from('party_order_schedules')
              .select('id, next_due_date, last_followup_at, is_active')
              .eq('tenant_id', effectiveTenantId)
              .limit(5000)
          ]);
          const followups = fRes.data || [];
          let callsLogged = 0, ordersPlaced = 0, callbacks = 0;
          for (const f of followups) {
            const st = String(f.call_status || '').trim().toUpperCase();
            if (!st || st === 'PENDING') continue;
            callsLogged++;
            if (f.is_order_placed || st === 'ORDER_PLACED') ordersPlaced++;
            else if (st === 'RESCHEDULED') callbacks++;
          }
          let dueSchedule = 0;
          for (const sc of (sRes.data || [])) {
            if (sc.is_active === false) continue;
            const dueDay = toISTDateStr(sc.next_due_date);
            if (!dueDay || dueDay > todayIST) continue;
            const lastDay = toISTDateStr(sc.last_followup_at);
            if (lastDay && lastDay >= dueDay) continue;
            dueSchedule++;
          }
          moduleSummaries.orderDesk = {
            callsLogged,
            ordersPlaced,
            callbacks,
            conversionRate: callsLogged > 0 ? Math.round((ordersPlaced / callsLogged) * 100) : 0,
            dueSchedule
          };
        }),

        safeTask('orderPipeline', async () => {
          const { data } = await supabase
            .from('sales_orders')
            .select('id, order_number, order_status, delivery_status, total_amount, created_at')
            .eq('tenant_id', effectiveTenantId)
            .order('created_at', { ascending: false })
            .limit(5000);
          let ordersBooked = 0, bookedValue = 0, openOrders = 0, deliveredOrders = 0;
          for (const o of (data || [])) {
            const os = String(o.order_status || '').toUpperCase();
            const ds = String(o.delivery_status || '').toUpperCase();
            const isCancelled = os === 'CANCELLED' || ds === 'CANCELLED';
            const isDraft = os === 'DRAFT';
            const isDelivered = ds === 'S13' || ds === 'DELIVERED';
            const isSplitLot = String(o.order_number || '').endsWith('-B');
            if (!isCancelled && !isDraft) {
              if (isDelivered) deliveredOrders++;
              else openOrders++;
            }
            if (!isCancelled && !isDraft && !isSplitLot && inPeriodDate(o.created_at)) {
              ordersBooked++;
              bookedValue += Number(o.total_amount) || 0;
            }
          }
          moduleSummaries.orderPipeline = {
            ordersBooked,
            bookedValue: Math.round(bookedValue * 100) / 100,
            openOrders,
            deliveredOrders
          };
        }),

        safeTask('complaints', async () => {
          const { data } = await supabase
            .from('party_complaints')
            .select('id, ticket_status, stage_id, sla_deadline, created_at')
            .eq('tenant_id', effectiveTenantId)
            .limit(5000);
          const rows = data || [];
          let total = 0, open = 0, closed = 0, breached = 0, newInPeriod = 0;
          for (const c of rows) {
            const ts = String(c.ticket_status || '').trim().toUpperCase();
            const stage = String(c.stage_id || '').trim().toUpperCase();
            const isRejected = ts === 'REJECTED';
            const isClosed = ts === 'RESOLVED_CLOSED' || stage === 'C06';
            const isInPeriod = inPeriodDate(c.created_at);
            if (isInPeriod) {
              total++;
              newInPeriod++;
              if (isClosed) closed++;
            }
            if (!isRejected && !isClosed) {
              open++;
              if (c.sla_deadline && Date.parse(c.sla_deadline) < nowMs) breached++;
            }
          }
          moduleSummaries.complaints = { total, open, closed, breached, newInPeriod };
        }),

        safeTask('callCenter', async () => {
          const { data: roleRows } = await supabase
            .from('user_roles')
            .select('user_id')
            .eq('tenant_id', effectiveTenantId)
            .limit(2000);
          const tenantUserIds = (roleRows || []).map(r => r.user_id).filter(Boolean);
          if (!tenantUserIds.length) return;
          const { data: agents } = await supabase
            .from('call_agents')
            .select('id')
            .in('user_id', tenantUserIds)
            .limit(1000);
          const agentIds = (agents || []).map(a => a.id).filter(Boolean);
          if (!agentIds.length) return;
          let cQ = supabase
            .from('call_sessions')
            .select('id, status, talk_duration_sec, created_at')
            .in('agent_id', agentIds);
          if (rangeStartIso) cQ = cQ.gte('created_at', rangeStartIso);
          if (rangeEndIso) cQ = cQ.lte('created_at', rangeEndIso);
          const { data, error } = await cQ.limit(5000);
          if (error) return;
          let totalCalls = 0, answered = 0, missed = 0, totalSec = 0;
          for (const s of (data || [])) {
            totalCalls++;
            const st = String(s.status || '').toLowerCase();
            const dur = Number(s.talk_duration_sec) || 0;
            totalSec += dur;
            if (dur > 0 || ['completed', 'answered', 'in-progress', 'connected'].some(k => st.includes(k))) {
              answered++;
            } else if (!['ringing', 'initiated', 'dialing', 'queued'].some(k => st.includes(k))) {
              missed++;
            }
          }
          moduleSummaries.callCenter = {
            totalCalls,
            answered,
            missed,
            talkMinutes: Math.round(totalSec / 60)
          };
        }),

        safeTask('fieldForce', async () => {
          let fQuery = supabase
            .from('field_tasks')
            .select('id, status, scheduled_start_time, created_at');
          fQuery = effectiveTenantId === '00000000-0000-0000-0000-000000000001'
            ? fQuery.or(`tenant_id.eq.${effectiveTenantId},and(tenant_id.is.null,company.ilike.%swan%),and(tenant_id.is.null,company.ilike.%nsmlr%),and(tenant_id.is.null,company.ilike.%nstl%),and(tenant_id.is.null,company.ilike.%tnt00002%)`)
            : fQuery.eq('tenant_id', effectiveTenantId);
          const { data } = await fQuery.limit(3000);
          let total = 0, active = 0, completed = 0, overdue = 0;
          for (const t of (data || [])) {
            const st = String(t.status || '').toUpperCase();
            const isActive = ['SCHEDULED', 'PENDING', 'IN_PROGRESS', 'IN_TRANSIT'].includes(st);
            const isDone = st === 'COMPLETED';
            const inPer = inPeriodDate(t.scheduled_start_time || t.created_at);
            if (isActive) {
              active++;
              if (t.scheduled_start_time && Date.parse(t.scheduled_start_time) < nowMs) overdue++;
            }
            if (isDone && inPer) completed++;
            if (isActive || inPer) total++;
          }
          moduleSummaries.fieldForce = { total, active, completed, overdue };
        }),

        safeTask('taskPlanner', async () => {
          const { data } = await supabase
            .from('task_planner_items')
            .select('id, status, planned_date, created_at')
            .eq('tenant_id', effectiveTenantId)
            .limit(3000);
          let total = 0, open = 0, completed = 0, carriedForward = 0;
          for (const item of (data || [])) {
            const st = String(item.status || '').toUpperCase();
            if (st === 'CANCELLED') continue;
            const isOpen = ['PLANNED', 'IN_PROGRESS', 'CARRIED_FORWARD'].includes(st);
            const isDone = st === 'COMPLETED' || st === 'DONE';
            const inPer = inPeriodDate(item.planned_date || item.created_at);
            if (isOpen || inPer) {
              total++;
              if (isOpen) open++;
              if (isDone) completed++;
              if (st === 'CARRIED_FORWARD') carriedForward++;
            }
          }
          moduleSummaries.taskPlanner = { total, open, completed, carriedForward };
        }),

        safeTask('financeGst', async () => {
          const { data } = await supabase
            .from('fin_documents')
            .select('id, doc_type, status, total_amount, doc_date')
            .eq('tenant_id', effectiveTenantId)
            .limit(3000);
          let docsInPeriod = 0, salesValue = 0, pendingCount = 0;
          for (const d of (data || [])) {
            const st = String(d.status || '').toUpperCase();
            const dt = String(d.doc_type || '').toUpperCase();
            if (st === 'CANCELLED' || st === 'REVERSED') continue;
            if (['DRAFT', 'POSTED', 'PARTIALLY_PAID'].includes(st)) pendingCount++;
            if (inPeriodDate(d.doc_date)) {
              docsInPeriod++;
              if (dt.includes('SALES') || dt.includes('INVOICE')) {
                salesValue += Number(d.total_amount) || 0;
              }
            }
          }
          moduleSummaries.financeGst = {
            docsInPeriod,
            salesValue: Math.round(salesValue * 100) / 100,
            pendingCount
          };
        }),

        safeTask('complianceAssets', async () => {
          const [compRes, assetRes] = await Promise.all([
            supabase
              .from('compliance_items')
              .select('id, workflow_status, expiry_date')
              .eq('tenant_id', effectiveTenantId)
              .eq('is_archived', false)
              .limit(3000),
            supabase
              .from('company_assets')
              .select('id', { count: 'exact', head: true })
              .eq('tenant_id', effectiveTenantId)
              .eq('is_archived', false)
          ]);
          let activeCompliances = 0, expiringSoon = 0, expired = 0;
          for (const ci of (compRes.data || [])) {
            const ws = String(ci.workflow_status || '').toUpperCase();
            if (ws === 'ARCHIVED') continue;
            activeCompliances++;
            const expDay = toISTDateStr(ci.expiry_date);
            if (ws === 'EXPIRED' || (expDay && expDay < todayIST)) {
              expired++;
            } else if (expDay && expDay >= todayIST && expDay <= soonDateIST) {
              expiringSoon++;
            }
          }
          moduleSummaries.complianceAssets = {
            activeCompliances,
            expiringSoon,
            expired,
            totalAssets: assetRes?.count || 0
          };
        })
      ]);
    } catch (e) {
      console.warn('All-module executive summaries warning:', e.message);
    }

    return {
      success: true,
      data: { attendanceSummary, checklistSummary, recruitmentSummary, moduleSummaries, date: useDate }
    };
  } catch (error) {
    console.error('getDashboardSummaries error:', error);
    return {
      success: false,
      error: error.message,
      data: {
        attendanceSummary: { records: [] },
        checklistSummary: { items: [], slotCompletionMap: {} },
        recruitmentSummary: {},
        moduleSummaries: {
          partyMaster: { total: 0, active: 0, onboarding: 0, newInPeriod: 0 },
          orderDesk: { callsLogged: 0, ordersPlaced: 0, callbacks: 0, conversionRate: 0, dueSchedule: 0 },
          orderPipeline: { ordersBooked: 0, bookedValue: 0, openOrders: 0, deliveredOrders: 0 },
          complaints: { total: 0, open: 0, closed: 0, breached: 0, newInPeriod: 0 },
          callCenter: { totalCalls: 0, answered: 0, missed: 0, talkMinutes: 0 },
          fieldForce: { total: 0, active: 0, completed: 0, overdue: 0 },
          taskPlanner: { total: 0, open: 0, completed: 0, carriedForward: 0 },
          financeGst: { docsInPeriod: 0, salesValue: 0, pendingCount: 0 },
          complianceAssets: { activeCompliances: 0, expiringSoon: 0, expired: 0, totalAssets: 0 }
        }
      }
    };
  }
}

