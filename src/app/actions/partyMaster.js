'use server';

import { createClient as createSupabaseClient } from '@supabase/supabase-js';
import { logAuditAction } from '@/app/actions/audit';
import { createClient as createSessionClient } from '@/utils/supabase/server';
import { getSubItemPermissions } from '@/utils/permissionUtils';
import { getUserBranchAccess, matchesEntityBranchScope } from '@/utils/branchAccess';

const getAdminClient = () => {
  return createSupabaseClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY
  );
};

const DEFAULT_TENANT_ID = '00000000-0000-0000-0000-000000000001';

const TENANT_UUID_MAP = {
  'TNT00001': '0a37b8e8-1c28-4e19-8891-951fc3f8f8af',
  'TNT00002': '00000000-0000-0000-0000-000000000001',
  'TNT00003': '922d3e72-6588-457f-a562-4f1bdbf10d98'
};

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isUuid = (val) => Boolean(val && UUID_REGEX.test(String(val).trim()));

export async function resolveDbTenantUuid(tenantId) {
  if (!tenantId) return DEFAULT_TENANT_ID;
  const str = String(tenantId).trim();
  const upper = str.toUpperCase();
  if (TENANT_UUID_MAP[upper]) return TENANT_UUID_MAP[upper];
  const lower = str.toLowerCase();
  if (lower.includes('supuja')) return '0a37b8e8-1c28-4e19-8891-951fc3f8f8af';
  if (lower.includes('testing')) return '922d3e72-6588-457f-a562-4f1bdbf10d98';
  if (lower.includes('swan') || lower.includes('nsmlr') || lower.includes('nstl')) return DEFAULT_TENANT_ID;
  if (isUuid(str)) return str;
  return DEFAULT_TENANT_ID;
}

function getISTTimestamp() {
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true
  }).format(new Date());
}

/**
 * Safe JSON metadata parser & updater for party_master.business_nature
 * Ensures product authorizations, territory, team assignments, and channel links persist in Supabase
 */
function parsePartyMeta(businessNature) {
  if (!businessNature || typeof businessNature !== 'string') return {};
  if (businessNature.startsWith('SWAN_PARTY_META:')) {
    try {
      return JSON.parse(businessNature.slice('SWAN_PARTY_META:'.length));
    } catch {
      return {};
    }
  }
  return {};
}

export async function updatePartyMeta(adminClient, partyId, partialMeta) {
  try {
    const { data: current } = await adminClient
      .from('party_master')
      .select('business_nature')
      .eq('id', partyId)
      .maybeSingle();

    const existing = parsePartyMeta(current?.business_nature);
    const merged = { ...existing, ...partialMeta };
    const serialized = 'SWAN_PARTY_META:' + JSON.stringify(merged);

    await adminClient
      .from('party_master')
      .update({
        business_nature: serialized,
        updated_at: new Date().toISOString()
      })
      .eq('id', partyId);

    return merged;
  } catch (err) {
    console.warn('updatePartyMeta notice:', err.message);
    return partialMeta;
  }
}

/**
 * Fetch complete party list with hierarchy information (R03 Ready)
 */
export async function getPartyList(tenantId = DEFAULT_TENANT_ID, options = {}) {
  const adminClient = getAdminClient();
  const dbTenantId = await resolveDbTenantUuid(tenantId);
  try {
    let partyQuery = adminClient
      .from('party_master')
      .select('*, party_roles(*), party_contacts(*), party_commercial_terms(*), party_addresses(*)')
      .eq('tenant_id', dbTenantId)
      .order('created_at', { ascending: false });

    let { data, error } = await partyQuery;

    // Defensive fallback: If relational join fails (schema cache or FK issue), try simple select
    if (error) {
      console.warn('getPartyList relational query issue, trying simple select fallback:', error.message);
      const fallbackQuery = await adminClient
        .from('party_master')
        .select('*')
        .eq('tenant_id', dbTenantId)
        .order('created_at', { ascending: false });

      if (!fallbackQuery.error && fallbackQuery.data) {
        data = fallbackQuery.data;
        error = null;
      }
    }

    if (error) {
      console.error('Error fetching party list:', error);
      if (options.throwOnError) throw error;
      return [];
    }

    // Defensive lookup map to resolve parent names if relational joins fail
    const parties = data || [];
    const partyMap = new Map();
    parties.forEach(p => partyMap.set(p.id, p));

    // Fetch related leads for parties originated from leads
    const leadIds = [...new Set(parties.map(p => p.source_lead_id).filter(Boolean))];
    const leadMap = new Map();
    const leadsPromise = (async () => {
      if (leadIds.length === 0) return;
      try {
        const { data: leadsData } = await adminClient.from('leads').select('*').in('id', leadIds);
        if (leadsData) {
          leadsData.forEach(l => leadMap.set(l.id, l));
        }
      } catch (lErr) {
        console.warn('Could not fetch leads for party list:', lErr.message);
      }
    })();

    // Try to fetch authorizations and territories defensively
    let authMap = {};
    let territoryMap = {};
    let teamMap = {};

    try {
      const [authRes, terrRes, teamRes] = await Promise.all([
        adminClient.from('party_product_authorizations').select('*').eq('tenant_id', dbTenantId),
        adminClient.from('party_territory_allocations').select('*').eq('tenant_id', dbTenantId),
        adminClient.from('party_team_assignments').select('*').eq('tenant_id', dbTenantId)
      ]);

      if (authRes.data) {
        authRes.data.forEach(a => {
          if (!authMap[a.party_id]) authMap[a.party_id] = [];
          authMap[a.party_id].push(a);
        });
      }
      if (terrRes.data) {
        terrRes.data.forEach(t => {
          if (!territoryMap[t.party_id]) territoryMap[t.party_id] = [];
          territoryMap[t.party_id].push(t);
        });
      }
      if (teamRes.data) {
        teamRes.data.forEach(m => {
          if (!teamMap[m.party_id]) teamMap[m.party_id] = [];
          teamMap[m.party_id].push(m);
        });
      }
    } catch (e) {
      console.warn('Optional tables not yet migrated or query failed:', e.message);
    }

    await leadsPromise;

    const activityFormatter = new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric',
      hour: '2-digit', minute: '2-digit', hour12: true
    });
    const enrichedData = parties.map(item => {
      const meta = parsePartyMeta(item.business_nature);
      
      const distId = item.parent_distributor_id || meta.parent_distributor_id || null;
      const dealerId = item.parent_dealer_id || meta.parent_dealer_id || null;

      const parentDist = distId ? partyMap.get(distId) : null;
      const parentDealer = dealerId ? partyMap.get(dealerId) : null;
      
      // If subdealer, auto-derive distributor from parent dealer if not directly set
      const effectiveDist = parentDist || (parentDealer?.parent_distributor_id ? partyMap.get(parentDealer.parent_distributor_id) : (parentDealer ? partyMap.get(parsePartyMeta(parentDealer.business_nature).parent_distributor_id) : null));

      const lead = item.source_lead_id ? leadMap.get(item.source_lead_id) : null;
      const roles = item.party_roles || [];
      const contacts = item.party_contacts || [];
      const addresses = item.party_addresses || [];
      const commercialTerms = item.party_commercial_terms || [];
      const primaryComm = commercialTerms[0] || null;

      const primaryRole = roles[0]?.role_type;
      const pType = item.party_type || (primaryRole === 'DISTRIBUTOR' ? 'Distributor' : primaryRole === 'DIRECT_CUSTOMER' ? 'Sub-Dealer' : (lead?.business_type?.toLowerCase().includes('distributor') ? 'Distributor' : lead?.business_type?.toLowerCase().includes('sub') ? 'Sub-Dealer' : 'Dealer'));

      const primaryContact = contacts.find(c => c.is_primary) || contacts[0];
      const primaryAddress = addresses.find(a => a.is_primary) || addresses[0];

      // Merge authorizations, territory, and team from DB tables OR meta fallback
      const prodAuths = (authMap[item.id] && authMap[item.id].length > 0) 
        ? authMap[item.id] 
        : (meta.product_authorizations || []);
      
      const terrAllocs = (territoryMap[item.id] && territoryMap[item.id].length > 0)
        ? territoryMap[item.id]
        : (meta.territory ? [meta.territory] : (meta.territory_allocations || []));

      const teamAssigns = (teamMap[item.id] && teamMap[item.id].length > 0)
        ? teamMap[item.id]
        : (meta.team_assignments || []);

      return {
        ...item,
        lead: lead,
        party_type: pType,
        our_company: ['NSTL', 'NSTLP'].includes(item.our_company || meta.our_company || lead?.our_company) ? 'NSTLP' : (item.our_company || meta.our_company || lead?.our_company || 'NSMLR'),
        final_status: item.party_status === 'Draft_From_Lead' ? 'Draft' : (item.party_status || 'Draft'),
        workflow_status: item.party_status === 'Draft_From_Lead' ? 'S00_TRANSFERRED' : (item.onboarding_stage || 'S01_Approved'),
        state_name: item.state_name || primaryAddress?.state_name || lead?.state_name || lead?.state || 'Punjab',
        district_name: item.district_name || primaryAddress?.district_name || lead?.district_name || lead?.district || '',
        address: item.address || primaryAddress?.address_line_1 || lead?.address || '',
        pincode: item.pincode || primaryAddress?.pincode || lead?.pin_code || lead?.pincode || '',
        tehsil: item.tehsil || lead?.tehsil_name || lead?.tehsil || '',
        block_name: item.block_name || lead?.block_name || '',
        city_village: item.city_village || meta.city_village || lead?.city_name || lead?.city || '',
        sales_target_location_id: item.sales_target_location_id || meta.sales_target_location_id || lead?.sales_target_location_id || null,
        order_category: item.order_category || lead?.requirement || 'Rotavator',
        biz_contact_no_1: item.biz_contact_no_1 || meta.biz_contact_no_1 || lead?.business_contact_1 || item.primary_mobile || '',
        biz_contact_no_2: item.biz_contact_no_2 || meta.biz_contact_no_2 || lead?.business_contact_2 || '',
        biz_alt_no_1: item.biz_alt_no_1 || meta.biz_alt_no_1 || lead?.business_alt_1 || '',
        biz_alt_no_2: item.biz_alt_no_2 || meta.biz_alt_no_2 || lead?.business_alt_2 || '',
        biz_email_1: item.biz_email_1 || meta.biz_email_1 || lead?.business_email_1 || item.official_email || '',
        biz_email_2: item.biz_email_2 || meta.biz_email_2 || lead?.business_email_2 || '',
        biz_alt_email_1: item.biz_alt_email_1 || meta.biz_alt_email_1 || lead?.business_alt_email_1 || '',
        biz_alt_email_2: item.biz_alt_email_2 || meta.biz_alt_email_2 || lead?.business_alt_email_2 || '',
        contact_person_name_1: item.contact_person_name_1 || meta.contact_person_name_1 || primaryContact?.contact_name || lead?.name || lead?.cp1_name || item.firm_name,
        contact_mobile_1_1: item.contact_mobile_1_1 || meta.contact_mobile_1_1 || primaryContact?.primary_mobile || lead?.phone || lead?.cp1_mobile_1 || item.primary_mobile,
        contact_mobile_1_2: item.contact_mobile_1_2 || meta.contact_mobile_1_2 || lead?.cp1_mobile_2 || '',
        contact_alt_mobile_1_1: item.contact_alt_mobile_1_1 || meta.contact_alt_mobile_1_1 || lead?.cp1_alt_1 || '',
        contact_alt_mobile_1_2: item.contact_alt_mobile_1_2 || meta.contact_alt_mobile_1_2 || lead?.cp1_alt_2 || '',
        contact_email_1_2: item.contact_email_1_2 || meta.contact_email_1_2 || lead?.cp1_email_2 || lead?.email || '',
        contact_alt_email_1_1: item.contact_alt_email_1_1 || meta.contact_alt_email_1_1 || lead?.cp1_alt_1 || '',
        contact_person_name_2: item.contact_person_name_2 || meta.contact_person_name_2 || lead?.cp2_name || '',
        contact_mobile_2_1: item.contact_mobile_2_1 || meta.contact_mobile_2_1 || lead?.cp2_mobile_1 || '',
        contact_mobile_2_2: item.contact_mobile_2_2 || meta.contact_mobile_2_2 || lead?.cp2_mobile_2 || '',
        contact_alt_mobile_2_1: item.contact_alt_mobile_2_1 || meta.contact_alt_mobile_2_1 || lead?.cp2_alt_1 || '',
        contact_alt_mobile_2_2: item.contact_alt_mobile_2_2 || meta.contact_alt_mobile_2_2 || lead?.cp2_alt_2 || '',
        contact_email_2_2: item.contact_email_2_2 || meta.contact_email_2_2 || lead?.cp2_email_2 || '',
        contact_alt_email_2_1: item.contact_alt_email_2_1 || meta.contact_alt_email_2_1 || lead?.cp2_email_1 || '',
        contact_person_name_3: item.contact_person_name_3 || meta.contact_person_name_3 || lead?.cp3_name || '',
        contact_mobile_3_1: item.contact_mobile_3_1 || meta.contact_mobile_3_1 || lead?.cp3_mobile_1 || '',
        contact_mobile_3_2: item.contact_mobile_3_2 || meta.contact_mobile_3_2 || lead?.cp3_mobile_2 || '',
        contact_alt_mobile_3_1: item.contact_alt_mobile_3_1 || meta.contact_alt_mobile_3_1 || lead?.cp3_alt_1 || '',
        contact_alt_mobile_3_2: item.contact_alt_mobile_3_2 || meta.contact_alt_mobile_3_2 || lead?.cp3_alt_2 || '',
        contact_email_3_1: item.contact_email_3_1 || meta.contact_email_3_1 || lead?.cp3_email_1 || '',
        contact_email_3_2: item.contact_email_3_2 || meta.contact_email_3_2 || lead?.cp3_email_2 || '',
        contact_alt_email_3_1: item.contact_alt_email_3_1 || meta.contact_alt_email_3_1 || lead?.cp3_email_2 || '',
        gstin: item.gstin && item.gstin.includes('Error creating party') ? '' : (item.gstin || lead?.business_gst || ''),
        pan: item.pan || lead?.pan || '',
        parent_distributor_id: distId,
        parent_dealer_id: dealerId,
        parent_distributor_name: effectiveDist?.firm_name || null,
        parent_dealer_name: parentDealer?.firm_name || null,
        parent_distributor: effectiveDist ? {
          id: effectiveDist.id,
          party_universal_code: effectiveDist.party_universal_code,
          distributor_code: effectiveDist.distributor_code || effectiveDist.party_universal_code,
          firm_name: effectiveDist.firm_name
        } : null,
        parent_dealer: parentDealer ? {
          id: parentDealer.id,
          party_universal_code: parentDealer.party_universal_code,
          dealer_code: parentDealer.dealer_code || parentDealer.party_universal_code,
          firm_name: parentDealer.firm_name
        } : null,
        zone: item.zone || meta.zone || (terrAllocs[0]?.zone) || null,
        dealership_type: item.dealership_type || meta.dealership_type || 'EXCLUSIVE_SWAN',
        showroom_area_sqft: item.showroom_area_sqft || meta.showroom_area_sqft || 2500,
        billing_route_type: item.billing_route_type || meta.billing_route_type || 'DIRECT_COMPANY_BILLING',
        commercial_status: item.commercial_status || meta.commercial_status || (commercialTerms.length > 0 ? 'Completed' : null),
        security_deposit_amount: item.security_deposit_amount ?? primaryComm?.security_deposit_amount ?? meta.security_deposit_amount ?? 0,
        security_deposit_date: item.security_deposit_date || meta.security_deposit_date || null,
        security_mode: item.security_mode || meta.security_mode || 'Cheque',
        receipt_no: item.receipt_no || meta.receipt_no || '',
        distributor_commission_percent: item.distributor_commission_percent ?? meta.distributor_commission_percent ?? 2.5,
        billing_first_date: item.billing_first_date || meta.billing_first_date || null,
        billing_first_amount: item.billing_first_amount ?? meta.billing_first_amount ?? null,
        billing_first_status: item.billing_first_status || meta.billing_first_status || 'Pending',
        assigned_districts: meta.assigned_districts || meta.headquarter_districts || (item.district_name ? item.district_name.split(',').map(s => s.trim()).filter(Boolean) : []),
        headquarter_districts: meta.headquarter_districts || meta.assigned_districts || (item.district_name ? item.district_name.split(',').map(s => s.trim()).filter(Boolean) : []),
        credit_limit: item.credit_limit ?? primaryComm?.credit_limit ?? meta.credit_limit ?? 0,
        credit_days: item.credit_days ?? primaryComm?.credit_days ?? meta.credit_days ?? 30,
        product_category: (prodAuths[0]?.product_category) || item.product_category || meta.product_category || null,
        product_authorizations: prodAuths,
        territory_allocations: terrAllocs,
        team_assignments: teamAssigns,
        external_sap_code: item.external_sap_code || meta.external_sap_code || meta.custom_party_code || null,
        operational_status: meta.operational_status || {
          status: meta.activation_status || item.party_status || 'Draft',
          substage: meta.activation_substage || '',
          remarks: meta.activation_remarks || ''
        },
        activation_status: meta.activation_status || item.party_status,
        activation_substage: meta.activation_substage || '',
        activation_remarks: meta.activation_remarks || '',
        meta_stages: meta.stages || {},
        stage_audit: meta.stage_audit || {},
        last_activity: meta.last_activity || {
          stage: (item.onboarding_stage || 'S01').slice(0, 3).toUpperCase(),
          emp_name: item.created_by || 'Admin',
          timestamp: item.updated_at 
            ? activityFormatter.format(new Date(item.updated_at))
            : 'Recently'
        },
        meta: meta
      };
    });

    return enrichedData;
  } catch (err) {
    console.error('Critical failure in getPartyList:', err);
    if (options.throwOnError) throw err;
    return [];
  }
}

