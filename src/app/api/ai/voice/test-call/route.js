import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { requireAdminUser, authErrorResponse, AuthGuardError } from '@/lib/serverAuthGuard';
import { AiVoiceScopeError, readVoiceAgent, resolveVoiceActorTenant, validateVoiceBranch } from '@/lib/aiVoiceTenantScope';
import { getWorkspaceTelephonyConfig } from '@/utils/telephonyConfig';
import { getPlivoWebhookBaseUrl } from '@/app/api/plivo/utils';
import { normalizeIndianPhoneNumber } from '@/app/api/plivo/phone-number';
import { logAuditAction } from '@/app/actions/audit';
import { EXTERNAL_VOICE_CHANNELS } from '@/lib/aiKnowledgeEngine';
import {
  processVoiceTurn,
  signVoiceSessionToken,
} from '@/lib/aiVoicePipeline';
export const preferredRegion = ['bom1'];

const UNCONFIRMED = 'Plivo did not confirm this request. Check Call History before dialing again.';

async function sendTestDial(tel, toNumber, urls) {
  const authorization = Buffer.from(`${tel.authId}:${tel.authToken}`).toString('base64');
  try {
    const response = await fetch(`https://api.plivo.com/v1/Account/${encodeURIComponent(tel.authId)}/Call/`, {
      method: 'POST',
      headers: { Authorization: `Basic ${authorization}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: tel.fromNumber,
        to: toNumber,
        answer_url: urls.answer,
        answer_method: 'POST',
        ring_url: urls.ring,
        ring_method: 'POST',
        hangup_url: urls.hangup,
        hangup_method: 'POST',
      }),
      redirect: 'error',
      signal: AbortSignal.timeout(8000),
    });
    if (response.status >= 400 && response.status < 500 && response.status !== 408) {
      return { state: 'rejected', providerStatus: response.status };
    }
    const body = response.ok ? await response.json().catch(() => null) : null;
    const requestUuid = typeof body?.request_uuid === 'string' ? body.request_uuid.trim() : '';
    return requestUuid
      ? { state: 'accepted', requestUuid }
      : { state: 'unconfirmed', providerStatus: response.status };
  } catch {
    return { state: 'unconfirmed' };
  }
}

export async function POST(req) {
  try {
    const body = await req.json().catch(() => null);
    const mode = body?.mode === 'live_call' ? 'live_call' : 'simulate';
    const actor = await requireAdminUser({
      allowModuleKeys: ['aicallcenter', 'aiadmin', 'calladmin'],
      requireWrite: mode === 'live_call',
    });
    const agentId = body?.agentId || null;

    const supabase = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL,
      process.env.SUPABASE_SERVICE_ROLE_KEY
    );
    const tenant = await resolveVoiceActorTenant(supabase, actor, body?.tenantId);

    let agent = {};
    if (agentId) {
      const scopedAgent = await readVoiceAgent(supabase, tenant.dbTenantId, agentId);
      if (!scopedAgent) return NextResponse.json({ error: 'AI Agent not found' }, { status: 404 });
      agent = scopedAgent;
    }

    if (mode === 'simulate') {
      const utterance = String(body?.utterance || '').trim();
      if (!utterance) return NextResponse.json({ error: 'Enter a spoken question to simulate' }, { status: 400 });
      const requestedChannel = String(body?.channel || '').trim().toLowerCase();
      const channel = EXTERNAL_VOICE_CHANNELS.has(requestedChannel) ? requestedChannel : 'ai_incoming_calls';

      const result = await processVoiceTurn({
        supabase,
        tenant,
        agent,
        channel,
        utterance,
        history: Array.isArray(body?.history) ? body.history : [],
        turnIndex: Number(body?.turnIndex) || 1,
        customer: { name: body?.customerName || 'Test Caller', product_interest: body?.productInterest || '' },
        persistAudit: false,
      });

      return NextResponse.json({ success: true, mode: 'simulate', ...result });
    }

    // Live outbound test call using workspace Plivo telephony
    const toNumber = normalizeIndianPhoneNumber(body?.phoneNumber);
    if (!toNumber) {
      return NextResponse.json({ error: 'Valid 10-digit Indian phone number is required' }, { status: 400 });
    }

    const tel = await getWorkspaceTelephonyConfig(tenant.companyName, tenant.dbTenantId);
    if (!tel.authId || !tel.authToken || !tel.fromNumber) {
      return NextResponse.json({ error: 'Plivo credentials or caller ID not configured for this workspace.' }, { status: 400 });
    }

    const rawVoiceMode = String(body?.voiceMode || '').trim();
    const voiceModeOverride = (rawVoiceMode === 'stream_ws' || rawVoiceMode === 'xml_turn') ? rawVoiceMode : '';
    const effectiveVoiceMode = (voiceModeOverride || agent?.voice_mode) === 'stream_ws' ? 'stream_ws' : 'xml_turn';
    const branchCode = await validateVoiceBranch(supabase, tenant, agent?.branch_code);

    const logInsert = {
      tenant_id: tenant.dbTenantId,
      branch_code: branchCode,
      agent_id: agent?.id || null,
      call_direction: 'outgoing',
      caller_number: tel.fromNumber,
      receiver_number: toNumber,
      call_status: 'dialing',
      voice_mode: effectiveVoiceMode,
      ai_summary: 'Admin Test Call',
    };
    const logRes = await supabase.from('ai_call_logs').insert(logInsert).select('id').single();
    if (logRes.error || !logRes.data?.id) {
      return NextResponse.json({ error: 'Could not create the Test Call log. No dial was submitted.' }, { status: 503 });
    }
    const callLogId = logRes.data.id;

    const baseUrl = getPlivoWebhookBaseUrl(req).replace(/\/$/, '');
    const session = {
      callLogId,
      agentId: agent?.id || null,
      tenantId: tenant.dbTenantId,
      branchCode: logInsert.branch_code,
      company: tenant.companyName,
      direction: 'outgoing',
      channel: 'ai_outgoing_calls',
      testCall: true,
      customer: { name: body?.customerName || 'Test Caller' },
      ...(voiceModeOverride ? { voiceModeOverride } : {}),
    };
    const callback = (testCallEvent) => {
      const token = signVoiceSessionToken({ ...session, testCallEvent });
      return `${baseUrl}/api/ai/voice/answer?token=${encodeURIComponent(token)}`;
    };
    const dial = await sendTestDial(tel, toNumber, {
      answer: callback('answer'),
      ring: callback('ring'),
      hangup: callback('hangup'),
    });

    const updateLog = (fields) => supabase.from('ai_call_logs').update(fields)
      .eq('id', callLogId).eq('tenant_id', tenant.dbTenantId);
    if (dial.state !== 'accepted') {
      const rejected = dial.state === 'rejected';
      let update = updateLog({
        ai_summary: rejected ? `Plivo rejected Test Call (HTTP ${dial.providerStatus}).` : UNCONFIRMED,
        ...(rejected ? { call_status: 'failed' } : {}),
      }).eq('call_status', 'dialing');
      update = update.is('plivo_call_uuid', null);
      try {
        const { error } = await update;
        if (error) console.warn('AI Test Call status write failed', { state: dial.state });
      } catch {
        console.warn('AI Test Call status write failed', { state: dial.state });
      }
      return NextResponse.json({
        callLogId,
        dialStatus: dial.state,
        error: rejected
          ? `Plivo rejected the dial request (HTTP ${dial.providerStatus}). Check the calling configuration.`
          : UNCONFIRMED,
      }, { status: rejected ? 502 : 504 });
    }

    const requestUuid = dial.requestUuid;
    try {
      const { error } = await updateLog({ plivo_request_uuid: requestUuid });
      if (error) console.warn('AI Test Call provider reference write failed');
    } catch {
      console.warn('AI Test Call provider reference write failed');
    }
    logAuditAction({
      action: 'AI_VOICE_TEST_CALL',
      module: 'aicallcenter',
      target: toNumber,
      details: { agentId: agent?.id || null, callLogId, requestUuid },
    }).catch(() => {});

    return NextResponse.json({
      success: true,
      mode: 'live_call',
      dialStatus: 'accepted',
      voiceMode: effectiveVoiceMode,
      callLogId,
      requestUuid,
      from: tel.fromNumber,
      to: toNumber,
    });
  } catch (error) {
    if (error instanceof AuthGuardError) return authErrorResponse(error);
    if (error instanceof AiVoiceScopeError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    console.error('AI Test Call Error', { type: error?.name || 'Error' });
    return NextResponse.json({ error: 'Failed to initiate test call' }, { status: 500 });
  }
}
