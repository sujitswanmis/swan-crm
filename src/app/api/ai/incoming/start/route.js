import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { aiWebhookAuthorized, parseAiWebhook } from '@/lib/aiCallCenter';
import { getRawTenantAiConfig } from '@/lib/aiConfigInternal';
import { retrieveAuthorizedKnowledge } from '@/lib/aiKnowledgeEngine';
import {
  AiVoiceScopeError,
  normalizeVoiceDid,
  readInboundVoiceContext,
  readVoiceAgent,
  validateVoiceBranch,
} from '@/lib/aiVoiceTenantScope';

function disabledResponse(transferNumber = null) {
  return NextResponse.json({
    enabled: false,
    context: transferNumber
      ? 'AI is unavailable. Offer a callback or transfer to the configured human number.'
      : 'AI is unavailable. Offer a callback.',
    transfer_number: transferNumber,
  });
}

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

    const route = await readInboundVoiceContext(adminClient, receiverNumber);
    if (!route) return disabledResponse();
    const { tenant, branchCode, settings } = route;
    const transferNumber = normalizeVoiceDid(settings?.human_transfer_number) || null;
    if (!settings?.is_incoming_ai_enabled) return disabledResponse(transferNumber);

    if (!callUuid) return NextResponse.json({ error: 'Missing call UUID' }, { status: 400 });

    const agent = await readVoiceAgent(adminClient, tenant.dbTenantId, settings.default_agent_id, branchCode);
    if (settings.default_agent_id && !agent) return disabledResponse(transferNumber);

    const { data: existingLogs, error: lookupError } = await adminClient
      .from('ai_call_logs')
      .select('id, branch_code')
      .eq('tenant_id', tenant.dbTenantId)
      .eq('plivo_call_uuid', callUuid)
      .eq('call_direction', 'incoming')
      .limit(2);
    if (lookupError) throw lookupError;
    if (existingLogs?.length > 1) return disabledResponse();
    const existingLog = existingLogs?.[0];
    if (existingLog && (existingLog.branch_code || 'all') !== branchCode) {
      const logBranch = await validateVoiceBranch(adminClient, tenant, existingLog.branch_code);
      if (logBranch !== branchCode) return disabledResponse();
    }

    let callLogId = existingLog?.id || null;
    if (!callLogId) {
      const insRes = await adminClient.from('ai_call_logs').insert({
        tenant_id: tenant.dbTenantId,
        branch_code: branchCode,
        agent_id: agent?.id || null,
        call_direction: 'incoming',
        caller_number: callerNumber,
        receiver_number: receiverNumber,
        plivo_call_uuid: callUuid,
        call_status: 'in-progress',
        raw_payload: event,
      }).select('id').single();
      if (insRes.error) throw insRes.error;
      callLogId = insRes.data?.id || null;
    }

    let agentApprovedDocIds = [];
    if (agent?.knowledge_mode === 'agent_specific') {
      const { data: links } = await adminClient.from('ai_agent_knowledge_links').select('document_id').eq('agent_id', agent.id);
      agentApprovedDocIds = (links || []).map((l) => l.document_id);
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
        branch: branchCode,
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
      transfer_number: normalizeVoiceDid(agent?.escalation_number) || transferNumber,
    }, { status: 200 });
  } catch (error) {
    if (error instanceof AiVoiceScopeError && error.status < 500) return disabledResponse();
    console.error('Incoming AI Start Error:', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
