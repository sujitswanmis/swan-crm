'use server';

import { createClient } from '@supabase/supabase-js';
import { requireSaasTenant, requireSaasMaster, isSaasUserActive, SAAS_UUID } from '@/lib/saasAccess';
import { canOpenBilling, tenantCatalog, tenantQuote } from '@/lib/saasTenantCenter';
import { PLAN_FEATURES, createPlanCatalog } from '@/config/saasPlanCatalog';

const missing = e => ['PGRST202','PGRST205','42P01','42883'].includes(e?.code);
function validate(ok, message = 'Check the request and retry.') {
  if (!ok) throw Object.assign(new Error(message), { safe: true });
}
function failure(e) {
  return { success:false, error: e?.safe || e?.code === 'P0001' ? e.message :
    missing(e) ? 'Subscription setup is pending. No changes saved.' : 'Could not verify this workspace or action. Refresh and retry.' };
}
async function authorize(t, kind) {
  validate(SAAS_UUID.test(t));
  const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL,process.env.SUPABASE_SERVICE_ROLE_KEY,
    {auth:{persistSession:false,autoRefreshToken:false}});
  const master = ['review','override','master'].includes(kind);
  const self = kind === 'request_self';
  const actor = master ? await requireSaasMaster(db) : await requireSaasTenant(db,t,{manage:!self});
  if (master) validate(actor.master === true);
  else {
    const role = actor.role;
    validate(actor.master === false && isSaasUserActive(role) && !!role.role?.trim() &&
      role.role.trim().toLowerCase() !== 'customer' && (self || canOpenBilling(role.role,role.module_access)));
  }
  validate(SAAS_UUID.test(actor.user?.id));
  return {db, actor:actor.user.id};
}

async function published(db) {
  const {data,error} = await db.from('saas_plan_versions').select('revision,catalog')
    .eq('operation','publish').lte('effective_at',new Date().toISOString()).order('revision',{ascending:false}).limit(1).maybeSingle();
  if (error && !missing(error)) throw error;
  return data ? {revision:data.revision,catalog:tenantCatalog(data.catalog)} : {revision:0,catalog:createPlanCatalog()};
}

async function snapshot(db,t,since) {
  const {data,error} = await db.rpc('saas_center_snapshot',{t,since_time:since || '1970-01-01T00:00:00Z'});
  if (error && missing(error)) return {pending:true,history:[],items:[],workspace:null,branches:null};
  if (error) throw error;
  return data;
}

export async function readTenantCenter(t, since = null, master = false) {
  try {
    const {db,actor} = await authorize(t,master === true ? 'master' : 'read');
    const [state, pricing, current, active, reminder, scheduled] = await Promise.all([
      snapshot(db,t,since), published(db),
      db.from('tenant_subscriptions').select('plan_name,billing_cycle,valid_until,status,user_seat_limit')
        .eq('tenant_id',t).order('created_at',{ascending:false}).limit(1).maybeSingle(),
      db.from('user_roles').select('user_id',{count:'exact',head:true}).eq('tenant_id',t)
        .eq('is_approved',true).not('role','ilike','customer').or('emp_status.is.null,emp_status.not.in.(Inactive,Terminated,Resigned,Hold,inactive,terminated,resigned,hold)'),
      db.from('saas_renewal_reminders').select('cycle_expiry_date,offset_days,note').eq('tenant_id',t)
        .eq('channel','IN_APP').order('created_at',{ascending:false}).limit(1).maybeSingle(),
      db.from('saas_scheduled_changes').select('effective_at,status,change_kind,resolution_note')
        .eq('tenant_id',t).in('status',['SCHEDULED','BLOCKED_CAPACITY']).order('effective_at').limit(1).maybeSingle(),
    ]);
    if (current.error || active.error) throw current.error || active.error;
    const entitlementRows=await db.from('tenant_entitlements').select('module_key,is_enabled').eq('tenant_id',t);
    if(entitlementRows.error) throw entitlementRows.error;
    const enabled=Object.fromEntries((entitlementRows.data||[]).map(row=>[row.module_key,row.is_enabled===true]));
    let order=null;
    if(!state.workspace && !master){
      const res=await db.from('saas_workspace_requests').select('commercial').eq('approved_tenant_id',t).eq('status','APPROVED').maybeSingle();
      const c=res.data?.commercial;
      if(c) order={...c.selection,timing:'renewal',couponCode:c.couponCode};
    }
    return {success:true,actor,tenantId:t,...pricing,...state,enabled,order,reminder:reminder.data,scheduled:scheduled.data,current:current.data,active:active.count,checkedAt:Date.now()};
  } catch(e) { return failure(e); }
}

