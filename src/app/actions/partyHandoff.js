'use server';

import { createClient as createSupabaseClient } from '@supabase/supabase-js';
import { createPartyMaster, updatePartyMeta } from './partyMaster';
import { requireAuthenticatedUser, resolveScopedTenantId } from '@/lib/serverAuthGuard';
import { getUserBranchAccess, matchesCompanyToken } from '@/utils/branchAccess';

function getActorBranchAccess(actor) {
  return getUserBranchAccess({
    moduleAccess: actor?.roleRow?.module_access || {},
    userCompany: actor?.company || actor?.roleRow?.company || '',
    userRole: actor?.role || actor?.roleRow?.role || ''
  });
}

function assertPartyTransferWriteAccess(actor, { requireAdminOrPartyWrite = false } = {}) {
  if (!actor) throw new Error('Authentication required');
  if (actor.isMaster || actor.isAdmin) return;
  if (actor.roleRow?.can_write === false) {
    throw new Error('Permission Denied: Read-only users cannot modify party transfers.');
  }
  if (requireAdminOrPartyWrite) {
    const partyAccess = actor.roleRow?.module_access?.party || {};
    const canPurge =
      partyAccess.is_manager === true ||
      partyAccess.edit === true ||
      partyAccess.sub_items?.s00?.edit === true ||
      partyAccess.sub_items?.s00?.delete === true;
    if (!canPurge) {
      throw new Error('Permission Denied: Admin, Party Manager, or S00 edit permission is required to confirm and purge a lead.');
    }
  }
}

function assertLeadTenantScope(actor, lead, branchAccess, errMessage = 'Cross-tenant lead transfer is not permitted') {
  if (actor.isMaster || !lead) return;
  if (lead.tenant_id) {
    if (lead.tenant_id !== actor.tenantId) {
      throw new Error(errMessage);
    }
    return;
  }
  if (Array.isArray(branchAccess?.allowedCompanies) && branchAccess.allowedCompanies.length > 0 && lead.our_company) {
    if (!matchesCompanyToken(lead.our_company, branchAccess.allowedCompanies)) {
      throw new Error(errMessage);
    }
  }
}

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

const DEFAULT_TENANT_ID = '00000000-0000-0000-0000-000000000001';

const sanitizeUuid = (val) => {
  if (!val || typeof val !== 'string') return null;
  const trimmed = val.trim();
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(trimmed) ? trimmed : null;
};

const getAdminClient = () => {
  return createSupabaseClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY
  );
};