/**
 * Normalize branch/company token into a clean branch code for Party IDs (PTY-{BRANCH}-{SEQ})
 */
function resolvePartyBranchCode(rawBranch = '', tenantUuid = DEFAULT_TENANT_ID) {
  const cleanCompUpper = String(rawBranch || '').toUpperCase().trim();

  if (!cleanCompUpper) {
    if (tenantUuid === '0a37b8e8-1c28-4e19-8891-951fc3f8f8af') return 'SUPUJA';
    if (tenantUuid === '922d3e72-6588-457f-a562-4f1bdbf10d98') return 'HQ';
    return 'NSMLR';
  }

  if (['NSTL', 'NSTLP'].includes(cleanCompUpper)) return 'NSTLP';
  if (cleanCompUpper.startsWith('NSE') || cleanCompUpper.includes('ENTERPRISES')) {
    const digitMatch = cleanCompUpper.match(/\d+/);
    return digitMatch ? `NSE${digitMatch[0]}` : (cleanCompUpper.replace(/[^A-Z0-9]/g, '').slice(0, 16) || 'NSMLR');
  }
  if (cleanCompUpper.includes('AUTOCOMP') || cleanCompUpper.startsWith('NSACPL')) return 'NSACPL1';
  if (cleanCompUpper === 'NSG' || cleanCompUpper.includes('HEADQUARTER')) return 'NSG';
  if (cleanCompUpper.includes('SUPUJA')) return 'SUPUJA';
  return cleanCompUpper.replace(/[^A-Z0-9]/g, '').slice(0, 16) || 'NSMLR';
}

async function getPartyCodeConfig(tenantId = 'TNT00002', branch = 'All Branches') {
  const defaults = {
    partyPrefix: 'PTY-',
    includeBranch: true,
    padLength: 6,
    startSeq: 1,
    distPrefix: 'DST-',
    dlrPrefix: 'DLR-',
    subPrefix: 'SUB-'
  };

  try {
    const { getPartyMasterConfig } = await import('@/app/actions/partyMasterConfig');
    const cfgRes = await getPartyMasterConfig(tenantId, branch);
    const g = cfgRes?.success ? cfgRes.config?.general : null;
    if (!g) return defaults;

    const parsedPad = parseInt(g.sequence_padding, 10);
    const parsedStart = parseInt(g.start_sequence, 10);
    return {
      partyPrefix: g.party_code_prefix ? String(g.party_code_prefix).trim() : defaults.partyPrefix,
      includeBranch: g.include_branch_code !== undefined ? Boolean(g.include_branch_code) : defaults.includeBranch,
      padLength: (!isNaN(parsedPad) && parsedPad > 0) ? parsedPad : defaults.padLength,
      startSeq: (!isNaN(parsedStart) && parsedStart > 0) ? parsedStart : defaults.startSeq,
      distPrefix: g.distributor_code_prefix ? String(g.distributor_code_prefix).trim() : defaults.distPrefix,
      dlrPrefix: g.dealer_code_prefix ? String(g.dealer_code_prefix).trim() : defaults.dlrPrefix,
      subPrefix: g.subdealer_code_prefix ? String(g.subdealer_code_prefix).trim() : defaults.subPrefix
    };
  } catch (_) {
    return defaults;
  }
}

async function getMaxPartySequenceForPrefix(adminClient, prefix, startSeq = 1) {
  let maxNum = startSeq > 0 ? (startSeq - 1) : 0;
  const PAGE_SIZE = 1000;
  let from = 0;

  while (true) {
    const { data, error } = await adminClient
      .from('party_master')
      .select('party_universal_code')
      .like('party_universal_code', `${prefix}%`)
      .range(from, from + PAGE_SIZE - 1);

    if (error || !Array.isArray(data) || data.length === 0) break;

    for (const row of data) {
      const code = row.party_universal_code || '';
      if (!code.startsWith(prefix)) continue;
      const tail = code.slice(prefix.length);
      if (/^\d+$/.test(tail)) {
        const numPart = parseInt(tail, 10);
        if (!isNaN(numPart) && numPart > maxNum) {
          maxNum = numPart;
        }
      }
    }

    if (data.length < PAGE_SIZE) break;
    from += PAGE_SIZE;
  }

  return maxNum;
}

/**
 * Helper to generate atomic branch-prefixed party codes (e.g., PTY-NSMLR-000001, PTY-NSTLP-000001)
 * Fully dynamic and synchronized with Party Master Config (prefixes, padding & start numbers)
 */
export async function generateBranchPartyCode(adminClient, rawBranch = 'NSMLR', tenantId = 'TNT00002', minSeqFloor = 0) {
  const resolvedUuid = await resolveDbTenantUuid(tenantId);
  const branch = resolvePartyBranchCode(rawBranch, resolvedUuid);
  const cfg = await getPartyCodeConfig(tenantId, branch);
  const prefix = cfg.includeBranch ? `${cfg.partyPrefix}${branch}-` : `${cfg.partyPrefix}`;

  const maxNum = await getMaxPartySequenceForPrefix(adminClient, prefix, cfg.startSeq);
  const nextSeq = Math.max(maxNum, minSeqFloor) + 1;
  const seqFormatted = String(nextSeq).padStart(cfg.padLength, '0');
  return `${prefix}${seqFormatted}`;
}

/**
 * Helper to generate a block of consecutive branch party codes for batch importing
 */
export async function generateBranchPartyCodesBatch(adminClient, branchCounts = {}, tenantId = 'TNT00002') {
  const result = {};
  const resolvedUuid = await resolveDbTenantUuid(tenantId);

  for (const [rawBranch, count] of Object.entries(branchCounts)) {
    if (!count || count <= 0) continue;
    const branch = resolvePartyBranchCode(rawBranch, resolvedUuid);
    const cfg = await getPartyCodeConfig(tenantId, branch);
    const prefix = cfg.includeBranch ? `${cfg.partyPrefix}${branch}-` : `${cfg.partyPrefix}`;

    const maxNum = await getMaxPartySequenceForPrefix(adminClient, prefix, cfg.startSeq);

    const codes = [];
    for (let i = 1; i <= count; i++) {
      const seqFormatted = String(maxNum + i).padStart(cfg.padLength, '0');
      codes.push(`${prefix}${seqFormatted}`);
    }
    result[branch] = codes;
  }

  return result;
}

/**
 * Helper to generate atomic channel codes (e.g. DLR-NSMLR-000001, DST-NSTLP-000001)
 */
async function generateChannelCode(adminClient, partyType, branchCode = 'NSMLR', seqNumber = null, tenantId = 'TNT00002') {
  const resolvedUuid = await resolveDbTenantUuid(tenantId);
  const cleanBranch = resolvePartyBranchCode(branchCode, resolvedUuid);
  const cfg = await getPartyCodeConfig(tenantId, cleanBranch);

  const pfx = partyType === 'Distributor'
    ? cfg.distPrefix.replace(/-$/, '')
    : partyType === 'Sub-Dealer'
      ? cfg.subPrefix.replace(/-$/, '')
      : cfg.dlrPrefix.replace(/-$/, '');

  const seqPart = seqNumber || String(Date.now().toString().slice(-cfg.padLength)).padStart(cfg.padLength, '0');
  return cfg.includeBranch ? `${pfx}-${cleanBranch}-${seqPart}` : `${pfx}-${seqPart}`;
}

const VALID_PARTY_MASTER_COLUMNS = [
  'id', 'tenant_id', 'party_universal_code', 'firm_name', 'legal_name', 'trade_name',
  'constitution_type', 'business_nature', 'gstin', 'pan', 'cin', 'udyam_number',
  'official_email', 'primary_mobile', 'website', 'party_status', 'onboarding_stage',
  'acquisition_source', 'source_lead_id', 'sales_target_location_id', 'external_sap_code', 'created_by', 'created_at', 'updated_at'
];

const VALID_PARTY_STATUSES = [
  'Draft', 'Draft_From_Lead', 'Verification_Pending', 'Documents_Pending',
  'Commercial_Pending', 'Approval_Pending', 'Approved', 'Active',
  'Hold', 'Inactive', 'Blacklisted', 'Rejected', 'Closed'
];

const VALID_ONBOARDING_STAGES = [
  'S00_Party_Entry', 'S01_Registration', 'S02_Party_Classification',
  'S03_Dealer_Distributor_Mapping', 'S04_KYC_Commercial_Verification',
  'S05_Product_Authorization', 'S06_Territory_Allocation',
  'S07_Employee_Assignment', 'S08_Party_Activation'
];

const VALID_CONSTITUTIONS = [
  'PROPRIETORSHIP', 'PARTNERSHIP', 'LLP', 'PRIVATE_LIMITED',
  'PUBLIC_LIMITED', 'INDIVIDUAL_FARMER', 'GOVERNMENT_DEPT'
];

/**
 * Create New Party Master (S00) with proper channel codes & relationship tracking
 */
export async function createPartyMaster(partyData, tenantId = DEFAULT_TENANT_ID, createdBy = 'System Admin') {
  const adminClient = getAdminClient();

  const { primary_contact_name, ...cleanPartyData } = partyData;

  const resolvedTenantUuid = await resolveDbTenantUuid(tenantId);
  const rawComp = cleanPartyData.our_company || (typeof tenantId === 'string' && ['NSMLR', 'NSTLP', 'NSTL'].includes(tenantId.toUpperCase().trim()) ? tenantId : '');
  const branchCode = resolvePartyBranchCode(rawComp, resolvedTenantUuid);
  const partyType = partyData.party_type || partyData.party_category || 'Dealer';

  const sanitizedStatus = VALID_PARTY_STATUSES.includes(cleanPartyData.party_status)
    ? cleanPartyData.party_status
    : 'Draft';

  const sanitizedStage = VALID_ONBOARDING_STAGES.includes(cleanPartyData.onboarding_stage)
    ? cleanPartyData.onboarding_stage
    : 'S00_Party_Entry';

  const sanitizedConstitution = VALID_CONSTITUTIONS.includes(cleanPartyData.constitution_type)
    ? cleanPartyData.constitution_type
    : 'PROPRIETORSHIP';

  const dbPayload = {
    tenant_id: resolvedTenantUuid,
    party_universal_code: '',
    firm_name: cleanPartyData.firm_name || cleanPartyData.company || 'Draft Firm',
    legal_name: cleanPartyData.legal_name || cleanPartyData.firm_name || cleanPartyData.company || null,
    trade_name: cleanPartyData.trade_name || null,
    constitution_type: sanitizedConstitution,
    business_nature: cleanPartyData.business_nature || null,
    gstin: cleanPartyData.gstin || cleanPartyData.gst_no || null,
    pan: cleanPartyData.pan || cleanPartyData.pan_no || null,
    cin: cleanPartyData.cin || null,
    udyam_number: cleanPartyData.udyam_number || null,
    official_email: cleanPartyData.official_email || cleanPartyData.biz_email_1 || null,
    primary_mobile: cleanPartyData.primary_mobile || cleanPartyData.biz_contact_no_1 || cleanPartyData.phone || '0000000000',
    website: cleanPartyData.website || null,
    party_status: sanitizedStatus,
    onboarding_stage: sanitizedStage,
    acquisition_source: cleanPartyData.acquisition_source || 'CRM_LEAD',
    source_lead_id: isUuid(cleanPartyData.source_lead_id) ? String(cleanPartyData.source_lead_id).trim() : null,
    sales_target_location_id: isUuid(cleanPartyData.sales_target_location_id) ? String(cleanPartyData.sales_target_location_id).trim() : null,
    external_sap_code: cleanPartyData.external_sap_code || null,
    created_by: isUuid(cleanPartyData.created_by) ? String(cleanPartyData.created_by).trim() : null
  };

  let party = null;
  let error = null;
  let channelCode = '';
  let minSeqFloor = 0;

  for (let attempt = 0; attempt < 5; attempt++) {
    const partyCode = await generateBranchPartyCode(adminClient, branchCode, resolvedTenantUuid || tenantId, minSeqFloor);
    const seqMatch = partyCode.match(/-(\d+)$/);
    const seqNumber = seqMatch ? seqMatch[1] : null;
    channelCode = await generateChannelCode(adminClient, partyType, branchCode, seqNumber, resolvedTenantUuid || tenantId);
    dbPayload.party_universal_code = partyCode;

    let res = await adminClient
      .from('party_master')
      .insert([dbPayload])
      .select()
      .single();

    if (res.error && String(res.error.message || '').includes('sales_target_location_id')) {
      delete dbPayload.sales_target_location_id;
      res = await adminClient
        .from('party_master')
        .insert([dbPayload])
        .select()
        .single();
    }

    party = res.data;
    error = res.error;
    if (!error) break;

    const isCodeCollision =
      error.code === '23505' &&
      String(error.message || '').includes('party_universal_code');
    if (!isCodeCollision) break;

    const collidedNum = seqNumber ? parseInt(seqNumber, 10) : 0;
    if (!isNaN(collidedNum) && collidedNum > minSeqFloor) {
      minSeqFloor = collidedNum;
    } else {
      minSeqFloor += 1;
    }
  }

  if (error) {
    console.error('Error in createPartyMaster inserting party_master:', error);
    throw new Error(error.message);
  }

  // 1. Insert primary contact into party_contacts if provided
  const contactName = primary_contact_name || cleanPartyData.contact_person_name_1 || cleanPartyData.owner_name || cleanPartyData.contact_person;
  const mobile = cleanPartyData.contact_mobile_1_1 || cleanPartyData.primary_mobile || cleanPartyData.biz_contact_no_1 || cleanPartyData.mobile_no;
  if (contactName || mobile) {
    try {
      await adminClient.from('party_contacts').insert([{
        party_id: party.id,
        contact_name: contactName || party.firm_name,
        primary_mobile: mobile || party.primary_mobile,
        email: cleanPartyData.contact_email_1_2 || cleanPartyData.biz_email_1 || cleanPartyData.official_email || null,
        is_primary: true
      }]);
    } catch (e) {
      console.warn('Could not insert party_contacts:', e.message);
    }
  }

  // 2. Insert address into party_addresses if provided
  const addrLine = cleanPartyData.address || cleanPartyData.address_line_1;
  const stateName = cleanPartyData.state_name || cleanPartyData.state || 'Punjab';
  const distName = cleanPartyData.district_name || cleanPartyData.district || '';
  const pinCode = cleanPartyData.pincode || cleanPartyData.pin_code || '';
  if (addrLine || stateName || distName || pinCode) {
    try {
      await adminClient.from('party_addresses').insert([{
        party_id: party.id,
        address_type: 'REGISTERED',
        address_line_1: addrLine || party.firm_name,
        state_name: stateName,
        district_name: distName,
        pincode: pinCode,
        is_primary: true
      }]);
    } catch (e) {
      console.warn('Could not insert party_addresses:', e.message);
    }
  }

  // 3. Insert role into party_roles
  try {
    const roleType = partyType === 'Distributor' ? 'DISTRIBUTOR' : (partyType === 'Sub-Dealer' ? 'DIRECT_CUSTOMER' : 'DEALER');
    await adminClient.from('party_roles').insert([{
      party_id: party.id,
      role_type: roleType,
      role_code: channelCode,
      status: 'ACTIVE'
    }]);
  } catch (e) {
    console.warn('Could not insert party_roles:', e.message);
  }

  // 4. Initialize commercial terms
  try {
    await adminClient.from('party_commercial_terms').insert([{
      party_id: party.id,
      credit_limit: cleanPartyData.credit_limit || 500000,
      credit_days: cleanPartyData.credit_days || 30
    }]);
  } catch (e) {
    console.warn('Could not insert party_commercial_terms:', e.message);
  }

  // 5. Record initial relationship history if parent is set
  if (party.parent_distributor_id || party.parent_dealer_id) {
    try {
      await adminClient.from('party_relationship_history').insert([{
        tenant_id: resolvedTenantUuid,
        party_id: party.id,
        party_type: partyType,
        parent_type: partyType === 'Dealer' ? 'Distributor' : 'Dealer',
        parent_party_id: partyType === 'Dealer' ? party.parent_distributor_id : party.parent_dealer_id,
        auto_derived_distributor_id: party.parent_distributor_id,
        effective_from: new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date()),
        status: 'ACTIVE'
      }]);
    } catch (e) {
      console.warn('Could not insert party_relationship_history:', e.message);
    }
  }

  // 6. Save initial metadata (including CP1, CP2, CP3, our_company, and official channels)
  const initialMeta = {};
  const metaKeys = [
    'our_company',
    'contact_person_name_1', 'contact_mobile_1_1', 'contact_mobile_1_2', 'contact_alt_mobile_1_1', 'contact_alt_mobile_1_2', 'contact_email_1_2', 'contact_alt_email_1_1',
    'contact_person_name_2', 'contact_mobile_2_1', 'contact_mobile_2_2', 'contact_alt_mobile_2_1', 'contact_alt_mobile_2_2', 'contact_email_2_2', 'contact_alt_email_2_1',
    'contact_person_name_3', 'contact_mobile_3_1', 'contact_mobile_3_2', 'contact_alt_mobile_3_1', 'contact_alt_mobile_3_2', 'contact_email_3_1', 'contact_email_3_2', 'contact_alt_email_3_1',
    'biz_contact_no_1', 'biz_contact_no_2', 'biz_alt_no_1', 'biz_alt_no_2', 'biz_email_1', 'biz_email_2', 'biz_alt_email_1', 'biz_alt_email_2',
    'state_name', 'district_name', 'tehsil', 'block_name', 'city_village', 'sales_target_location_id', 'pincode', 'order_category',
    'parent_distributor_id', 'parent_dealer_id', 'dealership_type', 'showroom_area_sqft', 'billing_route_type',
    'billing_first_date', 'billing_first_amount', 'billing_first_status',
    'assigned_districts', 'headquarter_districts',
    'security_deposit_amount', 'security_deposit_date', 'security_mode', 'receipt_no', 'distributor_commission_percent'
  ];
  metaKeys.forEach(k => {
    if (cleanPartyData[k] !== undefined && cleanPartyData[k] !== null && cleanPartyData[k] !== '') {
      initialMeta[k] = cleanPartyData[k];
    }
  });
  if (!initialMeta.our_company) {
    initialMeta.our_company = cleanPartyData.our_company || 'NSMLR';
  }
  const isUnconfirmedHandoff = cleanPartyData.party_status === 'Draft_From_Lead' || 
                               cleanPartyData.onboarding_stage === 'S00_Party_Entry' || 
                               Boolean(cleanPartyData.source_lead_id);
  initialMeta.stages = isUnconfirmedHandoff 
    ? { s00: false, s01: false } 
    : { s00: true, s01: false };

  const istNow = getISTTimestamp();
  const empName = createdBy || cleanPartyData.created_by || 'System Admin';
  initialMeta.stage_audit = {
    s01: {
      completed: true,
      emp_name: empName,
      timestamp: istNow,
      step_name: 'S00_Party_Master'
    }
  };
  initialMeta.last_activity = {
    stage: 'S01',
    emp_name: empName,
    timestamp: istNow
  };

  await updatePartyMeta(adminClient, party.id, initialMeta);

  try {
    await logAuditAction(
      'Create Party',
      `Created ${partyType} "${party.firm_name}" (${party.party_universal_code || party.id}) by ${empName}`
    );
  } catch (_) {}

  return party;
}

