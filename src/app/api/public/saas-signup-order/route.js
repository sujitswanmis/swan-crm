import { NextResponse } from 'next/server';
import { createHash, randomBytes } from 'node:crypto';
import { createClient as createSupabaseClient } from '@supabase/supabase-js';
import { checkRateLimit } from '@/lib/serverAuthGuard';
import { tenantCatalog } from '@/lib/saasTenantCenter';
import { applyPromotion, buildServerCheckoutQuote } from '@/lib/saasCheckout';
import { evaluateCouponEligibility } from '@/lib/saasCoupons';
import {
  createCashfreeOrder,
  deterministicUuid,
  getCashfreeConfigStatus,
  isValidIndianMobile,
  resolvePublicOrigin,
  sanitizeIndianPhone,
} from '@/lib/cashfree';
import {
  encryptPublicSignupPassword,
  isSellerTaxConfigReady,
  verifyPublicSignupToken,
} from '@/lib/saasPublicPaidSignup';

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
 * Public Paid Signup Order Endpoint (Option B: Pay -> Auto-Activate).
 * Strictly server-authoritative: verifies email OTP token, rejects existing accounts,
 * computes exact integer-paise quote from published catalog, reserves optional coupon,
 * and opens a hosted Cashfree order without trusting client amounts.
 */
