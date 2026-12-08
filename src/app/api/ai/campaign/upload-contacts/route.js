import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { requireAdminUser, authErrorResponse, AuthGuardError } from '@/lib/serverAuthGuard';
import { resolveAiTenantContext } from '@/lib/aiChatContext';
import { contactsContext, CallContactsError } from '@/lib/callCenterContacts';
import { logAuditAction } from '@/app/actions/audit';

const AI_CALL_MODULES = ['aicallcenter', 'aiadmin', 'calladmin'];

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

    const adminClient = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL,
      process.env.SUPABASE_SERVICE_ROLE_KEY
    );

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

    // Direct import from existing Call Center Contact List module (respects tenant & branch rules)
    if (source === 'contact_list') {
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
          .select('name, mobile, branch_code, details, call_contact_group_links!inner(group_id)')
          .eq('tenant_id', tenant.dbTenantId)
          .eq('scope', 'shared')
          .is('archived_at', null)
          .eq('call_contact_group_links.tenant_id', tenant.dbTenantId)
          .eq('call_contact_group_links.group_id', groupId)
          .limit(safeLimit);
        if (error) throw error;
        rawList = (rows || []).map((r) => ({
          name: r.name,
          mobile: r.mobile,
          company_name: r.details?.department || r.details?.designation || '',
          custom_1: r.branch_code || '',
        }));
      } else {
        let query = adminClient
          .from('call_contacts')
          .select('name, mobile, branch_code, details, scope, owner_user_id')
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
        rawList = (rows || []).map((r) => ({
          name: r.name,
          mobile: r.mobile,
          company_name: r.details?.department || r.details?.designation || '',
          custom_1: r.branch_code || '',
        }));
      }
    } else if (source === 'leads') {
      const safeLimit = Math.min(250, Math.max(1, Number(limit) || 100));
      let lq = adminClient
        .from('leads')
        .select('name, company, phone, state, district, product_interest, status')
        .eq('tenant_id', tenant.dbTenantId)
        .order('created_at', { ascending: false })
        .limit(safeLimit);
      const { data: leadRows, error: lErr } = await lq;
      if (lErr) throw lErr;
      rawList = (leadRows || []).map((l) => ({
        name: l.name,
        mobile: l.phone,
        company_name: l.company,
        state: l.state,
        district: l.district,
        product_interest: l.product_interest,
        status: l.status,
      }));
    }

    const validContacts = rawList
      .map((c) => {
        const lowerC = {};
        for (const key in c) {
          const cleanKey = key.toLowerCase().replace(/[^a-z0-9]/g, '');
          lowerC[cleanKey] = c[key];
        }
        return lowerC;
      })
      .filter((c) => {
        const hasMobile = c.mobile && String(c.mobile).replace(/\D/g, '').length >= 10;
        return hasMobile;
      })
      .map((c) => ({
        campaign_id,
        name: c.name || null,
        mobile: String(c.mobile || '').replace(/\D/g, ''),
        company_name: c.company_name || c.company || null,
        state: c.state || null,
        district: c.district || null,
        product_interest: c.product_interest || null,
        custom_1: c.custom_1 || c.status || null,
        custom_2: c.custom_2 || null,
        custom_3: c.custom_3 || null,
        call_status: 'pending',
      }));

    if (validContacts.length === 0) {
      return NextResponse.json({
        success: false,
        error: source === 'csv'
          ? `No valid contacts found in upload.`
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
      details: { campaignId: campaign_id, source, count: validContacts.length },
    }).catch(() => {});

    return NextResponse.json({ success: true, count: validContacts.length, source }, { status: 200 });
  } catch (error) {
    if (error instanceof AuthGuardError) return authErrorResponse(error);
    console.error('Upload Contacts Error:', error);
    return NextResponse.json({ error: 'Failed to upload contacts' }, { status: 500 });
  }
}