/**
 * Update Party Step Data (S01, S02, S03, S04, S05, S05.1, S06, S07)
 */
export async function updatePartyStep(partyId, stepName, stepData, tenantId = DEFAULT_TENANT_ID, updatedBy = 'System Admin', actionType = 'CONFIRM') {
  const adminClient = getAdminClient();

  // Fetch current party to check parent changes
  const { data: currentParty, error: fetchErr } = await adminClient
    .from('party_master')
    .select('*')
    .eq('id', partyId)
    .single();

  if (fetchErr || !currentParty) throw new Error('Party not found');

  // Build sanitized party_master update payload
  const updateFields = {
    updated_at: new Date().toISOString()
  };

  VALID_PARTY_MASTER_COLUMNS.forEach(col => {
    if (stepData[col] !== undefined) {
      updateFields[col] = stepData[col];
    }
  });

  // Map step names to NEXT valid onboarding_stage check constraint values
  // Only advance onboarding_stage if action is not DRAFT
  if (stepName && actionType !== 'DRAFT') {
    const effectiveType = stepData.party_type || currentParty.party_type || 'Dealer';
    const stageMapping = {
      'S00_Party_Master': effectiveType === 'Distributor' 
        ? 'S02_Party_Classification' 
        : 'S03_Dealer_Distributor_Mapping',
      'S01_Distributor_Registration': 'S04_KYC_Commercial_Verification',
      'S02_Dealer_Registration': 'S04_KYC_Commercial_Verification',
      'S03_Sub_Dealer_Registration': 'S04_KYC_Commercial_Verification',
      'S04_Commercial': 'S05_Product_Authorization',
      'S05_Product_Territory': 'S06_Territory_Allocation',
      'S05_Product_Authorization_Territory': 'S07_Employee_Assignment',
      'S06_Team_Assignment': 'S08_Party_Activation',
      'S07_Activation': 'S08_Party_Activation'
    };
    if (stageMapping[stepName]) {
      updateFields.onboarding_stage = stageMapping[stepName];
    }
  }

  // Validate party_status if updating
  if (updateFields.party_status && !VALID_PARTY_STATUSES.includes(updateFields.party_status)) {
    delete updateFields.party_status;
  }

  // Handle parent relationship history preservation for S02 / S03
  if (stepName === 'S02_Dealer_Registration' && stepData.parent_distributor_id) {
    if (currentParty.parent_distributor_id && currentParty.parent_distributor_id !== stepData.parent_distributor_id) {
      const todayIST = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
      try {
        await adminClient
          .from('party_relationship_history')
          .update({ status: 'INACTIVE', effective_to: todayIST })
          .eq('party_id', partyId)
          .eq('status', 'ACTIVE');

        await adminClient.from('party_relationship_history').insert([{
          tenant_id: tenantId,
          party_id: partyId,
          party_type: 'Dealer',
          parent_type: 'Distributor',
          parent_party_id: stepData.parent_distributor_id,
          auto_derived_distributor_id: stepData.parent_distributor_id,
          effective_from: todayIST,
          status: 'ACTIVE',
          transfer_reason: stepData.transfer_reason || 'Distributor changed in S02'
        }]);
      } catch (e) {
        console.warn('Could not update party_relationship_history:', e.message);
      }
    }
  }

  if (stepName === 'S03_Sub_Dealer_Registration' && stepData.parent_dealer_id) {
    if (currentParty.parent_dealer_id && currentParty.parent_dealer_id !== stepData.parent_dealer_id) {
      const todayIST = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
      try {
        await adminClient
          .from('party_relationship_history')
          .update({ status: 'INACTIVE', effective_to: todayIST })
          .eq('party_id', partyId)
          .eq('status', 'ACTIVE');

        await adminClient.from('party_relationship_history').insert([{
          tenant_id: tenantId,
          party_id: partyId,
          party_type: 'Sub-Dealer',
          parent_type: 'Dealer',
          parent_party_id: stepData.parent_dealer_id,
          auto_derived_distributor_id: stepData.parent_distributor_id,
          effective_from: todayIST,
          status: 'ACTIVE',
          transfer_reason: stepData.transfer_reason || 'Dealer changed in S03'
        }]);
      } catch (e) {
        console.warn('Could not update party_relationship_history:', e.message);
      }
    }
  }

  // Update party master record safely
  let { data: updated, error } = await adminClient
    .from('party_master')
    .update(updateFields)
    .eq('id', partyId)
    .select()
    .single();

  if (error && String(error.message || '').includes('sales_target_location_id')) {
    delete updateFields.sales_target_location_id;
    const retryRes = await adminClient
      .from('party_master')
      .update(updateFields)
      .eq('id', partyId)
      .select()
      .single();
    updated = retryRes.data;
    error = retryRes.error;
  }

  if (error) {
    console.error('Error in updatePartyStep updating party_master:', error);
    throw new Error(error.message);
  }

  // 1. Update/insert address into party_addresses
  const addrLine = stepData.address || stepData.address_line_1;
  const stateName = stepData.state_name || stepData.state;
  const distName = stepData.district_name || stepData.district;
  const pinCode = stepData.pincode || stepData.pin_code;
  if (addrLine || stateName || distName || pinCode) {
    try {
      const { data: existingAddrs } = await adminClient
        .from('party_addresses')
        .select('id')
        .eq('party_id', partyId)
        .limit(1);

      const addrPayload = {
        party_id: partyId,
        address_type: 'REGISTERED',
        address_line_1: addrLine || currentParty.firm_name,
        state_name: stateName || 'Punjab',
        district_name: distName || '',
        pincode: pinCode || '',
        is_primary: true
      };

      if (existingAddrs && existingAddrs.length > 0) {
        await adminClient.from('party_addresses').update(addrPayload).eq('id', existingAddrs[0].id);
      } else {
        await adminClient.from('party_addresses').insert([addrPayload]);
      }
    } catch (e) {
      console.warn('Could not upsert party_addresses in updatePartyStep:', e.message);
    }
  }

  // 2. Update/insert contact into party_contacts
  const contactName = stepData.contact_person_name_1 || stepData.contact_person || stepData.owner_name;
  const mobile = stepData.contact_mobile_1_1 || stepData.biz_contact_no_1 || stepData.primary_mobile;
  if (contactName || mobile) {
    try {
      const { data: existingContacts } = await adminClient
        .from('party_contacts')
        .select('id')
        .eq('party_id', partyId)
        .limit(1);

      const contactPayload = {
        party_id: partyId,
        contact_name: contactName || currentParty.firm_name,
        primary_mobile: mobile || currentParty.primary_mobile,
        email: stepData.contact_email_1_2 || stepData.biz_email_1 || stepData.official_email || null,
        is_primary: true
      };

      if (existingContacts && existingContacts.length > 0) {
        await adminClient.from('party_contacts').update(contactPayload).eq('id', existingContacts[0].id);
      } else {
        await adminClient.from('party_contacts').insert([contactPayload]);
      }
    } catch (e) {
      console.warn('Could not upsert party_contacts in updatePartyStep:', e.message);
    }
  }

  // 3. Update party_roles if party_type changed
  if (stepData.party_type) {
    try {
      const roleType = stepData.party_type === 'Distributor' ? 'DISTRIBUTOR' : (stepData.party_type === 'Sub-Dealer' ? 'DIRECT_CUSTOMER' : 'DEALER');
      const { data: existingRoles } = await adminClient
        .from('party_roles')
        .select('id, role_type, role_code')
        .eq('party_id', partyId)
        .limit(1);

      const codeMatch = String(currentParty.party_universal_code || '').match(/-(\d+)$/);
      const seqPart = codeMatch ? codeMatch[1] : null;
      const currentMeta = parsePartyMeta(currentParty.business_nature);
      const branchToken = stepData.our_company || currentParty.our_company || currentMeta.our_company || '';
      const resolvedUuid = await resolveDbTenantUuid(currentParty.tenant_id || tenantId);
      const nextRoleCode = await generateChannelCode(
        adminClient,
        stepData.party_type,
        resolvePartyBranchCode(branchToken, resolvedUuid),
        seqPart,
        resolvedUuid || tenantId
      );

      if (existingRoles && existingRoles.length > 0) {
        const existingRole = existingRoles[0];
        const roleUpdate = { role_type: roleType };
        if (!existingRole.role_code || existingRole.role_type !== roleType) {
          roleUpdate.role_code = nextRoleCode;
        }
        await adminClient.from('party_roles').update(roleUpdate).eq('id', existingRole.id);
      } else {
        await adminClient.from('party_roles').insert([{
          party_id: partyId,
          role_type: roleType,
          role_code: nextRoleCode,
          status: 'ACTIVE'
        }]);
      }
    } catch (e) {
      console.warn('Could not update party_roles:', e.message);
    }
  }

  // 4. Update commercial terms
  if (stepName === 'S04_Commercial' || stepData.credit_limit !== undefined || stepData.credit_days !== undefined) {
    try {
      const commPayload = {
        party_id: partyId,
        credit_limit: stepData.credit_limit || 0,
        credit_days: stepData.credit_days || 30
      };
      const { error: commErr } = await adminClient
        .from('party_commercial_terms')
        .upsert([commPayload], { onConflict: 'party_id' });

      if (commErr) {
        // Fallback: check if row exists for party_id, then update or insert
        const { data: existingTerms } = await adminClient
          .from('party_commercial_terms')
          .select('id')
          .eq('party_id', partyId)
          .maybeSingle();

        if (existingTerms?.id) {
          await adminClient
            .from('party_commercial_terms')
            .update(commPayload)
            .eq('id', existingTerms.id);
        } else {
          await adminClient
            .from('party_commercial_terms')
            .insert([commPayload]);
        }
      }
    } catch (e) {
      console.warn('Could not upsert commercial terms:', e.message);
    }
  }

  // 5. Update party metadata (parent links, zone, route, contacts, stages)
  const metaUpdates = {};
  const contactMetaKeys = [
    'our_company',
    'contact_person_name_1', 'contact_mobile_1_1', 'contact_mobile_1_2', 'contact_alt_mobile_1_1', 'contact_alt_mobile_1_2', 'contact_email_1_2', 'contact_alt_email_1_1',
    'contact_person_name_2', 'contact_mobile_2_1', 'contact_mobile_2_2', 'contact_alt_mobile_2_1', 'contact_alt_mobile_2_2', 'contact_email_2_2', 'contact_alt_email_2_1',
    'contact_person_name_3', 'contact_mobile_3_1', 'contact_mobile_3_2', 'contact_alt_mobile_3_1', 'contact_alt_mobile_3_2', 'contact_email_3_1', 'contact_email_3_2', 'contact_alt_email_3_1',
    'biz_contact_no_1', 'biz_contact_no_2', 'biz_alt_no_1', 'biz_alt_no_2', 'biz_email_1', 'biz_email_2', 'biz_alt_email_1', 'biz_alt_email_2',
    'state_name', 'district_name', 'tehsil', 'block_name', 'city_village', 'pincode', 'order_category'
  ];
  contactMetaKeys.forEach(k => {
    if (stepData[k] !== undefined) metaUpdates[k] = stepData[k];
  });
  if (stepData.our_company !== undefined) metaUpdates.our_company = stepData.our_company;
  if (stepData.parent_distributor_id !== undefined) metaUpdates.parent_distributor_id = stepData.parent_distributor_id;
  if (stepData.parent_dealer_id !== undefined) metaUpdates.parent_dealer_id = stepData.parent_dealer_id;
  if (stepData.dealership_type !== undefined) metaUpdates.dealership_type = stepData.dealership_type;
  if (stepData.showroom_area_sqft !== undefined) metaUpdates.showroom_area_sqft = stepData.showroom_area_sqft;
  if (stepData.billing_route_type !== undefined) metaUpdates.billing_route_type = stepData.billing_route_type;
  if (stepData.commercial_status !== undefined) metaUpdates.commercial_status = stepData.commercial_status;
  if (stepData.credit_limit !== undefined) metaUpdates.credit_limit = stepData.credit_limit;
  if (stepData.credit_days !== undefined) metaUpdates.credit_days = stepData.credit_days;
  if (stepData.security_deposit_amount !== undefined) metaUpdates.security_deposit_amount = stepData.security_deposit_amount;
  if (stepData.security_deposit_date !== undefined) metaUpdates.security_deposit_date = stepData.security_deposit_date;
  if (stepData.security_mode !== undefined) metaUpdates.security_mode = stepData.security_mode;
  if (stepData.receipt_no !== undefined) metaUpdates.receipt_no = stepData.receipt_no;
  if (stepData.distributor_commission_percent !== undefined) metaUpdates.distributor_commission_percent = stepData.distributor_commission_percent;
  if (stepData.billing_first_date !== undefined) metaUpdates.billing_first_date = stepData.billing_first_date;
  if (stepData.billing_first_amount !== undefined) metaUpdates.billing_first_amount = stepData.billing_first_amount;
  if (stepData.billing_first_status !== undefined) metaUpdates.billing_first_status = stepData.billing_first_status;
  if (stepData.assigned_districts !== undefined) metaUpdates.assigned_districts = stepData.assigned_districts;
  if (stepData.headquarter_districts !== undefined) metaUpdates.headquarter_districts = stepData.headquarter_districts;
  if (stepData.zone !== undefined) metaUpdates.zone = stepData.zone;
  if (stepData.product_category !== undefined) metaUpdates.product_category = stepData.product_category;
  if (stepData.external_sap_code !== undefined) {
    metaUpdates.external_sap_code = stepData.external_sap_code;
    metaUpdates.custom_party_code = stepData.external_sap_code;
  }

  if (stepName) {
    const stageKeyMap = {
      'S00_Party_Master': 's01',
      'S01_Distributor_Registration': 's02',
      'S02_Dealer_Registration': 's03',
      'S03_Sub_Dealer_Registration': 's04',
      'S04_Commercial': 's05',
      'S05_Product_Territory': 's06',
      'S05_Product_Authorization_Territory': 's06',
      'S06_Team_Assignment': 's07',
      'S07_Activation': 's08'
    };
    if (stageKeyMap[stepName]) {
      const existingMeta = parsePartyMeta(currentParty.business_nature);
      const stageKey = stageKeyMap[stepName];
      const istTime = getISTTimestamp();
      const empName = updatedBy || stepData.updated_by || 'System Admin';

      const stageVal = actionType === 'DRAFT' ? 'DRAFT' : actionType === 'PARTIAL' ? 'PARTIAL' : true;
      const isCompleted = actionType === 'CONFIRM';

      metaUpdates.stages = { ...(existingMeta.stages || {}), [stageKey]: stageVal };
      metaUpdates.stage_audit = {
        ...(existingMeta.stage_audit || {}),
        [stageKey]: {
          completed: isCompleted,
          status: actionType,
          emp_name: empName,
          timestamp: istTime,
          step_name: stepName
        }
      };
      metaUpdates.last_activity = {
        stage: stageKey.toUpperCase(),
        status: actionType,
        emp_name: empName,
        timestamp: istTime
      };
    }
  }

  if (Object.keys(metaUpdates).length > 0) {
    await updatePartyMeta(adminClient, partyId, metaUpdates);
  }

  try {
    await logAuditAction(
      'Update Party Onboarding',
      `Updated ${stepName || 'details'} (${actionType}) for party "${updated?.firm_name || partyId}"`
    );
  } catch (_) {}

  return updated;
}

