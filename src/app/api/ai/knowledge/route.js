import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import * as cheerio from 'cheerio';
import { TENANT_UUID_MAP, UUID_TO_TENANT_CODE, isUuid } from '@/lib/aiChatContext';
import { getRawTenantAiConfig } from '@/lib/aiConfigInternal';
import {
  AuthGuardError,
  requireAuthenticatedUser,
  requireAdminUser,
  assertSafePublicUrl,
  isSwanTenantOrCompany,
  authErrorResponse,
} from '@/lib/serverAuthGuard';
import { logAuditAction } from '@/app/actions/audit';
import { getTenantBranches } from '@/app/actions/tenantBranches';
import {
  KNOWLEDGE_CATEGORIES,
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

const KNOWLEDGE_ADMIN_MODULES = ['aiknowledgebase', 'aiadmin'];
const MAX_BULK_DOCUMENTS = 1000;
const BULK_READ_SIZE = 100;
const BULK_WRITE_CONCURRENCY = 10;
const BULK_FIELDS = ['branch', 'category', 'visibility', 'allowedChannels', 'externalVoiceApproved', 'isActive'];
const KNOWLEDGE_METADATA_COLUMNS = 'id, title, created_at, updated_at, tenant_id, branch_code, visibility, doc_type, category, product_ids, allowed_channels, external_voice_approved, external_voice_approved_by, external_voice_approved_at, is_active, indexing_status';

const LEGACY_TENANT_ALIASES = {
  TNT00001: ['supuja creations', 'supuja creation', 'supuja_creations'],
  TNT00002: [...SWAN_DOC_IDS, 'new swan', 'new swan group', 'new_swan_group', 'swan agro', 'nsg'],
  TNT00003: ['testing new swan group', 'testing_new_swan_group', 'testing nsg'],
};

function normalizeToken(value) {
  return String(value ?? '').trim().toLowerCase();
}

function canWriteKnowledge(actor) {
  return actor.isMaster || actor.isAdmin || KNOWLEDGE_ADMIN_MODULES.some((key) => {
    const grant = actor.roleRow?.module_access?.[key];
    return grant?.write === true || grant?.edit === true;
  });
}

function readBulkChanges(changes) {
  const fields = changes && typeof changes === 'object' && !Array.isArray(changes)
    ? Object.keys(changes)
    : [];

  if (!fields.length || fields.some((field) => !BULK_FIELDS.includes(field))) {
    throw new AuthGuardError(400, 'Choose at least one supported field to update.');
  }

  if (fields.includes('branch') && (typeof changes.branch !== 'string' || !changes.branch.trim() || changes.branch.length > 120)) {
    throw new AuthGuardError(400, 'Select a valid branch from this workspace.');
  }
  if (fields.includes('category') && !KNOWLEDGE_CATEGORIES.includes(changes.category)) {
    throw new AuthGuardError(400, 'Select a valid category.');
  }
  if (fields.includes('visibility') && !['internal', 'public'].includes(changes.visibility)) {
    throw new AuthGuardError(400, 'Choose Internal or Public visibility.');
  }
  if (fields.includes('allowedChannels') && (
    !Array.isArray(changes.allowedChannels) || !changes.allowedChannels.length ||
    changes.allowedChannels.length > KNOWLEDGE_CHANNELS.length ||
    changes.allowedChannels.some((channel) => !KNOWLEDGE_CHANNELS.includes(channel))
  )) {
    throw new AuthGuardError(400, 'Choose at least one valid channel.');
  }
  if (fields.some((field) => ['externalVoiceApproved', 'isActive'].includes(field) && typeof changes[field] !== 'boolean')) {
    throw new AuthGuardError(400, 'Select a valid approval and active status.');
  }

  return changes;
}

async function resolveBulkWorkspace(actor, { tenantId, company }) {
  const requestedInput = String((actor.isMaster ? (tenantId || company || actor.tenantId) : actor.tenantId) ?? '').trim();
  const requestedWorkspace = normalizeToken(requestedInput);
  if (!requestedWorkspace || ['all', 'all companies', 'all workspaces'].includes(requestedWorkspace)) {
    throw new AuthGuardError(400, 'Select one workspace before using Bulk Update.');
  }

  const requestedCode = requestedWorkspace.toUpperCase();
  const knownCode = Object.keys(LEGACY_TENANT_ALIASES).find((code) => (
    code === requestedCode || TENANT_UUID_MAP[code] === requestedWorkspace ||
    LEGACY_TENANT_ALIASES[code].includes(requestedWorkspace)
  ));
  const requestedId = knownCode ? TENANT_UUID_MAP[knownCode] : requestedWorkspace;
  const lookup = supabase.from('tenants').select('id, tenant_code, name');
  let tenantQuery;
  if (isUuid(requestedId)) {
    tenantQuery = lookup.eq('id', requestedId);
  } else if (/^TNT\d+$/i.test(requestedWorkspace)) {
    tenantQuery = lookup.eq('tenant_code', requestedCode);
  } else {
    tenantQuery = lookup.eq('name', requestedInput);
  }

  const { data: tenant, error } = await tenantQuery.maybeSingle();
  if (error && !knownCode) throw error;
  const id = tenant?.id || TENANT_UUID_MAP[knownCode];
  const code = tenant?.tenant_code || knownCode || UUID_TO_TENANT_CODE[id];
  if (!id) throw new AuthGuardError(400, 'Select a valid workspace before using Bulk Update.');

  const legacyAliases = LEGACY_TENANT_ALIASES[UUID_TO_TENANT_CODE[id]] || [];
  const companyName = normalizeToken(tenant?.name);
  const conflictingCompany = Object.keys(LEGACY_TENANT_ALIASES).some((legacyCode) =>
    TENANT_UUID_MAP[legacyCode] !== id && LEGACY_TENANT_ALIASES[legacyCode].includes(companyName));
  const aliases = new Set([id, code, knownCode, ...(conflictingCompany ? [] : [companyName]), ...legacyAliases].map(normalizeToken));
  aliases.delete('');
  if (!actor.isMaster && (!aliases.has(normalizeToken(actor.tenantId)) || (tenantId && !aliases.has(normalizeToken(tenantId))))) {
    throw new AuthGuardError(403, 'You can update knowledge only in your own workspace.');
  }

  return { id, code, aliases, isSwan: id === TENANT_UUID_MAP.TNT00002 };
}

async function resolveBulkBranch(workspace, branch) {
  if (branch === undefined) return undefined;
  const token = normalizeToken(branch);
  if (token === 'all') return { value: 'all', aliases: ['all', 'all branches'] };

  const { success, branches } = await getTenantBranches(workspace.id);
  if (!success) throw new AuthGuardError(503, 'Unable to load workspace branches. Try again.');

  const scopedBranches = branches.filter((entry) => {
    const branchCode = normalizeToken(entry.branch_code);
    const tenant = normalizeToken(entry.tenant_id);
    const matchesCode = workspace.code && branchCode.startsWith(`${normalizeToken(workspace.code)}-b`);
    return entry.is_active !== false && Boolean(branchCode) &&
      (workspace.code ? matchesCode : Boolean(tenant)) && (!tenant || workspace.aliases.has(tenant));
  });
  const matches = scopedBranches.filter((entry) => [entry.branch_code, entry.legacy_code, entry.custom_code]
    .some((value) => normalizeToken(value) === token));
  const matchesByCode = new Map(matches.map((entry) => [normalizeToken(entry.branch_code), entry]));
  const target = matchesByCode.get(token) || (matchesByCode.size === 1 ? matches[0] : null);
  if (!target) throw new AuthGuardError(400, 'Select an active branch from this workspace.');

  // Existing retrieval paths also receive legacy branch tokens. Keep that stored value when available.
  const preferredToken = target.legacy_code || target.custom_code;
  const value = preferredToken && /^[^\[\]\r\n]{1,120}$/.test(preferredToken) && normalizeToken(preferredToken) !== 'all'
    ? preferredToken
    : target.branch_code;
  return {
    value,
    aliases: [target.branch_code, target.legacy_code, target.custom_code].map(normalizeToken).filter(Boolean),
  };
}

function rewriteBulkTitle(title, branch, visibility) {
  const [, tenantTag = '', branchTag = '', visibilityTag = '', text] = String(title ?? '').match(
    /^(\[tenant:[^\]]+\])?(\[branch:[^\]]+\])?(\[(?:internal|public)\])?([\s\S]*)$/,
  );
  const nextBranchTag = branch === undefined ? branchTag : branch === 'all' ? '' : `[branch:${branch}]`;
  const nextVisibilityTag = visibility === undefined ? visibilityTag : `[${visibility}]`;
  return `${tenantTag}${nextBranchTag}${nextVisibilityTag}${text}`;
}

