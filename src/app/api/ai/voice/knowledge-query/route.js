import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { aiWebhookAuthorized } from '@/lib/aiCallCenter';
import { resolveAiTenantContext } from '@/lib/aiChatContext';
import { getRawTenantAiConfig } from '@/lib/aiConfigInternal';
import { retrieveAuthorizedKnowledge } from '@/lib/aiKnowledgeEngine';
import { verifyVoiceSessionToken } from '@/lib/aiVoicePipeline';

export const preferredRegion = ['bom1'];

export async function POST(req) {
  const url = new URL(req.url);
  const bearerOrQuery = url.searchParams.get('session_token') || '';
  const sessionValid = bearerOrQuery ? verifyVoiceSessionToken(bearerOrQuery) : null;
  if (!aiWebhookAuthorized(req) && !sessionValid) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const body = await req.json().catch(() => ({}));
    const query = String(body.query || body.question || body.utterance || '').trim();
    if (!query) {
      return NextResponse.json({ error: 'Query is required' }, { status: 400 });
    }

    const supabase = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL,
      process.env.SUPABASE_SERVICE_ROLE_KEY
    );

    const tenant = await resolveAiTenantContext(
      supabase,
      sessionValid?.tenantId || body.tenantId || body.company || 'TNT00002'
    );
    const aiConfig = await getRawTenantAiConfig(tenant.tenantCode || tenant.dbTenantId);
    const openAiEmbeddingKey = aiConfig?.openai?.api_key || process.env.OPENAI_API_KEY || '';

    const agentId = sessionValid?.agentId || body.agentId || null;
    let agent = null;
    let agentApprovedDocIds = [];
    if (agentId) {
      const { data } = await supabase.from('ai_agents').select('*').eq('id', agentId).maybeSingle();
      agent = data || null;
      if (agent?.knowledge_mode === 'agent_specific') {
        const { data: links } = await supabase
          .from('ai_agent_knowledge_links')
          .select('document_id')
          .eq('agent_id', agentId);
        agentApprovedDocIds = (links || []).map((l) => l.document_id);
      }
    }

    const channel = sessionValid?.channel || body.channel || 'ai_incoming_calls';
    const rag = await retrieveAuthorizedKnowledge({
      supabase,
      query,
      tenant,
      branch: agent?.branch_code || body.branch || 'all',
      channel,
      openAiEmbeddingKey,
      agentConfig: agent,
      agentApprovedDocIds,
      maxChunks: 3,
      maxCharsPerChunk: 700,
      forVoice: true,
    });

    return NextResponse.json({
      success: true,
      channel,
      totalMatched: rag.totalMatched,
      latencyMs: rag.latencyMs,
      cacheHit: rag.cacheHit,
      citations: rag.citations,
      knowledgeContext: rag.contextPrompt,
    });
  } catch (error) {
    console.error('Voice Knowledge Query Error:', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
