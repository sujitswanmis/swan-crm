import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { requireAdminUser, authErrorResponse, AuthGuardError } from '@/lib/serverAuthGuard';
import { AiVoiceScopeError, readVoiceAgent, resolveVoiceActorTenant, validateVoiceBranch } from '@/lib/aiVoiceTenantScope';
import { logAuditAction } from '@/app/actions/audit';
import {
  LEAD_DETAIL_SELECT_COLUMNS,
  enrichCampaignContacts,
} from '@/lib/aiCampaignContacts';

const AI_CALL_MODULES = ['aicallcenter', 'aiadmin', 'calladmin'];

function getAdmin() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY
  );
}

async function loadScopedCampaign(adminClient, id, actor, requestedTenant) {
  const tenant = await resolveVoiceActorTenant(adminClient, actor, requestedTenant);
  const { data: campaign, error } = await adminClient
    .from('ai_campaigns')
    .select('*')
    .eq('id', id)
    .eq('tenant_id', tenant.dbTenantId)
    .maybeSingle();

  if (error) throw error;
  if (!campaign) throw new AiVoiceScopeError(404, 'Campaign not found');
  return { campaign, tenant };
}

async function fetchAllCampaignContacts(adminClient, campaignId, tenantId) {
  const allRows = [];
  const PAGE = 1000;
  let offset = 0;
  while (true) {
    const { data, error } = await adminClient
      .from('ai_campaign_contacts')
      .select('*')
      .eq('campaign_id', campaignId).eq('tenant_id', tenantId)
      .order('created_at', { ascending: false })
      .range(offset, offset + PAGE - 1);
    if (error) throw error;
    if (!data || data.length === 0) break;
    allRows.push(...data);
    if (data.length < PAGE) break;
    offset += PAGE;
  }
  return allRows;
}

