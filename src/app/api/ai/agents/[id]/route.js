import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { requireAdminUser, authErrorResponse, AuthGuardError } from '@/lib/serverAuthGuard';
import {
  AiVoiceScopeError,
  readVoiceAgent,
  resolveVoiceActorTenant,
  validateVoiceBranch,
  validateVoiceDocumentIds,
} from '@/lib/aiVoiceTenantScope';
import { getRawTenantAiConfig } from '@/lib/aiConfigInternal';
import { logAuditAction } from '@/app/actions/audit';
import { fetchAuthorizedDocumentsMeta, retrieveAuthorizedKnowledge } from '@/lib/aiKnowledgeEngine';

const AI_CALL_MODULES = ['aicallcenter', 'aiadmin', 'calladmin'];
const VOICE_CHANNELS = new Set(['ai_incoming_calls', 'ai_outgoing_calls', 'ai_calling_campaigns']);

function getAdmin() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY
  );
}

async function readAgentScope(supabase, actor, id, requestedTenant) {
  const tenant = await resolveVoiceActorTenant(supabase, actor, requestedTenant);
  const agent = await readVoiceAgent(supabase, tenant.dbTenantId, id);
  if (!agent) throw new AiVoiceScopeError(404, 'Agent not found');
  return { tenant, agent };
}

async function readAgentLinks(supabase, tenantId, agentId) {
  const { data, error } = await supabase.from('ai_agent_knowledge_links').select('document_id')
    .eq('tenant_id', tenantId).eq('agent_id', agentId);
  if (error) throw error;
  return (data || []).map((link) => link.document_id);
}

function agentError(error) {
  if (error instanceof AuthGuardError) return authErrorResponse(error);
  if (error instanceof AiVoiceScopeError) return NextResponse.json({ error: error.message }, { status: error.status });
  console.error('AI voice agent request failed:', error);
  return NextResponse.json({ error: 'AI agent request failed' }, { status: 500 });
}

export async function GET(req, { params }) {
  try {
    const actor = await requireAdminUser({ allowModuleKeys: AI_CALL_MODULES });
    const { id } = await params;
    const supabase = getAdmin();
    const { searchParams } = new URL(req.url);
    const { tenant, agent } = await readAgentScope(supabase, actor, id, searchParams.get('tenantId') || searchParams.get('company'));
    const approvedIds = await readAgentLinks(supabase, tenant.dbTenantId, id);

    const authorizedDocs = await fetchAuthorizedDocumentsMeta(supabase, {
      tenant,
      branch: agent.branch_code || 'all',
      channel: agent.direction === 'outbound' ? 'ai_outgoing_calls' : 'ai_incoming_calls',
      agentConfig: agent,
      agentApprovedDocIds: approvedIds,
    });

    return NextResponse.json({
      agent: { ...agent, agent_approved_document_ids: approvedIds },
      authorizedDocs,
    });
  } catch (error) {
    return agentError(error);
  }
}

