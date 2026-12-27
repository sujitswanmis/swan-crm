'use server';

import { randomUUID } from 'node:crypto';
import { createClient as createSupabaseClient } from '@supabase/supabase-js';
import { requireSaasMaster, requireSaasTenant, SAAS_UUID } from '@/lib/saasAccess';
import { buildServerCheckoutQuote, checkoutPayload, applyPromotion } from '@/lib/saasCheckout';
import { validateScheduledDowngradeCapacity } from '@/lib/saasLifecycle';
import { assertPaise, rupeesToPaise, validateGstin, resolveStateCodeFromName } from '@/lib/saasMoney';
import { evaluateCouponEligibility } from '@/lib/saasCoupons';
import { createCashfreeRefund, fetchCashfreeSettlements, getCashfreeConfigStatus } from '@/lib/cashfree';
import { tenantCatalog, canOpenBilling } from '@/lib/saasTenantCenter';

function getAdminClient() {
  return createSupabaseClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY,
    { auth: { persistSession: false, autoRefreshToken: false } }
  );
}

const isMissingMigration = err => ['42P01', '42883', 'PGRST202', 'PGRST205'].includes(err?.code);

function fail(err, fallback = 'Operation failed.') {
  if (isMissingMigration(err)) {
    return { success: false, migrationPending: true, error: 'Check the SaaS billing migrations through 89 before retrying.' };
  }
  return { success: false, error: err?.message || fallback };
}

function sellerConfigurationIssue(tax) {
  if (!tax) return 'Tax configuration unavailable.';
  if (!tax.gst_enabled) return null;
  const seller = validateGstin(tax.seller_gstin);
  const state = resolveStateCodeFromName(tax.seller_state_code);
  if (!seller.valid || !seller.value) return 'Enter a valid seller GSTIN in GST Config.';
  if (!state || seller.stateCode !== state) return 'Match the seller state code to the GSTIN in GST Config.';
  if (!tax.seller_address?.trim()) return 'Complete the registered address in GST Config.';
  return null;
}

async function billingActor(admin, tenantId) {
  const actor = await requireSaasTenant(admin,tenantId,{manage:true});
  if (!actor.master && (!canOpenBilling(actor.role.role,actor.role.module_access) || actor.role.is_approved !== true)) {
    throw new Error('Billing permission required.');
  }
  return actor;
}

async function loadTenantContext(admin, tenantId) {
  const results = await Promise.all([
    admin.from('tenants').select('*').eq('id', tenantId).maybeSingle(),
    admin.from('saas_plan_versions').select('revision,catalog').eq('operation','publish').lte('effective_at', new Date().toISOString()).order('revision',{ascending:false}).limit(1).maybeSingle(),
    admin.rpc('saas_workspace_capacity', {t:tenantId}),
    admin.from('saas_tax_config').select('*').eq('id','DEFAULT').single(),
    admin.rpc('saas_available_credit_paise', {p_tenant_id:tenantId}),
    admin.rpc('saas_checkout_usage', {t:tenantId}),
  ]);
  for (const result of results) if (result.error) throw result.error;
  const [tenant,pub,ws,taxRow,creditVal,usage] = results.map(r=>r.data);
  if (!tenant || !usage || !taxRow) throw new Error('Billing configuration unavailable.');
  const activeUsersCount=usage.users, activeBranchesCount=usage.branches;
  return {
    usage,
    tenant,
    catalogRevision: pub?.revision || 0,
    catalog: pub?.catalog ? tenantCatalog(pub.catalog) : null,
    workspace: ws || null,
    taxConfig: taxRow || null,
    availableCreditPaise: Number(creditVal || 0),
    activeUsersCount,
    activeBranchesCount,
  };
}

/**
 * Server-authoritative Checkout Quote & Proforma generator (integer paise).
 * Never trusts client amounts, discounts, credits, role or tenant ownership.
 */
