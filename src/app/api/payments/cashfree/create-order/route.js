import { NextResponse } from 'next/server';
import { createClient as createSupabaseClient } from '@supabase/supabase-js';
import { requireSaasTenant, SAAS_UUID } from '@/lib/saasAccess';
import { canOpenBilling } from '@/lib/saasTenantCenter';
import { saasInvoiceTotals } from '@/lib/saasBilling';
import { requestOwnRenewalProforma } from '@/app/actions/saasSubscription';
import {
  createCashfreeOrder,
  deterministicUuid,
  fetchCashfreeOrder,
  formatCashfreeOrderId,
  getCashfreeConfigStatus,
  isValidIndianMobile,
  resolvePublicOrigin,
  sanitizeIndianPhone,
} from '@/lib/cashfree';

const ALLOWED_OPS = ['RENEWAL_PROFORMA', 'ADDON_PROFORMA', 'MODULE_PROFORMA'];

function getAdminClient() {
  return createSupabaseClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY,
    { auth: { persistSession: false, autoRefreshToken: false } }
  );
}

export async function POST(request) {
  try {
    const config = getCashfreeConfigStatus();
    if (!config.configured) {
      return NextResponse.json(
        {
          success: false,
          code: 'CASHFREE_NOT_CONFIGURED',
          error: 'Cashfree Payment Gateway keys (CASHFREE_APP_ID / CASHFREE_SECRET_KEY) are not configured on the server yet.',
        },
        { status: 503, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    let body = {};
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ success: false, error: 'Invalid JSON request body.' }, { status: 400 });
    }

    const admin = getAdminClient();
    const rawTenantId = String(body?.tenantId || '').trim();
    if (!SAAS_UUID.test(rawTenantId)) {
      return NextResponse.json({ success: false, error: 'Valid workspace ID is required.' }, { status: 400 });
    }

    const actor = await requireSaasTenant(admin, rawTenantId, { manage: true });

    // M3 Checkout path (integer paise, server-computed, revision-locked, quote expiry enforced)
    const rawCheckoutId = String(body?.checkoutId || '').trim();
    if (rawCheckoutId) {
      if (!actor.master && (actor.role.is_approved !== true || !canOpenBilling(actor.role.role,actor.role.module_access))) {
        return NextResponse.json({success:false,error:'Billing access required.'},{status:403});
      }
      if (!SAAS_UUID.test(rawCheckoutId)) {
        return NextResponse.json({ success: false, error: 'Valid checkoutId is required.' }, { status: 400 });
      }
      const [{ data: checkout, error: chkErr }, { data: tenantRow }, { data: roleRow }] = await Promise.all([
        admin.from('saas_checkouts').select('*').eq('id', rawCheckoutId).eq('tenant_id', rawTenantId).maybeSingle(),
        admin.from('tenants').select('id,name,tenant_code,primary_contact_email,primary_contact_mobile,phone').eq('id', rawTenantId).maybeSingle(),
        admin.from('user_roles').select('emp_name,email,emp_official_mail_id,emp_mobile').eq('user_id', actor.user.id).maybeSingle(),
      ]);
      if (chkErr) throw chkErr;
      if (!checkout) {
        return NextResponse.json({ success: false, error: 'Checkout quote not found.' }, { status: 404 });
      }
      if (!['QUOTED', 'PAYMENT_PENDING'].includes(checkout.status)) {
        return NextResponse.json({ success: false, error: `Checkout is ${checkout.status} and cannot initiate payment.` }, { status: 409 });
      }
      if (Date.parse(checkout.expires_at) <= Date.now()) {
        await admin.from('saas_checkouts').update({ status: 'EXPIRED', updated_at: new Date().toISOString() }).eq('id', checkout.id).eq('status','QUOTED');
        return NextResponse.json({ success: false, code: 'QUOTE_EXPIRED', error: 'This quotation has expired. Please generate a fresh quote.' }, { status: 409 });
      }
      const totalPaise = Number(checkout.total_paise || 0);
      if (!Number.isSafeInteger(totalPaise) || totalPaise < 100) {
        return NextResponse.json({ success: false, error: 'Payable amount must be at least ₹1.00 for Cashfree checkout.' }, { status: 400 });
      }
      const phoneCandidates = [body?.customerPhone, tenantRow?.phone, tenantRow?.primary_contact_mobile, roleRow?.emp_mobile];
      let resolvedPhone = '';
      for (const candidate of phoneCandidates) {
        const cleaned = sanitizeIndianPhone(candidate);
        if (isValidIndianMobile(cleaned)) { resolvedPhone = cleaned; break; }
      }
      if (!resolvedPhone) {
        return NextResponse.json({ success: false, code: 'PHONE_REQUIRED', error: 'Please enter a valid 10-digit mobile number to open Cashfree checkout.' }, { status: 400 });
      }
      const customerEmail = String(actor.user.email || roleRow?.emp_official_mail_id || roleRow?.email || tenantRow?.primary_contact_email || 'billing@supujacreations.com').trim();
      const customerName = String(roleRow?.emp_name || tenantRow?.name || 'Workspace Admin').trim();
      const totalRupees = totalPaise / 100;
      const origin = resolvePublicOrigin(request);
      const { error: claimErr } = await admin.rpc('saas_claim_gateway_checkout', {p_id:checkout.id,p_tenant:rawTenantId});
      if (claimErr) return NextResponse.json({success:false,error:claimErr.message},{status:409});
      const { data: priorRowsRaw, error: lookupError } = await admin.from('payment_gateway_orders')
        .select('id,merchant_order_id,status,environment,cf_order_id,payment_session_id,created_at')
        .eq('tenant_id', rawTenantId)
        .eq('checkout_id', checkout.id)
        .order('created_at', { ascending: false });
      if (lookupError) throw lookupError;
      const priorRows = Array.isArray(priorRowsRaw) ? priorRowsRaw : [];
      if (priorRows.some(r => ['PAID', 'NEEDS_MANUAL_REVIEW'].includes(r.status))) {
        return NextResponse.json({ success: false, error: 'Check the existing payment before retrying.' }, { status: 409 });
      }
      const latest = priorRows[0] || null;
      if (latest && ['CREATED', 'PENDING'].includes(latest.status)) {
        if (latest.environment !== config.env) {
          return NextResponse.json({ success: false, error: 'Check the existing payment before retrying.' }, { status: 409 });
        }
        let cfLiveStatus = '';
        try {
          const live = await fetchCashfreeOrder(latest.merchant_order_id);
          cfLiveStatus = String(live?.order_status || '').toUpperCase();
        } catch {
          cfLiveStatus = '';
        }
        if (cfLiveStatus === 'PAID') {
          return NextResponse.json({ success: false, error: 'Payment was already received on this order. Please click Verify Payment.' }, { status: 409 });
        }
        if (cfLiveStatus === 'EXPIRED' || cfLiveStatus === 'TERMINATED') {
          await admin.from('payment_gateway_orders')
            .update({ status: 'EXPIRED', updated_at: new Date().toISOString() })
            .eq('id', latest.id)
            .in('status', ['CREATED', 'PENDING']);
        } else if (latest.payment_session_id) {
          return NextResponse.json({
            success: true,
            reused: true,
            checkoutId: checkout.id,
            orderId: latest.merchant_order_id,
            cfOrderId: latest.cf_order_id,
            paymentSessionId: latest.payment_session_id,
            checkoutMode: config.checkoutMode,
            env: config.env,
            amount: totalRupees,
            amountPaise: totalPaise,
            purpose: checkout.purchase_kind,
          }, { headers: { 'Cache-Control': 'no-store' } });
        }
      }
      if (priorRows.length >= 5) {
        return NextResponse.json({ success: false, error: 'Maximum payment retry attempts reached for this quotation. Please generate a fresh checkout quote.' }, { status: 429 });
      }
      const attemptNumber = priorRows.length + 1;
      const baseOrderId = 'SPC_' + checkout.id.replace(/-/g, '');
      const merchantOrderId = attemptNumber === 1 ? baseOrderId : `${baseOrderId}_R${attemptNumber}`;
      const idempotencyRequestId = deterministicUuid(`CF_M3:${rawTenantId}:${checkout.id}:${merchantOrderId}`);
      const returnUrl = `${origin}/settings/subscription_billing?cf_order_id={order_id}&checkout_id=${checkout.id}`;
      const notifyUrl = origin.startsWith('https://') ? `${origin}/api/payments/cashfree/webhook` : '';

      const cfRes = await createCashfreeOrder({
        orderId: merchantOrderId,
        idempotencyKey: idempotencyRequestId,
        expiresAt: checkout.expires_at,
        orderAmount: totalRupees,
        currency: 'INR',
        customer: {
          id: `${tenantRow?.tenant_code || 'TNT'}_${actor.user.id.slice(0, 8)}`,
          name: customerName,
          email: customerEmail,
          phone: resolvedPhone,
        },
        returnUrl,
        notifyUrl,
        orderNote: `SPC SaaS ${checkout.purchase_kind} - ${checkout.id.slice(0, 8)}`,
        orderTags: {
          tenant_code: String(tenantRow?.tenant_code || '').slice(0, 32),
          checkout_id: checkout.id.slice(0, 36),
          purpose: String(checkout.purchase_kind).slice(0, 32),
        },
      });

      const { error: insErr } = await admin.from('payment_gateway_orders').insert({
        tenant_id: rawTenantId,
        checkout_id: checkout.id,
        provider: 'CASHFREE',
        environment: cfRes.env,
        purpose: checkout.purchase_kind,
        merchant_order_id: merchantOrderId,
        cf_order_id: cfRes.data?.cf_order_id ? String(cfRes.data.cf_order_id) : null,
        payment_session_id: cfRes.data.payment_session_id,
        source_invoice_number: `CHK_${checkout.id.slice(0, 12)}`,
        idempotency_request_id: idempotencyRequestId,
        amount: totalRupees,
        amount_paise: totalPaise,
        currency: 'INR',
        status: 'CREATED',
        customer_name: customerName,
        customer_email: customerEmail,
        customer_phone: resolvedPhone,
        raw_order_payload: cfRes.data,
        created_by: actor.user.id,
      });
      if (insErr) throw insErr;

      return NextResponse.json({
        success: true,
        reused: false,
        checkoutId: checkout.id,
        orderId: merchantOrderId,
        cfOrderId: cfRes.data?.cf_order_id ? String(cfRes.data.cf_order_id) : null,
        paymentSessionId: cfRes.data.payment_session_id,
        checkoutMode: cfRes.checkoutMode,
        env: cfRes.env,
        amount: totalRupees,
        amountPaise: totalPaise,
        purpose: checkout.purchase_kind,
      }, { headers: { 'Cache-Control': 'no-store' } });
    }

    let sourceInvoiceNumber = String(body?.invoiceNumber || '').trim();
    const purposeInput = String(body?.purpose || '').trim().toUpperCase();
    const overrideMonths = body?.overrideMonths ? Number(body.overrideMonths) : null;

    if (!sourceInvoiceNumber && purposeInput === 'RENEWAL') {
      const renewalRes = await requestOwnRenewalProforma(rawTenantId, overrideMonths);
      if (!renewalRes?.success || !renewalRes?.invoiceNumber) {
        return NextResponse.json(
          { success: false, error: renewalRes?.error || 'Could not prepare a renewal proforma invoice.' },
          { status: 400 }
        );
      }
      sourceInvoiceNumber = renewalRes.invoiceNumber;
    }

    if (!sourceInvoiceNumber) {
      return NextResponse.json({ success: false, error: 'Proforma invoice number is required.' }, { status: 400 });
    }

    const [{ data: source, error: srcErr }, { data: tenantRow }, { data: subRow }, { data: roleRow }] = await Promise.all([
      admin
        .from('saas_billing_events')
        .select('id,tenant_id,operation,invoice_number,request_payload,invoice')
        .eq('tenant_id', rawTenantId)
        .eq('invoice_number', sourceInvoiceNumber)
        .maybeSingle(),
      admin
        .from('tenants')
        .select('id,name,tenant_code,primary_contact_email,primary_contact_mobile,phone')
        .eq('id', rawTenantId)
        .maybeSingle(),
      admin
        .from('tenant_subscriptions')
        .select('id,user_seat_limit,status,valid_until')
        .eq('tenant_id', rawTenantId)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle(),
      admin
        .from('user_roles')
        .select('emp_name,email,emp_official_mail_id,emp_mobile')
        .eq('user_id', actor.user.id)
        .maybeSingle(),
    ]);

    if (srcErr) throw srcErr;
    if (!source || !ALLOWED_OPS.includes(source.operation)) {
      return NextResponse.json({ success: false, error: 'This invoice cannot be paid online.' }, { status: 404 });
    }
    if (String(source.invoice?.status || '').toUpperCase() !== 'PENDING') {
      return NextResponse.json(
        { success: false, error: 'This proforma invoice has already been settled or cancelled.' },
        { status: 409 }
      );
    }

    // Prevent paying on a stale seat-expansion proforma (migration 54 RPC guard)
    if (
      source.operation === 'ADDON_PROFORMA' &&
      source.request_payload?.current_seats != null &&
      Number(subRow?.user_seat_limit) !== Number(source.request_payload.current_seats)
    ) {
      return NextResponse.json(
        {
          success: false,
          code: 'STALE_PROFORMA',
          error: 'Your workspace seat limit changed after this proforma was created. Please cancel it and generate a fresh seat expansion request.',
        },
        { status: 409 }
      );
    }

    // Server-authoritative payable amount (never trust client amount)
    const baseAmt = Number(source.request_payload?.amount ?? source.invoice?.amount ?? 0);
    const gstType = source.request_payload?.gst_type || source.invoice?.gst_type || 'IGST';
    const totals = saasInvoiceTotals(baseAmt, gstType, source.invoice);
    const totalPayable = Math.round(Number(totals.total_payable || 0) * 100) / 100;

    if (!Number.isFinite(totalPayable) || totalPayable < 1) {
      return NextResponse.json(
        { success: false, error: 'Payable amount must be at least ₹1.00 for Cashfree online payment.' },
        { status: 400 }
      );
    }

    // Resolve & validate mandatory Indian 10-digit phone for Cashfree 2025-01-01 API
    const phoneCandidates = [
      body?.customerPhone,
      tenantRow?.phone,
      tenantRow?.primary_contact_mobile,
      roleRow?.emp_mobile,
    ];
    let resolvedPhone = '';
    for (const candidate of phoneCandidates) {
      const cleaned = sanitizeIndianPhone(candidate);
      if (isValidIndianMobile(cleaned)) {
        resolvedPhone = cleaned;
        break;
      }
    }
    if (!resolvedPhone) {
      return NextResponse.json(
        {
          success: false,
          code: 'PHONE_REQUIRED',
          error: 'Please enter a valid 10-digit mobile number to open Cashfree checkout.',
        },
        { status: 400 }
      );
    }

    const customerEmail = String(
      actor.user.email ||
      roleRow?.emp_official_mail_id ||
      roleRow?.email ||
      tenantRow?.primary_contact_email ||
      'billing@supujacreations.com'
    ).trim();
    const customerName = String(
      roleRow?.emp_name ||
      tenantRow?.name ||
      'Workspace Admin'
    ).trim();

    // Check for an active reusable Cashfree order created in the last 20 minutes
    const { data: existingOrders, error: existingErr } = await admin
      .from('payment_gateway_orders')
      .select('id,merchant_order_id,cf_order_id,payment_session_id,amount,status,environment,created_at')
      .eq('tenant_id', rawTenantId)
      .eq('source_invoice_number', sourceInvoiceNumber)
      .eq('environment', config.env)
      .in('status', ['CREATED', 'PENDING'])
      .order('created_at', { ascending: false })
      .limit(5);

    if (existingErr && ['42P01', 'PGRST205'].includes(existingErr.code)) {
      return NextResponse.json(
        { success: false, error: 'Database migration 76 (payment_gateway_orders) must be applied in Supabase first.' },
        { status: 503 }
      );
    }

    const twentyMinAgo = Date.now() - 20 * 60 * 1000;
    const reusable = (existingOrders || []).find(
      o =>
        o.payment_session_id &&
        Math.abs(Number(o.amount) - totalPayable) < 0.01 &&
        new Date(o.created_at).getTime() > twentyMinAgo
    );

    if (reusable) {
      return NextResponse.json(
        {
          success: true,
          reused: true,
          orderId: reusable.merchant_order_id,
          cfOrderId: reusable.cf_order_id,
          paymentSessionId: reusable.payment_session_id,
          checkoutMode: config.checkoutMode,
          env: config.env,
          amount: totalPayable,
          invoiceNumber: sourceInvoiceNumber,
          purpose: source.operation,
        },
        { headers: { 'Cache-Control': 'no-store' } }
      );
    }

    // Mark stale older CREATED/PENDING attempts superseded so ledger stays clean
    const staleIds = (existingOrders || []).map(o => o.id).filter(Boolean);
    if (staleIds.length > 0) {
      await admin
        .from('payment_gateway_orders')
        .update({ status: 'SUPERSEDED', updated_at: new Date().toISOString() })
        .in('id', staleIds);
    }

    const origin = resolvePublicOrigin(request);
    const merchantOrderId = formatCashfreeOrderId(sourceInvoiceNumber);
    const idempotencyRequestId = deterministicUuid(`CF_SETTLE:${rawTenantId}:${sourceInvoiceNumber}:${merchantOrderId}`);
    const returnUrl = `${origin}/settings/subscription_billing?cf_order_id={order_id}`;
    const notifyUrl = origin.startsWith('https://') ? `${origin}/api/payments/cashfree/webhook` : '';

    const cfRes = await createCashfreeOrder({
      orderId: merchantOrderId,
      orderAmount: totalPayable,
      currency: 'INR',
      customer: {
        id: `${tenantRow?.tenant_code || 'TNT'}_${actor.user.id.slice(0, 8)}`,
        name: customerName,
        email: customerEmail,
        phone: resolvedPhone,
      },
      returnUrl,
      notifyUrl,
      orderNote: `SPC SaaS ${source.operation} - ${sourceInvoiceNumber}`,
      orderTags: {
        tenant_code: String(tenantRow?.tenant_code || '').slice(0, 32),
        proforma_ref: String(sourceInvoiceNumber).slice(0, 64),
        purpose: String(source.operation).slice(0, 32),
      },
    });

    const { error: insErr } = await admin.from('payment_gateway_orders').insert({
      tenant_id: rawTenantId,
      provider: 'CASHFREE',
      environment: cfRes.env,
      purpose: source.operation,
      merchant_order_id: merchantOrderId,
      cf_order_id: cfRes.data?.cf_order_id ? String(cfRes.data.cf_order_id) : null,
      payment_session_id: cfRes.data.payment_session_id,
      source_invoice_number: sourceInvoiceNumber,
      idempotency_request_id: idempotencyRequestId,
      amount: totalPayable,
      currency: 'INR',
      status: 'CREATED',
      customer_name: customerName,
      customer_email: customerEmail,
      customer_phone: resolvedPhone,
      raw_order_payload: cfRes.data,
      created_by: actor.user.id,
    });

    if (insErr) throw insErr;

    return NextResponse.json(
      {
        success: true,
        reused: false,
        orderId: merchantOrderId,
        cfOrderId: cfRes.data?.cf_order_id ? String(cfRes.data.cf_order_id) : null,
        paymentSessionId: cfRes.data.payment_session_id,
        checkoutMode: cfRes.checkoutMode,
        env: cfRes.env,
        amount: totalPayable,
        invoiceNumber: sourceInvoiceNumber,
        purpose: source.operation,
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    console.error('Cashfree create-order error:', err);
    return NextResponse.json(
      { success: false, error: err?.message || 'Could not initiate Cashfree payment.' },
      { status: 500, headers: { 'Cache-Control': 'no-store' } }
    );
  }
}
