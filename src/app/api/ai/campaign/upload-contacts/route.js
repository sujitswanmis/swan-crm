import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { requireAdminUser, authErrorResponse, AuthGuardError } from '@/lib/serverAuthGuard';
import { AiVoiceScopeError, resolveVoiceActorTenant, validateVoiceBranch } from '@/lib/aiVoiceTenantScope';
import { contactsContext, CallContactsError } from '@/lib/callCenterContacts';
import { logAuditAction } from '@/app/actions/audit';
import { INDIAN_STATES, INDIAN_DISTRICTS_MAP } from '@/constants/indianLocations';
import {
  LEAD_DETAIL_SELECT_COLUMNS,
  phoneKey,
  mapLeadRow,
  mapCallContactRow,
  mapCsvOrSubmittedContact,
} from '@/lib/aiCampaignContacts';

const AI_CALL_MODULES = ['aicallcenter', 'aiadmin', 'calladmin'];

const FALLBACK_STAGES = [
  'New Lead',
  'Assigned',
  'Contact Pending',
  'Contacted',
  'Wrong Number',
  'Call not connected',
  'No Response',
  'ReSchedule',
  'Interested',
  'Qualified',
  'Unqualified',
  'Need Identified',
  'Budget Confirmed',
  'Catalog Shared',
  'Follow Up Required',
  'Next Follow Up Set',
  'Follow Up Done',
  'Won',
  'Lost After Quotation',
  'Hold - Client Side',
  'DRAFT',
];

const FALLBACK_SOURCES = [
  'Website',
  'Facebook',
  'Google Ads',
  'IndiaMART',
  'TradeIndia',
  'WhatsApp',
  'Phone Call',
  'Field Visit',
  'Dealer Reference',
  'Customer Reference',
  'Exhibition',
  'Tractor Gyan',
  'Tractor Guru',
  'Instagram',
  'GST Data NSMLR by ED Sir',
  'GST Data NSTL by ED Sir',
  'Other',
];

const FALLBACK_BUSINESS_TYPES = [
  'Dealer',
  'Distributor',
  'Retailer',
  'Farmer',
  'Trader',
  'Manufacturer',
  'Service Provider',
  'Wholesaler',
  'Broker',
  'Other',
];

function getAdmin() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY
  );
}

