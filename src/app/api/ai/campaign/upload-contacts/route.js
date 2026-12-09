import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { requireAdminUser, authErrorResponse, AuthGuardError } from '@/lib/serverAuthGuard';
import { resolveAiTenantContext } from '@/lib/aiChatContext';
import { contactsContext, CallContactsError } from '@/lib/callCenterContacts';
import { logAuditAction } from '@/app/actions/audit';

const AI_CALL_MODULES = ['aicallcenter', 'aiadmin', 'calladmin'];

function getAdmin() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY
  );
}

function digitsOnly(val) {
  return String(val || '').replace(/\D/g, '');
}

function phoneKey(val) {
  const d = digitsOnly(val);
  return d.length >= 10 ? d.slice(-10) : d;
}

function pickValidMobile(...candidates) {
  for (const cand of candidates) {
    const clean = String(cand || '').trim();
    if (digitsOnly(clean).length >= 10) return clean;
  }
  return '';
}

function formatLeadStage(rawStatus) {
  const raw = String(rawStatus || '').trim();
  if (!raw) return '';
  if (raw.includes('>')) {
    const parts = raw.split('>').map((s) => s.trim()).filter(Boolean);
    return parts[parts.length - 1] || raw;
  }
  return raw;
}

function mapLeadRow(l, existingPhones = new Set()) {
  const mobile = pickValidMobile(
    l.phone,
    l.business_contact_1,
    l.cp1_mobile_1,
    l.business_contact_2,
    l.cp2_mobile_1,
    l.cp1_mobile_2,
    l.cp2_mobile_2
  );
  const name = String(l.name || l.cp1_name || l.company || l.cp2_name || l.cp3_name || '').trim();
  const stageLabel = formatLeadStage(l.status);
  const key = phoneKey(mobile);
  return {
    id: l.id,
    lead_id: l.id,
    lead_ref_id: l.lead_ref_id || '',
    name,
    mobile,
    company_name: String(l.company || '').trim(),
    state: String(l.state_name || '').trim(),
    district: String(l.district_name || l.city_name || '').trim(),
    product_interest: String(l.requirement || '').trim(),
    stage: stageLabel,
    our_company: String(l.our_company || '').trim(),
    source_name: String(l.source_name || l.source || '').trim(),
    business_type: String(l.business_type || '').trim(),
    custom_1: stageLabel || String(l.status || '').trim(),
    custom_2: String(l.our_company || '').trim(),
    custom_3: String(l.source_name || l.business_type || '').trim(),
    source_type: 'leads',
    created_at: l.created_at || null,
    alreadyInCampaign: Boolean(key && existingPhones.has(key)),
  };
}

function mapCallContactRow(r, groupNamesByContact = new Map(), existingPhones = new Set()) {
  const mobile = pickValidMobile(r.mobile, r.alternate);
  const details = r.details && typeof r.details === 'object' ? r.details : {};
  const company = String(details.designation || details.department || '').trim();
  const groupNames = groupNamesByContact.get(String(r.id)) || [];
  const key = phoneKey(mobile);
  return {
    id: r.id,
    source_contact_id: r.id,
    name: String(r.name || '').trim(),
    mobile,
    company_name: company,
    branch_code: String(r.branch_code || '').trim(),
    scope: String(r.scope || 'shared'),
    groups: groupNames,
    custom_1: String(r.branch_code || '').trim(),
    custom_2: groupNames.join(', '),
    custom_3: String(r.scope || 'shared'),
    source_type: 'contact_list',
    alreadyInCampaign: Boolean(key && existingPhones.has(key)),
  };
}

async function loadExistingPhoneKeys(adminClient, campaignId) {
  const { data } = await adminClient
    .from('ai_campaign_contacts')
    .select('mobile')
    .eq('campaign_id', campaignId);
  const set = new Set();
  for (const row of data || []) {
    const pk = phoneKey(row.mobile);
    if (pk) set.add(pk);
  }
  return set;
}

