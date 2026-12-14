import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import {
  AiVoiceScopeError,
  assertVoiceDidAvailable,
  normalizeVoiceDid,
  readInboundVoiceContext,
  readVoiceAgent,
  readVoiceSettings,
  resolveVoiceActorTenant,
  resolveVoiceTenant,
  validateVoiceBranch,
} from '../src/lib/aiVoiceTenantScope.js';

const ALPHA = { id: '40000000-0000-4000-8000-000000000001', tenant_code: 'TNT00041', name: 'Alpha Fixture' };
const BETA = { id: '40000000-0000-4000-8000-000000000002', tenant_code: 'TNT00042', name: 'Beta Fixture' };
const ALPHA_BRANCH = 'TNT00041-B0001';
const ALPHA_SECOND_BRANCH = 'TNT00041-B0002';
const BETA_BRANCH = 'TNT00042-B0001';
const BRANCH_ALIAS = 'FACTORY';
const ALPHA_DID = '+911100002041';
const ALPHA_BRANCH_DID = '+911100002141';
const BETA_DID = '+911100002042';
const BETA_BRANCH_DID = '+911100002142';
const ALPHA_HANDOFF = '+911100003041';
const BETA_HANDOFF = '+911100003042';
const ALPHA_AGENT = '40000000-0000-4000-8000-000000000011';
const ALPHA_BRANCH_AGENT = '40000000-0000-4000-8000-000000000012';
const BETA_AGENT = '40000000-0000-4000-8000-000000000013';

function makeFixture(extra = {}) {
  const tables = {
    tenants: [ALPHA, BETA],
    tenant_branches: [
      { tenant_id: ALPHA.id, tenant_code: ALPHA.tenant_code, branch_code: ALPHA_BRANCH, custom_code: BRANCH_ALIAS },
      { tenant_id: ALPHA.id, tenant_code: ALPHA.tenant_code, branch_code: ALPHA_SECOND_BRANCH },
      { tenant_id: BETA.id, tenant_code: BETA.tenant_code, branch_code: BETA_BRANCH, custom_code: BRANCH_ALIAS },
    ],
    ai_settings: [
      {
        id: 'beta-all',
        tenant_id: BETA.id,
        branch_code: 'all',
        inbound_did: BETA_DID,
        is_incoming_ai_enabled: true,
        incoming_agent_prompt: 'Beta greeting',
        default_agent_id: BETA_AGENT,
        human_transfer_number: BETA_HANDOFF,
      },
      {
        id: 'alpha-all',
        tenant_id: ALPHA.id,
        branch_code: 'all',
        inbound_did: ALPHA_DID,
        is_incoming_ai_enabled: true,
        incoming_agent_prompt: 'Alpha greeting',
        default_agent_id: ALPHA_AGENT,
      },
      {
        id: 'alpha-branch',
        tenant_id: ALPHA.id,
        branch_code: ALPHA_BRANCH,
        inbound_did: ALPHA_BRANCH_DID,
        is_incoming_ai_enabled: false,
        default_agent_id: ALPHA_BRANCH_AGENT,
        human_transfer_number: ALPHA_HANDOFF,
      },
    ],
    ai_agents: [
      { id: ALPHA_AGENT, tenant_id: ALPHA.id, branch_code: 'all', name: 'Alpha generic' },
      { id: ALPHA_BRANCH_AGENT, tenant_id: ALPHA.id, branch_code: ALPHA_BRANCH, name: 'Alpha branch' },
      { id: BETA_AGENT, tenant_id: BETA.id, branch_code: 'all', name: 'Beta generic' },
    ],
    ai_call_logs: [],
    ai_call_knowledge_audits: [],
    ai_voice_usage_logs: [],
    ai_agent_knowledge_links: [],
    company_documents: [],
    ...extra,
  };
  const data = structuredClone(tables);
  const writes = [];

  const supabase = {
    from(table) {
      assert.ok(table in data, `Unexpected table ${table}`);
      const predicates = [];
      let maxRows = Infinity;
      let ordering = null;
      let update = null;
      let insertion = null;
      const run = () => {
        const matching = data[table].filter((row) => predicates.every((predicate) => predicate(row)));
        if (ordering) {
          const { column, ascending } = ordering;
          matching.sort((a, b) => String(a[column] ?? '').localeCompare(String(b[column] ?? '')) * (ascending ? 1 : -1));
        }
        let rows = matching.slice(0, maxRows);
        if (update) {
          writes.push({ table, action: 'update', ids: rows.map((row) => row.id) });
          rows.forEach((row) => Object.assign(row, update));
        }
        if (insertion) {
          rows = [{ id: `${table}-${data[table].length}`, ...insertion }];
          writes.push({ table, action: 'insert', ids: rows.map((row) => row.id) });
          data[table].push(...rows);
        }
        return { data: structuredClone(rows), error: null };
      };
      const single = (allowMissing) => {
        const { data: rows } = run();
        if (rows.length === 1 || (allowMissing && rows.length === 0)) {
          return Promise.resolve({ data: rows[0] ?? null, error: null });
        }
        return Promise.resolve({ data: null, error: { code: 'PGRST116', message: 'Expected one row' } });
      };
      return {
        select() { return this; },
        eq(column, value) { predicates.push((row) => value !== null && row[column] === value); return this; },
        neq(column, value) { predicates.push((row) => row[column] !== value); return this; },
        is(column, value) { predicates.push((row) => (row[column] ?? null) === value); return this; },
        in(column, values) { predicates.push((row) => values.includes(row[column])); return this; },
        regexMatch(column, pattern) {
          const matcher = new RegExp(pattern.replaceAll('[:space:]', '\\s'));
          predicates.push((row) => row[column] != null && matcher.test(row[column]));
          return this;
        },
        or(filter) {
          const alternatives = filter.split(',').map((part) => {
            const [column, operator, value] = part.split('.');
            assert.ok(['is', 'eq', 'ilike'].includes(operator), `Unexpected filter ${part}`);
            return (row) => {
              if (operator === 'is') return (row[column] ?? null) === null;
              if (operator === 'ilike') return String(row[column] ?? '').toLowerCase() === value.toLowerCase();
              return row[column] === value;
            };
          });
          predicates.push((row) => alternatives.some((match) => match(row)));
          return this;
        },
        limit(count) { maxRows = count; return this; },
        order(column, { ascending = true } = {}) { ordering = { column, ascending }; return this; },
        insert(record) { insertion = record; return this; },
        update(record) { update = record; return this; },
        maybeSingle() { return single(true); },
        single() { return single(false); },
        then(resolve, reject) { return Promise.resolve(run()).then(resolve, reject); },
      };
    },
  };
  return { supabase, data, writes };
}

