'use server';

import { createHash } from 'node:crypto';
import { requireAuthenticatedOrTrustedJob, isTrustedServerJob } from '@/lib/serverAuthGuard';
import { getAdminClient } from '@/utils/supabase/adminClient';
import { getSubItemPermissions } from '@/utils/permissionUtils';
import {
  whatsappDirectory, isApiTxt, credentialId, canCheckWallet, getApiTxtWallet, sendApiTxt, downloadApiTxtMedia, ApiTxtError
} from '@/lib/whatsappApiTxt';
import { serviceWindow, freeMessage, metaBody, gatewayReceipt, writeDeliveryLog } from '@/lib/whatsappBspEngine';
import { recentInbound } from '@/lib/whatsappWebhookEngine';
import { ProviderIssue, downloadMetaMedia, approvedTemplates, fetchApproved, getWallet, templateSource } from '@/lib/whatsappProviderAdapters';

const fail = message => { throw new ProviderIssue(message); };
function problem(error) {
  return { success:false, error:error instanceof ProviderIssue || error instanceof ApiTxtError ? error.message :
    'WhatsApp data unavailable. Check permissions, configuration and the Official migrations.' };
}
const required = result => {
  if (result.error) throw Error('Operation unavailable');
  return result.data;
};

// Resolve the office and allocation independently of all browser labels and credentials.
async function context(input, tab, flag='view', job=false) {
  const actor = job ? { isMaster:true, adminClient:getAdminClient() } : await requireAuthenticatedOrTrustedJob();
  const db = actor.adminClient;
  const access = actor.roleRow?.module_access || {};
  if (!job && !actor.isMaster) {
    const perms = getSubItemPermissions(access,actor.role,'whatsapp_official',tab);
    if (actor.isCustomer || actor.roleRow?.is_approved === false || actor.roleRow?.can_read === false ||
        perms.view !== true || perms[flag] !== true) fail('This WhatsApp action is not allowed.');
  }
  const {workspace,provider} = input;
  if (!/^TNT\d+(-B\d+)?$/.test(workspace || '') || !/^[\w.-]{1,160}$/.test(provider || '')) fail('Select an assigned workspace and gateway.');
  const [tenants,branches,settings] = await Promise.all([
    db.from('tenants').select('id,tenant_code,name,status'),
    db.from('tenant_branches').select('*'),
    db.from('whatsapp_settings').select('api_key').limit(1).single()
  ]);
  const limited = [access.assigned_branches,access.assigned_branch_names,access.assigned_branch_codes]
    .some(items => Array.isArray(items) && items.length) || !!access.assigned_branch_scope;
  const directory = whatsappDirectory(required(tenants),required(branches),{ ...actor, isAdmin:actor.isAdmin && !limited });
  const office = directory.byCode(workspace);
  if (!office || (!office.branch && !directory.unrestricted) || (job && input.tenant_id !== office.tenantId)) fail('Office access denied.');
  const config = JSON.parse(required(settings).api_key || '{}');
  const allocations = config.client_allocations || {};
  const matches = Object.hasOwn(allocations,workspace) ? [workspace] : Object.keys(allocations).filter(name =>
    directory.owner({ company:name })?.code === workspace || directory.owner({company:name.replaceAll('_',' ')})?.code === workspace);
  if (matches.length > 1) fail('Check duplicate office allocations.');
  const allocation = allocations[matches[0]];
  const parent = office.branch && !allocation ? allocations[office.tenant] : null;
  const allowed = allocation?.allowed_bsps?.length ? allocation.allowed_bsps :
    parent?.allowed_bsps?.length ? parent.allowed_bsps : config.enabled_providers;
  if (!Array.isArray(allowed) || !allowed.includes(provider)) fail('Gateway unavailable for this office.');
  const scoped = allocation?.credentials || {};
  const legacyRoot = !office.branch && matches[0]?.toUpperCase() === 'NEW_SWAN_GROUP';
  const credentials = scoped[provider] || scoped.bsp_credentials?.[provider] ||
    (legacyRoot ? config[provider] || config.bsp_credentials?.[provider] : null) || {};
  const apiTxt = isApiTxt(config.custom_bsps?.find(b => b.id === provider));
  const scope = {tenantId:office.tenantId,code:workspace,key:office.tenantId + '/' + (office.branch ? workspace : 'HQ')};
  const account = apiTxt ? config.apitxt_v1?.[credentialId(scope,provider)]?.project :
    provider === 'meta' ? credentials.phone_number_id : '';
  const filters = { tenant_id:office.tenantId, workspace, provider };
  return { db, actor, office, provider, config, credentials, scope, filters, apiTxt, account };
}

