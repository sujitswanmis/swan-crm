import { NextResponse } from 'next/server';
import { aiReadiness } from '@/lib/aiCallCenter';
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
    const readiness = aiReadiness();
    if (!readiness.outgoingReady) {
      return NextResponse.json({ error: `AI setup incomplete: ${readiness.missing.join(', ')}` }, { status: 503 });
    }

    const adminClient = require('@supabase/supabase-js').createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL,
      process.env.SUPABASE_SERVICE_ROLE_KEY
    );

    const { error } = await adminClient
      .from('ai_campaigns')
      .update({ status: 'running' })
      .eq('id', campaign_id);
    if (error) throw error;

    return NextResponse.json({ success: true, message: readiness.schedulerReady
      ? 'Campaign ready for scheduler calls'
      : 'Campaign ready; use Dial Next Contact until a scheduler is configured' }, { status: 200 });
  } catch (error) {
    if (error instanceof AuthGuardError) return authErrorResponse(error);
    console.error('Start Campaign Error:', error);
    return NextResponse.json({ error: 'Failed to start campaign' }, { status: 500 });
  }
}
