'use server';
import { canOpenBilling } from '@/lib/saasTenantCenter';

import { createClient as createSupabaseClient } from '@supabase/supabase-js';
import { requireSaasMaster, requireSaasTenant, SAAS_UUID } from '@/lib/saasAccess';
import { assertPaise, rupeesToPaise } from '@/lib/saasMoney';
import { ALLOWED_USAGE_SERVICES, isWalletLow } from '@/lib/saasUsageBilling';

function getAdminClient() {
  return createSupabaseClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY,
    { auth: { persistSession: false, autoRefreshToken: false } }
  );
}

const isMissing = err => ['42P01', '42883', 'PGRST202', 'PGRST205'].includes(err?.code);

export async function getTenantUsageWallet(tenantId) {
  try {
    if (!SAAS_UUID.test(String(tenantId || ''))) throw new Error('Valid workspace ID is required.');
    const admin = getAdminClient();
    const actor=await requireSaasTenant(admin,tenantId,{manage:true});
    if (!actor.master && (!canOpenBilling(actor.role.role,actor.role.module_access) || actor.role.is_approved !== true)) throw new Error('Billing permission required.');
    const [{ data: wallet, error: wErr }, { data: txns }, { data: rates }] = await Promise.all([
      admin.from('saas_usage_wallets').select('*').eq('tenant_id', tenantId).maybeSingle(),
      admin.from('saas_usage_wallet_txns').select('id,txn_type,reason,amount_paise,created_at').eq('tenant_id', tenantId).order('created_at', { ascending: false }).limit(100),
      admin.from('saas_usage_rates').select('service_code,display_name,unit_label,included_monthly_quota,selling_price_paise,is_enabled').order('service_code'),
    ]);
    if (wErr && isMissing(wErr)) {
      return { success: true, migrationPending: true, wallet: null, lowBalance: false, transactions: [], rates: [] };
    }
    if (wErr) throw wErr;
    return {
      success: true,
      migrationPending: false,
      wallet: wallet || { tenant_id: tenantId, balance_paise: 0, low_balance_threshold_paise: 50000, hard_stop_enabled: true },
      lowBalance: isWalletLow(wallet),
      transactions: txns || [],
      rates: rates || [],
    };
  } catch (err) {
    return { success: false, error: err?.message || 'Unable to load usage wallet.' };
  }
}

export async function listMasterUsageRates() {
  try {
    const admin = getAdminClient();
    await requireSaasMaster(admin);
    const { data, error } = await admin.from('saas_usage_rates').select('*').order('service_code');
    if (error) {
      if (isMissing(error)) return { success: true, migrationPending: true, rates: [] };
      throw error;
    }
    return { success: true, migrationPending: false, rates: data || [] };
  } catch (err) {
    return { success: false, error: err?.message || 'Unable to load usage rates.' };
  }
}

export async function updateMasterUsageRate({
  serviceCode,
  includedMonthlyQuota = 0,
  providerCostRupees = 0,
  sellingPriceRupees = 0,
  isEnabled = false,
  notes = '',
}) {
  try {
    const admin = getAdminClient();
    const actor = await requireSaasMaster(admin);
    if (!ALLOWED_USAGE_SERVICES.has(serviceCode)) throw new Error('Invalid usage service code.');
    const costPaise = assertPaise(rupeesToPaise(providerCostRupees, 'Provider cost'), 'Provider cost');
    const sellPaise = assertPaise(rupeesToPaise(sellingPriceRupees, 'Selling price'), 'Selling price');
    if (isEnabled && sellPaise <= 0) {
      throw new Error('Set an approved selling price (> ₹0) before enabling metered billing.');
    }
    const { data, error } = await admin
      .from('saas_usage_rates')
      .update({
        included_monthly_quota: Math.max(0, Number(includedMonthlyQuota || 0)),
        provider_cost_paise: costPaise,
        selling_price_paise: sellPaise,
        is_enabled: isEnabled === true,
        notes: String(notes || '').trim().slice(0, 400),
        updated_by: actor.user.id,
        updated_at: new Date().toISOString(),
      })
      .eq('service_code', serviceCode)
      .select('*')
      .single();
    if (error) throw error;
    return { success: true, rate: data, message: `${data.display_name} usage rate saved.` };
  } catch (err) {
    return { success: false, error: err?.message || 'Unable to update usage rate.' };
  }
}