export async function POST(request) {
  try {
    const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || request.headers.get('x-real-ip')?.trim() || 'unknown';
    const rate = checkRateLimit(`saas_paid_signup:${ip}`, { maxRequests: 8, windowMs: 15 * 60_000 });
    if (!rate.allowed) {
      return NextResponse.json({ success: false, error: 'Too many checkout attempts. Please wait a few minutes.' }, { status: 429 });
    }

    const config = getCashfreeConfigStatus();
    if (!config.configured) {
      return NextResponse.json({
        success: false,
        code: 'CASHFREE_NOT_CONFIGURED',
        error: 'Cashfree Payment Gateway keys are not configured on the server yet.',
      }, { status: 503 });
    }

    let body = {};
    try { body = await request.json(); } catch { return NextResponse.json({ success: false, error: 'Invalid JSON body.' }, { status: 400 }); }

    const company = String(body?.companyName || '').trim().slice(0, 140);
    const adminName = String(body?.adminName || '').trim().slice(0, 120);
    const email = String(body?.adminEmail || '').trim().toLowerCase().slice(0, 160);
    const cleanRegionType = String(body?.regionType || 'NATIONAL').trim().toUpperCase() === 'INTERNATIONAL' ? 'INTERNATIONAL' : 'NATIONAL';
    const cleanCountry = cleanRegionType === 'NATIONAL' ? 'India' : String(body?.country || '').trim().slice(0, 80);
    const rawMobile = String(body?.adminMobile || '').trim();
    const intlDigits = rawMobile.replace(/\D/g, '');
    const mobile = cleanRegionType === 'NATIONAL'
      ? sanitizeIndianPhone(rawMobile)
      : (intlDigits ? (rawMobile.startsWith('+') ? `+${intlDigits}` : intlDigits) : '');
    const password = String(body?.password || '');
    const gstin = String(body?.gstin || '').trim().toUpperCase().slice(0, cleanRegionType === 'NATIONAL' ? 15 : 24);
    const state = String(body?.state || '').trim().slice(0, 80);
    const billingAddress = [body?.billingAddress, body?.district, body?.pincode, cleanRegionType === 'INTERNATIONAL' ? cleanCountry : ''].filter(Boolean).join(', ').slice(0, 300);
    const couponCode = String(body?.couponCode || '').trim().toUpperCase().slice(0, 40);
    const referralCode = String(body?.referralCode || '').trim().toUpperCase().slice(0, 40);
    const analyticsConsent = body?.analyticsConsent === true;

    if (company.length < 2 || adminName.length < 2 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return NextResponse.json({ success: false, error: 'Enter valid company name, admin name and official email.' }, { status: 400 });
    }
    if (cleanRegionType === 'INTERNATIONAL' && cleanCountry.length < 2) {
      return NextResponse.json({ success: false, error: 'Enter or select your Country.' }, { status: 400 });
    }
    if (cleanRegionType === 'NATIONAL') {
      if (!isValidIndianMobile(mobile)) {
        return NextResponse.json({ success: false, error: 'Enter a valid 10-digit Indian mobile number.' }, { status: 400 });
      }
    } else if (intlDigits.length < 7 || intlDigits.length > 15) {
      return NextResponse.json({ success: false, error: 'Enter a valid international phone number (7-15 digits).' }, { status: 400 });
    }
    if (password.length < 8) {
      return NextResponse.json({ success: false, error: 'Password must be at least 8 characters.' }, { status: 400 });
    }
    if (body?.termsAccepted !== true) {
      return NextResponse.json({ success: false, error: 'Accept Terms of Service and Privacy Policy to continue.' }, { status: 400 });
    }

    const verified = verifyPublicSignupToken(body?.emailVerifiedToken, 'signup_email_verified');
    if (!verified || verified.email !== email) {
      return NextResponse.json({ success: false, error: 'Please verify your official email with OTP first.' }, { status: 401 });
    }

    const admin = getAdminClient();
    const emailPattern = email.replace(/[\\%_]/g, ch => `\\${ch}`);
    const emailFilter = JSON.stringify(emailPattern);
    const [{ data: existingTenant }, { data: existingRole }] = await Promise.all([
      admin.from('tenants').select('id').ilike('primary_contact_email', email).limit(1).maybeSingle(),
      admin.from('user_roles').select('user_id').or(`email.ilike.${emailFilter},emp_official_mail_id.ilike.${emailFilter}`).limit(1).maybeSingle(),
    ]);
    if (existingTenant || existingRole) {
      return NextResponse.json({ success: false, error: 'This email is already registered with an existing workspace. Please sign in instead.' }, { status: 409 });
    }

    const [{ data: pubRow, error: pubErr }, { data: taxConfig, error: taxErr }] = await Promise.all([
      admin.from('saas_plan_versions')
        .select('revision,catalog')
        .eq('operation', 'publish')
        .lte('effective_at', new Date().toISOString())
        .order('revision', { ascending: false })
        .limit(1)
        .maybeSingle(),
      admin.from('saas_tax_config').select('*').eq('id', 'DEFAULT').single(),
    ]);
    if (pubErr) throw pubErr;
    if (taxErr) throw taxErr;
    if (!pubRow?.catalog || !pubRow?.revision) {
      return NextResponse.json({ success: false, error: 'No published pricing catalog is live yet. Please ask Master Admin to publish plans first.' }, { status: 503 });
    }
    if (!isSellerTaxConfigReady(taxConfig)) {
      return NextResponse.json({ success: false, error: 'Seller GST settings are incomplete. Please complete GST configuration before online checkout.' }, { status: 503 });
    }

    const catalog = tenantCatalog(pubRow.catalog);
    const selection = {
      planId: String(body?.planId || 'growth_plus').trim().toLowerCase(),
      users: Math.max(1, Math.min(10000, Math.floor(Number(body?.users) || 1))),
      branches: Math.max(1, Math.min(1000, Math.floor(Number(body?.branches) || 1))),
      months: [1, 3, 6, 12].includes(Number(body?.months)) ? Number(body.months) : 12,
      quantities: body?.quantities && typeof body.quantities === 'object' && !Array.isArray(body.quantities) ? body.quantities : {},
      newAccounts: Math.max(0, Math.min(100, Math.floor(Number(body?.newAccounts) || 0))),
      timing: 'renewal',
    };
    const buyer = {
      company_name: company,
      email,
      phone: mobile,
      gstin: cleanRegionType === 'NATIONAL' ? gstin : '',
      tax_id: cleanRegionType === 'INTERNATIONAL' ? gstin : '',
      regionType: cleanRegionType,
      country: cleanCountry,
      state,
      address: billingAddress,
    };
    const quote = buildServerCheckoutQuote({
      catalog,
      catalogRevision: pubRow.revision,
      selection,
      taxConfig,
      buyer,
    });

    let reservationKey = null;
    let appliedDiscountPaise = 0;
    if (couponCode) {
      const { data: couponRow } = await admin.from('saas_coupons').select('*').eq('code', couponCode).maybeSingle();
      if (!couponRow) {
        return NextResponse.json({ success: false, error: 'Coupon code not found.' }, { status: 400 });
      }
      const offer = evaluateCouponEligibility({
        coupon: couponRow,
        selection: quote.selection,
        recurringAfterCyclePaise: quote.breakdown.recurringPaise,
        setupPaise: quote.breakdown.setupPaise,
        usagePaise: quote.breakdown.usagePaise,
        isNewCustomer: true,
      });
      if (!offer.valid) {
        return NextResponse.json({ success: false, error: offer.reason || 'Coupon is not eligible for this order.' }, { status: 400 });
      }
      applyPromotion(quote, offer, couponRow, buyer, taxConfig, catalog);
      appliedDiscountPaise = Number(offer.discountPaise || 0);
    }

    if (!Number.isSafeInteger(quote.breakdown.totalPaise) || quote.breakdown.totalPaise < 100) {
      return NextResponse.json({ success: false, error: 'Online Cashfree checkout requires a payable amount of at least ₹1.00.' }, { status: 400 });
    }

    const merchantOrderId = `SPCSIGN_${randomBytes(10).toString('hex').toUpperCase()}`;
    const emailHash = createHash('sha256').update(email).digest('hex');

    if (couponCode) {
      reservationKey = `PUB_CPN:${merchantOrderId}:${couponCode}`;
      const { error: resErr } = await admin.rpc('saas_reserve_coupon', {
        p_coupon_code: couponCode,
        p_tenant_id: null,
        p_checkout_id: null,
        p_reservation_key: reservationKey,
        p_discount_paise: appliedDiscountPaise,
        p_actor_id: null,
        p_ttl_minutes: 30,
      });
      if (resErr) {
        return NextResponse.json({ success: false, error: resErr.message || 'Coupon could not be reserved.' }, { status: 409 });
      }
    }

    const { error: insErr } = await admin.from('saas_public_signup_orders').insert({
      merchant_order_id: merchantOrderId,
      environment: config.env,
      status: 'ORDER_CREATED',
      email,
      email_hash: emailHash,
      company_name: company,
      admin_name: adminName,
      admin_mobile: mobile,
      gstin: gstin || null,
      state,
      billing_address: billingAddress,
      encrypted_password: encryptPublicSignupPassword(password),
      catalog_revision: pubRow.revision,
      selection_json: quote.selection,
      breakdown_json: quote.breakdown,
      workspace_payload_json: quote.workspacePayload,
      buyer_snapshot: buyer,
      line_items_json: quote.breakdown.lines,
      total_paise: quote.breakdown.totalPaise,
      currency: 'INR',
      coupon_code: couponCode || null,
      coupon_reservation_key: reservationKey,
      coupon_discount_paise: appliedDiscountPaise,
      referral_code: referralCode || null,
      analytics_consent: analyticsConsent,
      expires_at: quote.expiresAt,
    });
    if (insErr) {
      if (reservationKey) {
        await admin.rpc('saas_finalize_coupon_redemption', { p_reservation_key: reservationKey, p_action: 'RELEASED', p_reason: 'Signup order insert failed' }).catch(() => {});
      }
      if (['42P01', 'PGRST205'].includes(insErr.code)) {
        return NextResponse.json({ success: false, error: 'Public paid signup table (migration 90) is pending in Supabase.' }, { status: 503 });
      }
      throw insErr;
    }

    const origin = resolvePublicOrigin(request);
    const cfRes = await createCashfreeOrder({
      orderId: merchantOrderId,
      idempotencyKey: deterministicUuid(`CF_PUB_SIGNUP:${merchantOrderId}`),
      expiresAt: quote.expiresAt,
      orderAmount: quote.breakdown.totalPaise / 100,
      currency: 'INR',
      customer: { id: emailHash.slice(0, 32), name: adminName, email, phone: cleanRegionType === 'NATIONAL' ? mobile : intlDigits.slice(-15) },
      returnUrl: `${origin}/workspace-signup?signup_order_id={order_id}&intent=buy`,
      notifyUrl: origin.startsWith('https://') ? `${origin}/api/payments/cashfree/webhook` : '',
      orderNote: `SPC Workspace ${selection.planId} (${selection.users}u, ${selection.months}m)`,
    });

    await admin.from('saas_public_signup_orders').update({
      cf_order_id: cfRes.data.cf_order_id ? String(cfRes.data.cf_order_id) : null,
      payment_session_id: cfRes.data.payment_session_id,
      status: 'PAYMENT_PENDING',
      updated_at: new Date().toISOString(),
    }).eq('merchant_order_id', merchantOrderId);

    return NextResponse.json({
      success: true,
      orderId: merchantOrderId,
      paymentSessionId: cfRes.data.payment_session_id,
      checkoutMode: cfRes.checkoutMode,
      env: cfRes.env,
      totalPaise: quote.breakdown.totalPaise,
      breakdown: quote.breakdown,
    }, { status: 201, headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return NextResponse.json(
      { success: false, error: err?.message || 'Unable to start paid workspace checkout.' },
      { status: 400, headers: { 'Cache-Control': 'no-store' } }
    );
  }
}
