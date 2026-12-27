import 'server-only';
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import {
  deterministicUuid,
  fetchCashfreeOrder,
  fetchCashfreePayments,
  mapCashfreePaymentMode,
} from '@/lib/cashfree';
import { cycleCodes } from '@/lib/saasCommercial';
import { addMonthsIST } from '@/lib/saasMoney';
import { sendAdminAccountEmailOtp } from '@/lib/adminEmailOtpInternal';

function getSignupCipherKey(slot = 'int') {
  if (slot === 'int') {
    const rawHex = String(process.env.INTEGRATIONS_ENCRYPTION_KEY || '').trim();
    if (/^[a-f0-9]{64}$/i.test(rawHex)) {
      return Buffer.from(rawHex, 'hex');
    }
    return null;
  }
  const srv = String(process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (!srv) throw new Error('Server encryption configuration missing.');
  return createHash('sha256').update(`spc-signup:${srv}`).digest();
}

export function encryptPublicSignupPassword(plainPassword) {
  const intKey = getSignupCipherKey('int');
  const slot = intKey ? 'int' : 'srv';
  const key = intKey || getSignupCipherKey('srv');
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(String(plainPassword), 'utf8'), cipher.final()]);
  return `v1:${slot}:${[iv, cipher.getAuthTag(), encrypted].map(b => b.toString('base64url')).join('.')}`;
}

export function decryptPublicSignupPassword(payload) {
  const parts = String(payload || '').split(':');
  if (parts.length !== 3 || parts[0] !== 'v1') {
    throw new Error('Stored signup credential format is invalid.');
  }
  const key = getSignupCipherKey(parts[1]);
  if (!key) throw new Error('INTEGRATIONS_ENCRYPTION_KEY is required to decrypt this signup request.');
  const [ivB64, tagB64, dataB64] = parts[2].split('.');
  const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(ivB64, 'base64url'));
  decipher.setAuthTag(Buffer.from(tagB64, 'base64url'));
  return Buffer.concat([decipher.update(Buffer.from(dataB64, 'base64url')), decipher.final()]).toString('utf8');
}