export async function createServerCheckout({ tenantId, selection, idempotencyKey = null, buyerOverrides = null }) {
  try {
    if (!SAAS_UUID.test(String(tenantId || ''))) throw new Error('Valid workspace ID is required.');
    const admin = getAdminClient();
    const actor = await billingActor(admin,tenantId);
    const ctx = await loadTenantContext(admin, tenantId);
    if (['SUSPENDED','ARCHIVED'].includes(ctx.tenant.status)) throw new Error('Reactivate the workspace before starting an order.');
    if (selection?.purchaseKind !== 'WALLET_TOPUP') {
      if (ctx.usage.future) throw new Error('A paid renewal is already scheduled.');
      if (!ctx.workspace && ctx.usage.legacyUntil) throw new Error('Use existing billing until the current legacy term ends.');
    }
    if (!ctx.catalog || ctx.catalogRevision < 1) {
      throw new Error('No published plan catalog revision is available yet. Ask Master Admin to publish M1 plans first.');
    }

    if (sellerConfigurationIssue(ctx.taxConfig)) {
      throw new Error('Master Admin must complete GST settings before checkout.');
    }
    const {data:signup}=await admin.from('saas_workspace_requests').select('commercial')
      .eq('approved_tenant_id',tenantId).eq('status','APPROVED').maybeSingle();
    if(!ctx.workspace && signup?.commercial?.intent==='buy' && selection?.purchaseKind==='WALLET_TOPUP') throw new Error('Complete the subscription before adding wallet funds.');
    const buyerGstin = validateGstin(buyerOverrides?.gstin || ctx.tenant.gstin || '');
    if (!buyerGstin.valid || (buyerGstin.value && !resolveStateCodeFromName(buyerGstin.stateCode))) throw new Error('Invalid buyer GSTIN format.');
    const buyer = {
      tenant_id: ctx.tenant.id,
      tenant_code: ctx.tenant.tenant_code,
      company_name: ctx.tenant.name,
      email: ctx.tenant.primary_contact_email || actor.user.email || '',
      address: String(buyerOverrides?.address ?? ctx.tenant.address ?? signup?.commercial?.address ?? '').trim().slice(0, 300),
      gstin: buyerGstin.value,
      state: String(buyerOverrides?.state || ctx.tenant.state || signup?.commercial?.state || '').trim().slice(0, 80),
    };

    const stateCode = resolveStateCodeFromName(buyer.state);
    if (ctx.taxConfig.gst_enabled && !stateCode && !buyerGstin.stateCode) throw new Error('Enter a valid place of supply.');
    if (buyer.state && (!stateCode || (buyerGstin.stateCode && buyerGstin.stateCode !== stateCode))) throw new Error('Check the state and GSTIN.');
    const quote = buildServerCheckoutQuote({
      catalog: ctx.catalog,
      catalogRevision: ctx.catalogRevision,
      selection,
      workspace: ctx.workspace,
      activeUsersCount: ctx.activeUsersCount,
      activeBranchesCount: ctx.activeBranchesCount,
      availableCreditPaise: ctx.availableCreditPaise,
      applyCredit: Boolean(selection?.applyCredit),
      taxConfig: ctx.taxConfig,
      buyer,
    });

    // Optional server-validated M4 coupon (cycle discount applies first; no stacking default; floor ₹0)
    const rawCouponCode = String(selection?.couponCode || '').trim().toUpperCase();
    if (rawCouponCode && quote.purchaseKind !== 'WALLET_TOPUP') {
      const { data: couponRow, error: cpErr } = await admin
        .from('saas_coupons')
        .select('*')
        .eq('code', rawCouponCode)
        .maybeSingle();
      if (cpErr && !isMissingMigration(cpErr)) throw cpErr;
      if (cpErr) throw new Error('Coupon migration 85 is pending in Supabase.');
      const history = await admin.from('saas_checkouts').select('id').eq('tenant_id',tenantId)
        .eq('status','ACTIVATED').neq('purchase_kind','WALLET_TOPUP').limit(1);
      if(history.error) throw history.error;
      const cpCheck = evaluateCouponEligibility({
        coupon: couponRow,
        selection: {...quote.selection,purchaseKind:quote.purchaseKind,modules:quote.workspacePayload.entitlements
          .filter(e=>e.is_enabled && !e.module_key.startsWith('PLAN_CONTROL_')).map(e=>e.module_key)},
        recurringAfterCyclePaise: quote.breakdown.recurringPaise,
        setupPaise: quote.breakdown.setupPaise,
        usagePaise: quote.breakdown.usagePaise,
        isNewCustomer: !ctx.workspace && !history.data?.length,
        tenantId,
      });
      if (!cpCheck.valid) throw new Error(cpCheck.reason || 'Coupon code is not eligible.');
      applyPromotion(quote,cpCheck,couponRow,buyer,ctx.taxConfig,ctx.catalog);
    }
    if (quote.breakdown.totalPaise>0 && quote.breakdown.totalPaise<100) throw new Error('Minimum payable is ₹1. Adjust applied credit.');
    const reqKey = idempotencyKey && SAAS_UUID.test(String(idempotencyKey)) ? String(idempotencyKey) : randomUUID();
    const { data, error } = await admin.rpc('saas_commercial_checkout', {
      p_tenant_id: tenantId,
      p_actor_id: actor.user.id,
      p_idempotency_key: reqKey,
      p_payload: checkoutPayload(quote, ctx.taxConfig, buyer),
    });
    if (error) throw error;


    return {
      success: true,
      reused: Boolean(data?.reused),
      checkout: data?.checkout,
      quotationNumber: data?.quotation_number || null,
      proformaNumber: data?.proforma_number || null,
    };
  } catch (err) {
    return fail(err, 'Unable to create checkout quotation.');
  }
}