function scopeError(status) {
  return (error) => {
    assert.ok(error instanceof AiVoiceScopeError);
    if (status) assert.equal(error.status, status);
    return true;
  };
}

test('verified tenant codes and IDs resolve to exactly one workspace', async () => {
  const { supabase } = makeFixture();
  const alpha = await resolveVoiceTenant(supabase, ALPHA.tenant_code);
  const beta = await resolveVoiceTenant(supabase, BETA.id);
  assert.equal(alpha.dbTenantId, ALPHA.id);
  assert.equal(alpha.tenantCode, ALPHA.tenant_code);
  assert.equal(beta.dbTenantId, BETA.id);
  assert.equal(beta.tenantCode, BETA.tenant_code);
  await assert.rejects(resolveVoiceTenant(supabase, 'TNT99999'), scopeError());
  await assert.rejects(resolveVoiceTenant(supabase, '40000000-0000-4000-8000-000000000099'), scopeError());
});

test('an admin is bound to their workspace and an explicit master selection must resolve', async () => {
  const { supabase } = makeFixture();
  const regular = { isMaster: false, isAdmin: true, tenantId: ALPHA.id, roleRow: { tenant_id: ALPHA.id } };
  const master = { ...regular, isMaster: true };
  assert.equal((await resolveVoiceActorTenant(supabase, regular, ALPHA.tenant_code)).dbTenantId, ALPHA.id);
  await assert.rejects(resolveVoiceActorTenant(supabase, regular, BETA.tenant_code), scopeError(403));
  assert.equal((await resolveVoiceActorTenant(supabase, master, BETA.tenant_code)).dbTenantId, BETA.id);
  await assert.rejects(resolveVoiceActorTenant(supabase, master, 'TNT99999'), scopeError());
});

test('branch validation uses the tenant owner as well as the standardized branch code', async () => {
  const { supabase, data } = makeFixture();
  const alpha = await resolveVoiceTenant(supabase, ALPHA.tenant_code);
  assert.equal(await validateVoiceBranch(supabase, alpha, 'all'), 'all');
  assert.equal(await validateVoiceBranch(supabase, alpha, ALPHA_BRANCH), ALPHA_BRANCH);
  await assert.rejects(validateVoiceBranch(supabase, alpha, BETA_BRANCH), scopeError());
  await assert.rejects(validateVoiceBranch(supabase, alpha, 'unmapped'), scopeError());
  data.tenant_branches[0].tenant_id = BETA.id;
  await assert.rejects(validateVoiceBranch(supabase, alpha, ALPHA_BRANCH), scopeError());
});

test('branch settings override same-tenant defaults, including explicit disabled state', async () => {
  const { supabase, data, writes } = makeFixture();
  assert.equal((await readVoiceSettings(supabase, ALPHA.id, ALPHA_BRANCH)).id, 'alpha-branch');
  assert.equal((await readVoiceSettings(supabase, ALPHA.id, ALPHA_BRANCH)).is_incoming_ai_enabled, false);
  assert.equal((await readVoiceSettings(supabase, ALPHA.id, ALPHA_SECOND_BRANCH)).id, 'alpha-all');
  assert.equal(await readVoiceSettings(supabase, ALPHA.id, ALPHA_SECOND_BRANCH, { fallbackToTenant: false }), null);

  data.ai_settings = data.ai_settings.filter((row) => row.tenant_id !== ALPHA.id);
  assert.equal(await readVoiceSettings(supabase, ALPHA.id, ALPHA_BRANCH), null);
  assert.equal(await readVoiceSettings(supabase, ALPHA.id, 'all'), null);
  assert.equal((await readVoiceSettings(supabase, BETA.id, 'all')).id, 'beta-all');
  assert.deepEqual(writes, []);
});

test('a verified legacy default remains scoped and duplicate defaults fail closed', async () => {
  const { supabase, data } = makeFixture();
  const legacy = data.ai_settings.find((row) => row.id === 'alpha-all');
  legacy.branch_code = null;
  assert.equal((await readVoiceSettings(supabase, ALPHA.id)).id, 'alpha-all');
  data.ai_settings.push({ ...legacy, id: 'alpha-all-duplicate' });
  await assert.rejects(readVoiceSettings(supabase, ALPHA.id), scopeError(409));
});

