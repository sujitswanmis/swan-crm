import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import * as cheerio from 'cheerio';
import { getRawTenantAiConfig } from '@/lib/aiConfigInternal';
import {
  requireAuthenticatedUser,
  requireAdminUser,
  assertSafePublicUrl,
  isSwanTenantOrCompany,
  authErrorResponse,
} from '@/lib/serverAuthGuard';
import { logAuditAction } from '@/app/actions/audit';
import {
  KNOWLEDGE_CHANNELS,
  computeContentHash,
  invalidateKnowledgeCache,
  isMissingSchemaError,
  parseKnowledgeDocumentRow,
} from '@/lib/aiKnowledgeEngine';

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY
);

const SWAN_DOC_IDS = [
  '00000000-0000-0000-0000-000000000001',
  'tnt00002',
  'swan',
  'nsmlr',
  'nstlp',
  'nstl',
  'nse',
  'nse-1',
  'nse-2',
  'nse-6',
  'nscpl',
  'nsacpl',
];

function isDocOwnedByActor(rawTitle, actor, docTenantCol = null) {
  if (actor.isMaster) return true;
  const tenantMatch = String(rawTitle || '').match(/^\[tenant:([^\]]+)\]/);
  const rawDocTenant = docTenantCol || (tenantMatch ? tenantMatch[1] : null);
  const actorIsSwan = isSwanTenantOrCompany(actor.tenantId, actor.company);
  if (!rawDocTenant) {
    return actorIsSwan;
  }
  const docTenantLower = String(rawDocTenant).toLowerCase().trim();
  if (actorIsSwan) {
    return SWAN_DOC_IDS.some((id) => docTenantLower.includes(id));
  }
  const tLower = String(actor.tenantId || '').toLowerCase().trim();
  const cLower = String(actor.company || '').toLowerCase().trim();
  return docTenantLower === tLower || (cLower && docTenantLower === cLower);
}

function parseJsonArrayField(val, fallback = []) {
  if (Array.isArray(val)) return val.map((v) => String(v || '').trim()).filter(Boolean);
  if (typeof val === 'string' && val.trim()) {
    try {
      const parsed = JSON.parse(val);
      if (Array.isArray(parsed)) return parsed.map((v) => String(v || '').trim()).filter(Boolean);
    } catch {
      return val.split(',').map((v) => v.trim()).filter(Boolean);
    }
  }
  return fallback;
}

function sanitizeChannelList(rawChannels, visibility) {
  const valid = parseJsonArrayField(rawChannels, [])
    .map((c) => c.toLowerCase())
    .filter((c) => KNOWLEDGE_CHANNELS.includes(c));
  if (valid.length === 0) {
    return visibility === 'public'
      ? ['ai_assistant_chat', 'customer_chatbot']
      : ['ai_assistant_chat'];
  }
  if (visibility !== 'public') {
    // Internal documents are NEVER allowed on public/external voice channels
    return valid.filter((c) => c === 'ai_assistant_chat');
  }
  return [...new Set(valid)];
}

async function resolveOpenAiEmbeddingKey(tenantId) {
  let apiKey = process.env.OPENAI_API_KEY || '';
  if (!apiKey && tenantId) {
    try {
      const rawConfig = await getRawTenantAiConfig(tenantId);
      if (rawConfig?.openai?.api_key) {
        apiKey = rawConfig.openai.api_key;
      }
    } catch (_) {}
  }
  return apiKey;
}

async function generateOpenAiEmbedding(content, apiKey) {
  const embeddingResponse = await fetch('https://api.openai.com/v1/embeddings', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: 'text-embedding-3-small',
      input: content,
    }),
  });

  if (!embeddingResponse.ok) {
    const errorData = await embeddingResponse.json().catch(() => ({}));
    throw new Error(`OpenAI Embedding Error: ${errorData.error?.message || embeddingResponse.status}`);
  }
  const embeddingData = await embeddingResponse.json();
  return embeddingData.data?.[0]?.embedding;
}

function buildDbTitle({ tenantId, branch, visibility, type, title }) {
  const tenantPrefix = tenantId ? `[tenant:${tenantId}]` : '';
  const branchPrefix = branch && branch.toLowerCase() !== 'all' ? `[branch:${branch}]` : '';
  return `${tenantPrefix}${branchPrefix}[${visibility}][${type}]${title}`;
}

