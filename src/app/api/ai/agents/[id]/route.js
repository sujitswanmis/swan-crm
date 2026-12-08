import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { requireAdminUser, authErrorResponse, AuthGuardError } from '@/lib/serverAuthGuard';
import { resolveAiTenantContext } from '@/lib/aiChatContext';
import { getRawTenantAiConfig } from '@/lib/aiConfigInternal';
import { logAuditAction } from '@/app/actions/audit';
import { fetchAuthorizedDocumentsMeta, retrieveAuthorizedKnowledge } from '@/lib/aiKnowledgeEngine';

const AI_CALL_MODULES = ['aicallcenter', 'aiadmin', 'calladmin'];

function getAdmin() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY
  );
}

export async function GET(req, { params }) {
  try {
    const actor = await requireAdminUser({ allowModuleKeys: AI_CALL_MODULES });
    const { id } = await params;
    const supabase = getAdmin();
    const { data: agent, error } = await supabase.from('ai_agents').select('*').eq('id', id).maybeSingle();
    if (error) throw error;
    if (!agent) return NextResponse.json({ error: 'Agent not found' }, { status: 404 });

    const tenant = await resolveAiTenantContext(supabase, actor.tenantId || actor.company || agent.tenant_id);
    if (!actor.isMaster && agent.tenant_id !== tenant.dbTenantId) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const { data: links } = await supabase
      .from('ai_agent_knowledge_links')
      .select('document_id')
      .eq('agent_id', id);
    const approvedIds = (links || []).map((l) => l.document_id);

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
    if (error instanceof AuthGuardError) return authErrorResponse(error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

export async function PATCH(req, { params }) {
  try {
    const actor = await requireAdminUser({ allowModuleKeys: AI_CALL_MODULES, requireWrite: true });
    const { id } = await params;
    const body = await req.json().catch(() => null);
    const supabase = getAdmin();

    const { data: existing, error: fetchErr } = await supabase.from('ai_agents').select('*').eq('id', id).maybeSingle();
    if (fetchErr) throw fetchErr;
    if (!existing) return NextResponse.json({ error: 'Agent not found' }, { status: 404 });

    const tenant = await resolveAiTenantContext(supabase, actor.tenantId || actor.company || existing.tenant_id);
    if (!actor.isMaster && existing.tenant_id !== tenant.dbTenantId) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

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
    fields.updated_at = new Date().toISOString();

    const { data: updated, error } = await supabase
      .from('ai_agents')
      .update(fields)
      .eq('id', id)
      .select('*')
      .single();
    if (error) throw error;

    if (Array.isArray(body?.agent_approved_document_ids)) {
      await supabase.from('ai_agent_knowledge_links').delete().eq('agent_id', id);
      if (body.agent_approved_document_ids.length > 0) {
        await supabase.from('ai_agent_knowledge_links').insert(
          body.agent_approved_document_ids.map((docId) => ({
            tenant_id: existing.tenant_id,
            agent_id: id,
            document_id: docId,
            approved_by: actor.user.id,
          }))
        );
      }
    }

    logAuditAction({
      action: 'UPDATE_AI_VOICE_AGENT',
      module: 'aicallcenter',
      target: updated.name,
      details: { agentId: id, knowledgeMode: updated.knowledge_mode, voiceMode: updated.voice_mode },
    }).catch(() => {});

    return NextResponse.json({ success: true, agent: updated });
  } catch (error) {
    if (error instanceof AuthGuardError) return authErrorResponse(error);
    return NextResponse.json({ error: error.message }, { status: 500 });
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
    const { data: agent } = await supabase.from('ai_agents').select('*').eq('id', id).maybeSingle();
    if (!agent) return NextResponse.json({ error: 'Agent not found' }, { status: 404 });

    const tenant = await resolveAiTenantContext(supabase, actor.tenantId || actor.company || agent.tenant_id);
    if (!actor.isMaster && agent.tenant_id !== tenant.dbTenantId) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const { data: links } = await supabase
      .from('ai_agent_knowledge_links')
      .select('document_id')
      .eq('agent_id', id);
    const approvedIds = (links || []).map((l) => l.document_id);

    const aiCfg = await getRawTenantAiConfig(tenant.tenantCode || tenant.dbTenantId);
    const openAiKey = aiCfg?.openai?.api_key || process.env.OPENAI_API_KEY || '';
    const channel = body?.channel || (agent.direction === 'outbound' ? 'ai_outgoing_calls' : 'ai_incoming_calls');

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
    if (error instanceof AuthGuardError) return authErrorResponse(error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