/**
 * Save Product Authorizations (S05)
 */
export async function saveProductAuthorizations(partyId, products, tenantId = DEFAULT_TENANT_ID, updatedBy = 'System Admin', actionType = 'CONFIRM') {
  const adminClient = getAdminClient();
  try {
    // Delete existing and insert new in table if table exists
    await adminClient.from('party_product_authorizations').delete().eq('party_id', partyId);
    
    if (products && products.length > 0) {
      const records = products.map(p => ({
        tenant_id: tenantId,
        party_id: partyId,
        order_category: p.order_category || 'Rotavator',
        product_category: p.product_category || 'Both',
        product_name: p.product_name,
        opening_stock_required: p.opening_stock_required || 0,
        is_authorized: true,
        authorization_status: 'Active',
        effective_date: new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date())
      }));
      const { error } = await adminClient.from('party_product_authorizations').insert(records);
      if (error) console.warn('party_product_authorizations notice:', error.message);
    }
  } catch (err) {
    console.warn('saveProductAuthorizations fallback:', err.message);
  }

  // Always persist authorisations and stage in party metadata
  const existingPartyRec = (await adminClient.from('party_master').select('business_nature').eq('id', partyId).maybeSingle()).data;
  const existingMeta = parsePartyMeta(existingPartyRec?.business_nature);
  const istTime = getISTTimestamp();
  const empName = updatedBy || 'System Admin';

  const stageVal = actionType === 'DRAFT' ? 'DRAFT' : actionType === 'PARTIAL' ? 'PARTIAL' : true;
  const isCompleted = actionType === 'CONFIRM';

  const stageAudit = { ...(existingMeta.stage_audit || {}) };
  stageAudit.s06 = {
    completed: isCompleted,
    status: actionType,
    emp_name: empName,
    timestamp: istTime,
    step_name: 'Product Authorization'
  };

  await updatePartyMeta(adminClient, partyId, {
    product_authorizations: products || [],
    stages: {
      ...(existingMeta.stages || {}),
      s06: stageVal
    },
    stage_audit: stageAudit,
    last_activity: {
      stage: 'S06',
      status: actionType,
      emp_name: empName,
      timestamp: istTime
    }
  });

  return true;
}

/**
 * Save Territory Allocation (S05.1)
 */
export async function saveTerritoryAllocation(partyId, territoryData, tenantId = DEFAULT_TENANT_ID, updatedBy = 'System Admin', actionType = 'CONFIRM') {
  const adminClient = getAdminClient();
  let savedRecord = territoryData;
  try {
    await adminClient.from('party_territory_allocations').delete().eq('party_id', partyId);

    const record = {
      tenant_id: tenantId,
      party_id: partyId,
      zone: territoryData.zone || 'North Zone',
      state: territoryData.state,
      district: territoryData.district,
      tehsil_area: Array.isArray(territoryData.tehsil_area) ? territoryData.tehsil_area.join(', ') : (territoryData.tehsil_area || ''),
      market_coverage_area: Array.isArray(territoryData.market_coverage_area) ? territoryData.market_coverage_area.join(', ') : (territoryData.market_coverage_area || ''),
      territory_type: territoryData.territory_type || 'Exclusive',
      territory_status: 'Active',
      effective_date: new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date())
    };

    const { data, error } = await adminClient.from('party_territory_allocations').insert([record]).select().single();
    if (error) console.warn('party_territory_allocations notice:', error.message);
    if (data) savedRecord = data;
  } catch (err) {
    console.warn('saveTerritoryAllocation fallback:', err.message);
  }

  // Always persist territory in party metadata
  const existingPartyRec = (await adminClient.from('party_master').select('business_nature').eq('id', partyId).maybeSingle()).data;
  const existingMeta = parsePartyMeta(existingPartyRec?.business_nature);
  const istTime = getISTTimestamp();
  const empName = updatedBy || 'System Admin';

  const stageVal = actionType === 'DRAFT' ? 'DRAFT' : actionType === 'PARTIAL' ? 'PARTIAL' : true;
  const isCompleted = actionType === 'CONFIRM';

  const stageAudit = { ...(existingMeta.stage_audit || {}) };
  stageAudit.s06 = {
    completed: isCompleted,
    status: actionType,
    emp_name: empName,
    timestamp: istTime,
    step_name: 'Territory Allocation'
  };

  await updatePartyMeta(adminClient, partyId, {
    territory: territoryData,
    zone: territoryData.zone || 'North Zone',
    stages: {
      ...(existingMeta.stages || {}),
      s06: stageVal
    },
    stage_audit: stageAudit,
    last_activity: {
      stage: 'S06',
      status: actionType,
      emp_name: empName,
      timestamp: istTime
    }
  });

  return savedRecord;
}

/**
 * Save Team Assignments (S06)
 */
export async function saveTeamAssignments(partyId, assignments, tenantId = DEFAULT_TENANT_ID, updatedBy = 'System Admin', actionType = 'CONFIRM') {
  const adminClient = getAdminClient();
  try {
    await adminClient.from('party_team_assignments').delete().eq('party_id', partyId);

    if (assignments && assignments.length > 0) {
      // Validate employee_ids against employees table to avoid legacy foreign key constraint violations
      const empIds = assignments.map(a => a.employee_id).filter(Boolean);
      let validEmpIdSet = new Set();
      if (empIds.length > 0) {
        try {
          const { data: validEmps } = await adminClient.from('employees').select('id').in('id', empIds);
          if (validEmps) validEmps.forEach(e => validEmpIdSet.add(e.id));
        } catch (e) {
          // ignore lookup error
        }
      }

      const records = assignments.map(a => ({
        tenant_id: tenantId,
        party_id: partyId,
        employee_id: (a.employee_id && validEmpIdSet.has(a.employee_id)) ? a.employee_id : null,
        employee_name: a.employee_name,
        role_in_party: a.role_in_party,
        assignment_type: a.assignment_type || 'Primary',
        status: 'Active'
      }));
      const { error } = await adminClient.from('party_team_assignments').insert(records);
      if (error) console.warn('party_team_assignments notice:', error.message);
    }
  } catch (err) {
    console.warn('saveTeamAssignments fallback:', err.message);
  }

  // Always persist team assignments and stage in party metadata
  const existingPartyRec = (await adminClient.from('party_master').select('business_nature').eq('id', partyId).maybeSingle()).data;
  const existingMeta = parsePartyMeta(existingPartyRec?.business_nature);
  const istTime = getISTTimestamp();
  const empName = updatedBy || 'System Admin';

  const stageVal = actionType === 'DRAFT' ? 'DRAFT' : actionType === 'PARTIAL' ? 'PARTIAL' : true;
  const isCompleted = actionType === 'CONFIRM';

  const stageAudit = { ...(existingMeta.stage_audit || {}) };
  stageAudit.s07 = {
    completed: isCompleted,
    status: actionType,
    emp_name: empName,
    timestamp: istTime,
    step_name: 'Sales & Service Team Assignment'
  };

  await updatePartyMeta(adminClient, partyId, {
    team_assignments: assignments || [],
    stages: {
      ...(existingMeta.stages || {}),
      s07: stageVal
    },
    stage_audit: stageAudit,
    last_activity: {
      stage: 'S07',
      status: actionType,
      emp_name: empName,
      timestamp: istTime
    }
  });

  return true;
}

/**
 * S08 Partner Activation with status options: Active, Inactive, Hold, Payment Issues
 */
export async function activatePartner(
  partyId,
  activationStatus = 'Active',
  remarks = '',
  tenantId = DEFAULT_TENANT_ID,
  updatedBy = 'System Admin',
  actionType = 'CONFIRM',
  subStage = ''
) {
  const adminClient = getAdminClient();

  const details = await getParty360Details(partyId);
  const party = details?.party;
  if (!party) throw new Error('Party not found');

  const validStatuses = ['Active', 'Inactive', 'Hold', 'Lost', 'Surrender', 'Terminated', 'Blacklisted', 'Payment Issues'];
  const finalStatus = validStatuses.includes(activationStatus) ? activationStatus : 'Active';

  // Map to valid party_status check constraint in Supabase
  let dbPartyStatus = 'Active';
  if (finalStatus === 'Inactive' || finalStatus === 'Lost') dbPartyStatus = 'Inactive';
  else if (finalStatus === 'Hold' || finalStatus === 'Payment Issues') dbPartyStatus = 'Hold';
  else if (finalStatus === 'Surrender' || finalStatus === 'Terminated') dbPartyStatus = 'Closed';
  else if (finalStatus === 'Blacklisted') dbPartyStatus = 'Blacklisted';

  const stageVal = actionType === 'DRAFT' ? 'DRAFT' : actionType === 'PARTIAL' ? 'PARTIAL' : true;
  const isCompleted = actionType === 'CONFIRM';

  // Update Party Status
  const { data: activated, error: actErr } = await adminClient
    .from('party_master')
    .update({
      party_status: dbPartyStatus,
      onboarding_stage: isCompleted ? 'S08_Party_Activation' : (party.onboarding_stage || 'S07_Employee_Assignment'),
      updated_at: new Date().toISOString()
    })
    .eq('id', partyId)
    .select()
    .single();

  if (actErr) {
    console.error('Error activating party:', actErr);
    throw new Error(actErr.message);
  }

  // Always update metadata stages in party_master
  const existingMeta = parsePartyMeta(activated.business_nature);
  const istTime = getISTTimestamp();
  const empName = updatedBy || 'System Admin';
  const stageAudit = { ...(existingMeta.stage_audit || {}) };
  stageAudit.s08 = {
    completed: isCompleted,
    status: actionType,
    emp_name: empName,
    timestamp: istTime,
    step_name: 'Party Activation'
  };

  await updatePartyMeta(adminClient, partyId, {
    activation_status: finalStatus,
    activation_substage: subStage,
    activation_remarks: remarks,
    operational_status: {
      status: finalStatus,
      substage: subStage,
      remarks: remarks,
      updated_by: empName,
      updated_at: istTime
    },
    stages: {
      ...(existingMeta.stages || {}),
      s08: stageVal
    },
    stage_audit: stageAudit,
    last_activity: {
      stage: 'S08',
      status: actionType,
      emp_name: empName,
      timestamp: istTime
    }
  });

  // If party leaves S08 Active status, automatically disable its Party Sale Portal link
  if (finalStatus !== 'Active') {
    try {
      const { autoDisablePartySaleLink } = await import('@/app/actions/partySalePortal');
      await autoDisablePartySaleLink(partyId, tenantId || party.tenant_id || DEFAULT_TENANT_ID, finalStatus, empName);
    } catch (linkErr) {
      console.warn('Could not auto-disable Party Sale link on S08 status change:', linkErr?.message);
    }
  }

  // If originated from lead, also update lead_party_handoffs to ACTIVATED
  if (isCompleted) {
    try {
      await adminClient
        .from('lead_party_handoffs')
        .update({ handoff_status: 'ACTIVATED' })
        .eq('target_party_id', partyId);
    } catch (hErr) {
      console.warn('Could not update lead_party_handoffs status:', hErr.message);
    }
  }

  try {
    await logAuditAction(
      'Activate Party',
      `Updated activation status for "${activated?.firm_name || partyId}" to ${finalStatus} by ${empName}`
    );
  } catch (_) {}

  return { success: true, party: activated, status: finalStatus };
}

/**
 * Get Party 360 Degree Details
 */
