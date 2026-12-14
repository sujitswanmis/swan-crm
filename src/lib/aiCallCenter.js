import { normalizeIndianPhoneNumber } from '../app/api/plivo/phone-number.js';
import { AiVoiceScopeError, readVoiceAgent, resolveVoiceTenant, validateVoiceBranch } from './aiVoiceTenantScope.js';

const IST_OFFSET_MS = 330 * 60 * 1000;

export function istNow() {
  return new Date(Date.now() + IST_OFFSET_MS).toISOString().replace('Z', '+05:30');
}

export function validAiTriggerUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !/^(your-|example\.|localhost$)/i.test(url.hostname)
      && !url.pathname.startsWith('/api/ai/');
  } catch {
    return false;
  }
}

export function aiReadiness(env = process.env, { telephony = null, aiConfig = null } = {}) {
  const missing = [];
  if (!validAiTriggerUrl(env.PLIVO_AI_AGENT_OUTBOUND_URL)) missing.push('PLIVO_AI_AGENT_OUTBOUND_URL');
  if (!env.PLIVO_AUTH_ID && !telephony?.authId) missing.push('PLIVO_AUTH_ID');
  if (!env.PLIVO_AUTH_TOKEN && !telephony?.authToken) missing.push('PLIVO_AUTH_TOKEN');
  if (!normalizeIndianPhoneNumber(telephony?.fromNumber || env.PLIVO_FROM_NUMBER)) missing.push('PLIVO_FROM_NUMBER');
  if (!env.AI_CALL_CENTER_WEBHOOK_SECRET || env.AI_CALL_CENTER_WEBHOOK_SECRET.length < 24) missing.push('AI_CALL_CENTER_WEBHOOK_SECRET');

  const hasPlivoCreds = Boolean((telephony?.authId || env.PLIVO_AUTH_ID) && (telephony?.authToken || env.PLIVO_AUTH_TOKEN));
  const hasFromNumber = Boolean(normalizeIndianPhoneNumber(telephony?.fromNumber || env.PLIVO_FROM_NUMBER));
  const hasLlmKey = Boolean(
    aiConfig?.openai?.api_key ||
    aiConfig?.gemini?.api_key ||
    aiConfig?.claude?.api_key ||
    env.OPENAI_API_KEY ||
    env.GEMINI_API_KEY ||
    env.GOOGLE_AI_API_KEY ||
    env.ANTHROPIC_API_KEY
  );

  return {
    outgoingReady: missing.length === 0,
    plivoAgentFlowReady: missing.length === 0,
    nativeVoiceReady: hasPlivoCreds && hasFromNumber && hasLlmKey,
    missing,
    nativeMissing: [
      ...(!hasPlivoCreds ? ['PLIVO_CREDENTIALS'] : []),
      ...(!hasFromNumber ? ['PLIVO_FROM_NUMBER'] : []),
      ...(!hasLlmKey ? ['AI_PROVIDER_API_KEY'] : []),
    ],
    schedulerReady: Boolean(env.CRON_SECRET),
  };
}

export function aiWebhookAuthorized(request, secret = process.env.AI_CALL_CENTER_WEBHOOK_SECRET) {
  if (!secret || secret.length < 24) return false;
  const header = request.headers.get('authorization') || '';
  const candidate = header.startsWith('Bearer ') ? header.slice(7) : new URL(request.url).searchParams.get('token');
  if (!candidate || candidate.length !== secret.length) return false;
  let difference = 0;
  for (let index = 0; index < secret.length; index++) difference |= candidate.charCodeAt(index) ^ secret.charCodeAt(index);
  return difference === 0;
}

export async function parseAiWebhook(request) {
  const raw = await request.text();
  try { return JSON.parse(raw); } catch { return Object.fromEntries(new URLSearchParams(raw)); }
}

