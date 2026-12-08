'use server';

import { createClient as createSupabaseClient } from '@supabase/supabase-js';
import { getEmailConfig, dispatchEmailTemplateDirect } from './emailConfig';
import { getSyncedDepartmentsList, getSyncedUserFilterOptions } from './whatsappCampaigns';
import {
  requireAuthenticatedUser,
  requireAdminUser,
  requireAdminOrTrustedJob,
  resolveScopedTenantId,
  assertSameTenantOrMaster,
} from '@/lib/serverAuthGuard';

const getAdminClient = () => {
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
    return null;
  }
  return createSupabaseClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY
  );
};

const DEFAULT_TENANT_ID = '00000000-0000-0000-0000-000000000001';

export async function getEmailSyncedDepartmentsList() {
  await requireAuthenticatedUser();
  return await getSyncedDepartmentsList();
}

export async function getEmailSyncedUserFilterOptions(opts = {}) {
  const actor = await requireAuthenticatedUser();
  return await getSyncedUserFilterOptions({
    ...opts,
    tenantId: resolveScopedTenantId(actor, opts?.tenantId),
  });
}

function getEmailCampaignStorageKey(companyOrTenantId = '') {
  const norm = String(companyOrTenantId || '').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '_');
  if (!norm || norm === 'default' || norm === 'supuja_creations' || norm === 'e7d483b2-3fcb-4eb2-9d39-e932b7bb5ff4') {
    return 'messaging_email_campaigns';
  }
  return `messaging_email_campaigns_${norm}`;
}

function normalizeBranchTag(branch) {
  if (!branch || branch === 'All' || branch.includes('Universal') || branch.includes('All Branches')) {
    return 'ALL';
  }
  const bLower = String(branch).toLowerCase().trim();
  if (bLower.includes('nsmlr') || bLower.includes('raian')) return 'NSMLR';
  if (bLower.includes('nstlp') || bLower.includes('paharuwal')) return 'NSTLP';
  if (bLower.includes('headquarters') || bLower.includes('nsg') || bLower.includes('main')) return 'NSG';
  if (bLower.includes('nse1') || bLower.includes('enterprises - 1')) return 'NSE1';
  if (bLower.includes('nse2') || bLower.includes('enterprises - 2')) return 'NSE2';
  if (bLower.includes('nse3') || bLower.includes('enterprises - 3')) return 'NSE3';
  if (bLower.includes('nse4') || bLower.includes('enterprises - 4')) return 'NSE4';
  if (bLower.includes('autocomp') || bLower.includes('nsacpl')) return 'NSACPL1';
  return branch.trim();
}

function normalizeSubFilterInput(subFilter) {
  if (!subFilter) return 'ALL';
  if (Array.isArray(subFilter)) {
    if (subFilter.length > 0 && typeof subFilter[0] === 'object' && subFilter[0] !== null && 'field' in subFilter[0]) {
      const activeRules = subFilter.filter(r => r && r.field && Array.isArray(r.values) && r.values.length > 0);
      return activeRules.length > 0 ? activeRules : 'ALL';
    }
    return subFilter;
  }
  if (typeof subFilter === 'string') {
    const trimmed = subFilter.trim();
    if (trimmed.startsWith('[') && trimmed.endsWith(']')) {
      try {
        const parsed = JSON.parse(trimmed);
        if (Array.isArray(parsed) && parsed.length > 0 && typeof parsed[0] === 'object' && parsed[0] !== null && 'field' in parsed[0]) {
          const activeRules = parsed.filter(r => r && r.field && Array.isArray(r.values) && r.values.length > 0);
          return activeRules.length > 0 ? activeRules : 'ALL';
        }
        return parsed;
      } catch {}
    }
    return trimmed;
  }
  return subFilter;
}