function buildBulkUpdate(row, document, changes, branch, actorId, nowIso) {
  const payload = {};
  const visibility = changes.visibility ?? document.visibility;
  const nextBranch = branch && !branch.aliases.includes(normalizeToken(document.branch)) ? branch.value : undefined;
  const nextVisibility = changes.visibility !== undefined && visibility !== document.visibility ? visibility : undefined;

  if (nextBranch !== undefined) payload.branch_code = nextBranch;
  if (nextVisibility !== undefined) payload.visibility = nextVisibility;
  if (nextBranch !== undefined || nextVisibility !== undefined) {
    payload.title = rewriteBulkTitle(row.title, nextBranch, nextVisibility);
  }
  if (changes.category !== undefined && changes.category !== document.category) payload.category = changes.category;
  if (changes.isActive !== undefined && changes.isActive !== document.isActive) payload.is_active = changes.isActive;

  const changesChannels = changes.allowedChannels !== undefined;
  const makeInternal = visibility === 'internal' && (changes.visibility !== undefined || changesChannels);
  const makePublic = nextVisibility === 'public';
  if (makeInternal || (makePublic && !changesChannels)) {
    payload.allowed_channels = ['ai_assistant_chat'];
  } else if (changesChannels) {
    payload.allowed_channels = [...new Set(changes.allowedChannels)];
  }
  if (payload.allowed_channels && Array.isArray(row.allowed_channels) &&
    payload.allowed_channels.length === row.allowed_channels.length &&
    payload.allowed_channels.every((channel) => row.allowed_channels.includes(channel))) {
    delete payload.allowed_channels;
  }

  if (changes.externalVoiceApproved === true && !document.externalVoiceApproved) {
    payload.external_voice_approved = true;
    payload.external_voice_approved_by = actorId;
    payload.external_voice_approved_at = nowIso;
  } else if (changes.externalVoiceApproved === false || makeInternal || (makePublic && changes.externalVoiceApproved !== true)) {
    if (row.external_voice_approved || row.external_voice_approved_by || row.external_voice_approved_at) {
      payload.external_voice_approved = false;
      payload.external_voice_approved_by = null;
      payload.external_voice_approved_at = null;
    }
  }

  return payload;
}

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