export async function PATCH(req, { params }) {
  try {
    const actor = await requireAdminUser({ allowModuleKeys: AI_CALL_MODULES, requireWrite: true });
    const { id } = await params;
    const body = await req.json().catch(() => null);
    const supabase = getAdmin();

    const { tenant } = await readAgentScope(supabase, actor, id, body?.tenantId || body?.company);

    const fields = {};
    const allow = [
      'name', 'description', 'branch_code', 'direction', 'status', 'language',
      'system_prompt', 'greeting_message', 'llm_provider', 'llm_model',
      'stt_provider', 'tts_provider', 'voice_id', 'voice_mode', 'knowledge_mode',
      'selected_categories', 'selected_document_ids', 'selected_product_ids',
      'escalation_mode', 'escalation_number', 'india_only_enforced', 'max_call_seconds',
    ];
    for (const k of allow) {
      if (body?.[k] !== undefined) fields[k] = body[k];
    }
    if (fields.branch_code !== undefined) {
      fields.branch_code = await validateVoiceBranch(supabase, tenant, fields.branch_code);
    }
    if (fields.selected_document_ids !== undefined) {
      fields.selected_document_ids = await validateVoiceDocumentIds(supabase, tenant, fields.selected_document_ids);
    }
    const hasLinkUpdate = Array.isArray(body?.agent_approved_document_ids);
    const [existingLinks, requestedLinks] = hasLinkUpdate ? await Promise.all([
      readAgentLinks(supabase, tenant.dbTenantId, id),
      validateVoiceDocumentIds(supabase, tenant, body.agent_approved_document_ids),
    ]) : [[], []];
    fields.updated_at = new Date().toISOString();

    const { data: updated, error } = await supabase
      .from('ai_agents')
      .update(fields)
      .eq('tenant_id', tenant.dbTenantId)
      .eq('id', id)
      .select('*')
      .single();
    if (error) throw error;

    let linkError;
    if (hasLinkUpdate) {
      const toAdd = requestedLinks.filter((docId) => !existingLinks.includes(docId));
      const toRemove = existingLinks.filter((docId) => !requestedLinks.includes(docId));
      if (toAdd.length > 0) {
        ({ error: linkError } = await supabase.from('ai_agent_knowledge_links').upsert(
          toAdd.map((docId) => ({
            tenant_id: tenant.dbTenantId,
            agent_id: id,
            document_id: docId,
            approved_by: actor.user.id,
          })),
          { onConflict: 'agent_id,document_id', ignoreDuplicates: true }
        ));
      }
      if (!linkError && toRemove.length > 0) {
        ({ error: linkError } = await supabase.from('ai_agent_knowledge_links').delete()
          .eq('tenant_id', tenant.dbTenantId).eq('agent_id', id).in('document_id', toRemove));
      }
    }

    logAuditAction({
      action: 'UPDATE_AI_VOICE_AGENT',
      module: 'aicallcenter',
      target: updated.name,
      details: { agentId: id, knowledgeMode: updated.knowledge_mode, voiceMode: updated.voice_mode },
    }).catch(() => {});

    if (linkError) console.error('AI voice agent link update failed:', linkError);
    return NextResponse.json({
      success: true,
      agent: updated,
      ...(linkError ? { warning: 'Agent saved. Some knowledge links could not be updated.' } : {}),
    });
  } catch (error) {
    return agentError(error);
  }
}

export async function POST(req, { params }) {
  try {
    const actor = await requireAdminUser({ allowModuleKeys: AI_CALL_MODULES });
    const { id } = await params;
    const body = await req.json().catch(() => null);
    if (body?.action !== 'test_retrieval') {
      return NextResponse.json({ error: 'Unsupported action' }, { status: 400 });
    }
    const query = String(body?.query || '').trim();
    if (!query) return NextResponse.json({ error: 'Query is required' }, { status: 400 });

    const supabase = getAdmin();
    const { tenant, agent } = await readAgentScope(supabase, actor, id, body?.tenantId || body?.company);
    const approvedIds = await readAgentLinks(supabase, tenant.dbTenantId, id);

    const aiCfg = await getRawTenantAiConfig(tenant.tenantCode || tenant.dbTenantId);
    const openAiKey = aiCfg?.openai?.api_key || process.env.OPENAI_API_KEY || '';
    const channel = VOICE_CHANNELS.has(body?.channel) ? body.channel
      : (agent.direction === 'outbound' ? 'ai_outgoing_calls' : 'ai_incoming_calls');

    const rag = await retrieveAuthorizedKnowledge({
      supabase,
      query,
      tenant,
      branch: agent.branch_code || 'all',
      channel,
      openAiEmbeddingKey: openAiKey,
      agentConfig: agent,
      agentApprovedDocIds: approvedIds,
      maxChunks: 4,
      maxCharsPerChunk: 700,
      forVoice: true,
      bypassCache: true,
    });

    return NextResponse.json({ success: true, ...rag });
  } catch (error) {
    return agentError(error);
  }
}
