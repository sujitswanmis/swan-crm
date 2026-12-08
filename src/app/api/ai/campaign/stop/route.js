import { NextResponse } from 'next/server';
import { requireAdminUser, authErrorResponse, AuthGuardError } from '@/lib/serverAuthGuard';

const AI_CALL_MODULES = ['aicallcenter', 'aiadmin', 'calladmin'];

export async function POST(req) {
  try {
    await requireAdminUser({ allowModuleKeys: AI_CALL_MODULES });

    const body = await req.json().catch(() => null);
    const { campaign_id } = body || {};

    if (!campaign_id) {
      return NextResponse.json({ error: 'Missing campaign_id' }, { status: 400 });
    }

    const adminClient = require('@supabase/supabase-js').createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL,
      process.env.SUPABASE_SERVICE_ROLE_KEY
    );

    await adminClient
      .from('ai_campaigns')
      .update({ status: 'stopped' })
      .eq('id', campaign_id);

    return NextResponse.json({ success: true, message: 'Campaign stopped' }, { status: 200 });
  } catch (error) {
    if (error instanceof AuthGuardError) return authErrorResponse(error);
    console.error('Stop Campaign Error:', error);
    return NextResponse.json({ error: 'Failed to stop campaign' }, { status: 500 });
  }
}
