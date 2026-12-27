import { assertPaise } from '@/lib/saasMoney';

export const ALLOWED_USAGE_SERVICES = new Set([
  'CLOUD_CALLING_MIN',
  'WHATSAPP_CONVERSATION',
  'AI_CHAT_1K_TOKENS',
  'AI_VOICE_MIN',
  'SMS_SEGMENT',
  'EMAIL_SENT',
  'STORAGE_GB_MONTH',
]);

/**
 * Computes billable usage charge strictly when Master Admin has approved & enabled the rate.
 * Unconfirmed rates never generate phantom charges.
 */
export function computeBillableUsagePaise({ rateRow, units, consumedQuotaThisMonth = 0 }) {
  if (!rateRow || !ALLOWED_USAGE_SERVICES.has(rateRow.service_code)) {
    throw new Error('Unknown usage service code.');
  }
  if (rateRow.is_enabled !== true) {
    throw new Error(`Usage billing for ${rateRow.display_name || rateRow.service_code} is disabled until rates are commercially approved.`);
  }
  const safeUnits = Number(units);
  if (!Number.isFinite(safeUnits) || safeUnits <= 0) {
    throw new Error('Usage units must be a positive number.');
  }
  const included = Math.max(0, Number(rateRow.included_monthly_quota || 0));
  const usedBefore = Math.max(0, Number(consumedQuotaThisMonth || 0));
  const remainingQuota = Math.max(0, included - usedBefore);
  const billableUnits = Math.max(0, safeUnits - remainingQuota);
  const sellPaise = assertPaise(Number(rateRow.selling_price_paise || 0), 'Selling price');
  const costPaise = assertPaise(Number(rateRow.provider_cost_paise || 0), 'Provider cost');

  return {
    totalUnits: safeUnits,
    quotaCoveredUnits: safeUnits - billableUnits,
    billableUnits,
    chargePaise: Math.round(billableUnits * sellPaise),
    providerCostPaise: Math.round(safeUnits * costPaise),
  };
}

export function isWalletLow(wallet) {
  if (!wallet) return false;
  return Number(wallet.balance_paise || 0) <= Number(wallet.low_balance_threshold_paise ?? 50000);
}