export async function POST(req) {
  try {
    const actor = await requireAdminUser({
      allowModuleKeys: ['aiknowledgebase', 'aiadmin'],
      requireWrite: true,
    });

    const contentType = req.headers.get('content-type') || '';
    let payload = {};
    let file = null;
    if (contentType.includes('application/json')) {
      payload = (await req.json().catch(() => null)) || {};
    } else {
      const formData = await req.formData();
      payload = Object.fromEntries(formData.entries());
      file = formData.get('file');
    }

    const title = String(payload.title || '').trim();
    const type = ['text', 'url', 'pdf'].includes(String(payload.type || 'text').toLowerCase())
      ? String(payload.type || 'text').toLowerCase()
      : 'text';
    const visibility = String(payload.visibility || 'internal').toLowerCase() === 'public' ? 'public' : 'internal';
    let content = typeof payload.content === 'string' ? payload.content : '';

    if (!title) {
      return NextResponse.json({ error: 'Title is required' }, { status: 400 });
    }

    if (type === 'text') {
      if (!content.trim()) return NextResponse.json({ error: 'Content is required for text type' }, { status: 400 });
    } else if (type === 'url') {
      const url = payload.url;
      if (!url) return NextResponse.json({ error: 'URL is required' }, { status: 400 });
      try {
        const safeUrl = await assertSafePublicUrl(url);
        const response = await fetch(safeUrl, {
          redirect: 'error',
          signal: AbortSignal.timeout(10000),
        });
        const html = await response.text();
        const $ = cheerio.load(html);
        $('script, style, nav, footer, header').remove();
        content = $('body').text().replace(/\s+/g, ' ').trim();
        if (!content) throw new Error('Could not extract any text from the URL');
      } catch (err) {
        return NextResponse.json({ error: 'Failed to scrape URL: ' + err.message }, { status: 400 });
      }
    } else if (type === 'pdf') {
      if (!content && !file) {
        return NextResponse.json({ error: 'PDF file or extracted content is required' }, { status: 400 });
      }
      if (!content) {
        try {
          if (typeof global.DOMMatrix === 'undefined') {
            global.DOMMatrix = class DOMMatrix {};
          }
          let pdfParser = require('pdf-parse');
          if (pdfParser && pdfParser.default) pdfParser = pdfParser.default;
          const bytes = await file.arrayBuffer();
          const buffer = Buffer.from(bytes);
          const pdfData = await pdfParser(buffer);
          content = pdfData.text.replace(/\s+/g, ' ').trim();
          if (!content) throw new Error('Could not extract text from PDF');
        } catch (err) {
          return NextResponse.json({ error: 'Failed to parse PDF: ' + err.message }, { status: 400 });
        }
      }
    }

    const reqTenantId = payload.tenantId || payload.company || '';
    const tenantId = actor.isMaster ? reqTenantId : (actor.tenantId || actor.company || '');
    const branch = String(payload.branch || 'all').trim() || 'all';
    const category = String(payload.category || 'general').trim().toLowerCase() || 'general';
    const productIds = parseJsonArrayField(payload.productIds, []);
    const allowedChannels = sanitizeChannelList(payload.allowedChannels, visibility);
    const externalVoiceApproved =
      visibility === 'public' &&
      (payload.externalVoiceApproved === true || payload.externalVoiceApproved === 'true');
    const isActive = payload.isActive !== false && payload.isActive !== 'false';
    const contentHash = computeContentHash(content);

    const apiKey = await resolveOpenAiEmbeddingKey(tenantId);
    if (!apiKey) {
      return NextResponse.json(
        { error: 'OpenAI API key missing for knowledge embedding. Please configure OpenAI API Key in AI Admin.' },
        { status: 500 }
      );
    }

    const embedding = await generateOpenAiEmbedding(content, apiKey);
    const dbTitle = buildDbTitle({ tenantId, branch, visibility, type, title });
    const nowIso = new Date().toISOString();

    const fullInsert = {
      title: dbTitle,
      content,
      embedding,
      tenant_id: tenantId || null,
      branch_code: branch,
      visibility,
      doc_type: type,
      category,
      product_ids: productIds,
      allowed_channels: allowedChannels,
      external_voice_approved: externalVoiceApproved,
      external_voice_approved_by: externalVoiceApproved ? actor.user.id : null,
      external_voice_approved_at: externalVoiceApproved ? nowIso : null,
      is_active: isActive,
      indexing_status: 'indexed',
      content_hash: contentHash,
      updated_at: nowIso,
    };

    let res = await supabase
      .from('company_documents')
      .insert(fullInsert)
      .select('*')
      .single();

    if (res.error && isMissingSchemaError(res.error)) {
      res = await supabase
        .from('company_documents')
        .insert({ title: dbTitle, content, embedding })
        .select('id, title, created_at')
        .single();
    }

    if (res.error) throw res.error;

    invalidateKnowledgeCache(tenantId);
    logAuditAction({
      action: 'CREATE_KNOWLEDGE_DOC',
      module: 'aiknowledgebase',
      target: title,
      details: {
        documentId: res.data.id,
        visibility,
        branch,
        category,
        allowedChannels,
        externalVoiceApproved,
      },
    }).catch(() => {});

    return NextResponse.json({
      success: true,
      document: parseKnowledgeDocumentRow(res.data),
    });
  } catch (error) {
    if (error?.status) return authErrorResponse(error);
    console.error('Knowledge Base Error:', error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

export async function PATCH(req) {
  try {
    const actor = await requireAdminUser({
      allowModuleKeys: ['aiknowledgebase', 'aiadmin'],
      requireWrite: true,
    });

    const body = await req.json().catch(() => null);
    const id = body?.id;
    if (!id) {
      return NextResponse.json({ error: 'Document ID is required' }, { status: 400 });
    }

    let existingRes = await supabase.from('company_documents').select('*').eq('id', id).maybeSingle();
    if (existingRes.error && isMissingSchemaError(existingRes.error)) {
      existingRes = await supabase
        .from('company_documents')
        .select('id, title, content, created_at')
        .eq('id', id)
        .maybeSingle();
    }
    if (existingRes.error) throw existingRes.error;
    const existingRow = existingRes.data;
    if (!existingRow) {
      return NextResponse.json({ error: 'Document not found' }, { status: 404 });
    }

    if (!isDocOwnedByActor(existingRow.title, actor, existingRow.tenant_id)) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const parsedExisting = parseKnowledgeDocumentRow(existingRow);
    const title = body.title !== undefined ? String(body.title).trim() : parsedExisting.title;
    if (!title) return NextResponse.json({ error: 'Title cannot be empty' }, { status: 400 });

    const visibility = body.visibility !== undefined
      ? (String(body.visibility).toLowerCase() === 'public' ? 'public' : 'internal')
      : parsedExisting.visibility;
    const branch = body.branch !== undefined ? (String(body.branch).trim() || 'all') : parsedExisting.branch;
    const type = parsedExisting.type || 'text';
    const category = body.category !== undefined ? (String(body.category).trim().toLowerCase() || 'general') : parsedExisting.category;
    const productIds = body.productIds !== undefined ? parseJsonArrayField(body.productIds, []) : parsedExisting.productIds;
    const allowedChannels = body.allowedChannels !== undefined
      ? sanitizeChannelList(body.allowedChannels, visibility)
      : sanitizeChannelList(parsedExisting.allowedChannels, visibility);
    const externalVoiceApproved =
      visibility === 'public' &&
      (body.externalVoiceApproved !== undefined
        ? (body.externalVoiceApproved === true || body.externalVoiceApproved === 'true')
        : parsedExisting.externalVoiceApproved);
    const isActive = body.isActive !== undefined ? body.isActive !== false : parsedExisting.isActive;
    const nextContent = body.content !== undefined ? String(body.content) : existingRow.content;

    const prevHash = existingRow.content_hash || computeContentHash(existingRow.content || '');
    const nextHash = computeContentHash(nextContent || '');
    const contentChanged = nextHash !== prevHash;

    let nextEmbedding = undefined;
    if (contentChanged) {
      const apiKey = await resolveOpenAiEmbeddingKey(parsedExisting.tenantId || actor.tenantId);
      if (!apiKey) {
        return NextResponse.json({ error: 'OpenAI API key missing to re-index updated content.' }, { status: 500 });
      }
      nextEmbedding = await generateOpenAiEmbedding(nextContent, apiKey);
    }

    const dbTitle = buildDbTitle({
      tenantId: parsedExisting.tenantId,
      branch,
      visibility,
      type,
      title,
    });
    const nowIso = new Date().toISOString();

    const updatePayload = {
      title: dbTitle,
      content: nextContent,
      branch_code: branch,
      visibility,
      category,
      product_ids: productIds,
      allowed_channels: allowedChannels,
      external_voice_approved: externalVoiceApproved,
      is_active: isActive,
      indexing_status: 'indexed',
      content_hash: nextHash,
      updated_at: nowIso,
      ...(nextEmbedding ? { embedding: nextEmbedding } : {}),
      ...(externalVoiceApproved && !parsedExisting.externalVoiceApproved
        ? { external_voice_approved_by: actor.user.id, external_voice_approved_at: nowIso }
        : {}),
    };

    let updateRes = await supabase
      .from('company_documents')
      .update(updatePayload)
      .eq('id', id)
      .select('*')
      .single();

    if (updateRes.error && isMissingSchemaError(updateRes.error)) {
      updateRes = await supabase
        .from('company_documents')
        .update({
          title: dbTitle,
          content: nextContent,
          ...(nextEmbedding ? { embedding: nextEmbedding } : {}),
        })
        .eq('id', id)
        .select('id, title, content, created_at')
        .single();
    }

    if (updateRes.error) throw updateRes.error;

    invalidateKnowledgeCache(parsedExisting.tenantId || actor.tenantId);
    logAuditAction({
      action: 'UPDATE_KNOWLEDGE_DOC',
      module: 'aiknowledgebase',
      target: title,
      details: {
        documentId: id,
        reEmbedded: contentChanged,
        visibility,
        branch,
        category,
        allowedChannels,
        externalVoiceApproved,
        isActive,
      },
    }).catch(() => {});

    return NextResponse.json({
      success: true,
      reEmbedded: contentChanged,
      document: parseKnowledgeDocumentRow(updateRes.data),
    });
  } catch (error) {
    if (error?.status) return authErrorResponse(error);
    console.error('Knowledge Base PATCH Error:', error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

export async function GET(req) {
  try {
    const actor = await requireAuthenticatedUser();
    const { searchParams } = new URL(req.url);
    const reqTenantId = actor.isMaster ? (searchParams.get('tenantId') || '') : (actor.tenantId || '');
    const reqCompany = actor.isMaster ? (searchParams.get('company') || '') : (actor.company || '');
    const rawFilter = reqTenantId || reqCompany || '';

    const fullCols = 'id, title, created_at, updated_at, tenant_id, branch_code, visibility, doc_type, category, product_ids, allowed_channels, external_voice_approved, external_voice_approved_by, external_voice_approved_at, is_active, indexing_status';
    let res = await supabase
      .from('company_documents')
      .select(fullCols)
      .order('created_at', { ascending: false });

    if (res.error && isMissingSchemaError(res.error)) {
      res = await supabase
        .from('company_documents')
        .select('id, title, created_at')
        .order('created_at', { ascending: false });
    }
    if (res.error) throw res.error;

    const parsedDocuments = (res.data || []).map((doc) => parseKnowledgeDocumentRow(doc));

    let finalDocuments = parsedDocuments;
    if (rawFilter && rawFilter.toLowerCase() !== 'all') {
      const tLower = reqTenantId.toLowerCase().trim();
      const cLower = reqCompany.toLowerCase().trim();

      const isSwanRequest = SWAN_DOC_IDS.some(
        (id) => (tLower && tLower.includes(id)) || (cLower && cLower.includes(id))
      );

      finalDocuments = parsedDocuments.filter((d) => {
        if (!d.tenantId) {
          return isSwanRequest;
        }
        const docTenantLower = d.tenantId.toLowerCase().trim();
        if (isSwanRequest) {
          return SWAN_DOC_IDS.some((id) => docTenantLower.includes(id));
        }
        return docTenantLower === tLower || (cLower && docTenantLower === cLower);
      });
    }

    return NextResponse.json({ documents: finalDocuments });
  } catch (error) {
    if (error?.status) return authErrorResponse(error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

export async function DELETE(req) {
  try {
    const actor = await requireAdminUser({
      allowModuleKeys: ['aiknowledgebase', 'aiadmin'],
      requireWrite: true,
    });
    const { searchParams } = new URL(req.url);
    const id = searchParams.get('id');

    if (!id) return NextResponse.json({ error: 'ID required' }, { status: 400 });

    const { data: docRow } = await supabase
      .from('company_documents')
      .select('id, title')
      .eq('id', id)
      .maybeSingle();

    if (!actor.isMaster) {
      if (!docRow) return NextResponse.json({ error: 'Document not found' }, { status: 404 });
      if (!isDocOwnedByActor(docRow.title, actor)) {
        return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
      }
    }

    const { error } = await supabase.from('company_documents').delete().eq('id', id);
    if (error) throw error;

    invalidateKnowledgeCache(actor.tenantId);
    logAuditAction({
      action: 'DELETE_KNOWLEDGE_DOC',
      module: 'aiknowledgebase',
      target: docRow?.title || id,
      details: { documentId: id },
    }).catch(() => {});

    return NextResponse.json({ success: true });
  } catch (error) {
    if (error?.status) return authErrorResponse(error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
