import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import {
  aiWebhookAuthorized, parseAiWebhook, normalizeAiCallbackData, normalizeAiOutcome,
  normalizeIstDeadline, readAiCallbackLog, syncAiCallOutcomeToCrmLead,
} from '@/lib/aiCallCenter';
import { verifyVoiceSessionToken } from '@/lib/aiVoiceHelpers';
import { AiVoiceScopeError, resolveVoiceTenant, validateVoiceBranch } from '@/lib/aiVoiceTenantScope';

export async function POST(req) {
  const tokenParam = new URL(req.url).searchParams.get('token') || '';
  const signedVoiceSession = tokenParam ? verifyVoiceSessionToken(tokenParam) : null;
  const isRecording = signedVoiceSession?.kind === 'record'
    && signedVoiceSession.tenantId && signedVoiceSession.callLogId && signedVoiceSession.callUuid;
  // A configured legacy query secret remains valid on its own. A Bearer header
  // cannot take precedence over a failed signed callback token.
  const legacyAuthorized = !signedVoiceSession && aiWebhookAuthorized(tokenParam ? new Request(req.url) : req);
  if (!isRecording && !legacyAuthorized) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  try {
    const adminClient = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL,
      process.env.SUPABASE_SERVICE_ROLE_KEY
    );

    const data = normalizeAiCallbackData(await parseAiWebhook(req));
    if (isRecording &&
      ((data.call_log_id && String(data.call_log_id) !== String(signedVoiceSession.callLogId)) ||
       (data.call_uuid && String(data.call_uuid) !== String(signedVoiceSession.callUuid)))) {
      throw new AiVoiceScopeError(403, 'Recording callback identity does not match this call');
    }
    const signedTenant = isRecording ? await resolveVoiceTenant(adminClient, signedVoiceSession.tenantId) : null;
    const callUuid = isRecording ? signedVoiceSession.callUuid : data.call_uuid;
    const callLog = await readAiCallbackLog(adminClient, {
      tenantId: signedTenant?.dbTenantId,
      callLogId: isRecording ? signedVoiceSession.callLogId : data.call_log_id,
      contactId: data.contact_id,
      campaignId: isRecording ? signedVoiceSession.campaignId : data.campaign_id,
      callUuid,
      direction: isRecording ? null : 'outgoing',
    });
    const tenant = signedTenant || await resolveVoiceTenant(adminClient, callLog.tenant_id);
    const tenantId = tenant.dbTenantId;
    const scopedLog = (query) => query.eq('id', callLog.id).eq('tenant_id', tenantId).eq('call_direction', callLog.call_direction);
    if (isRecording) {
      if (String(callLog.plivo_call_uuid) !== String(callUuid)) {
        throw new AiVoiceScopeError(403, 'Recording callback identity does not match this call');
      }
      if (!data.recording_url) return NextResponse.json({ error: 'Missing recording' }, { status: 400 });
      const { error } = await scopedLog(adminClient.from('ai_call_logs').update({ recording_url: data.recording_url }))
        .eq('plivo_call_uuid', callUuid);
      if (error) throw error;
      return NextResponse.json({ success: true, enrichment_only: true });
    }

    const updateCallLog = (patch) => {
      const updateQuery = scopedLog(adminClient.from('ai_call_logs').update(patch));
      return callLog.plivo_call_uuid ? updateQuery.eq('plivo_call_uuid', callLog.plivo_call_uuid)
        : updateQuery.is('plivo_call_uuid', null);
    };

    if (!data.ai_result) {
      const extras = {};
      if (callUuid) extras.plivo_call_uuid = callUuid;
      if (data.recording_url) extras.recording_url = data.recording_url;
      if (data.transcript) extras.transcript = data.transcript;
      if (data.ai_summary) extras.ai_summary = data.ai_summary;
      if (data.event_name !== 'hangup') {
        if (!Object.keys(extras).length) return NextResponse.json({ error: 'Missing call result' }, { status: 400 });
        const { error } = await updateCallLog(extras);
        if (error) throw error;
        return NextResponse.json({ success: true, enrichment_only: true });
      }
    }

    const outcome = callLog.call_status === 'completed'
      ? (callLog.call_result || normalizeAiOutcome(data.ai_result))
      : (data.ai_result ? normalizeAiOutcome(data.ai_result) : 'Other');
    const deadline = normalizeIstDeadline(data.callback_datetime);
    const update = {
      call_status: 'completed',
      call_result: outcome,
      duration_seconds: Number.parseInt(data.duration_seconds, 10) || 0,
      callback_datetime: deadline,
    };
    if (callUuid) update.plivo_call_uuid = callUuid;
    if (data.ai_summary) update.ai_summary = data.ai_summary;
    if (data.transcript) update.transcript = data.transcript;
    if (data.recording_url) update.recording_url = data.recording_url;

    const { data: completed, error: updateError } = await updateCallLog(update)
      .neq('call_status', 'completed').select('id').maybeSingle();
    if (updateError) throw updateError;
    if (!completed) {
      const extras = {};
      if (data.recording_url) extras.recording_url = data.recording_url;
      if (data.transcript) extras.transcript = data.transcript;
      if (data.ai_summary) extras.ai_summary = data.ai_summary;
      if (Object.keys(extras).length) {
        const { error } = await updateCallLog(extras).eq('call_status', 'completed');
        if (error) throw error;
      }
    }

    let contactRow = null;
    if (callLog.contact_id && callLog.campaign_id) {
      const { data: cData, error: lookupError } = await adminClient.from('ai_campaign_contacts')
        .select('name,company_name,mobile').eq('id', callLog.contact_id)
        .eq('campaign_id', callLog.campaign_id).eq('tenant_id', tenantId).maybeSingle();
      if (lookupError) throw lookupError;
      contactRow = cData;
      if (contactRow && (completed || callLog.created_at)) {
        let contactUpdate = adminClient.from('ai_campaign_contacts').update({
          call_status: 'completed', ai_result: outcome, callback_datetime: deadline,
        }).eq('id', callLog.contact_id).eq('campaign_id', callLog.campaign_id)
          .eq('tenant_id', tenantId).eq('call_status', 'dialing');
        if (callLog.created_at) contactUpdate = contactUpdate.lte('last_call_at', callLog.created_at);
        const { error: contactError } = await contactUpdate;
        if (contactError) throw contactError;
      }
    }

    if (!callLog.lead_id && ['Interested', 'Callback'].includes(outcome)) {
      await syncAiCallOutcomeToCrmLead(adminClient, {
        tenantId,
        branchCode: await validateVoiceBranch(adminClient, tenant, callLog.branch_code),
        phone: callLog.receiver_number || contactRow?.mobile,
        name: contactRow?.name || '',
        companyName: contactRow?.company_name || '',
        outcome,
        summary: data.ai_summary || '',
        callbackDatetime: deadline,
        callLogId: callLog.id,
      });
    }

    if (callLog.campaign_id) {
      const counts = await Promise.all(['completed', 'Interested', 'Callback', 'Not Interested'].map(async (status) => {
        let countQuery = adminClient.from('ai_campaign_contacts').select('id', { count: 'exact', head: true })
          .eq('campaign_id', callLog.campaign_id).eq('tenant_id', tenantId);
        countQuery = status === 'completed' ? countQuery.eq('call_status', status) : countQuery.eq('ai_result', status);
        const { count, error } = await countQuery;
        if (error) throw error;
        return count || 0;
      }));
      const { error: campaignError } = await adminClient.from('ai_campaigns').update({
        completed_calls: counts[0], interested_count: counts[1], callback_count: counts[2], not_interested_count: counts[3],
      }).eq('id', callLog.campaign_id).eq('tenant_id', tenantId);
      if (campaignError) throw campaignError;
      const { count: pending, error: pendingError } = await adminClient.from('ai_campaign_contacts').select('id', { count: 'exact', head: true })
        .eq('campaign_id', callLog.campaign_id).eq('tenant_id', tenantId).in('call_status', ['pending', 'dialing']);
      if (pendingError) throw pendingError;
      if (!pending) await adminClient.from('ai_campaigns').update({ status: 'completed' })
        .eq('id', callLog.campaign_id).eq('tenant_id', tenantId).eq('status', 'running');
    }
    return NextResponse.json({ success: true, duplicate: !completed });
  } catch (error) {
    if (error instanceof AiVoiceScopeError) return NextResponse.json({ error: error.message }, { status: error.status });
    console.error('Call Result Error:', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