export async function getParty360Details(partyId) {
  const adminClient = getAdminClient();

  const [
    partyRes,
    rolesRes,
    contactsRes,
    addressesRes,
    historyRes,
    commercialRes,
    authsRes,
    territoriesRes,
    teamsRes
  ] = await Promise.all([
    adminClient.from('party_master').select('*').eq('id', partyId).maybeSingle(),
    adminClient.from('party_roles').select('*').eq('party_id', partyId),
    adminClient.from('party_contacts').select('*').eq('party_id', partyId),
    adminClient.from('party_addresses').select('*').eq('party_id', partyId),
    adminClient.from('party_relationship_history').select('*').eq('party_id', partyId).order('created_at', { ascending: false }),
    adminClient.from('party_commercial_terms').select('*').eq('party_id', partyId).maybeSingle(),
    adminClient.from('party_product_authorizations').select('*').eq('party_id', partyId),
    adminClient.from('party_territory_allocations').select('*').eq('party_id', partyId),
    adminClient.from('party_team_assignments').select('*').eq('party_id', partyId)
  ]);

  const rawParty = partyRes?.data || null;
  const meta = parsePartyMeta(rawParty?.business_nature);

  let parentDist = null;
  let parentDlr = null;
  const distId = rawParty?.parent_distributor_id || meta?.parent_distributor_id;
  const dlrId = rawParty?.parent_dealer_id || meta?.parent_dealer_id;

  if (distId) {
    try {
      const { data: dData } = await adminClient.from('party_master').select('id, firm_name, party_universal_code, primary_mobile').eq('id', distId).maybeSingle();
      if (dData) parentDist = dData;
    } catch (_) {}
  }
  if (dlrId) {
    try {
      const { data: dlData } = await adminClient.from('party_master').select('id, firm_name, party_universal_code, primary_mobile').eq('id', dlrId).maybeSingle();
      if (dlData) parentDlr = dlData;
    } catch (_) {}
  }

  const primaryAddress = (addressesRes?.data || []).find(a => a.is_primary) || (addressesRes?.data || [])[0];

  const mergedParty = rawParty ? {
    ...rawParty,
    parent_distributor_id: distId || null,
    parent_dealer_id: dlrId || null,
    parent_distributor: parentDist,
    parent_dealer: parentDlr,
    parent_distributor_name: parentDist?.firm_name || meta.parent_distributor_name || null,
    parent_dealer_name: parentDlr?.firm_name || meta.parent_dealer_name || null,
    our_company: ['NSTL', 'NSTLP'].includes(rawParty.our_company || meta.our_company) ? 'NSTLP' : (rawParty.our_company || meta.our_company || 'NSMLR'),
    state_name: rawParty.state_name || meta.state_name || primaryAddress?.state_name || 'Punjab',
    district_name: rawParty.district_name || meta.district_name || primaryAddress?.district_name || '',
    address: rawParty.address || meta.address || primaryAddress?.address_line_1 || '',
    pincode: rawParty.pincode || meta.pincode || primaryAddress?.pincode || '',
    tehsil: rawParty.tehsil || meta.tehsil || '',
    block_name: rawParty.block_name || meta.block_name || '',
    city_village: rawParty.city_village || meta.city_village || '',
    order_category: rawParty.order_category || meta.order_category || 'Rotavator',
    product_category: (authsRes?.data && authsRes.data[0]?.product_category) || rawParty.product_category || meta.product_category || 'Both',
    zone: rawParty.zone || meta.zone || meta.territory?.zone || 'North Zone',
    dealership_type: rawParty.dealership_type || meta.dealership_type || 'EXCLUSIVE_SWAN',
    showroom_area_sqft: rawParty.showroom_area_sqft || meta.showroom_area_sqft || 2500,
    billing_route_type: rawParty.billing_route_type || meta.billing_route_type || 'DIRECT_COMPANY_BILLING',
    commercial_status: rawParty.commercial_status || meta.commercial_status || (commercialRes?.data ? 'Completed' : null),
    security_deposit_amount: rawParty.security_deposit_amount ?? commercialRes?.data?.security_deposit_amount ?? meta.security_deposit_amount ?? 0,
    security_deposit_date: rawParty.security_deposit_date || meta.security_deposit_date || null,
    security_mode: rawParty.security_mode || meta.security_mode || 'Cheque',
    receipt_no: rawParty.receipt_no || meta.receipt_no || '',
    distributor_commission_percent: rawParty.distributor_commission_percent ?? meta.distributor_commission_percent ?? 2.5,
    billing_first_date: rawParty.billing_first_date || meta.billing_first_date || null,
    billing_first_amount: rawParty.billing_first_amount ?? meta.billing_first_amount ?? null,
    billing_first_status: rawParty.billing_first_status || meta.billing_first_status || 'Pending',
    assigned_districts: meta.assigned_districts || meta.headquarter_districts || (rawParty.district_name ? rawParty.district_name.split(',').map(s => s.trim()).filter(Boolean) : []),
    headquarter_districts: meta.headquarter_districts || meta.assigned_districts || (rawParty.district_name ? rawParty.district_name.split(',').map(s => s.trim()).filter(Boolean) : []),
    contact_person_name_1: rawParty.contact_person_name_1 || meta.contact_person_name_1 || null,
    contact_mobile_1_1: rawParty.contact_mobile_1_1 || meta.contact_mobile_1_1 || null,
    contact_mobile_1_2: rawParty.contact_mobile_1_2 || meta.contact_mobile_1_2 || null,
    contact_alt_mobile_1_1: rawParty.contact_alt_mobile_1_1 || meta.contact_alt_mobile_1_1 || null,
    contact_alt_mobile_1_2: rawParty.contact_alt_mobile_1_2 || meta.contact_alt_mobile_1_2 || null,
    contact_email_1_2: rawParty.contact_email_1_2 || meta.contact_email_1_2 || null,
    contact_alt_email_1_1: rawParty.contact_alt_email_1_1 || meta.contact_alt_email_1_1 || null,
    contact_person_name_2: rawParty.contact_person_name_2 || meta.contact_person_name_2 || null,
    contact_mobile_2_1: rawParty.contact_mobile_2_1 || meta.contact_mobile_2_1 || null,
    contact_mobile_2_2: rawParty.contact_mobile_2_2 || meta.contact_mobile_2_2 || null,
    contact_alt_mobile_2_1: rawParty.contact_alt_mobile_2_1 || meta.contact_alt_mobile_2_1 || null,
    contact_alt_mobile_2_2: rawParty.contact_alt_mobile_2_2 || meta.contact_alt_mobile_2_2 || null,
    contact_email_2_2: rawParty.contact_email_2_2 || meta.contact_email_2_2 || null,
    contact_alt_email_2_1: rawParty.contact_alt_email_2_1 || meta.contact_alt_email_2_1 || null,
    contact_person_name_3: rawParty.contact_person_name_3 || meta.contact_person_name_3 || null,
    contact_mobile_3_1: rawParty.contact_mobile_3_1 || meta.contact_mobile_3_1 || null,
    contact_mobile_3_2: rawParty.contact_mobile_3_2 || meta.contact_mobile_3_2 || null,
    contact_alt_mobile_3_1: rawParty.contact_alt_mobile_3_1 || meta.contact_alt_mobile_3_1 || null,
    contact_alt_mobile_3_2: rawParty.contact_alt_mobile_3_2 || meta.contact_alt_mobile_3_2 || null,
    contact_email_3_1: rawParty.contact_email_3_1 || meta.contact_email_3_1 || null,
    contact_email_3_2: rawParty.contact_email_3_2 || meta.contact_email_3_2 || null,
    contact_alt_email_3_1: rawParty.contact_alt_email_3_1 || meta.contact_alt_email_3_1 || null,
    biz_contact_no_1: rawParty.biz_contact_no_1 || meta.biz_contact_no_1 || null,
    biz_contact_no_2: rawParty.biz_contact_no_2 || meta.biz_contact_no_2 || null,
    biz_alt_no_1: rawParty.biz_alt_no_1 || meta.biz_alt_no_1 || null,
    biz_alt_no_2: rawParty.biz_alt_no_2 || meta.biz_alt_no_2 || null,
    biz_email_1: rawParty.biz_email_1 || meta.biz_email_1 || null,
    biz_email_2: rawParty.biz_email_2 || meta.biz_email_2 || null,
    biz_alt_email_1: rawParty.biz_alt_email_1 || meta.biz_alt_email_1 || null,
    biz_alt_email_2: rawParty.biz_alt_email_2 || meta.biz_alt_email_2 || null,
    stage_audit: meta.stage_audit || {},
    last_activity: meta.last_activity || null,
    meta: meta
  } : null;

  return {
    party: mergedParty,
    roles: rolesRes?.data || [],
    contacts: contactsRes?.data || [],
    addresses: addressesRes?.data || [],
    relationship_history: historyRes?.data || [],
    commercial: commercialRes?.data || null,
    product_authorizations: (authsRes?.data && authsRes.data.length > 0) ? authsRes.data : (meta.product_authorizations || []),
    territory_allocations: (territoriesRes?.data && territoriesRes.data.length > 0) ? territoriesRes.data : (meta.territory ? [meta.territory] : []),
    team_assignments: (teamsRes?.data && teamsRes.data.length > 0) ? teamsRes.data : (meta.team_assignments || [])
  };
}

/**
 * Operational Engine 1: Order Followups
 */
export async function getOrderFollowups(tenantId = DEFAULT_TENANT_ID, scheduledDate = null) {
  tenantId = await resolveDbTenantUuid(tenantId);
  const adminClient = getAdminClient();
  let query = adminClient
    .from('party_order_followups')
    .select('*, party:party_master!party_id(id, party_universal_code, firm_name, primary_mobile, business_nature, external_sap_code)')
    .eq('tenant_id', tenantId);

  if (scheduledDate && scheduledDate !== 'ALL') {
    query = query.eq('scheduled_date', scheduledDate);
  }

  const { data, error } = await query.order('created_at', { ascending: false });

  if (error) {
    console.error('Error fetching order followups:', error);
    return [];
  }
  return (data || []).map(row => {
    if (row.party && row.party.business_nature) {
      const meta = parsePartyMeta(row.party.business_nature);
      return {
        ...row,
        party: {
          ...row.party,
          party_type: meta.party_type || '',
          state_name: meta.state_name || meta.territory?.state || '',
          district_name: meta.district_name || meta.territory?.district || '',
          owner_name: meta.owner_name || meta.primary_contact?.name || '',
          billing_route_type: meta.billing_route_type || ''
        }
      };
    }
    return row;
  });
}

export async function saveOrderFollowup(followupData, tenantId = DEFAULT_TENANT_ID) {
  tenantId = await resolveDbTenantUuid(tenantId);
  const adminClient = getAdminClient();
  const payload = {
    ...followupData,
    tenant_id: tenantId,
    scheduled_date: followupData.scheduled_date || new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date())
  };

  const { data, error } = await adminClient
    .from('party_order_followups')
    .insert([payload])
    .select()
    .single();

  if (error) throw new Error(error.message);
  return data;
}

/**
 * Operational Engine 2: Post-Order Feedback
 */
export async function getOrderFeedbackList(tenantId = DEFAULT_TENANT_ID) {
  tenantId = await resolveDbTenantUuid(tenantId);
  const adminClient = getAdminClient();
  const { data, error } = await adminClient
    .from('party_order_feedback')
    .select('*, party:party_master(id, party_universal_code, firm_name, primary_mobile)')
    .eq('tenant_id', tenantId)
    .order('created_at', { ascending: false });

  if (error) return [];
  return data || [];
}

export async function saveOrderFeedback(feedbackData, tenantId = DEFAULT_TENANT_ID) {
  tenantId = await resolveDbTenantUuid(tenantId);
  const adminClient = getAdminClient();
  const isComplaint = (feedbackData.overall_satisfaction <= 2) || feedbackData.has_transit_damage_shortage;

  let linkedTicketId = null;

  // Auto-generate complaint ticket if low rating or damage reported
  if (isComplaint) {
    try {
      const ticketNo = `CMP-${new Date().getFullYear()}-${Date.now().toString().slice(-4)}`;
      const { data: ticket } = await adminClient
        .from('party_complaints')
        .insert([{
          tenant_id: tenantId,
          ticket_number: ticketNo,
          party_id: feedbackData.party_id,
          complaint_source: 'FEEDBACK_CALL_AUTO',
          category: feedbackData.has_transit_damage_shortage ? 'TRANSIT_DAMAGE' : 'MANUFACTURING_DEFECT',
          priority: 'HIGH',
          issue_description: `Auto-generated from post-order feedback for Order #${feedbackData.order_id}. Rating: ${feedbackData.overall_satisfaction}/5. Details: ${feedbackData.damage_details || feedbackData.dealer_comments || 'Low satisfaction score'}`
        }])
        .select()
        .single();

      linkedTicketId = ticket?.id;
    } catch (e) {
      console.warn('Auto complaint creation warning:', e.message);
    }
  }

  const payload = {
    ...feedbackData,
    tenant_id: tenantId,
    auto_complaint_triggered: isComplaint,
    linked_ticket_id: linkedTicketId
  };

  const { data, error } = await adminClient
    .from('party_order_feedback')
    .insert([payload])
    .select()
    .single();

  if (error) throw new Error(error.message);
  return data;
}

/**
 * Operational Engine 3: Monthly Default Feedback
 */
export async function getMonthlyFeedbackList(tenantId = DEFAULT_TENANT_ID, monthStr = null) {
  tenantId = await resolveDbTenantUuid(tenantId);
  const adminClient = getAdminClient();
  let results = [];

  try {
    let query = adminClient
      .from('party_monthly_feedback')
      .select('*, party:party_master!party_id(id, party_universal_code, firm_name, primary_mobile, business_nature, external_sap_code)')
      .eq('tenant_id', tenantId);

    if (monthStr && monthStr !== 'ALL') {
      query = query.eq('evaluation_period', monthStr);
    }

    const { data, error } = await query.order('created_at', { ascending: false });
    if (!error && data && data.length > 0) {
      results = data.map(row => {
        if (row.party && row.party.business_nature) {
          const meta = parsePartyMeta(row.party.business_nature);
          return {
            ...row,
            party: {
              ...row.party,
              party_type: meta.party_type || '',
              state_name: meta.state_name || meta.territory?.state || '',
              district_name: meta.district_name || meta.territory?.district || ''
            }
          };
        }
        return row;
      });
    }
  } catch (_) {}

  // Also read from party metadata fallback to guarantee seamless persistence
  try {
    const { data: parties, error: pErr } = await adminClient
      .from('party_master')
      .select('id, party_universal_code, firm_name, primary_mobile, business_nature')
      .eq('tenant_id', tenantId);

    if (!pErr && parties && parties.length > 0) {
      const existingKeys = new Set(results.map(r => (r.party_id || '') + '_' + (r.evaluation_period || '')));

      parties.forEach(p => {
        const meta = parsePartyMeta(p.business_nature);
        if (meta.monthly_reviews && Array.isArray(meta.monthly_reviews)) {
          meta.monthly_reviews.forEach(r => {
            const partyId = r.party_id || p.id;
            const periodKey = r.evaluation_period || '';
            const key = partyId + '_' + periodKey;
            if (!existingKeys.has(key)) {
              if (!monthStr || monthStr === 'ALL' || periodKey === monthStr) {
                results.push({
                  ...r,
                  id: r.id || `REV-${partyId}-${periodKey}`,
                  party_id: partyId,
                  evaluation_period: periodKey,
                  party: {
                    id: p.id,
                    party_universal_code: p.party_universal_code,
                    firm_name: p.firm_name,
                    primary_mobile: p.primary_mobile,
                    party_type: meta.dealership_type || meta.party_type || 'Dealer',
                    state_name: meta.state_name || '',
                    district_name: meta.district_name || ''
                  }
                });
                existingKeys.add(key);
              }
            }
          });
        }
      });
    }
  } catch (mErr) {
    console.warn('getMonthlyFeedbackList meta read error:', mErr.message);
  }

  return results;
}

