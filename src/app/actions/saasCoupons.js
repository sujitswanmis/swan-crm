'use server';

import { createClient as createSupabaseClient } from '@supabase/supabase-js';
import { requireSaasMaster, requireSaasTenant, SAAS_UUID } from '@/lib/saasAccess';
import { evaluateCouponEligibility } from '@/lib/saasCoupons';
import { rupeesToPaise } from '@/lib/saasMoney';

function getAdminClient() {
  return createSupabaseClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
const isMissing = e => ['42P01', '42883', 'PGRST202', 'PGRST205'].includes(e?.code);

export async function listMasterCoupons() {
  try {
    const admin = getAdminClient();
    await requireSaasMaster(admin);
    const { data, error } = await admin.from('saas_coupons').select('*').order('created_at', { ascending: false }).limit(150);
    if (error) return isMissing(error) ? { success: true, migrationPending: true, coupons: [] } : { success: false, error: error.message, coupons: [] };
    return { success: true, migrationPending: false, coupons: data || [] };
  } catch (err) {
    return { success: false, error: err?.message || 'Unable to load coupons.', coupons: [] };
  }
}

export async function saveMasterCoupon(payload = {}) {
  try {
    const admin = getAdminClient();
    const actor = await requireSaasMaster(admin);
    const code = String(payload.code || '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
    if (code.length < 2 || code.length > 40) throw new Error('Coupon code must be 2–40 characters (A-Z, 0-9, -, _).');
    const displayName = String(payload.display_name || code).trim().slice(0, 120);
    const allowedTypes = [
      'PERCENT', 'FIXED_PAISE', 'FIRST_PURCHASE', 'RENEWAL', 'PLAN_SPECIFIC',
      'MODULE_SPECIFIC', 'BRANCH_PACK', 'SETUP_WAIVER', 'FREE_MONTHS',
      'FREE_USERS', 'FREE_BRANCHES', 'PROMO_PRICE', 'ENTERPRISE_OFFER',
    ];
    const couponType = allowedTypes.includes(payload.coupon_type) ? payload.coupon_type : 'PERCENT';
    const pct = Math.min(100, Math.max(0, Number(payload.discount_percent || 0)));
    const fixedPaise = payload.discount_rupees ? rupeesToPaise(payload.discount_rupees, 'Discount amount') : Math.max(0, Math.floor(Number(payload.discount_paise || 0)));
    const maxPaise = payload.max_discount_rupees ? rupeesToPaise(payload.max_discount_rupees, 'Max discount') : (payload.max_discount_paise != null ? Math.max(0, Math.floor(Number(payload.max_discount_paise))) : null);

    const record = {
      code,
      display_name: displayName,
      description: String(payload.description || '').trim().slice(0, 400) || null,
      coupon_type: couponType,
      discount_percent: ['FIXED_PAISE','SETUP_WAIVER','FREE_MONTHS','FREE_USERS','FREE_BRANCHES'].includes(couponType) ? 0 : pct,
      eligible_plan_ids: payload.eligible_plan_ids || null,
      eligible_cycles: payload.eligible_cycles || null,
      eligible_module_codes: payload.eligible_module_codes || null,
      eligible_tenant_ids: payload.eligible_tenant_ids || null,
      discount_paise: fixedPaise,
      max_discount_paise: maxPaise,
      bonus_months: Math.max(0, Math.min(24, Math.floor(Number(payload.bonus_months || 0)))),
      bonus_users: Math.max(0, Math.min(500, Math.floor(Number(payload.bonus_users || 0)))),
      bonus_branches: Math.max(0, Math.min(100, Math.floor(Number(payload.bonus_branches || 0)))),
      min_users: Math.max(1, Math.floor(Number(payload.min_users || 1))),
      min_amount_paise: payload.min_amount_rupees ? rupeesToPaise(payload.min_amount_rupees, 'Min amount') : 0,
      total_redemption_limit: payload.total_redemption_limit ? Math.max(1, Math.floor(Number(payload.total_redemption_limit))) : null,
      per_tenant_limit: Math.max(1, Math.floor(Number(payload.per_tenant_limit || 1))),
      new_customers_only: couponType === 'FIRST_PURCHASE' || payload.new_customers_only === true,
      existing_customers_only: payload.existing_customers_only === true,
      applies_to_setup: payload.applies_to_setup === true,
      applies_to_usage: payload.applies_to_usage === true,
      allow_stacking: payload.allow_stacking === true,
      is_active: payload.is_active !== false,
      starts_at: payload.starts_at || new Date().toISOString(),
      expires_at: payload.expires_at || null,
      created_by: actor.user.id,
      updated_at: new Date().toISOString(),
    };
    const { data, error } = await admin.from('saas_coupons').upsert(record, { onConflict: 'code' }).select('*').single();
    if (error) throw error;
    return { success: true, coupon: data, message: `Coupon ${code} saved.` };
  } catch (err) {
    return { success: false, error: err?.message || 'Unable to save coupon.' };
  }
}

export async function validateCouponForTenant({ tenantId = null, code, selection = {}, recurringAfterCyclePaise = 0, setupPaise = 0, usagePaise = 0 }) {
  try {
    const admin = getAdminClient();
    if (!SAAS_UUID.test(String(tenantId))) throw new Error('Valid tenant required.');
    let isNewCustomer = true;
    if (tenantId && SAAS_UUID.test(String(tenantId))) {
      await requireSaasTenant(admin, tenantId, { manage: true });
      const { count, error: historyError } = await admin.from('saas_checkouts').select('id', { count: 'exact', head: true }).eq('tenant_id', tenantId).eq('status', 'ACTIVATED').neq('purchase_kind','WALLET_TOPUP');
      if (historyError) throw historyError;
      isNewCustomer = (count || 0) === 0;
    }
    const cleanCode = String(code || '').trim().toUpperCase();
    const { data: coupon, error } = await admin.from('saas_coupons').select('*').eq('code', cleanCode).maybeSingle();
    if (error) return isMissing(error) ? { success: false, error: 'Coupon system (migration 85) is pending.' } : { success: false, error: error.message };
    const result = evaluateCouponEligibility({ coupon, selection, recurringAfterCyclePaise, setupPaise, usagePaise, isNewCustomer, tenantId });
    return { success: result.valid, ...result };
  } catch (err) {
    return { success: false, valid: false, error: err?.message || 'Could not validate coupon.' };
  }
}