export async function listTenantCheckouts(tenantId) {
  try {
    if (!SAAS_UUID.test(String(tenantId || ''))) throw new Error('Valid workspace ID is required.');
    const admin = getAdminClient();
    await billingActor(admin,tenantId);
    const { data, error } = await admin
      .from('saas_checkouts')
      .select('id,purchase_kind,status,catalog_revision,subtotal_paise,discount_paise,setup_paise,credit_paise,taxable_paise,cgst_paise,sgst_paise,igst_paise,round_off_paise,total_paise,gst_mode,buyer_type,place_of_supply_state,breakdown_json,expires_at,paid_reference,paid_method,activated_at,created_at')
      .eq('tenant_id', tenantId)
      .order('created_at', { ascending: false })
      .limit(50);
    if (error) throw error;
    return { success: true, checkouts: data || [] };
  } catch (err) {
    return fail(err, 'Unable to load checkout history.');
  }
}

export async function cancelCheckoutQuote(tenantId, checkoutId) {
  try {
    if (!SAAS_UUID.test(String(tenantId || '')) || !SAAS_UUID.test(String(checkoutId || ''))) {
      throw new Error('Valid workspace and checkout IDs are required.');
    }
    const admin = getAdminClient();
    await billingActor(admin,tenantId);
    const { data: chk, error: rErr } = await admin
      .from('saas_checkouts')
      .select('id,status,coupon_reservation_key')
      .eq('id', checkoutId)
      .eq('tenant_id', tenantId)
      .maybeSingle();
    if (rErr) throw rErr;
    if (!chk) throw new Error('Checkout not found.');
    if (!['QUOTED', 'PAYMENT_PENDING'].includes(chk.status)) {
      throw new Error(`Cannot cancel a checkout in ${chk.status} state.`);
    }
    if (chk.status !== 'QUOTED') throw new Error('Resolve the gateway payment before cancelling.');
    const {error} = await admin.from('saas_checkouts').update({status:'CANCELLED',updated_at:new Date().toISOString()})
      .eq('tenant_id',tenantId).eq('id',checkoutId).eq('status','QUOTED').select('id').single();
    if (error) throw error;
    return {success:true,message:'Quotation cancelled.'};
  } catch (err) {
    return fail(err, 'Unable to cancel checkout.');
  }
}