export async function saveMonthlyFeedback(feedbackData, tenantId = DEFAULT_TENANT_ID) {
  tenantId = await resolveDbTenantUuid(tenantId);
  const adminClient = getAdminClient();
  const period = feedbackData.evaluation_period || new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit' }).format(new Date());

  const payload = {
    ...feedbackData,
    tenant_id: tenantId,
    evaluation_period: period,
    updated_at: new Date().toISOString()
  };

  if (!payload.created_at) {
    payload.created_at = new Date().toISOString();
  }

  // 1. Save into party_master metadata for 100% fail-safe persistence
  let savedRecord = { id: feedbackData.id || `REV-${Date.now()}`, ...payload };
  if (feedbackData.party_id) {
    try {
      const { data: currentParty } = await adminClient
        .from('party_master')
        .select('business_nature')
        .eq('id', feedbackData.party_id)
        .maybeSingle();

      const existingMeta = parsePartyMeta(currentParty?.business_nature);
      const reviews = existingMeta.monthly_reviews || [];
      const updatedReviews = reviews.filter(r => r.evaluation_period !== period && r.id !== feedbackData.id);
      savedRecord = {
        id: feedbackData.id || `REV-${Date.now()}`,
        ...payload
      };
      updatedReviews.unshift(savedRecord);
      existingMeta.monthly_reviews = updatedReviews;
      await updatePartyMeta(adminClient, feedbackData.party_id, existingMeta);
    } catch (metaErr) {
      console.warn('Could not persist monthly review to party metadata:', metaErr.message);
    }
  }

  // 2. Attempt table insert/upsert if party_monthly_feedback table exists in Supabase
  try {
    const { data, error } = await adminClient
      .from('party_monthly_feedback')
      .upsert([payload], { onConflict: 'party_id,evaluation_period' })
      .select()
      .maybeSingle();

    if (!error && data) return data;
  } catch (err) {
    console.warn('party_monthly_feedback upsert notice:', err.message);
  }

  return savedRecord;
}

/**
 * Operational Engine 4: Complaint Management System
 */
export async function getComplaintsList(tenantId = DEFAULT_TENANT_ID) {
  tenantId = await resolveDbTenantUuid(tenantId);
  const adminClient = getAdminClient();
  const { data, error } = await adminClient
    .from('party_complaints')
    .select('*, party:party_master!party_id(id, party_universal_code, firm_name, primary_mobile, business_nature, external_sap_code)')
    .eq('tenant_id', tenantId)
    .order('created_at', { ascending: false });

  if (error) return [];
  return (data || []).map(row => {
    if (row.party && row.party.business_nature) {
      const meta = parsePartyMeta(row.party.business_nature);
      return {
        ...row,
        party: {
          ...row.party,
          party_type: meta.party_type || '',
          state_name: meta.state_name || meta.territory?.state || '',
          district_name: meta.district_name || meta.territory?.district || ''
        }
      };
    }
    return row;
  });
}

export async function createComplaintTicket(complaintData, tenantId = DEFAULT_TENANT_ID) {
  tenantId = await resolveDbTenantUuid(tenantId);
  const adminClient = getAdminClient();
  const ticketNo = `CMP-${new Date().getFullYear()}-${Date.now().toString().slice(-4)}`;

  const payload = {
    ...complaintData,
    tenant_id: tenantId,
    ticket_number: ticketNo,
    ticket_status: 'OPEN'
  };

  const { data, error } = await adminClient
    .from('party_complaints')
    .insert([payload])
    .select()
    .single();

  if (error) throw new Error(error.message);

  try {
    if (complaintData?.assigned_employee_id || complaintData?.assigned_employee_name) {
      const { triggerPushAlert } = await import('@/utils/fcmPushSender');
      await triggerPushAlert({
        userIds: complaintData.assigned_employee_id ? [complaintData.assigned_employee_id] : [],
        names: complaintData.assigned_employee_name ? [complaintData.assigned_employee_name] : [],
        title: `🛠️ Complaint Assigned: #${ticketNo}`,
        body: `${complaintData.category || 'Complaint'} • ${complaintData.issue_description ? String(complaintData.issue_description).slice(0, 120) : 'Action required'}`,
        url: '/channel_ops',
        tag: `complaint-pm-${data?.id}`,
        data: { type: 'complaint_assigned', complaintId: String(data?.id || '') }
      });
    }
  } catch (_) {}

  return data;
}

export async function updateComplaintResolution(complaintId, resolutionData) {
  const adminClient = getAdminClient();
  const { data, error } = await adminClient
    .from('party_complaints')
    .update({
      ...resolutionData,
      ticket_status: 'ACTION_TAKEN'
    })
    .eq('id', complaintId)
    .select()
    .single();

  if (error) throw new Error(error.message);
  return data;
}

export async function verifyAndCloseComplaint(complaintId, otp, satisfactionRating) {
  const adminClient = getAdminClient();
  const { data, error } = await adminClient
    .from('party_complaints')
    .update({
      closure_otp: otp,
      dealer_satisfaction_rating: satisfactionRating || 5,
      ticket_status: 'RESOLVED_CLOSED',
      closed_at: new Date().toISOString()
    })
    .eq('id', complaintId)
    .select()
    .single();

  if (error) throw new Error(error.message);
  return data;
}

/**
 * Permanently delete a channel partner from Party Master and its related stage records
 */
export async function deletePartyMaster(partyId, tenantId = DEFAULT_TENANT_ID) {
  tenantId = tenantId ? await resolveDbTenantUuid(tenantId) : null;
  const adminClient = getAdminClient();
  try {
    if (!isUuid(partyId)) {
      throw new Error('Valid Party ID (UUID) is required for deletion');
    }
    partyId = String(partyId).trim();

    // 1. Fetch party to ensure it exists within tenant
    let partyQuery = adminClient
      .from('party_master')
      .select('id, firm_name, party_universal_code, source_lead_id')
      .eq('id', partyId);

    if (tenantId) {
      partyQuery = partyQuery.eq('tenant_id', tenantId);
    }

    const { data: party, error: fetchErr } = await partyQuery.single();

    if (fetchErr || !party) {
      throw new Error('Party record not found or already deleted');
    }

    // 2. Check if downstream child parties depend on this party as parent
    let childQuery = adminClient
      .from('party_master')
      .select('id, firm_name')
      .or(`parent_distributor_id.eq.${partyId},parent_dealer_id.eq.${partyId}`);

    if (tenantId) {
      childQuery = childQuery.eq('tenant_id', tenantId);
    }

    const { data: childParties } = await childQuery.limit(5);

    if (childParties && childParties.length > 0) {
      const childNames = childParties.map(c => `${c.firm_name}`).join(', ');
      throw new Error(`Cannot delete "${party.firm_name}" because child partners are linked under it: ${childNames}. Please reassign or remove them first.`);
    }

    // 3. Clean up all dependent/child records
    await Promise.allSettled([
      adminClient.from('party_roles').delete().eq('party_id', partyId),
      adminClient.from('party_contacts').delete().eq('party_id', partyId),
      adminClient.from('party_addresses').delete().eq('party_id', partyId),
      adminClient.from('party_relationship_history').delete().eq('party_id', partyId),
      adminClient.from('party_commercial_terms').delete().eq('party_id', partyId),
      adminClient.from('party_product_authorizations').delete().eq('party_id', partyId),
      adminClient.from('party_territory_allocations').delete().eq('party_id', partyId),
      adminClient.from('party_team_assignments').delete().eq('party_id', partyId),
      adminClient.from('party_order_followup').delete().eq('party_id', partyId),
      adminClient.from('party_order_feedback').delete().eq('party_id', partyId),
      adminClient.from('party_monthly_feedback').delete().eq('party_id', partyId),
      adminClient.from('party_complaints').delete().eq('party_id', partyId),
      adminClient.from('lead_party_handoffs').delete().eq('target_party_id', partyId)
    ]);

    // 4. If this party was transferred from a lead, reset lead to pending confirmation in S08
    if (party.source_lead_id) {
      try {
        await adminClient
          .from('leads')
          .update({
            status: '8;01>Transfer to Party>Pending Confirmation'
          })
          .eq('id', party.source_lead_id);
      } catch (_) {}
    }

    // 5. Delete from party_master
    let delQuery = adminClient
      .from('party_master')
      .delete()
      .eq('id', partyId);

    if (tenantId) {
      delQuery = delQuery.eq('tenant_id', tenantId);
    }

    const { error: delErr } = await delQuery;

    if (delErr) {
      console.error('Error deleting from party_master:', delErr);
      throw new Error(delErr.message);
    }

    // 6. Log audit action
    try {
      await logAuditAction('Party Deleted', `Deleted party "${party.firm_name}" (${party.party_universal_code || party.id}) from Party Master`);
    } catch (_) {}

    return {
      success: true,
      message: `Party "${party.firm_name}" successfully deleted.`
    };
  } catch (err) {
    console.error('Error in deletePartyMaster:', err);
    return {
      success: false,
      error: err.message || 'Failed to delete party'
    };
  }
}

/**
 * Bulk Import Party Master (Supports both S01-only and Full S01-S08 Auto-Onboarding)
 * Safely processes array of parsed party records, generates atomic codes,
 * and creates corresponding party_master, party_contacts, party_addresses,
 * and party_roles records.
 */
