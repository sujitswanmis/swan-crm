import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { requireAdminUser, authErrorResponse, AuthGuardError } from '@/lib/serverAuthGuard';
import { resolveAiTenantContext } from '@/lib/aiChatContext';

const AI_CALL_MODULES = ['aicallcenter', 'aiadmin', 'calladmin'];

export async function GET(req, { params }) {
  try {
    const actor = await requireAdminUser({ allowModuleKeys: AI_CALL_MODULES });

    const resolvedParams = await params;
    const { id } = resolvedParams;

    const adminClient = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL,
      process.env.SUPABASE_SERVICE_ROLE_KEY
    );

    const { data: campaign, error: cError } = await adminClient
      .from('ai_campaigns')
      .select('*')
      .eq('id', id)
      .single();

    if (cError || !campaign) {
      return NextResponse.json({ error: 'Campaign not found' }, { status: 404 });
    }

    const tenant = await resolveAiTenantContext(adminClient, actor.tenantId || actor.company || 'TNT00002');
    if (!actor.isMaster && campaign.tenant_id && campaign.tenant_id !== tenant.dbTenantId) {
      return NextResponse.json({ error: 'Unauthorized campaign scope' }, { status: 403 });
    }

    const { data: contacts } = await adminClient
      .from('ai_campaign_contacts')
      .select('*')
      .eq('campaign_id', id)
      .order('created_at', { ascending: false });

    return NextResponse.json({ campaign, contacts: contacts || [] }, { status: 200 });
  } catch (error) {
    if (error instanceof AuthGuardError) return authErrorResponse(error);
    console.error('Fetch Campaign Detail Error:', error);
    return NextResponse.json({ error: 'Failed to load campaign details' }, { status: 500 });
  }
}