export async function scheduleDowngradeChange({ tenantId, selection, reason = '' }) {
  try {
    if (!SAAS_UUID.test(String(tenantId || ''))) throw new Error('Valid workspace ID is required.');
    const admin = getAdminClient();
    const actor = await billingActor(admin,tenantId);
    const ctx = await loadTenantContext(admin, tenantId);
    if (!ctx.workspace?.end) {
      throw new Error('Scheduled downgrades require an active paid M2/M3 workspace subscription.');
    }
    const verified = buildServerCheckoutQuote({catalog:ctx.catalog,catalogRevision:ctx.catalogRevision,
      selection:{...selection,timing:'renewal',purchaseKind:null},workspace:ctx.workspace,taxConfig:ctx.taxConfig});
    const targetBranchLimit=verified.workspacePayload.branchLimit;
    const cap = validateScheduledDowngradeCapacity({
      targetUsers: Number(selection?.users || 1),
      targetBranchLimit,
      activeUsersCount: ctx.activeUsersCount,
      activeBranchesCount: ctx.activeBranchesCount,
    });
    if (!cap.allowed) {
      return { success: false, blockedCapacity: true, issues: cap.issues, error: cap.issues.join(' ') };
    }
    const { data, error } = await admin.from('saas_scheduled_changes').insert({
      tenant_id: tenantId,
      workspace_item_id: ctx.workspace.id || null,
      change_kind: 'DOWNGRADE',
      status: 'SCHEDULED',
      selection_json: verified.selection,
      effective_at: ctx.workspace.end,
      resolution_note: String(reason || 'Scheduled for next renewal').trim().slice(0, 400),
      requested_by: actor.user.id,
    }).select('*').single();
    if (error) throw error;
    return { success: true, scheduled: data, message: `Downgrade scheduled for ${new Date(ctx.workspace.end).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata' })}.` };
  } catch (err) {
    return fail(err, 'Unable to schedule downgrade.');
  }
}

/**
 * Master Admin: Verify & Activate a checkout via Manual Offline Payment
 * (UPI / NEFT / RTGS / Bank Transfer / Cheque / Cash).
 * Enforces unique reference number, reason & atomic activation RPC.
 */
export async function verifyManualCheckoutPayment({
  checkoutId,
  paymentMode,
  paymentReference,
  paidAmountRupees,
  reason,
}) {
  try {
    const admin = getAdminClient();
    const actor = await requireSaasMaster(admin);
    if (!SAAS_UUID.test(String(checkoutId || ''))) throw new Error('Valid checkout ID is required.');
    const allowedModes = ['UPI', 'NEFT', 'RTGS', 'BANK_TRANSFER', 'CHEQUE', 'CASH'];
    const mode = String(paymentMode || '').trim().toUpperCase();
    if (!allowedModes.includes(mode)) throw new Error('Select a valid offline payment mode.');
    const ref = String(paymentReference || '').trim();
    if (ref.length < 4) throw new Error('Enter a valid UTR / Reference / Cheque number.');
    const cleanReason = String(reason || '').trim();
    if (cleanReason.length < 5) throw new Error('Enter an audit reason (min 5 characters).');
    const amountPaise = assertPaise(rupeesToPaise(paidAmountRupees, 'Verified amount'), 'Verified amount', { min: 100 });

    const { data, error } = await admin.rpc('saas_activate_paid_checkout', {
      p_checkout_id: checkoutId,
      p_actor_id: actor.user.id,
      p_payment_reference: ref,
      p_payment_mode: mode,
      p_verified_amount_paise: amountPaise,
      p_currency: 'INR',
      p_source_kind: 'MANUAL_OFFLINE',
      p_reason: cleanReason,
    });
    if (error) throw error;
    return {
      success: true,
      alreadyActivated: Boolean(data?.alreadyActivated),
      taxInvoiceNumber: data?.taxInvoiceNumber,
      receiptNumber: data?.receiptNumber,
      message: `Manual payment verified. Tax Invoice ${data?.taxInvoiceNumber || ''} issued & subscription activated.`,
    };
  } catch (err) {
    return fail(err, 'Manual payment verification failed.');
  }
}

