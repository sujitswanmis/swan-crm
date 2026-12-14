import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { aiWebhookAuthorized, parseAiWebhook, normalizeIstDeadline, readAiCallbackLog, syncAiCallOutcomeToCrmLead } from '@/lib/aiCallCenter';
import { AiVoiceScopeError, normalizeVoiceDid, resolveVoiceTenant, validateVoiceBranch } from '@/lib/aiVoiceTenantScope';

export async function POST(req) {
  if (!aiWebhookAuthorized(req)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  try {
    const adminClient = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL,
      process.env.SUPABASE_SERVICE_ROLE_KEY
    );

    const data = await parseAiWebhook(req);
    const {
      caller_name,
      location,
      purpose,
      product_interest,
      quantity,
      business_name,
      district,
      state,
      ai_summary,
      transcript,
      recording_url,
      duration_seconds,
      callback_required,
      callback_datetime,
      transfer_required,
    } = data;

    const callUuid = data.call_uuid || data.CallUUID;
    if (!callUuid) return NextResponse.json({ error: 'Missing call UUID' }, { status: 400 });
    const existingLog = await readAiCallbackLog(adminClient, {
      callLogId: data.call_log_id, callUuid, direction: 'incoming',
    });
    if (String(existingLog.plivo_call_uuid) !== String(callUuid)) {
      throw new AiVoiceScopeError(403, 'Call UUID does not match the registered incoming call');
    }
    const tenant = await resolveVoiceTenant(adminClient, existingLog.tenant_id);
    const tenantId = tenant.dbTenantId;
    const branchCode = await validateVoiceBranch(adminClient, tenant, existingLog.branch_code);
    const callerNumber = normalizeVoiceDid(existingLog.caller_number);
    const submittedCaller = data.caller_number || data.From;
    const submittedDid = data.receiver_number || data.To;
    if ((submittedCaller && (!callerNumber || normalizeVoiceDid(submittedCaller) !== callerNumber)) ||
      (submittedDid && normalizeVoiceDid(submittedDid) !== normalizeVoiceDid(existingLog.receiver_number))) {
      throw new AiVoiceScopeError(403, 'Call numbers do not match the registered incoming call');
    }
    const updateLog = (patch) => adminClient.from('ai_call_logs').update(patch)
      .eq('id', existingLog.id).eq('tenant_id', tenantId)
      .eq('plivo_call_uuid', callUuid).eq('call_direction', 'incoming');
    const deadline = normalizeIstDeadline(callback_datetime);
    const callbackRequested = callback_required === true || callback_required === 'true';
    const transferRequested = transfer_required === true || transfer_required === 'true';
    const enrichment = {
      ...(recording_url ? { recording_url } : {}),
      ...(transcript ? { transcript } : {}),
      ...(ai_summary ? { ai_summary } : {}),
    };

    if ((recording_url || transcript) && !purpose && !caller_name && !product_interest && !callbackRequested && !transferRequested) {
      const { error } = await updateLog(enrichment);
      if (error) throw error;
      return NextResponse.json({ success: true, enrichment_only: true });
    }

    const { data: updatedLog, error: updateError } = await updateLog({
        call_status: 'completed',
        ...enrichment,
        duration_seconds: parseInt(duration_seconds, 10) || 0,
        callback_required: callbackRequested,
        callback_datetime: deadline,
        transfer_required: transferRequested,
        customer_intent: purpose,
        call_result: purpose ? 'answered' : 'unknown',
      })
      .neq('call_status', 'completed')
      .select('id')
      .maybeSingle();
    if (updateError) throw updateError;

    if (!updatedLog) {
      if (Object.keys(enrichment).length) {
        const { error } = await updateLog(enrichment).eq('call_status', 'completed');
        if (error) throw error;
      }
    }

    if (caller_name || purpose || product_interest) {
      const { data: existingLead, error: leadLookupError } = await adminClient
        .from('ai_incoming_leads')
        .select('id')
        .eq('call_log_id', existingLog.id)
        .eq('tenant_id', tenantId)
        .limit(1)
        .maybeSingle();
      if (leadLookupError) throw leadLookupError;

      if (!existingLead) {
        let crmLeadId = null;
        if (callerNumber && !existingLog.lead_id) {
          crmLeadId = await syncAiCallOutcomeToCrmLead(adminClient, {
            tenantId,
            branchCode,
            phone: callerNumber,
            name: caller_name || '',
            companyName: business_name || '',
            outcome: callbackRequested ? 'Callback' : 'Interested',
            summary: ai_summary || purpose || '',
            callbackDatetime: deadline,
            callLogId: existingLog.id,
          });
        }

        const leadPayload = {
          caller_number: callerNumber || existingLog.caller_number,
          caller_name,
          location,
          purpose,
          product_interest,
          quantity,
          business_name,
          district,
          state,
          ai_summary,
          callback_required: callbackRequested,
          callback_datetime: deadline,
          transfer_required: transferRequested,
          call_log_id: existingLog.id,
          lead_status: transferRequested
            ? 'transfer_requested'
            : callbackRequested ? 'callback_requested' : 'new',
        };
        const leadRes = await adminClient.from('ai_incoming_leads').insert({
          ...leadPayload,
          tenant_id: tenantId,
          branch_code: branchCode,
          agent_id: existingLog.agent_id || null,
          crm_lead_id: crmLeadId || existingLog.lead_id || null,
        });
        if (leadRes.error) throw leadRes.error;
      }
    }

    return NextResponse.json({ success: true, duplicate: !updatedLog }, { status: 200 });
  } catch (error) {
    if (error instanceof AiVoiceScopeError) return NextResponse.json({ error: error.message }, { status: error.status });
    console.error('Incoming AI Save Error:', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
