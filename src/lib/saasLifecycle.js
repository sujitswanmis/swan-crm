import { istDayNumber } from '@/lib/saasMoney';

export const LIFECYCLE_STATES = [
  'TRIAL', 'ACTIVE', 'EXPIRING_SOON', 'GRACE_PERIOD',
  'EXPIRED', 'SUSPENDED', 'CANCELLED', 'REACTIVATED',
];

export const DEFAULT_LIFECYCLE_POLICY = {
  grace_period_days: 7,
  reminder_offsets_days: [30, 15, 7, 3, 1, 0, -3, -7],
  auto_generate_renewal_days_before: 7,
  payment_due_days: 7,
  max_temp_extension_days: 15,
  auto_renewal_enabled: false,
  reminder_notifications_enabled: false,
};

/**
 * Evaluates a tenant's authoritative IST subscription lifecycle state.
 * Never deletes data or deactivates employees automatically.
 */
export function evaluateLifecycleState({
  tenantStatus = 'ACTIVE',
  subscriptionStatus = 'ACTIVE',
  validUntil = null,
  policy = DEFAULT_LIFECYCLE_POLICY,
  now = new Date(),
}) {
  const tStat = String(tenantStatus || '').toUpperCase();
  const sStat = String(subscriptionStatus || '').toUpperCase();

  if (tStat === 'SUSPENDED' || sStat === 'SUSPENDED') {
    return { state: 'SUSPENDED', daysRemaining: 0, inGracePeriod: false, billingAccessAllowed: true, serviceBlocked: true };
  }
  if (tStat === 'CANCELLED' || sStat === 'CANCELLED') {
    return { state: 'CANCELLED', daysRemaining: 0, inGracePeriod: false, billingAccessAllowed: true, serviceBlocked: true };
  }
  if (!validUntil) {
    return { state: sStat === 'TRIAL' ? 'TRIAL' : 'ACTIVE', daysRemaining: null, inGracePeriod: false, billingAccessAllowed: true, serviceBlocked: false };
  }

  const endMs = Date.parse(validUntil);
  if (!Number.isFinite(endMs)) {
    return { state: 'ACTIVE', daysRemaining: null, inGracePeriod: false, billingAccessAllowed: true, serviceBlocked: false };
  }

  const daysRemaining = istDayNumber(endMs) - istDayNumber(now);
  const graceDays = Math.max(0, Number(policy?.grace_period_days ?? 7));

  if (daysRemaining > 15) {
    return {
      state: sStat === 'TRIAL' || tStat === 'TRIAL' ? 'TRIAL' : (sStat === 'REACTIVATED' ? 'REACTIVATED' : 'ACTIVE'),
      daysRemaining,
      inGracePeriod: false,
      billingAccessAllowed: true,
      serviceBlocked: false,
    };
  }
  if (daysRemaining >= 0) {
    return {
      state: sStat === 'TRIAL' || tStat === 'TRIAL' ? 'TRIAL' : 'EXPIRING_SOON',
      daysRemaining,
      inGracePeriod: false,
      billingAccessAllowed: true,
      serviceBlocked: false,
    };
  }
  if (Math.abs(daysRemaining) <= graceDays) {
    return {
      state: 'GRACE_PERIOD',
      daysRemaining,
      graceDaysLeft: graceDays - Math.abs(daysRemaining),
      inGracePeriod: true,
      billingAccessAllowed: true,
      serviceBlocked: false,
    };
  }
  return {
    state: 'EXPIRED',
    daysRemaining,
    inGracePeriod: false,
    billingAccessAllowed: true,
    serviceBlocked: true,
  };
}

export function getDueReminderOffset(daysRemaining, offsets = DEFAULT_LIFECYCLE_POLICY.reminder_offsets_days) {
  if (daysRemaining === null || !Array.isArray(offsets)) return null;
  return offsets.includes(daysRemaining) ? daysRemaining : null;
}

export function validateScheduledDowngradeCapacity({ targetUsers, targetBranchLimit, activeUsersCount, activeBranchesCount }) {
  const issues = [];
  if (Number.isInteger(targetUsers) && activeUsersCount > targetUsers) {
    issues.push(`Active users (${activeUsersCount}) exceed target seat limit (${targetUsers}).`);
  }
  if (targetBranchLimit !== null && targetBranchLimit !== undefined && activeBranchesCount > targetBranchLimit) {
    issues.push(`Active branches (${activeBranchesCount}) exceed target branch limit (${targetBranchLimit}).`);
  }
  return { allowed: issues.length === 0, issues };
}