async function inbox(input, flag) {
  const ctx = await context(input,'live_chat',flag);
  const hook = required(await ctx.db.from('wa_official_hooks').select('id,adapter,account')
    .match(ctx.filters).eq('enabled',true).maybeSingle());
  const adapter = ctx.apiTxt ? 'apitxt' : ctx.provider === 'meta' ? 'meta' : 'signed-json';
  if (!hook || hook.adapter !== adapter || (adapter !== 'signed-json' && ctx.account !== hook.account)) {
    fail('Enable a matching delivery webhook for this sender in API Credentials & Setup.');
  }
  return { ...ctx, hook };
}

function eventView(row,adapter) {
  const p = row.payload || {};
  const media = p[p.type] || {};
  const body = p.text?.body || (typeof p.text === 'string' ? p.text : '') || p.interactive?.button_reply?.title ||
    p.interactive?.list_reply?.title || p.button?.text || media.caption || p.caption || p.body ||
    (row.kind === 'flow' ? 'Flow response' : p.type || 'Message');
  return { key:row.item_key, phone:row.phone, direction:row.direction, kind:row.kind, state:row.state,
    at:row.occurred_at, changed:row.changed_at, text:String(body).slice(0,4096),
    media:row.kind === 'media' && adapter !== 'signed-json' ? String(p.type || 'file').slice(0,24) : '' };
}

export async function readOfficialChat(input) {
  try {
    const { db,hook } = await inbox(input,'view');
    const page = required(await db.rpc('wa_official_chat_page',{ binding_id:hook.id, sender_id:hook.account,
      since_time:input.since || null, before_time:input.before?.changed || null, before_key:input.before?.key || null }));
    const rows = page.slice(0,150).map(row => eventView(row,hook.adapter));
    const sender = createHash('sha256').update(hook.id + '/' + hook.account).digest('hex');
    return { success:true, rows, sender, more:page.length > 150, canReply:hook.adapter !== 'signed-json' };
  } catch (err) { return problem(err); }
}

