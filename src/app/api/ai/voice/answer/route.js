import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { waitUntil } from '@vercel/functions';
import { getPlivoWebhookBaseUrl } from '@/app/api/plivo/utils';
import { resolveAiTenantContext } from '@/lib/aiChatContext';
import { getRawTenantAiConfig } from '@/lib/aiConfigInternal';
import { getWorkspaceTelephonyConfig } from '@/utils/telephonyConfig';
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
import { isMissingSchemaError } from '@/lib/aiKnowledgeEngine';

export const preferredRegion = ['bom1'];
export const maxDuration = 60;

function getAdmin() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY,
    { auth: { persistSession: false, autoRefreshToken: false } }
  );
}

export async function POST(req) {
  try {
    const url = new URL(req.url);
    const rawBody = await req.text().catch(() => '');
    const form = Object.fromEntries(new URLSearchParams(rawBody));
    const tokenParam = url.searchParams.get('token') || '';
    const tokenData = tokenParam ? verifyVoiceSessionToken(tokenParam) : null;

    if (tokenParam && !tokenData) {
      return new NextResponse('<?xml version="1.0" encoding="UTF-8"?><Response><Hangup/></Response>', {
        status: 403,
        headers: { 'Content-Type': 'application/xml' },
      });
    }

    const eventName = String(form.Event || form.event || '').toLowerCase();
    const callStatusParam = String(form.CallStatus || form.call_status || '').toLowerCase();
    if (eventName === 'hangup' || callStatusParam === 'completed') {
      if (tokenData?.callLogId || form.CallUUID) {
        const supabase = getAdmin();
        const durationSec = Number.parseInt(form.Duration || form.BillDuration || '0', 10) || 0;
        let resolvedLogId = tokenData?.callLogId || null;
        if (!resolvedLogId && form.CallUUID) {
          const { data: foundLog } = await supabase
            .from('ai_call_logs')
            .select('id')
            .eq('plivo_call_uuid', form.CallUUID)
            .order('created_at', { ascending: false })
            .limit(1)
            .maybeSingle();
          resolvedLogId = foundLog?.id || null;
        }
        const updates = {
          call_status: 'completed',
          ...(durationSec > 0 ? { duration_seconds: durationSec } : {}),
          raw_payload: form,
        };
        if (resolvedLogId) {
          await supabase.from('ai_call_logs').update(updates).eq('id', resolvedLogId);
          waitUntil(
            finalizeVoiceCallOutcome({
              supabase,
              callLogId: resolvedLogId,
              durationSeconds: durationSec,
              hangupCause: form.HangupCauseName || form.HangupCause || '',
              customerFallback: tokenData?.customer || {},
              campaignConcurrency: tokenData?.campaignConcurrency || null,
              baseUrl: getPlivoWebhookBaseUrl(req).replace(/\/$/, ''),
            })
          );
        }
      }
      return new NextResponse('<?xml version="1.0" encoding="UTF-8"?><Response/>', {
        status: 200,
        headers: { 'Content-Type': 'application/xml', 'Cache-Control': 'no-store' },
      });
    }

    const supabase = getAdmin();
    const baseUrl = getPlivoWebhookBaseUrl(req).replace(/\/$/, '');
    const callUuid = form.CallUUID || form.call_uuid || '';
    const fromNumber = form.From || form.from || '';
    const toNumber = form.To || form.to || '';

    let callLogId = tokenData?.callLogId || null;
    let campaignId = tokenData?.campaignId || null;
    let agentId = tokenData?.agentId || null;
    let direction = tokenData?.direction || 'incoming';
    let tenantRaw = tokenData?.tenantId || 'TNT00002';
    let customer = tokenData?.customer || {};

    let settings = null;
    if (direction === 'incoming') {
      let settingsRes = await supabase.from('ai_settings').select('*').eq('inbound_did', toNumber).limit(1).maybeSingle();
      if (settingsRes.error && isMissingSchemaError(settingsRes.error)) {
        settingsRes = await supabase.from('ai_settings').select('*').limit(1).maybeSingle();
      }
      if (!settingsRes.data) {
        const fallbackRes = await supabase.from('ai_settings').select('*').limit(1).maybeSingle();
        settings = fallbackRes.data;
      } else {
        settings = settingsRes.data;
      }

      if (!settings || !settings.is_incoming_ai_enabled) {
        const transferNum = settings?.human_transfer_number || '';
        const xml = buildPlivoTurnXml({
          speakText: 'Namaste. Hum aapko abhi humare executive se connect kar rahe hain.',
          transferNumber: transferNum,
          hangup: !transferNum,
        });
        return new NextResponse(xml, { headers: { 'Content-Type': 'application/xml' } });
      }

      tenantRaw = settings.tenant_id || settings.company_id || tenantRaw;
      agentId = agentId || settings.default_agent_id || null;
    }

    const tenant = await resolveAiTenantContext(supabase, tenantRaw);
    const [aiConfig, tel] = await Promise.all([
      getRawTenantAiConfig(tenant.tenantCode || tenant.dbTenantId),
      getWorkspaceTelephonyConfig(tenant.companyName, tenant.dbTenantId),
    ]);

    let agent = null;
    if (agentId) {
      const { data } = await supabase.from('ai_agents').select('*').eq('id', agentId).maybeSingle();
      agent = data || null;
    }
    if (!agent && direction === 'incoming') {
      agent = {
        id: null,
        name: 'Inbound AI Assistant',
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
    const activeVoiceMode = useStream ? 'stream_ws' : (requestedVoiceMode === 'stream_ws' ? 'xml_turn' : requestedVoiceMode);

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

    if (!callLogId && callUuid) {
      const insertPayload = {
        tenant_id: tenant.dbTenantId,
        agent_id: agent?.id || null,
        call_direction: direction,
        caller_number: fromNumber,
        receiver_number: toNumber,
        plivo_call_uuid: callUuid,
        call_status: 'in-progress',
        voice_mode: activeVoiceMode,
        transcript: `AI: ${greeting}`,
        raw_payload: form,
      };
      let logRes = await supabase.from('ai_call_logs').insert(insertPayload).select('id').single();
      if (logRes.error && isMissingSchemaError(logRes.error)) {
        logRes = await supabase
          .from('ai_call_logs')
          .insert({
            call_direction: direction,
            caller_number: fromNumber,
            receiver_number: toNumber,
            plivo_call_uuid: callUuid,
            call_status: 'in-progress',
            transcript: `AI: ${greeting}`,
            raw_payload: form,
          })
          .select('id')
          .single();
      }
      callLogId = logRes.data?.id || null;
    } else if (callLogId && callUuid) {
      await supabase
        .from('ai_call_logs')
        .update({
          plivo_call_uuid: callUuid,
          call_status: 'in-progress',
          voice_mode: activeVoiceMode,
          transcript: `AI: ${greeting}`,
        })
        .eq('id', callLogId);
    }

    const activeChannel = direction === 'incoming' ? 'ai_incoming_calls' : (campaignId ? 'ai_calling_campaigns' : 'ai_outgoing_calls');
    waitUntil(
      prewarmVoiceKnowledgeCache({
        supabase,
        tenant,
        branch: agent?.branch_code || 'all',
        channel: activeChannel,
        agentConfig: agent?.id ? agent : null,
      })
    );

    const sessionToken = signVoiceSessionToken({
      callLogId,
      campaignId,
      agentId: agent?.id || null,
      tenantId: tenant.dbTenantId,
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
      tel,
      aiConfig,
      ttsProvider: effectiveTtsProvider,
      voiceId: effectiveVoiceId,
      language,
    };
    const [playAudioUrl, repromptPlayUrl] = useNeuralAudio && !isOpenAiRealtimeVoice
      ? await Promise.all([
          synthesizeAndHostVoiceAudio({ ...hostOpts, text: greeting }),
          useStream
            ? Promise.resolve('')
            : synthesizeAndHostVoiceAudio({ ...hostOpts, text: 'क्या आप लाइन पर हैं? कृपया बोलें।' }),
        ])
      : ['', ''];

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

    return new NextResponse(xml, {
      status: 200,
      headers: { 'Content-Type': 'application/xml', 'Cache-Control': 'no-store' },
    });
  } catch (error) {
    console.error('AI Voice Answer Error:', error);
    return new NextResponse('<?xml version="1.0" encoding="UTF-8"?><Response><Hangup/></Response>', {
      status: 500,
      headers: { 'Content-Type': 'application/xml' },
    });
  }
}

export async function GET() {
  return NextResponse.json({ status: 'ok', endpoint: 'AI Voice Answer Webhook', region: 'bom1' });
}
