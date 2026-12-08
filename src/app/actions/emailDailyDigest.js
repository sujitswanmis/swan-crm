'use server';

import { createClient as createSupabaseClient } from '@supabase/supabase-js';
import { dispatchEmailTemplateDirect } from './emailConfig';
import { resolvePublicTrackingOrigin } from '@/utils/emailTemplateCompiler';
import { requireAdminUser, requireAdminOrTrustedJob } from '@/lib/serverAuthGuard';

const cleanIlike = (s) => String(s || '').replace(/[%_,().\\*]/g, '').trim();

function getDigestStorageKey(companyOrTenantId = '') {
  const norm = String(companyOrTenantId || '').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '_');
  if (!norm || norm === 'default' || norm === 'supuja_creations' || norm === 'e7d483b2-3fcb-4eb2-9d39-e932b7bb5ff4') {
    return 'messaging_email_daily_digest';
  }
  return `messaging_email_daily_digest_${norm}`;
}

async function readDigestStore(supabase, storageKey) {
  const { data } = await supabase
    .from('system_settings')
    .select('value')
    .eq('key', storageKey)
    .maybeSingle();
  const val = data?.value && typeof data.value === 'object' ? data.value : {};
  return {
    settings: sanitizeDigestSettings({ ...DEFAULT_DAILY_DIGEST_SETTINGS, ...(val.settings || {}) }),
    sent_keys: Array.isArray(val.sent_keys) ? val.sent_keys : [],
    last_run: val.last_run || null
  };
}

async function writeDigestStore(supabase, storageKey, companyOrTenantId, storeData) {
  await supabase.from('system_settings').upsert({
    key: storageKey,
    value: {
      companyOrTenantId: companyOrTenantId || '',
      settings: storeData.settings,
      sent_keys: (storeData.sent_keys || []).slice(-1500),
      last_run: storeData.last_run || null,
      updated_at: new Date().toISOString()
    },
    updated_at: new Date().toISOString()
  }, { onConflict: 'key' });
}

const DEFAULT_DAILY_DIGEST_SETTINGS = {
  enabled: false,
  morning_enabled: true,
  morning_time_ist: '09:00',
  evening_enabled: true,
  evening_time_ist: '19:00',
  include_delegation: true,
  include_leads: true,
  include_task_planner: true,
  include_checklist: true,
  include_overdue: true,
  skip_if_empty: true,
  smtp_account_id: ''
};

const getAdminClient = () => {
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
    return null;
  }
  return createSupabaseClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY
  );
};

function sanitizeDigestSettings(raw = {}) {
  const cleanTime = (val, fallback) => {
    const s = String(val || '').trim();
    return /^\d{2}:\d{2}$/.test(s) ? s : fallback;
  };
  return {
    enabled: raw.enabled === true,
    morning_enabled: raw.morning_enabled !== false,
    morning_time_ist: cleanTime(raw.morning_time_ist, '09:00'),
    evening_enabled: raw.evening_enabled !== false,
    evening_time_ist: cleanTime(raw.evening_time_ist, '19:00'),
    include_delegation: raw.include_delegation !== false,
    include_leads: raw.include_leads !== false,
    include_task_planner: raw.include_task_planner !== false,
    include_checklist: raw.include_checklist !== false,
    include_overdue: raw.include_overdue !== false,
    skip_if_empty: raw.skip_if_empty !== false,
    smtp_account_id: String(raw.smtp_account_id || '').trim()
  };
}

function getIstNowParts(date = new Date()) {
  const ymdFmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' });
  const timeFmt = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  });
  const displayFmt = new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    weekday: 'short',
    day: '2-digit',
    month: 'short',
    year: 'numeric'
  });

  const tomorrowDate = new Date(date.getTime() + 86400000);
  const ymd = ymdFmt.format(date);
  const tomorrowYmd = ymdFmt.format(tomorrowDate);
  const hhmm = timeFmt.format(date);
  const [hh, mm] = hhmm.split(':').map(Number);
  const minutesOfDay = (Number.isFinite(hh) ? hh : 0) * 60 + (Number.isFinite(mm) ? mm : 0);

  return {
    ymd,
    tomorrowYmd,
    hhmm,
    minutesOfDay,
    displayDate: displayFmt.format(date),
    tomorrowDisplayDate: displayFmt.format(tomorrowDate)
  };
}

function toIstYmd(raw) {
  if (!raw) return '';
  const s = String(raw).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const ms = Date.parse(s);
  if (!Number.isFinite(ms)) return '';
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(ms));
  } catch {
    return '';
  }
}

function formatIstShortTime(raw) {
  if (!raw) return '';
  const s = String(raw).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const ms = Date.parse(s);
  if (!Number.isFinite(ms)) return s;
  try {
    return new Date(ms).toLocaleString('en-IN', {
      timeZone: 'Asia/Kolkata',
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit'
    });
  } catch {
    return s;
  }
}

function parseHhmmToMinutes(hhmm, fallback = 540) {
  const m = String(hhmm || '').match(/^(\d{2}):(\d{2})$/);
  if (!m) return fallback;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h < 0 || h > 23 || min < 0 || min > 59) return fallback;
  return h * 60 + min;
}

function isValidEmail(val) {
  const s = String(val || '').trim();
  return Boolean(s && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s));
}