export async function replyOfficialChat(input) {
  try {
    const ctx = await inbox(input,'add');
    const { db,hook,actor,credentials,scope,config,provider,apiTxt } = ctx;
    const {phone,replyKey} = input;
    if (input.sender !== createHash('sha256').update(hook.id + '/' + hook.account).digest('hex') ||
        !/^[1-9]\d{9,14}$/.test(phone) || !/^[a-f0-9]{32}$/.test(replyKey) || (!apiTxt && provider !== 'meta')) {
      fail('Reopen the conversation and verify the active sender.');
    }
    if (!serviceWindow(await recentInbound(db,hook,phone))) fail('The reply window is closed. Use an approved template.');
    const message = freeMessage({ type:'text', text:input.text });
    // A replay of the same confirmation must not reach the provider twice.
    const key = { hook_id:hook.id, reply_key:replyKey };
    const reserved = await db.from('wa_official_replies').insert({ ...key, phone, account:hook.account,
      author_id:actor.user.id, body:message.text });
    if (reserved.error) fail('Could not reserve this reply. Refresh before trying again.');
    let receipt;
    try {
      if (apiTxt) receipt = await sendApiTxt({config,scope,provider,phone,message});
      else {
        const c = credentials;
        if (!/^\d+$/.test(c.phone_number_id) || !/^v\d+\.\d+$/.test(c.api_version) || !c.access_token) fail('Check the saved sender.');
        const response = await fetch('https://graph.facebook.com/' + c.api_version + '/' + c.phone_number_id + '/messages',{
          method:'POST', headers:{Authorization:'Bearer ' + c.access_token,'Content-Type':'application/json'},
          body:JSON.stringify(metaBody(phone,message)), redirect:'error',cache:'no-store',signal:AbortSignal.timeout(12000)
        });
        if (!response.ok) fail('Sender rejected this reply.');
        receipt = gatewayReceipt(await response.json(),provider,phone);
      }
    } catch { receipt = null; }
    const state = receipt?.requestId ? 'accepted' : 'unconfirmed';
    const tracked = await db.from('wa_official_replies').update({state,updated_at:new Date().toISOString()}).match(key);
    if (state === 'unconfirmed') fail('Reply unconfirmed. Check provider history before retrying.');
    const tracking = {...receipt.tracking,workspace:scope.code,provider,phone,account:hook.account,requestId:receipt.requestId,source:'chat',kind:'text'};
    const log = await writeDeliveryLog(db,{lead_id:null,template_id:null,sent_at:new Date().toISOString(),
      status:'[MOD:general|REC:chat|CO:' + scope.code + '|NAME:Chat] sent to ' + phone},{tracking});
    return {success:true,message:tracked.error || log?.error ? 'Accepted. CRM status update incomplete.' : 'Accepted by provider. Delivery pending.'};
  } catch (err) { return problem(err); }
}

export async function officialMedia(input) {
  try {
    if (!/^i[a-f0-9]{64}$/.test(input.event || '')) return null;
    const { db,hook,apiTxt,config,scope,provider,credentials } = await inbox(input,'download');
    const row = required(await db.from('wa_official_events').select('payload').match({
      hook_id:hook.id, account:hook.account, event_key:input.event.slice(1), kind:'media'
    }).maybeSingle());
    const p = row?.payload;
    if (!p || hook.adapter === 'signed-json') return null;
    const response = apiTxt ? await downloadApiTxtMedia(config,provider,scope,p.wamid || p.message_id || p.id) :
      await downloadMetaMedia(credentials,p[p.type]?.id);
    if (!response.ok || !response.body || Number(response.headers.get('content-length')) > 104857600) return null;
    const type = response.headers.get('content-type')?.split(';')[0]?.toLowerCase();
    const ext = {'image/jpeg':'jpg','image/png':'png','image/webp':'webp','audio/ogg':'ogg','audio/mpeg':'mp3',
      'video/mp4':'mp4','application/pdf':'pdf','application/octet-stream':'bin','audio/mp4':'m4a',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document':'docx',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet':'xlsx'}[type];
    if (!ext || typeof ext !== 'string') return null;
    return new Response(response.body,{headers:{
      'Cache-Control':'private, no-store','Content-Type':'application/octet-stream','X-Content-Type-Options':'nosniff',
      'Content-Disposition':'attachment; filename="whatsapp-media.' + ext + '"'
    }});
  } catch { return null; }
}

function syncKey(ctx) {
  if (ctx.apiTxt && !ctx.account) fail('Save the API TXT project for this office first.');
  const remote = ['meta','wati'].includes(ctx.provider);
  const sender = remote ? templateSource(ctx.provider,ctx.credentials) : ctx.account || ctx.provider;
  return {...ctx.filters,sender};
}

async function refreshSource(ctx, source, manualRows, scheduled=false) {
  const remote = manualRows === undefined;
  const templates = remote ? await fetchApproved(ctx.provider,ctx.credentials) : approvedTemplates(manualRows);
  if (!remote && !templates.length) fail('No approved templates in this export.');
  const stamp = new Date().toISOString();
  const changes = { templates,source:remote ? 'provider' : 'import',last_error:null,synced_at:stamp,updated_at:stamp };
  const table = ctx.db.from('wa_official_template_sources');
  if (scheduled) required(await table.update(changes).match(source).eq('enabled',true).lte('updated_at',ctx.started));
  else required(await table.upsert({...source,...changes},{onConflict:'tenant_id,workspace,provider,sender',defaultToNull:false}));
}

