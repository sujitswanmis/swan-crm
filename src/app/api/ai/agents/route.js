import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { requireAdminUser, authErrorResponse, AuthGuardError } from '@/lib/serverAuthGuard';
import { AiVoiceScopeError, resolveVoiceActorTenant, validateVoiceBranch, validateVoiceDocumentIds } from '@/lib/aiVoiceTenantScope';
import { logAuditAction } from '@/app/actions/audit';
import { fetchAuthorizedDocumentsMeta, isMissingSchemaError } from '@/lib/aiKnowledgeEngine';

const AI_CALL_MODULES = ['aicallcenter', 'aiadmin', 'calladmin'];
const KNOWLEDGE_MODES = [
  'all_approved_public',
  'selected_categories',
  'selected_documents',
  'product_specific',
  'agent_specific',
  'none',
];

function getAdmin() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY
  );
}

export async function GET(req) {
  try {
    const actor = await requireAdminUser({ allowModuleKeys: AI_CALL_MODULES });
    const supabase = getAdmin();
    const { searchParams } = new URL(req.url);
    const tenant = await resolveVoiceActorTenant(supabase, actor, searchParams.get('tenantId') || searchParams.get('company'));

    const agentsRes = await supabase
      .from('ai_agents')
      .select('*')
      .eq('tenant_id', tenant.dbTenantId)
      .order('created_at', { ascending: false });

    if (agentsRes.error && isMissingSchemaError(agentsRes.error)) {
      return NextResponse.json({
        agents: [],
        migrationPending: true,
        message: 'Run migration 69 in Supabase to enable AI Voice Agents.',
      });
    }
    if (agentsRes.error) throw agentsRes.error;

    const agents = agentsRes.data || [];
    const enriched = await Promise.all(
      agents.map(async (ag) => {
        let approvedIds = [];
        if (ag.knowledge_mode === 'agent_specific') {
          const { data: links } = await supabase
            .from('ai_agent_knowledge_links')
            .select('document_id')
            .eq('tenant_id', tenant.dbTenantId)
            .eq('agent_id', ag.id);
          approvedIds = (links || []).map((l) => l.document_id);
        }
        let authorizedDocs = [];
        try {
          authorizedDocs = await fetchAuthorizedDocumentsMeta(supabase, {
            tenant,
            branch: ag.branch_code || 'all',
            channel: ag.direction === 'outbound' ? 'ai_outgoing_calls' : 'ai_incoming_calls',
            agentConfig: ag,
            agentApprovedDocIds: approvedIds,
          });
        } catch (_) {}

        return {
          ...ag,
          agent_approved_document_ids: approvedIds,
          authorized_docs_count: authorizedDocs.length,
          authorized_docs_preview: authorizedDocs.slice(0, 8).map((d) => ({
            id: d.id,
            title: d.title,
            category: d.category,
            branch: d.branch,
            indexingStatus: d.indexingStatus,
            isActive: d.isActive,
            externalVoiceApproved: d.externalVoiceApproved,
          })),
        };
      })
    );

    return NextResponse.json({ agents: enriched, migrationPending: false });
  } catch (error) {
    if (error instanceof AuthGuardError) return authErrorResponse(error);
    if (error instanceof AiVoiceScopeError) return NextResponse.json({ error: error.message }, { status: error.status });
    console.error('GET /api/ai/agents Error:', error);
    return NextResponse.json({ error: 'Failed to load AI agents' }, { status: 500 });
  }
}