test('an incoming DID selects its owning tenant and exact branch', async () => {
  const { supabase, data } = makeFixture();
  const branchNumber = '0091 11-0000-2141';
  assert.equal(normalizeVoiceDid(branchNumber), ALPHA_BRANCH_DID);
  assert.equal(normalizeVoiceDid('not a number'), '');
  const branch = await readInboundVoiceContext(supabase, branchNumber);
  assert.equal(branch.tenant.dbTenantId, ALPHA.id);
  assert.equal(branch.branchCode, ALPHA_BRANCH);
  assert.equal(branch.settings.default_agent_id, ALPHA_BRANCH_AGENT);
  assert.equal(branch.settings.is_incoming_ai_enabled, false);
  assert.equal((await readInboundVoiceContext(supabase, BETA_DID)).tenant.dbTenantId, BETA.id);
  assert.equal(await readInboundVoiceContext(supabase, '+911100002299'), null);
  assert.equal(await readInboundVoiceContext(supabase, 'unmapped'), null);

  const legacy = data.ai_settings.find((row) => row.id === 'alpha-all');
  legacy.tenant_id = null;
  assert.equal(await readInboundVoiceContext(supabase, ALPHA_DID), null);
});

test('an existing DID cannot be saved for another settings row and duplicate routing fails closed', async () => {
  const { supabase, data } = makeFixture();
  await assertVoiceDidAvailable(supabase, ALPHA_DID, 'alpha-all');
  await assert.rejects(assertVoiceDidAvailable(supabase, ALPHA_DID, 'beta-all'), scopeError(409));
  data.ai_settings.push({ ...data.ai_settings[0], id: 'duplicate-did', inbound_did: '+91 (11) 0000-2041' });
  assert.equal(await readInboundVoiceContext(supabase, ALPHA_DID), null);
  await assert.rejects(assertVoiceDidAvailable(supabase, ALPHA_DID, 'alpha-all'), scopeError(409));
});

test('a tenant-wide agent is reusable within its tenant, while a branch agent is scoped to that branch', async () => {
  const { supabase } = makeFixture();
  assert.equal((await readVoiceAgent(supabase, ALPHA.id, ALPHA_AGENT, ALPHA_BRANCH)).id, ALPHA_AGENT);
  assert.equal((await readVoiceAgent(supabase, ALPHA.id, ALPHA_BRANCH_AGENT, ALPHA_BRANCH)).id, ALPHA_BRANCH_AGENT);
  assert.equal(await readVoiceAgent(supabase, ALPHA.id, ALPHA_BRANCH_AGENT, ALPHA_SECOND_BRANCH), null);
  assert.equal(await readVoiceAgent(supabase, ALPHA.id, BETA_AGENT, ALPHA_BRANCH), null);
  assert.equal(await readVoiceAgent(supabase, BETA.id, ALPHA_AGENT), null);
});

test('Call History filters before the row limit and ignores foreign enrichment and controls', async () => {
  const alphaCall = { id: 'alpha-log', tenant_id: ALPHA.id, agent_id: BETA_AGENT, call_status: 'ringing' };
  const fixture = makeFixture({
    ai_call_logs: [
      ...Array.from({ length: 110 }, (_, i) => ({ id: `beta-log-${i}`, tenant_id: BETA.id, created_at: '2026-12-12T14:00:00+05:30' })),
      alphaCall,
    ],
    ai_call_knowledge_audits: [{ tenant_id: BETA.id, call_log_id: alphaCall.id, user_utterance: 'Beta fixture content' }],
  });
  await withRouteFixture(fixture, async ({ writes }) => {
    const { GET, POST } = await import('../src/app/api/ai/calls/route.js');
    const response = await GET(new Request('https://fixture.invalid/api/ai/calls?mode=history'));
    assert.equal(response.status, 200);
    const { calls } = await response.json();
    assert.deepEqual(calls.map(({ id }) => id), [alphaCall.id]);
    assert.equal(calls[0].agent_name, null);
    assert.deepEqual(calls[0].knowledge_audits, []);
    const control = await POST(new Request('https://fixture.invalid/api/ai/calls', {
      method: 'POST', body: JSON.stringify({ action: 'transfer', callLogId: 'beta-log-0' }),
    }));
    assert.equal(control.status, 404);
    assert.deepEqual(writes, []);
  });
});

test('Usage hides another tenant even if a matching usage row supplies that tenant\'s call ID', async () => {
  const fixture = makeFixture({
    ai_call_logs: [{ id: 'beta-details', tenant_id: BETA.id, caller_number: BETA_DID, duration_seconds: 30 }],
    ai_voice_usage_logs: [
      { id: 'alpha-simulation', tenant_id: ALPHA.id },
      { id: 'foreign-parent', tenant_id: ALPHA.id, call_log_id: 'beta-details' },
      { id: 'beta-turn', tenant_id: BETA.id, call_log_id: 'beta-details' },
    ],
  });
  await withRouteFixture(fixture, async () => {
    const { GET } = await import('../src/app/api/ai/usage/route.js');
    const response = await GET(new Request('https://fixture.invalid/api/ai/usage'));
    assert.equal(response.status, 200);
    const data = await response.json();
    assert.deepEqual(data.logs.map(({ id }) => id), ['alpha-simulation']);
    assert.equal(data.summary.totalCalls, 1);
    assert.ok(!JSON.stringify(data).includes(BETA_DID));
  });
});

test('Agent details and link edits require the selected workspace and a document it owns', async () => {
  const betaDocument = '40000000-0000-4000-8000-000000000222';
  const fixture = makeFixture({ company_documents: [{ id: betaDocument, tenant_id: BETA.id }] });
  await withRouteFixture(fixture, async ({ actor, writes }) => {
    const { GET, PATCH } = await import('../src/app/api/ai/agents/[id]/route.js');
    const betaParams = { params: Promise.resolve({ id: BETA_AGENT }) };
    assert.equal((await GET(new Request('https://fixture.invalid/agent'), betaParams)).status, 404);
    assert.equal((await PATCH(new Request('https://fixture.invalid/agent', {
      method: 'PATCH', body: JSON.stringify({ selected_document_ids: [betaDocument] }),
    }), { params: Promise.resolve({ id: ALPHA_AGENT }) })).status, 400);
    assert.deepEqual(writes, []);
    actor.isMaster = true;
    const selected = await GET(new Request(`https://fixture.invalid/agent?tenantId=${BETA.tenant_code}`), betaParams);
    assert.equal(selected.status, 200);
    assert.equal((await selected.json()).agent.id, BETA_AGENT);
  });
});