export async function bulkImportPartyMaster(partiesList = [], importMode = 'FULL', tenantId = DEFAULT_TENANT_ID, importedBy = 'Bulk Import Admin') {
  tenantId = await resolveDbTenantUuid(tenantId);
  const adminClient = getAdminClient();
  const results = {
    total: partiesList.length,
    imported: 0,
    skipped: 0,
    errors: [],
    createdParties: []
  };

  if (!Array.isArray(partiesList) || partiesList.length === 0) {
    return { success: false, error: 'No party records provided for import', ...results };
  }

  try {
    // 1. Fetch existing mobile numbers & GSTINs and active mapping in DB in parallel
    const [existingRecordsRes, allPartiesMapRes] = await Promise.all([
      adminClient.from('party_master').select('primary_mobile, gstin').eq('tenant_id', tenantId),
      adminClient.from('party_master').select('id, firm_name, party_universal_code, business_nature').eq('tenant_id', tenantId)
    ]);

    const existingRecords = existingRecordsRes.data || [];
    const allPartiesMap = allPartiesMapRes.data || [];

    const existingMobiles = new Set();
    const existingGSTINs = new Set();
    existingRecords.forEach(r => {
      if (r.primary_mobile) existingMobiles.add(String(r.primary_mobile).replace(/\D/g, '').slice(-10));
      if (r.gstin) existingGSTINs.add(String(r.gstin).trim().toUpperCase());
    });

    const distMap = new Map();
    const dlrMap = new Map();
    allPartiesMap.forEach(p => {
      const meta = parsePartyMeta(p.business_nature);
      const pType = (meta.party_type || meta.dealership_type || '').toLowerCase();
      const lowerName = (p.firm_name || '').toLowerCase().trim();
      const code = (p.party_universal_code || '').toLowerCase().trim();
      if (pType.includes('distributor')) {
        distMap.set(lowerName, p.id);
        if (code) distMap.set(code, p.id);
      } else if (pType.includes('dealer')) {
        dlrMap.set(lowerName, p.id);
        if (code) dlrMap.set(code, p.id);
      }
    });

    const seenBatchMobiles = new Set();

    // Pre-calculate branch counts and allocate sequential batch codes
    const defaultBranchFallback = resolvePartyBranchCode('', tenantId);
    const branchCounts = {};
    partiesList.forEach(r => {
      const rawComp = String(r.our_company || r['Operating Company'] || r.company_name || defaultBranchFallback).trim();
      const comp = resolvePartyBranchCode(rawComp, tenantId);
      branchCounts[comp] = (branchCounts[comp] || 0) + 1;
    });

    const branchCodesPool = await generateBranchPartyCodesBatch(adminClient, branchCounts, tenantId);
    const branchCodeIndex = {};

    // Pre-fetch Sales Target Locations once for fast O(1) lookup during bulk party import
    const masterLocLookup = new Map();
    try {
      const { data: targetLocs } = await adminClient
        .from('sales_target_locations')
        .select('id, location_name_normalized, district_name')
        .eq('tenant_id', tenantId)
        .eq('status', 'ACTIVE');
      (targetLocs || []).forEach(l => {
        if (l.location_name_normalized) {
          const distKey = `${l.location_name_normalized}|${String(l.district_name || '').trim().toLowerCase()}`;
          masterLocLookup.set(distKey, l.id);
          if (!masterLocLookup.has(l.location_name_normalized)) {
            masterLocLookup.set(l.location_name_normalized, l.id);
          }
        }
      });
    } catch (_) {}

    for (let i = 0; i < partiesList.length; i++) {
      const row = partiesList[i];
      const rowIdx = i + 1;
      const firmName = String(row.firm_name || row.company || row['Firm Name'] || '').trim();
      const rawMobile = String(row.biz_contact_no_1 || row.contact_mobile_1_1 || row.primary_mobile || row.mobile || row.phone || row['Primary Mobile'] || row['Mobile'] || '').trim();
      const cleanMobile = rawMobile.replace(/\D/g, '').slice(-10);

      // Validation
      if (!firmName) {
        results.skipped++;
        results.errors.push(`Row #${rowIdx}: Skipped - Missing mandatory "Firm Name"`);
        continue;
      }

      if (!cleanMobile || cleanMobile.length < 10) {
        results.skipped++;
        results.errors.push(`Row #${rowIdx} ("${firmName}"): Skipped - Invalid primary mobile "${rawMobile}" (Must be 10 digits)`);
        continue;
      }

      if (existingMobiles.has(cleanMobile)) {
        results.skipped++;
        results.errors.push(`Row #${rowIdx} ("${firmName}"): Skipped - Mobile ${cleanMobile} already registered in Party Master`);
        continue;
      }

      if (seenBatchMobiles.has(cleanMobile)) {
        results.skipped++;
        results.errors.push(`Row #${rowIdx} ("${firmName}"): Skipped - Duplicate mobile ${cleanMobile} inside the same import file`);
        continue;
      }

      const gstin = String(row.gstin || row.gst_no || row['GSTIN'] || '').trim().toUpperCase();
      if (gstin && existingGSTINs.has(gstin)) {
        results.skipped++;
        results.errors.push(`Row #${rowIdx} ("${firmName}"): Skipped - GSTIN ${gstin} already registered in Party Master`);
        continue;
      }

      seenBatchMobiles.add(cleanMobile);
      if (cleanMobile) existingMobiles.add(cleanMobile);
      if (gstin) existingGSTINs.add(gstin);

      const rawComp = String(row.our_company || row['Operating Company'] || row.company_name || defaultBranchFallback).trim();
      const ourCompany = resolvePartyBranchCode(rawComp, tenantId);

      // Pick next sequential branch-prefixed party code
      branchCodeIndex[ourCompany] = branchCodeIndex[ourCompany] || 0;
      const partyCode = (branchCodesPool[ourCompany] && branchCodesPool[ourCompany][branchCodeIndex[ourCompany]])
        || await generateBranchPartyCode(adminClient, ourCompany, tenantId);
      branchCodeIndex[ourCompany]++;

      const seqMatch = partyCode.match(/-(\d+)$/);
      const seqNumber = seqMatch ? seqMatch[1] : null;

      let partyType = String(row.party_type || row['Party Tier'] || row['Tier'] || 'Dealer').trim();
      if (!['Distributor', 'Dealer', 'Sub-Dealer'].includes(partyType)) {
        const lowerType = partyType.toLowerCase();
        if (lowerType.includes('dist')) partyType = 'Distributor';
        else if (lowerType.includes('sub')) partyType = 'Sub-Dealer';
        else partyType = 'Dealer';
      }

      const channelCode = await generateChannelCode(adminClient, partyType, ourCompany, seqNumber, tenantId);

      let constitution = String(row.constitution_type || row['Constitution Type'] || 'PROPRIETORSHIP').trim().toUpperCase();
      if (!['PROPRIETORSHIP', 'PARTNERSHIP', 'PVT_LTD', 'LTD', 'LLP'].includes(constitution)) {
        if (constitution.includes('PARTNER')) constitution = 'PARTNERSHIP';
        else if (constitution.includes('PVT')) constitution = 'PVT_LTD';
        else if (constitution.includes('LLP')) constitution = 'LLP';
        else if (constitution.includes('LTD')) constitution = 'LTD';
        else constitution = 'PROPRIETORSHIP';
      }

      const stateName = String(row.state_name || row.state || row['State'] || 'Punjab').trim();
      const districtName = String(row.district_name || row.district || row['District'] || '').trim();
      const cityVillage = String(row.location_name || row['Location Name'] || row.city_village || row['City / Village'] || row['City Name'] || row.city || '').trim();
      const blockName = String(row.block_name || row['Block Name'] || row.block || '').trim();
      const tehsilName = String(row.tehsil || row['Tehsil'] || cityVillage || '').trim();
      const normCity = cityVillage.toLowerCase().replace(/\s+/g, ' ').trim();
      const matchedTargetLocId = normCity
        ? (masterLocLookup.get(`${normCity}|${districtName.toLowerCase()}`) || masterLocLookup.get(normCity) || null)
        : null;
      const pincode = String(row.pincode || row['Pincode'] || row.pin_code || '').trim();
      const addressLine = String(row.address || row['Address'] || row.address_line_1 || '').trim();

      const contactPerson = String(row.contact_person_name_1 || row.contact_person || row.owner_name || row['Contact Person'] || firmName).trim();
      const altMobile = String(row.contact_mobile_1_2 || row.biz_contact_no_2 || row.alt_mobile || '').trim();
      const email = String(row.biz_email_1 || row.contact_email_1_2 || row.email || row.official_email || '').trim();
      const pan = String(row.pan || row.pan_no || row['PAN'] || '').trim().toUpperCase();

      const billingRoute = String(row.billing_route || row.billing_route_type || row['Billing Route'] || 'DIRECT_COMPANY_BILLING').trim().toUpperCase();
      const prodCategory = String(row.product_category || row.order_category || row['Product Category'] || 'Rotavator').trim();
      const secDeposit = parseFloat(row.security_deposit || row.security_deposit_amount || row['Security Deposit'] || 0) || 0;
      const secMode = String(row.security_mode || row['Security Mode'] || 'Cheque').trim();

      // Parent mapping resolution (for Dealer or Sub-Dealer)
      const parentInput = String(row.parent_distributor_or_dealer || row.parent_distributor || row.parent_dealer || row['Parent Distributor / Dealer'] || '').trim().toLowerCase();
      let parentDistId = null;
      let parentDlrId = null;
      if (parentInput) {
        if (partyType === 'Dealer') {
          parentDistId = distMap.get(parentInput) || null;
        } else if (partyType === 'Sub-Dealer') {
          parentDlrId = dlrMap.get(parentInput) || null;
        }
      }

      // Determine Full vs S01-only stages
      const isFull = importMode === 'FULL';
      const stagesConfig = isFull
        ? { s00: true, s01: true, s02: true, s03: true, s04: true, tier: true, s05: true, s06: true, s07: true, s08: true }
        : { s00: true, s01: true };

      const istNow = getISTTimestamp();
      const empName = importedBy || 'Bulk Import Admin';
      const stageAudit = {
        s01: {
          completed: true,
          emp_name: empName,
          timestamp: istNow,
          step_name: 'Bulk S01 Registration'
        }
      };
      if (isFull) {
        stageAudit.s08 = {
          completed: true,
          emp_name: empName,
          timestamp: istNow,
          step_name: 'Full Import Auto-Activation'
        };
      }

      const metaPayload = {
        our_company: ourCompany,
        billing_route_type: billingRoute,
        order_category: prodCategory,
        parent_distributor_id: parentDistId,
        parent_dealer_id: parentDlrId,
        stages: stagesConfig,
        stage_audit: stageAudit,
        last_activity: {
          stage: isFull ? 'S08' : 'S01',
          emp_name: empName,
          timestamp: istNow
        },
        product_authorizations: isFull ? [{ product_category: prodCategory, status: 'APPROVED' }] : [],
        territory: { state: stateName, districts: districtName ? [districtName] : [], zone: 'North Zone' },
        security_deposit_amount: secDeposit,
        security_mode: secMode
      };

      // Populate all 22 contact channels and detailed location fields into metadata
      const s01MetaKeys = [
        'biz_contact_no_1', 'biz_contact_no_2', 'biz_alt_no_1', 'biz_alt_no_2',
        'biz_email_1', 'biz_email_2', 'biz_alt_email_1', 'biz_alt_email_2',
        'contact_person_name_1', 'contact_mobile_1_1', 'contact_mobile_1_2', 'contact_alt_mobile_1_1', 'contact_alt_mobile_1_2', 'contact_email_1_2', 'contact_alt_email_1_1',
        'contact_person_name_2', 'contact_mobile_2_1', 'contact_mobile_2_2', 'contact_alt_mobile_2_1', 'contact_alt_mobile_2_2', 'contact_email_2_2', 'contact_alt_email_2_1',
        'contact_person_name_3', 'contact_mobile_3_1', 'contact_mobile_3_2', 'contact_alt_mobile_3_1', 'contact_alt_mobile_3_2', 'contact_email_3_1', 'contact_email_3_2', 'contact_alt_email_3_1',
        'city_village', 'block_name', 'tehsil'
      ];
      s01MetaKeys.forEach(k => {
        if (row[k] !== undefined && row[k] !== null && String(row[k]).trim() !== '') {
          metaPayload[k] = String(row[k]).trim();
        }
      });
      if (cityVillage) metaPayload.city_village = cityVillage;
      if (matchedTargetLocId) metaPayload.sales_target_location_id = matchedTargetLocId;

      const serializedMeta = 'SWAN_PARTY_META:' + JSON.stringify(metaPayload);

      const dbPayload = {
        tenant_id: tenantId,
        party_universal_code: partyCode,
        firm_name: firmName,
        legal_name: String(row.legal_name || row['Legal Name'] || firmName).trim(),
        constitution_type: constitution,
        business_nature: serializedMeta,
        gstin: gstin || null,
        pan: pan || null,
        official_email: email || null,
        primary_mobile: cleanMobile,
        party_status: isFull ? 'Active' : 'Draft',
        onboarding_stage: isFull ? 'S08_Party_Activation' : 'S01_Registration',
        acquisition_source: 'CSV_BULK_IMPORT',
        sales_target_location_id: matchedTargetLocId,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      };

      // Insert party_master
      let { data: createdParty, error: partyErr } = await adminClient
        .from('party_master')
        .insert([dbPayload])
        .select()
        .single();

      if (partyErr && String(partyErr.message || '').includes('sales_target_location_id')) {
        delete dbPayload.sales_target_location_id;
        const retryRes = await adminClient
          .from('party_master')
          .insert([dbPayload])
          .select()
          .single();
        createdParty = retryRes.data;
        partyErr = retryRes.error;
      }

      if (partyErr || !createdParty) {
        results.skipped++;
        results.errors.push(`Row #${rowIdx} ("${firmName}"): DB Insert Error: ${partyErr?.message || 'Unknown'}`);
        continue;
      }

      const partyId = createdParty.id;

      // Insert all child records (contacts, address, role, terms) in parallel
      const childPromises = [];

      // 1. Primary Contact Person
      const cp1Name = String(row.contact_person_name_1 || contactPerson || firmName).trim();
      const cp1Mobile = String(row.contact_mobile_1_1 || cleanMobile).replace(/\D/g, '').slice(-10) || cleanMobile;
      const cp1Email = String(row.contact_email_1_2 || email || '').trim();
      childPromises.push(
        adminClient.from('party_contacts').insert([{
          party_id: partyId,
          contact_name: cp1Name,
          primary_mobile: cp1Mobile,
          email: cp1Email || null,
          is_primary: true
        }])
      );

      // 2. Contact Person 2 (if present)
      const cp2Name = String(row.contact_person_name_2 || '').trim();
      const cp2Mobile = String(row.contact_mobile_2_1 || '').replace(/\D/g, '').slice(-10);
      if (cp2Name || cp2Mobile) {
        childPromises.push(
          adminClient.from('party_contacts').insert([{
            party_id: partyId,
            contact_name: cp2Name || 'Contact Person 2',
            primary_mobile: cp2Mobile || null,
            email: String(row.contact_email_2_2 || '').trim() || null,
            is_primary: false
          }])
        );
      }

      // 3. Contact Person 3 (if present)
      const cp3Name = String(row.contact_person_name_3 || '').trim();
      const cp3Mobile = String(row.contact_mobile_3_1 || '').replace(/\D/g, '').slice(-10);
      if (cp3Name || cp3Mobile) {
        childPromises.push(
          adminClient.from('party_contacts').insert([{
            party_id: partyId,
            contact_name: cp3Name || 'Contact Person 3',
            primary_mobile: cp3Mobile || null,
            email: String(row.contact_email_3_1 || '').trim() || null,
            is_primary: false
          }])
        );
      }

      // 4. Registered Address
      childPromises.push(
        adminClient.from('party_addresses').insert([{
          party_id: partyId,
          address_type: 'REGISTERED',
          address_line_1: addressLine || `${firmName}, ${districtName || stateName}`,
          state_name: stateName,
          district_name: districtName,
          pincode: pincode || null,
          is_primary: true
        }])
      );

      // 5. Party Role
      const roleType = partyType === 'Distributor' ? 'DISTRIBUTOR' : (partyType === 'Sub-Dealer' ? 'DIRECT_CUSTOMER' : 'DEALER');
      childPromises.push(
        adminClient.from('party_roles').insert([{
          party_id: partyId,
          role_type: roleType,
          role_code: channelCode,
          status: 'ACTIVE'
        }])
      );

      // 6. Commercial terms
      childPromises.push(
        adminClient.from('party_commercial_terms').insert([{
          party_id: partyId,
          credit_limit: isFull ? 1000000 : 500000,
          credit_days: 30,
          security_deposit_amount: secDeposit,
          security_mode: secMode
        }])
      );

      await Promise.allSettled(childPromises);

      results.imported++;
      results.createdParties.push({ id: partyId, firm_name: firmName, party_code: partyCode, channel_code: channelCode });
    }

    // Log audit action
    try {
      await logAuditAction(
        'Party Bulk Import',
        `Imported ${results.imported} party records (${results.skipped} skipped) in ${importMode} mode`
      );
    } catch (_) {}

    return {
      success: true,
      ...results
    };
  } catch (err) {
    console.error('Fatal error in bulkImportPartyMaster:', err);
    return {
      success: false,
      error: err.message || 'Fatal error during bulk party import',
      ...results
    };
  }
}

/**
 * Fast targeted lookup to check duplicates against BOTH Party Master and Lead Data
 */
export async function checkPartyAndLeadDuplicates(rawPhones = [], tenantId = DEFAULT_TENANT_ID, rawGSTINs = []) {
  const adminClient = getAdminClient();
  const effectiveTenantId = await resolveDbTenantUuid(tenantId);

  const cleanPhones = Array.from(new Set(
    (rawPhones || [])
      .map(p => String(p || '').replace(/\D/g, '').slice(-10))
      .filter(p => p && p.length === 10)
  ));

  const cleanGSTINs = Array.from(new Set(
    (rawGSTINs || [])
      .map(g => String(g || '').trim().toUpperCase())
      .filter(g => g && g.length >= 10)
  ));

  if (cleanPhones.length === 0 && cleanGSTINs.length === 0) {
    return { partyDuplicates: {}, leadDuplicates: {}, gstinDuplicates: {} };
  }

  try {
    const queries = [
      cleanPhones.length > 0
        ? adminClient
            .from('party_master')
            .select('id, party_universal_code, firm_name, primary_mobile')
            .eq('tenant_id', effectiveTenantId)
            .in('primary_mobile', cleanPhones)
        : Promise.resolve({ data: [] }),

      cleanPhones.length > 0
        ? adminClient
            .from('party_contacts')
            .select('party_id, primary_mobile, party:party_master(id, party_universal_code, firm_name)')
            .in('primary_mobile', cleanPhones)
        : Promise.resolve({ data: [] }),

      cleanPhones.length > 0
        ? adminClient
            .from('leads')
            .select('id, lead_ref_id, name, company, phone, business_contact_1, status')
            .in('phone', cleanPhones)
        : Promise.resolve({ data: [] }),

      cleanPhones.length > 0
        ? adminClient
            .from('leads')
            .select('id, lead_ref_id, name, company, phone, business_contact_1, status')
            .in('business_contact_1', cleanPhones)
        : Promise.resolve({ data: [] }),

      cleanGSTINs.length > 0
        ? adminClient
            .from('party_master')
            .select('id, party_universal_code, firm_name, gstin')
            .eq('tenant_id', effectiveTenantId)
            .in('gstin', cleanGSTINs)
        : Promise.resolve({ data: [] })
    ];

    const [partyRes, partyContactsRes, leadPhonesRes, leadBizRes, gstinRes] = await Promise.all(queries);

    const partyDuplicates = {};
    (partyRes.data || []).forEach(p => {
      const ph = String(p.primary_mobile || '').replace(/\D/g, '').slice(-10);
      if (ph) {
        partyDuplicates[ph] = {
          partyId: p.id,
          partyCode: p.party_universal_code,
          firmName: p.firm_name
        };
      }
    });

    (partyContactsRes.data || []).forEach(pc => {
      const ph = String(pc.primary_mobile || '').replace(/\D/g, '').slice(-10);
      if (ph && !partyDuplicates[ph] && pc.party) {
        partyDuplicates[ph] = {
          partyId: pc.party.id,
          partyCode: pc.party.party_universal_code,
          firmName: pc.party.firm_name
        };
      }
    });

    const leadDuplicates = {};
    const processLead = (l) => {
      const ph1 = String(l.phone || '').replace(/\D/g, '').slice(-10);
      const ph2 = String(l.business_contact_1 || '').replace(/\D/g, '').slice(-10);
      const leadInfo = {
        leadId: l.id,
        leadRefId: l.lead_ref_id || l.id?.slice(0, 8),
        name: l.name || '',
        company: l.company || '',
        status: l.status || 'Active Lead'
      };
      if (ph1 && cleanPhones.includes(ph1) && !leadDuplicates[ph1]) {
        leadDuplicates[ph1] = leadInfo;
      }
      if (ph2 && cleanPhones.includes(ph2) && !leadDuplicates[ph2]) {
        leadDuplicates[ph2] = leadInfo;
      }
    };

    (leadPhonesRes.data || []).forEach(processLead);
    (leadBizRes.data || []).forEach(processLead);

    const gstinDuplicates = {};
    (gstinRes.data || []).forEach(g => {
      const code = String(g.gstin || '').trim().toUpperCase();
      if (code) {
        gstinDuplicates[code] = {
          partyId: g.id,
          partyCode: g.party_universal_code,
          firmName: g.firm_name
        };
      }
    });

    return {
      partyDuplicates,
      leadDuplicates,
      gstinDuplicates
    };
  } catch (err) {
    console.error('checkPartyAndLeadDuplicates error:', err);
    return { partyDuplicates: {}, leadDuplicates: {}, gstinDuplicates: {} };
  }
}

const S07_TEAM_ROLES = new Set([
  'NSM',
  'RSM',
  'ASM',
  'Sales Executive',
  'Telecaller',
  'Sales Coordinator',
  'CRM',
  'Service Person'
]);

function normalizeS07Item(item = {}) {
  const role = String(item.role_in_party || '').trim();
  const employeeName = String(item.employee_name || '').trim();
  if (!role || !employeeName || !S07_TEAM_ROLES.has(role)) return null;
  return {
    role_in_party: role,
    employee_id: item.employee_id || null,
    employee_name: employeeName,
    assignment_type: item.assignment_type || 'Primary',
    status: item.status || 'Active'
  };
}

