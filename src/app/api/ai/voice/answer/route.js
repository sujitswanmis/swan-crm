import { createHash } from 'node:crypto';
import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { waitUntil } from '@vercel/functions';
import { validateV3Signature } from 'plivo';
import { getPlivoWebhookBaseUrl } from '@/app/api/plivo/utils';
import { getRawTenantAiConfig } from '@/lib/aiConfigInternal';
import { getWorkspaceTelephonyConfig } from '@/utils/telephonyConfig';
import {
  AiVoiceScopeError,
  readInboundVoiceContext,
  readVoiceAgent,
  resolveVoiceTenant,
  validateVoiceBranch,
} from '@/lib/aiVoiceTenantScope';
import {
  signVoiceSessionToken,
  verifyVoiceSessionToken,
  resolvePlivoSpeakVoice,
  synthesizeAndHostVoiceAudio,
  prewarmVoiceKnowledgeCache,
  finalizeVoiceCallOutcome,
  buildPlivoStreamAnswerXml,
  buildPlivoTurnXml,
} from '@/lib/aiVoicePipeline';

export const preferredRegion = ['bom1'];
export const maxDuration = 60;

const HANGUP_XML = '<?xml version="1.0" encoding="UTF-8"?><Response><Hangup/></Response>';
const EMPTY_XML = '<?xml version="1.0" encoding="UTF-8"?><Response/>';
const TEST_CALL_ACTIVE_STATUSES = ['dialing', 'ringing', 'in-progress'];

function xmlResponse(xml, status = 200) {
  return new NextResponse(xml, {
    status,
    headers: { 'Content-Type': 'application/xml', 'Cache-Control': 'no-store' },
  });
}

function getAdmin() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY,
    { auth: { persistSession: false, autoRefreshToken: false } }
  );
}

async function verifyInboundProvider(req, url, baseUrl, tenant, form) {
  const nonce = req.headers.get('x-plivo-signature-v3-nonce');
  const signatures = [
    req.headers.get('x-plivo-signature-v3'),
    req.headers.get('x-plivo-signature-ma-v3'),
  ].filter(Boolean);
  if (!nonce || signatures.length === 0) return null;
  const tel = await getWorkspaceTelephonyConfig(tenant.companyName, tenant.dbTenantId);
  if (!tel?.authToken) return null;
  const publicUrl = `${new URL(baseUrl).origin}${url.pathname}${url.search}`;
  return signatures.some((signature) =>
    validateV3Signature('POST', publicUrl, nonce, tel.authToken, signature, form)
  ) ? tel : null;
}

