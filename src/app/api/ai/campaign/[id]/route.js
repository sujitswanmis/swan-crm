import { NextResponse } from 'next/server';
import { requireAdminUser, authErrorResponse, AuthGuardError } from '@/lib/serverAuthGuard';

const AI_CALL_MODULES = ['aicallcenter', 'aiadmin', 'calladmin'];

export async function GET(req, { params }) {
  try {
    await requireAdminUser({ allowModuleKeys: AI_CALL_MODULES });

    const resolvedParams = await params;
    const { id } = resolvedParams;

    const adminClient = require('@supabase/supabase-js').createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL,
      process.env.SUPABASE_SERVICE_ROLE_KEY
    );

    const { data: campaign, error: cError } = await adminClient
      .from('ai_campaigns')
      .select('*')
      .eq('id', id)
      .single();

    if (cError) throw cError;

    const { data: contacts } = await adminClient
      .from('ai_campaign_contacts')
      .select('*')
      .eq('campaign_id', id)
      .order('created_at', { ascending: false });

    return NextResponse.json({ campaign, contacts }, { status: 200 });
  } catch (error) {
    if (error instanceof AuthGuardError) return authErrorResponse(error);
    console.error('Fetch Campaign Detail Error:', error);
    return NextResponse.json({ error: 'Failed to load campaign details' }, { status: 500 });
  }
}