export function verifyPublicSignupToken(token, expectedPurpose) {
  const parts = String(token || '').split('.');
  if (parts.length !== 3) return null;
  const [slot, encoded, sig] = parts;
  const key = getSignupCipherKey(slot);
  if (!key) return null;
  const expectedSig = createHmac('sha256', key).update(`${slot}.${encoded}`).digest('base64url');
  const a = Buffer.from(sig, 'utf8');
  const b = Buffer.from(expectedSig, 'utf8');
  if (a.length === 0 || a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
    if (!parsed || parsed.purpose !== expectedPurpose) return null;
    if (!Number.isFinite(parsed.exp) || parsed.exp < Date.now()) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function isSellerTaxConfigReady(taxConfig) {
  if (!taxConfig) return false;
  if (taxConfig.gst_enabled === false) return true;
  return Boolean(
    String(taxConfig.seller_gstin || '').trim() &&
    String(taxConfig.seller_state_code || '').trim() &&
    String(taxConfig.seller_address || '').trim()
  );
}

/**
 * Shared atomic server-to-server settlement & auto-provisioning for Option B
 * public paid signup orders (`SPCSIGN_*`). Safe under concurrent webhook + return-URL calls.
 */
export async function settlePublicPaidSignupOrder(admin, merchantOrderId, { webhookPayload = null } = {}) {
  const cleanOrderId = String(merchantOrderId || '').trim();
  if (!/^SPCSIGN_[A-Za-z0-9]+$/.test(cleanOrderId)) {
    return { success: false, status: 'INVALID', error: 'Invalid signup order ID.' };
  }

  const { data: initialRow, error: findErr } = await admin
    .from('saas_public_signup_orders')
    .select('*')
    .eq('merchant_order_id', cleanOrderId)
    .maybeSingle();

  if (findErr) {
    if (['42P01', 'PGRST205'].includes(findErr.code)) {
      return { success: false, status: 'MIGRATION_PENDING', error: 'Migration 90 is pending in Supabase.' };
    }
    throw findErr;
  }
  if (!initialRow) {
    return { success: false, status: 'NOT_FOUND', error: 'Signup order not found.' };
  }
  if (initialRow.status === 'ACTIVATED') {
    return {
      success: true,
      alreadyActivated: true,
      status: 'ACTIVATED',
      tenantCode: initialRow.activated_tenant_code,
      taxInvoiceNumber: initialRow.tax_invoice_number,
      receiptNumber: initialRow.receipt_number,
      loginEmail: initialRow.email,
    };
  }

  // Always verify directly with Cashfree S2S API (never trust webhook body or browser alone)
  const [liveOrder, rawPayments] = await Promise.all([
    fetchCashfreeOrder(cleanOrderId),
    fetchCashfreePayments(cleanOrderId).catch(() => []),
  ]);
  const payments = Array.isArray(rawPayments) ? rawPayments : (Array.isArray(rawPayments?.data) ? rawPayments.data : []);
  const liveCurrency = String(liveOrder?.order_currency || '').toUpperCase();
  const liveAmountPaise = Math.round(Number(liveOrder?.order_amount || 0) * 100);
  const expectedPaise = Number(initialRow.total_paise || 0);

  if (liveCurrency !== 'INR' || liveAmountPaise !== expectedPaise) {
    await admin.from('saas_public_signup_orders').update({
      status: 'NEEDS_MANUAL_REVIEW',
      last_error: `Gateway mismatch: ${liveCurrency} ${liveAmountPaise} vs expected INR ${expectedPaise}`,
      updated_at: new Date().toISOString(),
    }).eq('id', initialRow.id);
    return { success: false, status: 'NEEDS_MANUAL_REVIEW', error: 'Payment currency or amount mismatch.' };
  }

  const successPayment = payments.find(p => String(p?.payment_status || '').toUpperCase() === 'SUCCESS')
    || (String(webhookPayload?.data?.payment?.payment_status || '').toUpperCase() === 'SUCCESS'
      && String(liveOrder?.order_status || '').toUpperCase() === 'PAID'
      ? webhookPayload.data.payment
      : null);

  if (!successPayment) {
    const orderStatus = String(liveOrder?.order_status || 'ACTIVE').toUpperCase();
    const terminalFail = orderStatus === 'EXPIRED' || orderStatus === 'TERMINATED';
    const nextStatus = terminalFail ? 'EXPIRED' : payments.some(p => ['FAILED', 'USER_DROPPED', 'CANCELLED'].includes(String(p?.payment_status || '').toUpperCase())) ? 'FAILED' : 'PAYMENT_PENDING';
    await admin.from('saas_public_signup_orders').update({
      status: nextStatus,
      updated_at: new Date().toISOString(),
    }).eq('id', initialRow.id).in('status', ['ORDER_CREATED', 'PAYMENT_PENDING']);

    if (terminalFail && initialRow.coupon_reservation_key) {
      await admin.rpc('saas_finalize_coupon_redemption', {
        p_reservation_key: initialRow.coupon_reservation_key,
        p_action: 'EXPIRED',
        p_reason: 'Public signup checkout expired unpaid',
      }).catch(() => {});
    }
    return {
      success: true,
      status: nextStatus,
      message: nextStatus === 'EXPIRED' ? 'Order expired unpaid.' : 'Payment is pending confirmation.',
    };
  }

  const paidRef = String(successPayment?.bank_reference || successPayment?.cf_payment_id || cleanOrderId).trim();
  const paymentMode = mapCashfreePaymentMode(successPayment);

  // Atomic provisioning lock via SECURITY DEFINER RPC
  const { data: claim, error: claimErr } = await admin.rpc('saas_claim_signup_provisioning', {
    p_order_id: cleanOrderId,
    p_paid_reference: paidRef,
  });
  if (claimErr) throw claimErr;
  if (!claim?.claimed) {
    if (claim?.reason === 'ALREADY_ACTIVATED') {
      const o = claim.order || {};
      return {
        success: true,
        alreadyActivated: true,
        status: 'ACTIVATED',
        tenantCode: o.activated_tenant_code,
        taxInvoiceNumber: o.tax_invoice_number,
        receiptNumber: o.receipt_number,
        loginEmail: o.email,
      };
    }
    return {
      success: true,
      status: claim?.reason === 'IN_PROGRESS' ? 'PROVISIONING' : 'PENDING',
      message: 'Workspace activation is currently in progress. Please wait a moment.',
    };
  }

  const row = claim.order;
  const provKey = deterministicUuid(`PUBLIC_SIGNUP_PAID:${row.id}`);
  const actorUuid = deterministicUuid(`PUBLIC_SIGNUP_ACTOR:${row.id}`);

  try {
    const sel = row.selection_json || {};
    const wsPayload = row.workspace_payload_json || {};
    const cycleCode = cycleCodes[Number(sel.months)] || 'YEARLY';
    const moduleCodes = Array.isArray(wsPayload.entitlements)
      ? wsPayload.entitlements.filter(e => e.is_enabled && !String(e.module_key).startsWith('PLAN_CONTROL_')).map(e => e.module_key)
      : [];

    const { data: prepared, error: prepErr } = await admin.rpc('saas_prepare_workspace', {
      p_actor_id: actorUuid,
      p_request_id: provKey,
      p_payload: {
        company: row.company_name,
        email: row.email,
        admin_name: row.admin_name,
        mobile: row.admin_mobile,
        process_codes: [...new Set(moduleCodes)].sort(),
        seats: Number(wsPayload.users || sel.users || 1),
        cycle: cycleCode,
        trial_days: 0,
        is_draft: false,
        amount: 0,
        discount_percent: null,
        plan_price: null,
        deal_notes: `Public paid signup ${cleanOrderId}`,
      },
    });
    if (prepErr) throw prepErr;
    const tenant = prepared.tenant;

    let ownerUserId = null;
    if (!prepared.complete) {
      if (!row.encrypted_password) {
        throw new Error('Signup password missing during provisioning.');
      }
      const plainPassword = decryptPublicSignupPassword(row.encrypted_password);
      const { data: authData, error: authErr } = await admin.auth.admin.createUser({
        email: row.email,
        password: plainPassword,
        email_confirm: true,
        user_metadata: {
          name: row.admin_name,
          mobile: row.admin_mobile,
          company: row.company_name,
          saas_provisioning_request: provKey,
          tenant_id: tenant.id,
        },
      });
      let user = authData?.user;
      if (authErr) {
        if (!/already|registered/i.test(authErr.message)) throw new Error(authErr.message);
        for (let page = 1; page <= 100 && !user; page++) {
          const { data: list, error: lErr } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
          if (lErr) throw lErr;
          const found = list?.users?.find(u => u.email?.toLowerCase() === row.email);
          if (found) {
            if (found.user_metadata?.saas_provisioning_request !== provKey || found.user_metadata?.tenant_id !== tenant.id) {
              throw new Error('Email belongs to an existing account. No existing account was changed.');
            }
            user = found;
            break;
          }
          if (!list?.users?.length || list.users.length < 1000) break;
        }
      }
      if (!user?.id) throw new Error('Administrator account could not be verified.');
      ownerUserId = user.id;

      const nowIso = new Date().toISOString();
      const { error: branchErr } = await admin.from('tenant_branches').upsert({
        id: `${tenant.tenant_code}-B0001`,
        tenant_id: tenant.id,
        tenant_code: tenant.tenant_code,
        branch_code: `${tenant.tenant_code}-B0001`,
        branch_name: `${row.company_name} (Headquarters)`,
        location_type: 'Headquarters',
        address: String(row.billing_address || '').trim(),
        city: '',
        state: String(row.state || '').trim(),
        pincode: '',
        gstin: String(row.gstin || '').trim().toUpperCase(),
        phone: String(row.admin_mobile || '').trim(),
        email: row.email,
        incharge_name: row.admin_name,
        is_active: true,
        updated_at: nowIso,
        created_at: nowIso,
      }, { onConflict: 'id' });
      if (branchErr) throw branchErr;

      const { error: finErr } = await admin.rpc('saas_finalize_workspace', {
        p_actor_id: actorUuid,
        p_request_id: provKey,
        p_admin_user_id: user.id,
        p_subscription: {
          plan_name: 'PAYMENT_PENDING',
          user_seat_limit: Number(wsPayload.users || sel.users || 1),
          valid_from: nowIso,
          valid_until: nowIso,
          status: 'DRAFT',
          billing_cycle: cycleCode,
          amount: 0,
        },
        p_entitlements: [],
      });
      if (finErr) throw finErr;

      if (row.gstin) {
        await admin.from('tenants').update({ gstin: row.gstin }).eq('id', tenant.id);
      }
    } else {
      const { data: roleRow } = await admin.from('user_roles').select('user_id').eq('tenant_id', tenant.id).ilike('email', row.email).maybeSingle();
      ownerUserId = roleRow?.user_id || actorUuid;
    }

    // Create & activate M3 checkout (issues immutable GST Tax Invoice + Receipt + M2 WORKSPACE item)
    const { data: taxConfig } = await admin.from('saas_tax_config').select('*').eq('id', 'DEFAULT').single();
    const bd = row.breakdown_json || {};
    const nowDate = new Date();
    const nowIso = nowDate.toISOString();
    const termMonths = Math.max(1, Math.min(120, Math.floor(Number(sel.months || 12))));
    const termEndIso = addMonthsIST(nowDate, termMonths).toISOString();
    const chkPayload = {
      catalog_revision: row.catalog_revision,
      purchase_kind: wsPayload.planId === 'custom' ? 'CUSTOM_PLAN' : Object.values(wsPayload.quantities || {}).some(v => Number(v) > 0) ? 'HYBRID_PLAN' : 'NEW_SUBSCRIPTION',
      selection_json: sel,
      breakdown_json: bd,
      workspace_payload_json: wsPayload,
      term_start_ist: nowIso,
      term_end_ist: termEndIso,
      subtotal_paise: Number(bd.subtotalPaise || 0),
      discount_paise: Number(bd.discountPaise || 0),
      setup_paise: Number(bd.setupPaise || 0),
      usage_paise: Number(bd.usagePaise || 0),
      credit_paise: Number(bd.creditPaise || 0),
      taxable_paise: Number(bd.taxablePaise || 0),
      cgst_paise: Number(bd.cgstPaise || 0),
      sgst_paise: Number(bd.sgstPaise || 0),
      igst_paise: Number(bd.igstPaise || 0),
      round_off_paise: Number(bd.roundOffPaise || 0),
      total_paise: Number(row.total_paise),
      gst_mode: bd.gstMode || 'NON_GST',
      gst_rate: Number(bd.gstRate || 0),
      buyer_type: bd.buyerType || 'B2C',
      place_of_supply_state: bd.placeOfSupplyState || row.state || '',
      hsn_sac: taxConfig?.default_hsn_sac || '998314',
      quote_fingerprint: `PUB_${cleanOrderId}`,
      expires_at: new Date(Date.now() + 30 * 60 * 1000).toISOString(),
      buyer_snapshot: { ...(row.buyer_snapshot || {}), tenant_id: tenant.id, tenant_code: tenant.tenant_code },
      line_items_json: row.line_items_json || [],
      notes: `Public paid signup ${cleanOrderId} (Catalog Rev #${row.catalog_revision})`,
    };
    const { data: chkRes, error: chkErr } = await admin.rpc('saas_create_checkout', {
      p_tenant_id: tenant.id,
      p_actor_id: ownerUserId,
      p_idempotency_key: deterministicUuid(`PUBLIC_SIGNUP_CHK:${row.id}`),
      p_payload: chkPayload,
    });
    if (chkErr) throw chkErr;
    const checkoutId = chkRes?.checkout?.id;

    if (row.coupon_reservation_key) {
      const { error: attachErr } = await admin.rpc('saas_attach_signup_coupon', {
        p_reservation_key: row.coupon_reservation_key,
        p_tenant_id: tenant.id,
        p_checkout_id: checkoutId,
        p_coupon_code: row.coupon_code || '',
        p_discount_paise: Number(row.coupon_discount_paise || 0),
      });
      if (attachErr) throw attachErr;
    }

    const { data: actRes, error: actErr } = await admin.rpc('saas_activate_paid_checkout', {
      p_checkout_id: checkoutId,
      p_actor_id: ownerUserId,
      p_payment_reference: paidRef,
      p_payment_mode: paymentMode,
      p_verified_amount_paise: Number(row.total_paise),
      p_currency: 'INR',
      p_source_kind: 'CASHFREE',
      p_reason: `Verified public paid signup ${cleanOrderId}`,
    });
    if (actErr) throw actErr;

    if (row.coupon_reservation_key) {
      await admin.rpc('saas_finalize_coupon_redemption', {
        p_reservation_key: row.coupon_reservation_key,
        p_action: 'REDEEMED',
        p_reason: `Redeemed on paid signup ${cleanOrderId}`,
      }).catch(() => {});
    }

    try {
      await admin.from('saas_terms_acceptances').insert({
        tenant_id: tenant.id,
        email_hash: row.email_hash,
        terms_version: '2026-12-v1',
        privacy_version: '2026-12-v1',
        analytics_consent: row.analytics_consent === true,
      });
    } catch { /* non-blocking audit */ }

    if (row.analytics_consent) {
      try {
        await admin.from('saas_funnel_events').insert([
          { tenant_id: tenant.id, event_name: 'PAYMENT_COMPLETED', plan_id: wsPayload.planId || null, source: 'public_paid_signup' },
          { tenant_id: tenant.id, event_name: 'SUBSCRIPTION_ACTIVATED', plan_id: wsPayload.planId || null, source: 'public_paid_signup' },
        ]);
      } catch { /* non-blocking analytics */ }
    }

    // Immediately erase encrypted password and mark ACTIVATED
    await admin.from('saas_public_signup_orders').update({
      status: 'ACTIVATED',
      encrypted_password: null,
      activated_tenant_id: tenant.id,
      activated_tenant_code: tenant.tenant_code,
      checkout_id: checkoutId,
      tax_invoice_number: actRes?.taxInvoiceNumber || null,
      receipt_number: actRes?.receiptNumber || null,
      paid_reference: paidRef,
      last_error: null,
      activated_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    }).eq('id', row.id);

    try {
      const siteUrl = String(process.env.NEXT_PUBLIC_SITE_URL || 'https://app.supujacreations.com').replace(/\/+$/, '');
      await sendAdminAccountEmailOtp(row.email, '', 'welcome_tenant', {
        name: row.admin_name || 'Workspace Admin',
        company: row.company_name || 'Your Company',
        tenant_code: tenant.tenant_code || '',
        trial_days: '0',
        seats: String(wsPayload.users || sel.users || 1),
        login_url: `${siteUrl}/login`,
      });
    } catch { /* non-blocking welcome email */ }

    return {
      success: true,
      alreadyActivated: false,
      status: 'ACTIVATED',
      tenantCode: tenant.tenant_code,
      taxInvoiceNumber: actRes?.taxInvoiceNumber || null,
      receiptNumber: actRes?.receiptNumber || null,
      loginEmail: row.email,
    };
  } catch (err) {
    await admin.from('saas_public_signup_orders').update({
      status: 'NEEDS_MANUAL_REVIEW',
      last_error: String(err?.message || 'Activation failed').slice(0, 500),
      updated_at: new Date().toISOString(),
    }).eq('id', row.id);
    return {
      success: false,
      status: 'NEEDS_MANUAL_REVIEW',
      error: err?.message || 'Payment received, but activation needs manual review. Support will resolve it without charging again.',
    };
  }
}