test('Campaign listing and detail lookup require the selected workspace before reading child records', async () => {
  const alphaCampaign = '40000000-0000-4000-8000-000000000141';
  const betaCampaign = '40000000-0000-4000-8000-000000000142';
  const fixture = makeFixture({
    ai_campaigns: [
      { id: alphaCampaign, tenant_id: ALPHA.id, agent_id: BETA_AGENT, name: 'Alpha fixture campaign' },
      { id: betaCampaign, tenant_id: BETA.id, agent_id: BETA_AGENT, name: 'Beta fixture campaign' },
    ],
  });
  await withRouteFixture(fixture, async () => {
    const { GET } = await import('../src/app/api/ai/campaigns/route.js');
    const response = await GET(new Request('https://fixture.invalid/api/ai/campaigns'));
    assert.equal(response.status, 200);
    const { campaigns } = await response.json();
    assert.deepEqual(campaigns.map(({ id }) => id), [alphaCampaign]);
    assert.equal(campaigns[0].agent, null);
    const { GET: detail } = await import('../src/app/api/ai/campaign/[id]/route.js');
    const denied = await detail(new Request('https://fixture.invalid/api/ai/campaign/fixture'), {
      params: Promise.resolve({ id: betaCampaign }),
    });
    assert.equal(denied.status, 404);
  });
});

