import { NextResponse } from 'next/server';
import { dialNextAiContact } from '@/lib/aiCallCenter';
import { requireAdminUser, authErrorResponse, AuthGuardError } from '@/lib/serverAuthGuard';

const AI_CALL_MODULES = ['aicallcenter', 'aiadmin', 'calladmin'];

export async function POST(req) {
  try {
    await requireAdminUser({ allowModuleKeys: AI_CALL_MODULES });

    const body = await req.json().catch(() => null);
    const { campaign_id } = body || {};
    if (!campaign_id) return NextResponse.json({ error: 'Missing campaign_id' }, { status: 400 });

    const adminClient = require('@supabase/supabase-js').createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL,
      process.env.SUPABASE_SERVICE_ROLE_KEY
    );

    const result = await dialNextAiContact(adminClient, campaign_id);
    return NextResponse.json({ success: true, ...result }, { status: 200 });
  } catch (error) {
    if (error instanceof AuthGuardError) return authErrorResponse(error);
    console.error('Dial Next Error:', error);
    return NextResponse.json({ error: 'Failed to trigger next contact dial' }, { status: 500 });
  }
}