// Plivo AI Agent events wrap flow variables under data.object.event_data. The
// conversation node can be renamed, so match extracted variables by suffix.
export function normalizeAiCallbackData(payload) {
  if (!payload || typeof payload !== 'object') return {};
  const object = payload.data?.object;
  if (!object || typeof object !== 'object') {
    const recUrl = payload.RecordUrl || payload.RecordingUrl || payload.record_url || null;
    const plivoUuid = payload.CallUUID || payload.call_uuid || null;
    if (recUrl || plivoUuid || payload.RecordingDuration) {
      return {
        ...payload,
        ...(plivoUuid ? { call_uuid: plivoUuid } : {}),
        ...(recUrl ? { recording_url: recUrl } : {}),
        ...(payload.RecordingDuration ? { duration_seconds: payload.RecordingDuration } : {}),
        ...(payload.Event ? { event_name: String(payload.Event).toLowerCase() } : {}),
      };
    }
    return payload;
  }
  const eventData = object.event_data && typeof object.event_data === 'object' ? object.event_data : {};
  const usable = (value) => {
    if (typeof value !== 'string' && typeof value !== 'number') return null;
    const text = String(value).trim();
    return text && !/^\{\{.*\}\}$/.test(text) ? text : null;
  };
  const variable = (...names) => {
    for (const name of names) {
      const direct = usable(eventData[name]);
      if (direct) return direct;
      const entry = Object.entries(eventData).find(([key, value]) => key.endsWith(`.${name}`) && usable(value));
      if (entry) return usable(entry[1]);
    }
    return null;
  };
  return {
    event_name: usable(object.event_name),
    call_log_id: variable('call_log_id'),
    contact_id: variable('contact_id'),
    call_uuid: usable(object.call_uuid) || variable('uuid'),
    ai_result: variable('ai_result'),
    callback_datetime: variable('callback_datetime', 'preferred_callback_datetime'),
    duration_seconds: variable('call_duration', 'duration_seconds'),
    recording_url: variable('recording_url'),
    transcript: variable('transcript', 'transcription'),
    ai_summary: variable('ai_summary', 'summary')
  };
}

export async function readAiCallbackLog(adminClient, {
  tenantId = null, callLogId = null, contactId = null, callUuid = null, campaignId = null, direction = null, dialingOnly = false,
} = {}) {
  if (!callLogId && !contactId && !callUuid) {
    throw new AiVoiceScopeError(400, 'Missing verified call identity');
  }
  function scopedLookup() {
    let query = adminClient.from('ai_call_logs')
      .select('id, tenant_id, branch_code, agent_id, campaign_id, contact_id, plivo_call_uuid, caller_number, receiver_number, call_direction, call_status, call_result, created_at, lead_id');
    if (tenantId) query = query.eq('tenant_id', tenantId);
    if (direction) query = query.eq('call_direction', direction);
    return dialingOnly ? query.eq('call_status', 'dialing') : query;
  }

  async function readUnique(query) {
    const { data, error } = await query.limit(2);
    if (error) throw error;
    if (data?.length > 1) throw new AiVoiceScopeError(409, 'Call identity is ambiguous');
    return data?.[0] || null;
  }

  let log = null;
  if (callLogId) log = await readUnique(scopedLookup().eq('id', callLogId));
  else if (callUuid) log = await readUnique(scopedLookup().eq('plivo_call_uuid', callUuid));
  if (!log && !callLogId && contactId) {
    let pending = scopedLookup().eq('contact_id', contactId).eq('call_status', 'dialing');
    if (callUuid) pending = pending.is('plivo_call_uuid', null);
    log = await readUnique(pending);
  }
  if (!log?.tenant_id) throw new AiVoiceScopeError(404, 'Call not found');
  if ((contactId && String(log.contact_id) !== String(contactId)) ||
    (campaignId && String(log.campaign_id) !== String(campaignId)) ||
    (callUuid && log.plivo_call_uuid && String(log.plivo_call_uuid) !== String(callUuid))) {
    throw new AiVoiceScopeError(403, 'Call identity does not match the registered call');
  }
  return log;
}

export function normalizeAiOutcome(value) {
  const text = String(value || '').trim().toLowerCase();
  if (text === 'interested') return 'Interested';
  if (text === 'callback' || text === 'call back') return 'Callback';
  if (text === 'not interested') return 'Not Interested';
  return text ? 'Other' : 'Unknown';
}

export function normalizeAiNumber(value) {
  return normalizeIndianPhoneNumber(value);
}