function sanitizeSearchToken(val) {
  return String(val || '')
    .replace(/[,()*%]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

async function loadExistingCampaignKeys(adminClient, campaignId, tenantId) {
  const { data } = await adminClient
    .from('ai_campaign_contacts')
    .select('mobile, lead_id, source_contact_id')
    .eq('campaign_id', campaignId).eq('tenant_id', tenantId);
  const existingPhones = new Set();
  const existingLeadIds = new Set();
  const existingSourceContactIds = new Set();
  for (const row of data || []) {
    const pk = phoneKey(row.mobile);
    if (pk) existingPhones.add(pk);
    if (row.lead_id) existingLeadIds.add(String(row.lead_id));
    if (row.source_contact_id) existingSourceContactIds.add(String(row.source_contact_id));
  }
  return { existingPhones, existingLeadIds, existingSourceContactIds };
}

async function loadLeadFilterCatalog(adminClient, tenant, extraItems = []) {
  const [permRes, branchRes] = await Promise.all([
    tenant.isSwanWorkspace ? adminClient
      .from('global_role_permissions')
      .select('id, permissions')
      .in('id', ['crm_config_new_swan_group', 'crm_main_config']) : { data: [] },
    adminClient
      .from('tenant_branches')
      .select('custom_code, legacy_code, branch_name')
      .eq('tenant_id', tenant.dbTenantId)
      .eq('is_active', true),
  ]);

  const configs = permRes.data || [];
  const primaryCfg =
    configs.find((c) => c.id === 'crm_config_new_swan_group')?.permissions ||
    configs.find((c) => c.id === 'crm_main_config')?.permissions ||
    {};

  const stageSet = new Set(FALLBACK_STAGES);
  for (const st of primaryCfg.stages || []) {
    if (st?.name) stageSet.add(String(st.name).trim());
    for (const sub of st?.substages || []) {
      if (sub) stageSet.add(String(sub).trim());
    }
  }
  for (const item of extraItems) {
    if (item.stage) stageSet.add(item.stage);
  }

  const sourceSet = new Set(FALLBACK_SOURCES);
  for (const s of primaryCfg.sources || []) {
    if (s) sourceSet.add(String(s).trim());
  }
  for (const item of extraItems) {
    if (item.source) sourceSet.add(item.source);
    if (item.source_name) sourceSet.add(item.source_name);
  }

  const bizTypeSet = new Set(FALLBACK_BUSINESS_TYPES);
  for (const bt of primaryCfg.businessTypes || []) {
    if (bt) bizTypeSet.add(String(bt).trim());
  }
  for (const item of extraItems) {
    if (item.business_type) bizTypeSet.add(item.business_type);
  }

  const companySet = new Set();
  for (const b of branchRes.data || []) {
    if (b.custom_code && b.custom_code !== 'NSG') companySet.add(b.custom_code);
    if (b.legacy_code && b.legacy_code !== 'NSG') companySet.add(b.legacy_code);
  }
  for (const item of extraItems) {
    if (item.our_company) companySet.add(item.our_company);
  }

  const stateSet = new Set(INDIAN_STATES);
  for (const item of extraItems) {
    if (item.state) stateSet.add(item.state);
  }

  return {
    companies: Array.from(companySet).sort(),
    stages: Array.from(stageSet),
    states: Array.from(stateSet).sort(),
    districtsByState: INDIAN_DISTRICTS_MAP,
    sources: Array.from(sourceSet).sort(),
    businessTypes: Array.from(bizTypeSet).sort(),
  };
}

function buildLeadsFilterQuery(adminClient, tenantDbId, filters, { countOnly = false } = {}) {
  const {
    search = '',
    stage = '',
    state = '',
    district = '',
    ourCompany = '',
    sourceName = '',
    businessType = '',
    excludeDrafts = false,
    excludeLeadIds = [],
  } = filters || {};

  let query = adminClient
    .from('leads')
    .select(countOnly ? 'id' : LEAD_DETAIL_SELECT_COLUMNS, countOnly ? { count: 'exact', head: true } : { count: 'exact' })
    .eq('tenant_id', tenantDbId)
    .is('registration_deleted_at', null);

  if (ourCompany) {
    query = query.ilike('our_company', sanitizeSearchToken(ourCompany));
  }
  if (state) {
    query = query.ilike('state_name', sanitizeSearchToken(state));
  }
  if (district) {
    query = query.ilike('district_name', `%${sanitizeSearchToken(district)}%`);
  }
  if (businessType) {
    query = query.ilike('business_type', sanitizeSearchToken(businessType));
  }
  if (stage) {
    const cleanStage = sanitizeSearchToken(stage);
    if (cleanStage.toUpperCase() === 'DRAFT') {
      query = query.eq('status', 'DRAFT');
    } else {
      query = query.ilike('status', `%${cleanStage}%`);
    }
  }
  if (excludeDrafts) {
    query = query.neq('status', 'DRAFT');
  }
  if (sourceName) {
    const cleanSrc = sanitizeSearchToken(sourceName);
    query = query.or(`source.ilike.%${cleanSrc}%,source_name.ilike.%${cleanSrc}%`);
  }
  if (Array.isArray(excludeLeadIds) && excludeLeadIds.length > 0 && excludeLeadIds.length <= 400) {
    query = query.not('id', 'in', `(${excludeLeadIds.join(',')})`);
  }

  const cleanSearch = sanitizeSearchToken(search);
  if (cleanSearch) {
    const digits = cleanSearch.replace(/\D/g, '');
    const phoneToken = digits.length >= 6 ? digits.slice(-10) : cleanSearch;
    const orClauses = [
      `company.ilike.%${cleanSearch}%`,
      `name.ilike.%${cleanSearch}%`,
      `cp1_name.ilike.%${cleanSearch}%`,
      `cp2_name.ilike.%${cleanSearch}%`,
      `cp3_name.ilike.%${cleanSearch}%`,
      `lead_ref_id.ilike.%${cleanSearch}%`,
      `state_name.ilike.%${cleanSearch}%`,
      `district_name.ilike.%${cleanSearch}%`,
      `city_name.ilike.%${cleanSearch}%`,
      `requirement.ilike.%${cleanSearch}%`,
      `source.ilike.%${cleanSearch}%`,
      `source_name.ilike.%${cleanSearch}%`,
      `business_email_1.ilike.%${cleanSearch}%`,
      `email.ilike.%${cleanSearch}%`,
      `phone.ilike.%${phoneToken}%`,
      `business_contact_1.ilike.%${phoneToken}%`,
      `business_contact_2.ilike.%${phoneToken}%`,
      `cp1_mobile_1.ilike.%${phoneToken}%`,
      `cp2_mobile_1.ilike.%${phoneToken}%`,
    ];
    query = query.or(orClauses.join(','));
  }

  if (!countOnly) {
    query = query.order('created_at', { ascending: false }).order('id', { ascending: false });
  }
  return query;
}

async function syncCampaignContactTotal(adminClient, campaignId, tenantId) {
  const { count } = await adminClient
    .from('ai_campaign_contacts')
    .select('id', { count: 'exact', head: true })
    .eq('campaign_id', campaignId).eq('tenant_id', tenantId);
  const nextTotal = count || 0;
  await adminClient
    .from('ai_campaigns')
    .update({ total_contacts: nextTotal })
    .eq('id', campaignId).eq('tenant_id', tenantId);
  return nextTotal;
}

async function resolveContactImportAccess(adminClient, actor, tenant, rawBranch) {
  const branch = await validateVoiceBranch(adminClient, tenant, rawBranch);
  try {
    const access = await contactsContext(adminClient, actor.user.id, {
      tenantId: tenant.dbTenantId,
      branch: branch !== 'all' ? branch : undefined,
    });
    return {
      branch,
      includes: (row) => row.branch_code
        ? access.visible.some((allowed) => allowed.branch_code === row.branch_code)
        : !access.selected,
    };
  } catch (error) {
    if (!(error instanceof CallContactsError) || !actor.isMaster) throw error;
    return { branch, includes: (row) => branch === 'all' || row.branch_code === branch };
  }
}

async function readSelectedImportRows(adminClient, submitted, source, actor, tenant, access) {
  const isLeads = source === 'leads';
  const ids = [...new Set(submitted.map((entry) => {
    const item = mapCsvOrSubmittedContact(entry, source);
    return isLeads ? item?.lead_id : item?.source_contact_id;
  }).filter(Boolean).map(String))];
  const rowsById = new Map();

  for (let i = 0; i < ids.length; i += 200) {
    const batch = ids.slice(i, i + 200);
    const query = adminClient.from(isLeads ? 'leads' : 'call_contacts')
      .select(isLeads ? LEAD_DETAIL_SELECT_COLUMNS : 'id, name, mobile, alternate, branch_code, details, scope, owner_user_id')
      .eq('tenant_id', tenant.dbTenantId).in('id', batch);
    if (isLeads) {
      query.is('registration_deleted_at', null);
    } else {
      query.is('archived_at', null).or(`scope.eq.shared,owner_user_id.eq.${actor.user.id}`);
    }
    const { data, error } = await query;
    if (error) throw error;
    for (const row of data || []) {
      if (isLeads || access.includes(row)) rowsById.set(String(row.id), row);
    }
  }

  return ids.map((id) => rowsById.get(id)).filter(Boolean).map((row) =>
    isLeads ? mapLeadRow(row) : mapCallContactRow(row)
  );
}

export async function GET(req) {
  try {
    const actor = await requireAdminUser({ allowModuleKeys: AI_CALL_MODULES });
    const { searchParams } = new URL(req.url);
    const campaignId = searchParams.get('campaign_id') || '';
    const source = searchParams.get('source') === 'contact_list' ? 'contact_list' : 'leads';
    const search = String(searchParams.get('search') || '').trim();
    const limit = Math.min(250, Math.max(1, Number(searchParams.get('limit')) || 100));
    const page = Math.max(1, Number(searchParams.get('page')) || 1);
    const hideAdded = searchParams.get('hideAdded') === '1';

    if (!campaignId) {
      return NextResponse.json({ error: 'Missing campaign_id' }, { status: 400 });
    }

    const adminClient = getAdmin();
    const tenant = await resolveVoiceActorTenant(adminClient, actor, searchParams.get('tenantId'));
    const { data: campaign, error: cErr } = await adminClient
      .from('ai_campaigns')
      .select('id, tenant_id, branch_code')
      .eq('id', campaignId).eq('tenant_id', tenant.dbTenantId)
      .maybeSingle();

    if (cErr) throw cErr;
    if (!campaign) {
      return NextResponse.json({ error: 'Campaign not found' }, { status: 404 });
    }

    const { existingPhones, existingLeadIds } = await loadExistingCampaignKeys(adminClient, campaignId, tenant.dbTenantId);

    if (source === 'contact_list') {
      const contactScope = searchParams.get('contactScope') || 'all';
      const groupId = searchParams.get('groupId') || '';
      const access = await resolveContactImportAccess(adminClient, actor, tenant, searchParams.get('branch'));
      const searchLower = search.toLowerCase();

      const [groupsRes, linksRes, contactsRes] = await Promise.all([
        adminClient
          .from('call_contact_groups')
          .select('id, name, scope, owner_user_id, branch_code')
          .eq('tenant_id', tenant.dbTenantId)
          .is('archived_at', null)
          .order('name', { ascending: true }),
        adminClient
          .from('call_contact_group_links')
          .select('group_id, contact_id')
          .eq('tenant_id', tenant.dbTenantId),
        adminClient
          .from('call_contacts')
          .select('id, name, mobile, alternate, branch_code, details, scope, owner_user_id')
          .eq('tenant_id', tenant.dbTenantId)
          .is('archived_at', null)
          .or(`scope.eq.shared,owner_user_id.eq.${actor.user.id}`)
          .order('name', { ascending: true })
          .limit(5000),
      ]);

      if (contactsRes.error) throw contactsRes.error;

      const visibleGroups = (groupsRes.data || []).filter(
        (g) => access.includes(g) && (g.scope === 'shared' || g.owner_user_id === actor.user.id)
      );
      const groupNameById = new Map(visibleGroups.map((g) => [String(g.id), g.name]));
      const groupNamesByContact = new Map();
      const contactIdsInSelectedGroup = new Set();

      for (const link of linksRes.data || []) {
        const gName = groupNameById.get(String(link.group_id));
        if (!gName) continue;
        const cKey = String(link.contact_id);
        if (!groupNamesByContact.has(cKey)) groupNamesByContact.set(cKey, []);
        groupNamesByContact.get(cKey).push(gName);
        if (groupId && String(link.group_id) === String(groupId)) {
          contactIdsInSelectedGroup.add(cKey);
        }
      }

      const allMapped = (contactsRes.data || [])
        .filter((r) => {
          if (r.scope === 'private' && r.owner_user_id !== actor.user.id) return false;
          if (contactScope === 'shared' && r.scope !== 'shared') return false;
          if (contactScope === 'private' && r.scope !== 'private') return false;
          if (!access.includes(r)) return false;
          if (groupId && !contactIdsInSelectedGroup.has(String(r.id))) return false;
          return true;
        })
        .map((r) => mapCallContactRow(r, groupNamesByContact, existingPhones))
        .filter((item) => Boolean(item.mobile));

      const branches = Array.from(
        new Set((contactsRes.data || []).filter(access.includes).map((r) => r.branch_code).filter(Boolean))
      ).sort();

      const filtered = searchLower
        ? allMapped.filter((item) =>
            `${item.name} ${item.mobile} ${item.company_name} ${item.branch_code} ${item.groups.join(' ')}`
              .toLowerCase()
              .includes(searchLower)
          )
        : allMapped;

      const visibleList = hideAdded ? filtered.filter((item) => !item.alreadyInCampaign) : filtered;
      const totalMatched = visibleList.length;
      const totalPages = Math.max(1, Math.ceil(totalMatched / limit));
      const safePage = Math.min(page, totalPages);
      const items = visibleList.slice((safePage - 1) * limit, safePage * limit);
      const readyCount = items.filter((i) => !i.alreadyInCampaign).length;
      const alreadyAddedCount = items.length - readyCount;

      return NextResponse.json({
        success: true,
        source: 'contact_list',
        sourceLabel: 'Call Center Contact List (call_contacts)',
        page: safePage,
        limit,
        totalPages,
        totalMatched,
        campaignTotalPhones: existingPhones.size,
        readyCount,
        alreadyAddedCount,
        items,
        filters: {
          groups: visibleGroups.map((g) => ({ id: g.id, name: g.name, scope: g.scope })),
          branches,
        },
      });
    }

    // Source: CRM Leads (`leads` table) — full server-side pagination across ALL leads
    const leadsFilters = {
      search,
      stage: String(searchParams.get('stage') || '').trim(),
      state: String(searchParams.get('state') || '').trim(),
      district: String(searchParams.get('district') || '').trim(),
      ourCompany: String(searchParams.get('ourCompany') || '').trim(),
      sourceName: String(searchParams.get('sourceName') || '').trim(),
      businessType: String(searchParams.get('businessType') || '').trim(),
      excludeDrafts: searchParams.get('excludeDrafts') === '1',
      excludeLeadIds: hideAdded ? Array.from(existingLeadIds) : [],
    };

    const from = (page - 1) * limit;
    const to = from + limit - 1;

    const { data: leadRows, count: rawMatchedCount, error: lErr } = await buildLeadsFilterQuery(
      adminClient,
      tenant.dbTenantId,
      leadsFilters
    ).range(from, to);

    if (lErr) throw lErr;

    let mappedPage = (leadRows || []).map((l) => mapLeadRow(l, existingPhones));
    if (hideAdded) {
      mappedPage = mappedPage.filter((item) => !item.alreadyInCampaign && item.hasValidMobile);
    }

    const totalMatched = rawMatchedCount || 0;
    const totalPages = Math.max(1, Math.ceil(totalMatched / limit));
    const safePage = Math.min(page, totalPages);

    const readyCount = mappedPage.filter((i) => !i.alreadyInCampaign && i.hasValidMobile).length;
    const alreadyAddedCount = mappedPage.filter((i) => i.alreadyInCampaign).length;
    const noValidPhoneCount = mappedPage.filter((i) => !i.hasValidMobile).length;

    const catalogFilters = await loadLeadFilterCatalog(adminClient, tenant, mappedPage);

    return NextResponse.json({
      success: true,
      source: 'leads',
      sourceLabel: 'CRM Leads (leads table)',
      page: safePage,
      limit,
      totalPages,
      totalMatched,
      campaignTotalPhones: existingPhones.size,
      readyCount,
      alreadyAddedCount,
      noValidPhoneCount,
      items: mappedPage,
      filters: catalogFilters,
    });
  } catch (error) {
    if (error instanceof AuthGuardError) return authErrorResponse(error);
    if (error instanceof AiVoiceScopeError || error instanceof CallContactsError) return NextResponse.json({ error: error.message }, { status: error.status });
    console.error('GET Upload Contacts Preview Error:', error);
    return NextResponse.json({ error: error?.message || 'Failed to preview contacts' }, { status: 500 });
  }
}

export async function POST(req) {
  try {
    const actor = await requireAdminUser({ allowModuleKeys: AI_CALL_MODULES, requireWrite: true });

    const body = await req.json().catch(() => null);
    const {
      campaign_id,
      contacts = [],
      source = 'csv', // 'csv' | 'contact_list' | 'leads'
      contactScope = 'shared', // 'shared' | 'private'
      groupId = null,
      branch = 'all',
      limit = 100,
      importAllMatched = false,
      filters = {},
    } = body || {};

    if (!campaign_id) {
      return NextResponse.json({ error: 'Missing campaign_id' }, { status: 400 });
    }
    if (!['csv', 'contact_list', 'leads'].includes(source)) {
      return NextResponse.json({ error: 'Invalid contact source' }, { status: 400 });
    }

    const adminClient = getAdmin();
    const tenant = await resolveVoiceActorTenant(adminClient, actor, body?.tenantId);
    const { data: campaign, error: cErr } = await adminClient
      .from('ai_campaigns')
      .select('id, tenant_id, total_contacts, branch_code')
      .eq('id', campaign_id).eq('tenant_id', tenant.dbTenantId)
      .maybeSingle();

    if (cErr) throw cErr;
    if (!campaign) {
      return NextResponse.json({ error: 'Campaign not found' }, { status: 404 });
    }

    const { existingPhones, existingLeadIds } = await loadExistingCampaignKeys(adminClient, campaign_id, tenant.dbTenantId);
    let rawList = Array.isArray(contacts) ? contacts : [];
    const contactAccess = source === 'contact_list'
      ? await resolveContactImportAccess(adminClient, actor, tenant, branch)
      : null;

    // Bulk import all matched CRM leads with active filters (safely capped at 5000 per operation)
    if (source === 'leads' && importAllMatched === true) {
      const MAX_BULK_IMPORT = 5000;
      const CHUNK_SIZE = 500;
      const collected = [];
      let offset = 0;

      while (collected.length < MAX_BULK_IMPORT) {
        const { data: chunk, error: chunkErr } = await buildLeadsFilterQuery(
          adminClient,
          tenant.dbTenantId,
          {
            search: filters.search || '',
            stage: filters.stage || '',
            state: filters.state || '',
            district: filters.district || '',
            ourCompany: filters.ourCompany || '',
            sourceName: filters.sourceName || '',
            businessType: filters.businessType || '',
            excludeDrafts: Boolean(filters.excludeDrafts),
            excludeLeadIds: filters.hideAdded ? Array.from(existingLeadIds) : [],
          }
        ).range(offset, offset + CHUNK_SIZE - 1);

        if (chunkErr) throw chunkErr;
        if (!chunk || chunk.length === 0) break;

        for (const leadRow of chunk) {
          const mapped = mapLeadRow(leadRow, existingPhones);
          if (mapped.hasValidMobile) {
            collected.push(mapped);
            if (collected.length >= MAX_BULK_IMPORT) break;
          }
        }
        if (chunk.length < CHUNK_SIZE) break;
        offset += CHUNK_SIZE;
      }
      rawList = collected;
    } else if (rawList.length > 0 && source !== 'csv') {
      rawList = await readSelectedImportRows(adminClient, rawList, source, actor, tenant, contactAccess);
    } else if (rawList.length === 0 && source === 'contact_list') {
      const safeLimit = Math.min(1000, Math.max(1, Number(limit) || 100));
      if (groupId && contactScope === 'shared') {
        const { data: group, error: groupError } = await adminClient
          .from('call_contact_groups').select('id, branch_code')
          .eq('tenant_id', tenant.dbTenantId).eq('id', groupId).is('archived_at', null)
          .or(`scope.eq.shared,owner_user_id.eq.${actor.user.id}`).maybeSingle();
        if (groupError) throw groupError;
        if (!group || !contactAccess.includes(group)) throw new AiVoiceScopeError(404, 'Contact group not found');

        const { data: rows, error } = await adminClient
          .from('call_contacts')
          .select('id, name, mobile, alternate, branch_code, details, scope, call_contact_group_links!inner(group_id)')
          .eq('tenant_id', tenant.dbTenantId)
          .eq('scope', 'shared')
          .is('archived_at', null)
          .eq('call_contact_group_links.tenant_id', tenant.dbTenantId)
          .eq('call_contact_group_links.group_id', groupId)
          .limit(safeLimit);
        if (error) throw error;
        rawList = (rows || []).filter(contactAccess.includes).map((r) => mapCallContactRow(r, new Map(), existingPhones));
      } else {
        let query = adminClient
          .from('call_contacts')
          .select('id, name, mobile, alternate, branch_code, details, scope, owner_user_id')
          .eq('tenant_id', tenant.dbTenantId)
          .is('archived_at', null)
          .limit(safeLimit);

        if (contactScope === 'private') {
          query = query.eq('scope', 'private').eq('owner_user_id', actor.user.id);
        } else {
          query = query.eq('scope', 'shared');
        }
        if (contactAccess.branch !== 'all') {
          query = query.eq('branch_code', contactAccess.branch);
        }
        const { data: rows, error } = await query;
        if (error) throw error;
        rawList = (rows || []).filter(contactAccess.includes).map((r) => mapCallContactRow(r, new Map(), existingPhones));
      }
    } else if (rawList.length === 0 && source === 'leads') {
      const safeLimit = Math.min(500, Math.max(1, Number(limit) || 100));
      const { data: leadRows, error: lErr } = await adminClient
        .from('leads')
        .select(LEAD_DETAIL_SELECT_COLUMNS)
        .eq('tenant_id', tenant.dbTenantId)
        .is('registration_deleted_at', null)
        .order('created_at', { ascending: false })
        .limit(safeLimit);
      if (lErr) throw lErr;
      rawList = (leadRows || []).map((l) => mapLeadRow(l, existingPhones));
    }

    const seenBatchPhones = new Set();
    let skippedDuplicates = 0;
    let skippedInvalid = 0;

    const validContacts = [];
    for (const raw of rawList) {
      if (!raw || typeof raw !== 'object') continue;
      const mapped = mapCsvOrSubmittedContact(raw, source);
      if (!mapped) {
        skippedInvalid += 1;
        continue;
      }

      const pk = phoneKey(mapped.mobile);
      if (!pk || existingPhones.has(pk) || seenBatchPhones.has(pk)) {
        skippedDuplicates += 1;
        continue;
      }
      seenBatchPhones.add(pk);

      validContacts.push({
        campaign_id,
        tenant_id: tenant.dbTenantId,
        ...mapped,
        source_type: source,
        lead_id: source === 'leads' ? mapped.lead_id : null,
        source_contact_id: source === 'contact_list' ? mapped.source_contact_id : null,
        call_status: 'pending',
      });
    }

    if (validContacts.length === 0) {
      if (skippedDuplicates > 0) {
        return NextResponse.json({
          success: true,
          count: 0,
          skippedDuplicates,
          skippedInvalid,
          source,
          message: `All ${skippedDuplicates} matching contact(s) are already present in this campaign.`,
        }, { status: 200 });
      }
      return NextResponse.json({
        success: false,
        error: source === 'csv'
          ? 'No valid contacts with 10-digit phone numbers found in CSV upload.'
          : `No eligible contacts with valid 10-digit phone numbers found in ${source}.`,
      }, { status: 400 });
    }

    // Insert in clean 500-row batches so large bulk imports succeed reliably
    const INSERT_CHUNK = 500;
    for (let i = 0; i < validContacts.length; i += INSERT_CHUNK) {
      const slice = validContacts.slice(i, i + INSERT_CHUNK);
      const { error: insertError } = await adminClient
        .from('ai_campaign_contacts')
        .insert(slice);
      if (insertError) throw insertError;
    }

    const newTotal = await syncCampaignContactTotal(adminClient, campaign_id, tenant.dbTenantId);

    await logAuditAction({
      userId: actor.user.id,
      userEmail: actor.user.email,
      action: 'IMPORT_AI_CAMPAIGN_CONTACTS',
      module: 'aicallcenter',
      details: {
        campaignId: campaign_id,
        source,
        count: validContacts.length,
        skippedDuplicates,
        skippedInvalid,
        importAllMatched,
      },
    }).catch(() => {});

    return NextResponse.json({
      success: true,
      count: validContacts.length,
      skippedDuplicates,
      skippedInvalid,
      totalContacts: newTotal,
      source,
    }, { status: 200 });
  } catch (error) {
    if (error instanceof AuthGuardError) return authErrorResponse(error);
    if (error instanceof AiVoiceScopeError || error instanceof CallContactsError) return NextResponse.json({ error: error.message }, { status: error.status });
    console.error('Upload Contacts Error:', error);
    return NextResponse.json({ error: error?.message || 'Failed to upload contacts' }, { status: 500 });
  }
}