export async function confirmFundedCheckout({tenantId,checkoutId}) {
  try {
    const admin=getAdminClient();
    const actor=await billingActor(admin,tenantId);
    const {data:row,error}=await admin.from('saas_checkouts').select('id,total_paise')
      .eq('id',checkoutId).eq('tenant_id',tenantId).single();
    if(error || row.total_paise!==0) throw new Error('A fully funded checkout is required.');
    const result=await admin.rpc('saas_activate_paid_checkout',{p_checkout_id:row.id,p_actor_id:actor.user.id,
      p_payment_reference:'FUNDED-'+row.id,p_payment_mode:'CREDIT_DISCOUNT',p_verified_amount_paise:0,
      p_currency:'INR',p_source_kind:'MANUAL_OFFLINE',p_reason:'Confirmed credit or coupon settlement'});
    if(result.error) throw result.error;
    return {success:true,...result.data};
  } catch(err){ return fail(err,'Settlement failed.'); }
}

export async function recordExternalRefund({checkoutId,reference,amount,reason}) {
  try {
    const admin=getAdminClient();
    const actor=await requireSaasMaster(admin);
    if (!SAAS_UUID.test(checkoutId) || !String(reference || '').trim() || !String(reason || '').trim()) throw new Error('Enter refund details.');
    const {data,error}=await admin.rpc('saas_record_refund',{p_checkout:checkoutId,p_order:null,
      p_ref:String(reference).trim().toUpperCase(),p_amount:rupeesToPaise(amount,'Refund'),
      p_actor:actor.user.id,p_reason:String(reason).trim(),p_gateway:null});
    if(error) throw error;
    return {success:true,document:data,message:'External refund and credit note recorded. No transfer initiated.'};
  } catch(e) {return fail(e);}
}

/**
 * Master Admin: Initiate a Cashfree gateway refund (only when gateway keys configured).
 */
export async function initiateCashfreeGatewayRefund({ merchantOrderId, refundAmountRupees, reason, requestId }) {
  try {
    const admin = getAdminClient();
    const actor=await requireSaasMaster(admin);
    if (!getCashfreeConfigStatus().configured) {
      throw new Error('Cashfree credentials are not configured. Use Record External Refund for manual bank transfers.');
    }
    const orderId = String(merchantOrderId || '').trim();
    const cleanReason = String(reason || '').trim();
    if (!orderId || cleanReason.length < 5) throw new Error('Order ID and reason (min 5 chars) are required.');
    const refundPaise = assertPaise(rupeesToPaise(refundAmountRupees, 'Refund amount'), 'Refund amount', { min: 100 });
    if (!SAAS_UUID.test(requestId)) throw new Error('Refund request ID required.');
    const refundId = 'RF_'+requestId.replaceAll('-','');
    const hold=await admin.rpc('saas_request_refund',{p_order:orderId,p_ref:refundId,p_amount:refundPaise,p_actor:actor.user.id,p_reason:cleanReason});
    if(hold.error) throw hold.error;
    if(hold.data.reused && hold.data.status!=='REQUESTED') return {success:true,refundId,message:'Already recorded · '+hold.data.status};
    const cfRefund = await createCashfreeRefund({
      orderId,
      refundId,
      refundAmount: refundPaise / 100,
      refundNote: cleanReason,
    });
    const saved=await admin.rpc('saas_update_refund_status',{p_order:orderId,p_ref:refundId,p_gateway:cfRefund});
    if(saved.error) throw saved.error;
    return { success: true, refundId, cfRefund, message: `Cashfree refund ${refundId} requested. Final credit note posts on webhook confirmation.` };
  } catch (e) { return fail(e, 'Gateway refund failed.'); }
}

