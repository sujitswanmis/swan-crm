'use server';

import { createClient as createSupabaseClient } from '@supabase/supabase-js';
import { requireSaasMaster } from '@/lib/saasAccess';

function getAdminClient() {
  return createSupabaseClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
const isMissing = e => ['42P01', '42883', 'PGRST202', 'PGRST205'].includes(e?.code);

/**
 * Referral & Partner management — DISABLED by default until commercial approval.
 * Never triggers automated money transfers or payouts.
 */
export async function getMasterReferralOverview() {
  try {
    const admin = getAdminClient();
    await requireSaasMaster(admin);
    const [{ data: settings, error }, { data: partners }, { data: codes }, { data: commissions }] = await Promise.all([
      admin.from('saas_referral_settings').select('*').eq('id', 'DEFAULT').maybeSingle(),
      admin.from('saas_partners').select('*').order('created_at', { ascending: false }).limit(100),
      admin.from('saas_referral_codes').select('*').limit(150),
      admin.from('saas_referral_commissions').select('*').order('created_at', { ascending: false }).limit(150),
    ]);
    if (error && isMissing(error)) {
      return { success: true, migrationPending: true, settings: { program_enabled: false }, partners: [], codes: [], commissions: [] };
    }
    if (error) throw error;
    return { success: true, migrationPending: false, settings: settings || { program_enabled: false }, partners: partners || [], codes: codes || [], commissions: commissions || [] };
  } catch (err) {
    return { success: false, error: err?.message || 'Unable to load referrals.' };
  }
}

export async function updateMasterReferralSettings(payload = {}) {
  try {
    const admin = getAdminClient();
    const actor = await requireSaasMaster(admin);
    const { data, error } = await admin.from('saas_referral_settings').update({
      program_enabled: payload.program_enabled === true,
      default_commission_percent: Math.min(50, Math.max(0, Number(payload.default_commission_percent || 0))),
      min_payout_threshold_paise: Math.max(0, Math.floor(Number(payload.min_payout_threshold_paise || 100000))),
      recurring_commission_enabled: payload.recurring_commission_enabled === true,
      updated_by: actor.user.id,
      updated_at: new Date().toISOString(),
    }).eq('id', 'DEFAULT').select('*').single();
    if (error) throw error;
    return { success: true, settings: data, message: 'Referral settings saved.' };
  } catch (err) {
    return { success: false, error: err?.message || 'Unable to update referral settings.' };
  }
}

export async function saveMasterPartner({
  partnerCode,
  partnerName,
  contactEmail,
  contactPhone = '',
  commissionPercent = 0,
  fixedRewardRupees = 0,
  recurringEligible = false,
  status = 'ACTIVE',
}) {
  try {
    const admin = getAdminClient();
    const actor = await requireSaasMaster(admin);
    const code = String(partnerCode || '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 32);
    const name = String(partnerName || '').trim().slice(0, 120);
    const email = String(contactEmail || '').trim().toLowerCase().slice(0, 160);
    if (code.length < 2 || name.length < 2 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw new Error('Enter valid partner code, name and email.');
    }
    const { data, error } = await admin.from('saas_partners').upsert({
      partner_code: code,
      partner_name: name,
      contact_email: email,
      contact_phone: String(contactPhone || '').trim().slice(0, 20) || null,
      commission_percent: Math.min(50, Math.max(0, Number(commissionPercent || 0))),
      fixed_reward_paise: Math.max(0, Math.round(Number(fixedRewardRupees || 0) * 100)),
      recurring_eligible: recurringEligible === true,
      status: ['ACTIVE', 'PAUSED', 'SUSPENDED'].includes(status) ? status : 'ACTIVE',
      created_by: actor.user.id,
      updated_at: new Date().toISOString(),
    }, { onConflict: 'partner_code' }).select('*').single();
    if (error) throw error;
    return { success: true, partner: data, message: `Partner ${code} saved.` };
  } catch (err) {
    return { success: false, error: err?.message || 'Unable to save partner.' };
  }
}

export async function createMasterReferralCode({ code, partnerId, isActive = false }) {
  try {
    const admin = getAdminClient();
    await requireSaasMaster(admin);
    const cleanCode = String(code || '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 32);
    if (cleanCode.length < 3 || !partnerId) throw new Error('Enter a valid referral code and partner.');
    const { data, error } = await admin.from('saas_referral_codes').upsert({
      code: cleanCode,
      partner_id: partnerId,
      is_active: isActive === true,
    }, { onConflict: 'code' }).select('*').single();
    if (error) throw error;
    return { success: true, referralCode: data, message: `Referral code ${cleanCode} saved.` };
  } catch (err) {
    return { success: false, error: err?.message || 'Unable to save referral code.' };
  }
}

export async function reviewCommission({id,action,reference=''}) {
  try{
    const admin=getAdminClient();
    const actor=await requireSaasMaster(admin);
    const now=new Date().toISOString();
    const ref=String(reference).trim();
    const decision=action==='APPROVED'? {approved_by:actor.user.id,approved_at:now} :
      action==='PAID' && ref.length>=5 ? {paid_reference:ref,paid_at:now,notes:'Reconciled by '+actor.user.id} :
      action==='REVERSED' && ref.length>=5 ? {notes:'Reversal by '+actor.user.id+' · '+ref} : null;
    if(!decision) throw new Error('Provide a valid decision and payment or reversal reference.');
    const previous=action==='APPROVED'?['PENDING']:action==='PAID'?['APPROVED']:['PENDING','APPROVED','FRAUD_REVIEW'];
    const {error}=await admin.from('saas_referral_commissions').update({...decision,status:action,updated_at:now})
      .eq('id',id).in('status',previous).select('id').single();
    if(error) throw error;
    return {success:true,message:'Commission updated. No funds transferred.'};
  }catch(error){return {success:false,error:error.message};}
}
