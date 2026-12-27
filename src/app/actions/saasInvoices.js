'use server';

import { createClient as createSupabaseClient } from '@supabase/supabase-js';
import { requireSaasMaster, requireSaasTenant, SAAS_UUID } from '@/lib/saasAccess';
import { canOpenBilling } from '@/lib/saasTenantCenter';
import { validateGstin, resolveStateCodeFromName } from '@/lib/saasMoney';

function getAdminClient() {
  return createSupabaseClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY,
    { auth: { persistSession: false, autoRefreshToken: false } }
  );
}

const isMissing = err => ['42P01', '42883', 'PGRST202', 'PGRST205'].includes(err?.code);

export async function listBillingDocuments(tenantId) {
  try {
    if (!SAAS_UUID.test(String(tenantId || ''))) throw new Error('Valid workspace ID is required.');
    const admin = getAdminClient();
    const actor = await requireSaasTenant(admin,tenantId,{manage:true});
    if (!actor.master && (!canOpenBilling(actor.role.role,actor.role.module_access) || actor.role.is_approved !== true)) throw new Error('Billing permission required.');
    const { data, error } = await admin
      .from('saas_billing_documents')
      .select('id,doc_type,fy_code,doc_number,status,buyer_type,gst_mode,gst_rate,place_of_supply_state,hsn_sac,subtotal_paise,discount_paise,credit_paise,taxable_paise,cgst_paise,sgst_paise,igst_paise,round_off_paise,total_paise,payment_mode,payment_reference,period_start,period_end,issued_at')
      .eq('tenant_id', tenantId)
      .order('issued_at', { ascending: false })
      .limit(150);
    if (error) {
      if (isMissing(error)) return { success: true, migrationPending: true, documents: [] };
      throw error;
    }
    return { success: true, migrationPending: false, documents: data || [] };
  } catch (err) {
    return { success: false, error: err?.message || 'Unable to load billing documents.', documents: [] };
  }
}

export async function getSaasTaxConfig() {
  try {
    const admin = getAdminClient();
    await requireSaasMaster(admin);
    const { data, error } = await admin.from('saas_tax_config').select('*').eq('id', 'DEFAULT').maybeSingle();
    if (error) {
      if (isMissing(error)) return { success: true, migrationPending: true, config: null };
      throw error;
    }
    return { success: true, migrationPending: false, config: data };
  } catch (err) {
    return { success: false, error: err?.message || 'Unable to load GST configuration.' };
  }
}

export async function updateSaasTaxConfig(payload = {}) {
  try {
    const admin = getAdminClient();
    const actor = await requireSaasMaster(admin);
    const gstinCheck = validateGstin(payload.seller_gstin || '');
    if (!gstinCheck.valid) throw new Error('Invalid seller GSTIN format.');
    const state=resolveStateCodeFromName(payload.seller_state_code || gstinCheck.stateCode);
    if (payload.gst_enabled === true && (!state || !gstinCheck.value || gstinCheck.stateCode !== state || !String(payload.seller_address || '').trim())) {
      throw new Error('Enter the registered seller address, GSTIN and matching state code before enabling GST.');
    }
    const rate = Number(payload.default_gst_rate ?? 18);
    if (!Number.isFinite(rate) || rate < 0 || rate > 28) throw new Error('GST rate must be between 0% and 28%.');

    const update = {
      gst_enabled: payload.gst_enabled === true,
      default_gst_rate: rate,
      default_hsn_sac: String(payload.default_hsn_sac || '998314').trim().slice(0, 16),
      setup_hsn_sac: String(payload.setup_hsn_sac || '998313').trim().slice(0, 16),
      usage_hsn_sac: String(payload.usage_hsn_sac || '998429').trim().slice(0, 16),
      seller_legal_name: String(payload.seller_legal_name || 'SUPUJA CREATIONS').trim().slice(0, 160),
      seller_trade_name: String(payload.seller_trade_name || 'SPC Workspace').trim().slice(0, 160),
      seller_gstin: gstinCheck.value,
      seller_pan: String(payload.seller_pan || '').trim().toUpperCase().slice(0, 20),
      seller_state_code: String(payload.seller_state_code || gstinCheck.stateCode || '').trim().slice(0, 4),
      seller_state_name: String(payload.seller_state_name || '').trim().slice(0, 80),
      seller_address: String(payload.seller_address || '').trim().slice(0, 300),
      seller_pincode: String(payload.seller_pincode || '').trim().slice(0, 12),
      seller_email: String(payload.seller_email || '').trim().slice(0, 120),
      seller_phone: String(payload.seller_phone || '').trim().slice(0, 30),
      bank_account_name: String(payload.bank_account_name || '').trim().slice(0, 120),
      bank_name: String(payload.bank_name || '').trim().slice(0, 120),
      bank_account_number: String(payload.bank_account_number || '').trim().slice(0, 50),
      bank_ifsc: String(payload.bank_ifsc || '').trim().toUpperCase().slice(0, 20),
      upi_vpa: String(payload.upi_vpa || '').trim().slice(0, 120),
      round_off_enabled: payload.round_off_enabled !== false,
      invoice_prefix: String(payload.invoice_prefix || 'SPC').trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10) || 'SPC',
      credit_policy: ['NEVER_EXPIRE', 'EXPIRE_NEXT_FY', 'EXPIRE_12_MONTHS', 'MANUAL_ONLY'].includes(payload.credit_policy)
        ? payload.credit_policy
        : 'EXPIRE_NEXT_FY',
      updated_by: actor.user.id,
      updated_at: new Date().toISOString(),
    };

    const { data, error } = await admin
      .from('saas_tax_config')
      .update(update)
      .eq('id', 'DEFAULT')
      .select('*')
      .single();
    if (error) throw error;
    return { success: true, config: data, message: 'GST & seller invoice configuration updated.' };
  } catch (err) {
    return { success: false, error: err?.message || 'Unable to save GST configuration.' };
  }
}