export async function GET(req) {
  try {
    const actor = await requireAdminUser({ allowModuleKeys: AI_CALL_MODULES });
    const { searchParams } = new URL(req.url);
    const campaignId = searchParams.get('campaign_id') || '';
    const source = searchParams.get('source') === 'contact_list' ? 'contact_list' : 'leads';
    const search = String(searchParams.get('search') || '').trim().toLowerCase();
    const limit = Math.min(250, Math.max(1, Number(searchParams.get('limit')) || 100));

    if (!campaignId) {
      return NextResponse.json({ error: 'Missing campaign_id' }, { status: 400 });
    }

    const adminClient = getAdmin();
    const { data: campaign, error: cErr } = await adminClient
      .from('ai_campaigns')
      .select('id, tenant_id, branch_code')
      .eq('id', campaignId)
      .single();

    if (cErr || !campaign) {
      return NextResponse.json({ error: 'Campaign not found' }, { status: 404 });
    }

    const tenant = await resolveAiTenantContext(adminClient, actor.tenantId || actor.company || 'TNT00002');
    if (!actor.isMaster && campaign.tenant_id && campaign.tenant_id !== tenant.dbTenantId) {
      return NextResponse.json({ error: 'Unauthorized campaign scope' }, { status: 403 });
    }

    const existingPhones = await loadExistingPhoneKeys(adminClient, campaignId);

    if (source === 'contact_list') {
      const contactScope = searchParams.get('contactScope') || 'all';
      const groupId = searchParams.get('groupId') || '';
      const branch = searchParams.get('branch') || 'all';

      try {
        await contactsContext(adminClient, actor.user.id, {
          tenantId: tenant.dbTenantId,
          branch: branch !== 'all' ? branch : undefined,
        });
      } catch (err) {
        if (err instanceof CallContactsError && !actor.isMaster) {
          return NextResponse.json({ error: err.message }, { status: err.status || 403 });
        }
      }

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
          .order('name', { ascending: true })
          .limit(600),
      ]);

      if (contactsRes.error) throw contactsRes.error;

      const visibleGroups = (groupsRes.data || []).filter(
        (g) => g.scope === 'shared' || g.owner_user_id === actor.user.id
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
          if (branch && branch !== 'all' && r.branch_code !== branch) return false;
          if (groupId && !contactIdsInSelectedGroup.has(String(r.id))) return false;
          return true;
        })
        .map((r) => mapCallContactRow(r, groupNamesByContact, existingPhones))
        .filter((item) => Boolean(item.mobile));

      const branches = Array.from(
        new Set((contactsRes.data || []).map((r) => r.branch_code).filter(Boolean))
      ).sort();

      const filtered = search
        ? allMapped.filter((item) =>
            `${item.name} ${item.mobile} ${item.company_name} ${item.branch_code} ${item.groups.join(' ')}`
              .toLowerCase()
              .includes(search)
          )
        : allMapped;

      const items = filtered.slice(0, limit);
      const readyCount = items.filter((i) => !i.alreadyInCampaign).length;
      const alreadyAddedCount = items.length - readyCount;

      return NextResponse.json({
        success: true,
        source: 'contact_list',
        sourceLabel: 'Call Center Contact List (call_contacts)',
        totalMatched: filtered.length,
        readyCount,
        alreadyAddedCount,
        items,
        filters: {
          groups: visibleGroups.map((g) => ({ id: g.id, name: g.name, scope: g.scope })),
          branches,
        },
      });
    }

    // Source: CRM Leads (`leads` table)
    const stageFilter = String(searchParams.get('stage') || '').trim().toLowerCase();
    const stateFilter = String(searchParams.get('state') || '').trim().toLowerCase();
    const companyFilter = String(searchParams.get('ourCompany') || '').trim().toLowerCase();
    const sourceFilter = String(searchParams.get('sourceName') || '').trim().toLowerCase();

    const { data: leadRows, error: lErr } = await adminClient
      .from('leads')
      .select('id, created_at, name, company, cp1_name, cp2_name, cp3_name, phone, business_contact_1, business_contact_2, cp1_mobile_1, cp1_mobile_2, cp2_mobile_1, cp2_mobile_2, state_name, district_name, city_name, requirement, status, source, source_name, our_company, business_type, lead_ref_id')
      .eq('tenant_id', tenant.dbTenantId)
      .is('registration_deleted_at', null)
      .order('created_at', { ascending: false })
      .limit(500);

    if (lErr) throw lErr;

    const mappedAll = (leadRows || [])
      .map((l) => mapLeadRow(l, existingPhones))
      .filter((item) => Boolean(item.mobile));

    const stages = Array.from(new Set(mappedAll.map((i) => i.stage).filter(Boolean))).sort();
    const states = Array.from(new Set(mappedAll.map((i) => i.state).filter(Boolean))).sort();
    const companies = Array.from(new Set(mappedAll.map((i) => i.our_company).filter(Boolean))).sort();
    const sources = Array.from(new Set(mappedAll.map((i) => i.source_name).filter(Boolean))).sort();

    const filtered = mappedAll.filter((item) => {
      if (stageFilter && item.stage.toLowerCase() !== stageFilter) return false;
      if (stateFilter && item.state.toLowerCase() !== stateFilter) return false;
      if (companyFilter && item.our_company.toLowerCase() !== companyFilter) return false;
      if (sourceFilter && item.source_name.toLowerCase() !== sourceFilter) return false;
      if (search) {
        const hay = `${item.name} ${item.company_name} ${item.mobile} ${item.state} ${item.district} ${item.product_interest} ${item.stage} ${item.lead_ref_id}`.toLowerCase();
        if (!hay.includes(search)) return false;
      }
      return true;
    });

    const items = filtered.slice(0, limit);
    const readyCount = items.filter((i) => !i.alreadyInCampaign).length;
    const alreadyAddedCount = items.length - readyCount;

    return NextResponse.json({
      success: true,
      source: 'leads',
      sourceLabel: 'CRM Leads (leads table)',
      totalMatched: filtered.length,
      readyCount,
      alreadyAddedCount,
      items,
      filters: { stages, states, companies, sources },
    });
  } catch (error) {
    if (error instanceof AuthGuardError) return authErrorResponse(error);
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
    } = body || {};

    if (!campaign_id) {
      return NextResponse.json({ error: 'Missing campaign_id' }, { status: 400 });
    }

    const adminClient = getAdmin();
    const { data: campaign, error: cErr } = await adminClient
      .from('ai_campaigns')
      .select('id, tenant_id, total_contacts, branch_code')
      .eq('id', campaign_id)
      .single();

    if (cErr || !campaign) {
      return NextResponse.json({ error: 'Campaign not found' }, { status: 404 });
    }

    const tenant = await resolveAiTenantContext(adminClient, actor.tenantId || actor.company || 'TNT00002');
    if (!actor.isMaster && campaign.tenant_id && campaign.tenant_id !== tenant.dbTenantId) {
      return NextResponse.json({ error: 'Unauthorized campaign scope' }, { status: 403 });
    }

    let rawList = Array.isArray(contacts) ? contacts : [];

    // Fallback: if caller invoked source import without pre-selected items
    if (rawList.length === 0 && source === 'contact_list') {
      try {
        await contactsContext(adminClient, actor.user.id, {
          tenantId: tenant.dbTenantId,
          branch: branch !== 'all' ? branch : undefined,
        });
      } catch (err) {
        if (err instanceof CallContactsError && !actor.isMaster) {
          return NextResponse.json({ error: err.message }, { status: err.status || 403 });
        }
      }

      const safeLimit = Math.min(250, Math.max(1, Number(limit) || 100));
      if (groupId && contactScope === 'shared') {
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
        rawList = (rows || []).map((r) => mapCallContactRow(r));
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
        if (branch && branch !== 'all') {
          query = query.eq('branch_code', branch);
        }
        const { data: rows, error } = await query;
        if (error) throw error;
        rawList = (rows || []).map((r) => mapCallContactRow(r));
      }
    } else if (rawList.length === 0 && source === 'leads') {
      const safeLimit = Math.min(250, Math.max(1, Number(limit) || 100));
      const { data: leadRows, error: lErr } = await adminClient
        .from('leads')
        .select('id, created_at, name, company, cp1_name, cp2_name, cp3_name, phone, business_contact_1, business_contact_2, cp1_mobile_1, cp1_mobile_2, cp2_mobile_1, cp2_mobile_2, state_name, district_name, city_name, requirement, status, source, source_name, our_company, business_type, lead_ref_id')
        .eq('tenant_id', tenant.dbTenantId)
        .is('registration_deleted_at', null)
        .order('created_at', { ascending: false })
        .limit(safeLimit);
      if (lErr) throw lErr;
      rawList = (leadRows || []).map((l) => mapLeadRow(l));
    }

    const existingPhones = await loadExistingPhoneKeys(adminClient, campaign_id);
    const seenBatchPhones = new Set();
    let skippedDuplicates = 0;

    const validContacts = [];
    for (const raw of rawList) {
      if (!raw || typeof raw !== 'object') continue;
      const norm = {};
      for (const key in raw) {
        norm[key.toLowerCase()] = raw[key];
        norm[key.toLowerCase().replace(/[^a-z0-9]/g, '')] = raw[key];
      }

      const rawMobile =
        norm.mobile || norm.phone || norm.business_contact_1 || norm.businesscontact1 || norm.cp1_mobile_1 || norm.cp1mobile1 || '';
      const cleanMobile = digitsOnly(rawMobile);
      if (cleanMobile.length < 10) continue;

      const pk = phoneKey(cleanMobile);
      if (existingPhones.has(pk) || seenBatchPhones.has(pk)) {
        skippedDuplicates += 1;
        continue;
      }
      seenBatchPhones.add(pk);

      const resolvedName = String(
        norm.name || norm.cp1_name || norm.cp1name || norm.company_name || norm.companyname || norm.company || ''
      ).trim();
      const resolvedCompany = String(
        norm.company_name || norm.companyname || norm.company || ''
      ).trim();
      const resolvedInterest = String(
        norm.product_interest || norm.productinterest || norm.requirement || ''
      ).trim();
      const resolvedCustom1 = String(
        norm.custom_1 || norm.custom1 || norm.stage || norm.status || norm.branch_code || norm.branchcode || ''
      ).trim();
      const resolvedCustom2 = String(
        norm.custom_2 || norm.custom2 || norm.our_company || norm.ourcompany || ''
      ).trim();
      const resolvedCustom3 = String(
        norm.custom_3 || norm.custom3 || norm.source_name || norm.sourcename || ''
      ).trim();

      validContacts.push({
        campaign_id,
        tenant_id: campaign.tenant_id || tenant.dbTenantId,
        name: resolvedName || null,
        mobile: cleanMobile,
        company_name: resolvedCompany || null,
        state: String(norm.state || norm.state_name || norm.statename || '').trim() || null,
        district: String(norm.district || norm.district_name || norm.districtname || norm.city_name || '').trim() || null,
        product_interest: resolvedInterest || null,
        custom_1: resolvedCustom1 || null,
        custom_2: resolvedCustom2 || null,
        custom_3: resolvedCustom3 || null,
        source_type: String(norm.source_type || norm.sourcetype || source || 'csv').trim(),
        lead_id: norm.lead_id || norm.leadid || null,
        source_contact_id: norm.source_contact_id || norm.sourcecontactid || null,
        call_status: 'pending',
      });
    }

    if (validContacts.length === 0) {
      if (skippedDuplicates > 0) {
        return NextResponse.json({
          success: true,
          count: 0,
          skippedDuplicates,
          source,
          message: `All ${skippedDuplicates} matching contact(s) are already present in this campaign.`,
        }, { status: 200 });
      }
      return NextResponse.json({
        success: false,
        error: source === 'csv'
          ? 'No valid contacts found in upload.'
          : `No eligible contacts with valid phone numbers found in ${source}.`,
      }, { status: 400 });
    }

    const { error: insertError } = await adminClient
      .from('ai_campaign_contacts')
      .insert(validContacts);

    if (insertError) throw insertError;

    const newTotal = (campaign?.total_contacts || 0) + validContacts.length;
    await adminClient
      .from('ai_campaigns')
      .update({ total_contacts: newTotal })
      .eq('id', campaign_id);

    await logAuditAction({
      userId: actor.user.id,
      userEmail: actor.user.email,
      action: 'IMPORT_AI_CAMPAIGN_CONTACTS',
      module: 'aicallcenter',
      details: { campaignId: campaign_id, source, count: validContacts.length, skippedDuplicates },
    }).catch(() => {});

    return NextResponse.json({
      success: true,
      count: validContacts.length,
      skippedDuplicates,
      source,
    }, { status: 200 });
  } catch (error) {
    if (error instanceof AuthGuardError) return authErrorResponse(error);
    console.error('Upload Contacts Error:', error);
    return NextResponse.json({ error: 'Failed to upload contacts' }, { status: 500 });
  }
}