export async function sendLeadToParty(leadId, userId, tenantId = null) {
  const actor = await requireAuthenticatedUser();
  assertPartyTransferWriteAccess(actor);
  const branchAccess = getActorBranchAccess(actor);
  const adminClient = getAdminClient();

  // 1. Fetch Lead
  const { data: lead, error: leadErr } = await adminClient
    .from('leads')
    .select('*')
    .eq('id', leadId)
    .single();

  if (leadErr || !lead) throw new Error('Lead not found');

  assertLeadTenantScope(actor, lead, branchAccess, 'Cross-tenant lead transfer is not permitted');

  const effectiveTenantId = actor.isMaster
    ? (tenantId || lead.tenant_id || DEFAULT_TENANT_ID)
    : actor.tenantId;

  // Verify Stage 07 / S08 / Final Stage or status containing transfer / party master
  const st = lead.status || '';
  const isStageAllowed = 
    st.startsWith('07') || 
    st.startsWith('7;') || 
    st.startsWith('08') || 
    st.startsWith('8;') || 
    st.toLowerCase().includes('final stage') || 
    st.toLowerCase().includes('party master') || 
    st.toLowerCase().includes('transfer');
  if (!isStageAllowed) {
    throw new Error('"Transfer to Party Master" is only allowed for leads in Final Stage or with status "Transfer to Party Master"');
  }

  // 2. Check duplicate party by mobile or GSTIN within workspace
  let existingParties = null;
  if (lead.phone) {
    const { data: byPhone } = await adminClient
      .from('party_master')
      .select('*')
      .eq('tenant_id', effectiveTenantId)
      .eq('primary_mobile', lead.phone)
      .limit(1);
    if (byPhone && byPhone.length > 0) existingParties = byPhone;
  }
  if (!existingParties && (lead.business_gst || lead.gstin)) {
    const gst = lead.business_gst || lead.gstin;
    const { data: byGst } = await adminClient
      .from('party_master')
      .select('*')
      .eq('tenant_id', effectiveTenantId)
      .eq('gstin', gst)
      .limit(1);
    if (byGst && byGst.length > 0) existingParties = byGst;
  }

  const leadFirmName = String(lead.company || lead.name || '').trim();
  const leadLegalName = leadFirmName;
  const leadPrimaryPhone = String(lead.phone || lead.business_contact_1 || lead.cp1_mobile_1 || '').trim();
  const leadEmail = String(lead.email || lead.business_email_1 || lead.cp1_email_1 || '').trim() || null;

  if (!leadFirmName) {
    throw new Error('Business Name or Contact Name is required before transferring to Party Master.');
  }
  if (!leadPrimaryPhone && !leadEmail) {
    throw new Error('At least one phone number or email address is required before transferring to Party Master.');
  }

  // Determine party tier from lead business_type, preserving custom tenant types (Wholesaler, Retailer, Broker, etc.)
  let pType = 'Dealer';
  const rawBType = (lead.business_type || '').trim();
  const bTypeLower = rawBType.toLowerCase();
  if (bTypeLower.includes('distributor')) {
    pType = 'Distributor';
  } else if (bTypeLower.includes('sub-dealer') || bTypeLower.includes('sub dealer')) {
    pType = 'Sub-Dealer';
  } else if (rawBType) {
    pType = rawBType;
  }

  const fallbackCompany = String(actor.company || '').trim();

  const partyMasterPayload = {
    firm_name: leadFirmName,
    legal_name: leadLegalName,
    party_type: pType,
    our_company: lead.our_company || fallbackCompany || null,
    primary_mobile: leadPrimaryPhone || null,
    official_email: leadEmail,
    gstin: lead.business_gst || lead.gstin || lead.gst_no || null,
    pan: lead.pan || lead.pan_no || null,
    address: lead.address || null,
    state_name: lead.state_name || lead.state || null,
    district_name: lead.district_name || lead.district || null,
    tehsil: lead.tehsil_name || lead.tehsil || null,
    block_name: lead.block_name || null,
    city_village: lead.city_name || lead.city || null,
    sales_target_location_id: lead.sales_target_location_id || null,
    pincode: lead.pin_code || lead.pincode || null,
    order_category: lead.requirement || null,
    product_interest: lead.requirement || null,
    owner_name: lead.name || leadFirmName,
    contact_person: lead.name || null,
    source_lead_id: lead.id,
    acquisition_source: lead.source || 'CRM_LEAD',
    party_status: 'Draft_From_Lead',
    onboarding_stage: 'S00_Party_Entry',

    // Business contacts
    biz_contact_no_1: lead.business_contact_1 || lead.phone || null,
    biz_contact_no_2: lead.business_contact_2 || null,
    biz_alt_no_1: lead.business_alt_1 || null,
    biz_alt_no_2: lead.business_alt_2 || null,
    biz_email_1: lead.business_email_1 || lead.email || null,
    biz_email_2: lead.business_email_2 || null,
    biz_alt_email_1: lead.business_alt_email_1 || null,
    biz_alt_email_2: lead.business_alt_email_2 || null,

    // Contact person 1
    contact_person_name_1: lead.name || lead.cp1_name || null,
    contact_mobile_1_1: lead.phone || lead.cp1_mobile_1 || null,
    contact_mobile_1_2: lead.cp1_mobile_2 || null,
    contact_alt_mobile_1_1: lead.cp1_alt_1 || null,
    contact_alt_mobile_1_2: lead.cp1_alt_2 || null,
    contact_email_1_1: lead.email || lead.cp1_email_1 || null,
    contact_email_1_2: lead.cp1_email_2 || null,
    contact_alt_email_1_1: lead.cp1_alt_email_1 || null,

    // Contact person 2
    contact_person_name_2: lead.cp2_name || null,
    contact_mobile_2_1: lead.cp2_mobile_1 || null,
    contact_mobile_2_2: lead.cp2_mobile_2 || null,
    contact_alt_mobile_2_1: lead.cp2_alt_1 || null,
    contact_alt_mobile_2_2: lead.cp2_alt_2 || null,
    contact_email_2_1: lead.cp2_email_1 || null,
    contact_email_2_2: lead.cp2_email_2 || null,
    contact_alt_email_2_1: null,

    // Contact person 3
    contact_person_name_3: lead.cp3_name || null,
    contact_mobile_3_1: lead.cp3_mobile_1 || null,
    contact_mobile_3_2: lead.cp3_mobile_2 || null,
    contact_alt_mobile_3_1: lead.cp3_alt_1 || null,
    contact_alt_mobile_3_2: lead.cp3_alt_2 || null,
    contact_email_3_1: lead.cp3_email_1 || null,
    contact_email_3_2: lead.cp3_email_2 || null,
    contact_alt_email_3_1: null
  };

  let party;
  let transferType = 'NEW_PARTY_DRAFT';

  if (existingParties && existingParties.length > 0) {
    party = existingParties[0];
    transferType = 'LINK_EXISTING_PARTY';

    await adminClient
      .from('party_master')
      .update({
        source_lead_id: lead.id,
        updated_at: new Date().toISOString()
      })
      .eq('id', party.id);

    try {
      await updatePartyMeta(adminClient, party.id, {
        ...(lead.our_company || fallbackCompany ? { our_company: lead.our_company || fallbackCompany } : {}),
        ...(lead.city_name && !party.city_village ? { city_village: lead.city_name } : {}),
        ...(lead.sales_target_location_id && !party.sales_target_location_id ? { sales_target_location_id: lead.sales_target_location_id } : {})
      });
      if (lead.sales_target_location_id && !party.sales_target_location_id) {
        await adminClient
          .from('party_master')
          .update({ sales_target_location_id: lead.sales_target_location_id })
          .eq('id', party.id);
      }
    } catch (e) {
      console.warn('updatePartyMeta notice for existing party:', e.message);
    }
  } else {
    // 3. Create New Party Draft with all lead fields
    party = await createPartyMaster(partyMasterPayload, effectiveTenantId);
  }

  // 4. Record Lead Party Handoff Log (prevent duplicates)
  let handoffId = null;
  const { data: existingHandoffs } = await adminClient
    .from('lead_party_handoffs')
    .select('id')
    .eq('lead_id', lead.id)
    .limit(1);

  if (existingHandoffs && existingHandoffs.length > 0) {
    handoffId = existingHandoffs[0].id;
    await adminClient
      .from('lead_party_handoffs')
      .update({
        target_party_id: party.id,
        transfer_type: transferType,
        transferred_by: sanitizeUuid(userId),
        transferred_at: new Date().toISOString()
      })
      .eq('id', handoffId);
  } else {
    const { data: handoff, error: handoffErr } = await adminClient
      .from('lead_party_handoffs')
      .insert([{
        tenant_id: effectiveTenantId,
        lead_id: lead.id,
        target_party_id: party.id,
        transfer_type: transferType,
        handoff_status: 'PENDING_VERIFICATION',
        transferred_by: sanitizeUuid(userId)
      }])
      .select()
      .single();

    if (handoffErr) {
      console.warn('lead_party_handoffs insert notice:', handoffErr.message);
    } else if (handoff) {
      handoffId = handoff.id;
    }
  }

  // 5. Move lead status to Stage 08 (Frozen in Lead Data)
  const frozenStatus = '8;02>Transfer to Party>Transferred to Party Master';
  const { error: freezeErr } = await adminClient
    .from('leads')
    .update({
      status: frozenStatus,
      updated_at: new Date().toISOString()
    })
    .eq('id', lead.id);
  if (freezeErr) {
    throw new Error(`Party draft created (${party.party_universal_code || party.id}), but failed to freeze lead in Stage 08: ${freezeErr.message}`);
  }

  // 6. Update lead note without deleting lead
  try {
    await adminClient.from('lead_notes').insert([{
      lead_id: lead.id,
      note_text: `Lead transferred to Party Master S00 (${party.party_universal_code || party.id} - ${party.firm_name}). Moved to 08 - Transfer to Party (Sales status locked, profile editable).`,
      created_by: 'System Handoff'
    }]);
  } catch (noteErr) {
    console.warn('Note insert warning:', noteErr.message);
  }

  // Non-blocking Official Email Stage Automation for Party Onboarded / Registered
  try {
    const partyEmails = [
      party?.official_email,
      party?.contact_email_1_1,
      lead?.email,
      lead?.official_email,
      lead?.cp1_email_1
    ].filter(Boolean);
    if (partyEmails.length > 0) {
      const { triggerEmailAutomationForModule } = await import('@/app/actions/emailConfig');
      await triggerEmailAutomationForModule({
        moduleId: 'party',
        stageName: 'Party Onboarded / Registered',
        company: lead?.our_company || effectiveTenantId || 'New Swan Group',
        entityId: party?.id || lead?.id,
        recipientEmails: partyEmails,
        recipientName: party?.firm_name || lead?.cp1_name || 'Valued Partner',
        entityData: {
          party_code: party?.party_universal_code || '',
          stage: 'Party Onboarded / Registered',
          phone: party?.primary_mobile || ''
        }
      });
    }
  } catch (_) {}

  try {
    const { resolveApproverUserIds, triggerPushAlert } = await import('@/utils/fcmPushSender');
    const { buildNotificationUrl } = await import('@/utils/notificationDeepLink');
    const handoffTenantId = party?.tenant_id || lead?.tenant_id || effectiveTenantId || '';
    const handoffCompany = lead?.our_company || '';
    const approverIds = await resolveApproverUserIds({ tenantId: handoffTenantId, company: handoffCompany });
    if (approverIds.length > 0) {
      await triggerPushAlert({
        userIds: approverIds,
        tenantId: handoffTenantId,
        company: handoffCompany,
        title: `🏢 New S00 Partner Handoff: ${party?.firm_name || lead?.company || 'Partner'}`,
        body: `Code: ${party?.party_universal_code || party?.id || 'Pending'} • Ready for Party Master Onboarding`,
        url: buildNotificationUrl('/party/s00', {
          partyId: party?.id || '',
          q: party?.party_universal_code || party?.firm_name || ''
        }),
        tag: `party-s00-${party?.id || lead?.id}`,
        data: { type: 'party_s00_handoff', partyId: String(party?.id || ''), leadId: String(lead?.id || '') }
      });
    }
  } catch (_) {}

  return {
    success: true,
    partyCode: party.party_universal_code,
    partyId: party.id,
    newStatus: frozenStatus,
    transferType,
    handoffId
  };
}

