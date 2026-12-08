import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { aiWebhookAuthorized, parseAiWebhook } from '@/lib/aiCallCenter';
import { resolveAiTenantContext } from '@/lib/aiChatContext';
import { getRawTenantAiConfig } from '@/lib/aiConfigInternal';
import { retrieveAuthorizedKnowledge, isMissingSchemaError } from '@/lib/aiKnowledgeEngine';

export async function POST(req) {
  if (!aiWebhookAuthorized(req)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  try {
    const adminClient = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL,
      process.env.SUPABASE_SERVICE_ROLE_KEY
    );

    const event = await parseAiWebhook(req);
    const receiverNumber = event.To || event.to || '';
    const callerNumber = event.From || event.from || '';
    const callUuid = event.CallUUID || event.call_uuid || '';

    let settingsRes = receiverNumber
      ? await adminClient.from('ai_settings').select('*').eq('inbound_did', receiverNumber).limit(1).maybeSingle()
      : { data: null };
    if (settingsRes.error && isMissingSchemaError(settingsRes.error)) {
      settingsRes = { data: null };
    }
    if (!settingsRes.data) {
      settingsRes = await adminClient.from('ai_settings').select('*').limit(1).maybeSingle();
    }
    const settings = settingsRes.data;

    if (!settings || !settings.is_incoming_ai_enabled) {
      return NextResponse.json({
        enabled: false,
        context: 'AI is unavailable. Offer a callback or transfer to the configured human number.',
        transfer_number: settings?.human_transfer_number || null,
      });
    }

    if (!callUuid) return NextResponse.json({ error: 'Missing call UUID' }, { status: 400 });

    const tenant = await resolveAiTenantContext(
      adminClient,
      settings.tenant_id || settings.company_id || 'TNT00002'
    );

    const { data: existingLog } = await adminClient
      .from('ai_call_logs')
      .select('id')
      .eq('plivo_call_uuid', callUuid)
      .eq('call_direction', 'incoming')
      .limit(1)
      .maybeSingle();

    let callLogId = existingLog?.id || null;
    if (!callLogId) {
      let insRes = await adminClient.from('ai_call_logs').insert({
        tenant_id: tenant.dbTenantId,
        agent_id: settings.default_agent_id || null,
        call_direction: 'incoming',
        caller_number: callerNumber,
        receiver_number: receiverNumber,
        plivo_call_uuid: callUuid,
        call_status: 'in-progress',
        raw_payload: event,
      }).select('id').single();

      if (insRes.error && isMissingSchemaError(insRes.error)) {
        insRes = await adminClient.from('ai_call_logs').insert({
          call_direction: 'incoming',
          caller_number: callerNumber,
          receiver_number: receiverNumber,
          plivo_call_uuid: callUuid,
          call_status: 'in-progress',
          raw_payload: event,
        }).select('id').single();
      }
      if (insRes.error) throw insRes.error;
      callLogId = insRes.data?.id || null;
    }

    let agent = null;
    let agentApprovedDocIds = [];
    if (settings.default_agent_id) {
      const { data: ag } = await adminClient.from('ai_agents').select('*').eq('id', settings.default_agent_id).maybeSingle();
      agent = ag || null;
      if (agent?.knowledge_mode === 'agent_specific') {
        const { data: links } = await adminClient.from('ai_agent_knowledge_links').select('document_id').eq('agent_id', agent.id);
        agentApprovedDocIds = (links || []).map((l) => l.document_id);
      }
    }

    // Strict channel-authorized & external-voice-approved RAG only (never dumps internal or cross-tenant docs)
    let knowledgeContext = '';
    try {
      const aiConfig = await getRawTenantAiConfig(tenant.tenantCode || tenant.dbTenantId);
      const openAiKey = aiConfig?.openai?.api_key || process.env.OPENAI_API_KEY || '';
      const queryHint = event.question || event.product_interest || 'company products overview';
      const rag = await retrieveAuthorizedKnowledge({
        supabase: adminClient,
        query: queryHint,
        tenant,
        branch: agent?.branch_code || settings.branch_code || 'all',
        channel: 'ai_incoming_calls',
        openAiEmbeddingKey: openAiKey,
        agentConfig: agent || { knowledge_mode: 'all_approved_public' },
        agentApprovedDocIds,
        maxChunks: 3,
        maxCharsPerChunk: 680,
        forVoice: true,
      });
      knowledgeContext = rag.contextPrompt || '';
    } catch (err) {
      console.error('Authorized voice RAG error:', err);
    }

    const basePrompt = agent?.system_prompt || settings.incoming_agent_prompt || '';
    const fullContext = `${basePrompt}${knowledgeContext}`;

    return NextResponse.json({
      context: fullContext,
      call_log_id: callLogId,
      language: agent?.language || settings.default_language || 'Hindi',
      transfer_number: agent?.escalation_number || settings.human_transfer_number || null,
    }, { status: 200 });
  } catch (error) {
    console.error('Incoming AI Start Error:', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
