import 'server-only';
import { randomUUID } from 'node:crypto';
import { saasNumber, computeRenewalPeriodDates } from '@/lib/saasBilling';
import { SAAS_UUID } from '@/lib/saasAccess';
import { fetchCashfreeOrder, fetchCashfreePayments, mapCashfreePaymentMode, verifyCashfreeOrderCurrency } from '@/lib/cashfree';

const ALLOWED_PROFORMA_OPS = ['ADDON_PROFORMA', 'MODULE_PROFORMA', 'RENEWAL_PROFORMA'];

/**
 * Shared atomic settlement engine for both manual Super Admin UTR confirmation
 * and automated Cashfree PG settlement.
 * Preserves 100% compatibility with migration 54 `saas_apply_billing_operation`.
 */
export async function settleSaasProformaPayment(admin, {
  actorId,
  tenantId,
  paidAmount,
  paymentMode = 'UPI',
  transactionId = '',
  months = 12,
  gstType = 'IGST',
  requestId = null,
  sourceInvoiceNumber = null,
  loadRenewalQuote = null,
}) {
  if (!SAAS_UUID.test(String(tenantId || ''))) {
    throw new Error('A valid workspace is required.');
  }
  const cleanTxn = String(transactionId || '').trim();
  if (!cleanTxn) {
    throw new Error('Enter a valid UTR / Transaction ID before confirming payment and generating a Tax Invoice.');
  }
  const safePaidAmount = saasNumber(paidAmount, 'Paid amount', { min: 1, max: 1e9 });
  const reqKey = requestId || randomUUID();
  if (!SAAS_UUID.test(String(reqKey))) {
    throw new Error('A valid request ID is required.');
  }

  let kind = 'RENEWAL';
  let renewalSourceId = null;
  let payload = {
    amount: safePaidAmount,
    months: saasNumber(months, 'Months', { min: 1, max: 120, integer: true }),
    gst_type: gstType,
    payment_mode: paymentMode,
    transaction_id: cleanTxn,
  };
  let sourceInv = null;
  let preSubValidUntil = null;

  const { data: preSub } = await admin
    .from('tenant_subscriptions')
    .select('valid_until')
    .eq('tenant_id', tenantId)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  preSubValidUntil = preSub?.valid_until || null;

  if (sourceInvoiceNumber) {
    const { data: source, error } = await admin
      .from('saas_billing_events')
      .select('id,tenant_id,operation,request_payload,invoice')
      .eq('tenant_id', tenantId)
      .eq('invoice_number', String(sourceInvoiceNumber))
      .maybeSingle();
    if (error) throw error;
    if (!source || !ALLOWED_PROFORMA_OPS.includes(source.operation)) {
      throw new Error('This invoice cannot be paid through the proforma confirmation flow.');
    }
    if (String(source.invoice?.status || '').toUpperCase() !== 'PENDING') {
      throw new Error('This proforma was already settled or voided.');
    }
    sourceInv = source.invoice || null;
    if (source.operation === 'RENEWAL_PROFORMA') {
      renewalSourceId = source.id;
      payload = {
        amount: source.request_payload?.amount
          ? saasNumber(source.request_payload.amount, 'Paid amount', { min: 1, max: 1e9 })
          : safePaidAmount,
        months: saasNumber(source.request_payload?.months ?? months, 'Months', { min: 1, max: 120, integer: true }),
        gst_type: source.request_payload?.gst_type || gstType,
        payment_mode: paymentMode,
        transaction_id: cleanTxn,
      };
    } else {
      kind = source.operation === 'MODULE_PROFORMA' ? 'MODULE_PAYMENT' : 'ADDON_PAYMENT';
      payload = {
        ...source.request_payload,
        payment_mode: paymentMode,
        transaction_id: cleanTxn,
        source_invoice_number: source.invoice.invoice_number,
      };
    }
  }

  const effectiveActorId = actorId && SAAS_UUID.test(String(actorId)) ? String(actorId) : tenantId;
  const { data: rpcResult, error: rpcError } = await admin.rpc('saas_apply_billing_operation', {
    p_tenant_id: tenantId,
    p_actor_id: effectiveActorId,
    p_request_id: reqKey,
    p_kind: kind,
    p_payload: payload,
  });
  if (rpcError) {
    if (['PGRST202', '42P01', '42883'].includes(rpcError.code)) {
      throw new Error('SaaS safety migration 54 must be reviewed and applied before this operation. No payment or seat change was recorded.');
    }
    throw new Error(rpcError.message || 'SaaS operation failed.');
  }
  if (!rpcResult) {
    throw new Error('SaaS operation returned no confirmation. Please retry with the same request.');
  }

  const result = { ...rpcResult };

  if (kind === 'MODULE_PAYMENT' && payload?.module_key) {
    const reqUsers = Number(payload.requested_users) || null;
    const modName = payload.module_name || payload.module_key;
    const isSeatExpansion = Boolean(payload.seat_expansion);
    const addSeats = Number(payload.additional_seats || 0);
    const prevModSeats = Number(payload.current_module_seats || 0);
    const modAdditions = Array.isArray(payload.module_additions) ? payload.module_additions : [];
    const isMultiModuleExpansion = isSeatExpansion && modAdditions.length > 1;
    if (result.invoice?.invoice_number) {
      const enrichedTaxInv = {
        ...result.invoice,
        valid_from: sourceInv?.valid_from || new Date().toISOString(),
        gross_amount: sourceInv?.gross_amount ?? result.invoice.amount,
        discount_percent: sourceInv?.discount_percent ?? 0,
        discount_amount: sourceInv?.discount_amount ?? 0,
        ...(isSeatExpansion ? { category: 'ADDON_SEATS', seat_expansion: true } : {}),
        module_key: isMultiModuleExpansion ? null : payload.module_key,
        module_name: modName,
        ...(addSeats > 0 ? { additional_seats: addSeats } : {}),
        ...(prevModSeats > 0 && !isMultiModuleExpansion ? { current_module_seats: prevModSeats } : {}),
        ...(reqUsers && !isMultiModuleExpansion ? { requested_users: reqUsers, ...(isSeatExpansion ? { total_seats: reqUsers } : {}) } : {}),
        ...(payload.unit_rate != null ? { unit_rate: payload.unit_rate } : {}),
        ...(payload.days_remaining != null ? { days_remaining: payload.days_remaining } : {}),
        ...(Array.isArray(sourceInv?.line_items) && sourceInv.line_items.length > 0 ? { line_items: sourceInv.line_items } : {}),
        ...(sourceInv?.pricing_basis ? { pricing_basis: sourceInv.pricing_basis } : {}),
        description: isMultiModuleExpansion
          ? `Seat expansion (${modAdditions.length} Modules): ${modAdditions.map(m => `${m.module_name || m.module_key} (+${m.additional_seats})`).join(', ')}`
          : isSeatExpansion && addSeats > 0
            ? `Seat expansion (${modName}): +${addSeats} user${addSeats > 1 ? 's' : ''} (${prevModSeats} → ${reqUsers} Users)`
            : reqUsers
              ? `${modName} Activation (${reqUsers} User${reqUsers > 1 ? 's' : ''})`
              : `Module activation: ${modName}`,
      };
      result.invoice = enrichedTaxInv;
      await admin
        .from('saas_billing_events')
        .update({ invoice: enrichedTaxInv })
        .eq('tenant_id', tenantId)
        .eq('invoice_number', enrichedTaxInv.invoice_number);
    }
    if (modAdditions.length > 0) {
      try {
        const targetKeys = modAdditions.map(m => m.module_key).filter(Boolean);
        const { data: entRows } = await admin
          .from('tenant_entitlements')
          .select('module_key,config_json')
          .eq('tenant_id', tenantId)
          .in('module_key', targetKeys);
        const existingByKey = new Map((entRows || []).map(r => [r.module_key, r.config_json || {}]));
        for (const item of modAdditions) {
          const targetUsers = Number(item.requested_users) || null;
          if (!item.module_key || !targetUsers) continue;
          await admin
            .from('tenant_entitlements')
            .update({ config_json: { ...(existingByKey.get(item.module_key) || {}), licensed_seats: targetUsers } })
            .eq('tenant_id', tenantId)
            .eq('module_key', item.module_key);
        }
      } catch (entSyncErr) {
        console.warn('multi-module licensed_seats config sync skipped:', entSyncErr.message);
      }
    } else if (reqUsers) {
      try {
        const { data: entRow } = await admin
          .from('tenant_entitlements')
          .select('config_json')
          .eq('tenant_id', tenantId)
          .eq('module_key', payload.module_key)
          .maybeSingle();
        await admin
          .from('tenant_entitlements')
          .update({ config_json: { ...(entRow?.config_json || {}), licensed_seats: reqUsers } })
          .eq('tenant_id', tenantId)
          .eq('module_key', payload.module_key);
      } catch (entSyncErr) {
        console.warn('module licensed_seats config sync skipped:', entSyncErr.message);
      }
    }
  }

  if (renewalSourceId) {
    const { data: srcRow } = await admin.from('saas_billing_events').select('invoice').eq('id', renewalSourceId).maybeSingle();
    if (srcRow?.invoice) {
      await admin.from('saas_billing_events').update({
        invoice: {
          ...srcRow.invoice,
          status: 'PAID',
          payment_mode: paymentMode,
          transaction_id: cleanTxn,
          converted_to_invoice: result.invoice.invoice_number,
          paid_at: result.invoice.created_at,
        },
      }).eq('id', renewalSourceId);
    }
  }

  if (kind === 'RENEWAL' && result.invoice?.invoice_number) {
    try {
      const quote = typeof loadRenewalQuote === 'function'
        ? await loadRenewalQuote(admin, tenantId, payload.months)
        : null;
      const renewalPeriod = computeRenewalPeriodDates(preSubValidUntil, payload.months);
      const grossAmt = sourceInv?.gross_amount != null
        ? Number(sourceInv.gross_amount)
        : (quote?.grossAmount || result.invoice.amount);
      const discAmt = sourceInv?.discount_amount != null
        ? Number(sourceInv.discount_amount)
        : Math.max(0, Math.round((grossAmt - Number(result.invoice.amount || 0)) * 100) / 100);
      const discPct = sourceInv?.discount_percent != null
        ? Number(sourceInv.discount_percent)
        : (grossAmt > 0 && discAmt > 0 ? Math.round((discAmt / grossAmt) * 10000) / 100 : (quote?.discountPercent || 0));
      const enrichedRenewalTax = {
        ...result.invoice,
        valid_from: sourceInv?.valid_from || renewalPeriod.startDate,
        valid_until: result.invoice.valid_until || sourceInv?.valid_until || renewalPeriod.endDate,
        gross_amount: grossAmt,
        discount_amount: discAmt,
        discount_percent: discPct,
        line_items: Array.isArray(sourceInv?.line_items) && sourceInv.line_items.length > 0
          ? sourceInv.line_items
          : (quote?.line_items || []),
        pricing_basis: sourceInv?.pricing_basis || quote?.pricing_basis || '',
      };
      result.invoice = enrichedRenewalTax;
      await admin
        .from('saas_billing_events')
        .update({ invoice: enrichedRenewalTax })
        .eq('tenant_id', tenantId)
        .eq('invoice_number', enrichedRenewalTax.invoice_number);
    } catch (qErr) {
      console.warn('renewal invoice line_items enrich skipped:', qErr.message);
    }
  }

  if (kind === 'ADDON_PAYMENT' && sourceInvoiceNumber && result.invoice?.invoice_number) {
    try {
      const { data: srcAddon } = await admin
        .from('saas_billing_events')
        .select('invoice')
        .eq('tenant_id', tenantId)
        .eq('invoice_number', String(sourceInvoiceNumber))
        .maybeSingle();
      if (srcAddon?.invoice?.line_items || srcAddon?.invoice?.pricing_basis) {
        const enrichedSeatTax = {
          ...result.invoice,
          valid_from: srcAddon.invoice.valid_from || new Date().toISOString(),
          gross_amount: srcAddon.invoice.gross_amount ?? result.invoice.amount,
          discount_percent: srcAddon.invoice.discount_percent ?? 0,
          discount_amount: srcAddon.invoice.discount_amount ?? 0,
          line_items: srcAddon.invoice.line_items || [],
          pricing_basis: srcAddon.invoice.pricing_basis || '',
          unit_rate: srcAddon.invoice.unit_rate || null,
          days_remaining: srcAddon.invoice.days_remaining || null,
        };
        result.invoice = enrichedSeatTax;
        await admin
          .from('saas_billing_events')
          .update({ invoice: enrichedSeatTax })
          .eq('tenant_id', tenantId)
          .eq('invoice_number', enrichedSeatTax.invoice_number);
      }
    } catch (aErr) {
      console.warn('addon seat tax line_items enrich skipped:', aErr.message);
    }
  }

  return result;
}