function escapeHtml(val) {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function parseChecklistAssignedEmails(description = '') {
  const emails = new Set();
  const str = String(description || '');
  const metaMatch = str.match(/<!--__SWAN_SCHEDULE_META__([\s\S]*?)__END_META__-->/);
  if (metaMatch) {
    try {
      const meta = JSON.parse(metaMatch[1]);
      const raw = meta.assigned_employee_email || meta.assigned_emails || '';
      if (Array.isArray(raw)) {
        raw.forEach(e => {
          const clean = String(e || '').trim().toLowerCase();
          if (isValidEmail(clean)) emails.add(clean);
        });
      } else {
        String(raw)
          .split(/[,\s;]+/)
          .forEach(e => {
            const clean = String(e || '').trim().toLowerCase();
            if (isValidEmail(clean)) emails.add(clean);
          });
      }
    } catch {}
  }
  return Array.from(emails);
}

async function resolveTenantUuidIfNeeded(supabase, companyOrTenantId) {
  const raw = String(companyOrTenantId || '').trim();
  if (!raw || raw.toLowerCase() === 'all' || raw.toLowerCase() === 'default') return null;
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(raw)) {
    return raw;
  }
  try {
    const safeRaw = cleanIlike(raw);
    if (!safeRaw) return null;
    const { data } = await supabase
      .from('tenants')
      .select('id, name, tenant_code')
      .or(`name.ilike.%${safeRaw}%,tenant_code.ilike.%${safeRaw}%`)
      .limit(1)
      .maybeSingle();
    return data?.id || null;
  } catch {
    return null;
  }
}

