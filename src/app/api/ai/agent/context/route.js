import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { aiWebhookAuthorized, parseAiWebhook, normalizeAiNumber, readAiCallbackLog } from '@/lib/aiCallCenter';
import { AiVoiceScopeError, readVoiceAgent, resolveVoiceTenant, validateVoiceBranch } from '@/lib/aiVoiceTenantScope';
import { getRawTenantAiConfig } from '@/lib/aiConfigInternal';
import { retrieveAuthorizedKnowledge } from '@/lib/aiKnowledgeEngine';

export async function POST(req) {
  if (!aiWebhookAuthorized(req)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  try {
    const adminClient = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL,
      process.env.SUPABASE_SERVICE_ROLE_KEY
    );

    const data = await parseAiWebhook(req);
    const customerNumber = normalizeAiNumber(data.To || data.to || data.customer_number);
    const callLog = await readAiCallbackLog(adminClient, {
      callLogId: data.call_log_id,
      contactId: data.contact_id,
      campaignId: data.campaign_id,
      callUuid: data.CallUUID || data.call_uuid,
      direction: 'outgoing',
      dialingOnly: true,
    });
    if (!callLog.contact_id || !callLog.campaign_id ||
      (customerNumber && customerNumber !== normalizeAiNumber(callLog.receiver_number))) {
      throw new AiVoiceScopeError(404, 'No active context found for this call');
    }
    const tenant = await resolveVoiceTenant(adminClient, callLog.tenant_id);
    const tenantId = tenant.dbTenantId;
    const [campaignResult, contactResult] = await Promise.all([
      adminClient.from('ai_campaigns').select('id,script,language,branch_code,agent_id')
        .eq('id', callLog.campaign_id).eq('tenant_id', tenantId).maybeSingle(),
      adminClient.from('ai_campaign_contacts').select('name,company_name,product_interest,custom_1,custom_2')
        .eq('id', callLog.contact_id).eq('campaign_id', callLog.campaign_id).eq('tenant_id', tenantId).maybeSingle(),
    ]);
    if (campaignResult.error || contactResult.error) throw campaignResult.error || contactResult.error;
    const { data: campaign } = campaignResult;
    const { data: contact } = contactResult;
    if (!campaign || !contact) throw new AiVoiceScopeError(404, 'No active context found for this call');
    const branch = await validateVoiceBranch(adminClient, tenant, callLog.branch_code || campaign.branch_code);

    let agent = null;
    let approvedIds = [];
    const targetAgentId = callLog.agent_id || campaign?.agent_id || null;
    if (targetAgentId) {
      agent = await readVoiceAgent(adminClient, tenantId, targetAgentId, branch);
      if (!agent) throw new AiVoiceScopeError(404, 'Voice agent is unavailable for this call');
      if (agent?.knowledge_mode === 'agent_specific') {
        const { data: links, error } = await adminClient.from('ai_agent_knowledge_links').select('document_id')
          .eq('agent_id', agent.id).eq('tenant_id', tenantId);
        if (error) throw error;
        approvedIds = (links || []).map((l) => l.document_id);
      }
    }

    let ragPrompt = '';
    if (agent && agent.knowledge_mode !== 'none' && contact?.product_interest) {
      const aiConfig = await getRawTenantAiConfig(tenant.tenantCode || tenant.dbTenantId);
      const openAiKey = aiConfig?.openai?.api_key || process.env.OPENAI_API_KEY || '';
      const rag = await retrieveAuthorizedKnowledge({
        supabase: adminClient,
        query: contact.product_interest,
        tenant,
        branch,
        channel: 'ai_calling_campaigns',
        openAiEmbeddingKey: openAiKey,
        agentConfig: agent,
        agentApprovedDocIds: approvedIds,
        maxChunks: 2,
        maxCharsPerChunk: 600,
        forVoice: true,
      });
      ragPrompt = rag.contextPrompt || '';
    }

    return NextResponse.json({
      success: true,
      context: `${campaign?.script || ''}${ragPrompt}`,
      language: agent?.language || campaign?.language || 'Hindi',
      customer: {
        name: contact?.name || '',
        company_name: contact?.company_name || '',
        product_interest: contact?.product_interest || '',
        custom_1: contact?.custom_1 || '',
        custom_2: contact?.custom_2 || '',
      },
    }, { status: 200 });
  } catch (error) {
    if (error instanceof AiVoiceScopeError) return NextResponse.json({ error: error.message }, { status: error.status });
    console.error('Agent Context Error:', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