export async function syncMasterCashfreeSettlements({ startDate = null, endDate = null } = {}) {
  try {
    const admin = getAdminClient();
    const actor = await requireSaasMaster(admin);
    if (!getCashfreeConfigStatus().configured) {
      return { success: false, error: 'Cashfree credentials are not configured on the server.' };
    }
    const payload = await fetchCashfreeSettlements({ startDate, endDate });
    const rows = Array.isArray(payload?.data) ? payload.data : (Array.isArray(payload) ? payload : []);
    if(!Array.isArray(payload?.data) && !Array.isArray(payload)) throw new Error('Unknown settlement response.');
    let synced = 0;
    for (const sRow of rows) {
      const cfId = String(sRow?.cf_settlement_id || sRow?.settlement_id || '').trim();
      if (!cfId) throw new Error('Missing settlement reference.');
      const amounts=[sRow.order_amount??sRow.gross_amount,sRow.service_charge??0,sRow.service_tax??0,
        sRow.adjustment??0,sRow.settlement_amount??sRow.net_amount].map(v=>Math.round(Number(v)*100));
      if(!amounts.every(Number.isSafeInteger)) throw new Error('Check settlement amounts for '+cfId);
      const [gross,fee,tax,adjustment,net]=amounts;
      const settled=['SUCCESS','SETTLED'].includes(String(sRow.settlement_status || sRow.status).toUpperCase());
      const agrees=gross-fee-tax+adjustment===net;
      const { error } = await admin.from('saas_settlements').upsert({
        provider: 'CASHFREE',
        cf_settlement_id: cfId,
        settlement_utr: sRow?.settlement_utr || sRow?.transfer_utr || null,
        settlement_date: sRow?.settlement_date || null,
        gross_amount_paise:gross, service_charge_paise:fee, service_tax_paise:tax,
        adjustment_paise:adjustment,net_settled_paise:net,
        status: !settled?'PENDING':agrees?'RECONCILED':'DISCREPANCY',
        reconciliation_note:agrees?null:'Gross less fees and taxes plus adjustment differs from net settlement.',
        raw_payload: sRow,
        reconciled_by: settled && agrees ? actor.user.id : null,
        reconciled_at: settled && agrees ? new Date().toISOString() : null,
      }, { onConflict: 'cf_settlement_id' });
      if (error) throw error;
      synced += 1;
    }
    return { success: true, synced, message: `Synced ${synced} settlement record(s) from Cashfree.` };
  } catch (e) { return fail(e, 'Settlement sync failed.'); }
}

export async function addMasterCreditAdjustment({ tenantId, amountRupees, entryType = 'MANUAL_ADJUSTMENT', sourceRef, reason }) {
  try {
    const admin = getAdminClient();
    const actor = await requireSaasMaster(admin);
    if (!SAAS_UUID.test(String(tenantId || ''))) throw new Error('Valid tenant UUID required.');
    const num = Number(amountRupees);
    if (!Number.isFinite(num) || num === 0) throw new Error('Enter a non-zero rupee amount (use negative for debit).');
    const amountPaise = Math.sign(num)*rupeesToPaise(Math.abs(num),'Credit');
    if ((entryType==='EXPIRY_WRITEOFF' && amountPaise>0) || (['REFUND_CREDIT','PRORATION_CREDIT'].includes(entryType) && amountPaise<0)) throw new Error('Invalid credit direction.');
    const { data, error } = await admin.rpc('saas_record_credit_adjustment', {
      p_tenant_id: tenantId,
      p_actor_id: actor.user.id,
      p_source_ref: String(sourceRef || '').trim(),
      p_entry_type: entryType,
      p_amount_paise: amountPaise,
      p_reason: String(reason || '').trim(),
      p_expires_at: null,
    });
    if (error) throw error;
    return { success: true, result: data, message: data?.duplicate ? 'Reference already recorded.' : 'Credit ledger updated.' };
  } catch (e) { return fail(e, 'Credit adjustment failed.'); }
}

