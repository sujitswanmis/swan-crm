import { NextResponse } from 'next/server';
import { createHash } from 'node:crypto';
import { createClient as createSupabaseClient } from '@supabase/supabase-js';
import { verifyCashfreeWebhookSignature } from '@/lib/cashfree';
import { reconcileAndSettleCashfreeOrder } from '@/lib/cashfreeSettlement';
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

const HANDLED_EVENTS = new Set([
  'PAYMENT_SUCCESS_WEBHOOK',
  'PAYMENT_FAILED_WEBHOOK',
  'PAYMENT_USER_DROPPED_WEBHOOK',
  'REFUND_STATUS_WEBHOOK',
]);

/**
 * Cashfree PG API 2026-01-01 Webhook Receiver.
 * Public route (middleware bypasses /api/*); secured strictly via HMAC-SHA256 raw-body verification.
 * Appends every verified delivery to saas_webhook_events for out-of-order & duplicate auditing.
 */
export async function POST(request) {
  try {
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
    const orderId = String(payload?.data?.order?.order_id || payload?.data?.refund?.order_id || payload?.order_id || '').trim();
    const eventKey = createHash('sha256').update(`${timestamp}:${eventType}:${rawBody}`).digest('hex');

    if (!orderId || eventType === 'WEBHOOK_TEST' || !HANDLED_EVENTS.has(eventType)) {
      return NextResponse.json(
        { success: true, ignored: true, eventType, version },
        { status: 200, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    const admin = getAdminClient();

    // Append-only webhook log (deduplicates exact retries cleanly when migration 83 is applied)
    try {
      const { error: logErr } = await admin.from('saas_webhook_events').insert({
        provider: 'CASHFREE',
        event_key: eventKey,
        event_type: eventType,
        merchant_order_id: orderId,
        webhook_timestamp: timestamp,
        signature_valid: true,
        processing_status: 'RECEIVED',
        raw_payload: payload,
      });
      if (logErr && logErr.code === '23505') {
        const {data:prior} = await admin.from('saas_webhook_events').select('processing_status').eq('event_key',eventKey).maybeSingle();
        if (['PROCESSED','IGNORED'].includes(prior?.processing_status)) return NextResponse.json(
          { success: true, duplicate: true, eventType, orderId },
          { status: 200, headers: { 'Cache-Control': 'no-store' } }
        );
      }
    } catch { /* non-blocking if migration 83 pending */ }

    if (eventType === 'REFUND_STATUS_WEBHOOK') {
      const refund = payload?.data?.refund || {};
      const refundId = String(refund?.refund_id || '').trim();
      const refundStatus = String(refund?.refund_status || 'PENDING').toUpperCase();
      if (!refundId) throw new Error('Missing gateway refund reference.');
      if (refundStatus==='SUCCESS') {
        if (String(refund.refund_currency || refund.order_currency || '').toUpperCase()!=='INR') throw new Error('Check refund currency.');
        const {error}=await admin.rpc('saas_record_refund',{p_checkout:null,p_order:orderId,p_ref:refundId,
          p_amount:Math.round(Number(refund.refund_amount)*100),p_actor:null,p_reason:'Verified Cashfree refund',p_gateway:refund});
        if (error) throw error;
      } else {
        const {error}=await admin.rpc('saas_update_refund_status',{p_order:orderId,p_ref:refundId,p_gateway:refund});
        if(error) throw error;
      }
      await admin
        .from('saas_webhook_events')
        .update({ processing_status: 'PROCESSED', processed_at: new Date().toISOString() })
        .eq('event_key', eventKey);
      return NextResponse.json({ success: true, eventType, orderId, refundId }, { status: 200 });
    }

    // Option B: Public self-service paid signup orders (`SPCSIGN_*`)
    if (orderId.startsWith('SPCSIGN_')) {
      const result = await settlePublicPaidSignupOrder(admin, orderId, { webhookPayload: payload });
      await admin
        .from('saas_webhook_events')
        .update({
          processing_status: !result.success ? 'FAILED' : result.alreadyActivated ? 'IGNORED' : 'PROCESSED',
          processing_note: result.status || result.error || null,
          processed_at: new Date().toISOString(),
        })
        .eq('event_key', eventKey);
      return NextResponse.json(
        {
          success: result.success,
          eventType,
          orderId,
          status: result.status,
          tenantCode: result.tenantCode || null,
          taxInvoiceNumber: result.taxInvoiceNumber || null,
        },
        { status: result.success ? 200 : 500, headers: { 'Cache-Control': 'no-store' } }
      );
    }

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
      await admin
        .from('saas_webhook_events')
        .update({ processing_status: 'IGNORED', processing_note: 'Order not found in SaaS ledger', processed_at: new Date().toISOString() })
        .eq('event_key', eventKey);
      return NextResponse.json(
        { success: true, ignored: true, reason: 'Order not found in SaaS ledger.' },
        { status: 200, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    const result = await reconcileAndSettleCashfreeOrder(admin, {
      merchantOrderId: orderId,
      webhookPayload: payload,
      webhookVerified: true,
    });

    await admin
      .from('saas_webhook_events')
      .update({
        processing_status: !result.success ? 'FAILED' : result.alreadySettled ? 'IGNORED' : 'PROCESSED',
        processing_note: result.status || result.error || null,
        processed_at: new Date().toISOString(),
      })
      .eq('event_key', eventKey);

    return NextResponse.json(
      {
        success: result.success,
        eventType,
        orderId,
        status: result.status,
        paidInvoiceNumber: result.paidInvoiceNumber || null,
      },
      { status: result.success ? 200 : 503, headers: { 'Cache-Control': 'no-store' } }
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