export async function readEarlierChanges(t,before,master=false) {
  try {
    const {db}=await authorize(t,master === true ? 'master' : 'read');
    validate(typeof before==='string' && Number.isFinite(Date.parse(before)));
    const {data,error}=await db.rpc('saas_center_older',{t,before_time:before});
    if(error) throw error;
    return {success:true,history:data};
  } catch(e) { return failure(e); }
}

export async function findLicenceUsers(t, search = '') {
  try {
    const {db} = await authorize(t,'read');
    validate(typeof search === 'string' && search.length <= 80);
    const {data,error} = await db.from('user_roles').select('user_id,emp_name,emp_id,role,is_approved,emp_status')
      .eq('tenant_id',t).eq('is_approved',true).ilike('emp_name','%'+search.trim()+'%').order('emp_name').limit(50);
    if (error) throw error;
    return {success:true,users:data.filter(u=>isSaasUserActive(u) && u.role?.trim() && u.role.trim().toLowerCase()!=='customer')
      .map(u=>({id:u.user_id,label:[u.emp_name,u.emp_id].filter(Boolean).join(' · ') || u.user_id}))};
  } catch(e) { return failure(e); }
}

export async function changeTenantCenter(input) {
  try {
    const {tenantId:t,kind,requestId:req} = input;
    validate(['request_self','review','override','quote','submit','assign','release','transfer'].includes(kind) && SAAS_UUID.test(req));
    const {db,actor} = await authorize(t,kind);
    validate(actor===input.actor,'Account changed. Reopen the workspace.');
    const change={kind};
    if (kind==='request_self') {
      validate(PLAN_FEATURES.some(f=>f.code===input.feature) && ['permission','licence'].includes(input.need));
      Object.assign(change,{feature:input.feature,need:input.need});
    } else if (kind==='review' || kind==='override') {
      validate(typeof input.reason==='string' && input.reason.trim().length>=3 && input.reason.length<=500,'Enter a reason (3–500 characters).');
      change.reason=input.reason.trim();
      if (kind==='review') {
        validate(SAAS_UUID.test(input.request) && ['reviewed','declined'].includes(input.status));
        Object.assign(change,{request:input.request,status:input.status});
      } else {
        validate(SAAS_UUID.test(input.item) && Number.isInteger(input.limit) && input.limit>=1 && input.limit<=100000);
        Object.assign(change,{item:input.item,limit:input.limit});
      }
    } else if (kind==='submit' || kind==='quote') {
      const [{catalog,revision},state] = await Promise.all([published(db),snapshot(db,t,new Date().toISOString())]);
      validate(!state.pending && revision>0 && revision===input.revision,'Refresh to review published pricing.');
      const result = tenantQuote(catalog,input.options,state.workspace);
      validate(result.quote.total===input.total && (state.workspace?.id || null)===input.workspace,'Price or subscription changed. Review again.');
      Object.assign(change,result,{revision,workspace:input.workspace});
    } else {
      validate(SAAS_UUID.test(input.item));
      change.item=input.item;
      for (const field of kind==='assign'?['to']:kind==='release'?['from']:['from','to']) {
        validate(SAAS_UUID.test(input[field]));
        change[field]=input[field];
      }
      validate(change.from!==change.to);
    }
    const {error}=await db.rpc('saas_center_change',{t,actor,req,change});
    if (error) throw error;
    return {success:true,requestId:req};
  } catch(e) { return failure(e); }
}