async function collectWorkspaceDigestBuckets({
  supabase,
  tenantId = null,
  companyOrTenantId = '',
  mode = 'morning',
  settings = DEFAULT_DAILY_DIGEST_SETTINGS
}) {
  const nowParts = getIstNowParts(new Date());
  const todayIST = nowParts.ymd;
  const targetYmd = mode === 'evening' ? nowParts.tomorrowYmd : todayIST;
  const targetDateLabel = mode === 'evening' ? nowParts.tomorrowDisplayDate : nowParts.displayDate;

  const effectiveTenantId = tenantId || (await resolveTenantUuidIfNeeded(supabase, companyOrTenantId));
  const companyNorm = String(companyOrTenantId || '').trim().toLowerCase();
  const filterByCompanyText = Boolean(
    companyNorm &&
    companyNorm !== 'all' &&
    companyNorm !== 'default' &&
    companyNorm !== 'supuja creations' &&
    !effectiveTenantId
  );

  // 1. Load active employees from user_roles
  let userQ = supabase
    .from('user_roles')
    .select('id, user_id, email, emp_official_mail_id, emp_name, name, role, emp_department, department, company, branch_name, tenant_id, emp_status, status');
  if (effectiveTenantId) {
    userQ = userQ.eq('tenant_id', effectiveTenantId);
  }
  const { data: userRows } = await userQ;

  const buckets = new Map();
  const byUserId = new Map();
  const byEmail = new Map();
  const byName = new Map();

  for (const u of userRows || []) {
    const empSt = String(u.emp_status || u.status || 'Active').toLowerCase();
    if (empSt.includes('inactive') || empSt.includes('resign') || empSt.includes('terminated')) continue;
    if (filterByCompanyText) {
      const compHay = `${u.company || ''} ${u.branch_name || ''}`.toLowerCase();
      if (compHay && !compHay.includes(companyNorm) && !companyNorm.includes(compHay.trim())) continue;
    }

    const officialEmail = isValidEmail(u.emp_official_mail_id) ? u.emp_official_mail_id.trim().toLowerCase() : '';
    const loginEmail = isValidEmail(u.email) ? u.email.trim().toLowerCase() : '';
    const primaryEmail = officialEmail || loginEmail;
    if (!primaryEmail) continue;

    const bucketKey = primaryEmail;
    if (!buckets.has(bucketKey)) {
      buckets.set(bucketKey, {
        key: bucketKey,
        userId: u.user_id || u.id || null,
        name: u.emp_name || u.name || primaryEmail,
        email: primaryEmail,
        loginEmail: loginEmail || primaryEmail,
        company: u.company || companyOrTenantId || 'SuPuja Creations',
        delegation: [],
        leads: [],
        planner: [],
        checklist: []
      });
    }
    const bucket = buckets.get(bucketKey);
    if (u.user_id) byUserId.set(String(u.user_id), bucket);
    if (u.id) byUserId.set(String(u.id), bucket);
    if (officialEmail) byEmail.set(officialEmail, bucket);
    if (loginEmail) byEmail.set(loginEmail, bucket);
    const n1 = String(u.emp_name || '').trim().toLowerCase();
    const n2 = String(u.name || '').trim().toLowerCase();
    if (n1) byName.set(n1, bucket);
    if (n2) byName.set(n2, bucket);
  }

  const findBucket = ({ id = null, email = null, name = null }) => {
    if (id && byUserId.has(String(id))) return byUserId.get(String(id));
    if (email) {
      const em = String(email).trim().toLowerCase();
      if (byEmail.has(em)) return byEmail.get(em);
    }
    if (name) {
      const nm = String(name).trim().toLowerCase();
      if (byName.has(nm)) return byName.get(nm);
    }
    return null;
  };

  // 2. Delegation Tasks
  if (settings.include_delegation !== false) {
    try {
      let dq = supabase
        .from('delegation_tasks')
        .select('id, tenant_id, task_code, title, priority, status, deadline, assigned_to_id, assigned_to_email, assigned_to_name, delegated_by_name')
        .not('status', 'in', '("COMPLETED","CANCELLED")')
        .order('deadline', { ascending: true })
        .limit(400);
      if (effectiveTenantId) dq = dq.eq('tenant_id', effectiveTenantId);
      const { data: tasks } = await dq;

      for (const t of tasks || []) {
        const dueYmd = toIstYmd(t.deadline);
        if (!dueYmd) continue;
        const isOverdue = dueYmd < todayIST;
        const isTargetDue = dueYmd === targetYmd;
        const isPendingBetween = mode === 'evening' && dueYmd === todayIST && settings.include_overdue !== false;
        if (!isTargetDue && !(settings.include_overdue !== false && (isOverdue || isPendingBetween))) continue;

        const bucket = findBucket({
          id: t.assigned_to_id,
          email: t.assigned_to_email,
          name: t.assigned_to_name
        });
        if (!bucket) continue;

        bucket.delegation.push({
          id: t.id,
          code: t.task_code || 'TASK',
          title: t.title || 'Delegated Task',
          priority: t.priority || 'P4',
          status: t.status || 'PENDING',
          dueText: formatIstShortTime(t.deadline) || dueYmd,
          delegatedBy: t.delegated_by_name || 'Team',
          isOverdue
        });
      }
    } catch (e) {
      console.warn('[dailyDigest] Delegation query warning:', e?.message);
    }
  }

  // 3. Lead Follow-ups
  if (settings.include_leads !== false) {
    try {
      let lq = supabase
        .from('leads')
        .select('id, tenant_id, name, company, our_company, phone, assigned_to, follow_up_date, status, lead_ref_id, priority')
        .not('follow_up_date', 'is', null)
        .order('follow_up_date', { ascending: true })
        .limit(500);
      if (effectiveTenantId) lq = lq.eq('tenant_id', effectiveTenantId);
      const { data: leadsRows } = await lq;

      for (const l of leadsRows || []) {
        const stLower = String(l.status || '').toLowerCase();
        if (
          stLower.includes('lost') ||
          stLower.includes('closed') ||
          stLower.includes('junk') ||
          stLower.includes('transfer to party') ||
          stLower.startsWith('8;')
        ) {
          continue;
        }
        const fuYmd = toIstYmd(l.follow_up_date);
        if (!fuYmd) continue;
        const isOverdue = fuYmd < todayIST;
        const isTargetDue = fuYmd === targetYmd;
        const isTodayPending = mode === 'evening' && fuYmd === todayIST && settings.include_overdue !== false;
        if (!isTargetDue && !(settings.include_overdue !== false && (isOverdue || isTodayPending))) continue;

        const assigneeRaw = String(l.assigned_to || '').trim();
        if (!assigneeRaw) continue;
        const bucket = findBucket({
          id: assigneeRaw,
          email: assigneeRaw.includes('@') ? assigneeRaw : null,
          name: !assigneeRaw.includes('@') ? assigneeRaw : null
        });
        if (!bucket) continue;

        bucket.leads.push({
          id: l.id,
          refId: l.lead_ref_id || '',
          company: l.company || l.name || 'Lead Inquiry',
          contactName: l.name || '',
          phone: l.phone || '',
          stage: l.status || 'Follow Up',
          priority: l.priority || 'Normal',
          dueText: formatIstShortTime(l.follow_up_date) || fuYmd,
          isOverdue
        });
      }
    } catch (e) {
      console.warn('[dailyDigest] Leads query warning:', e?.message);
    }
  }

  // 4. Task Planner Items
  if (settings.include_task_planner !== false) {
    try {
      let pq = supabase
        .from('task_planner_items')
        .select('id, tenant_id, title, planned_date, time_slot_start, time_slot_end, priority, status, employee_id, employee_email, employee_name')
        .in('status', ['PLANNED', 'IN_PROGRESS', 'CARRIED_FORWARD'])
        .lte('planned_date', targetYmd)
        .order('planned_date', { ascending: true })
        .limit(400);
      if (effectiveTenantId) pq = pq.eq('tenant_id', effectiveTenantId);
      const { data: plannerRows } = await pq;

      for (const p of plannerRows || []) {
        const pYmd = toIstYmd(p.planned_date);
        if (!pYmd) continue;
        const isOverdue = pYmd < todayIST;
        const isTargetDue = pYmd === targetYmd;
        const isTodayPending = mode === 'evening' && pYmd === todayIST && settings.include_overdue !== false;
        if (!isTargetDue && !(settings.include_overdue !== false && (isOverdue || isTodayPending))) continue;

        const bucket = findBucket({
          id: p.employee_id,
          email: p.employee_email,
          name: p.employee_name
        });
        if (!bucket) continue;

        const slotStr = p.time_slot_start
          ? `${p.time_slot_start}${p.time_slot_end ? `–${p.time_slot_end}` : ''}`
          : pYmd;
        bucket.planner.push({
          id: p.id,
          title: p.title || 'Planned Task',
          priority: p.priority || 'P4',
          status: p.status || 'PLANNED',
          dueText: `${pYmd} (${slotStr})`,
          isOverdue
        });
      }
    } catch (e) {
      console.warn('[dailyDigest] Task Planner query warning:', e?.message);
    }
  }

  // 5. Checklist Templates Pending
  if (settings.include_checklist !== false) {
    try {
      let cq = supabase.from('checklist_templates').select('id, tenant_id, title, frequency, description, assigned_employee_email, is_active').eq('is_active', true).limit(300);
      if (effectiveTenantId) cq = cq.eq('tenant_id', effectiveTenantId);
      const [{ data: rawTpls }, { data: subs }] = await Promise.all([
        cq,
        supabase
          .from('checklist_submissions')
          .select('template_id, employee_email, period_key, status')
          .like('period_key', `${targetYmd}%`)
      ]);

      const completedSet = new Set();
      for (const s of subs || []) {
        if (s?.status === 'COMPLETED' && s.template_id && s.employee_email) {
          completedSet.add(`${s.template_id}::${String(s.employee_email).trim().toLowerCase()}`);
        }
      }

      for (const tpl of rawTpls || []) {
        const directEmails = String(tpl.assigned_employee_email || '')
          .split(/[,\s;]+/)
          .map(e => e.trim().toLowerCase())
          .filter(isValidEmail);
        const metaEmails = parseChecklistAssignedEmails(tpl.description);
        const assignedEmails = Array.from(new Set([...directEmails, ...metaEmails]));
        for (const em of assignedEmails) {
          const bucket = findBucket({ email: em });
          if (!bucket) continue;
          if (completedSet.has(`${tpl.id}::${bucket.loginEmail}`) || completedSet.has(`${tpl.id}::${bucket.email}`)) {
            continue;
          }
          bucket.checklist.push({
            id: tpl.id,
            title: tpl.title || 'Scheduled Checklist',
            frequency: tpl.frequency || 'DAILY',
            dueText: targetYmd
          });
        }
      }
    } catch (e) {
      console.warn('[dailyDigest] Checklist query warning:', e?.message);
    }
  }

  return {
    todayIST,
    targetYmd,
    targetDateLabel,
    buckets: Array.from(buckets.values())
  };
}

