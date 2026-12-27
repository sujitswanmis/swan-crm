import { assertPaise, percentOfPaise } from '@/lib/saasMoney';

/**
 * Server-side Coupon Validator & Discount Calculator (Integer Paise).
 * Default Commercial Rules:
 * - Billing-cycle discount applies first (passed in via recurringAfterCyclePaise).
 * - Only 1 coupon per checkout unless allow_stacking is explicitly configured.
 * - Setup & metered usage excluded unless explicitly enabled on coupon.
 * - Discount can never push payable below ₹0.
 */
export function evaluateCouponEligibility({
  coupon,
  selection = {},
  recurringAfterCyclePaise = 0,
  setupPaise = 0,
  usagePaise = 0,
  isNewCustomer = true,
  tenantId = null,
  alreadyStacked = false,
  now = new Date(),
}) {
  if (!coupon || coupon.is_active !== true) {
    return { valid: false, reason: 'Coupon code is invalid or inactive.', discountPaise: 0 };
  }
  if (alreadyStacked && coupon.allow_stacking !== true) {
    return { valid: false, reason: 'Coupon stacking is not allowed for this offer.', discountPaise: 0 };
  }
  if (coupon.starts_at && Date.parse(coupon.starts_at) > now.getTime()) {
    return { valid: false, reason: 'This coupon is not active yet.', discountPaise: 0 };
  }
  if (coupon.expires_at && Date.parse(coupon.expires_at) <= now.getTime()) {
    return { valid: false, reason: 'This coupon has expired.', discountPaise: 0 };
  }
  const reject = reason => ({ valid:false, reason, discountPaise:0 });
  if (coupon.requires_approval) return reject('This offer requires approval.');
  if (coupon.coupon_type === 'FIRST_PURCHASE' && !isNewCustomer) return reject('First purchase only.');
  if (coupon.coupon_type === 'RENEWAL' && selection.purchaseKind !== 'RENEWAL') return reject('Renewals only.');
  if (coupon.eligible_module_codes?.length && !coupon.eligible_module_codes.some(c => selection.modules?.includes(c))) return reject('Required module missing.');
  if (coupon.new_customers_only && !isNewCustomer) {
    return { valid: false, reason: 'This coupon is valid for new customers only.', discountPaise: 0 };
  }
  if (coupon.existing_customers_only && isNewCustomer) {
    return { valid: false, reason: 'This coupon is valid for existing customers only.', discountPaise: 0 };
  }
  if (Array.isArray(coupon.eligible_tenant_ids) && coupon.eligible_tenant_ids.length > 0 && (!tenantId || !coupon.eligible_tenant_ids.includes(tenantId))) {
    return { valid: false, reason: 'This coupon is not eligible for your workspace.', discountPaise: 0 };
  }
  if (Array.isArray(coupon.eligible_plan_ids) && coupon.eligible_plan_ids.length > 0 && !coupon.eligible_plan_ids.includes(selection.planId)) {
    return { valid: false, reason: 'This coupon does not apply to the selected plan.', discountPaise: 0 };
  }
  if (Array.isArray(coupon.eligible_cycles) && coupon.eligible_cycles.length > 0 && !coupon.eligible_cycles.includes(Number(selection.months))) {
    return { valid: false, reason: 'This coupon does not apply to the selected billing cycle.', discountPaise: 0 };
  }
  if (Number(selection.users || 1) < Number(coupon.min_users || 1)) {
    return { valid: false, reason: `Minimum ${coupon.min_users} users required for this coupon.`, discountPaise: 0 };
  }

  let eligibleBase = assertPaise(recurringAfterCyclePaise, 'Recurring base');
  if (coupon.applies_to_setup === true) eligibleBase += assertPaise(setupPaise, 'Setup base');
  if (coupon.applies_to_usage === true) eligibleBase += assertPaise(usagePaise, 'Usage base');

  if (eligibleBase < Number(coupon.min_amount_paise || 0)) {
    return { valid: false, reason: 'Minimum purchase amount not met for this coupon.', discountPaise: 0 };
  }

  let discountPaise = 0;
  if (coupon.coupon_type === 'FIXED_PAISE') {
    discountPaise = Number(coupon.discount_paise || 0);
  } else if (coupon.coupon_type === 'SETUP_WAIVER') {
    discountPaise = assertPaise(setupPaise, 'Setup fee');
  } else if (Number(coupon.discount_percent || 0) > 0) {
    discountPaise = percentOfPaise(eligibleBase, Number(coupon.discount_percent));
  } else if (Number(coupon.discount_paise || 0) > 0) {
    discountPaise = Number(coupon.discount_paise);
  }

  if (coupon.max_discount_paise != null && discountPaise > Number(coupon.max_discount_paise)) {
    discountPaise = Number(coupon.max_discount_paise);
  }
  if (coupon.coupon_type === 'SETUP_WAIVER' && !coupon.applies_to_setup) eligibleBase += setupPaise;
  // Never reduce payable below ₹0
  discountPaise = Math.max(0, Math.min(eligibleBase, discountPaise));

  return {
    valid: true,
    couponCode: coupon.code,
    discountPaise,
    bonusMonths: Number(coupon.bonus_months || 0),
    bonusUsers: Number(coupon.bonus_users || 0),
    bonusBranches: Number(coupon.bonus_branches || 0),
    eligibleBasePaise: eligibleBase,
    finalPayableBeforeTaxPaise: Math.max(0, recurringAfterCyclePaise + setupPaise + usagePaise - discountPaise),
  };
}