export async function PUT(req) {
  try {
    const actor = await requireAdminUser({
      allowModuleKeys: KNOWLEDGE_ADMIN_MODULES,
      requireWrite: true,
    });
    if (!canWriteKnowledge(actor)) throw new AuthGuardError(403, 'Knowledge Base edit permission is required.');
    const body = await req.json().catch(() => null);
    if (!Array.isArray(body?.ids) || !body.ids.length || body.ids.length > MAX_BULK_DOCUMENTS ||
      body.ids.some((id) => typeof id !== 'string' || !isUuid(id))) {
      throw new AuthGuardError(400, `Select between 1 and ${MAX_BULK_DOCUMENTS} knowledge documents.`);
    }
    if ([body.tenantId, body.company].some((value) => value != null && (typeof value !== 'string' || value.length > 160))) {
      throw new AuthGuardError(400, 'Select a valid workspace before using Bulk Update.');
    }

    const ids = [...new Set(body.ids.map(normalizeToken))];
    const changes = readBulkChanges(body.changes);
    const workspace = await resolveBulkWorkspace(actor, body);
    const idGroups = [];
    for (let start = 0; start < ids.length; start += BULK_READ_SIZE) {
      idGroups.push(ids.slice(start, start + BULK_READ_SIZE));
    }

    const reads = await Promise.all(idGroups.map((group) => supabase.from('company_documents')
      .select(KNOWLEDGE_METADATA_COLUMNS).in('id', group)));
    const readError = reads.find(({ error }) => error)?.error;
    if (readError && isMissingSchemaError(readError)) {
      throw new AuthGuardError(409, 'Bulk Update requires the Knowledge Base metadata schema.');
    }
    if (readError) throw readError;

    const rowsById = new Map(reads.flatMap(({ data }) => data || []).map((row) => [normalizeToken(row.id), row]));
    if (rowsById.size !== ids.length) {
      throw new AuthGuardError(404, 'One or more selected documents could not be found. Refresh your selection and try again.');
    }
    const documents = ids.map((id) => {
      const row = rowsById.get(id);
      return { row, document: parseKnowledgeDocumentRow(row) };
    });
    const hasOtherWorkspace = documents.some(({ document }) => {
      const tenant = normalizeToken(document.tenantId);
      return tenant ? !workspace.aliases.has(tenant) : !workspace.isSwan;
    });
    if (hasOtherWorkspace) {
      throw new AuthGuardError(403, 'All selected documents must belong to the selected workspace.');
    }
    if (changes.externalVoiceApproved === true && documents.some(({ document }) =>
      (changes.visibility ?? document.visibility) !== 'public')) {
      throw new AuthGuardError(400, 'Voice approval requires Public visibility for every selected document.');
    }

    const branch = await resolveBulkBranch(workspace, changes.branch);
    const updatedIds = [];
    const unchangedIds = [];
    const failed = [];
    for (let start = 0; start < documents.length; start += BULK_WRITE_CONCURRENCY) {
      const results = await Promise.all(documents.slice(start, start + BULK_WRITE_CONCURRENCY).map(async ({ row, document }) => {
        const nowIso = new Date().toISOString();
        const payload = buildBulkUpdate(row, document, changes, branch, actor.user.id, nowIso);
        if (!Object.keys(payload).length) return { id: document.id, changed: false };

        try {
          let update = supabase.from('company_documents')
            .update({ ...payload, updated_at: nowIso })
            .eq('id', document.id);
          for (const field of ['tenant_id', 'title', 'updated_at']) {
            update = row[field] == null ? update.is(field, null) : update.eq(field, row[field]);
          }
          const { data, error } = await update.select('id').maybeSingle();
          if (error) throw error;
          if (!data) return { id: document.id, message: 'Document changed during Bulk Update. Refresh and try again.' };
          return { id: document.id, changed: true };
        } catch (error) {
          console.error('Knowledge Base bulk document update error:', error);
          return { id: document.id, message: 'Could not update this document. Try again.' };
        }
      }));

      for (const result of results) {
        if (result.message) {
          failed.push({ id: result.id, message: result.message });
        } else if (result.changed) {
          updatedIds.push(result.id);
        } else {
          unchangedIds.push(result.id);
        }
      }
    }

    if (updatedIds.length) {
      invalidateKnowledgeCache(workspace.id);
      if (workspace.code) invalidateKnowledgeCache(workspace.code);
      await logAuditAction({
        action: 'BULK_UPDATE_KNOWLEDGE_DOCS',
        module: 'aiknowledgebase',
        target: `${updatedIds.length} knowledge documents`,
        details: { documentIds: updatedIds, changes, failedCount: failed.length },
      }).catch(() => {});
    }

    return NextResponse.json({ updatedIds, unchangedIds, failed });
  } catch (error) {
    if (error?.status) return authErrorResponse(error);
    console.error('Knowledge Base PUT Error:', error);
    return NextResponse.json({ error: 'Unable to complete Bulk Update. Try again.' }, { status: 500 });
  }
}