/**
 * Verifies a Cashfree order live against Cashfree PG API (2025-01-01) and
 * idempotently settles the linked SaaS Proforma Invoice.
 * Safe for concurrent Return-URL + Webhook invocations.
 */
export async function reconcileAndSettleCashfreeOrder(admin, {
  merchantOrderId,
  webhookPayload = null,
  webhookVerified = false,
  tenantIdConstraint = null,
}) {
  const cleanOrderId = String(merchantOrderId || '').trim();
  if (!cleanOrderId) throw new Error('Cashfree order ID is required.');

  const { data: gwOrder, error: fetchErr } = await admin
    .from('payment_gateway_orders')
    .select('*')
    .eq('merchant_order_id', cleanOrderId)
    .maybeSingle();

  if (fetchErr) {
    if (['42P01', 'PGRST205'].includes(fetchErr.code)) {
      throw new Error('Cashfree migration 76 must be applied in Supabase before verifying orders.');
    }
    throw fetchErr;
  }
  if (!gwOrder) {
    throw new Error('Payment gateway order was not found.');
  }
  if (tenantIdConstraint && gwOrder.tenant_id !== tenantIdConstraint) {
    throw new Error('Access to this payment order is not allowed.');
  }

  const nowIso = new Date().toISOString();

  // Persist webhook verification audit metadata even if already settled
  if (webhookVerified && webhookPayload) {
    await admin
      .from('payment_gateway_orders')
      .update({
        webhook_verified: true,
        webhook_received_at: nowIso,
        raw_webhook_payload: webhookPayload,
        updated_at: nowIso,
      })
      .eq('id', gwOrder.id);
  }

  if (gwOrder.status === 'PAID' && gwOrder.settled_at) {
    return {
      success: true,
      alreadySettled: true,
      status: 'PAID',
      order: { ...gwOrder, webhook_verified: gwOrder.webhook_verified || webhookVerified },
      paidInvoiceNumber: gwOrder.paid_invoice_number,
      message: 'Payment already verified and settled.',
    };
  }

  // Always cross-verify live order status directly from Cashfree PG API
  const liveOrder = await fetchCashfreeOrder(cleanOrderId);
  const liveStatus = String(liveOrder?.order_status || '').toUpperCase();
  const liveAmountPaise = Math.round(Number(liveOrder?.order_amount || 0) * 100);
  const expectedAmountPaise = gwOrder.amount_paise != null
    ? Number(gwOrder.amount_paise)
    : Math.round(Number(gwOrder.amount || 0) * 100);
  const currencyOk = verifyCashfreeOrderCurrency(liveOrder, gwOrder.currency || 'INR');

  let payments = [];
  try {
    payments = await fetchCashfreePayments(cleanOrderId);
  } catch (pErr) {
    console.warn('fetchCashfreePayments warning:', pErr?.message);
  }

  // Best-effort append of gateway payment attempts history (non-blocking if migration 83 pending)
  for (const p of payments) {
    const rawPmtStatus = String(p?.payment_status || 'PENDING').toUpperCase();
    const mappedStatus = ['SUCCESS', 'FAILED', 'PENDING', 'USER_DROPPED', 'CANCELLED', 'EXPIRED'].includes(rawPmtStatus)
      ? rawPmtStatus
      : 'PENDING';
    try {
      await admin.from('saas_payment_attempts').upsert({
        tenant_id: gwOrder.tenant_id,
        checkout_id: gwOrder.checkout_id || null,
        gateway_order_id: gwOrder.id,
        merchant_order_id: cleanOrderId,
        cf_payment_id: p?.cf_payment_id ? String(p.cf_payment_id) : null,
        status: mappedStatus,
        payment_group: p?.payment_group ? String(p.payment_group) : null,
        bank_reference: p?.bank_reference ? String(p.bank_reference) : null,
        amount_paise: Math.round(Number(p?.payment_amount ?? liveOrder?.order_amount ?? 0) * 100),
        currency: String(p?.payment_currency || liveOrder?.order_currency || 'INR').toUpperCase(),
        gateway_message: p?.payment_message ? String(p.payment_message).slice(0, 400) : null,
        raw_payload: p,
        occurred_at: p?.payment_time || nowIso,
      }, { onConflict: 'merchant_order_id,cf_payment_id,status', ignoreDuplicates: true });
    } catch { /* ignore when migration 83 pending */ }
  }

  const successPayment = payments.find(p => String(p?.payment_status || '').toUpperCase() === 'SUCCESS') || null;
  const latestPayment = successPayment || payments[0] || null;

  if (liveStatus !== 'PAID') {
    // Out-of-order protection: never regress a settled/manual-review order
    if (['PAID', 'NEEDS_MANUAL_REVIEW'].includes(gwOrder.status)) {
      return {
        success: true,
        alreadySettled: gwOrder.status === 'PAID',
        status: gwOrder.status,
        paidInvoiceNumber: gwOrder.paid_invoice_number,
        message: 'Ignored out-of-order non-paid event for finalized order.',
      };
    }
    let nextStatus = gwOrder.status;
    if (liveStatus === 'EXPIRED' || liveStatus === 'TERMINATED') {
      nextStatus = 'EXPIRED';
    } else if (liveStatus === 'ACTIVE') {
      const latestPmtStatus = String(latestPayment?.payment_status || '').toUpperCase();
      if (latestPmtStatus === 'FAILED') nextStatus = 'FAILED';
      else if (latestPmtStatus === 'USER_DROPPED') nextStatus = 'PENDING';
      else if (latestPmtStatus === 'PENDING') nextStatus = 'PENDING';
      else nextStatus = 'CREATED';
    }

    await admin
      .from('payment_gateway_orders')
      .update({
        status: nextStatus,
        cf_order_id: liveOrder?.cf_order_id ? String(liveOrder.cf_order_id) : gwOrder.cf_order_id,
        cf_payment_id: latestPayment?.cf_payment_id ? String(latestPayment.cf_payment_id) : gwOrder.cf_payment_id,
        bank_reference: latestPayment?.bank_reference ? String(latestPayment.bank_reference) : gwOrder.bank_reference,
        payment_method: latestPayment ? mapCashfreePaymentMode(latestPayment) : gwOrder.payment_method,
        raw_order_payload: liveOrder,
        updated_at: nowIso,
      })
      .eq('id', gwOrder.id);

    // Failed attempts can be retried. Holds expire with the quotation.
    return {
      success: true,
      alreadySettled: false,
      status: nextStatus,
      liveStatus,
      paymentMessage: latestPayment?.payment_message || null,
      order: { ...gwOrder, status: nextStatus },
      message: nextStatus === 'FAILED'
        ? 'Payment failed. You can retry online payment.'
        : nextStatus === 'EXPIRED'
          ? 'Payment session expired. Please start a fresh payment.'
          : 'Payment is still awaiting confirmation from Cashfree.',
    };
  }

  // Cashfree confirmed PAID — enforce strict currency + integer-paise amount integrity
  if (!currencyOk) {
    const mismatchMsg = `Currency mismatch: Cashfree currency ${liveOrder?.order_currency || 'UNKNOWN'}, expected ${gwOrder.currency || 'INR'}.`;
    await admin
      .from('payment_gateway_orders')
      .update({
        status: 'NEEDS_MANUAL_REVIEW',
        settlement_error: mismatchMsg,
        raw_order_payload: liveOrder,
        updated_at: nowIso,
      })
      .eq('id', gwOrder.id);
    return { success: false, status: 'NEEDS_MANUAL_REVIEW', error: mismatchMsg };
  }

  if (liveAmountPaise !== expectedAmountPaise) {
    const mismatchMsg = `Amount mismatch: Cashfree paid ₹${(liveAmountPaise / 100).toFixed(2)}, expected ₹${(expectedAmountPaise / 100).toFixed(2)}. Flagged for Master Admin review.`;
    await admin
      .from('payment_gateway_orders')
      .update({
        status: 'NEEDS_MANUAL_REVIEW',
        cf_order_id: liveOrder?.cf_order_id ? String(liveOrder.cf_order_id) : gwOrder.cf_order_id,
        cf_payment_id: successPayment?.cf_payment_id ? String(successPayment.cf_payment_id) : gwOrder.cf_payment_id,
        bank_reference: successPayment?.bank_reference ? String(successPayment.bank_reference) : gwOrder.bank_reference,
        payment_method: successPayment ? mapCashfreePaymentMode(successPayment) : 'CASHFREE_GATEWAY',
        settlement_error: mismatchMsg,
        raw_order_payload: liveOrder,
        updated_at: nowIso,
      })
      .eq('id', gwOrder.id);
    return {
      success: false,
      status: 'NEEDS_MANUAL_REVIEW',
      error: mismatchMsg,
    };
  }

  if (gwOrder.checkout_id && (liveOrder.order_id !== cleanOrderId || !successPayment?.cf_payment_id ||
      String(successPayment.payment_currency || '').toUpperCase() !== 'INR' ||
      Math.round(Number(successPayment.payment_amount) * 100) !== expectedAmountPaise)) {
    throw new Error('Awaiting matching Cashfree payment confirmation. Reconciliation will retry.');
  }
  const cfPaymentId = successPayment?.cf_payment_id ? String(successPayment.cf_payment_id) : '';
  const bankRef = successPayment?.bank_reference ? String(successPayment.bank_reference).trim() : '';
  const paymentMode = mapCashfreePaymentMode(successPayment);
  const transactionId = bankRef || (cfPaymentId ? `CF_${cfPaymentId}` : `CF_${cleanOrderId}`);

  // Persist Cashfree PAID proof BEFORE invoking atomic activation RPC
  await admin
    .from('payment_gateway_orders')
    .update({
      cf_order_id: liveOrder?.cf_order_id ? String(liveOrder.cf_order_id) : gwOrder.cf_order_id,
      cf_payment_id: cfPaymentId || gwOrder.cf_payment_id,
      bank_reference: bankRef || gwOrder.bank_reference,
      payment_method: paymentMode,
      currency_verified: true,
      raw_order_payload: liveOrder,
      updated_at: nowIso,
    })
    .eq('id', gwOrder.id);

  // M3 atomic checkout activation path (migration 83)
  if (gwOrder.checkout_id) {
    try {
      const { data: activated, error: actErr } = await admin.rpc('saas_activate_paid_checkout', {
        p_checkout_id: gwOrder.checkout_id,
        p_actor_id: gwOrder.created_by || gwOrder.tenant_id,
        p_payment_reference: transactionId,
        p_payment_mode: paymentMode,
        p_verified_amount_paise: liveAmountPaise,
        p_currency: 'INR',
        p_source_kind: 'CASHFREE',
        p_reason: `Cashfree verified order ${cleanOrderId}`,
      });
      if (actErr) throw new Error(actErr.message || 'Atomic activation failed.');

      const paidInvNo = activated?.taxInvoiceNumber || null;
      // Coupon redemption is part of the activation transaction.

      await admin
        .from('payment_gateway_orders')
        .update({
          status: 'PAID',
          paid_invoice_number: paidInvNo,
          settled_at: nowIso,
          settlement_error: null,
          updated_at: nowIso,
        })
        .eq('id', gwOrder.id);

      return {
        success: true,
        alreadySettled: Boolean(activated?.alreadyActivated),
        status: 'PAID',
        checkoutId: gwOrder.checkout_id,
        paidInvoiceNumber: paidInvNo,
        receiptNumber: activated?.receiptNumber || null,
        transactionId,
        paymentMode,
        validUntil: activated?.validUntil || null,
        message: `Payment verified! Tax Invoice ${paidInvNo || ''} issued & subscription activated.`,
      };
    } catch (actErr) {
      const errMsg = actErr?.message || 'Automatic M3 activation failed after Cashfree confirmation.';
      await admin
        .from('payment_gateway_orders')
        .update({
          status: 'NEEDS_MANUAL_REVIEW',
          settlement_error: errMsg,
          updated_at: nowIso,
        })
        .eq('id', gwOrder.id);
      return {
        success: false,
        status: 'NEEDS_MANUAL_REVIEW',
        transactionId,
        paymentMode,
        error: `Payment was received by Cashfree (Ref: ${transactionId}), but automatic activation needs review: ${errMsg}`,
      };
    }
  }

  // Check if already settled via idempotency_request_id in saas_billing_events
  const { data: existingBill } = await admin
    .from('saas_billing_events')
    .select('invoice_number, invoice')
    .eq('tenant_id', gwOrder.tenant_id)
    .eq('request_id', gwOrder.idempotency_request_id)
    .maybeSingle();

  if (existingBill?.invoice_number) {
    await admin
      .from('payment_gateway_orders')
      .update({
        status: 'PAID',
        paid_invoice_number: existingBill.invoice_number,
        settled_at: existingBill.invoice?.created_at || nowIso,
        settlement_error: null,
        updated_at: nowIso,
      })
      .eq('id', gwOrder.id);

    return {
      success: true,
      alreadySettled: true,
      status: 'PAID',
      paidInvoiceNumber: existingBill.invoice_number,
      transactionId,
      paymentMode,
      message: `Payment confirmed (${existingBill.invoice_number}).`,
    };
  }

  try {
    // Check source proforma base amount (taxable amount excluding GST)
    const { data: srcProforma } = await admin
      .from('saas_billing_events')
      .select('invoice, request_payload')
      .eq('tenant_id', gwOrder.tenant_id)
      .eq('invoice_number', gwOrder.source_invoice_number)
      .maybeSingle();

    const baseAmount = Number(
      srcProforma?.request_payload?.amount ??
      srcProforma?.invoice?.amount ??
      (expectedAmountPaise / 100)
    );

    const settled = await settleSaasProformaPayment(admin, {
      actorId: gwOrder.created_by || gwOrder.tenant_id,
      tenantId: gwOrder.tenant_id,
      paidAmount: baseAmount >= 1 ? baseAmount : (expectedAmountPaise / 100),
      paymentMode,
      transactionId,
      months: Number(srcProforma?.request_payload?.months || srcProforma?.invoice?.months_added || 12),
      gstType: srcProforma?.request_payload?.gst_type || srcProforma?.invoice?.gst_type || 'IGST',
      requestId: gwOrder.idempotency_request_id,
      sourceInvoiceNumber: gwOrder.source_invoice_number,
    });

    const paidInvNo = settled?.invoice?.invoice_number || null;
    await admin
      .from('payment_gateway_orders')
      .update({
        status: 'PAID',
        paid_invoice_number: paidInvNo,
        settled_at: settled?.invoice?.created_at || nowIso,
        settlement_error: null,
        updated_at: nowIso,
      })
      .eq('id', gwOrder.id);

    return {
      success: true,
      alreadySettled: false,
      status: 'PAID',
      paidInvoiceNumber: paidInvNo,
      transactionId,
      paymentMode,
      newExpiry: settled?.newExpiry || null,
      newSeatLimit: settled?.newSeatLimit || null,
      message: `Payment successful! Invoice ${paidInvNo || ''} generated & subscription updated.`,
    };
  } catch (settleErr) {
    // NEVER drop a Cashfree-confirmed PAID transaction; flag for Master Admin review.
    const errMsg = settleErr?.message || 'Automatic settlement failed after Cashfree confirmation.';
    await admin
      .from('payment_gateway_orders')
      .update({
        status: 'NEEDS_MANUAL_REVIEW',
        settlement_error: errMsg,
        updated_at: nowIso,
      })
      .eq('id', gwOrder.id);

    return {
      success: false,
      status: 'NEEDS_MANUAL_REVIEW',
      transactionId,
      paymentMode,
      error: `Payment was received by Cashfree (Ref: ${transactionId}), but automatic activation needs Master Admin review: ${errMsg}`,
    };
  }
}