export async function POST(req) {
  const startedAt = performance.now();
  try {
    const url = new URL(req.url);
    const rawBody = await req.text().catch(() => '');
    const form = Object.fromEntries(new URLSearchParams(rawBody));
    const tokenParam = url.searchParams.get('token') || '';
    const tokenData = tokenParam ? verifyVoiceSessionToken(tokenParam) : null;

    if (tokenParam && (!tokenData?.tenantId || tokenData.kind)) {
      return xmlResponse(HANGUP_XML, 403);
    }

    const eventName = String(form.Event || form.event || '').toLowerCase();
    const callStatusParam = String(form.CallStatus || form.call_status || '').toLowerCase();
    const testEvent = tokenData?.testCall ? tokenData.testCallEvent : null;
    if (testEvent && (!tokenData.callLogId || tokenData.direction !== 'outgoing')) {
      return xmlResponse(HANGUP_XML, 403);
    }
    const isHangup = testEvent === 'hangup' || eventName === 'hangup' || callStatusParam === 'completed';
    const supabase = getAdmin();
    const baseUrl = getPlivoWebhookBaseUrl(req).replace(/\/$/, '');
    const callUuid = form.CallUUID || form.call_uuid || '';
    const fromNumber = form.From || form.from || '';
    const toNumber = form.To || form.to || '';
    const direction = tokenData?.direction === 'outgoing' ? 'outgoing' : 'incoming';
    const campaignId = tokenData?.campaignId || null;
    const customer = tokenData?.customer || {};

    const signedTenant = tokenData
      ? await resolveVoiceTenant(supabase, tokenData.tenantId).catch((error) => {
          if (error instanceof AiVoiceScopeError && error.status < 500) return null;
          throw error;
        })
      : null;
    if (tokenData && !signedTenant) return xmlResponse(HANGUP_XML, 403);
    const trackedHangup = isHangup && Boolean(tokenData?.callLogId);
    const inbound = direction === 'incoming' && !trackedHangup
      ? await readInboundVoiceContext(supabase, toNumber, { tenantId: signedTenant?.dbTenantId })
      : null;
    const tenant = direction === 'outgoing' || trackedHangup ? signedTenant : inbound?.tenant;
    if (!tenant) return xmlResponse(isHangup ? EMPTY_XML : HANGUP_XML);
    const inboundTelephony = tokenData ? null : await verifyInboundProvider(req, url, baseUrl, tenant, form);
    if (!tokenData && !inboundTelephony) return xmlResponse(HANGUP_XML, 403);
    if (tokenData?.callUuid && callUuid && tokenData.callUuid !== callUuid) {
      return xmlResponse(HANGUP_XML, 403);
    }

    const branchCode = inbound?.branchCode || (trackedHangup ? tokenData.branchCode : null);
    const settings = inbound?.settings || null;
    if (!isHangup && direction === 'incoming' && !settings?.is_incoming_ai_enabled) {
      const transferNumber = settings?.human_transfer_number || '';
      return xmlResponse(transferNumber ? buildPlivoTurnXml({
        speakText: 'Namaste. Hum aapko abhi humare executive se connect kar rahe hain.',
        transferNumber,
      }) : HANGUP_XML);
    }

    let callLog = null;
    if (tokenData?.callLogId || callUuid) {
      const query = supabase.from('ai_call_logs').select('id, plivo_call_uuid, call_status, branch_code')
        .eq('tenant_id', tenant.dbTenantId).eq('call_direction', direction);
      const result = await (tokenData?.callLogId
        ? query.eq('id', tokenData.callLogId)
        : query.eq('plivo_call_uuid', callUuid)).limit(2);
      if (result.error) throw result.error;
      if (result.data?.length > 1) return xmlResponse(isHangup ? EMPTY_XML : HANGUP_XML);
      callLog = result.data?.[0] || null;
    }
    if (tokenData?.callLogId && !callLog) return xmlResponse(HANGUP_XML, 403);
    if (callLog?.plivo_call_uuid && callUuid && callLog.plivo_call_uuid !== callUuid) {
      return xmlResponse(HANGUP_XML, 403);
    }
    if (direction === 'incoming' && branchCode && callLog && (callLog.branch_code || 'all') !== branchCode) {
      const logBranch = await validateVoiceBranch(supabase, tenant, callLog.branch_code);
      if (logBranch !== branchCode) return xmlResponse(HANGUP_XML, 403);
    }

    if (testEvent === 'ring') {
      if (callUuid && callLog?.call_status === 'dialing') {
        const update = supabase.from('ai_call_logs')
          .update({ call_status: 'ringing', plivo_call_uuid: callUuid })
          .eq('id', callLog.id).eq('tenant_id', tenant.dbTenantId).eq('call_direction', 'outgoing')
          .eq('call_status', 'dialing');
        const { error } = await (callLog.plivo_call_uuid
          ? update.eq('plivo_call_uuid', callUuid)
          : update.is('plivo_call_uuid', null));
        if (error) throw error;
      }
      return xmlResponse(EMPTY_XML);
    }

    if (isHangup) {
      if (callLog) {
        const durationSec = Number.parseInt(form.Duration || form.BillDuration || '0', 10) || 0;
        const unansweredTest = testEvent === 'hangup' && callLog.call_status !== 'in-progress' &&
          callLog.call_status !== 'completed' && durationSec <= 0;
        const terminalStatus = unansweredTest
          ? (['failed', 'rejected', 'canceled', 'cancelled'].includes(callStatusParam) ? 'failed' : 'no-answer')
          : 'completed';
        let update = supabase.from('ai_call_logs').update({
          call_status: terminalStatus,
          ...(durationSec > 0 ? { duration_seconds: durationSec } : {}),
          ...(unansweredTest ? { call_result: 'No Answer' } : {}),
          ...(testEvent && callUuid ? { plivo_call_uuid: callUuid } : {}),
          raw_payload: form,
        }).eq('id', callLog.id).eq('tenant_id', tenant.dbTenantId).eq('call_direction', direction);
        if (testEvent) update = update.in('call_status', TEST_CALL_ACTIVE_STATUSES);
        update = callLog.plivo_call_uuid
          ? update.eq('plivo_call_uuid', callLog.plivo_call_uuid)
          : update.is('plivo_call_uuid', null);
        const { data: updated, error } = await update.select('id').maybeSingle();
        if (error) throw error;
        if (updated && !unansweredTest) {
          waitUntil(finalizeVoiceCallOutcome({
            supabase,
            tenantId: tenant.dbTenantId,
            callLogId: updated.id,
            durationSeconds: durationSec,
            hangupCause: form.HangupCauseName || form.HangupCause || '',
            customerFallback: customer,
            campaignConcurrency: tokenData?.campaignConcurrency || null,
            baseUrl,
          }));
        }
      }
      return xmlResponse(EMPTY_XML);
    }

    if (!callUuid || callLog?.call_status === 'completed' ||
      (testEvent && callLog && !TEST_CALL_ACTIVE_STATUSES.includes(callLog.call_status))) {
      return xmlResponse(HANGUP_XML);
    }
    const agentId = direction === 'incoming' ? settings.default_agent_id : tokenData?.agentId;
    const [aiConfig, tel, selectedAgent] = await Promise.all([
      getRawTenantAiConfig(tenant.tenantCode || tenant.dbTenantId),
      inboundTelephony || getWorkspaceTelephonyConfig(tenant.companyName, tenant.dbTenantId),
      agentId ? readVoiceAgent(supabase, tenant.dbTenantId, agentId, inbound?.branchCode) : null,
    ]);
    if (agentId && !selectedAgent) return xmlResponse(HANGUP_XML);
    let agent = selectedAgent;
    if (!agent && direction === 'incoming') {
      agent = {
        id: null,
        name: 'Inbound AI Assistant',
        branch_code: branchCode,
        language: settings?.default_language || 'Hindi',
        system_prompt: settings?.incoming_agent_prompt || '',
        voice_mode: settings?.voice_mode || aiConfig?.voice_config?.default_voice_mode || 'xml_turn',
        escalation_number: settings?.human_transfer_number || '',
        knowledge_mode: 'all_approved_public',
      };
    }

    const requestedVoiceMode = tokenData?.voiceModeOverride || agent?.voice_mode || 'xml_turn';
    const hasStreamKey = Boolean(
      aiConfig?.voice_config?.stt_api_key ||
      aiConfig?.openai?.api_key ||
      process.env.OPENAI_API_KEY ||
      process.env.DEEPGRAM_API_KEY ||
      process.env.SARVAM_API_KEY
    );
    const wsBaseUrl = String(process.env.VOICE_STREAM_WS_URL || '').trim().replace(/\/+$/, '');
    const wsRuntimeReady = Boolean(process.env.VERCEL || wsBaseUrl);
    const useStream = (requestedVoiceMode === 'stream_ws') && hasStreamKey && wsRuntimeReady;
    const activeVoiceMode = useStream ? 'stream_ws' : 'xml_turn';
    let transportFallback = null;
    if (requestedVoiceMode !== activeVoiceMode) {
      transportFallback = requestedVoiceMode === 'stream_ws'
        ? (hasStreamKey ? 'stream_endpoint_unavailable' : 'stream_credentials_unavailable')
        : 'native_xml_answer';
    }

    const language = tokenData?.language || agent?.language || settings?.default_language || 'Hindi';
    const effectiveTtsProvider = agent?.tts_provider || aiConfig?.voice_config?.tts_provider || 'plivo_koyal';
    const effectiveVoiceId = agent?.voice_id || aiConfig?.voice_config?.tts_voice_id || '';
    const isOpenAiRealtimeVoice = Boolean(useStream && effectiveTtsProvider === 'openai_realtime');
    const { voiceAttr, languageCode, inputLanguage, useNeuralAudio } = resolvePlivoSpeakVoice({
      ttsProvider: effectiveTtsProvider,
      voiceId: effectiveVoiceId,
      language,
    });

    const companyLabel = tenant?.companyName || 'our team';
    const greeting =
      agent?.greeting_message ||
      (direction === 'outgoing'
        ? (customer?.name && customer.name !== 'Test Caller'
            ? `नमस्ते ${customer.name} जी, मैं मीरा बोल रही हूँ ${companyLabel} से। क्या अभी 1 से 2 मिनट बात करने का सही समय है?`
            : `नमस्ते! मैं मीरा बोल रही हूँ ${companyLabel} से। क्या अभी 1 से 2 मिनट बात करने का सही समय है?`)
        : `नमस्ते! मैं मीरा बोल रही हूँ ${companyLabel} AI Desk से। बताइए, मैं आपकी क्या मदद कर सकती हूँ?`);

    let callLogId = callLog?.id;
    if (!callLogId) {
      const { data: inserted, error } = await supabase.from('ai_call_logs').insert({
        tenant_id: tenant.dbTenantId,
        branch_code: inbound?.branchCode || agent?.branch_code || 'all',
        agent_id: agent?.id || null,
        call_direction: direction,
        caller_number: fromNumber,
        receiver_number: toNumber,
        plivo_call_uuid: callUuid,
        call_status: 'in-progress',
        voice_mode: activeVoiceMode,
        transcript: `AI: ${greeting}`,
        raw_payload: form,
      }).select('id').single();
      if (error) throw error;
      callLogId = inserted?.id;
    } else if (callLog.call_status !== 'in-progress' || !callLog.plivo_call_uuid) {
      let update = supabase.from('ai_call_logs').update({
        plivo_call_uuid: callUuid,
        call_status: 'in-progress',
        voice_mode: activeVoiceMode,
        transcript: `AI: ${greeting}`,
      })
        .eq('id', callLogId).eq('tenant_id', tenant.dbTenantId).eq('call_direction', direction)
        .neq('call_status', 'completed');
      if (testEvent) update = update.in('call_status', TEST_CALL_ACTIVE_STATUSES);
      update = callLog.plivo_call_uuid
        ? update.eq('plivo_call_uuid', callUuid)
        : update.is('plivo_call_uuid', null);
      const { data: updated, error } = await update.select('id').maybeSingle();
      if (error) throw error;
      if (!updated) return xmlResponse(HANGUP_XML);
    }
    if (!callLogId) return xmlResponse(HANGUP_XML);

    const activeChannel = direction === 'incoming' ? 'ai_incoming_calls' : (campaignId ? 'ai_calling_campaigns' : 'ai_outgoing_calls');
    const activeBranch = inbound?.branchCode || callLog?.branch_code || agent?.branch_code || 'all';
    waitUntil(
      prewarmVoiceKnowledgeCache({
        supabase,
        tenant,
        branch: activeBranch,
        channel: activeChannel,
        agentConfig: agent?.id ? agent : null,
      })
    );

    const sessionToken = signVoiceSessionToken({
      callLogId,
      campaignId,
      agentId: agent?.id || null,
      tenantId: tenant.dbTenantId,
      branchCode: activeBranch,
      company: tenant.companyName,
      direction,
      channel: activeChannel,
      callUuid,
      customer,
      language,
      ...(tokenData?.campaignConcurrency ? { campaignConcurrency: tokenData.campaignConcurrency } : {}),
      ...(useStream
        ? {
            greeting: greeting.slice(0, 180),
            ttsProvider: effectiveTtsProvider,
            voiceId: effectiveVoiceId,
            ...(isOpenAiRealtimeVoice ? { speakGreetingOnStream: true } : {}),
          }
        : {}),
    });

    const hostOpts = {
      supabase,
      tenantId: tenant.dbTenantId,
      tel,
      aiConfig,
      ttsProvider: effectiveTtsProvider,
      voiceId: effectiveVoiceId,
      language,
    };
    const audioStartedAt = performance.now();
    const [playAudioUrl, repromptPlayUrl] = useNeuralAudio && !isOpenAiRealtimeVoice
      ? await Promise.all([
          synthesizeAndHostVoiceAudio({ ...hostOpts, text: greeting }),
          useStream
            ? Promise.resolve('')
            : synthesizeAndHostVoiceAudio({ ...hostOpts, text: 'क्या आप लाइन पर हैं? कृपया बोलें।' }),
        ])
      : ['', ''];
    console.info('AI Voice answer timing', {
      traceId: createHash('sha256').update(String(callLogId)).digest('hex').slice(0, 12),
      requestedVoiceMode,
      activeVoiceMode,
      fallback: transportFallback,
      greetingAudio: isOpenAiRealtimeVoice ? 'stream' : playAudioUrl ? 'hosted' : 'native',
      greetingAudioMs: Math.round(performance.now() - audioStartedAt),
      totalMs: Math.round(performance.now() - startedAt),
    });

    const recordToken = signVoiceSessionToken({
      kind: 'record',
      callLogId,
      campaignId,
      tenantId: tenant.dbTenantId,
      callUuid,
      exp: Date.now() + 3600_000,
    });
    const recordUrl = `${baseUrl}/api/ai/call/result?token=${encodeURIComponent(recordToken)}`;
    const wsOrigin = wsBaseUrl
      ? wsBaseUrl.replace(/^https:/, 'wss:').replace(/^http:/, 'ws:')
      : baseUrl.replace(/^https:/, 'wss:').replace(/^http:/, 'ws:');
    const xml = useStream
      ? buildPlivoStreamAnswerXml({
          streamUrl: `${wsOrigin}/api/ai/voice/stream?token=${encodeURIComponent(sessionToken)}`,
          greetingText: isOpenAiRealtimeVoice ? '' : greeting,
          playAudioUrl: isOpenAiRealtimeVoice ? '' : playAudioUrl,
          voiceAttr,
          languageCode,
          recordCallbackUrl: recordUrl,
        })
      : buildPlivoTurnXml({
          speakText: greeting,
          playAudioUrl,
          repromptPlayUrl,
          voiceAttr,
          languageCode,
          inputLanguage,
          speechEndTimeout: '2',
          executionTimeout: 32,
          repromptTimeout: 20,
          actionUrl: `${baseUrl}/api/ai/voice/turn?token=${encodeURIComponent(sessionToken)}&turn=1&retry=0`,
          interimCallbackUrl: `${baseUrl}/api/ai/voice/interim?token=${encodeURIComponent(sessionToken)}&turn=1`,
          recordCallbackUrl: recordUrl,
        });

    return xmlResponse(xml);
  } catch (error) {
    if (error instanceof AiVoiceScopeError && error.status < 500) return xmlResponse(HANGUP_XML);
    console.error('AI Voice Answer Error', { type: error?.name || 'Error' });
    return xmlResponse(HANGUP_XML, 500);
  }
}

export async function GET() {
  return NextResponse.json({ status: 'ok', endpoint: 'AI Voice Answer Webhook', region: 'bom1' });
}