export async function GET(req) {
  try {
    const actor = await requireAuthenticatedUser();
    const { searchParams } = new URL(req.url);
    const reqTenantId = actor.isMaster ? (searchParams.get('tenantId') || '') : (actor.tenantId || '');
    const reqCompany = actor.isMaster ? (searchParams.get('company') || '') : (actor.company || '');
    const rawFilter = reqTenantId || reqCompany || '';
    const sinceRaw = searchParams.get('since') || '';
    const sinceMs = sinceRaw ? Date.parse(sinceRaw) : NaN;
    const validSince = Number.isFinite(sinceMs) ? new Date(sinceMs).toISOString() : null;
    const idsOnly = searchParams.get('idsOnly') === 'true';

    let isDelta = false;
    let res;
    if (idsOnly) {
      res = await supabase
        .from('company_documents')
        .select('id, title, tenant_id')
        .order('created_at', { ascending: false });
      if (res.error && isMissingSchemaError(res.error)) {
        res = await supabase
          .from('company_documents')
          .select('id, title')
          .order('created_at', { ascending: false });
      }
    } else if (validSince) {
      isDelta = true;
      res = await supabase
        .from('company_documents')
        .select(KNOWLEDGE_METADATA_COLUMNS)
        .gte('updated_at', validSince)
        .order('created_at', { ascending: false });
      if (res.error && isMissingSchemaError(res.error)) {
        isDelta = false;
        res = await supabase
          .from('company_documents')
          .select('id, title, created_at')
          .order('created_at', { ascending: false });
      }
    } else {
      res = await supabase
        .from('company_documents')
        .select(KNOWLEDGE_METADATA_COLUMNS)
        .order('created_at', { ascending: false });
      if (res.error && isMissingSchemaError(res.error)) {
        res = await supabase
          .from('company_documents')
          .select('id, title, created_at')
          .order('created_at', { ascending: false });
      }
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

    if (idsOnly) {
      return NextResponse.json({ ids: finalDocuments.map((d) => String(d.id)) });
    }

    let cursor = validSince;
    let bestMs = validSince ? Date.parse(validSince) : 0;
    for (const d of finalDocuments) {
      const rawTs = d.updated_at || d.updatedAt || d.created_at || d.createdAt;
      if (!rawTs) continue;
      const ms = Date.parse(rawTs);
      if (Number.isFinite(ms) && ms > bestMs) {
        bestMs = ms;
        cursor = new Date(ms).toISOString();
      }
    }

    return NextResponse.json({
      documents: finalDocuments,
      canBulkUpdate: canWriteKnowledge(actor),
      isDelta,
      cursor,
    });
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
