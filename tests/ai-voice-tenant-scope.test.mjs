import assert from 'node:assert/strict';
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
    ai_agent_knowledge_links: [],
    ...extra,
  };
  const data = structuredClone(tables);
  const writes = [];

  const supabase = {
    from(table) {
      assert.ok(table in data, `Unexpected table ${table}`);
      const predicates = [];
      let maxRows = Infinity;
      let update = null;
      let insertion = null;
      const run = () => {
        let rows = data[table].filter((row) => predicates.every((predicate) => predicate(row))).slice(0, maxRows);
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

const fixtureKey = 'crmAiVoiceScopeRouteFixture';
const scopeUrl = new URL('../src/lib/aiVoiceTenantScope.js', import.meta.url).href;
const pipelineUrl = new URL('../src/lib/aiVoicePipeline.js', import.meta.url).href;
const routeStubs = {
  'next/server': 'export const NextResponse = Response;',
  '@supabase/supabase-js': `export const createClient = () => globalThis.${fixtureKey}.supabase;`,
  '@vercel/functions': 'export const waitUntil = () => {};',
  '@/app/api/plivo/utils': 'export const getPlivoWebhookBaseUrl = () => "https://fixture.invalid";',
  '@/lib/aiCallCenter': `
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
    export function getWorkspaceTelephonyConfig(company, tenantId) {
      globalThis.${fixtureKey}.telephony.push({ company, tenantId });
      return { authToken: "fixture-auth-token" };
    }
  `,
  '@/lib/aiKnowledgeEngine': `
    export const retrieveAuthorizedKnowledge = async () => ({ contextPrompt: "" });
  `,
  '@/lib/aiVoiceHelpers': `
    export const VOICE_LANGUAGE_CATALOG = [{ id: "Hindi" }];
    export const resolveVoiceLanguageMeta = () => ({ id: "Hindi" });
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

    const nativeResponse = (url) => native(new Request(url, {
      method: 'POST',
      body: new URLSearchParams(inboundNumber),
    }));
    const handoff = await nativeResponse('https://fixture.invalid/api/ai/voice/answer');
    assert.ok((await handoff.text()).includes(`<Dial>${ALPHA_HANDOFF}</Dial>`));
    fixture.voiceSession = { tenantId: BETA.id, direction: 'incoming' };
    const refused = await nativeResponse('https://fixture.invalid/api/ai/voice/answer?token=fixture');
    assert.match(await refused.text(), /<Hangup\s*\/>/);
    assert.deepEqual(fixture.writes, []);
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

    const nativeResponse = await native(new Request('https://fixture.invalid/api/ai/voice/answer', {
      method: 'POST',
      body: new URLSearchParams({ To: ALPHA_BRANCH_DID, CallUUID: 'native-fixture' }),
    }));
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

      const nativeResponse = await native(new Request('https://fixture.invalid/api/ai/voice/answer', {
        method: 'POST',
        body: new URLSearchParams(form),
      }));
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
    const hangup = (callUuid) => native(new Request('https://fixture.invalid/api/ai/voice/answer', {
      method: 'POST',
      body: new URLSearchParams({ Event: 'hangup', To: ALPHA_DID, CallUUID: callUuid, Duration: '10' }),
    }));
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