test('Recording access checks the call owner before fetch and rejects unapproved redirects', async () => {
  const mediaUrl = 'https://media.plivo.com/v1/Account/fixture-auth-id/Recording/recording.mp3';
  const fixture = makeFixture({
    ai_call_logs: [
      { id: 'alpha-recording', tenant_id: ALPHA.id, recording_url: mediaUrl },
      { id: 'beta-recording', tenant_id: BETA.id, recording_url: mediaUrl },
    ],
  });
  await withRouteFixture(fixture, async () => {
    const { GET } = await import('../src/app/api/ai/voice/recording/route.js');
    const originalFetch = globalThis.fetch;
    const requests = [];
    globalThis.fetch = async (url) => {
      requests.push(String(url));
      return new Response(null, { status: 302, headers: { Location: 'https://unapproved.invalid/recording.mp3' } });
    };
    try {
      const denied = await GET(new Request('https://fixture.invalid/api/ai/voice/recording?id=beta-recording'));
      assert.equal(denied.status, 404);
      assert.deepEqual(requests, []);
      const available = await GET(new Request('https://fixture.invalid/api/ai/voice/recording?id=alpha-recording&check=1'));
      assert.equal(available.status, 200, await available.clone().text());
      assert.match((await available.json()).proxyUrl, /tenantId=TNT00041/);
      const blocked = await GET(new Request('https://fixture.invalid/api/ai/voice/recording?id=alpha-recording'));
      assert.equal(blocked.status, 502);
      assert.deepEqual(requests, [mediaUrl]);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});

test('A signed recording callback can only enrich its own tenant call and never apply an outcome', async () => {
  const alphaCall = { id: 'record-callback-alpha', tenant_id: ALPHA.id, plivo_call_uuid: 'provider-alpha', call_direction: 'incoming', call_status: 'in-progress' };
  const betaCall = { id: 'record-callback-beta', tenant_id: BETA.id, plivo_call_uuid: 'provider-beta', call_direction: 'incoming', call_status: 'in-progress' };
  await withRouteFixture(makeFixture({ ai_call_logs: [alphaCall, betaCall] }), async (fixture) => {
    const { POST } = await import('../src/app/api/ai/call/result/route.js');
    const callback = (body) => POST(new Request('https://fixture.invalid/api/ai/call/result?token=fixture', {
      method: 'POST', body: JSON.stringify(body),
    }));
    const recordingUrl = 'https://media.plivo.com/v1/Account/fixture-auth-id/Recording/recording.mp3';
    fixture.voiceSession = {
      kind: 'record', tenantId: ALPHA.id, callLogId: alphaCall.id, callUuid: alphaCall.plivo_call_uuid,
    };
    assert.equal((await callback({ call_log_id: betaCall.id, recording_url: recordingUrl })).status, 403);
    fixture.voiceSession = { ...fixture.voiceSession, callLogId: betaCall.id, callUuid: betaCall.plivo_call_uuid };
    assert.equal((await callback({ recording_url: recordingUrl })).status, 404);
    assert.deepEqual(fixture.writes, []);
    fixture.voiceSession = { ...fixture.voiceSession, callLogId: alphaCall.id, callUuid: alphaCall.plivo_call_uuid };
    const enrichment = await callback({ recording_url: recordingUrl, ai_result: 'Interested' });
    assert.equal(enrichment.status, 200);
    assert.equal((await enrichment.json()).enrichment_only, true);
    assert.deepEqual(fixture.data.ai_call_logs, [{ ...alphaCall, recording_url: recordingUrl }, betaCall]);
  });
});

const fixtureKey = 'crmAiVoiceScopeRouteFixture';
const scopeUrl = new URL('../src/lib/aiVoiceTenantScope.js', import.meta.url).href;
const pipelineUrl = new URL('../src/lib/aiVoicePipeline.js', import.meta.url).href;
const callCenterUrl = new URL('../src/lib/aiCallCenter.js', import.meta.url).href;
const routeStubs = {
  'next/server': 'export const NextResponse = Response;',
  '@supabase/supabase-js': `export const createClient = () => globalThis.${fixtureKey}.supabase;`,
  '@vercel/functions': 'export const waitUntil = () => {};',
  '@/app/api/plivo/utils': 'export const getPlivoWebhookBaseUrl = () => "https://fixture.invalid";',
  '@/app/actions/audit': 'export const logAuditAction = async () => {};',
  '@/lib/aiCampaignContacts': `
    export const LEAD_DETAIL_SELECT_COLUMNS = 'id';
    export const enrichCampaignContacts = () => { throw new Error('Campaign ownership must be checked first'); };
  `,
  '@/lib/aiCallCenter': `
    export { normalizeAiCallbackData, normalizeAiOutcome, normalizeIstDeadline, readAiCallbackLog, syncAiCallOutcomeToCrmLead } from ${JSON.stringify(callCenterUrl)};
    export const aiReadiness = () => ({ configured: true });
    export const aiWebhookAuthorized = () => true;
    export const parseAiWebhook = (request) => request.json();
  `,
  '@/lib/serverAuthGuard': `
    export const requireAdminUser = () => globalThis.${fixtureKey}.actor;
    export class AuthGuardError extends Error {}
    export const authErrorResponse = (error) => Response.json({ error: error.message }, { status: 403 });
  `,
  '@/lib/aiConfigInternal': 'export const DEFAULT_VOICE_CONFIG = {}; export const getRawTenantAiConfig = async () => ({});',
  '@/utils/telephonyConfig': `
    export async function getWorkspaceTelephonyConfig(company, tenantId) {
      globalThis.${fixtureKey}.telephony.push({ company, tenantId });
      return { authId: "fixture-auth-id", authToken: "fixture-auth-token" };
    }
  `,
  '@/lib/aiKnowledgeEngine': `
    export const retrieveAuthorizedKnowledge = async () => ({ contextPrompt: "" });
    export const fetchAuthorizedDocumentsMeta = async () => [];
    export const isMissingSchemaError = () => false;
  `,
  '@/lib/aiVoiceHelpers': `
    export const VOICE_LANGUAGE_CATALOG = [{ id: "Hindi" }];
    export const resolveVoiceLanguageMeta = () => ({ id: "Hindi" });
    export const calculateVoiceTurnCostParts = () => ({ totalUsd: 1 });
    export const normalizeVoiceCostBreakdown = () => ({ totalUsd: 1 });
    export const verifyVoiceSessionToken = () => globalThis.${fixtureKey}.voiceSession;
  `,
  '@/lib/aiVoicePipeline': `
    export const signVoiceSessionToken = (claims) => {
      globalThis.${fixtureKey}.signedClaims.push(claims);
      return "fixture";
    };
    export const verifyVoiceSessionToken = () => globalThis.${fixtureKey}.voiceSession;
    export const resolvePlivoSpeakVoice = () => ({});
    export const synthesizeAndHostVoiceAudio = () => "";
    export const prewarmVoiceKnowledgeCache = async () => {};
    export const finalizeVoiceCallOutcome = async () => {};
    export const backfillPlivoRecordingUrl = async () => '';
    export const buildPlivoStreamAnswerXml = () => "<Response/>";
    export const buildPlivoTurnXml = ({ transferNumber, hangup }) =>
      "<Response>" + (hangup ? "<Hangup/>" : "<Dial>" + transferNumber + "</Dial>") + "</Response>";
  `,
};

async function withRouteFixture(fixture, callback) {
  const hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
      if (specifier === '@/lib/aiVoiceTenantScope') return { url: scopeUrl, shortCircuit: true };
      const imports = context.parentURL === pipelineUrl
        ? { './aiConfigInternal.js': '@/lib/aiConfigInternal', '../utils/telephonyConfig.js': '@/utils/telephonyConfig' }
        : {};
      const alias = imports[specifier] || specifier;
      if (!Object.hasOwn(routeStubs, alias)) return nextResolve(specifier, context);
      return { url: `data:text/javascript,${encodeURIComponent(routeStubs[alias])}`, shortCircuit: true };
    },
  });
  globalThis[fixtureKey] = {
    ...fixture,
    actor: { isAdmin: true, isMaster: false, tenantId: ALPHA.id, roleRow: { tenant_id: ALPHA.id } },
    telephony: [],
    voiceSession: null,
    signedClaims: [],
  };
  try {
    return await callback(globalThis[fixtureKey]);
  } finally {
    hooks.deregister();
    delete globalThis[fixtureKey];
  }
}

const settingsUrl = 'https://fixture.invalid/api/ai/settings';
const nativeAnswerUrl = 'https://fixture.invalid/api/ai/voice/answer';

function providerVoiceRequest(form, { authToken = 'fixture-auth-token' } = {}) {
  const nonce = 'fixture-nonce';
  const postParameters = Object.keys(form).sort().map((key) => key + form[key]).join('');
  const signature = createHmac('sha256', authToken).update(`${nativeAnswerUrl}?${postParameters}.${nonce}`).digest('base64');
  return new Request(nativeAnswerUrl, {
    method: 'POST',
    headers: { 'x-plivo-signature-v3': signature, 'x-plivo-signature-v3-nonce': nonce },
    body: new URLSearchParams(form),
  });
}

const postSettings = (POST, payload) => POST(new Request(settingsUrl, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(payload),
}));

test('Settings GET gives a workspace without a row safe disabled defaults and makes no writes', async () => {
  const fixture = makeFixture();
  fixture.data.ai_settings = fixture.data.ai_settings.filter((row) => row.tenant_id !== ALPHA.id);
  await withRouteFixture(fixture, async ({ telephony, writes }) => {
    const { GET } = await import('../src/app/api/ai/settings/route.js');
    const response = await GET(new Request(settingsUrl));
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.settings.is_incoming_ai_enabled, false);
    assert.equal(body.settings.branch_code, 'all');
    assert.ok(!body.settings.inbound_did);
    assert.ok(!body.settings.default_agent_id);
    assert.deepEqual(writes, []);
    assert.deepEqual(telephony, [{ company: ALPHA.name, tenantId: ALPHA.id }]);
  });
});

