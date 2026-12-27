'use server';

import { createClient as createSupabaseClient } from '@supabase/supabase-js';
import { requireSaasMaster } from '@/lib/saasAccess';
import { computeSaasMetrics } from '@/lib/saasAnalytics';

import { filterMetrics } from '@/lib/saasGrowth';

async function allRows(admin,table,fields,workspace=false) {
  const rows=[];
  for (;;) {
    let query=admin.from(table).select(fields).order('id').range(rows.length,rows.length+499);
    if(workspace) query=query.eq('item_code','WORKSPACE');
    const {data,error}=await query;
    if(error) throw error;
    if(!data.length) return rows;
    rows.push(...data);
  }
}

function getAdminClient() {
  return createSupabaseClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export async function getMasterSaasAnalytics({ startDate = null, endDate = null, planId = '', cycleMonths = null } = {}) {
  try {
    const admin = getAdminClient();
    await requireSaasMaster(admin);
    const [items,tenants,docs,funnel,orders]=await Promise.all([
      allRows(admin,'saas_subscription_items','id,tenant_id,item_code,quantity,terms,valid_from,valid_until',true),
      allRows(admin,'tenants','id,status'),
      allRows(admin,'saas_billing_documents','id,tenant_id,checkout_id,payment_reference,doc_type,status,total_paise,cgst_paise,sgst_paise,igst_paise,discount_paise,issued_at'),
      allRows(admin,'saas_funnel_events','id,tenant_id,plan_id,meta_json,event_name,occurred_at'),
      allRows(admin,'saas_checkouts','id,tenant_id,selection_json'),
    ]);
    const input=filterMetrics({items,tenants,docs,funnel,orders},{startDate,endDate,planId,cycleMonths});
    return {success:true,metrics:computeSaasMetrics(input)};
  } catch (err) {
    return { success: false, error: err?.message || 'Unable to compute SaaS analytics.' };
  }
}
