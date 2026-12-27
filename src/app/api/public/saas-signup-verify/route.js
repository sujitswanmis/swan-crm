import { NextResponse } from 'next/server';
import { createClient as createSupabaseClient } from '@supabase/supabase-js';
import { settlePublicPaidSignupOrder } from '@/lib/saasPublicPaidSignup';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function getAdminClient() {
  return createSupabaseClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY,
    { auth: { persistSession: false, autoRefreshToken: false } }
  );
}

/**
 * Server-to-server verification endpoint for public paid signup orders (Option B).
 * Never trusts client status — always verifies payment directly with Cashfree API
 * before atomically provisioning the workspace and issuing Tax Invoice + Receipt.
 */
export async function POST(request) {
  try {
    let body = {};
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ success: false, error: 'Invalid JSON request body.' }, { status: 400 });
    }
    const orderId = String(body?.orderId || '').trim();
    if (!/^SPCSIGN_[A-Za-z0-9]+$/.test(orderId)) {
      return NextResponse.json({ success: false, error: 'Valid signup orderId is required.' }, { status: 400 });
    }

    const admin = getAdminClient();
    const result = await settlePublicPaidSignupOrder(admin, orderId);
    return NextResponse.json(result, {
      status: result.success ? 200 : 409,
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch (err) {
    return NextResponse.json(
      { success: false, error: err?.message || 'Unable to verify signup payment.' },
      { status: 400, headers: { 'Cache-Control': 'no-store' } }
    );
  }
}
