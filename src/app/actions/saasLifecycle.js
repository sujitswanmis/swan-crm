'use server';

import { createClient as createSupabaseClient } from '@supabase/supabase-js';
import { requireSaasMaster, requireSaasTenant, SAAS_UUID } from '@/lib/saasAccess';
import { DEFAULT_LIFECYCLE_POLICY, evaluateLifecycleState } from '@/lib/saasLifecycle';

function getAdminClient() {
  return createSupabaseClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY,
    { auth: { persistSession: false, autoRefreshToken: false } }
  );
}

const isMissing = err => ['42P01', '42883', 'PGRST202', 'PGRST205'].includes(err?.code);

export async function getTenantLifecycleStatus(tenantId) {
  try {
    if (!SAAS_UUID.test(String(tenantId || ''))) throw new Error('Valid workspace ID is required.');
    const admin = getAdminClient();
    await requireSaasTenant(admin, tenantId);
    const [{ data: tenant }, { data: sub }, { data: policyRow }, { data: consent }] = await Promise.all([
      admin.from('tenants').select('id,status').eq('id', tenantId).maybeSingle(),
      admin.from('tenant_subscriptions').select('status,valid_until,plan_name,billing_cycle').eq('tenant_id', tenantId).order('created_at', { ascending: false }).limit(1).maybeSingle(),
      admin.from('saas_lifecycle_policies').select('*').eq('id', 'DEFAULT').maybeSingle(),
      admin.from('saas_auto_renewal_consents').select('consented,mandate_provider,updated_at').eq('tenant_id', tenantId).maybeSingle(),
    ]);
    const policy = policyRow ? { ...DEFAULT_LIFECYCLE_POLICY, ...policyRow } : DEFAULT_LIFECYCLE_POLICY;
    const status = evaluateLifecycleState({
      tenantStatus: tenant?.status,
      subscriptionStatus: sub?.status,
      validUntil: sub?.valid_until,
      policy,
    });
    return {
      success: true,
      lifecycle: status,
      autoRenewalConsented: Boolean(consent?.consented),
      policy: { grace_period_days: policy.grace_period_days, reminder_offsets_days: policy.reminder_offsets_days },
    };
  } catch (err) {
    return { success: false, error: err?.message || 'Unable to evaluate lifecycle status.' };
  }
}

export async function setTenantAutoRenewalConsent(tenantId, consented = false) {
  try {
    if (!SAAS_UUID.test(String(tenantId || ''))) throw new Error('Valid workspace ID is required.');
    const admin = getAdminClient();
    const actor = await requireSaasTenant(admin, tenantId, { manage: true });
    const nowIso = new Date().toISOString();
    const { data, error } = await admin
      .from('saas_auto_renewal_consents')
      .upsert({
        tenant_id: tenantId,
        consented: consented === true,
        mandate_provider: consented ? 'NONE' : 'NONE',
        consented_by: consented ? actor.user.id : null,
        consented_at: consented ? nowIso : null,
        revoked_at: consented ? null : nowIso,
        updated_at: nowIso,
      }, { onConflict: 'tenant_id' })
      .select('*')
      .single();
    if (error) {
      if (isMissing(error)) return { success: false, migrationPending: true, error: 'Lifecycle migration 84 is pending.' };
      throw error;
    }
    return { success: true, consent: data, message: consented ? 'Auto-renewal preference saved. No debit occurs without an active mandate.' : 'Auto-renewal consent revoked.' };
  } catch (err) {
    return { success: false, error: err?.message || 'Unable to update auto-renewal consent.' };
  }
}

export async function getMasterLifecyclePolicy() {
  try {
    const admin = getAdminClient();
    await requireSaasMaster(admin);
    const { data, error } = await admin.from('saas_lifecycle_policies').select('*').eq('id', 'DEFAULT').maybeSingle();
    if (error) {
      if (isMissing(error)) return { success: true, migrationPending: true, policy: DEFAULT_LIFECYCLE_POLICY };
      throw error;
    }
    return { success: true, migrationPending: false, policy: data || DEFAULT_LIFECYCLE_POLICY };
  } catch (err) {
    return { success: false, error: err?.message || 'Unable to load lifecycle policy.' };
  }
}

export async function updateMasterLifecyclePolicy(payload = {}) {
  try {
    const admin = getAdminClient();
    const actor = await requireSaasMaster(admin);
    const graceDays = Number(payload.grace_period_days ?? 7);
    if (!Number.isInteger(graceDays) || graceDays < 0 || graceDays > 90) throw new Error('Grace period must be 0–90 days.');
    const offsets = Array.isArray(payload.reminder_offsets_days)
      ? payload.reminder_offsets_days.map(Number).filter(n => Number.isInteger(n) && n >= -60 && n <= 90)
      : DEFAULT_LIFECYCLE_POLICY.reminder_offsets_days;
    const { data, error } = await admin
      .from('saas_lifecycle_policies')
      .update({
        grace_period_days: graceDays,
        reminder_offsets_days: [...new Set(offsets)].sort((a, b) => b - a),
        auto_generate_renewal_days_before: Math.min(60, Math.max(1, Number(payload.auto_generate_renewal_days_before ?? 7))),
        payment_due_days: Math.min(60, Math.max(1, Number(payload.payment_due_days ?? 7))),
        max_temp_extension_days: Math.min(90, Math.max(1, Number(payload.max_temp_extension_days ?? 15))),
        auto_renewal_enabled: payload.auto_renewal_enabled === true,
        reminder_notifications_enabled: payload.reminder_notifications_enabled === true,
        updated_by: actor.user.id,
        updated_at: new Date().toISOString(),
      })
      .eq('id', 'DEFAULT')
      .select('*')
      .single();
    if (error) throw error;
    return { success: true, policy: data, message: 'Lifecycle policy updated.' };
  } catch (err) {
    return { success: false, error: err?.message || 'Unable to update lifecycle policy.' };
  }
}