/**
 * Fetch all leads transferred to Party Master (S00) scoped to workspace tenant
 */
export async function getTransferredLeads(tenantId = DEFAULT_TENANT_ID, enableAutoHeal = false) {
  const actor = await requireAuthenticatedUser();
  tenantId = resolveScopedTenantId(actor, tenantId);
  const adminClient = getAdminClient();
  try {
    // 0. Auto-Heal: Only run heavy scan if explicitly requested (prevents 30s polling from pegging DB CPU at 100%)
    if (enableAutoHeal) {
      try {
        // Use exact status matches instead of table-wide '%...%' ilike scans
        let healQuery = adminClient
          .from('leads')
          .select('id')
          .in('status', ['Transfer to Party Master', 'Transfer to Party Master (S00)'])
          .limit(50);
        if (tenantId) {
          healQuery = healQuery.eq('tenant_id', tenantId);
        }
        const { data: markedLeads } = await healQuery;

        if (markedLeads && markedLeads.length > 0) {
          const { data: existingHandoffs } = await adminClient
            .from('lead_party_handoffs')
            .select('lead_id')
            .in('lead_id', markedLeads.map(l => l.id));

          const existingSet = new Set((existingHandoffs || []).map(h => h.lead_id));
          const missingLeads = markedLeads.filter(l => !existingSet.has(l.id));

          for (const m of missingLeads) {
            try {
              await sendLeadToParty(m.id, null, tenantId);
            } catch (autoErr) {
              console.warn('Auto-heal sendLeadToParty notice:', autoErr.message);
            }
          }
        }
      } catch (healErr) {
        console.warn('Auto-heal check warning:', healErr.message);
      }
    }

    let hQuery = adminClient
      .from('lead_party_handoffs')
      .select('*')
      .order('transferred_at', { ascending: false });

    if (tenantId) {
      hQuery = hQuery.eq('tenant_id', tenantId);
    }

    const { data: handoffs, error: hErr } = await hQuery;

    if (hErr) {
      console.warn('Could not query lead_party_handoffs:', hErr.message);
    }

    const rawHandoffList = handoffs || [];
    // Deduplicate handoffs by target_party_id or lead_id to prevent any duplicate card rendering
    const seenHandoffKeys = new Set();
    const handoffList = [];
    for (const h of rawHandoffList) {
      const dedupKey = h.target_party_id || h.lead_id || h.id;
      if (!seenHandoffKeys.has(dedupKey)) {
        seenHandoffKeys.add(dedupKey);
        handoffList.push(h);
      }
    }

    if (handoffList.length > 0) {
      const leadIds = [...new Set(handoffList.map(h => h.lead_id).filter(Boolean))];
      const partyIds = [...new Set(handoffList.map(h => h.target_party_id).filter(Boolean))];

      let partyQuery = adminClient.from('party_master').select('*').in('id', partyIds);
      if (tenantId) {
        partyQuery = partyQuery.eq('tenant_id', tenantId);
      }

      const [{ data: leads }, { data: parties }] = await Promise.all([
        leadIds.length > 0
          ? adminClient.from('leads').select('*').in('id', leadIds)
          : { data: [] },
        partyIds.length > 0
          ? partyQuery
          : { data: [] }
      ]);

      const leadMap = new Map((leads || []).map(l => [l.id, l]));
      const partyMap = new Map((parties || []).map(p => [p.id, p]));

      return handoffList.map(h => {
        const lead = leadMap.get(h.lead_id) || {};
        const party = partyMap.get(h.target_party_id) || {};
        const isConfirmed = h.handoff_status === 'APPROVED' || h.handoff_status === 'ACTIVATED' || (party.party_status && party.party_status !== 'Draft_From_Lead');

        const partyMeta = parsePartyMeta(party.business_nature);
        const rawComp = lead.our_company || party.our_company || partyMeta.our_company || actor.company || '';
        const effectiveCompany = (rawComp === 'NSTL' || rawComp === 'NSTLP') ? 'NSTLP' : rawComp;

        return {
          id: h.id,
          handoff_id: h.id,
          lead_id: h.lead_id,
          lead_universal_id: lead.lead_ref_id || (lead.id ? `LD-${lead.id.slice(-6)}` : 'LEAD'),
          party_id: h.target_party_id,
          party_universal_code: party.party_universal_code,
          our_company: effectiveCompany,
          firm_name: party.firm_name || lead.company || lead.name || 'Channel Partner',
          legal_name: party.legal_name || lead.company || lead.name,
          party_type: lead.business_type?.toLowerCase().includes('distributor') ? 'Distributor' : lead.business_type?.toLowerCase().includes('sub') ? 'Sub-Dealer' : 'Dealer',
          contact_person: lead.name || party.firm_name,
          lead_name: lead.name,
          company: lead.company,
          phone: lead.phone || party.primary_mobile,
          primary_mobile: lead.phone || party.primary_mobile,
          email: lead.email || party.official_email,
          lead_status: lead.status || '08 - Transfer to Party',
          lead_source: lead.source,
          city: lead.city_name || lead.city || '',
          state: lead.state_name || lead.state || '',
          state_name: lead.state_name || lead.state || '',
          district_name: lead.district_name || lead.district || '',
          order_category: lead.requirement || '',
          handoff_status: isConfirmed ? 'CONFIRMED' : 'PENDING_CONFIRMATION',
          transfer_status: isConfirmed ? 'CONFIRMED' : 'PENDING_CONFIRMATION',
          transfer_type: h.transfer_type,
          handoff_at: h.transferred_at,
          created_at: h.transferred_at,
          workflow_status: isConfirmed ? 'S01_Approved' : 'S00_TRANSFERRED',
          lead: lead
        };
      });
    }

    // Fallback: Query party_master directly where source_lead_id is present
    let fbQuery = adminClient
      .from('party_master')
      .select('*')
      .not('source_lead_id', 'is', null)
      .order('created_at', { ascending: false });

    if (tenantId) {
      fbQuery = fbQuery.eq('tenant_id', tenantId);
    }

    const { data: partiesFallback } = await fbQuery;

    const rawPartiesFallback = partiesFallback || [];
    const seenFallbackKeys = new Set();
    const uniquePartiesFallback = [];
    for (const p of rawPartiesFallback) {
      const dedupKey = p.source_lead_id || p.id;
      if (!seenFallbackKeys.has(dedupKey)) {
        seenFallbackKeys.add(dedupKey);
        uniquePartiesFallback.push(p);
      }
    }

    if (uniquePartiesFallback.length === 0) return [];

    const leadIds = uniquePartiesFallback.map(p => p.source_lead_id).filter(Boolean);
    const { data: leadsData } = await adminClient
      .from('leads')
      .select('*')
      .in('id', leadIds);

    const leadMap = new Map((leadsData || []).map(l => [l.id, l]));

    return uniquePartiesFallback.map(p => {
      const lead = leadMap.get(p.source_lead_id) || {};
      const isConfirmed = p.party_status !== 'Draft_From_Lead';
      const partyMeta = parsePartyMeta(p.business_nature);
      const rawComp = lead.our_company || p.our_company || partyMeta.our_company || actor.company || '';
      const effectiveCompany = (rawComp === 'NSTL' || rawComp === 'NSTLP') ? 'NSTLP' : rawComp;

      return {
        id: p.id,
        handoff_id: p.id,
        party_id: p.id,
        lead_universal_id: lead.lead_ref_id || (lead.id ? `LD-${lead.id.slice(-6)}` : 'LEAD'),
        party_universal_code: p.party_universal_code,
        our_company: effectiveCompany,
        firm_name: p.firm_name || lead.company || lead.name,
        legal_name: p.legal_name || lead.name,
        party_type: lead.business_type?.toLowerCase().includes('distributor') ? 'Distributor' : lead.business_type?.toLowerCase().includes('sub') ? 'Sub-Dealer' : 'Dealer',
        lead_id: lead.id,
        lead_name: lead.name,
        company: lead.company,
        contact_person: lead.name || p.firm_name,
        phone: lead.phone || p.primary_mobile,
        primary_mobile: lead.phone || p.primary_mobile,
        email: lead.email || p.official_email,
        lead_status: lead.status || '08 - Transfer to Party',
        lead_source: lead.source || p.acquisition_source,
        city: lead.city_name || lead.city || '',
        state: lead.state_name || lead.state || '',
        state_name: lead.state_name || lead.state || '',
        district_name: lead.district_name || lead.district || '',
        order_category: lead.requirement || '',
        handoff_status: isConfirmed ? 'CONFIRMED' : 'PENDING_CONFIRMATION',
        transfer_status: isConfirmed ? 'CONFIRMED' : 'PENDING_CONFIRMATION',
        handoff_at: p.created_at,
        created_at: p.created_at,
        workflow_status: isConfirmed ? 'S01_Approved' : 'S00_TRANSFERRED',
        lead: lead
      };
    });
  } catch (err) {
    console.error('getTransferredLeads error:', err);
    return [];
  }
}

