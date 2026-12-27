'use server';

import { createClient as createSupabaseClient } from '@supabase/supabase-js';
import { requireSaasTenant, SAAS_UUID } from '@/lib/saasAccess';

const ONBOARDING_STEPS = [
  ['business_profile', 'Complete business profile'],
  ['hq_branches', 'Configure HQ and branches'],
  ['departments', 'Add departments'],
  ['roles', 'Configure roles'],
  ['invite_employees', 'Invite employees'],
  ['assign_licences', 'Assign purchased licences'],
  ['attendance_setup', 'Configure attendance (if subscribed)'],
  ['crm_pipeline_setup', 'Configure CRM pipeline (if subscribed)'],
  ['comms_setup', 'Configure communication services (if subscribed)'],
  ['first_task', 'Complete first operational task'],
];

import { canOpenBilling } from '@/lib/saasTenantCenter';

const REQUIRED={attendance_setup:['ATTENDANCE'],crm_pipeline_setup:['LEADS_ONLY','LEADS_WITH_CALLING'],
  comms_setup:['WHATSAPP_OFFICIAL'],first_task:['TASK_DELEGATION']};
async function allowedSteps(admin,tenantId){
  const actor=await requireSaasTenant(admin,tenantId,{manage:true});
  if(!actor.master && (actor.role.is_approved!==true || !canOpenBilling(actor.role.role,actor.role.module_access))) throw new Error('Billing permission required.');
  const {data,error}=await admin.from('tenant_entitlements').select('module_key').eq('tenant_id',tenantId).eq('is_enabled',true);
  if(error) throw error;
  const enabled=new Set(data.map(row=>row.module_key));
  const steps=ONBOARDING_STEPS.filter(([key])=>!REQUIRED[key] || REQUIRED[key].some(code=>enabled.has(code)));
  return {actor,steps};
}
const VALID_KEYS = new Set(ONBOARDING_STEPS.map(([k]) => k));

function getAdminClient() {
  return createSupabaseClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export async function getTenantOnboardingProgress(tenantId) {
  try {
    if (!SAAS_UUID.test(String(tenantId || ''))) throw new Error('Valid workspace ID required.');
    const admin = getAdminClient();
    const {steps:available}=await allowedSteps(admin,tenantId);
    const { data, error } = await admin
      .from('saas_onboarding_progress')
      .select('step_key,status,completed_at')
      .eq('tenant_id', tenantId);
    if (error && ['42P01', 'PGRST205'].includes(error.code)) {
      return {
        success: true,
        migrationPending: true,
        percent: 0,
        steps: available.map(([key, label]) => ({ key, label, status: 'PENDING', completed_at: null })),
      };
    }
    if (error) throw error;
    const byKey = new Map((data || []).map(r => [r.step_key, r]));
    const steps = available.map(([key, label]) => ({
      key,
      label,
      status: byKey.get(key)?.status || 'PENDING',
      completed_at: byKey.get(key)?.completed_at || null,
    }));
    const done = steps.filter(s => s.status === 'COMPLETED' || s.status === 'SKIPPED').length;
    return { success: true, migrationPending: false, percent: Math.round((done / steps.length) * 100), steps };
  } catch (err) {
    return { success: false, error: err?.message || 'Unable to load onboarding progress.' };
  }
}

export async function updateTenantOnboardingStep({ tenantId, stepKey, status = 'COMPLETED' }) {
  try {
    if (!SAAS_UUID.test(String(tenantId || ''))) throw new Error('Valid workspace ID required.');
    if (!VALID_KEYS.has(stepKey)) throw new Error('Unknown onboarding step.');
    if (!['PENDING', 'COMPLETED', 'SKIPPED'].includes(status)) throw new Error('Invalid status.');
    const admin = getAdminClient();
    const {actor,steps}=await allowedSteps(admin,tenantId);
    if(!steps.some(([key])=>key===stepKey)) throw new Error('Step outside subscription.');
    const nowIso = new Date().toISOString();
    const { error } = await admin.from('saas_onboarding_progress').upsert({
      tenant_id: tenantId,
      step_key: stepKey,
      status,
      completed_by: status === 'COMPLETED' ? actor.user.id : null,
      completed_at: status === 'COMPLETED' ? nowIso : null,
      updated_at: nowIso,
    }, { onConflict: 'tenant_id,step_key' });
    if (error) throw error;
    return { success: true };
  } catch (err) {
    return { success: false, error: err?.message || 'Unable to save onboarding step.' };
  }
}