function sanitizePgPattern(val) {
  const s = String(val || '').trim().replace(/"/g, '');
  return /[(),]/.test(s) ? `"%${s}%"` : `%${s}%`;
}

function sanitizePgExact(val) {
  const s = String(val || '').trim().replace(/"/g, '');
  return /[(),]/.test(s) ? `"${s}"` : s;
}

function applyMultiSourceFieldFilter(query, cols = [], jsonKeys = [], values = [], condition = 'IN') {
  const isNegated = condition === 'NOT_IN' || condition === 'NOT IN';
  const isExact = condition === 'EQUALS';

  if (isNegated) {
    values.forEach(v => {
      const pat = isExact ? sanitizePgExact(v) : sanitizePgPattern(v);
      cols.forEach(col => { query = query.or(`${col}.is.null,${col}.not.ilike.${pat}`); });
      jsonKeys.forEach(jk => { query = query.or(`module_access->>${jk}.is.null,module_access->>${jk}.not.ilike.${pat}`); });
    });
    return query;
  }

  const clauses = [];
  values.forEach(v => {
    const valStr = isExact ? sanitizePgExact(v) : sanitizePgPattern(v);
    cols.forEach(col => clauses.push(`${col}.ilike.${valStr}`));
    jsonKeys.forEach(jk => clauses.push(`module_access->>${jk}.ilike.${valStr}`));
  });
  if (clauses.length > 0) query = query.or(Array.from(new Set(clauses)).join(','));
  return query;
}

function isValidEmailStr(val) {
  const s = String(val || '').trim();
  return Boolean(s && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s));
}

function extractPartyMeta(businessNature) {
  const str = String(businessNature || '');
  if (!str.includes('SWAN_PARTY_META:')) return {};
  try {
    return JSON.parse(str.replace(/^.*?SWAN_PARTY_META:/, '').trim());
  } catch {
    return {};
  }
}

function applyEmailAudienceSubFilter(query, audienceType, subFilter) {
  if (!subFilter) return query;
  const normalized = normalizeSubFilterInput(subFilter);
  if (normalized === 'ALL') return query;

  if (!Array.isArray(normalized) || normalized.length === 0 || typeof normalized[0] !== 'object' || !('field' in normalized[0])) {
    return query;
  }

  for (const rule of normalized) {
    const field = String(rule.field || '').toLowerCase().trim();
    const condition = String(rule.condition || 'IN').toUpperCase().trim();
    const values = Array.isArray(rule.values) ? rule.values.filter(Boolean) : [rule.values].filter(Boolean);
    if (values.length === 0) continue;

    if (audienceType === 'leads') {
      if (field === 'status' || field === 'stage') {
        const stageClauses = [];
        values.forEach(v => {
          const vStr = String(v).toLowerCase();
          if (vStr.includes('01') || vStr.includes('new')) stageClauses.push('status.ilike.1;%', 'status.ilike.%New Stage%', 'status.eq.None', 'status.is.null', 'status.eq.');
          else if (vStr.includes('02') || vStr.includes('contact')) stageClauses.push('status.ilike.2;%', 'status.ilike.%Contact Stage%');
          else if (vStr.includes('03') || vStr.includes('qualification')) stageClauses.push('status.ilike.3;%', 'status.ilike.%Qualification Stage%');
          else if (vStr.includes('04') || vStr.includes('follow up')) stageClauses.push('status.ilike.4;%', 'status.ilike.%Follow Up Stage%');
          else if (vStr.includes('05') || vStr.includes('sales process')) stageClauses.push('status.ilike.5;%', 'status.ilike.%Sales Process Stage%');
          else if (vStr.includes('06') || vStr.includes('conversion')) stageClauses.push('status.ilike.6;%', 'status.ilike.%Conversion Stage%');
          else if (vStr.includes('07') || vStr.includes('final')) stageClauses.push('status.ilike.7;%', 'status.ilike.%Final Stage%');
          else if (vStr.includes('08') || vStr.includes('transfer')) stageClauses.push('status.ilike.8;%', 'status.ilike.%Transfer to Party%');
          else stageClauses.push(`status.ilike.%${v}%`);
        });
        if (stageClauses.length > 0) {
          if (condition === 'NOT_IN' || condition === 'NOT IN') {
            values.forEach(v => {
              const num = (String(v).match(/\d+/) || [])[0];
              if (num) query = query.not('status', 'ilike', `${parseInt(num, 10)};%`);
            });
          } else {
            query = query.or(Array.from(new Set(stageClauses)).join(','));
          }
        }
      } else if (field === 'state') {
        if (condition === 'NOT_IN' || condition === 'NOT IN') {
          values.forEach(v => { query = query.not('state_name', 'ilike', `%${v.trim()}%`); });
        } else {
          query = query.or(values.map(v => `state_name.ilike.%${v.trim()}%`).join(','));
        }
      } else if (field === 'priority') {
        const prioClauses = [];
        values.forEach(v => {
          const vStr = String(v).toLowerCase();
          if (vStr.includes('high') || vStr.includes('hot')) prioClauses.push('priority.ilike.%High%', 'priority.ilike.%Hot%');
          else if (vStr.includes('medium') || vStr.includes('warm')) prioClauses.push('priority.ilike.%Medium%', 'priority.ilike.%Warm%');
          else if (vStr.includes('low') || vStr.includes('normal')) prioClauses.push('priority.ilike.%Low%', 'priority.ilike.%Normal%');
        });
        if (prioClauses.length > 0) query = query.or(Array.from(new Set(prioClauses)).join(','));
      } else if (field === 'email_status') {
        const isNegated = condition === 'NOT_IN' || condition === 'NOT IN';
        let wantHas = values.some(v => String(v).toLowerCase().includes('has email'));
        let wantMissing = values.some(v => String(v).toLowerCase().includes('no email') || String(v).toLowerCase().includes('missing'));
        if (isNegated) { const o = wantHas; wantHas = wantMissing; wantMissing = o; }
        if (wantHas && !wantMissing) {
          query = query.or('and(business_email_1.not.is.null,business_email_1.ilike.%@%),and(email.not.is.null,email.ilike.%@%),and(cp2_email_1.not.is.null,cp2_email_1.ilike.%@%)');
        } else if (wantMissing && !wantHas) {
          query = query
            .or('business_email_1.is.null,business_email_1.eq.,business_email_1.not.ilike.%@%')
            .or('email.is.null,email.eq.,email.not.ilike.%@%');
        }
      }
    }

    if (audienceType === 'party') {
      if (field === 'state') {
        if (condition === 'NOT_IN' || condition === 'NOT IN') {
          values.forEach(v => { query = query.not('business_nature', 'ilike', `%${v.trim()}%`); });
        } else {
          const clauses = values.flatMap(v => [`business_nature.ilike.%${v.trim()}%`, `party_universal_code.ilike.%${v.trim()}%`]);
          query = query.or(Array.from(new Set(clauses)).join(','));
        }
      } else if (field === 'nature' || field === 'type') {
        const natureClauses = [];
        values.forEach(v => {
          const vStr = String(v).toLowerCase();
          if (vStr.includes('exclusive')) natureClauses.push('business_nature.ilike.%EXCLUSIVE_SWAN%');
          if (vStr.includes('dealer')) natureClauses.push('business_nature.ilike.%"party_type":"Dealer"%', 'business_nature.ilike.%Dealer%');
          if (vStr.includes('distributor')) natureClauses.push('business_nature.ilike.%"party_type":"Distributor"%', 'business_nature.ilike.%Distributor%');
          if (vStr.includes('direct')) natureClauses.push('business_nature.ilike.%Direct%');
        });
        if (natureClauses.length > 0) query = query.or(Array.from(new Set(natureClauses)).join(','));
      } else if (field === 'status') {
        const statusClauses = [];
        values.forEach(v => {
          const vStr = String(v).toLowerCase();
          if (vStr.includes('active')) statusClauses.push('party_status.eq.Active', 'business_nature.ilike.%"activation_status":"Active"%');
          if (vStr.includes('hold')) statusClauses.push('party_status.ilike.%Hold%', 'business_nature.ilike.%"activation_status":"Hold"%');
          if (vStr.includes('draft')) statusClauses.push('party_status.ilike.%Draft%');
        });
        if (statusClauses.length > 0) query = query.or(Array.from(new Set(statusClauses)).join(','));
      } else if (field === 'email_status') {
        const isNegated = condition === 'NOT_IN' || condition === 'NOT IN';
        let wantHas = values.some(v => String(v).toLowerCase().includes('has email'));
        let wantMissing = values.some(v => String(v).toLowerCase().includes('no email') || String(v).toLowerCase().includes('missing'));
        if (isNegated) { const o = wantHas; wantHas = wantMissing; wantMissing = o; }
        if (wantHas && !wantMissing) {
          query = query.or('and(official_email.not.is.null,official_email.ilike.%@%),business_nature.ilike.%@%');
        } else if (wantMissing && !wantHas) {
          query = query.or('official_email.is.null,official_email.eq.,official_email.not.ilike.%@%');
        }
      }
    }

    if (audienceType === 'users') {
      if (field === 'department') {
        const deptClauses = [];
        values.forEach(v => { deptClauses.push(`department.ilike.%${v.trim()}%`); });
        if (condition === 'NOT_IN' || condition === 'NOT IN') {
          values.forEach(v => { query = query.not('department', 'ilike', `%${v.trim()}%`); });
        } else if (deptClauses.length > 0) {
          query = query.or(Array.from(new Set(deptClauses)).join(','));
        }
      } else if (field === 'status') {
        const wantActive = values.some(v => String(v).toLowerCase().includes('active') && !String(v).toLowerCase().includes('inactive'));
        const wantInactive = values.some(v => String(v).toLowerCase().includes('inactive'));
        const wantResigned = values.some(v => String(v).toLowerCase().includes('resigned'));
        const statusClauses = [];
        if (wantActive) statusClauses.push('emp_status.eq.Active', 'status.eq.Active');
        if (wantInactive) statusClauses.push('emp_status.ilike.InActive', 'status.ilike.InActive');
        if (wantResigned) statusClauses.push('emp_status.ilike.Resigned', 'status.ilike.Resigned');
        if (statusClauses.length > 0) query = query.or(Array.from(new Set(statusClauses)).join(','));
      } else if (field === 'sub_department') {
        query = applyMultiSourceFieldFilter(query, ['emp_sub_department'], ['emp_sub_department'], values, condition);
      } else if (field === 'designation') {
        query = applyMultiSourceFieldFilter(query, ['emp_designation'], [], values, condition);
      } else if (field === 'role') {
        query = applyMultiSourceFieldFilter(query, ['role'], ['role_preset_name'], values, condition);
      } else if (field === 'company') {
        query = applyMultiSourceFieldFilter(query, ['company', 'branch_name', 'company_name'], ['company_name', 'branch_name'], values, condition);
      } else if (field === 'work_location_type') {
        query = applyMultiSourceFieldFilter(query, ['work_location_type'], ['work_location_type'], values, condition);
      } else if (field === 'work_location_name') {
        query = applyMultiSourceFieldFilter(query, ['work_location_name'], ['work_location_name'], values, condition);
      } else if (field === 'hod_person') {
        query = applyMultiSourceFieldFilter(query, ['hod_person'], ['hod_person'], values, condition);
      } else if (field === 'reporting_manager') {
        query = applyMultiSourceFieldFilter(query, ['primary_reporting_person', 'secondary_reporting_person'], ['primary_reporting_person', 'secondary_reporting_person'], values, condition);
      } else if (field === 'tracking_policy') {
        query = applyMultiSourceFieldFilter(query, ['tracking_policy'], ['tracking_policy'], values, condition);
      } else if (field === 'employee') {
        query = applyMultiSourceFieldFilter(query, ['emp_name', 'name', 'emp_code'], [], values, condition);
      } else if (field === 'email_status') {
        const isNegated = condition === 'NOT_IN' || condition === 'NOT IN';
        let wantHas = values.some(v => String(v).toLowerCase().includes('has email'));
        let wantMissing = values.some(v => String(v).toLowerCase().includes('no email') || String(v).toLowerCase().includes('missing'));
        if (isNegated) { const o = wantHas; wantHas = wantMissing; wantMissing = o; }
        if (wantHas && !wantMissing) {
          query = query.or('and(emp_official_mail_id.not.is.null,emp_official_mail_id.ilike.%@%),and(email.not.is.null,email.ilike.%@%)');
        } else if (wantMissing && !wantHas) {
          query = query
            .or('emp_official_mail_id.is.null,emp_official_mail_id.eq.,emp_official_mail_id.not.ilike.%@%')
            .or('email.is.null,email.eq.,email.not.ilike.%@%');
        }
      }
    }

    if (audienceType === 'end_customers') {
      if (field === 'state') {
        if (condition === 'NOT_IN' || condition === 'NOT IN') {
          values.forEach(v => { query = query.not('state_name', 'ilike', `%${v.trim()}%`); });
        } else {
          query = query.or(values.map(v => `state_name.ilike.%${v.trim()}%`).join(','));
        }
      } else if (field === 'email_status') {
        const isNegated = condition === 'NOT_IN' || condition === 'NOT IN';
        let wantHas = values.some(v => String(v).toLowerCase().includes('has email'));
        let wantMissing = values.some(v => String(v).toLowerCase().includes('no email') || String(v).toLowerCase().includes('missing'));
        if (isNegated) { const o = wantHas; wantHas = wantMissing; wantMissing = o; }
        if (wantHas && !wantMissing) {
          query = query.or('and(email_1.not.is.null,email_1.ilike.%@%),and(alternate_email_1.not.is.null,alternate_email_1.ilike.%@%)');
        } else if (wantMissing && !wantHas) {
          query = query
            .or('email_1.is.null,email_1.eq.,email_1.not.ilike.%@%')
            .or('alternate_email_1.is.null,alternate_email_1.eq.,alternate_email_1.not.ilike.%@%');
        }
      }
    }
  }

  return query;
}

export async function getEmailCampaignAudienceStats({ tenantId = null, branchFilter = 'All', audienceType = null, subFilter = 'ALL' } = {}) {
  const actor = await requireAuthenticatedUser();
  tenantId = resolveScopedTenantId(actor, tenantId);
  const supabase = getAdminClient();
  if (!supabase) return { partyCount: 0, leadCount: 0, customerCount: 0, userCount: 0 };

  const effectiveTenantId = tenantId || DEFAULT_TENANT_ID;
  const branchTag = normalizeBranchTag(branchFilter);
  const normalizedFilter = normalizeSubFilterInput(subFilter);

  try {
    let partyQuery = supabase.from('party_master').select('*', { count: 'exact', head: true });
    if (effectiveTenantId) partyQuery = partyQuery.eq('tenant_id', effectiveTenantId);
    if (branchTag !== 'ALL') partyQuery = partyQuery.or(`party_universal_code.ilike.%${branchTag}%,business_nature.ilike.%${branchTag}%`);
    if ((!audienceType || audienceType === 'party') && normalizedFilter !== 'ALL') {
      partyQuery = applyEmailAudienceSubFilter(partyQuery, 'party', normalizedFilter);
    }
    const { count: partyCount } = await partyQuery;

    let leadQuery = supabase.from('leads').select('*', { count: 'exact', head: true });
    if (effectiveTenantId) leadQuery = leadQuery.eq('tenant_id', effectiveTenantId);
    if (branchTag !== 'ALL') leadQuery = leadQuery.ilike('our_company', `%${branchTag}%`);
    if ((!audienceType || audienceType === 'leads') && normalizedFilter !== 'ALL') {
      leadQuery = applyEmailAudienceSubFilter(leadQuery, 'leads', normalizedFilter);
    }
    const { count: leadCount } = await leadQuery;

    let custQuery = supabase.from('end_customers').select('*', { count: 'exact', head: true });
    if (effectiveTenantId) custQuery = custQuery.eq('tenant_id', effectiveTenantId);
    if (branchTag !== 'ALL') custQuery = custQuery.or(`our_company.ilike.%${branchTag}%,branch_code.ilike.%${branchTag}%`);
    if ((!audienceType || audienceType === 'end_customers') && normalizedFilter !== 'ALL') {
      custQuery = applyEmailAudienceSubFilter(custQuery, 'end_customers', normalizedFilter);
    }
    const { count: customerCount } = await custQuery;

    let userQuery = supabase.from('user_roles').select('*', { count: 'exact', head: true });
    if (effectiveTenantId) userQuery = userQuery.eq('tenant_id', effectiveTenantId);
    if (branchTag !== 'ALL') userQuery = userQuery.or(`company.ilike.%${branchTag}%,branch_name.ilike.%${branchTag}%,branch_code.ilike.%${branchTag}%`);
    if ((!audienceType || audienceType === 'users') && normalizedFilter !== 'ALL') {
      userQuery = applyEmailAudienceSubFilter(userQuery, 'users', normalizedFilter);
    }
    const { count: userCount } = await userQuery;

    return {
      partyCount: typeof partyCount === 'number' ? partyCount : 0,
      leadCount: typeof leadCount === 'number' ? leadCount : 0,
      customerCount: typeof customerCount === 'number' ? customerCount : 0,
      userCount: typeof userCount === 'number' ? userCount : 0
    };
  } catch (err) {
    console.error('getEmailCampaignAudienceStats error:', err);
    return { partyCount: 0, leadCount: 0, customerCount: 0, userCount: 0 };
  }
}

export async function getEmailCampaignAudiencePreview({ tenantId = null, audienceType = 'party', branchFilter = 'All', subFilter = 'ALL', limit = 200 } = {}) {
  const actor = await requireAuthenticatedUser();
  tenantId = resolveScopedTenantId(actor, tenantId);
  const supabase = getAdminClient();
  if (!supabase) return [];

  const effectiveTenantId = tenantId || DEFAULT_TENANT_ID;
  const branchTag = normalizeBranchTag(branchFilter);
  const normalizedFilter = normalizeSubFilterInput(subFilter);

  try {
    if (audienceType === 'party') {
      let q = supabase.from('party_master').select('id, firm_name, legal_name, official_email, primary_mobile, party_universal_code, business_nature').order('created_at', { ascending: false });
      if (effectiveTenantId) q = q.eq('tenant_id', effectiveTenantId);
      if (branchTag !== 'ALL') q = q.or(`party_universal_code.ilike.%${branchTag}%,business_nature.ilike.%${branchTag}%`);
      q = applyEmailAudienceSubFilter(q, 'party', normalizedFilter);
      const { data } = await q.limit(limit);
      return (data || []).map(p => {
        const meta = extractPartyMeta(p.business_nature);
        const primary = isValidEmailStr(p.official_email) ? p.official_email.trim() : '';
        const bizEmail = isValidEmailStr(meta.biz_email_1) ? meta.biz_email_1.trim() : '';
        const cpEmail = isValidEmailStr(meta.contact_email_1_1) ? meta.contact_email_1_1.trim() : '';
        return {
          id: p.id,
          name: p.firm_name || p.legal_name || 'Party Partner',
          subName: meta.contact_person_name_1 || 'Primary Contact',
          email: bizEmail || primary || cpEmail || 'N/A',
          altEmail: cpEmail && cpEmail !== (bizEmail || primary) ? cpEmail : '',
          tag: p.party_universal_code || 'Party'
        };
      });
    }

    if (audienceType === 'leads') {
      let q = supabase.from('leads').select('id, company, name, cp1_name, email, business_email_1, business_email_2, cp1_email_2, cp2_email_1, cp3_email_1, our_company').order('created_at', { ascending: false });
      if (effectiveTenantId) q = q.eq('tenant_id', effectiveTenantId);
      if (branchTag !== 'ALL') q = q.ilike('our_company', `%${branchTag}%`);
      q = applyEmailAudienceSubFilter(q, 'leads', normalizedFilter);
      const { data } = await q.limit(limit);
      return (data || []).map(l => {
        const e1 = isValidEmailStr(l.business_email_1) ? l.business_email_1.trim() : '';
        const e2 = isValidEmailStr(l.email) ? l.email.trim() : (isValidEmailStr(l.cp2_email_1) ? l.cp2_email_1.trim() : '');
        return {
          id: l.id,
          name: l.company || l.name || 'Lead Client',
          subName: l.cp1_name || l.name || 'CP1',
          email: e1 || e2 || 'N/A',
          isAltEmail: !e1 && Boolean(e2),
          altEmail: e1 && e2 && e1 !== e2 ? e2 : '',
          tag: l.our_company || 'Lead'
        };
      });
    }

    if (audienceType === 'end_customers') {
      let q = supabase.from('end_customers').select('id, full_name, email_1, alternate_email_1, linked_party_name, product_name, our_company').order('created_at', { ascending: false });
      if (effectiveTenantId) q = q.eq('tenant_id', effectiveTenantId);
      if (branchTag !== 'ALL') q = q.or(`our_company.ilike.%${branchTag}%,branch_code.ilike.%${branchTag}%`);
      q = applyEmailAudienceSubFilter(q, 'end_customers', normalizedFilter);
      const { data } = await q.limit(limit);
      return (data || []).map(c => {
        const e1 = isValidEmailStr(c.email_1) ? c.email_1.trim() : '';
        const e2 = isValidEmailStr(c.alternate_email_1) ? c.alternate_email_1.trim() : '';
        return {
          id: c.id,
          name: c.full_name || 'End Customer',
          subName: c.linked_party_name ? `Via ${c.linked_party_name}` : (c.product_name || 'Customer'),
          email: e1 || e2 || 'N/A',
          isAltEmail: !e1 && Boolean(e2),
          altEmail: e1 && e2 && e1 !== e2 ? e2 : '',
          tag: c.product_name || 'Customer'
        };
      });
    }

    if (audienceType === 'users') {
      let q = supabase.from('user_roles').select('id, emp_name, name, email, emp_official_mail_id, emp_designation, company, branch_name, department').order('created_at', { ascending: false });
      if (effectiveTenantId) q = q.eq('tenant_id', effectiveTenantId);
      if (branchTag !== 'ALL') q = q.or(`company.ilike.%${branchTag}%,branch_name.ilike.%${branchTag}%`);
      q = applyEmailAudienceSubFilter(q, 'users', normalizedFilter);
      const { data } = await q.limit(limit);
      return (data || []).map(u => {
        const e1 = isValidEmailStr(u.emp_official_mail_id) ? u.emp_official_mail_id.trim() : '';
        const e2 = isValidEmailStr(u.email) ? u.email.trim() : '';
        return {
          id: u.id,
          name: u.emp_name || u.name || 'Employee',
          subName: u.emp_designation || u.department || 'Staff',
          email: e1 || e2 || 'N/A',
          isAltEmail: !e1 && Boolean(e2),
          altEmail: e1 && e2 && e1 !== e2 ? e2 : '',
          tag: u.department || u.branch_name || 'Team'
        };
      });
    }

    return [];
  } catch (err) {
    console.error('getEmailCampaignAudiencePreview error:', err);
    return [];
  }
}

async function readStoredEmailCampaigns(supabase, storageKey) {
  const { data } = await supabase.from('system_settings').select('value').eq('key', storageKey).maybeSingle();
  return Array.isArray(data?.value?.campaigns) ? data.value.campaigns : [];
}

async function writeStoredEmailCampaigns(supabase, storageKey, campaigns) {
  await supabase.from('system_settings').upsert({
    key: storageKey,
    value: { campaigns: (campaigns || []).slice(0, 150), updated_at: new Date().toISOString() },
    updated_at: new Date().toISOString()
  }, { onConflict: 'key' });
}

export async function getEmailBroadcastCampaignsList({ tenantId = null, companyOrTenantId = '' } = {}) {
  const actor = await requireAuthenticatedUser();
  tenantId = resolveScopedTenantId(actor, tenantId);
  if (!actor.isMaster) {
    if (companyOrTenantId) assertSameTenantOrMaster(actor, companyOrTenantId, companyOrTenantId);
    else companyOrTenantId = actor.tenantId;
  }
  const supabase = getAdminClient();
  if (!supabase) return [];
  try {
    const key = getEmailCampaignStorageKey(companyOrTenantId);
    const list = await readStoredEmailCampaigns(supabase, key);
    return list.filter(c => !tenantId || !c.tenantId || c.tenantId === tenantId);
  } catch (err) {
    console.error('getEmailBroadcastCampaignsList error:', err);
    return [];
  }
}

export async function saveEmailCampaignDraft({
  campaignId = null,
  tenantId = null,
  companyOrTenantId = '',
  campaignName = '',
  audienceType = 'leads',
  branchFilter = 'All',
  subFilter = ['ALL'],
  templateId = null,
  smtpAccountId = null,
  recipientPriority = null,
  sendMode = 'immediate',
  scheduledAt = null,
  throttleSpeed = 'safe'
} = {}) {
  const supabase = getAdminClient();
  if (!supabase) return { success: false, error: 'Database unavailable' };

  try {
    const actor = await requireAdminUser({ allowModuleKeys: ['email_config'], requireWrite: true });
    tenantId = resolveScopedTenantId(actor, tenantId);
    if (!actor.isMaster) {
      if (companyOrTenantId) assertSameTenantOrMaster(actor, companyOrTenantId, companyOrTenantId);
      else companyOrTenantId = actor.tenantId;
    }
    const campaignTitle = (campaignName || '').trim() || `Draft Email Campaign ${new Date().toLocaleDateString('en-IN')}`;
    const cfgRes = await getEmailConfig(companyOrTenantId);
    const tpl = (cfgRes?.data?.templates || []).find(t => t.id === templateId);

    const key = getEmailCampaignStorageKey(companyOrTenantId);
    const campaigns = await readStoredEmailCampaigns(supabase, key);
    const existingIdx = campaignId ? campaigns.findIndex(c => c.id === campaignId) : -1;
    const nowIso = new Date().toISOString();

    if (existingIdx >= 0) {
      const updatedItem = {
        ...campaigns[existingIdx],
        tenantId: tenantId || campaigns[existingIdx].tenantId || DEFAULT_TENANT_ID,
        companyOrTenantId,
        campaignName: campaignTitle,
        audienceType,
        subFilters: Array.isArray(subFilter) ? subFilter : [subFilter],
        branchFilter,
        templateId: templateId || null,
        templateName: tpl?.template_name || 'Not Selected',
        smtpAccountId: smtpAccountId || null,
        recipientPriority,
        sendMode,
        scheduledAt,
        throttleSpeed,
        status: 'Draft',
        updatedAt: nowIso,
        sentAt: nowIso
      };
      campaigns[existingIdx] = updatedItem;
      await writeStoredEmailCampaigns(supabase, key, campaigns);
      return {
        success: true,
        id: updatedItem.id,
        campaignName: campaignTitle,
        message: `Email Draft "${campaignTitle}" updated successfully!`
      };
    }

    const newItem = {
      id: `ecamp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      tenantId: tenantId || DEFAULT_TENANT_ID,
      companyOrTenantId,
      campaignName: campaignTitle,
      audienceType,
      subFilters: Array.isArray(subFilter) ? subFilter : [subFilter],
      branchFilter,
      templateId: templateId || null,
      templateName: tpl?.template_name || 'Not Selected',
      smtpAccountId: smtpAccountId || null,
      recipientPriority,
      sendMode,
      scheduledAt,
      throttleSpeed,
      status: 'Draft',
      totalTargeted: 0,
      sentCount: 0,
      failedCount: 0,
      skippedCappedCount: 0,
      retries: [],
      createdAt: nowIso,
      sentAt: nowIso
    };

    campaigns.unshift(newItem);
    await writeStoredEmailCampaigns(supabase, key, campaigns);

    return {
      success: true,
      id: newItem.id,
      campaignName: campaignTitle,
      message: `Email Campaign "${campaignTitle}" saved as Draft successfully!`
    };
  } catch (err) {
    console.error('saveEmailCampaignDraft error:', err);
    return { success: false, error: err.message || 'Failed to save draft' };
  }
}

async function queryEmailAudienceRecords({ supabase, tenantId, audienceType, branchFilter, subFilter, recipientPriority = 'default' }) {
  const effectiveTenantId = tenantId || DEFAULT_TENANT_ID;
  const branchTag = normalizeBranchTag(branchFilter);
  const normalizedFilter = normalizeSubFilterInput(subFilter);

  if (audienceType === 'party') {
    let q = supabase.from('party_master').select('*').order('created_at', { ascending: false });
    if (effectiveTenantId) q = q.eq('tenant_id', effectiveTenantId);
    if (branchTag !== 'ALL') q = q.or(`party_universal_code.ilike.%${branchTag}%,business_nature.ilike.%${branchTag}%`);
    q = applyEmailAudienceSubFilter(q, 'party', normalizedFilter);
    const { data } = await q;
    return (data || []).map(p => {
      const meta = extractPartyMeta(p.business_nature);
      let emails = [];
      if (recipientPriority === 'party_all' || recipientPriority === 'party_all_emails') {
        emails = [meta.biz_email_1, p.official_email, meta.contact_email_1_1, meta.contact_email_2_1].filter(isValidEmailStr);
      } else if (recipientPriority === 'party_cp1' || recipientPriority === 'party_cp1_email') {
        emails = [meta.contact_email_1_1 || p.official_email || meta.biz_email_1].filter(isValidEmailStr);
      } else {
        emails = [meta.biz_email_1 || p.official_email || meta.contact_email_1_1].filter(isValidEmailStr);
      }
      const name = p.firm_name || p.legal_name || 'Channel Partner';
      return {
        id: p.id,
        name,
        company: branchTag !== 'ALL' ? branchTag : 'NSMLR',
        emails: Array.from(new Set(emails.map(e => e.trim().toLowerCase()))),
        data: { name: meta.contact_person_name_1 || name, company: name, phone: p.primary_mobile || meta.biz_contact_no_1 || '' }
      };
    }).filter(r => r.emails.length > 0);
  }

  if (audienceType === 'leads') {
    let q = supabase.from('leads').select('*').order('created_at', { ascending: false });
    if (effectiveTenantId) q = q.eq('tenant_id', effectiveTenantId);
    if (branchTag !== 'ALL') q = q.ilike('our_company', `%${branchTag}%`);
    q = applyEmailAudienceSubFilter(q, 'leads', normalizedFilter);
    const { data } = await q;
    return (data || []).map(l => {
      let emails = [];
      if (recipientPriority === 'lead_all' || recipientPriority === 'lead_all_emails') {
        emails = [l.business_email_1, l.business_email_2, l.email, l.cp1_email_2, l.cp2_email_1, l.cp3_email_1].filter(isValidEmailStr);
      } else if (recipientPriority === 'lead_cp1' || recipientPriority === 'lead_cp1_email') {
        emails = [l.email, l.cp1_email_2, l.business_email_1].filter(isValidEmailStr);
      } else if (recipientPriority === 'lead_cp2' || recipientPriority === 'lead_cp2_email') {
        emails = [l.cp2_email_1, l.cp2_email_2].filter(isValidEmailStr);
      } else {
        emails = [l.business_email_1, l.business_email_2, l.email].filter(isValidEmailStr);
      }
      const name = l.cp1_name || l.name || l.company || 'Lead Client';
      return {
        id: l.id,
        name: l.company || name,
        company: l.our_company || 'NSMLR',
        emails: Array.from(new Set(emails.map(e => e.trim().toLowerCase()))),
        data: { name, company: l.company || l.our_company || 'Partner', phone: l.business_contact_1 || l.phone || '', lead_ref_id: l.lead_ref_id || '', requirement: l.requirement || '' }
      };
    }).filter(r => r.emails.length > 0);
  }

  if (audienceType === 'end_customers') {
    let q = supabase.from('end_customers').select('*').order('created_at', { ascending: false });
    if (effectiveTenantId) q = q.eq('tenant_id', effectiveTenantId);
    if (branchTag !== 'ALL') q = q.or(`our_company.ilike.%${branchTag}%,branch_code.ilike.%${branchTag}%`);
    q = applyEmailAudienceSubFilter(q, 'end_customers', normalizedFilter);
    const { data } = await q;
    return (data || []).map(c => {
      let emails = [];
      if (recipientPriority === 'end_customer_p2') emails = [c.alternate_email_1, c.email_1].filter(isValidEmailStr);
      else if (recipientPriority === 'end_customer_all') emails = [c.email_1, c.alternate_email_1].filter(isValidEmailStr);
      else emails = [c.email_1 || c.alternate_email_1].filter(isValidEmailStr);
      const name = c.full_name || 'Customer';
      return {
        id: c.id,
        name,
        company: c.our_company || 'NSMLR',
        emails: Array.from(new Set(emails.map(e => e.trim().toLowerCase()))),
        data: { name, company: c.linked_party_name || c.our_company || 'Customer', phone: c.mobile_1 || '', requirement: c.product_name || '' }
      };
    }).filter(r => r.emails.length > 0);
  }

  if (audienceType === 'users') {
    let q = supabase.from('user_roles').select('*').order('created_at', { ascending: false });
    if (effectiveTenantId) q = q.eq('tenant_id', effectiveTenantId);
    if (branchTag !== 'ALL') q = q.or(`company.ilike.%${branchTag}%,branch_name.ilike.%${branchTag}%,branch_code.ilike.%${branchTag}%`);
    q = applyEmailAudienceSubFilter(q, 'users', normalizedFilter);
    const { data } = await q;
    return (data || []).map(u => {
      const emails = [u.emp_official_mail_id, u.email].filter(isValidEmailStr);
      const name = u.emp_name || u.name || 'Team Member';
      return {
        id: u.id,
        name,
        company: u.company || 'NSMLR',
        emails: Array.from(new Set(emails.map(e => e.trim().toLowerCase()))),
        data: { name, company: u.branch_name || u.company || 'Team', phone: u.emp_mobile || '', rep_name: u.emp_designation || 'Team' }
      };
    }).filter(r => r.emails.length > 0);
  }

  return [];
}

async function executeEmailBatchDispatch({
  campaignTitle,
  audienceType,
  audienceRecords,
  templateId,
  smtpAccountId,
  companyOrTenantId,
  throttleSpeed = 'safe',
  existingLogs = []
}) {
  let sentCount = 0;
  let failedCount = 0;
  let skippedCappedCount = 0;
  const failures = [];
  const retryQueue = [];

  // IST Daily Per-Email Cap (Max 3 emails/day per email address)
  const now = new Date();
  const istOffset = 5.5 * 60 * 60 * 1000;
  const istDate = new Date(now.getTime() + istOffset);
  const istStartMs = Date.UTC(istDate.getUTCFullYear(), istDate.getUTCMonth(), istDate.getUTCDate(), 0, 0, 0) - istOffset;

  const todayCountByEmail = new Map();
  (existingLogs || []).forEach(l => {
    const t = Date.parse(l.sent_at || '');
    if (Number.isFinite(t) && t >= istStartMs && l.status === 'Sent' && l.recipient) {
      const em = String(l.recipient).trim().toLowerCase();
      todayCountByEmail.set(em, (todayCountByEmail.get(em) || 0) + 1);
    }
  });

  let throttleDelay = 1200;
  if (throttleSpeed === 'fast') throttleDelay = 250;
  else if (throttleSpeed === 'standard') throttleDelay = 700;

  for (const rec of audienceRecords) {
    for (const emailAddr of rec.emails) {
      const normEmail = emailAddr.toLowerCase();
      if ((todayCountByEmail.get(normEmail) || 0) >= 3) {
        skippedCappedCount++;
        continue;
      }

      if (throttleDelay > 0 && sentCount > 0) {
        await new Promise(resolve => setTimeout(resolve, throttleDelay));
      }

      const res = await dispatchEmailTemplateDirect({
        recipientEmail: emailAddr,
        smtpAccountId,
        templateId,
        data: { ...rec.data, email: emailAddr },
        companyOrTenantId,
        logMeta: {
          module_id: audienceType,
          entity_id: rec.id,
          recipient_name: rec.name,
          company: rec.company,
          campaign_name: campaignTitle,
          trigger_type: 'broadcast_campaign'
        }
      });

      if (res.success) {
        sentCount++;
        todayCountByEmail.set(normEmail, (todayCountByEmail.get(normEmail) || 0) + 1);
      } else {
        failedCount++;
        failures.push({ name: rec.name, email: emailAddr, error: res.error });
        retryQueue.push({
          email: emailAddr,
          name: rec.name,
          company: rec.company,
          data: rec.data,
          attempts: 1,
          lastAttemptAt: new Date().toISOString(),
          lastError: res.error || 'SMTP dispatch error'
        });
      }
    }
  }

  return { sentCount, failedCount, skippedCappedCount, failures, retryQueue };
}

export async function launchEmailBroadcastCampaign({
  campaignId = null,
  tenantId = null,
  companyOrTenantId = '',
  campaignName = '',
  audienceType = 'party',
  branchFilter = 'All',
  subFilter = 'ALL',
  templateId,
  smtpAccountId = null,
  recipientPriority = 'default',
  sendMode = 'immediate',
  scheduledAt = null,
  throttleSpeed = 'safe',
  testEmail = null
}) {
  const supabase = getAdminClient();
  if (!supabase) return { success: false, error: 'Database connection failed' };

  try {
    const actor = await requireAdminUser({ allowModuleKeys: ['email_config'], requireWrite: true });
    tenantId = resolveScopedTenantId(actor, tenantId);
    if (!actor.isMaster) {
      if (companyOrTenantId) assertSameTenantOrMaster(actor, companyOrTenantId, companyOrTenantId);
      else companyOrTenantId = actor.tenantId;
    }
    const cfgRes = await getEmailConfig(companyOrTenantId);
    const config = cfgRes?.data || {};
    const template = (config.templates || []).find(t => t.id === templateId);
    if (!template) return { success: false, error: 'Email Template not found' };

    const campaignTitle = (campaignName || '').trim() || template.template_name || 'Email Broadcast Campaign';
    const effectiveTenantId = tenantId || DEFAULT_TENANT_ID;

    // TEST EMAIL MODE
    if (testEmail && String(testEmail).trim()) {
      const res = await dispatchEmailTemplateDirect({
        recipientEmail: testEmail.trim(),
        smtpAccountId,
        templateId,
        data: {
          name: 'Test Partner (Shiva Auto Parts)',
          company: branchFilter !== 'All' ? branchFilter : 'New Swan Group',
          phone: '+91 98765 43210',
          lead_ref_id: 'TEST-9001'
        },
        companyOrTenantId,
        logMeta: {
          module_id: audienceType,
          campaign_name: campaignTitle,
          trigger_type: 'campaign_test',
          recipient_name: 'Test Partner',
          company: branchFilter !== 'All' ? branchFilter : 'All'
        }
      });
      return {
        ...res,
        isTest: true,
        sentCount: res.success ? 1 : 0,
        message: res.success ? `Test email sent successfully to ${testEmail} for "${campaignTitle}"!` : res.error
      };
    }

    const audienceRecords = await queryEmailAudienceRecords({
      supabase,
      tenantId: effectiveTenantId,
      audienceType,
      branchFilter,
      subFilter,
      recipientPriority
    });

    if (audienceRecords.length === 0) {
      return { success: false, error: 'No contacts with valid email addresses found for this selection.' };
    }

    const key = getEmailCampaignStorageKey(companyOrTenantId);
    const campaigns = await readStoredEmailCampaigns(supabase, key);
    const existingIdx = campaignId ? campaigns.findIndex(c => c.id === campaignId && ['Draft', 'Scheduled'].includes(c.status)) : -1;

    // SCHEDULED MODE
    if (sendMode === 'scheduled' && scheduledAt) {
      const newScheduled = {
        id: existingIdx >= 0 ? campaigns[existingIdx].id : `ecamp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        tenantId: effectiveTenantId,
        companyOrTenantId,
        campaignName: campaignTitle,
        audienceType,
        subFilters: Array.isArray(subFilter) ? subFilter : [subFilter],
        branchFilter,
        templateId: template.id,
        templateName: template.template_name,
        smtpAccountId: smtpAccountId || null,
        recipientPriority,
        totalTargeted: audienceRecords.length,
        sentCount: 0,
        failedCount: 0,
        skippedCappedCount: 0,
        scheduledAt: String(scheduledAt),
        sendMode: 'scheduled',
        throttleSpeed,
        status: 'Scheduled',
        retries: [],
        createdAt: existingIdx >= 0 ? (campaigns[existingIdx].createdAt || new Date().toISOString()) : new Date().toISOString(),
        sentAt: new Date().toISOString()
      };
      if (existingIdx >= 0) campaigns[existingIdx] = newScheduled;
      else campaigns.unshift(newScheduled);
      await writeStoredEmailCampaigns(supabase, key, campaigns);

      return {
        success: true,
        isScheduled: true,
        scheduledAt: String(scheduledAt),
        totalTargeted: audienceRecords.length,
        message: `Email Campaign "${campaignTitle}" scheduled for ${scheduledAt} IST (${audienceRecords.length} valid email contacts).`
      };
    }

    // IMMEDIATE DISPATCH
    const { sentCount, failedCount, skippedCappedCount, failures, retryQueue } = await executeEmailBatchDispatch({
      campaignTitle,
      audienceType,
      audienceRecords,
      templateId: template.id,
      smtpAccountId,
      companyOrTenantId,
      throttleSpeed,
      existingLogs: config.logs || []
    });

    const summaryItem = {
      id: existingIdx >= 0 ? campaigns[existingIdx].id : `ecamp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      tenantId: effectiveTenantId,
      companyOrTenantId,
      campaignName: campaignTitle,
      audienceType,
      subFilters: Array.isArray(subFilter) ? subFilter : [subFilter],
      branchFilter,
      templateId: template.id,
      templateName: template.template_name,
      smtpAccountId: smtpAccountId || null,
      recipientPriority,
      totalTargeted: audienceRecords.length,
      sentCount,
      failedCount,
      skippedCappedCount,
      sendMode: 'immediate',
      throttleSpeed,
      status: failedCount > 0 && sentCount === 0 ? 'Failed' : 'Completed',
      retries: retryQueue,
      createdAt: existingIdx >= 0 ? (campaigns[existingIdx].createdAt || new Date().toISOString()) : new Date().toISOString(),
      sentAt: new Date().toISOString()
    };
    if (existingIdx >= 0) campaigns[existingIdx] = summaryItem;
    else campaigns.unshift(summaryItem);
    await writeStoredEmailCampaigns(supabase, key, campaigns);

    let msg = `Email Broadcast "${campaignTitle}" finished! Successfully sent ${sentCount} emails.`;
    if (skippedCappedCount > 0) msg += ` (${skippedCappedCount} skipped due to 3-email daily limit).`;
    if (failedCount > 0) msg += ` (${failedCount} failed, queued for 3-day auto-retry).`;

    return {
      success: true,
      campaignName: campaignTitle,
      totalTargeted: audienceRecords.length,
      sentCount,
      failedCount,
      skippedCappedCount,
      failures: failures.slice(0, 10),
      message: msg
    };
  } catch (err) {
    console.error('launchEmailBroadcastCampaign error:', err);
    return { success: false, error: err.message || 'Failed to launch email broadcast campaign' };
  }
}

function parseScheduledIstToUtcMs(scheduledAt) {
  const s = String(scheduledAt || '').trim();
  if (!s) return NaN;
  if (/(?:Z|[+-]\d{2}:\d{2})$/i.test(s)) return Date.parse(s);
  const normalized = s.length === 16 ? `${s}:00+05:30` : `${s}+05:30`;
  return Date.parse(normalized);
}

export async function processScheduledEmailQueue({ maxPerRun = 40 } = {}) {
  await requireAdminOrTrustedJob({ allowModuleKeys: ['email_config'] });
  const supabase = getAdminClient();
  if (!supabase) return { success: false, error: 'Database unavailable' };

  const stats = {
    scheduledExecuted: 0,
    scheduledSent: 0,
    scheduledFailed: 0,
    retriesResolved: 0,
    retriesFailed: 0,
    recurringSent: 0,
    errors: []
  };

  try {
    const nowMs = Date.now();

    // 1. Process Scheduled Email Broadcasts & Pending Retries across all stored tenant campaign keys
    const { data: campRows } = await supabase
      .from('system_settings')
      .select('key, value')
      .ilike('key', 'messaging_email_campaigns%');

    for (const row of campRows || []) {
      const campaigns = Array.isArray(row.value?.campaigns) ? [...row.value.campaigns] : [];
      let changed = false;

      for (let i = 0; i < campaigns.length; i++) {
        const c = campaigns[i];
        // A. Scheduled Campaigns Due
        if (c.status === 'Scheduled' && c.scheduledAt) {
          const dueMs = parseScheduledIstToUtcMs(c.scheduledAt);
          if (Number.isFinite(dueMs) && dueMs <= nowMs) {
            const cfgRes = await getEmailConfig(c.companyOrTenantId || '');
            const records = await queryEmailAudienceRecords({
              supabase,
              tenantId: c.tenantId || DEFAULT_TENANT_ID,
              audienceType: c.audienceType || 'leads',
              branchFilter: c.branchFilter || 'All',
              subFilter: c.subFilters || 'ALL',
              recipientPriority: c.recipientPriority || 'default'
            });
            const batch = await executeEmailBatchDispatch({
              campaignTitle: c.campaignName,
              audienceType: c.audienceType || 'leads',
              audienceRecords: records.slice(0, maxPerRun),
              templateId: c.templateId,
              smtpAccountId: c.smtpAccountId || null,
              companyOrTenantId: c.companyOrTenantId || '',
              throttleSpeed: c.throttleSpeed || 'safe',
              existingLogs: cfgRes?.data?.logs || []
            });
            campaigns[i] = {
              ...c,
              sentCount: batch.sentCount,
              failedCount: batch.failedCount,
              skippedCappedCount: batch.skippedCappedCount,
              retries: batch.retryQueue,
              status: batch.failedCount > 0 && batch.sentCount === 0 ? 'Failed' : 'Completed',
              executedAt: new Date().toISOString()
            };
            stats.scheduledExecuted++;
            stats.scheduledSent += batch.sentCount;
            stats.scheduledFailed += batch.failedCount;
            changed = true;
          }
        }

        // B. Pending Retries (up to 3 attempts / 3 days with 4h gap)
        if (Array.isArray(c.retries) && c.retries.length > 0) {
          const updatedRetries = [];
          for (const r of c.retries) {
            if (r.resolved || r.attempts >= 3) {
              updatedRetries.push(r);
              continue;
            }
            const lastMs = Date.parse(r.lastAttemptAt || '');
            if (Number.isFinite(lastMs) && nowMs - lastMs < 4 * 3600000) {
              updatedRetries.push(r);
              continue;
            }
            const res = await dispatchEmailTemplateDirect({
              recipientEmail: r.email,
              smtpAccountId: c.smtpAccountId || null,
              templateId: c.templateId,
              data: { ...(r.data || {}), email: r.email },
              companyOrTenantId: c.companyOrTenantId || '',
              logMeta: {
                module_id: c.audienceType || 'manual',
                recipient_name: r.name,
                company: r.company || 'All',
                campaign_name: c.campaignName,
                trigger_type: `retry_${r.attempts + 1}`
              }
            });
            changed = true;
            if (res.success) {
              stats.retriesResolved++;
              updatedRetries.push({ ...r, attempts: r.attempts + 1, resolved: true, resolvedAt: new Date().toISOString() });
            } else {
              stats.retriesFailed++;
              updatedRetries.push({ ...r, attempts: r.attempts + 1, lastAttemptAt: new Date().toISOString(), lastError: res.error });
            }
          }
          campaigns[i] = { ...campaigns[i], retries: updatedRetries };
        }
      }

      if (changed) {
        await writeStoredEmailCampaigns(supabase, row.key, campaigns);
      }
    }

    // 2. Process Recurring Stage Automations (Daily / Weekly / Monthly / Quarterly)
    const FREQ_COOLDOWN_MS = {
      daily: 23 * 3600000,
      weekly: 6.9 * 86400000,
      monthly: 29.5 * 86400000,
      quarterly: 89.5 * 86400000
    };

    const { data: emailCfgRows } = await supabase
      .from('system_settings')
      .select('key, value')
      .ilike('key', 'messaging_email_config%');

    for (const row of emailCfgRows || []) {
      const cfg = row.value || {};
      const automations = Array.isArray(cfg.automations) ? cfg.automations : [];
      const logs = Array.isArray(cfg.logs) ? cfg.logs : [];
      const companyKey = row.key === 'messaging_email_config' ? '' : row.key.replace('messaging_email_config_', '');

      for (const rule of automations) {
        if (stats.recurringSent >= maxPerRun) break;
        if (rule.is_active === false || !rule.template_id) continue;
        const freqKey = String(rule.frequency || '').toLowerCase();
        const cooldownMs = FREQ_COOLDOWN_MS[freqKey];
        if (!cooldownMs) continue;

        const matchPref = String(rule.stage_name || rule.stage_id || '').trim().match(/^\[([A-Z_]+)(?:\|([a-z0-9_]+))?\]\s*(.*)$/i);
        const modId = matchPref ? matchPref[1].toLowerCase() : 'leads';
        const stageLabel = matchPref ? matchPref[3].trim() : String(rule.stage_name || rule.stage_id || '').trim();
        if (!['leads', 'party', 'end_customers'].includes(modId)) continue;

        const cutoffMs = nowMs - cooldownMs;
        const recentlySentEmails = new Set(
          logs
            .filter(l => l.template_id === rule.template_id && l.status === 'Sent' && Number.isFinite(Date.parse(l.sent_at || '')) && Date.parse(l.sent_at) >= cutoffMs)
            .map(l => String(l.recipient || '').trim().toLowerCase())
            .filter(Boolean)
        );

        let targets = [];
        if (modId === 'leads') {
          let lq = supabase.from('leads').select('*').eq('status', stageLabel).limit(20);
          if (rule.company && rule.company !== 'All') lq = lq.eq('our_company', rule.company);
          const { data: lRows } = await lq;
          targets = (lRows || []).map(l => ({
            id: l.id,
            name: l.cp1_name || l.name || l.company || 'Partner',
            company: l.our_company || 'NSMLR',
            email: l.business_email_1 || l.email || l.cp2_email_1 || '',
            data: { name: l.cp1_name || l.name || 'Partner', company: l.company || l.our_company || 'Partner', phone: l.business_contact_1 || l.phone || '' }
          }));
        } else if (modId === 'party') {
          const { data: pRows } = await supabase.from('party_master').select('*').limit(20);
          targets = (pRows || []).map(p => ({
            id: p.id,
            name: p.firm_name || 'Partner',
            company: rule.company || 'NSMLR',
            email: p.official_email || '',
            data: { name: p.firm_name || 'Partner', company: p.firm_name || 'Partner', phone: p.primary_mobile || '' }
          }));
        } else if (modId === 'end_customers') {
          const { data: eRows } = await supabase.from('end_customers').select('*').limit(20);
          targets = (eRows || []).map(e => ({
            id: e.id,
            name: e.full_name || 'Customer',
            company: e.our_company || 'NSMLR',
            email: e.email_1 || e.alternate_email_1 || '',
            data: { name: e.full_name || 'Customer', company: e.linked_party_name || 'Customer', phone: e.mobile_1 || '' }
          }));
        }

        for (const rec of targets) {
          if (stats.recurringSent >= maxPerRun) break;
          const em = String(rec.email || '').trim().toLowerCase();
          if (!isValidEmailStr(em) || recentlySentEmails.has(em)) continue;
          const res = await dispatchEmailTemplateDirect({
            recipientEmail: em,
            smtpAccountId: rule.smtp_account_id || null,
            templateId: rule.template_id,
            data: { ...rec.data, email: em },
            companyOrTenantId: companyKey,
            logMeta: {
              module_id: modId,
              entity_id: rec.id,
              recipient_name: rec.name,
              company: rec.company,
              stage_name: stageLabel,
              trigger_type: `recurring_${freqKey}`
            }
          });
          if (res.success) {
            recentlySentEmails.add(em);
            stats.recurringSent++;
          }
        }
      }
    }

    return { success: true, stats, executedAt: new Date().toISOString() };
  } catch (err) {
    console.error('processScheduledEmailQueue error:', err);
    return { success: false, error: err.message, stats };
  }
}

export async function cancelScheduledEmailCampaign({ campaignId, companyOrTenantId = '' } = {}) {
  const actor = await requireAdminUser({ allowModuleKeys: ['email_config'], requireWrite: true });
  if (!actor.isMaster) {
    if (companyOrTenantId) assertSameTenantOrMaster(actor, companyOrTenantId, companyOrTenantId);
    else companyOrTenantId = actor.tenantId;
  }
  const supabase = getAdminClient();
  if (!supabase) return { success: false, error: 'Database unavailable' };
  if (!campaignId) return { success: false, error: 'Campaign ID is required' };
  try {
    const key = getEmailCampaignStorageKey(companyOrTenantId);
    const campaigns = await readStoredEmailCampaigns(supabase, key);
    const idx = campaigns.findIndex(c => c.id === campaignId);
    if (idx < 0) return { success: false, error: 'Campaign not found' };
    campaigns[idx] = {
      ...campaigns[idx],
      status: 'Cancelled',
      cancelledAt: new Date().toISOString()
    };
    await writeStoredEmailCampaigns(supabase, key, campaigns);
    return { success: true, message: `Scheduled campaign "${campaigns[idx].campaignName}" cancelled.` };
  } catch (err) {
    console.error('cancelScheduledEmailCampaign error:', err);
    return { success: false, error: err.message || 'Failed to cancel campaign' };
  }
}

export async function deleteEmailCampaignRecord({ campaignId, companyOrTenantId = '' } = {}) {
  const actor = await requireAdminUser({ allowModuleKeys: ['email_config'], requireWrite: true });
  if (!actor.isMaster) {
    if (companyOrTenantId) assertSameTenantOrMaster(actor, companyOrTenantId, companyOrTenantId);
    else companyOrTenantId = actor.tenantId;
  }
  const supabase = getAdminClient();
  if (!supabase) return { success: false, error: 'Database unavailable' };
  if (!campaignId) return { success: false, error: 'Campaign ID is required' };
  try {
    const key = getEmailCampaignStorageKey(companyOrTenantId);
    const campaigns = await readStoredEmailCampaigns(supabase, key);
    const filtered = campaigns.filter(c => c.id !== campaignId);
    await writeStoredEmailCampaigns(supabase, key, filtered);
    return { success: true, message: 'Campaign removed.' };
  } catch (err) {
    console.error('deleteEmailCampaignRecord error:', err);
    return { success: false, error: err.message || 'Failed to delete campaign' };
  }
}