/**
 * Confirm transferred lead in S00 and advance to S01
 */
export async function confirmLeadTransfer(handoffId, partyId, userId) {
  const actor = await requireAuthenticatedUser();
  assertPartyTransferWriteAccess(actor);
  const adminClient = getAdminClient();
  if (!actor.isMaster && handoffId) {
    const { data: hCheck } = await adminClient.from('lead_party_handoffs').select('tenant_id').eq('id', handoffId).maybeSingle();
    if (hCheck?.tenant_id && hCheck.tenant_id !== actor.tenantId) {
      throw new Error('Cross-tenant handoff confirmation is not permitted');
    }
  }
  if (!actor.isMaster && partyId) {
    const { data: pCheck } = await adminClient.from('party_master').select('tenant_id').eq('id', partyId).maybeSingle();
    if (pCheck?.tenant_id && pCheck.tenant_id !== actor.tenantId) {
      throw new Error('Cross-tenant party confirmation is not permitted');
    }
  }

  // 1. Update handoff status
  if (handoffId) {
    try {
      await adminClient
        .from('lead_party_handoffs')
        .update({
          handoff_status: 'APPROVED',
          transferred_by: sanitizeUuid(userId)
        })
        .eq('id', handoffId);
    } catch (e) {
      console.warn('Could not update lead_party_handoffs:', e.message);
    }
  }

  // 2. Update party_master status
  if (partyId) {
    const { data: updatedParty, error } = await adminClient
      .from('party_master')
      .update({
        party_status: 'Draft',
        onboarding_stage: 'S01_Registration',
        updated_at: new Date().toISOString()
      })
      .eq('id', partyId)
      .select()
      .single();

    if (error) {
      console.warn('party_master update warning:', error.message);
    }

    try {
      await updatePartyMeta(adminClient, partyId, {
        stages: { s00: true, s01: false }
      });
    } catch (metaErr) {
      console.warn('Could not update stages meta in confirmLeadTransfer:', metaErr.message);
    }

    return { success: true, party: updatedParty };
  }

  return { success: true };
}

