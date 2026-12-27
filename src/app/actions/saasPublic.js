'use server';

import { headers } from 'next/headers';
import { checkRateLimit } from '@/lib/serverAuthGuard';
import { createClient as createSupabaseClient } from '@supabase/supabase-js';
import { createPlanCatalog } from '@/config/saasPlanCatalog';
import { sanitizePublicPlanCatalog } from '@/lib/saasPublicCatalog';
import { recommendPlans } from '@/lib/saasRecommendation';

function getAdminClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createSupabaseClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

export async function getPublishedPublicCatalog() {
  try {
    const admin = getAdminClient();
    if (!admin) return sanitizePublicPlanCatalog(createPlanCatalog(), { revision: 0, isPreview: true });
    const { data, error } = await admin
      .from('saas_plan_versions')
      .select('revision,catalog,effective_at')
      .eq('operation', 'publish')
      .lte('effective_at', new Date().toISOString())
      .order('revision', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error && !['42P01', 'PGRST205'].includes(error.code)) throw error;
    if (!data) return sanitizePublicPlanCatalog(createPlanCatalog(), { revision: 0, isPreview: true });
    const pub=sanitizePublicPlanCatalog(data.catalog,{revision:data.revision,effectiveAt:data.effective_at,isPreview:false});
    const {data:policy}=await admin.from('saas_trial_policies').select('trial_enabled,eligible_plan_ids,require_payment_method').eq('id','DEFAULT').maybeSingle();
    for(const p of pub.plans) p.trial=Boolean(p.trial && policy?.trial_enabled && !policy.require_payment_method && policy.eligible_plan_ids.includes(p.id));
    return pub;
  } catch {
    return sanitizePublicPlanCatalog(createPlanCatalog(), { revision: 0, isPreview: true });
  }
}

export async function runPublicPlanRecommendation(answers = {}) {
  try {
    const pub = await getPublishedPublicCatalog();
    // Reconstruct catalog object expected by recommendPlans using sanitized public data only
    const raw = {
      plans: pub.plans.map(p => ({
        id: p.id, name: p.name, rate: p.rate, branches: p.branches,
        status: 'active', visibility: 'public', trial: p.trial, badge: p.badge, access: p.access,
      })),
      rates: Object.fromEntries(pub.features.map(f => [f.code, f.rate])),
      packs: pub.packs,
      setup: pub.setupFee,
    };
    return { success: true, revision: pub.revision, isPreview: pub.isPreview, recommendation: recommendPlans(raw, answers) };
  } catch (err) {
    return { success: false, error: err?.message || 'Could not compute recommendation.' };
  }
}

export async function recordPublicEvent(eventName,consent=false){
  if(consent!==true || !['PRICING_VISIT','COMPARE_VIEW','BUILD_PLAN_VIEW','SIGNUP_STARTED'].includes(eventName)) return false;
  const ip=(await headers()).get('x-forwarded-for')?.split(',')[0] || 'unknown';
  if(!checkRateLimit('saas-view:'+ip,{maxRequests:40,windowMs:60000}).allowed) return false;
  const admin=getAdminClient();
  if(!admin) return false;
  const {error}=await admin.from('saas_funnel_events').insert({event_name:eventName,source:'public'});
  return !error;
}