export async function officialTemplates(input) {
  try {
    const ctx = await context(input,'template_sync', input.action === 'read' ? 'view' : 'edit');
    const source = syncKey(ctx);
    const table = () => ctx.db.from('wa_official_template_sources');
    const remote = ['meta','wati'].includes(ctx.provider);
    if (input.action === 'schedule') {
      if (!remote || typeof input.enabled !== 'boolean') fail('Automatic sync is unavailable for this provider.');
      required(await table().upsert({ ...source,enabled:input.enabled,updated_at:new Date().toISOString(),next_run:new Date().toISOString() },
        { onConflict:'tenant_id,workspace,provider,sender',defaultToNull:false }));
    } else if (input.action === 'import') {
      if (!Array.isArray(input.rows)) fail('Choose a JSON array of approved templates.');
      await refreshSource(ctx,source,input.rows);
    } else if (input.action === 'refresh' && remote) await refreshSource(ctx,source);
    else if (input.action !== 'read') fail('Unsupported template operation.');
    const info = required(await table().select('enabled,last_error,updated_at,synced_at,source').match(source).maybeSingle());
    const changed = !input.since || info?.updated_at !== input.since;
    const rows = changed && info ? required(await table().select('templates').match(source).single()).templates : [];
    return {success:true,info,remote,...(changed ? {rows} : {})};
  } catch (err) { return problem(err); }
}

export async function runDueTemplateSync() {
  if (!isTrustedServerJob()) return { success:false };
  const db = getAdminClient();
  const jobs = required(await db.rpc('wa_claim_template_sync'));
  const results = await Promise.allSettled(jobs.map(async job => {
    const started = new Date().toISOString();
    try {
      const ctx = await context(job,'template_sync','edit',true);
      if (syncKey(ctx).sender !== job.sender) fail('Sender changed.');
      await refreshSource({...ctx,started},job,undefined,true);
    } catch {
      required(await db.from('wa_official_template_sources').update({
        last_error:'Scheduled sync failed. Check provider settings.',updated_at:new Date().toISOString()
      }).match(job).eq('enabled',true).lte('updated_at',started));
      return false;
    }
    return true;
  }));
  return {success:true,attempted:results.length,updated:results.filter(r=>r.value === true).length};
}

export async function officialCosts(input) {
  try {
    const ctx = await context(input,'campaign_costs');
    if (input.wallet === true) {
      if (!canCheckWallet(ctx.actor)) fail('Only Master and Admin can check the account wallet.');
      if (ctx.apiTxt) return {success:true,wallet:await getApiTxtWallet(ctx.config,ctx.provider,ctx.scope)};
      if (ctx.provider !== 'twilio') fail('Wallet API unavailable.');
      return {success:true,wallet:await getWallet(ctx.credentials)};
    }
    const {from,to} = input;
    const realDay = v => /^\d{4}-\d\d-\d\d$/.test(v) && Number.isFinite(Date.parse(v+'T12:00:00+05:30')) &&
      new Date(v+'T12:00:00+05:30').toISOString().slice(0,10) === v;
    const days = (Date.parse(to+'T00:00:00+05:30') - Date.parse(from+'T00:00:00+05:30'))/86400000;
    if (![from,to].every(realDay) || !Number.isFinite(days) || days < 0 || days >= 366) {
      fail('Select an IST period of 1–366 days.');
    }
    const rows = required(await ctx.db.rpc('wa_official_campaign_costs',{
      office_code:ctx.office.code,gateway:ctx.provider,first_day:from,last_day:to
    }));
    return {success:true,rows:rows.map(row=>({...row,campaign:String(row.campaign).replace(/\b[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}\b/gi,'Campaign')}))};
  } catch (err) { return problem(err); }
}