export function normalizeIstDeadline(value) {
  if (!value) return null;
  const text = String(value).trim();
  const withZone = /(?:Z|[+-]\d\d:\d\d)$/i.test(text) ? text : `${text.replace(' ', 'T')}+05:30`;
  const parsed = new Date(withZone);
  if (Number.isNaN(parsed.getTime())) return null;
  return new Date(parsed.getTime() + IST_OFFSET_MS).toISOString().replace('Z', '+05:30');
}

export async function triggerAiCall({ contact, campaign, callLogId, env = process.env, fetcher = fetch }) {
  const readiness = aiReadiness(env);
  if (!readiness.outgoingReady) throw new Error(`AI setup incomplete: ${readiness.missing.join(', ')}`);
  const to = normalizeAiNumber(contact.mobile);
  if (!to) throw new Error('Invalid Indian phone number');
  const url = env.PLIVO_AI_AGENT_OUTBOUND_URL;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);
  try {
    const response = await fetcher(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Basic ${Buffer.from(`${env.PLIVO_AUTH_ID}:${env.PLIVO_AUTH_TOKEN}`).toString('base64')}`
      },
      body: JSON.stringify({
        from: normalizeAiNumber(env.PLIVO_FROM_NUMBER), to,
        contact_id: contact.id, campaign_id: campaign.id, call_log_id: callLogId,
        customer_name: contact.name || '', company_name: contact.company_name || '',
        product_interest: contact.product_interest || '',
        language: campaign.language || 'Hindi', script: campaign.script || ''
      }),
      signal: controller.signal
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(`Plivo AI trigger failed (HTTP ${response.status})`);
    return payload;
  } finally {
    clearTimeout(timeout);
  }
}

export function clampCampaignConcurrency(value = 1) {
  const num = Number.parseInt(String(value ?? 1), 10);
  if (!Number.isFinite(num) || num < 1) return 1;
  return Math.min(10, num);
}

async function triggerNativePlivoVoiceCall({ contact, campaign, callLogId, tenant, agentId, baseUrl, concurrencyOverride = null }) {
  const { getWorkspaceTelephonyConfig } = await import('../utils/telephonyConfig.js');
  const { signVoiceSessionToken } = await import('./aiVoicePipeline.js');
  const plivoMod = await import('plivo');
  const plivo = plivoMod.default || plivoMod;

  const tel = await getWorkspaceTelephonyConfig(tenant.companyName, tenant.dbTenantId);
  if (!tel.authId || !tel.authToken || !tel.fromNumber) {
    throw new Error('Plivo credentials or caller ID missing for this workspace.');
  }
  const to = normalizeAiNumber(contact.mobile);
  if (!to) throw new Error('Invalid Indian phone number');

  const effConcurrency = clampCampaignConcurrency(concurrencyOverride ?? campaign?.max_concurrent_calls ?? 1);
  const token = signVoiceSessionToken({
    callLogId,
    campaignId: campaign.id,
    agentId: agentId || campaign.agent_id || null,
    tenantId: tenant.dbTenantId,
    branchCode: campaign.branch_code || 'all',
    direction: 'outgoing',
    channel: 'ai_calling_campaigns',
    ...(campaign?.language ? { language: campaign.language } : {}),
    campaignConcurrency: effConcurrency,
    customer: {
      name: contact.name || '',
      company_name: contact.company_name || '',
      product_interest: contact.product_interest || '',
    },
  });

  const cleanBase = String(baseUrl || process.env.NEXT_PUBLIC_APP_URL || 'https://app.supujacreations.com').replace(/\/$/, '');
  const answerUrl = `${cleanBase}/api/ai/voice/answer?token=${encodeURIComponent(token)}`;
  const client = new plivo.Client(tel.authId, tel.authToken);
  const res = await client.calls.create(tel.fromNumber, to, answerUrl, { answerMethod: 'POST' });
  return { request_uuid: res?.requestUuid || res?.request_uuid || null, fromNumber: tel.fromNumber };
}

async function claimAndDialSingleContact(adminClient, campaign, contact, { baseUrl = '', concurrencyOverride = null } = {}) {
  const tenant = await resolveVoiceTenant(adminClient, campaign.tenant_id);
  const branchCode = await validateVoiceBranch(adminClient, tenant, campaign.branch_code);
  if (campaign.agent_id && !await readVoiceAgent(adminClient, tenant.dbTenantId, campaign.agent_id, branchCode)) {
    throw new AiVoiceScopeError(403, 'Campaign agent is unavailable for this workspace and branch');
  }
  const contactScope = (query) => query.eq('id', contact.id).eq('campaign_id', campaign.id).eq('tenant_id', tenant.dbTenantId);
  const logScope = (query, id) => query.eq('id', id).eq('campaign_id', campaign.id).eq('tenant_id', tenant.dbTenantId);
  const to = normalizeAiNumber(contact.mobile);
  if (!to) {
    await contactScope(adminClient.from('ai_campaign_contacts')
      .update({ call_status: 'failed', ai_result: 'Invalid phone number' })).eq('call_status', 'pending');
    return { dialed: 0, message: 'Invalid contact number skipped' };
  }

  const { data: claimed, error: claimError } = await contactScope(adminClient.from('ai_campaign_contacts')
    .update({ call_status: 'dialing', call_attempts: (contact.call_attempts || 0) + 1, last_call_at: istNow() }))
    .eq('call_status', 'pending').select('id').maybeSingle();
  if (claimError) throw claimError;
  if (!claimed) return { dialed: 0, message: 'Contact already claimed' };

  const logBase = {
    campaign_id: campaign.id,
    contact_id: contact.id,
    call_direction: 'outgoing',
    caller_number: normalizeAiNumber(process.env.PLIVO_FROM_NUMBER) || '+918035340622',
    receiver_number: to,
    call_status: 'dialing',
  };
  const logRes = await adminClient.from('ai_call_logs').insert({
    ...logBase,
    tenant_id: tenant.dbTenantId,
    branch_code: branchCode,
    agent_id: campaign.agent_id || null,
    voice_mode: campaign.voice_mode || 'xml_turn',
  }).select('id').single();

  const log = logRes.data;
  if (logRes.error || !log) {
    await contactScope(adminClient.from('ai_campaign_contacts')
      .update({ call_status: 'failed', ai_result: 'Call log could not be created' })).eq('call_status', 'dialing');
    throw logRes.error || new Error('Call log could not be created');
  }

  try {
    const useNativeVoice = campaign.voice_mode !== 'plivo_agent';
    const trigger = useNativeVoice
      ? await triggerNativePlivoVoiceCall({
          contact: { ...contact, mobile: to },
          campaign: { ...campaign, branch_code: branchCode },
          callLogId: log.id,
          tenant,
          agentId: campaign.agent_id,
          baseUrl,
          concurrencyOverride,
        })
      : await triggerAiCall({ contact: { ...contact, mobile: to }, campaign, callLogId: log.id });

    const requestUuid = trigger.request_uuid || trigger.requestUuid || trigger.call_uuid || null;
    if (requestUuid) {
      await logScope(adminClient.from('ai_call_logs').update({
        plivo_request_uuid: requestUuid,
        ...(trigger.fromNumber ? { caller_number: trigger.fromNumber } : {}),
      }), log.id);
    }
    return { dialed: 1, contact_id: contact.id, call_log_id: log.id };
  } catch (error) {
    await logScope(adminClient.from('ai_call_logs').update({ call_status: 'failed', ai_summary: error.message }), log.id)
      .eq('call_status', 'dialing');
    await contactScope(adminClient.from('ai_campaign_contacts').update({ call_status: 'failed', ai_result: error.message }))
      .eq('call_status', 'dialing');
    throw error;
  }
}

async function loadJobCampaign(adminClient, campaignId, tenantId) {
  let query = adminClient.from('ai_campaigns').select('*').eq('id', campaignId);
  if (tenantId) query = query.eq('tenant_id', tenantId);
  const { data, error } = await query.single();
  if (error && error.code !== 'PGRST116') throw error;
  return data?.tenant_id ? data : null;
}

export async function dialNextAiContact(adminClient, campaignId, { baseUrl = '', concurrencyOverride = null, tenantId = null } = {}) {
  const campaign = await loadJobCampaign(adminClient, campaignId, tenantId);
  if (!campaign || campaign.status !== 'running') throw new Error('Campaign is not running');

  const useNativeVoice = campaign.voice_mode !== 'plivo_agent';
  if (!useNativeVoice) {
    const readiness = aiReadiness();
    if (!readiness.outgoingReady) throw new Error(`AI setup incomplete: ${readiness.missing.join(', ')}`);
  }

  const { count: activeCount, error: activeError } = await adminClient.from('ai_campaign_contacts')
    .select('id', { count: 'exact', head: true }).eq('campaign_id', campaignId)
    .eq('tenant_id', campaign.tenant_id).eq('call_status', 'dialing');
  if (activeError) throw activeError;
  if ((activeCount || 0) >= clampCampaignConcurrency(concurrencyOverride ?? campaign.max_concurrent_calls)) {
    return { dialed: 0, message: 'Waiting for active calls' };
  }

  const { data: pending, error: pendingError } = await adminClient.from('ai_campaign_contacts')
    .select('id,mobile,name,company_name,product_interest,call_attempts')
    .eq('campaign_id', campaignId).eq('tenant_id', campaign.tenant_id).eq('call_status', 'pending')
    .order('created_at', { ascending: true }).limit(1);
  if (pendingError) throw pendingError;
  if (!pending?.length) {
    if (!activeCount) await adminClient.from('ai_campaigns').update({ status: 'completed' }).eq('id', campaignId)
      .eq('tenant_id', campaign.tenant_id).eq('status', 'running');
    return { dialed: 0, message: activeCount ? 'Waiting for active calls' : 'No more pending contacts' };
  }

  return claimAndDialSingleContact(adminClient, campaign, pending[0], { baseUrl, concurrencyOverride });
}

/**
 * Launches up to `slotsAvailable` simultaneous campaign calls respecting `max_concurrent_calls` (1..10).
 */
export async function dialCampaignBatch(adminClient, campaignId, { baseUrl = '', concurrency = null, tenantId = null } = {}) {
  const campaign = await loadJobCampaign(adminClient, campaignId, tenantId);
  if (!campaign || campaign.status !== 'running') {
    return { dialed: 0, activeDialing: 0, targetConcurrency: 1, message: 'Campaign is not running', results: [] };
  }

  const useNativeVoice = campaign.voice_mode !== 'plivo_agent';
  if (!useNativeVoice) {
    const readiness = aiReadiness();
    if (!readiness.outgoingReady) throw new Error(`AI setup incomplete: ${readiness.missing.join(', ')}`);
  }

  const targetConcurrency = clampCampaignConcurrency(concurrency ?? campaign.max_concurrent_calls ?? 1);
  const { count: activeDialingCount, error: activeError } = await adminClient.from('ai_campaign_contacts')
    .select('id', { count: 'exact', head: true })
    .eq('campaign_id', campaignId)
    .eq('tenant_id', campaign.tenant_id)
    .eq('call_status', 'dialing');
  if (activeError) throw activeError;

  const slotsAvailable = Math.max(0, targetConcurrency - (activeDialingCount || 0));
  if (slotsAvailable === 0) {
    return {
      dialed: 0,
      activeDialing: activeDialingCount || 0,
      targetConcurrency,
      message: `Already handling ${activeDialingCount} simultaneous call(s)`,
      results: [],
    };
  }

  const { data: pending, error: pendingError } = await adminClient.from('ai_campaign_contacts')
    .select('id,mobile,name,company_name,product_interest,call_attempts')
    .eq('campaign_id', campaignId)
    .eq('tenant_id', campaign.tenant_id)
    .eq('call_status', 'pending')
    .order('created_at', { ascending: true })
    .limit(slotsAvailable);
  if (pendingError) throw pendingError;

  if (!pending?.length) {
    if (!activeDialingCount) {
      await adminClient.from('ai_campaigns').update({ status: 'completed' }).eq('id', campaignId)
        .eq('tenant_id', campaign.tenant_id).eq('status', 'running');
    }
    return {
      dialed: 0,
      activeDialing: activeDialingCount || 0,
      targetConcurrency,
      message: activeDialingCount ? 'Waiting for active calls to complete' : 'No more pending contacts',
      results: [],
    };
  }

  const settled = await Promise.allSettled(
    pending.map((contact) =>
      claimAndDialSingleContact(adminClient, campaign, contact, {
        baseUrl,
        concurrencyOverride: targetConcurrency,
      })
    )
  );

  const results = settled.map((s) => (s.status === 'fulfilled' ? s.value : { dialed: 0, error: s.reason?.message || 'Dial failed' }));
  const dialed = results.reduce((sum, r) => sum + (Number(r.dialed) || 0), 0);

  return {
    dialed,
    activeDialing: (activeDialingCount || 0) + dialed,
    targetConcurrency,
    results,
    message: dialed > 0
      ? `Dialed ${dialed} contact(s) in parallel (concurrency limit: ${targetConcurrency})`
      : 'No contacts could be dialed',
  };
}

/**
 * Sync qualified AI Call Center outcomes (`Interested` / `Callback`) with CRM Leads & Follow-ups
 * using verified production `leads` columns (`requirement`, `follow_up_date`, `state_name`, `district_name`).
 */
export async function syncAiCallOutcomeToCrmLead(adminClient, {
  tenantId,
  branchCode = 'all',
  phone,
  name = '',
  companyName = '',
  stateName = '',
  districtName = '',
  requirement = '',
  outcome = '',
  summary = '',
  callbackDatetime = null,
  callLogId = null,
} = {}) {
  try {
    const normalized = normalizeAiNumber(phone);
    if (!tenantId || !normalized || !['Interested', 'Callback'].includes(outcome)) return null;
    const digits = normalized.slice(-10);
    const istDateStr = istNow().slice(0, 10);
    const noteLine = `[AI Call ${istDateStr}] ${outcome}${summary ? ` — ${summary}` : ''}`;

    const { data: existingLeads, error: leadLookupError } = await adminClient
      .from('leads')
      .select('id, status, requirement, follow_up_date, state_name, district_name')
      .eq('tenant_id', tenantId)
      .or(`phone.ilike.%${digits}%,business_contact_1.ilike.%${digits}%`)
      .limit(1);
    if (leadLookupError) return null;

    if (existingLeads && existingLeads.length > 0) {
      const lead = existingLeads[0];
      const nextRequirement = [lead.requirement, requirement, noteLine]
        .filter(Boolean)
        .filter((v, idx, arr) => arr.indexOf(v) === idx)
        .join(' | ')
        .slice(0, 1200);
      const { error } = await adminClient.from('leads').update({
        ...(callbackDatetime ? { follow_up_date: callbackDatetime } : {}),
        ...(stateName && !lead.state_name ? { state_name: stateName } : {}),
        ...(districtName && !lead.district_name ? { district_name: districtName } : {}),
        requirement: nextRequirement,
      }).eq('id', lead.id).eq('tenant_id', tenantId);
      if (error) return null;
      if (callLogId) {
        await adminClient.from('ai_call_logs').update({ lead_id: String(lead.id) }).eq('id', callLogId)
          .eq('tenant_id', tenantId);
      }
      return String(lead.id);
    }

    const leadRefId = `${istDateStr.replace(/-/g, '')}${String(Date.now()).slice(-7)}`;
    const { data: created } = await adminClient.from('leads').insert({
      tenant_id: tenantId,
      ...(branchCode !== 'all' ? { our_company: branchCode } : {}),
      lead_ref_id: leadRefId,
      lead_date: istDateStr,
      name: name || `AI Caller ${digits}`,
      company: companyName || 'Direct Enquiry',
      phone: normalized,
      business_contact_1: normalized,
      state_name: stateName || null,
      district_name: districtName || null,
      source: 'AI Voice Call Center',
      source_name: 'AI Voice Agent',
      status: '1;01>New Stage>New Lead',
      follow_up_date: callbackDatetime || null,
      requirement: [requirement, noteLine].filter(Boolean).join(' | ').slice(0, 1200),
    }).select('id').maybeSingle();

    if (created?.id && callLogId) {
      await adminClient.from('ai_call_logs').update({ lead_id: String(created.id) }).eq('id', callLogId)
        .eq('tenant_id', tenantId);
    }
    return created?.id ? String(created.id) : null;
  } catch (_) {
    return null;
  }
}