function renderDailyWorkDigestHtml({
  bucket,
  mode = 'morning',
  targetDateLabel,
  companyName = 'SuPuja Creations',
  appOrigin = '',
  isSamplePreview = false
}) {
  const baseHref = appOrigin || 'https://app.supujacreations.com';
  const totalCount =
    bucket.delegation.length +
    bucket.leads.length +
    bucket.planner.length +
    bucket.checklist.length;
  const overdueCount =
    bucket.delegation.filter(d => d.isOverdue).length +
    bucket.leads.filter(l => l.isOverdue).length +
    bucket.planner.filter(p => p.isOverdue).length;

  const isEvening = mode === 'evening';
  const bannerTitle = isEvening ? "Tomorrow's Upcoming Work Digest" : "Today's Work Schedule Digest";
  const bannerIcon = isEvening ? '🌙' : '☀️';
  const accentGrad = isEvening
    ? 'linear-gradient(135deg, #312e81 0%, #4f46e5 100%)'
    : 'linear-gradient(135deg, #1d4ed8 0%, #0284c7 100%)';

  const renderSectionHeader = (icon, title, count, linkPath, btnLabel) => `
    <tr>
      <td style="padding: 18px 24px 8px 24px;">
        <table width="100%" border="0" cellpadding="0" cellspacing="0">
          <tr>
            <td style="font-size: 15px; font-weight: 800; color: #0f172a;">
              ${icon} ${escapeHtml(title)} <span style="display:inline-block;background:#eff6ff;color:#1d4ed8;border:1px solid #bfdbfe;border-radius:999px;padding:1px 8px;font-size:11px;margin-left:6px;">${count}</span>
            </td>
            <td align="right">
              <a href="${baseHref}${linkPath}" target="_blank" style="font-size:12px;font-weight:700;color:#2563eb;text-decoration:none;">${escapeHtml(btnLabel)} &rarr;</a>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  `;

  let sectionsHtml = '';

  if (bucket.delegation.length > 0) {
    sectionsHtml += renderSectionHeader('📋', 'Delegation Tasks', bucket.delegation.length, '/delegation', 'Open Delegation');
    sectionsHtml += `
    <tr>
      <td style="padding: 0 24px 8px 24px;">
        <table width="100%" border="0" cellpadding="8" cellspacing="0" style="border: 1px solid #e2e8f0; border-radius: 8px; border-collapse: collapse; font-size: 12.5px;">
          <thead>
            <tr style="background-color: #f8fafc; color: #475569; text-align: left; border-bottom: 1px solid #e2e8f0;">
              <th style="padding:8px 10px;">Code</th>
              <th style="padding:8px 10px;">Task</th>
              <th style="padding:8px 10px;">Priority</th>
              <th style="padding:8px 10px;">Deadline (IST)</th>
            </tr>
          </thead>
          <tbody>
            ${bucket.delegation.slice(0, 25).map(d => `
              <tr style="border-bottom: 1px solid #f1f5f9;">
                <td style="padding:8px 10px;font-family:monospace;font-weight:700;color:#334155;white-space:nowrap;">${escapeHtml(d.code)}</td>
                <td style="padding:8px 10px;color:#0f172a;font-weight:600;">${escapeHtml(d.title)}<div style="font-size:11px;color:#64748b;font-weight:400;">By ${escapeHtml(d.delegatedBy)}</div></td>
                <td style="padding:8px 10px;"><span style="background:${['P1', 'P2', 'URGENT', 'HIGH'].includes(String(d.priority).toUpperCase()) ? '#fee2e2;color:#b91c1c' : '#e0f2fe;color:#0369a1'};padding:2px 7px;border-radius:999px;font-size:11px;font-weight:700;">${escapeHtml(d.priority)}</span></td>
                <td style="padding:8px 10px;white-space:nowrap;color:${d.isOverdue ? '#dc2626' : '#334155'};font-weight:${d.isOverdue ? '700' : '500'};">${d.isOverdue ? '⚠️ Overdue: ' : ''}${escapeHtml(d.dueText)}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </td>
    </tr>`;
  }

  if (bucket.leads.length > 0) {
    sectionsHtml += renderSectionHeader('🎯', 'Lead Follow-ups Scheduled', bucket.leads.length, '/leads', 'Open Leads');
    sectionsHtml += `
    <tr>
      <td style="padding: 0 24px 8px 24px;">
        <table width="100%" border="0" cellpadding="8" cellspacing="0" style="border: 1px solid #e2e8f0; border-radius: 8px; border-collapse: collapse; font-size: 12.5px;">
          <thead>
            <tr style="background-color: #f8fafc; color: #475569; text-align: left; border-bottom: 1px solid #e2e8f0;">
              <th style="padding:8px 10px;">Lead / Firm</th>
              <th style="padding:8px 10px;">Stage</th>
              <th style="padding:8px 10px;">Contact</th>
              <th style="padding:8px 10px;">Follow-up (IST)</th>
            </tr>
          </thead>
          <tbody>
            ${bucket.leads.slice(0, 25).map(l => `
              <tr style="border-bottom: 1px solid #f1f5f9;">
                <td style="padding:8px 10px;color:#0f172a;font-weight:600;">${escapeHtml(l.company)}${l.refId ? ` <span style="font-size:11px;color:#64748b;font-weight:500;">(${escapeHtml(l.refId)})</span>` : ''}</td>
                <td style="padding:8px 10px;color:#475569;font-size:11.5px;">${escapeHtml(l.stage)}</td>
                <td style="padding:8px 10px;font-family:monospace;font-size:11.5px;color:#334155;">${escapeHtml(l.phone || '—')}</td>
                <td style="padding:8px 10px;white-space:nowrap;color:${l.isOverdue ? '#dc2626' : '#0f172a'};font-weight:${l.isOverdue ? '700' : '600'};">${l.isOverdue ? '⚠️ Overdue: ' : ''}${escapeHtml(l.dueText)}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </td>
    </tr>`;
  }

  if (bucket.planner.length > 0) {
    sectionsHtml += renderSectionHeader('🗓️', 'Task Planner Slots', bucket.planner.length, '/task_planner', 'Open Planner');
    sectionsHtml += `
    <tr>
      <td style="padding: 0 24px 8px 24px;">
        <table width="100%" border="0" cellpadding="8" cellspacing="0" style="border: 1px solid #e2e8f0; border-radius: 8px; border-collapse: collapse; font-size: 12.5px;">
          <tbody>
            ${bucket.planner.slice(0, 20).map(p => `
              <tr style="border-bottom: 1px solid #f1f5f9;">
                <td style="padding:7px 10px;color:#0f172a;font-weight:600;">${escapeHtml(p.title)}</td>
                <td style="padding:7px 10px;text-align:right;white-space:nowrap;color:${p.isOverdue ? '#dc2626' : '#475569'};">${p.isOverdue ? '⚠️ Overdue: ' : ''}${escapeHtml(p.dueText)}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </td>
    </tr>`;
  }

  if (bucket.checklist.length > 0) {
    sectionsHtml += renderSectionHeader('✅', 'Pending Checklists', bucket.checklist.length, '/checklist', 'Open Checklist');
    sectionsHtml += `
    <tr>
      <td style="padding: 0 24px 12px 24px;">
        <table width="100%" border="0" cellpadding="8" cellspacing="0" style="border: 1px solid #e2e8f0; border-radius: 8px; border-collapse: collapse; font-size: 12.5px;">
          <tbody>
            ${bucket.checklist.slice(0, 20).map(c => `
              <tr style="border-bottom: 1px solid #f1f5f9;">
                <td style="padding:7px 10px;color:#0f172a;font-weight:600;">${escapeHtml(c.title)}</td>
                <td style="padding:7px 10px;text-align:right;"><span style="background:#f1f5f9;color:#475569;padding:2px 8px;border-radius:999px;font-size:11px;font-weight:600;">${escapeHtml(c.frequency)}</span></td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </td>
    </tr>`;
  }

  const subject = `📋 ${isEvening ? "Tomorrow's" : "Today's"} Schedule (${targetDateLabel}): ${totalCount} Pending Item(s) — ${companyName}`;
  const text = `Hello ${bucket.name},\n\n${bannerTitle} for ${targetDateLabel} (IST):\n- Delegation Tasks: ${bucket.delegation.length}\n- Lead Follow-ups: ${bucket.leads.length}\n- Task Planner: ${bucket.planner.length}\n- Checklist Items: ${bucket.checklist.length}\n${overdueCount > 0 ? `- Overdue Included: ${overdueCount}\n` : ''}\nPlease open CRM (${baseHref}) to update your tasks.`;

  const html = `<!DOCTYPE html>
<html lang="en">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"><title>${escapeHtml(subject)}</title></head>
<body style="margin:0;padding:0;background-color:#f1f5f9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">
  <table width="100%" border="0" cellpadding="0" cellspacing="0" bgcolor="#f1f5f9" style="padding:20px 10px;">
    <tr>
      <td align="center">
        <table width="100%" border="0" cellpadding="0" cellspacing="0" style="max-width:640px;background-color:#ffffff;border-radius:14px;overflow:hidden;border:1px solid #e2e8f0;box-shadow:0 4px 16px rgba(0,0,0,0.06);">
          <tr>
            <td style="background:${accentGrad};padding:24px;color:#ffffff;">
              <div style="font-size:12px;font-weight:700;opacity:0.9;letter-spacing:0.4px;text-transform:uppercase;">${escapeHtml(companyName)} • Consolidated Daily Work Digest</div>
              <h1 style="margin:6px 0 4px 0;font-size:21px;font-weight:800;color:#ffffff;">${bannerIcon} ${escapeHtml(bannerTitle)}</h1>
              <div style="font-size:13px;color:#e0f2fe;">Date: <strong>${escapeHtml(targetDateLabel)} (IST)</strong> • Hello <strong>${escapeHtml(bucket.name)}</strong></div>
            </td>
          </tr>
          ${isSamplePreview ? `
          <tr>
            <td style="padding:10px 24px;background-color:#fffbeb;border-bottom:1px solid #fde68a;font-size:12px;color:#92400e;font-weight:600;">
              ℹ️ Sample Preview — Currently you have 0 live scheduled items for ${escapeHtml(targetDateLabel)}, so realistic sample rows are displayed below.
            </td>
          </tr>` : ''}
          <tr>
            <td style="padding:16px 24px 4px 24px;">
              <table width="100%" border="0" cellpadding="6" cellspacing="0">
                <tr>
                  <td width="25%" align="center" style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:10px;">
                    <div style="font-size:18px;font-weight:800;color:#2563eb;">${bucket.delegation.length}</div>
                    <div style="font-size:11px;color:#64748b;font-weight:600;">Delegation</div>
                  </td>
                  <td width="4"></td>
                  <td width="25%" align="center" style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:10px;">
                    <div style="font-size:18px;font-weight:800;color:#059669;">${bucket.leads.length}</div>
                    <div style="font-size:11px;color:#64748b;font-weight:600;">Leads</div>
                  </td>
                  <td width="4"></td>
                  <td width="25%" align="center" style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:10px;">
                    <div style="font-size:18px;font-weight:800;color:#7c3aed;">${bucket.planner.length + bucket.checklist.length}</div>
                    <div style="font-size:11px;color:#64748b;font-weight:600;">Planner / Cl.</div>
                  </td>
                  <td width="4"></td>
                  <td width="25%" align="center" style="background:${overdueCount > 0 ? '#fef2f2' : '#f8fafc'};border:1px solid ${overdueCount > 0 ? '#fecaca' : '#e2e8f0'};border-radius:8px;padding:10px;">
                    <div style="font-size:18px;font-weight:800;color:${overdueCount > 0 ? '#dc2626' : '#64748b'};">${overdueCount}</div>
                    <div style="font-size:11px;color:${overdueCount > 0 ? '#991b1b' : '#64748b'};font-weight:600;">Overdue</div>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          ${sectionsHtml}
          <tr>
            <td align="center" style="padding:18px 24px 24px 24px;">
              <a href="${baseHref}" target="_blank" style="display:inline-block;background-color:#2563eb;color:#ffffff;font-weight:700;font-size:14px;padding:12px 28px;border-radius:8px;text-decoration:none;">Open CRM Workspace &rarr;</a>
            </td>
          </tr>
          <tr>
            <td style="background-color:#f8fafc;padding:14px 24px;border-top:1px solid #e2e8f0;text-align:center;font-size:11.5px;color:#64748b;">
              Sent automatically as 1 consolidated summary email by <strong>${escapeHtml(companyName)}</strong> Email Digest Engine (IST).
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  return { subject, text, html, totalCount };
}

export async function getEmailDailyDigestSettings(companyOrTenantId = '') {
  await requireAdminUser({ allowModuleKeys: ['email_config'] });
  const supabase = getAdminClient();
  if (!supabase) {
    return {
      success: false,
      error: 'Database unavailable',
      settings: { ...DEFAULT_DAILY_DIGEST_SETTINGS }
    };
  }
  try {
    const storageKey = getDigestStorageKey(companyOrTenantId);
    const store = await readDigestStore(supabase, storageKey);
    return {
      success: true,
      settings: store.settings,
      lastRunMeta: store.last_run
    };
  } catch (err) {
    console.error('getEmailDailyDigestSettings error:', err);
    return {
      success: false,
      error: err.message || 'Could not load daily digest settings',
      settings: { ...DEFAULT_DAILY_DIGEST_SETTINGS }
    };
  }
}

export async function saveEmailDailyDigestSettings(settings = {}, companyOrTenantId = '') {
  await requireAdminUser({ allowModuleKeys: ['email_config'] });
  const supabase = getAdminClient();
  if (!supabase) return { success: false, error: 'Database unavailable' };
  try {
    const storageKey = getDigestStorageKey(companyOrTenantId);
    const existing = await readDigestStore(supabase, storageKey);
    const sanitized = sanitizeDigestSettings(settings);
    await writeDigestStore(supabase, storageKey, companyOrTenantId, {
      settings: sanitized,
      sent_keys: existing.sent_keys,
      last_run: existing.last_run
    });
    return {
      success: true,
      settings: sanitized,
      message: `Employee Daily Work Digest settings saved (${sanitized.enabled ? 'Active' : 'Paused'}).`
    };
  } catch (err) {
    console.error('saveEmailDailyDigestSettings error:', err);
    return { success: false, error: err.message || 'Could not save daily digest settings' };
  }
}

export async function sendTestDailyDigestEmail({
  recipientEmail,
  companyOrTenantId = '',
  tenantId = null,
  mode = 'evening',
  settingsOverride = null
} = {}) {
  await requireAdminUser({ allowModuleKeys: ['email_config'] });
  const supabase = getAdminClient();
  if (!supabase) return { success: false, error: 'Database unavailable' };
  if (!isValidEmail(recipientEmail)) {
    return { success: false, error: 'Please enter a valid recipient email address.' };
  }

  try {
    const cleanEmail = String(recipientEmail).trim().toLowerCase();
    const store = await readDigestStore(supabase, getDigestStorageKey(companyOrTenantId));
    const settings = sanitizeDigestSettings(settingsOverride || store.settings || DEFAULT_DAILY_DIGEST_SETTINGS);

    const { targetDateLabel, buckets } = await collectWorkspaceDigestBuckets({
      supabase,
      tenantId,
      companyOrTenantId,
      mode,
      settings
    });

    let targetBucket = buckets.find(
      b => b.email === cleanEmail || b.loginEmail === cleanEmail
    );

    if (!targetBucket) {
      targetBucket = {
        key: cleanEmail,
        name: cleanEmail.split('@')[0],
        email: cleanEmail,
        loginEmail: cleanEmail,
        company: companyOrTenantId || 'SuPuja Creations',
        delegation: [],
        leads: [],
        planner: [],
        checklist: []
      };
    }

    let usedSample = false;
    const liveTotal =
      targetBucket.delegation.length +
      targetBucket.leads.length +
      targetBucket.planner.length +
      targetBucket.checklist.length;

    if (liveTotal === 0) {
      usedSample = true;
      targetBucket = {
        ...targetBucket,
        delegation: [
          {
            id: 'sample-d1',
            code: 'DTSK-1042',
            title: 'Review monthly dealer distributor stock reconciliation',
            priority: 'P2',
            status: 'PENDING',
            dueText: `${targetDateLabel}, 11:00 AM`,
            delegatedBy: 'Operations HOD',
            isOverdue: false
          },
          {
            id: 'sample-d2',
            code: 'DTSK-1048',
            title: 'Submit weekly dispatch & pending spares summary',
            priority: 'P3',
            status: 'IN_PROGRESS',
            dueText: `${targetDateLabel}, 04:30 PM`,
            delegatedBy: 'Sales Coordinator',
            isOverdue: false
          }
        ],
        leads: [
          {
            id: 'sample-l1',
            refId: 'LD-8812',
            company: 'Shiva Agro Enterprises',
            contactName: 'Ramesh Verma',
            phone: '+91 98765 43210',
            stage: '04 - Follow Up Stage',
            priority: 'High',
            dueText: `${targetDateLabel}, 10:30 AM`,
            isOverdue: false
          },
          {
            id: 'sample-l2',
            refId: 'LD-8840',
            company: 'Kisan Tractors & Spares',
            contactName: 'Suresh Patel',
            phone: '+91 98111 22334',
            stage: '05 - Sales Process Stage',
            priority: 'Medium',
            dueText: `${targetDateLabel}, 03:00 PM`,
            isOverdue: false
          }
        ]
      };
    }

    const appOrigin = resolvePublicTrackingOrigin();
    const compiled = renderDailyWorkDigestHtml({
      bucket: targetBucket,
      mode,
      targetDateLabel,
      companyName: companyOrTenantId || 'SuPuja Creations',
      appOrigin,
      isSamplePreview: usedSample
    });

    const dispatchRes = await dispatchEmailTemplateDirect({
      recipientEmail: cleanEmail,
      smtpAccountId: settings.smtp_account_id || null,
      template: {
        id: `digest_test_${Date.now()}`,
        template_name: 'Employee Daily Work Digest (Test)',
        template_type: 'custom_html',
        design_preset: 'custom_html',
        subject: compiled.subject,
        html_content: compiled.html,
        message_body: compiled.text
      },
      data: {
        name: targetBucket.name,
        company: companyOrTenantId || 'SuPuja Creations',
        email: cleanEmail
      },
      companyOrTenantId,
      logMeta: {
        module_id: 'general',
        trigger_type: 'daily_digest_test',
        recipient_name: targetBucket.name,
        company: companyOrTenantId || 'All'
      }
    });

    if (!dispatchRes?.success) return dispatchRes;
    return {
      success: true,
      itemCount: compiled.totalCount,
      usedSample,
      message: usedSample
        ? `Sample digest preview sent to ${cleanEmail} (you had 0 live items for ${targetDateLabel}).`
        : `Live digest with ${compiled.totalCount} item(s) sent to ${cleanEmail}!`
    };
  } catch (err) {
    console.error('sendTestDailyDigestEmail error:', err);
    return { success: false, error: err.message || 'Failed to send test digest email' };
  }
}

export async function processDailyWorkDigestQueue({
  companyOrTenantId = null,
  forceSlot = null,
  maxPerRun = 60
} = {}) {
  await requireAdminOrTrustedJob({ allowModuleKeys: ['email_config'] });
  const supabase = getAdminClient();
  if (!supabase) return { success: false, error: 'Database unavailable' };

  const stats = {
    workspacesChecked: 0,
    emailsSent: 0,
    skippedEmpty: 0,
    skippedAlreadySent: 0,
    failed: 0
  };

  try {
    const nowParts = getIstNowParts(new Date());
    let q = supabase.from('system_settings').select('key, value');
    if (companyOrTenantId !== null) {
      q = q.eq('key', getDigestStorageKey(companyOrTenantId));
    } else {
      q = q.ilike('key', 'messaging_email_daily_digest%');
    }

    const { data: rawRows } = await q;
    let cfgRows = rawRows || [];
    if (cfgRows.length === 0 && forceSlot && companyOrTenantId !== null) {
      cfgRows = [{
        key: getDigestStorageKey(companyOrTenantId),
        value: {
          companyOrTenantId,
          settings: { ...DEFAULT_DAILY_DIGEST_SETTINGS },
          sent_keys: [],
          last_run: null
        }
      }];
    }
    const appOrigin = resolvePublicTrackingOrigin();

    for (const row of cfgRows) {
      const storeVal = row.value || {};
      const settings = sanitizeDigestSettings({ ...DEFAULT_DAILY_DIGEST_SETTINGS, ...(storeVal.settings || {}) });
      if (!forceSlot && !settings.enabled) continue;

      const companyKey = storeVal.companyOrTenantId !== undefined
        ? storeVal.companyOrTenantId
        : (row.key === 'messaging_email_daily_digest' ? '' : row.key.replace('messaging_email_daily_digest_', ''));
      stats.workspacesChecked++;

      const dueSlots = [];
      if (forceSlot === 'morning' || forceSlot === 'evening') {
        dueSlots.push(forceSlot);
      } else {
        if (settings.morning_enabled) {
          const mStart = parseHhmmToMinutes(settings.morning_time_ist, 540);
          if (nowParts.minutesOfDay >= mStart && nowParts.minutesOfDay <= mStart + 30) {
            dueSlots.push('morning');
          }
        }
        if (settings.evening_enabled) {
          const eStart = parseHhmmToMinutes(settings.evening_time_ist, 1140);
          if (nowParts.minutesOfDay >= eStart && nowParts.minutesOfDay <= eStart + 30) {
            dueSlots.push('evening');
          }
        }
      }

      if (dueSlots.length === 0) continue;

      const sentKeys = new Set(Array.isArray(storeVal.sent_keys) ? storeVal.sent_keys : []);
      let dirtySentKeys = false;

      for (const slot of dueSlots) {
        if (stats.emailsSent >= maxPerRun) break;
        const { targetDateLabel, buckets } = await collectWorkspaceDigestBuckets({
          supabase,
          companyOrTenantId: companyKey,
          mode: slot,
          settings
        });

        for (const bucket of buckets) {
          if (stats.emailsSent >= maxPerRun) break;
          const totalCount =
            bucket.delegation.length +
            bucket.leads.length +
            bucket.planner.length +
            bucket.checklist.length;

          if (totalCount === 0 && settings.skip_if_empty !== false) {
            stats.skippedEmpty++;
            continue;
          }

          const dedupeKey = `${nowParts.ymd}:${slot}:${bucket.email}`;
          if (sentKeys.has(dedupeKey)) {
            stats.skippedAlreadySent++;
            continue;
          }

          const compiled = renderDailyWorkDigestHtml({
            bucket,
            mode: slot,
            targetDateLabel,
            companyName: bucket.company || companyKey || 'SuPuja Creations',
            appOrigin,
            isSamplePreview: false
          });

          const res = await dispatchEmailTemplateDirect({
            recipientEmail: bucket.email,
            smtpAccountId: settings.smtp_account_id || null,
            template: {
              id: `digest_${slot}_${nowParts.ymd}`,
              template_name: `Daily Work Digest (${slot === 'evening' ? 'Tomorrow Preview' : 'Today'})`,
              template_type: 'custom_html',
              design_preset: 'custom_html',
              subject: compiled.subject,
              html_content: compiled.html,
              message_body: compiled.text
            },
            data: {
              name: bucket.name,
              company: bucket.company || companyKey || 'SuPuja Creations',
              email: bucket.email
            },
            companyOrTenantId: companyKey,
            logMeta: {
              module_id: 'general',
              trigger_type: `daily_digest_${slot}`,
              recipient_name: bucket.name,
              company: bucket.company || companyKey || 'All'
            }
          });

          if (res?.success) {
            sentKeys.add(dedupeKey);
            dirtySentKeys = true;
            stats.emailsSent++;
          } else {
            stats.failed++;
          }
        }
      }

      if (dirtySentKeys) {
        const freshStore = await readDigestStore(supabase, row.key);
        const mergedKeys = Array.from(new Set([...freshStore.sent_keys, ...sentKeys])).slice(-1500);
        await writeDigestStore(supabase, row.key, companyKey, {
          settings: freshStore.settings || settings,
          sent_keys: mergedKeys,
          last_run: {
            ranAt: new Date().toISOString(),
            istDate: nowParts.ymd,
            istTime: nowParts.hhmm,
            emailsSent: stats.emailsSent
          }
        });
      }
    }

    return { success: true, stats, executedAt: new Date().toISOString() };
  } catch (err) {
    console.error('processDailyWorkDigestQueue error:', err);
    return { success: false, error: err.message || 'Daily digest sweep failed', stats };
  }
}