/**
 * Option 2: Confirm in S01 and delete/purge original lead from Lead Data
 */
export async function confirmAndPurgeLeadTransfer(handoffId, partyId, leadId, userId) {
  const adminClient = getAdminClient();
  try {
    const actor = await requireAuthenticatedUser();
    assertPartyTransferWriteAccess(actor, { requireAdminOrPartyWrite: true });
    const branchAccess = getActorBranchAccess(actor);
    if (!actor.isMaster && handoffId) {
      const { data: hCheck } = await adminClient.from('lead_party_handoffs').select('tenant_id').eq('id', handoffId).maybeSingle();
      if (hCheck?.tenant_id && hCheck.tenant_id !== actor.tenantId) {
        return { success: false, error: 'Cross-tenant operation is not permitted' };
      }
    }
    if (!actor.isMaster && partyId) {
      const { data: pCheck } = await adminClient.from('party_master').select('tenant_id').eq('id', partyId).maybeSingle();
      if (pCheck?.tenant_id && pCheck.tenant_id !== actor.tenantId) {
        return { success: false, error: 'Cross-tenant operation is not permitted' };
      }
    }
    // 1. Fetch lead details to enrich party
    let lead = null;
    if (leadId) {
      const { data: lData } = await adminClient
        .from('leads')
        .select('*')
        .eq('id', leadId)
        .maybeSingle();
      lead = lData;
      assertLeadTenantScope(actor, lead, branchAccess, 'Cross-tenant operation is not permitted');
    }

    // 2. Fetch current party
    let party = null;
    if (partyId) {
      const { data: pData } = await adminClient
        .from('party_master')
        .select('*')
        .eq('id', partyId)
        .maybeSingle();
      party = pData;
    }

    if (party && lead) {
      const currentMeta = parsePartyMeta(party.business_nature);
      const rawCompany = lead.our_company || party.our_company || currentMeta.our_company || actor.company || '';
      const effectiveCompany = ['NSTL', 'NSTLP'].includes(rawCompany) ? 'NSTLP' : rawCompany;

      const enrichedMeta = {
        ...currentMeta,
        our_company: effectiveCompany,
        party_type: currentMeta.party_type || 'Dealer',
        state_name: lead.state_name || currentMeta.state_name || '',
        district_name: lead.district_name || currentMeta.district_name || '',
        city_village: lead.city_name || currentMeta.city_village || '',
        tehsil: lead.tehsil_name || currentMeta.tehsil || '',
        address: lead.address || currentMeta.address || '',
        pincode: lead.pin_code || currentMeta.pincode || '',
        order_category: lead.requirement || currentMeta.order_category || '',
        contact_person_name_1: lead.name || lead.cp1_name || currentMeta.contact_person_name_1 || party.firm_name,
        contact_mobile_1_1: lead.phone || lead.cp1_mobile_1 || currentMeta.contact_mobile_1_1 || party.primary_mobile || '',
        biz_contact_no_1: lead.business_contact_1 || lead.phone || currentMeta.biz_contact_no_1 || party.primary_mobile || '',
        biz_email_1: lead.email || currentMeta.biz_email_1 || party.official_email || '',
        stages: {
          ...(currentMeta.stages || {}),
          s00: true,
          s01: false
        }
      };

      await adminClient
        .from('party_master')
        .update({
          onboarding_stage: 'S01_Registration',
          party_status: 'Draft',
          business_nature: 'SWAN_PARTY_META:' + JSON.stringify(enrichedMeta),
          primary_mobile: party.primary_mobile || lead.phone || lead.business_contact_1 || null,
          official_email: party.official_email || lead.email || null,
          gstin: party.gstin || lead.business_gst || null,
          updated_at: new Date().toISOString()
        })
        .eq('id', partyId);
    } else if (partyId) {
      await adminClient
        .from('party_master')
        .update({
          onboarding_stage: 'S01_Registration',
          party_status: 'Draft',
          updated_at: new Date().toISOString()
        })
        .eq('id', partyId);
    }

    // 3. Remove handoff so S00 stops rendering it
    if (handoffId) {
      await adminClient.from('lead_party_handoffs').delete().eq('id', handoffId);
    } else if (leadId) {
      await adminClient.from('lead_party_handoffs').delete().eq('lead_id', leadId);
    }

    // 4. Remove notes & delete lead from leads table
    if (leadId) {
      try {
        await adminClient.from('lead_notes').delete().eq('lead_id', leadId);
      } catch (_) {}

      await adminClient.from('leads').delete().eq('id', leadId);
    }

    const { data: updatedParty } = partyId 
      ? await adminClient.from('party_master').select('*').eq('id', partyId).maybeSingle()
      : { data: null };

    return { success: true, party: updatedParty };
  } catch (err) {
    console.error('confirmAndPurgeLeadTransfer error:', err);
    return { success: false, error: err.message };
  }
}

