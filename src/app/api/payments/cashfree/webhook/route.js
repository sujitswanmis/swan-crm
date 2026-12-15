import { NextResponse } from 'next/server';
import { createClient as createSupabaseClient } from '@supabase/supabase-js';
import { verifyCashfreeWebhookSignature } from '@/lib/cashfree';
import { reconcileAndSettleCashfreeOrder } from '@/lib/cashfreeSettlement';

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
 * Cashfree PG API 2025-01-01 Webhook Receiver.
 * Public route (middleware bypasses /api/*); secured strictly via HMAC-SHA256 raw-body verification.
 */
export async function POST(request) {
  try {
    // 1. Read EXACT raw body text before any JSON parsing (preserves decimal formatting like 1.00).
    const rawBody = await request.text();
    const timestamp = request.headers.get('x-webhook-timestamp') || '';
    const signature = request.headers.get('x-webhook-signature') || '';
    const version = request.headers.get('x-webhook-version') || '';

    const sigCheck = verifyCashfreeWebhookSignature({ rawBody, timestamp, signature });
    if (!sigCheck.valid) {
      return NextResponse.json(
        { success: false, error: sigCheck.reason || 'Invalid webhook signature.' },
        { status: 401, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    let payload = {};
    try {
      payload = JSON.parse(rawBody);
    } catch {
      return NextResponse.json({ success: false, error: 'Invalid webhook JSON.' }, { status: 400 });
    }

    const eventType = String(payload?.type || '').toUpperCase();
    const orderId = String(payload?.data?.order?.order_id || payload?.order_id || '').trim();

    // Cashfree Dashboard "Test Webhook" sends dummy payloads without a local order record.
    if (!orderId || eventType === 'WEBHOOK_TEST' || !['PAYMENT_SUCCESS_WEBHOOK', 'PAYMENT_FAILED_WEBHOOK', 'PAYMENT_USER_DROPPED_WEBHOOK'].includes(eventType)) {
      return NextResponse.json(
        { success: true, ignored: true, eventType, version },
        { status: 200, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    const admin = getAdminClient();

    // Confirm order belongs to our SaaS gateway ledger; ignore unrelated test pings cleanly.
    const { data: existing, error: findErr } = await admin
      .from('payment_gateway_orders')
      .select('id,merchant_order_id')
      .eq('merchant_order_id', orderId)
      .maybeSingle();

    if (findErr) {
      console.error('Cashfree webhook lookup error:', findErr.message);
      return NextResponse.json({ success: false, error: 'Temporary lookup error.' }, { status: 500 });
    }

    if (!existing) {
      return NextResponse.json(
        { success: true, ignored: true, reason: 'Order not found in SaaS ledger (test or external order).' },
        { status: 200, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    // Reconcile live with Cashfree API & settle idempotently
    const result = await reconcileAndSettleCashfreeOrder(admin, {
      merchantOrderId: orderId,
      webhookPayload: payload,
      webhookVerified: true,
    });

    // Return 200 even on NEEDS_MANUAL_REVIEW so Cashfree stops endlessly retrying an already-logged payment.
    return NextResponse.json(
      {
        success: true,
        eventType,
        orderId,
        status: result.status,
        paidInvoiceNumber: result.paidInvoiceNumber || null,
      },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    console.error('Cashfree webhook handler error:', err);
    return NextResponse.json(
      { success: false, error: err?.message || 'Webhook processing error.' },
      { status: 500, headers: { 'Cache-Control': 'no-store' } }
    );
  }
}

export async function GET() {
  return NextResponse.json(
    {
      ok: true,
      service: 'Cashfree SaaS PG Webhook',
      apiVersion: '2026-01-01',
    },
    { status: 200, headers: { 'Cache-Control': 'no-store' } }
  );
}
