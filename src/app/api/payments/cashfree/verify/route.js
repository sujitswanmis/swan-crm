import { NextResponse } from 'next/server';
import { createClient as createSupabaseClient } from '@supabase/supabase-js';
import { requireSaasTenant, SAAS_UUID } from '@/lib/saasAccess';
import { reconcileAndSettleCashfreeOrder } from '@/lib/cashfreeSettlement';

function getAdminClient() {
  return createSupabaseClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY,
    { auth: { persistSession: false, autoRefreshToken: false } }
  );
}

export async function POST(request) {
  try {
    let body = {};
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ success: false, error: 'Invalid JSON request body.' }, { status: 400 });
    }

    const orderId = String(body?.orderId || '').trim();
    const tenantId = String(body?.tenantId || '').trim();
    if (!orderId) {
      return NextResponse.json({ success: false, error: 'orderId is required.' }, { status: 400 });
    }
    if (!SAAS_UUID.test(tenantId)) {
      return NextResponse.json({ success: false, error: 'Valid workspace ID is required.' }, { status: 400 });
    }

    const admin = getAdminClient();
    const actor = await requireSaasTenant(admin, tenantId, { manage: true });

    const result = await reconcileAndSettleCashfreeOrder(admin, {
      merchantOrderId: orderId,
      tenantIdConstraint: actor.master ? null : tenantId,
    });

    return NextResponse.json(result, {
      status: result.success ? 200 : 409,
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch (err) {
    console.error('Cashfree verify error:', err);
    return NextResponse.json(
      { success: false, error: err?.message || 'Unable to verify Cashfree payment.' },
      { status: 400, headers: { 'Cache-Control': 'no-store' } }
    );
  }
}
