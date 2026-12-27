'use server';

import { getPublishedPublicCatalog } from './saasPublic';
import { publicOrder } from '@/lib/saasCommercial';
import { calculateGstPaise,resolveStateCodeFromName } from '@/lib/saasMoney';
import { createHash, randomBytes } from 'node:crypto';
import { createClient as createSupabaseClient } from '@supabase/supabase-js';
import { requireSaasMaster, SAAS_UUID } from '@/lib/saasAccess';

function getAdminClient() {
  return createSupabaseClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
const isMissing = e => ['42P01', '42883', 'PGRST202', 'PGRST205'].includes(e?.code);

export async function listMasterSalesPipeline() {
  try {
    const admin = getAdminClient();
    await requireSaasMaster(admin);
    const [{ data: enquiries, error }, { data: quotes }, { data: trialPolicy }, { data: trials }] = await Promise.all([
      admin.from('saas_sales_enquiries').select('*').order('created_at', { ascending: false }).limit(150),
      admin.from('saas_sales_quotations').select('id,enquiry_id,quote_code,version_number,status,total_paise,valid_until,created_at').order('created_at', { ascending: false }).limit(150),
      admin.from('saas_trial_policies').select('*').eq('id', 'DEFAULT').maybeSingle(),
      admin.from('saas_trial_records').select('*').order('created_at', { ascending: false }).limit(100),
    ]);
    if (error && isMissing(error)) {
      return { success: true, migrationPending: true, enquiries: [], quotes: [], trialPolicy: null, trials: [] };
    }
    if (error) throw error;
    return { success: true, migrationPending: false, enquiries: enquiries || [], quotes: quotes || [], trialPolicy: trialPolicy || null, trials: trials || [] };
  } catch (err) {
    return { success: false, error: err?.message || 'Unable to load SaaS sales pipeline.' };
  }
}

export async function updateSalesEnquiryStage({ enquiryId, stage, notes = null, lostReason = null }) {
  try {
    const admin = getAdminClient();
    await requireSaasMaster(admin);
    if (!SAAS_UUID.test(String(enquiryId || ''))) throw new Error('Valid enquiry ID required.');
    const allowed = ['NEW', 'CONTACTED', 'DEMO_SCHEDULED', 'DEMO_COMPLETED', 'TRIAL_ACTIVE', 'QUOTATION_SENT', 'NEGOTIATION', 'PAYMENT_PENDING', 'CONVERTED', 'LOST'];
    if (!allowed.includes(stage)) throw new Error('Invalid enquiry stage.');
    const { data, error } = await admin.from('saas_sales_enquiries').update({
      stage,
      ...(notes !== null ? { notes: String(notes).trim().slice(0, 1000) } : {}),
      ...(lostReason !== null ? { lost_reason: String(lostReason).trim().slice(0, 400) } : {}),
      updated_at: new Date().toISOString(),
    }).eq('id', enquiryId).select('*').single();
    if (error) throw error;
    return { success: true, enquiry: data };
  } catch (err) {
    return { success: false, error: err?.message || 'Could not update enquiry stage.' };
  }
}

export async function createShareableSalesQuotation({ enquiryId = null, selection = {}, sanitizedSummary = {}, validDays = 7 }) {
  try {
    const admin = getAdminClient();
    const actor = await requireSaasMaster(admin);
    const pub=await getPublishedPublicCatalog();
    if(pub.isPreview) throw new Error('Publish your pricing before issuing a quotation.');
    if(enquiryId && !SAAS_UUID.test(enquiryId)) throw new Error('Invalid enquiry ID.');
    const order=publicOrder(pub,selection);
    const {data:tax,error:taxError}=await admin.from('saas_tax_config').select('*').eq('id','DEFAULT').single();
    if(taxError) throw taxError;
    const state=String(sanitizedSummary.state || '').trim();
    if(tax.gst_enabled && !resolveStateCodeFromName(state)) throw new Error('Select a valid place of supply.');
    const gst=calculateGstPaise({taxablePaise:Math.round(order.quote.recurring*100),taxConfig:tax,buyerState:state});
    const company=String(sanitizedSummary.company||'').trim().slice(0,120);
    if(!company || !Number.isInteger(validDays)) throw new Error('Enter company and validity.');
    const summary={company,state,plan:order.quote.name,cycle:order.quote.cycle,gst,
      subtotal:Math.round(order.quote.gross*100),discount:Math.round(order.quote.discount*100),
      lines:order.quote.lines.map(l=>({label:l.label,quantity:l.quantity,ratePaise:l.rate*100*order.selection.months,amountPaise:l.amount*100*order.selection.months}))};
    const rawToken = randomBytes(24).toString('hex');
    const tokenHash = createHash('sha256').update(rawToken).digest('hex');
    const quoteCode = `QT-${new Date().getUTCFullYear()}-${randomBytes(3).toString('hex').toUpperCase()}`;
    const validUntil = new Date(Date.now() + Math.min(90, Math.max(1, Number(validDays))) * 86_400_000).toISOString();

    const { data, error } = await admin.from('saas_sales_quotations').insert({
      enquiry_id: enquiryId && SAAS_UUID.test(String(enquiryId)) ? enquiryId : null,
      quote_code: quoteCode,
      version_number: 1,
      share_token_hash: tokenHash,
      status: 'APPROVED',
      catalog_revision: pub.revision,
      selection_json:order.selection,
      sanitized_summary_json:summary,
      total_paise:gst.totalPaise,
      valid_until: validUntil,
      approved_by: actor.user.id,
      approved_at: new Date().toISOString(),
      created_by: actor.user.id,
    }).select('id,quote_code,valid_until,status').single();
    if (error) throw error;
    return { success: true, quotation: data, sharePath: `/api/public/saas-quote/${rawToken}` };
  } catch (err) {
    return { success: false, error: err?.message || 'Unable to generate shareable quotation.' };
  }
}

export async function updateMasterTrialPolicy(payload = {}) {
  try {
    const admin = getAdminClient();
    const actor = await requireSaasMaster(admin);
    const { data, error } = await admin.from('saas_trial_policies').update({
      eligible_plan_ids:payload.eligible_plan_ids || ['lite','starter','plus','pro'],
      conversion_coupon_code:String(payload.conversion_coupon_code||'').trim().toUpperCase().slice(0,40)||null,
      trial_enabled: payload.trial_enabled !== false,
      duration_days: Math.min(90, Math.max(1, Math.floor(Number(payload.duration_days ?? 3)))),
      max_users: Math.min(500, Math.max(1, Math.floor(Number(payload.max_users ?? 3)))),
      max_branches: Math.min(100, Math.max(1, Math.floor(Number(payload.max_branches ?? 1)))),
      require_payment_method: payload.require_payment_method === true,
      auto_charge_allowed: false, // Zero silent auto-debit without gateway mandate approval
      allow_extension: payload.allow_extension !== false,
      max_extension_days: Math.min(60, Math.max(0, Math.floor(Number(payload.max_extension_days ?? 7)))),
      prevent_repeat_per_email_hash: payload.prevent_repeat_per_email_hash !== false,
      updated_by: actor.user.id,
      updated_at: new Date().toISOString(),
    }).eq('id', 'DEFAULT').select('*').single();
    if (error) throw error;
    return { success: true, policy: data, message: 'Trial policy updated.' };
  } catch (err) {
    return { success: false, error: err?.message || 'Unable to save trial policy.' };
  }
}