function deduplicateS07Assignments(items = []) {
  const seen = new Set();
  const result = [];
  for (const raw of items) {
    const clean = normalizeS07Item(raw);
    if (!clean) continue;
    const key = `${clean.role_in_party}::${clean.employee_name.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(clean);
  }
  return result;
}

function buildS07Signature(items = []) {
  return deduplicateS07Assignments(items)
    .map(a => `${a.role_in_party}::${a.employee_name.toLowerCase()}`)
    .sort()
    .join('|');
}

function computeBulkS07NextAssignments(existingRaw = [], operation = {}) {
  const existing = deduplicateS07Assignments(existingRaw);
  const mode = String(operation.mode || 'ASSIGN').toUpperCase();

  if (mode === 'TRANSFER') {
    const fromName = String(operation.fromEmployeeName || '').trim().toLowerCase();
    const fromId = String(operation.fromEmployeeId || '').trim();
    const roleScope = String(operation.roleScope || 'ALL').trim();
    const transferAction = String(operation.transferAction || 'TRANSFER_REPLACE').toUpperCase();
    const toEmployees = Array.isArray(operation.toEmployees) ? operation.toEmployees : [];

    if (!fromName && !fromId) {
      throw new Error('Select a source employee to transfer from.');
    }
    if (transferAction === 'TRANSFER_REPLACE' && toEmployees.length === 0) {
      throw new Error('Select at least one target employee to transfer to.');
    }

    const matchedRoles = new Set();
    const kept = [];
    for (const item of existing) {
      const matchesRole = roleScope === 'ALL' || item.role_in_party === roleScope;
      const matchesEmp =
        (fromName && item.employee_name.toLowerCase() === fromName) ||
        (fromId && item.employee_id && String(item.employee_id) === fromId);

      if (matchesRole && matchesEmp) {
        matchedRoles.add(item.role_in_party);
      } else {
        kept.push(item);
      }
    }

    if (matchedRoles.size === 0) {
      return { nextAssignments: existing, changed: false, matchedRoles: [] };
    }

    const additions = [];
    if (transferAction === 'TRANSFER_REPLACE') {
      for (const role of matchedRoles) {
        for (const target of toEmployees) {
          const targetName = String(target?.employee_name || target?.emp_name || target || '').trim();
          if (!targetName) continue;
          additions.push({
            role_in_party: role,
            employee_id: target?.employee_id || target?.id || null,
            employee_name: targetName,
            assignment_type: 'Primary',
            status: 'Active'
          });
        }
      }
    }

    const nextAssignments = deduplicateS07Assignments([...kept, ...additions]);
    const changed = buildS07Signature(existing) !== buildS07Signature(nextAssignments) || matchedRoles.size > 0;
    return { nextAssignments, changed, matchedRoles: Array.from(matchedRoles) };
  }

  // ASSIGN mode
  const strategy = String(operation.strategy || 'ADD_MERGE').toUpperCase();
  const roleTeamMap = operation.roleTeamMap && typeof operation.roleTeamMap === 'object' ? operation.roleTeamMap : {};
  const explicitRoles = Array.isArray(operation.selectedRoles)
    ? operation.selectedRoles.filter(r => S07_TEAM_ROLES.has(r))
    : [];

  const normalizedIncomingByRole = {};
  for (const [role, entries] of Object.entries(roleTeamMap)) {
    if (!S07_TEAM_ROLES.has(role) || !Array.isArray(entries)) continue;
    normalizedIncomingByRole[role] = entries
      .map(entry => ({
        role_in_party: role,
        employee_id: entry?.employee_id || entry?.id || null,
        employee_name: String(entry?.employee_name || entry?.emp_name || entry || '').trim(),
        assignment_type: 'Primary',
        status: 'Active'
      }))
      .filter(entry => entry.employee_name);
  }

  let nextRaw = [];
  if (strategy === 'REPLACE_ALL_ROLES') {
    nextRaw = Object.values(normalizedIncomingByRole).flat();
  } else if (strategy === 'REPLACE_SELECTED_ROLES') {
    const targetRoles = new Set(
      explicitRoles.length > 0
        ? explicitRoles
        : Object.entries(normalizedIncomingByRole)
            .filter(([, list]) => list.length > 0)
            .map(([role]) => role)
    );
    if (targetRoles.size === 0) {
      throw new Error('Select at least one role or employee to update.');
    }
    const kept = existing.filter(item => !targetRoles.has(item.role_in_party));
    const incoming = Array.from(targetRoles).flatMap(role => normalizedIncomingByRole[role] || []);
    nextRaw = [...kept, ...incoming];
  } else {
    // ADD_MERGE (default safe additive merge)
    const incoming = Object.values(normalizedIncomingByRole).flat();
    if (incoming.length === 0) {
      throw new Error('Select at least one employee in any S07 role to assign.');
    }
    nextRaw = [...existing, ...incoming];
  }

  const nextAssignments = deduplicateS07Assignments(nextRaw);
  const changed = buildS07Signature(existing) !== buildS07Signature(nextAssignments);
  return { nextAssignments, changed, matchedRoles: [] };
}

async function requirePartyS07BulkAccess(adminClient, requestedTenantId) {
  const session = await createSessionClient();
  const { data: { user }, error: authErr } = await session.auth.getUser();
  if (authErr || !user) {
    throw new Error('Please sign in again before updating S07 teams.');
  }

  const { data: roleRow, error: roleErr } = await adminClient
    .from('user_roles')
    .select('*')
    .eq('user_id', user.id)
    .maybeSingle();

  if (roleErr || !roleRow || roleRow.is_approved === false) {
    throw new Error('Could not verify your workspace access.');
  }

  const roleStr = String(roleRow.role || '').trim().toLowerCase();
  const ma = roleRow.module_access || {};
  const isMaster = roleStr === 'master_admin' || roleStr === 'masteradmin' || ma?.is_master_admin === true;
  const isAdmin = isMaster || roleStr === 'admin' || roleStr === 'superadmin';
  const s07Perm = getSubItemPermissions(ma, roleRow.role, 'party', 's07');
  const hasBulkPower = ma?.can_bulk_actions === true || ma?.party?.is_manager === true || ma?.is_manager === true;

  if (!isAdmin && !(s07Perm.view === true && s07Perm.edit === true && hasBulkPower)) {
    throw new Error('You do not have permission to perform S07 bulk team assignment or transfer.');
  }

  const targetTenantUuid = await resolveDbTenantUuid(requestedTenantId);
  if (!isMaster) {
    const userTenantUuid = await resolveDbTenantUuid(
      roleRow.tenant_id || ma?._tenantId || roleRow.company || DEFAULT_TENANT_ID
    );
    if (userTenantUuid !== targetTenantUuid) {
      throw new Error('Workspace access denied for S07 bulk team update.');
    }
  }

  const isSwanWorkspace = targetTenantUuid === DEFAULT_TENANT_ID;
  const branchAccess = getUserBranchAccess({
    userCompany: roleRow.company || '',
    userBranchName: roleRow.branch_name || '',
    moduleAccess: ma,
    userRole: roleRow.role || '',
    isMasterAdmin: isMaster,
    isSwanWorkspace
  }, targetTenantUuid);

  const actorName = roleRow.emp_name || roleRow.name || (user.email ? user.email.split('@')[0] : 'System Admin');
  return { user, roleRow, targetTenantUuid, isSwanWorkspace, branchAccess, actorName };
}

/**
 * Bulk Assign or Bulk Transfer S07 Sales & Service Teams across multiple parties.
 * Preserves active partner status, validates tenant/branch scope & permissions, and records IST audit logs.
 */
export async function bulkUpdatePartyS07Teams(payload = {}) {
  const adminClient = getAdminClient();
  const {
    partyIds = [],
    tenantId = DEFAULT_TENANT_ID,
    updatedBy = '',
    actionType = 'CONFIRM',
    operation = {}
  } = payload || {};

  const uniquePartyIds = Array.from(new Set((Array.isArray(partyIds) ? partyIds : []).filter(Boolean)));
  if (uniquePartyIds.length === 0) {
    return { success: false, error: 'Please select at least one party for S07 bulk update.' };
  }

  try {
    const {
      targetTenantUuid,
      isSwanWorkspace,
      branchAccess,
      actorName: sessionActorName
    } = await requirePartyS07BulkAccess(adminClient, tenantId);

    const effectiveActor = String(sessionActorName || updatedBy || 'System Admin').trim();
    const safeActionType = ['CONFIRM', 'PARTIAL', 'DRAFT'].includes(String(actionType).toUpperCase())
      ? String(actionType).toUpperCase()
      : 'CONFIRM';

    const [{ data: partyRows, error: partyErr }, { data: existingTeamRows }] = await Promise.all([
      adminClient
        .from('party_master')
        .select('id, tenant_id, firm_name, party_universal_code, source_lead_id, business_nature, onboarding_stage, party_status')
        .eq('tenant_id', targetTenantUuid)
        .in('id', uniquePartyIds),
      adminClient
        .from('party_team_assignments')
        .select('party_id, role_in_party, employee_id, employee_name, assignment_type, status')
        .eq('tenant_id', targetTenantUuid)
        .in('party_id', uniquePartyIds)
    ]);

    if (partyErr) {
      throw new Error(partyErr.message || 'Could not load target parties.');
    }

    const extractCodeBranch = (code) => {
      const parts = String(code || '').trim().split('-');
      if (parts.length >= 3 && /^[A-Za-z][A-Za-z0-9_]*$/.test(parts[1])) {
        return parts[1].toUpperCase();
      }
      return '';
    };

    const parsedMetaById = new Map();
    const missingCompanyLeadIds = [];
    for (const p of partyRows || []) {
      const meta = parsePartyMeta(p.business_nature);
      parsedMetaById.set(p.id, meta);
      if (!meta.our_company && !extractCodeBranch(p.party_universal_code) && p.source_lead_id) {
        missingCompanyLeadIds.push(p.source_lead_id);
      }
    }

    const leadCompanyById = new Map();
    if (missingCompanyLeadIds.length > 0) {
      try {
        const { data: leadRows } = await adminClient
          .from('leads')
          .select('id, our_company')
          .in('id', Array.from(new Set(missingCompanyLeadIds)));
        for (const l of leadRows || []) {
          if (l.our_company) leadCompanyById.set(l.id, l.our_company);
        }
      } catch (_) {}
    }

    const partyById = new Map((partyRows || []).map(p => [p.id, p]));
    const dbTeamMap = new Map();
    for (const row of existingTeamRows || []) {
      if (!dbTeamMap.has(row.party_id)) dbTeamMap.set(row.party_id, []);
      dbTeamMap.get(row.party_id).push(row);
    }

    const pendingUpdates = [];
    const errors = [];
    let unchangedCount = 0;

    for (const pid of uniquePartyIds) {
      const party = partyById.get(pid);
      if (!party) {
        errors.push(`Party ${pid}: Not found in active workspace.`);
        continue;
      }

      const existingMeta = parsedMetaById.get(pid) || {};
      const rawCompany =
        existingMeta.our_company ||
        extractCodeBranch(party.party_universal_code) ||
        (party.source_lead_id ? leadCompanyById.get(party.source_lead_id) : '') ||
        (isSwanWorkspace ? 'NSMLR' : '');
      if (rawCompany && !matchesEntityBranchScope(rawCompany, branchAccess, 'All')) {
        errors.push(`"${party.firm_name}": Outside your assigned branch scope.`);
        continue;
      }

      const dbTeams = dbTeamMap.get(pid);
      const currentAssignments = (Array.isArray(dbTeams) && dbTeams.length > 0)
        ? dbTeams
        : (Array.isArray(existingMeta.team_assignments) ? existingMeta.team_assignments : []);

      const { nextAssignments, changed } = computeBulkS07NextAssignments(currentAssignments, operation);
      const existingS07Val = existingMeta?.stages?.s07;
      const targetS07Val = nextAssignments.length > 0
        ? (safeActionType === 'DRAFT' ? 'DRAFT' : safeActionType === 'PARTIAL' ? 'PARTIAL' : true)
        : false;

      const stageStatusChanged =
        String(operation.mode || 'ASSIGN').toUpperCase() === 'ASSIGN' &&
        nextAssignments.length > 0 &&
        existingS07Val !== targetS07Val;

      if (!changed && !stageStatusChanged) {
        unchangedCount++;
        continue;
      }

      pendingUpdates.push({ party, existingMeta, nextAssignments, targetS07Val });
    }

    // Validate all target employee_ids once against employees table to avoid legacy FK violations
    const candidateEmpIds = Array.from(new Set(
      pendingUpdates.flatMap(u => u.nextAssignments.map(a => a.employee_id).filter(Boolean))
    ));
    const validEmpIdSet = new Set();
    if (candidateEmpIds.length > 0) {
      try {
        const { data: validEmps } = await adminClient
          .from('employees')
          .select('id')
          .in('id', candidateEmpIds);
        (validEmps || []).forEach(e => validEmpIdSet.add(e.id));
      } catch (_) {}
    }

    const istTime = getISTTimestamp();
    const isTransfer = String(operation.mode || '').toUpperCase() === 'TRANSFER';
    const actionLabel = isTransfer ? 'Bulk Sales Team Transfer' : 'Bulk Sales Team Assignment';
    let updatedCount = 0;

    const CHUNK_SIZE = 10;
    for (let i = 0; i < pendingUpdates.length; i += CHUNK_SIZE) {
      const chunk = pendingUpdates.slice(i, i + CHUNK_SIZE);
      const settled = await Promise.allSettled(chunk.map(async ({ party, existingMeta, nextAssignments, targetS07Val }) => {
        const { error: delErr } = await adminClient
          .from('party_team_assignments')
          .delete()
          .eq('party_id', party.id);

        if (delErr) {
          console.warn('party_team_assignments delete notice:', delErr.message);
        }

        if (nextAssignments.length > 0) {
          const records = nextAssignments.map(a => ({
            tenant_id: targetTenantUuid,
            party_id: party.id,
            employee_id: (a.employee_id && validEmpIdSet.has(a.employee_id)) ? a.employee_id : null,
            employee_name: a.employee_name,
            role_in_party: a.role_in_party,
            assignment_type: a.assignment_type || 'Primary',
            status: 'Active'
          }));
          const { error: insErr } = await adminClient
            .from('party_team_assignments')
            .insert(records);
          if (insErr) {
            console.warn('party_team_assignments insert notice:', insErr.message);
          }
        }

        const hasTeams = nextAssignments.length > 0;
        const effectiveAction = hasTeams ? safeActionType : 'PENDING';
        const stageAudit = { ...(existingMeta.stage_audit || {}) };
        stageAudit.s07 = {
          completed: hasTeams && safeActionType === 'CONFIRM',
          status: effectiveAction,
          emp_name: effectiveActor,
          timestamp: istTime,
          step_name: actionLabel
        };

        const mergedMeta = {
          ...existingMeta,
          team_assignments: nextAssignments,
          stages: {
            ...(existingMeta.stages || {}),
            s07: targetS07Val
          },
          stage_audit: stageAudit,
          last_activity: {
            stage: 'S07',
            status: effectiveAction,
            emp_name: effectiveActor,
            timestamp: istTime
          }
        };

        const partyUpdatePayload = {
          business_nature: 'SWAN_PARTY_META:' + JSON.stringify(mergedMeta),
          updated_at: new Date().toISOString()
        };

        // Advance onboarding_stage only when party is pre-S08 and teams exist; never downgrade Active parties
        if (
          hasTeams &&
          safeActionType !== 'DRAFT' &&
          party.onboarding_stage !== 'S08_Party_Activation' &&
          party.party_status !== 'Active'
        ) {
          partyUpdatePayload.onboarding_stage = 'S08_Party_Activation';
        }

        const { error: updErr } = await adminClient
          .from('party_master')
          .update(partyUpdatePayload)
          .eq('id', party.id);

        if (updErr) {
          throw new Error(`"${party.firm_name}": ${updErr.message}`);
        }
      }));

      for (const outcome of settled) {
        if (outcome.status === 'fulfilled') {
          updatedCount++;
        } else {
          errors.push(outcome.reason?.message || 'Unknown update failure');
        }
      }
    }

    try {
      const detailText = isTransfer
        ? `Transferred S07 role "${operation.roleScope || 'ALL'}" from "${operation.fromEmployeeName || ''}" (${operation.transferAction || 'TRANSFER_REPLACE'}) across ${updatedCount} parties (${unchangedCount} unchanged) by ${effectiveActor}`
        : `Bulk assigned S07 teams (${operation.strategy || 'ADD_MERGE'}, status ${safeActionType}) across ${updatedCount} parties (${unchangedCount} unchanged) by ${effectiveActor}`;
      await logAuditAction(
        isTransfer ? 'S07 Bulk Team Transfer' : 'S07 Bulk Team Assignment',
        detailText
      );
    } catch (_) {}

    return {
      success: updatedCount > 0 || errors.length === 0,
      updatedCount,
      unchangedCount,
      errorCount: errors.length,
      errors
    };
  } catch (err) {
    console.error('bulkUpdatePartyS07Teams error:', err);
    return {
      success: false,
      updatedCount: 0,
      unchangedCount: 0,
      errorCount: 1,
      errors: [err.message || 'Failed to run S07 bulk team update'],
      error: err.message || 'Failed to run S07 bulk team update'
    };
  }
}