export async function POST(req) {
  try {
    const actor = await requireAdminUser({ allowModuleKeys: AI_CALL_MODULES, requireWrite: true });
    const body = await req.json().catch(() => null);
    const name = String(body?.name || '').trim();
    if (!name) return NextResponse.json({ error: 'Agent name is required' }, { status: 400 });

    const supabase = getAdmin();
    const tenant = await resolveVoiceActorTenant(supabase, actor, body?.tenantId || body?.company);
    const [branchCode, selectedDocIds, linkDocIds] = await Promise.all([
      validateVoiceBranch(supabase, tenant, body?.branch_code),
      validateVoiceDocumentIds(supabase, tenant, body?.selected_document_ids),
      validateVoiceDocumentIds(supabase, tenant, body?.agent_approved_document_ids),
    ]);

    const knowledgeMode = KNOWLEDGE_MODES.includes(body?.knowledge_mode) ? body.knowledge_mode : 'none';
    const insertPayload = {
      tenant_id: tenant.dbTenantId,
      company: tenant.companyName,
      branch_code: branchCode,
      name: name.slice(0, 120),
      description: String(body?.description || '').slice(0, 500),
      direction: ['inbound', 'outbound', 'both'].includes(body?.direction) ? body.direction : 'both',
      status: ['active', 'paused', 'archived'].includes(body?.status) ? body.status : 'active',
      language: String(body?.language || 'Hindi').slice(0, 40),
      system_prompt: String(body?.system_prompt || '').slice(0, 8000),
      greeting_message: String(body?.greeting_message || '').slice(0, 600),
      llm_provider: String(body?.llm_provider || 'openai'),
      llm_model: String(body?.llm_model || 'gpt-4o-mini'),
      stt_provider: String(body?.stt_provider || 'plivo_speech'),
      tts_provider: String(body?.tts_provider || 'plivo_koyal'),
      voice_id: String(body?.voice_id || 'koyal-default'),
      voice_mode: ['stream_ws', 'xml_turn', 'plivo_agent'].includes(body?.voice_mode) ? body.voice_mode : 'xml_turn',
      knowledge_mode: knowledgeMode,
      selected_categories: Array.isArray(body?.selected_categories) ? body.selected_categories.map(String) : [],
      selected_document_ids: selectedDocIds,
      selected_product_ids: Array.isArray(body?.selected_product_ids) ? body.selected_product_ids.map(String) : [],
      escalation_mode: ['transfer', 'callback', 'hangup'].includes(body?.escalation_mode) ? body.escalation_mode : 'transfer',
      escalation_number: body?.escalation_number ? String(body.escalation_number).trim() : null,
      india_only_enforced: Boolean(body?.india_only_enforced),
      max_call_seconds: Math.min(1800, Math.max(60, Number(body?.max_call_seconds) || 600)),
      created_by: actor.user.id,
    };

    const { data: agent, error } = await supabase
      .from('ai_agents')
      .insert(insertPayload)
      .select('*')
      .single();

    if (error) {
      if (isMissingSchemaError(error)) {
        return NextResponse.json({ error: 'Database migration 69 is required to create AI Agents.' }, { status: 400 });
      }
      throw error;
    }

    let linkError;
    if (linkDocIds.length > 0) {
      ({ error: linkError } = await supabase.from('ai_agent_knowledge_links').insert(
        linkDocIds.map((docId) => ({
          tenant_id: tenant.dbTenantId,
          agent_id: agent.id,
          document_id: docId,
          approved_by: actor.user.id,
        }))
      ));
    }

    logAuditAction({
      action: 'CREATE_AI_VOICE_AGENT',
      module: 'aicallcenter',
      target: agent.name,
      details: { agentId: agent.id, knowledgeMode, voiceMode: agent.voice_mode },
    }).catch(() => {});

    if (linkError) console.error('AI voice agent link creation failed:', linkError);
    return NextResponse.json({
      success: true,
      agent,
      ...(linkError ? { warning: 'Agent saved. Its knowledge links could not be created.' } : {}),
    });
  } catch (error) {
    if (error instanceof AuthGuardError) return authErrorResponse(error);
    if (error instanceof AiVoiceScopeError) return NextResponse.json({ error: error.message }, { status: error.status });
    console.error('POST /api/ai/agents Error:', error);
    return NextResponse.json({ error: 'Failed to create AI agent' }, { status: 500 });
  }
}