/**
 * Option 3: Revert lead transfer back to Stage 08 in Lead Data
 */
export async function revertLeadTransferToStage08(handoffId, partyId, leadId, userId) {
  const adminClient = getAdminClient();
  try {
    const actor = await requireAuthenticatedUser();
    assertPartyTransferWriteAccess(actor);
    const branchAccess = getActorBranchAccess(actor);
    if (!actor.isMaster && handoffId) {
      const { data: hCheck } = await adminClient.from('lead_party_handoffs').select('tenant_id').eq('id', handoffId).maybeSingle();
      if (hCheck?.tenant_id && hCheck.tenant_id !== actor.tenantId) {
        return { success: false, error: 'Cross-tenant operation is not permitted' };
      }
    }
    if (!actor.isMaster && partyId) {
      const { data: pCheck } = await adminClient.from('party_master').select('tenant_id').eq('id', partyId).maybeSingle();
      if (pCheck?.tenant_id && pCheck.tenant_id !== actor.tenantId) {
        return { success: false, error: 'Cross-tenant operation is not permitted' };
      }
    }
    // 1. Reset status in leads table back to Pending Confirmation in Stage 08
    if (leadId) {
      if (!actor.isMaster) {
        const { data: lCheck } = await adminClient.from('leads').select('tenant_id, our_company').eq('id', leadId).maybeSingle();
        assertLeadTenantScope(actor, lCheck, branchAccess, 'Cross-tenant operation is not permitted');
      }
      const { error: revertLeadErr } = await adminClient
        .from('leads')
        .update({
          status: '8;01>Transfer to Party>Pending Confirmation',
          updated_at: new Date().toISOString()
        })
        .eq('id', leadId);
      if (revertLeadErr) {
        return { success: false, error: `Failed to revert lead to Stage 08: ${revertLeadErr.message}` };
      }

      // Log note in lead_notes
      try {
        await adminClient.from('lead_notes').insert([{
          lead_id: leadId,
          note_text: 'Lead transfer reverted from Party Master S00 back to Stage 08 (Pending Confirmation).',
          created_by: userId || 'System'
        }]);
      } catch (_) {}
    }

    // 2. Remove from lead_party_handoffs
    if (handoffId) {
      await adminClient.from('lead_party_handoffs').delete().eq('id', handoffId);
    } else if (leadId) {
      await adminClient.from('lead_party_handoffs').delete().eq('lead_id', leadId);
    }

    // 3. If party in party_master was only a draft from this lead, delete or archive it
    if (partyId) {
      const { data: p } = await adminClient
        .from('party_master')
        .select('id, party_status, onboarding_stage')
        .eq('id', partyId)
        .maybeSingle();

      if (p && (p.party_status === 'Draft_From_Lead' || p.onboarding_stage === 'S00_Party_Entry')) {
        await adminClient.from('party_master').delete().eq('id', partyId);
      }
    }

    return { success: true };
  } catch (err) {
    console.error('revertLeadTransferToStage08 error:', err);
    return { success: false, error: err.message };
  }
}
