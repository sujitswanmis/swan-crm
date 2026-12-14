import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { aiWebhookAuthorized } from '@/lib/aiCallCenter';
import { AiVoiceScopeError, readVoiceAgent, resolveVoiceTenant, validateVoiceBranch } from '@/lib/aiVoiceTenantScope';
import { getRawTenantAiConfig } from '@/lib/aiConfigInternal';
import { retrieveAuthorizedKnowledge } from '@/lib/aiKnowledgeEngine';
import { verifyVoiceSessionToken } from '@/lib/aiVoicePipeline';
import { readVoiceSessionCall } from '@/lib/aiVoiceHelpers';

export const preferredRegion = ['bom1'];
const VOICE_CHANNELS = new Set(['ai_incoming_calls', 'ai_outgoing_calls', 'ai_calling_campaigns']);

export async function POST(req) {
  const url = new URL(req.url);
  const bearerOrQuery = url.searchParams.get('session_token') || '';
  const sessionValid = bearerOrQuery ? verifyVoiceSessionToken(bearerOrQuery) : null;
  if (bearerOrQuery ? !sessionValid : !aiWebhookAuthorized(req)) {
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

    const scope = sessionValid ? await readVoiceSessionCall(supabase, sessionValid) : null;
    const tenant = scope?.tenant || await resolveVoiceTenant(supabase, body.tenantId || body.company);
    const requestedBranch = scope?.branchCode || (body.branch ? await validateVoiceBranch(supabase, tenant, body.branch) : null);
    const aiConfig = await getRawTenantAiConfig(tenant.tenantCode || tenant.dbTenantId);
    const openAiEmbeddingKey = aiConfig?.openai?.api_key || process.env.OPENAI_API_KEY || '';

    const agentId = sessionValid ? sessionValid.agentId : body.agentId;
    let agent = null;
    let agentApprovedDocIds = [];
    if (agentId) {
      agent = await readVoiceAgent(supabase, tenant.dbTenantId, agentId, requestedBranch);
      if (!agent) return NextResponse.json({ error: 'AI Agent not found' }, { status: 404 });
      if (agent?.knowledge_mode === 'agent_specific') {
        const { data: links } = await supabase
          .from('ai_agent_knowledge_links')
          .select('document_id')
          .eq('agent_id', agentId);
        agentApprovedDocIds = (links || []).map((l) => l.document_id);
      }
    }

    const channel = sessionValid ? (sessionValid.channel || 'ai_incoming_calls') : (body.channel || 'ai_incoming_calls');
    if (!VOICE_CHANNELS.has(channel)) return NextResponse.json({ error: 'Invalid voice channel' }, { status: 400 });
    const rag = await retrieveAuthorizedKnowledge({
      supabase,
      query,
      tenant,
      branch: requestedBranch || await validateVoiceBranch(supabase, tenant, agent?.branch_code),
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
    if (error instanceof AiVoiceScopeError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    console.error('Voice Knowledge Query Error', { type: error?.name || 'Error' });
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