async function syncTotalContacts(adminClient, campaignId, tenantId) {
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

export async function GET(req, { params }) {
  try {
    const actor = await requireAdminUser({ allowModuleKeys: AI_CALL_MODULES });
    const resolvedParams = await params;
    const { id } = resolvedParams;

    const { searchParams } = new URL(req.url);
    const adminClient = getAdmin();
    const { campaign, tenant } = await loadScopedCampaign(adminClient, id, actor, searchParams.get('tenantId') || searchParams.get('company'));
    const tenantId = tenant.dbTenantId;

    const rawContacts = await fetchAllCampaignContacts(adminClient, id, tenantId);

    const leadIds = Array.from(
      new Set(rawContacts.map((c) => c.lead_id).filter(Boolean).map(String))
    );
    const contactIds = Array.from(
      new Set(rawContacts.map((c) => c.source_contact_id).filter(Boolean).map(String))
    );

    const leadsById = new Map();
    const callContactsById = new Map();

    // Batch-fetch live CRM Leads and Call Center contacts so Business Name, CP Name & full info stay accurate
    for (let i = 0; i < leadIds.length; i += 200) {
      const slice = leadIds.slice(i, i + 200);
      const { data: leadRows } = await adminClient
        .from('leads')
        .select(LEAD_DETAIL_SELECT_COLUMNS)
        .eq('tenant_id', tenantId)
        .in('id', slice);
      for (const l of leadRows || []) {
        leadsById.set(String(l.id), l);
      }
    }

    for (let i = 0; i < contactIds.length; i += 200) {
      const slice = contactIds.slice(i, i + 200);
      const { data: ccRows } = await adminClient
        .from('call_contacts')
        .select('id, name, mobile, alternate, branch_code, details, scope')
        .eq('tenant_id', tenantId)
        .in('id', slice);
      for (const cc of ccRows || []) {
        callContactsById.set(String(cc.id), cc);
      }
    }

    const contacts = enrichCampaignContacts(rawContacts, leadsById, callContactsById);

    return NextResponse.json({ campaign: { ...campaign, total_contacts: contacts.length }, contacts }, { status: 200 });
  } catch (error) {
    if (error instanceof AuthGuardError) return authErrorResponse(error);
    if (error instanceof AiVoiceScopeError) return NextResponse.json({ error: error.message }, { status: error.status });
    console.error('Fetch Campaign Detail Error:', error);
    return NextResponse.json({ error: 'Failed to load campaign details' }, { status: 500 });
  }
}

export async function PATCH(req, { params }) {
  try {
    const actor = await requireAdminUser({ allowModuleKeys: AI_CALL_MODULES, requireWrite: true });
    const resolvedParams = await params;
    const { id } = resolvedParams;
    const body = await req.json().catch(() => ({}));

    const { searchParams } = new URL(req.url);
    const adminClient = getAdmin();
    const { campaign, tenant } = await loadScopedCampaign(adminClient, id, actor, body?.tenantId || searchParams.get('tenantId'));
    const tenantId = tenant.dbTenantId;

    if (body.action === 'reset_status') {
      const ids = Array.isArray(body.contactIds) ? body.contactIds.filter(Boolean) : [];
      const fromStatus = body.fromStatus || 'dialing';
      let updatedCount = 0;

      if (ids.length > 0) {
        for (let i = 0; i < ids.length; i += 200) {
          const slice = ids.slice(i, i + 200);
          const { data } = await adminClient
            .from('ai_campaign_contacts')
            .update({ call_status: 'pending', ai_result: null })
            .eq('campaign_id', id).eq('tenant_id', tenantId)
            .in('id', slice)
            .select('id');
          updatedCount += (data || []).length;
        }
      } else {
        const { data } = await adminClient
          .from('ai_campaign_contacts')
          .update({ call_status: 'pending', ai_result: null })
          .eq('campaign_id', id).eq('tenant_id', tenantId)
          .eq('call_status', fromStatus)
          .select('id');
        updatedCount = (data || []).length;
      }

      await logAuditAction({
        userId: actor.user.id,
        userEmail: actor.user.email,
        action: 'RESET_AI_CAMPAIGN_CONTACT_STATUS',
        module: 'aicallcenter',
        details: { campaignId: id, fromStatus, updatedCount },
      }).catch(() => {});

      return NextResponse.json({ success: true, updatedCount }, { status: 200 });
    }

    const updates = {};
    if (typeof body.campaign_name === 'string' && body.campaign_name.trim()) {
      updates.campaign_name = body.campaign_name.trim().slice(0, 200);
    }
    if (typeof body.language === 'string' && body.language.trim()) {
      updates.language = body.language.trim();
    }
    if (typeof body.script === 'string') {
      updates.script = body.script.trim().slice(0, 12000);
    }
    if (body.voice_mode && ['xml_turn', 'stream_ws', 'plivo_agent'].includes(body.voice_mode)) {
      updates.voice_mode = body.voice_mode;
    }
    if (body.agent_id !== undefined) {
      const branch = await validateVoiceBranch(adminClient, tenant, campaign.branch_code);
      if (body.agent_id && !await readVoiceAgent(adminClient, tenantId, body.agent_id, branch)) {
        throw new AiVoiceScopeError(403, 'Selected AI Agent is unavailable for this workspace and branch');
      }
      updates.agent_id = body.agent_id || null;
    }

    if (Object.keys(updates).length === 0) {
      return NextResponse.json({ error: 'No valid fields to update' }, { status: 400 });
    }

    const { data: updated, error: uErr } = await adminClient
      .from('ai_campaigns')
      .update(updates)
      .eq('id', id).eq('tenant_id', tenantId)
      .select('*')
      .single();
    if (uErr) throw uErr;

    return NextResponse.json({ success: true, campaign: updated }, { status: 200 });
  } catch (error) {
    if (error instanceof AuthGuardError) return authErrorResponse(error);
    if (error instanceof AiVoiceScopeError) return NextResponse.json({ error: error.message }, { status: error.status });
    console.error('Patch Campaign Error:', error);
    return NextResponse.json({ error: error?.message || 'Failed to update campaign' }, { status: 500 });
  }
}

export async function DELETE(req, { params }) {
  try {
    const actor = await requireAdminUser({ allowModuleKeys: AI_CALL_MODULES, requireWrite: true });
    const resolvedParams = await params;
    const { id } = resolvedParams;
    const { searchParams } = new URL(req.url);
    const body = await req.json().catch(() => ({}));

    const adminClient = getAdmin();
    const { campaign, tenant } = await loadScopedCampaign(adminClient, id, actor, body?.tenantId || searchParams.get('tenantId'));
    const tenantId = tenant.dbTenantId;

    const deleteCampaign = body?.deleteCampaign === true || searchParams.get('mode') === 'campaign';

    if (deleteCampaign) {
      // Avoid cascading into records that have missing or conflicting ownership.
      const ownership = await Promise.all(['ai_call_logs', 'ai_campaign_contacts'].map((table) =>
        adminClient.from(table).select('id').eq('campaign_id', id)
          .or(`tenant_id.is.null,tenant_id.neq.${tenantId}`).limit(1)
      ));
      for (const { data, error } of ownership) {
        if (error) throw error;
        if (data?.length) throw new AiVoiceScopeError(409, 'Campaign has records with unverified ownership');
      }
      // Unlink historical call logs so billing/transcript records remain preserved cleanly
      await adminClient
        .from('ai_call_logs')
        .update({ campaign_id: null, contact_id: null })
        .eq('campaign_id', id).eq('tenant_id', tenantId);

      const { error: delContactsErr } = await adminClient
        .from('ai_campaign_contacts')
        .delete()
        .eq('campaign_id', id).eq('tenant_id', tenantId);
      if (delContactsErr) throw delContactsErr;

      const { error: delCampaignErr } = await adminClient
        .from('ai_campaigns')
        .delete()
        .eq('id', id).eq('tenant_id', tenantId);
      if (delCampaignErr) throw delCampaignErr;

      await logAuditAction({
        userId: actor.user.id,
        userEmail: actor.user.email,
        action: 'DELETE_AI_CAMPAIGN',
        module: 'aicallcenter',
        details: { campaignId: id, name: campaign.campaign_name },
      }).catch(() => {});

      return NextResponse.json({ success: true, deletedCampaign: true }, { status: 200 });
    }

    // Contact removal mode: supports specific IDs OR filtered bulk removal (sourceType, callStatus, removeAll)
    const contactIds = Array.isArray(body?.contactIds) ? body.contactIds.filter(Boolean).map(String) : [];
    const sourceType = typeof body?.sourceType === 'string' && body.sourceType !== 'all' ? body.sourceType.trim() : '';
    const callStatus = typeof body?.callStatus === 'string' && body.callStatus !== 'all' ? body.callStatus.trim() : '';
    const removeAll = body?.removeAll === true;

    if (contactIds.length === 0 && !removeAll && !sourceType && !callStatus) {
      return NextResponse.json(
        { error: 'Specify contactIds or a removal filter (sourceType, callStatus, or removeAll).' },
        { status: 400 }
      );
    }

    let targetIds = contactIds;
    if (targetIds.length === 0) {
      let query = adminClient
        .from('ai_campaign_contacts')
        .select('id')
        .eq('campaign_id', id).eq('tenant_id', tenantId);
      if (sourceType) query = query.eq('source_type', sourceType);
      if (callStatus) query = query.eq('call_status', callStatus);
      const { data: matching, error: mErr } = await query;
      if (mErr) throw mErr;
      targetIds = (matching || []).map((r) => String(r.id));
    }

    if (targetIds.length === 0) {
      return NextResponse.json({
        success: true,
        removedCount: 0,
        totalContacts: campaign.total_contacts || 0,
        message: 'No matching contacts found to remove.',
      }, { status: 200 });
    }

    let removedCount = 0;
    for (let i = 0; i < targetIds.length; i += 200) {
      const slice = targetIds.slice(i, i + 200);
      // Unlink any ai_call_logs referencing these contacts first to avoid FK restriction
      await adminClient
        .from('ai_call_logs')
        .update({ contact_id: null })
        .eq('campaign_id', id).eq('tenant_id', tenantId)
        .in('contact_id', slice);

      const { data: deletedRows, error: delErr } = await adminClient
        .from('ai_campaign_contacts')
        .delete()
        .eq('campaign_id', id).eq('tenant_id', tenantId)
        .in('id', slice)
        .select('id');
      if (delErr) throw delErr;
      removedCount += (deletedRows || []).length;
    }

    const totalContacts = await syncTotalContacts(adminClient, id, tenantId);

    await logAuditAction({
      userId: actor.user.id,
      userEmail: actor.user.email,
      action: 'REMOVE_AI_CAMPAIGN_CONTACTS',
      module: 'aicallcenter',
      details: {
        campaignId: id,
        removedCount,
        totalContacts,
        sourceType: sourceType || null,
        callStatus: callStatus || null,
        removeAll,
      },
    }).catch(() => {});

    return NextResponse.json({
      success: true,
      removedCount,
      totalContacts,
    }, { status: 200 });
  } catch (error) {
    if (error instanceof AuthGuardError) return authErrorResponse(error);
    if (error instanceof AiVoiceScopeError) return NextResponse.json({ error: error.message }, { status: error.status });
    console.error('Delete Campaign / Contacts Error:', error);
    return NextResponse.json({ error: error?.message || 'Failed to remove contacts' }, { status: 500 });
  }
}
