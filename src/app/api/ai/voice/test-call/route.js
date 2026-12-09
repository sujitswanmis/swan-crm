import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import plivo from 'plivo';
import { requireAdminUser, authErrorResponse, AuthGuardError } from '@/lib/serverAuthGuard';
import { resolveAiTenantContext } from '@/lib/aiChatContext';
import { getWorkspaceTelephonyConfig } from '@/utils/telephonyConfig';
import { getPlivoWebhookBaseUrl } from '@/app/api/plivo/utils';
import { normalizeIndianPhoneNumber } from '@/app/api/plivo/phone-number';
import { logAuditAction } from '@/app/actions/audit';
import {
  processVoiceTurn,
  signVoiceSessionToken,
} from '@/lib/aiVoicePipeline';
import { isMissingSchemaError } from '@/lib/aiKnowledgeEngine';

export const preferredRegion = ['bom1'];

export async function POST(req) {
  try {
    const actor = await requireAdminUser({ allowModuleKeys: ['aicallcenter', 'aiadmin', 'calladmin'] });
    const body = await req.json().catch(() => null);
    const mode = body?.mode === 'live_call' ? 'live_call' : 'simulate';
    const agentId = body?.agentId || null;

    const supabase = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL,
      process.env.SUPABASE_SERVICE_ROLE_KEY
    );
    const tenant = await resolveAiTenantContext(supabase, actor.tenantId || actor.company || 'TNT00002');

    let agent = {};
    if (agentId) {
      const { data } = await supabase.from('ai_agents').select('*').eq('id', agentId).maybeSingle();
      if (!data) return NextResponse.json({ error: 'AI Agent not found' }, { status: 404 });
      if (!actor.isMaster && data.tenant_id && data.tenant_id !== tenant.dbTenantId) {
        return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
      }
      agent = data;
    }

    if (mode === 'simulate') {
      const utterance = String(body?.utterance || '').trim();
      if (!utterance) return NextResponse.json({ error: 'Enter a spoken question to simulate' }, { status: 400 });

      const result = await processVoiceTurn({
        supabase,
        tenant,
        agent,
        channel: body?.channel || 'ai_incoming_calls',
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
    const effectiveVoiceMode = voiceModeOverride || agent?.voice_mode || 'xml_turn';

    const logInsert = {
      tenant_id: tenant.dbTenantId,
      branch_code: agent?.branch_code || 'all',
      agent_id: agent?.id || null,
      call_direction: 'outgoing',
      caller_number: tel.fromNumber,
      receiver_number: toNumber,
      call_status: 'dialing',
      voice_mode: effectiveVoiceMode,
      ai_summary: 'Admin Test Call',
    };
    let logRes = await supabase.from('ai_call_logs').insert(logInsert).select('id').single();
    if (logRes.error && isMissingSchemaError(logRes.error)) {
      logRes = await supabase
        .from('ai_call_logs')
        .insert({
          call_direction: 'outgoing',
          caller_number: tel.fromNumber,
          receiver_number: toNumber,
          call_status: 'dialing',
          ai_summary: 'Admin Test Call',
        })
        .select('id')
        .single();
    }
    const callLogId = logRes.data?.id || null;

    const baseUrl = getPlivoWebhookBaseUrl(req).replace(/\/$/, '');
    const token = signVoiceSessionToken({
      callLogId,
      agentId: agent?.id || null,
      tenantId: tenant.dbTenantId,
      company: tenant.companyName,
      direction: 'outgoing',
      channel: 'ai_outgoing_calls',
      customer: { name: body?.customerName || 'Test Caller' },
      ...(voiceModeOverride ? { voiceModeOverride } : {}),
    });

    const answerUrl = `${baseUrl}/api/ai/voice/answer?token=${encodeURIComponent(token)}`;
    const client = new plivo.Client(tel.authId, tel.authToken);
    const callRes = await client.calls.create(tel.fromNumber, toNumber, answerUrl, {
      answerMethod: 'POST',
    });

    const requestUuid = callRes?.requestUuid || callRes?.request_uuid || null;
    if (callLogId && requestUuid) {
      await supabase.from('ai_call_logs').update({ plivo_request_uuid: requestUuid }).eq('id', callLogId);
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
      voiceMode: effectiveVoiceMode,
      callLogId,
      requestUuid,
      from: tel.fromNumber,
      to: toNumber,
    });
  } catch (error) {
    if (error instanceof AuthGuardError) return authErrorResponse(error);
    console.error('AI Test Call Error:', error);
    return NextResponse.json({ error: error.message || 'Failed to initiate test call' }, { status: 500 });
  }
}