test('Settings POST protects another workspace and existing default when creating a branch override', async () => {
  await withRouteFixture(makeFixture(), async ({ data, writes }) => {
    const { POST } = await import('../src/app/api/ai/settings/route.js');
    assert.equal((await postSettings(POST, { tenantId: BETA.id, is_incoming_ai_enabled: true })).status, 403);
    assert.equal((await postSettings(POST, { default_agent_id: BETA_AGENT })).status, 400);
    assert.equal((await postSettings(POST, { inbound_did: BETA_DID })).status, 409);
    assert.deepEqual(writes, []);

    const originalSettings = structuredClone(data.ai_settings);
    const response = await postSettings(POST, {
      id: 'alpha-all',
      loaded_branch_code: 'all',
      branch_code: ALPHA_SECOND_BRANCH,
      default_agent_id: ALPHA_AGENT,
      is_incoming_ai_enabled: false,
      inbound_did: '+911100002341',
    });
    assert.equal(response.status, 200);
    assert.equal((await response.json()).success, true);
    assert.deepEqual(data.ai_settings.slice(0, originalSettings.length), originalSettings);
    assert.equal(data.ai_settings.at(-1).tenant_id, ALPHA.id);
    assert.equal(data.ai_settings.at(-1).branch_code, ALPHA_SECOND_BRANCH);
    assert.equal(data.ai_settings.at(-1).is_incoming_ai_enabled, false);
  });
});

test('Settings POST updates a verified historical default with a null branch in place', async () => {
  await withRouteFixture(makeFixture(), async ({ data, writes }) => {
    const alpha = data.ai_settings.find((row) => row.id === 'alpha-all');
    alpha.branch_code = null;
    const { POST } = await import('../src/app/api/ai/settings/route.js');
    const response = await postSettings(POST, {
      id: alpha.id,
      loaded_branch_code: 'all',
      branch_code: 'all',
      is_incoming_ai_enabled: false,
    });
    assert.equal(response.status, 200);
    assert.deepEqual(writes, [{ table: 'ai_settings', action: 'update', ids: ['alpha-all'] }]);
    assert.equal(alpha.is_incoming_ai_enabled, false);
    assert.equal(data.ai_settings[0].is_incoming_ai_enabled, true);
  });
});

test('the same legacy branch alias is isolated within its owning tenant for settings and DID lookup', async () => {
  const fixture = makeFixture();
  const alpha = fixture.data.ai_settings.find((row) => row.id === 'alpha-branch');
  alpha.branch_code = BRANCH_ALIAS;
  fixture.data.ai_agents.find((row) => row.id === ALPHA_BRANCH_AGENT).branch_code = BRANCH_ALIAS;
  const beta = {
    id: 'beta-branch-legacy',
    tenant_id: BETA.id,
    branch_code: BRANCH_ALIAS,
    inbound_did: BETA_BRANCH_DID,
    incoming_agent_prompt: 'Beta branch script',
  };
  fixture.data.ai_settings.push(beta);

  await withRouteFixture(fixture, async ({ supabase, writes }) => {
    const [alphaRoute, betaRoute] = await Promise.all([
      readInboundVoiceContext(supabase, ALPHA_BRANCH_DID),
      readInboundVoiceContext(supabase, BETA_BRANCH_DID),
    ]);
    assert.equal(alphaRoute.branchCode, ALPHA_BRANCH);
    assert.equal(alphaRoute.tenant.dbTenantId, ALPHA.id);
    assert.equal(betaRoute.branchCode, BETA_BRANCH);
    assert.equal(betaRoute.tenant.dbTenantId, BETA.id);

    const { GET, POST } = await import('../src/app/api/ai/settings/route.js');
    const loaded = await GET(new Request(`${settingsUrl}?branchCode=${BRANCH_ALIAS}`));
    const { settings } = await loaded.json();
    assert.equal(loaded.status, 200);
    assert.equal(settings.branch_code, ALPHA_BRANCH);
    assert.equal(settings.id, 'alpha-branch');
    const response = await postSettings(POST, {
      ...settings,
      branch_code: BRANCH_ALIAS,
      incoming_agent_prompt: 'Updated Alpha branch script',
    });
    assert.equal(response.status, 200);
    assert.equal(alpha.incoming_agent_prompt, 'Updated Alpha branch script');
    assert.equal(beta.incoming_agent_prompt, 'Beta branch script');
    assert.deepEqual(writes, [{ table: 'ai_settings', action: 'update', ids: ['alpha-branch'] }]);
  });
});

test('legacy and native answer routes use safe fallback when the DID has no unique owner', async () => {
  await withRouteFixture(makeFixture(), async ({ data, writes, telephony }) => {
    const { POST: legacy } = await import('../src/app/api/ai/incoming/start/route.js');
    const { POST: native } = await import('../src/app/api/ai/voice/answer/route.js');
    const checkUnowned = async (did) => {
      const legacyResponse = await legacy(new Request('https://fixture.invalid/api/ai/incoming/start', {
        method: 'POST',
        body: JSON.stringify({ To: did, CallUUID: 'test-call' }),
      }));
      const legacyBody = await legacyResponse.json();
      assert.equal(legacyBody.enabled, false);
      assert.equal(legacyBody.transfer_number, null);

      const nativeResponse = await native(new Request('https://fixture.invalid/api/ai/voice/answer', {
        method: 'POST',
        body: new URLSearchParams({ To: did, CallUUID: 'test-call' }),
      }));
      assert.match(await nativeResponse.text(), /<Hangup\s*\/>/);
    };
    await checkUnowned('+911100002299');
    data.ai_settings.push({ ...data.ai_settings[0], id: 'duplicate-did', inbound_did: ALPHA_DID.slice(1) });
    await checkUnowned(ALPHA_DID);
    assert.deepEqual(writes, []);
    assert.deepEqual(telephony, []);
  });
});

