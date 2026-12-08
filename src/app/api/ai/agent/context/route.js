import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { aiWebhookAuthorized, parseAiWebhook, normalizeAiNumber } from '@/lib/aiCallCenter';
import { resolveAiTenantContext } from '@/lib/aiChatContext';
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
    const contactId = data.contact_id;

    if (!customerNumber && !contactId) {
      return NextResponse.json({ error: 'Missing contact identity' }, { status: 400 });
    }

    let query = adminClient
      .from('ai_call_logs')
      .select('id, contact_id, campaign_id, tenant_id, agent_id')
      .eq('call_direction', 'outgoing')
      .eq('call_status', 'dialing');
    query = contactId ? query.eq('contact_id', contactId) : query.eq('receiver_number', customerNumber);
    const { data: callLog } = await query.order('created_at', { ascending: false }).limit(1).maybeSingle();

    if (!callLog || !callLog.contact_id) {
      return NextResponse.json({ error: 'No active context found for this number' }, { status: 404 });
    }

    const { data: campaign } = await adminClient
      .from('ai_campaigns')
      .select('*')
      .eq('id', callLog.campaign_id)
      .single();

    const { data: contact } = await adminClient
      .from('ai_campaign_contacts')
      .select('*')
      .eq('id', callLog.contact_id)
      .single();

    const tenant = await resolveAiTenantContext(
      adminClient,
      callLog.tenant_id || campaign?.tenant_id || 'TNT00002'
    );

    let agent = null;
    let approvedIds = [];
    const targetAgentId = callLog.agent_id || campaign?.agent_id || null;
    if (targetAgentId) {
      const { data: ag } = await adminClient.from('ai_agents').select('*').eq('id', targetAgentId).maybeSingle();
      agent = ag || null;
      if (agent?.knowledge_mode === 'agent_specific') {
        const { data: links } = await adminClient.from('ai_agent_knowledge_links').select('document_id').eq('agent_id', agent.id);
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
        branch: agent.branch_code || campaign?.branch_code || 'all',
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
    console.error('Agent Context Error:', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