export async function overrideMasterLifecycleStatus({ tenantId, status, extendDays = 0, reason }) {
  try {
    const admin = getAdminClient();
    const actor = await requireSaasMaster(admin);
    if (!SAAS_UUID.test(String(tenantId || ''))) throw new Error('Valid tenant UUID required.');
    const { data, error } = await admin.rpc('saas_set_lifecycle_status', {
      p_tenant_id: tenantId,
      p_actor_id: actor.user.id,
      p_status: String(status || '').toUpperCase(),
      p_reason: String(reason || '').trim(),
      p_extend_days: Math.max(0, Math.min(90, Math.floor(Number(extendDays || 0)))),
    });
    if (error) throw error;
    return { success: true, result: data, message: `Lifecycle updated to ${status}.` };
  } catch (e) { return fail(e, 'Lifecycle override failed.'); }
}

export async function getMasterBillingCockpit() {
  try {
    const admin = getAdminClient();
    await requireSaasMaster(admin);
    const [checkoutsRes, docsRes, ordersRes, refundsRes, settlementsRes, webhooksRes, schedRes, creditsRes, taxRes, catalogRes] = await Promise.all([
      admin.from('saas_checkouts').select('id,tenant_id,purchase_kind,status,total_paise,taxable_paise,cgst_paise,sgst_paise,igst_paise,paid_reference,paid_method,activation_error,expires_at,created_at').order('created_at', { ascending: false }).limit(150),
      admin.from('saas_billing_documents').select('id,tenant_id,doc_type,fy_code,doc_number,status,total_paise,taxable_paise,payment_mode,payment_reference,issued_at').order('issued_at', { ascending: false }).limit(200),
      admin.from('payment_gateway_orders').select('id,tenant_id,checkout_id,environment,purpose,merchant_order_id,source_invoice_number,paid_invoice_number,amount,amount_paise,status,bank_reference,payment_method,webhook_verified,settlement_error,created_at').order('created_at', { ascending: false }).limit(150),
      admin.from('saas_refunds').select('*').order('created_at', { ascending: false }).limit(100),
      admin.from('saas_settlements').select('*').order('created_at', { ascending: false }).limit(100),
      admin.from('saas_webhook_events').select('id,provider,event_type,merchant_order_id,signature_valid,processing_status,processing_note,received_at').order('received_at', { ascending: false }).limit(100),
      admin.from('saas_scheduled_changes').select('*').order('created_at', { ascending: false }).limit(100),
      admin.from('saas_credit_ledger').select('*').order('created_at', { ascending: false }).limit(100),
      admin.from('saas_tax_config').select('*').eq('id', 'DEFAULT').maybeSingle(),
      admin.from('saas_plan_versions').select('revision').eq('operation','publish')
        .lte('effective_at',new Date().toISOString()).order('revision',{ascending:false}).limit(1).maybeSingle(),
    ]);
    if (checkoutsRes.error && isMissingMigration(checkoutsRes.error)) {
      return { success: true, migrationPending: true, checkouts: [], documents: [], orders: ordersRes.data || [], refunds: [], settlements: [], webhooks: [], scheduledChanges: [], credits: [], taxConfig: null };
    }
    const failed=[checkoutsRes,docsRes,ordersRes,refundsRes,settlementsRes,webhooksRes,schedRes,creditsRes,taxRes].find(r=>r.error);
    if(failed) throw failed.error;
    const gateway = getCashfreeConfigStatus();
    return {
      success: true,
      migrationPending: false,
      readiness: {
        revision: catalogRes.data?.revision || null,
        catalogError: Boolean(catalogRes.error),
        taxIssue: sellerConfigurationIssue(taxRes.data),
        gatewayMode: gateway.checkoutMode,
        gatewayConfigured: gateway.configured,
      },
      checkouts: checkoutsRes.data || [],
      documents: docsRes.data || [],
      orders: ordersRes.data || [],
      refunds: refundsRes.data || [],
      settlements: settlementsRes.data || [],
      webhooks: webhooksRes.data || [],
      scheduledChanges: schedRes.data || [],
      credits: creditsRes.data || [],
      taxConfig: taxRes.data || null,
    };
  } catch (err) {
    return fail(err, 'Unable to load Master billing cockpit.');
  }
}
