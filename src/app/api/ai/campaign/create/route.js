import { NextResponse } from 'next/server';
import { requireAdminUser, authErrorResponse, AuthGuardError } from '@/lib/serverAuthGuard';

const AI_CALL_MODULES = ['aicallcenter', 'aiadmin', 'calladmin'];

export async function POST(req) {
  try {
    const actor = await requireAdminUser({ allowModuleKeys: AI_CALL_MODULES });

    const body = await req.json().catch(() => null);
    const { campaign_name, language, script } = body || {};

    if (!campaign_name || !script) {
      return NextResponse.json({ error: 'Missing required fields' }, { status: 400 });
    }

    const adminClient = require('@supabase/supabase-js').createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL,
      process.env.SUPABASE_SERVICE_ROLE_KEY
    );

    const { data: campaign, error } = await adminClient
      .from('ai_campaigns')
      .insert({
        campaign_name: String(campaign_name).trim().slice(0, 200),
        language: language || 'Hindi',
        script: String(script).slice(0, 12000),
        created_by: actor.user.id
      })
      .select()
      .single();

    if (error) throw error;

    return NextResponse.json({ success: true, campaign }, { status: 200 });
  } catch (error) {
    if (error instanceof AuthGuardError) return authErrorResponse(error);
    console.error('Create Campaign Error:', error);
    return NextResponse.json({ error: 'Failed to create campaign' }, { status: 500 });
  }
}