test('disabled inbound branch uses its own handoff and a different signed tenant is rejected', async () => {
  await withRouteFixture(makeFixture(), async (fixture) => {
    const { POST: legacy } = await import('../src/app/api/ai/incoming/start/route.js');
    const { POST: native } = await import('../src/app/api/ai/voice/answer/route.js');
    const inboundNumber = { To: ALPHA_BRANCH_DID, CallUUID: 'test-call' };
    const legacyResponse = await legacy(new Request('https://fixture.invalid/api/ai/incoming/start', {
      method: 'POST',
      body: JSON.stringify(inboundNumber),
    }));
    assert.equal((await legacyResponse.json()).transfer_number, ALPHA_HANDOFF);

    const handoff = await native(providerVoiceRequest(inboundNumber));
    assert.ok((await handoff.text()).includes(`<Dial>${ALPHA_HANDOFF}</Dial>`));
    fixture.voiceSession = { tenantId: BETA.id, direction: 'incoming' };
    const refused = await native(new Request(`${nativeAnswerUrl}?token=fixture`, {
      method: 'POST',
      body: new URLSearchParams(inboundNumber),
    }));
    assert.match(await refused.text(), /<Hangup\s*\/>/);
    assert.deepEqual(fixture.writes, []);
  });
});

test('mapped native calls require the owning workspace provider signature before any handoff or writes', async () => {
  await withRouteFixture(makeFixture(), async ({ writes, signedClaims }) => {
    const { POST } = await import('../src/app/api/ai/voice/answer/route.js');
    const mapped = { To: ALPHA_BRANCH_DID, CallUUID: 'mapped-inbound' };
    const unsigned = await POST(new Request(nativeAnswerUrl, {
      method: 'POST', body: new URLSearchParams(mapped),
    }));
    assert.equal(unsigned.status, 403);
    const wrongWorkspace = await POST(providerVoiceRequest(mapped, { authToken: 'wrong-fixture-token' }));
    assert.equal(wrongWorkspace.status, 403);
    assert.doesNotMatch(await wrongWorkspace.text(), /<Dial>/);
    assert.deepEqual(writes, []);
    assert.deepEqual(signedClaims, []);
  });
});

test('enabled native and legacy inbound calls keep their verified tenant, branch and agent', async () => {
  const fixture = makeFixture();
  fixture.data.ai_settings.find((row) => row.id === 'alpha-branch').is_incoming_ai_enabled = true;
  fixture.data.ai_agents.find((row) => row.id === ALPHA_BRANCH_AGENT).system_prompt = 'Alpha branch script';
  await withRouteFixture(fixture, async ({ data, signedClaims }) => {
    const { POST: legacy } = await import('../src/app/api/ai/incoming/start/route.js');
    const { POST: native } = await import('../src/app/api/ai/voice/answer/route.js');
    const legacyResponse = await legacy(new Request('https://fixture.invalid/api/ai/incoming/start', {
      method: 'POST',
      body: JSON.stringify({ To: ALPHA_BRANCH_DID, CallUUID: 'legacy-fixture' }),
    }));
    assert.equal(legacyResponse.status, 200);
    const legacyBody = await legacyResponse.json();
    assert.equal(legacyBody.context, 'Alpha branch script');
    assert.equal(legacyBody.transfer_number, ALPHA_HANDOFF);

    const nativeResponse = await native(providerVoiceRequest({ To: ALPHA_BRANCH_DID, CallUUID: 'native-fixture' }));
    assert.equal(nativeResponse.status, 200);
    assert.doesNotMatch(await nativeResponse.text(), /<Hangup/);
    const session = signedClaims.find((claims) => !claims.kind);
    assert.equal(session.tenantId, ALPHA.id);
    assert.equal(session.branchCode, ALPHA_BRANCH);
    assert.equal(session.agentId, ALPHA_BRANCH_AGENT);
    assert.equal(data.ai_call_logs.length, 2);
    for (const log of data.ai_call_logs) {
      assert.equal(log.tenant_id, ALPHA.id);
      assert.equal(log.branch_code, ALPHA_BRANCH);
      assert.equal(log.agent_id, ALPHA_BRANCH_AGENT);
    }
  });
});

test('enabled inbound routing rejects a stale branch log or an agent owned by another tenant', async () => {
  const fixture = makeFixture({
    ai_call_logs: [{
      id: 'stale-branch-log',
      tenant_id: ALPHA.id,
      branch_code: ALPHA_SECOND_BRANCH,
      plivo_call_uuid: 'stale-branch-call',
      call_direction: 'incoming',
      call_status: 'in-progress',
    }],
  });
  const branch = fixture.data.ai_settings.find((row) => row.id === 'alpha-branch');
  branch.is_incoming_ai_enabled = true;

  await withRouteFixture(fixture, async ({ writes, signedClaims }) => {
    const { POST: legacy } = await import('../src/app/api/ai/incoming/start/route.js');
    const { POST: native } = await import('../src/app/api/ai/voice/answer/route.js');
    const checkRejected = async (callUuid) => {
      const form = { To: ALPHA_BRANCH_DID, CallUUID: callUuid };
      const legacyResponse = await legacy(new Request('https://fixture.invalid/api/ai/incoming/start', {
        method: 'POST',
        body: JSON.stringify(form),
      }));
      const legacyBody = await legacyResponse.json();
      assert.equal(legacyBody.enabled, false);
      assert.equal(legacyBody.call_log_id, undefined);

      const nativeResponse = await native(providerVoiceRequest(form));
      assert.match(await nativeResponse.text(), /<Hangup\s*\/>/);
    };
    await checkRejected('stale-branch-call');
    branch.default_agent_id = BETA_AGENT;
    await checkRejected('cross-tenant-agent-fixture');
    assert.deepEqual(writes, []);
    assert.deepEqual(signedClaims, []);
  });
});

test('native hangup updates only the matching tenant and branch call log', async () => {
  const makeLog = (id, tenant, branch, uuid) => ({
    id,
    tenant_id: tenant.id,
    branch_code: branch,
    plivo_call_uuid: uuid,
    call_direction: 'incoming',
    call_status: 'in-progress',
  });
  const fixture = makeFixture({
    ai_call_logs: [
      makeLog('beta-call', BETA, 'all', 'beta-call-id'),
      makeLog('alpha-branch-call', ALPHA, ALPHA_BRANCH, 'alpha-branch-call-id'),
      makeLog('alpha-call', ALPHA, 'all', 'alpha-call-id'),
    ],
  });
  await withRouteFixture(fixture, async ({ data, writes }) => {
    const { POST: native } = await import('../src/app/api/ai/voice/answer/route.js');
    const hangup = (callUuid) => native(providerVoiceRequest({ Event: 'hangup', To: ALPHA_DID, CallUUID: callUuid, Duration: '10' }));
    await hangup('beta-call-id');
    await hangup('alpha-branch-call-id');
    assert.deepEqual(writes, []);
    assert.ok(data.ai_call_logs.every((row) => row.call_status === 'in-progress'));

    await hangup('alpha-call-id');
    assert.deepEqual(writes, [{ table: 'ai_call_logs', action: 'update', ids: ['alpha-call'] }]);
    assert.equal(data.ai_call_logs[2].call_status, 'completed');
    assert.equal(data.ai_call_logs[2].duration_seconds, 10);
  });
});

test('signed native hangup finalizes its tracked tenant call when the DID is absent or remapped', async () => {
  const makeLog = (id, tenant, branch) => ({
    id,
    tenant_id: tenant.id,
    branch_code: branch,
    plivo_call_uuid: `provider-${id}`,
    call_direction: 'incoming',
    call_status: 'in-progress',
  });
  const fixture = makeFixture({
    ai_call_logs: [
      makeLog('beta-call', BETA, BETA_BRANCH),
      makeLog('alpha-no-did', ALPHA, ALPHA_BRANCH),
      makeLog('alpha-remapped-did', ALPHA, ALPHA_BRANCH),
    ],
  });
  await withRouteFixture(fixture, async (state) => {
    const { POST: native } = await import('../src/app/api/ai/voice/answer/route.js');
    const sendTrackedHangup = async (callLogId, toNumber = '') => {
      const callUuid = `provider-${callLogId}`;
      state.voiceSession = {
        tenantId: ALPHA.id,
        branchCode: ALPHA_BRANCH,
        direction: 'incoming',
        callLogId,
        callUuid,
      };
      return native(new Request('https://fixture.invalid/api/ai/voice/answer?token=fixture', {
        method: 'POST',
        body: new URLSearchParams({ Event: 'hangup', CallUUID: callUuid, Duration: '9', ...(toNumber && { To: toNumber }) }),
      }));
    };
    assert.equal((await sendTrackedHangup('beta-call')).status, 403);
    assert.equal((await sendTrackedHangup('alpha-no-did')).status, 200);
    assert.equal((await sendTrackedHangup('alpha-remapped-did', BETA_DID)).status, 200);
    assert.equal(state.data.ai_call_logs[0].call_status, 'in-progress');
    assert.ok(state.data.ai_call_logs.slice(1).every((row) => row.call_status === 'completed' && row.duration_seconds === 9));
    assert.deepEqual(state.writes.map((entry) => entry.ids), [['alpha-no-did'], ['alpha-remapped-did']]);
  });
});

test('cached voice runtime scopes settings and agents by tenant and the selected agent branch', async () => {
  await withRouteFixture(makeFixture(), async ({ supabase }) => {
    const { getCachedVoiceRuntimeContext } = await import('../src/lib/aiVoicePipeline.js');
    const [alpha, beta] = await Promise.all([
      resolveVoiceTenant(supabase, ALPHA.id),
      resolveVoiceTenant(supabase, BETA.id),
    ]);
    const alphaDefault = await getCachedVoiceRuntimeContext({ supabase, tenant: alpha, agentId: ALPHA_AGENT });
    const alphaBranch = await getCachedVoiceRuntimeContext({ supabase, tenant: alpha, agentId: ALPHA_BRANCH_AGENT });
    const betaDefault = await getCachedVoiceRuntimeContext({ supabase, tenant: beta, agentId: BETA_AGENT });
    assert.equal(alphaDefault.settings.id, 'alpha-all');
    assert.equal(alphaBranch.settings.id, 'alpha-branch');
    assert.equal(betaDefault.settings.id, 'beta-all');
    await assert.rejects(getCachedVoiceRuntimeContext({ supabase, tenant: beta, agentId: ALPHA_AGENT }), /agent/i);

    const { supabase: emptyAlpha } = makeFixture({
      ai_settings: [{ id: 'beta-all', tenant_id: BETA.id, branch_code: 'all' }],
    });
    const alphaWithoutSettings = await getCachedVoiceRuntimeContext({ supabase: emptyAlpha, tenant: alpha });
    assert.equal(alphaWithoutSettings.settings, null);
  });
});
