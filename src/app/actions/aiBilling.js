'use server';

import crypto from 'crypto';
import { createClient } from '@/utils/supabase/server';
import { getAdminClient } from '@/utils/supabase/adminClient';

const DAY_MS = 24 * 60 * 60 * 1000;
const IST_FORMAT = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata',
  day: '2-digit', month: 'short', year: 'numeric',
  hour: '2-digit', minute: '2-digit', hour12: false
});
const IST_PARTS = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Kolkata',
  year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
});
const MASTER_EMAILS = new Set(['supujacreations@gmail.com', 'admin@newswangroup.com']);
const INACTIVE_STATUSES = new Set(['inactive', 'trash', 'resigned', 'terminated', 'hold', 'suspended', 'deleted', 'draft']);
const VALID_PRESETS = new Set(['today', 'yesterday', '7d', '14d', '30d', 'this_week', 'last_week', 'this_month', 'last_month', 'mtd']);
const MAX_RANGE_DAYS = 92;
const cache = new Map();
const norm = value => String(value || '').trim().toLowerCase();

function fmtIstYmd(date) {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(date);
  } catch {
    return date.toISOString().split('T')[0];
  }
}

function parseYmdUtcDay(ymd) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(ymd || '').trim());
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]) - 1;
  const d = Number(m[3]);
  const ms = Date.UTC(y, mo, d);
  if (!Number.isFinite(ms)) return null;
  const check = new Date(ms);
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== mo || check.getUTCDate() !== d) return null;
  return ms;
}

function configKey(workspace) {
  const clean = String(workspace || '').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '_');
  return clean ? `ai_config_${clean}` : 'ai_config_default';
}

function walletKey(workspace) {
  const clean = String(workspace || '').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '_');
  return clean ? `ai_billing_wallet_${clean}` : 'ai_billing_wallet_default';
}

function maskSecret(value = '') {
  const trimmed = String(value || '').trim();
  if (!trimmed) return '';
  if (trimmed.length <= 10) return '••••••••';
  return `${trimmed.slice(0, 6)}••••${trimmed.slice(-4)}`;
}

function getEncryptionKey() {
  const raw = String(process.env.AI_BILLING_ENCRYPTION_KEY || '').trim();
  if (!raw) return null;
  return crypto.createHash('sha256').update(raw).digest();
}

function encryptSecret(plain = '') {
  const trimmed = String(plain || '').trim();
  if (!trimmed) return '';
  const key = getEncryptionKey();
  if (!key) return trimmed;
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(trimmed, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `enc:v1:${iv.toString('base64')}:${tag.toString('base64')}:${encrypted.toString('base64')}`;
}

function decryptSecret(stored = '') {
  const raw = String(stored || '').trim();
  if (!raw) return '';
  if (!raw.startsWith('enc:v1:')) return raw;
  const key = getEncryptionKey();
  if (!key) return '';
  try {
    const parts = raw.split(':');
    if (parts.length !== 5) return '';
    const iv = Buffer.from(parts[2], 'base64');
    const tag = Buffer.from(parts[3], 'base64');
    const data = Buffer.from(parts[4], 'base64');
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
  } catch {
    return '';
  }
}

function period(rangeInput = 'this_month') {
  const now = new Date();
  const parts = Object.fromEntries(IST_PARTS.formatToParts(now).filter(part => part.type !== 'literal').map(part => [part.type, Number(part.value)]));
  const istTodayUtcMs = Date.UTC(parts.year, parts.month - 1, parts.day);
  let providerDayStart = istTodayUtcMs;
  if (parts.hour < 5 || (parts.hour === 5 && parts.minute < 30)) providerDayStart -= DAY_MS;
  const providerDay = new Date(providerDayStart);

  const rawPreset = typeof rangeInput === 'object' && rangeInput !== null
    ? String(rangeInput.preset || 'custom').trim().toLowerCase()
    : String(rangeInput || 'this_month').trim().toLowerCase();
  const preset = rawPreset === 'mtd' ? 'this_month' : (VALID_PRESETS.has(rawPreset) || rawPreset === 'custom' ? rawPreset : 'this_month');

  let startMs = Date.UTC(providerDay.getUTCFullYear(), providerDay.getUTCMonth(), 1);
  let endMs = now.getTime();
  let labelPrefix = 'This Month';

  if (preset === 'custom' && typeof rangeInput === 'object' && rangeInput !== null) {
    const s = parseYmdUtcDay(rangeInput.startDate);
    const e = parseYmdUtcDay(rangeInput.endDate);
    if (s !== null && e !== null) {
      const safeStart = Math.min(s, e);
      const safeEnd = Math.max(s, e);
      const clampedStart = Math.max(safeStart, safeEnd - (MAX_RANGE_DAYS - 1) * DAY_MS);
      startMs = clampedStart;
      // Include full end day up to next UTC day start (or now if in future).
      endMs = Math.min(now.getTime(), safeEnd + DAY_MS - 1);
      labelPrefix = fmtIstYmd(new Date(clampedStart)) === fmtIstYmd(new Date(safeEnd))
        ? fmtIstYmd(new Date(safeEnd))
        : `${fmtIstYmd(new Date(clampedStart))} → ${fmtIstYmd(new Date(safeEnd))}`;
    }
  } else if (preset === 'today') {
    startMs = istTodayUtcMs;
    endMs = now.getTime();
    labelPrefix = 'Today';
  } else if (preset === 'yesterday') {
    startMs = istTodayUtcMs - DAY_MS;
    endMs = istTodayUtcMs - 1;
    labelPrefix = 'Yesterday';
  } else if (preset === '7d') {
    startMs = istTodayUtcMs - 6 * DAY_MS;
    endMs = now.getTime();
    labelPrefix = 'Last 7 Days';
  } else if (preset === '14d') {
    startMs = istTodayUtcMs - 13 * DAY_MS;
    endMs = now.getTime();
    labelPrefix = 'Last 14 Days';
  } else if (preset === '30d') {
    startMs = istTodayUtcMs - 29 * DAY_MS;
    endMs = now.getTime();
    labelPrefix = 'Last 30 Days';
  } else if (preset === 'this_week') {
    const dow = new Date(istTodayUtcMs).getUTCDay();
    const diff = dow === 0 ? -6 : 1 - dow;
    startMs = istTodayUtcMs + diff * DAY_MS;
    endMs = now.getTime();
    labelPrefix = 'This Week';
  } else if (preset === 'last_week') {
    const dow = new Date(istTodayUtcMs).getUTCDay();
    const diff = (dow === 0 ? -6 : 1 - dow) - 7;
    startMs = istTodayUtcMs + diff * DAY_MS;
    endMs = startMs + 7 * DAY_MS - 1;
    labelPrefix = 'Last Week';
  } else if (preset === 'last_month') {
    const y = new Date(istTodayUtcMs).getUTCFullYear();
    const m = new Date(istTodayUtcMs).getUTCMonth();
    startMs = Date.UTC(y, m - 1, 1);
    endMs = Date.UTC(y, m, 1) - 1;
    labelPrefix = 'Last Month';
  } else {
    startMs = Date.UTC(new Date(istTodayUtcMs).getUTCFullYear(), new Date(istTodayUtcMs).getUTCMonth(), 1);
    endMs = now.getTime();
    labelPrefix = 'This Month';
  }

  // Exact IST window for Supabase timestamptz queries: start of day IST -> end of day IST
  const istOffsetMs = 5.5 * 60 * 60 * 1000;
  const dbStartIso = new Date(startMs - istOffsetMs).toISOString();
  const dbEndIso = new Date(Math.min(now.getTime(), endMs)).toISOString();
  const startDate = fmtIstYmd(new Date(startMs));
  const endDate = fmtIstYmd(new Date(Math.max(startMs, endMs)));

  return {
    range: preset,
    rangeKey: `${preset}:${startDate}:${endDate}`,
    startDate,
    endDate,
    labelPrefix,
    startSeconds: Math.floor(startMs / 1000),
    endSeconds: Math.max(Math.floor(startMs / 1000) + 60, Math.floor(endMs / 1000)),
    startIso: dbStartIso,
    endIso: dbEndIso,
    dayStart: providerDayStart,
    periodLabel: `${IST_FORMAT.format(new Date(startMs - istOffsetMs))} – ${IST_FORMAT.format(new Date(endMs))} IST`
  };
}

function dailyEntry(startMs, endMs, amount) {
  return {
    start: startMs,
    end: endMs,
    label: `${IST_FORMAT.format(new Date(startMs))} – ${IST_FORMAT.format(new Date(endMs))} IST`,
    amount
  };
}

async function fetchPages(url, headers, maxPages = 4) {
  const buckets = [];
  let nextPage = null;
  for (let page = 0; page < maxPages; page += 1) {
    const requestUrl = new URL(url);
    if (nextPage) requestUrl.searchParams.set('page', nextPage);
    const response = await fetch(requestUrl, {
      headers,
      cache: 'no-store',
      signal: AbortSignal.timeout(9000)
    });
    if (!response.ok) {
      const err = new Error(`Billing provider returned HTTP ${response.status}.`);
      err.status = response.status;
      throw err;
    }
    const payload = await response.json();
    if (!Array.isArray(payload?.data)) throw new Error('Billing provider returned an invalid report.');
    buckets.push(...payload.data);
    if (!payload.has_more || !payload.next_page) return buckets;
    nextPage = payload.next_page;
  }
  throw new Error('Billing report exceeded the page limit.');
}

function summarize(buckets, dayStart, amountForBucket) {
  const daily = buckets.map(bucket => {
    const start = typeof bucket.start_time === 'number'
      ? bucket.start_time * 1000 : Date.parse(bucket.starting_at);
    const end = typeof bucket.end_time === 'number'
      ? bucket.end_time * 1000 : Date.parse(bucket.ending_at);
    if (!Number.isFinite(start) || !Number.isFinite(end)) throw new Error('Billing provider returned an invalid date.');
    return dailyEntry(start, end, amountForBucket(bucket));
  }).sort((a, b) => b.start - a.start);
  return {
    status: 'ready',
    currency: 'USD',
    monthAmount: daily.length ? daily.reduce((sum, day) => sum + day.amount, 0) : 0,
    latestDay: daily.find(day => day.start === dayStart) || daily[0] || null,
    daily
  };
}

function buildOpenAiBreakdown(buckets, groupField) {
  const totals = new Map();
  for (const bucket of buckets) {
    for (const result of bucket.results || []) {
      const amount = Number(result.amount?.value);
      if (!Number.isFinite(amount) || amount === 0) continue;
      const label = String(result[groupField] || 'Other').trim() || 'Other';
      totals.set(label, (totals.get(label) || 0) + amount);
    }
  }
  return Array.from(totals.entries())
    .map(([label, amount]) => ({ label, amount }))
    .sort((a, b) => b.amount - a.amount)
    .slice(0, 12);
}

async function openAiUsageReport(adminKey, apiKeyId, window) {
  const headers = { Authorization: `Bearer ${adminKey}` };
  const makeUrl = (path, extraParams = []) => {
    const url = new URL(`https://api.openai.com${path}`);
    url.searchParams.set('start_time', String(window.startSeconds));
    url.searchParams.set('end_time', String(window.endSeconds));
    url.searchParams.set('bucket_width', '1d');
    url.searchParams.set('limit', '31');
    if (apiKeyId) url.searchParams.append('api_key_ids[]', apiKeyId);
    for (const [k, v] of extraParams) url.searchParams.append(k, v);
    return url;
  };

  const [completionsRes, embeddingsRes, ttsRes, sttRes] = await Promise.allSettled([
    fetchPages(makeUrl('/v1/organization/usage/completions', [['group_by[]', 'model']]), headers, 4),
    fetchPages(makeUrl('/v1/organization/usage/embeddings'), headers, 3),
    fetchPages(makeUrl('/v1/organization/usage/audio_speeches'), headers, 3),
    fetchPages(makeUrl('/v1/organization/usage/audio_transcriptions'), headers, 3),
  ]);

  const usage = {
    completions: null,
    embeddings: null,
    tts: null,
    stt: null,
    models: []
  };

  if (completionsRes.status === 'fulfilled') {
    const modelMap = new Map();
    const totals = { inputTokens: 0, outputTokens: 0, cachedTokens: 0, audioTokens: 0, requests: 0 };
    for (const bucket of completionsRes.value) {
      for (const r of bucket.results || []) {
        const input = Number(r.input_tokens) || 0;
        const output = Number(r.output_tokens) || 0;
        const cached = Number(r.input_cached_tokens) || 0;
        const audio = (Number(r.input_audio_tokens) || 0) + (Number(r.output_audio_tokens) || 0);
        const reqs = Number(r.num_model_requests) || 0;
        totals.inputTokens += input;
        totals.outputTokens += output;
        totals.cachedTokens += cached;
        totals.audioTokens += audio;
        totals.requests += reqs;
        const m = String(r.model || 'unknown').trim() || 'unknown';
        const prev = modelMap.get(m) || { model: m, inputTokens: 0, outputTokens: 0, cachedTokens: 0, requests: 0 };
        prev.inputTokens += input;
        prev.outputTokens += output;
        prev.cachedTokens += cached;
        prev.requests += reqs;
        modelMap.set(m, prev);
      }
    }
    usage.completions = totals;
    usage.models = Array.from(modelMap.values())
      .sort((a, b) => (b.inputTokens + b.outputTokens) - (a.inputTokens + a.outputTokens))
      .slice(0, 12);
  }

  if (embeddingsRes.status === 'fulfilled') {
    const totals = { inputTokens: 0, requests: 0 };
    for (const bucket of embeddingsRes.value) {
      for (const r of bucket.results || []) {
        totals.inputTokens += Number(r.input_tokens) || 0;
        totals.requests += Number(r.num_model_requests) || 0;
      }
    }
    usage.embeddings = totals;
  }

  if (ttsRes.status === 'fulfilled') {
    const totals = { characters: 0, requests: 0 };
    for (const bucket of ttsRes.value) {
      for (const r of bucket.results || []) {
        totals.characters += Number(r.characters) || 0;
        totals.requests += Number(r.num_model_requests) || 0;
      }
    }
    usage.tts = totals;
  }

  if (sttRes.status === 'fulfilled') {
    const totals = { seconds: 0, requests: 0 };
    for (const bucket of sttRes.value) {
      for (const r of bucket.results || []) {
        totals.seconds += Number(r.seconds) || 0;
        totals.requests += Number(r.num_model_requests) || 0;
      }
    }
    usage.stt = totals;
  }

  return usage;
}

async function openAiCostsSince(adminKey, apiKeyId, startIso) {
  const startMs = Date.parse(startIso);
  if (!Number.isFinite(startMs)) return null;
  const nowSec = Math.floor(Date.now() / 1000);
  // Align down to UTC day start so OpenAI doesn't miss the partial day bucket.
  const alignedDaySec = Math.floor(startMs / DAY_MS) * 86400;
  if (alignedDaySec > nowSec) return 0;
  const url = new URL('https://api.openai.com/v1/organization/costs');
  url.searchParams.set('start_time', String(alignedDaySec));
  url.searchParams.set('end_time', String(nowSec));
  url.searchParams.set('bucket_width', '1d');
  url.searchParams.set('limit', '90');
  if (apiKeyId) url.searchParams.append('api_key_ids[]', apiKeyId);
  const buckets = await fetchPages(url, { Authorization: `Bearer ${adminKey}` }, 6);
  return buckets.reduce((sum, bucket) => sum + (bucket.results || []).reduce((inner, result) => {
    const amount = Number(result.amount?.value);
    return inner + (Number.isFinite(amount) ? amount : 0);
  }, 0), 0);
}

async function openAiCosts(adminKey, apiKeyId, window, scopeMode) {
  const headers = { Authorization: `Bearer ${adminKey}` };
  const makeCostUrl = (groupBy = null) => {
    const url = new URL('https://api.openai.com/v1/organization/costs');
    url.searchParams.set('start_time', String(window.startSeconds));
    url.searchParams.set('end_time', String(window.endSeconds));
    url.searchParams.set('bucket_width', '1d');
    url.searchParams.set('limit', '31');
    if (apiKeyId) url.searchParams.append('api_key_ids[]', apiKeyId);
    if (groupBy) url.searchParams.append('group_by[]', groupBy);
    return url;
  };

  const [baseRes, lineItemRes, modelFamilyRes, usageRes] = await Promise.allSettled([
    fetchPages(makeCostUrl(), headers, 4),
    fetchPages(makeCostUrl('line_item'), headers, 4),
    fetchPages(makeCostUrl('model_family'), headers, 4),
    openAiUsageReport(adminKey, apiKeyId, window)
  ]);

  if (baseRes.status !== 'fulfilled') {
    throw baseRes.reason;
  }

  const report = summarize(baseRes.value, window.dayStart, bucket => (bucket.results || []).reduce((sum, result) => {
    const amount = Number(result.amount?.value);
    if (!Number.isFinite(amount)) throw new Error('OpenAI returned an invalid amount.');
    return sum + amount;
  }, 0));

  report.scopeMode = scopeMode;
  report.lineItems = lineItemRes.status === 'fulfilled' ? buildOpenAiBreakdown(lineItemRes.value, 'line_item') : [];
  report.modelFamilies = modelFamilyRes.status === 'fulfilled' ? buildOpenAiBreakdown(modelFamilyRes.value, 'model_family') : [];
  report.usage = usageRes.status === 'fulfilled' ? usageRes.value : null;
  return report;
}

async function claudeCosts(workspaceId, window) {
  const url = new URL('https://api.anthropic.com/v1/organizations/cost_report');
  url.searchParams.set('starting_at', window.startIso);
  url.searchParams.set('ending_at', window.endIso);
  url.searchParams.set('bucket_width', '1d');
  url.searchParams.set('limit', '31');
  url.searchParams.append('group_by[]', 'workspace_id');
  const buckets = await fetchPages(url, {
    'x-api-key': process.env.ANTHROPIC_ADMIN_KEY,
    'anthropic-version': '2023-06-01'
  });
  return summarize(buckets, window.dayStart, bucket => (bucket.results || [])
    .filter(result => result.workspace_id === workspaceId)
    .reduce((sum, result) => {
      // Anthropic reports decimal strings in cents, including fractional cents.
      const cents = Number(result.amount);
      if (!Number.isFinite(cents)) throw new Error('Claude returned an invalid amount.');
      return sum + cents / 100;
    }, 0));
}

function readScopes(storageKey) {
  try {
    const all = JSON.parse(process.env.AI_BILLING_SCOPES_JSON || '{}');
    return all && typeof all === 'object' && !Array.isArray(all) ? all[storageKey] || {} : {};
  } catch {
    return {};
  }
}

async function cachedCost(key, loader) {
  const found = cache.get(key);
  if (found && found.expires > Date.now()) return found.value;
  const value = await loader();
  if (cache.size > 150) cache.clear();
  cache.set(key, { value, expires: Date.now() + 5 * 60 * 1000 });
  return value;
}

function clearWorkspaceCache(storageKey) {
  for (const key of cache.keys()) {
    if (key.startsWith(`${storageKey}:`)) cache.delete(key);
  }
}

async function authorizeBillingActor(workspace) {
  const session = await createClient();
  const { data: { user }, error: authError } = await session.auth.getUser();
  if (authError || !user) return { ok: false, error: 'Please sign in again.' };

  const db = getAdminClient();
  const { data: actor, error: actorError } = await db.from('user_roles')
    .select('role,email,company,tenant_id,module_access,emp_status')
    .eq('user_id', user.id).maybeSingle();
  if (actorError || !actor) return { ok: false, error: 'Billing access unavailable.' };
  if (INACTIVE_STATUSES.has(norm(actor.emp_status || actor.module_access?.emp_status))) {
    return { ok: false, error: 'Billing access unavailable.' };
  }
  const master = MASTER_EMAILS.has(norm(user.email)) || norm(actor.role) === 'masteradmin' || actor.module_access?.is_master_admin === true;
  if (!master && !['admin', 'superadmin'].includes(norm(actor.role))) {
    return { ok: false, error: 'Only workspace admins can view billing.' };
  }
  const requested = norm(workspace);
  const ownWorkspace = [actor.tenant_id, actor.module_access?._tenantId, actor.company].some(value => norm(value) === requested);
  if (!requested || requested.length > 120 || (!master && !ownWorkspace)) {
    return { ok: false, error: 'Billing access unavailable for this workspace.' };
  }
  return { ok: true, db, actor, user, master, requested };
}

function matchesWorkspaceUser(userRow, requested, actor) {
  const req = norm(requested);
  const uTenant = norm(userRow.tenant_id);
  const uComp = norm(userRow.company);
  const uMetaTenant = norm(userRow.module_access?._tenantId);
  if (!req || req === 'all') return true;
  if (uTenant === req || uMetaTenant === req || uComp === req) return true;
  const actorTenant = norm(actor?.tenant_id);
  const actorComp = norm(actor?.company);
  const isDefaultMasterTenant = req === '00000000-0000-0000-0000-000000000001' || req.includes('swan') || ['nsmlr', 'nstlp', 'nse'].includes(req);
  if (isDefaultMasterTenant && (!uTenant || uTenant === '00000000-0000-0000-0000-000000000001' || uComp.includes('swan') || ['nsmlr', 'nstlp', 'nse', ''].includes(uComp))) {
    return true;
  }
  if (actorTenant && actorTenant === req && uComp && uComp === actorComp) return true;
  return false;
}

function buildWalletSummary(walletData, adminKeySource, maskedAdminKey, apiKeyId, spendSinceWalletUsd) {
  const hasStarting = walletData?.starting_balance_usd !== undefined && walletData?.starting_balance_usd !== null && walletData?.starting_balance_usd !== '';
  const startingBalanceUsd = hasStarting && Number.isFinite(Number(walletData.starting_balance_usd))
    ? Number(walletData.starting_balance_usd) : null;
  const thresholdRaw = walletData?.low_balance_threshold_usd;
  const lowBalanceThresholdUsd = thresholdRaw !== undefined && thresholdRaw !== null && thresholdRaw !== '' && Number.isFinite(Number(thresholdRaw))
    ? Number(thresholdRaw) : 5;
  const asOfIso = walletData?.as_of_iso || null;
  const spentSince = Number.isFinite(spendSinceWalletUsd) ? Number(spendSinceWalletUsd) : null;
  const estimatedRemainingUsd = startingBalanceUsd !== null
    ? Math.max(0, Number((startingBalanceUsd - (spentSince || 0)).toFixed(4)))
    : null;
  const isLowBalance = estimatedRemainingUsd !== null && estimatedRemainingUsd <= lowBalanceThresholdUsd;

  return {
    startingBalanceUsd,
    asOfIso,
    asOfLabel: asOfIso ? `${IST_FORMAT.format(new Date(asOfIso))} IST` : null,
    lowBalanceThresholdUsd,
    spendSinceWalletUsd: spentSince,
    estimatedRemainingUsd,
    isLowBalance,
    hasWorkspaceAdminKey: adminKeySource === 'workspace',
    hasEnvAdminKey: adminKeySource === 'env',
    adminKeySource,
    maskedAdminKey: maskedAdminKey || '',
    openAiApiKeyId: apiKeyId || '',
    updatedAt: walletData?.updated_at || null
  };
}

export async function getAiBillingSummary(workspace, range = 'mtd') {
  try {
    const auth = await authorizeBillingActor(workspace);
    if (!auth.ok) return { success: false, error: auth.error };
    const { db, actor, master, requested } = auth;

    const storageKey = configKey(requested);
    const wKey = walletKey(requested);

    const [configRes, walletRes] = await Promise.all([
      db.from('global_role_permissions').select('permissions').eq('id', storageKey).maybeSingle(),
      db.from('global_role_permissions').select('permissions').eq('id', wKey).maybeSingle()
    ]);
    if (configRes.error) throw configRes.error;

    const row = configRes.data;
    const walletData = walletRes.data?.permissions && typeof walletRes.data.permissions === 'object'
      ? walletRes.data.permissions : {};

    const savedWorkspaceAdminKey = decryptSecret(walletData.openai_admin_key || '');
    const envAdminKey = String(process.env.OPENAI_ADMIN_KEY || '').trim();
    const scopes = readScopes(storageKey);
    const configuredApiKeyId = String(walletData.openai_api_key_id || scopes.openai_api_key_id || '').trim();

    let resolvedOpenAiAdminKey = '';
    let adminKeySource = 'none';
    let openAiScopeMode = null;

    if (savedWorkspaceAdminKey) {
      resolvedOpenAiAdminKey = savedWorkspaceAdminKey;
      adminKeySource = 'workspace';
      openAiScopeMode = configuredApiKeyId ? 'api_key' : 'org_wide';
    } else if (envAdminKey) {
      if (configuredApiKeyId) {
        resolvedOpenAiAdminKey = envAdminKey;
        adminKeySource = 'env';
        openAiScopeMode = 'api_key';
      } else if (master) {
        resolvedOpenAiAdminKey = envAdminKey;
        adminKeySource = 'env';
        openAiScopeMode = 'org_wide';
      }
    }

    const systemKeys = {
      openai: process.env.OPENAI_API_KEY,
      gemini: process.env.GEMINI_API_KEY || process.env.GOOGLE_AI_API_KEY,
      claude: process.env.ANTHROPIC_API_KEY || process.env.CLAUDE_API_KEY
    };
    const available = ['openai', 'gemini', 'claude'].map(id => ({
      id,
      workspaceKey: String(row?.permissions?.[id]?.api_key || '').trim().length > 5,
      systemKey: Boolean(systemKeys[id]?.trim())
    })).filter(provider => provider.workspaceKey || provider.systemKey || (provider.id === 'openai' && Boolean(resolvedOpenAiAdminKey)));

    const window = period(range);
    const providers = {};

    await Promise.all(available.map(async ({ id, workspaceKey }) => {
      if (id === 'gemini') {
        providers[id] = { status: 'setup_required', message: 'Gemini cost needs Google Cloud Billing export to BigQuery. A model API key cannot read billed spend.' };
        return;
      }

      if (id === 'openai') {
        if (!resolvedOpenAiAdminKey) {
          providers[id] = {
            status: 'setup_required',
            message: workspaceKey
              ? 'Your saved OpenAI key is a Project key (sk-proj-…). Add a Read-only OpenAI Admin Key (sk-admin-…) in Billing & Wallet Setup below to load exact spend & usage.'
              : master
                ? 'Add a Read-only OpenAI Admin Key (sk-admin-…) in Billing & Wallet Setup below (or set OPENAI_ADMIN_KEY in server env) to load exact spend & usage.'
                : 'Add your workspace’s Read-only OpenAI Admin Key (sk-admin-…) in Billing & Wallet Setup below to load your exact spend & usage.'
          };
          return;
        }
        try {
          const cacheKey = `${storageKey}:openai:${adminKeySource}:${configuredApiKeyId || 'org'}:${window.rangeKey}`;
          providers[id] = await cachedCost(cacheKey, () => openAiCosts(resolvedOpenAiAdminKey, configuredApiKeyId || null, window, openAiScopeMode));
        } catch (error) {
          console.error('AI billing openai failed:', error);
          const status = error?.status;
          const message = status === 401 || status === 403
            ? 'OpenAI rejected this key (HTTP ' + status + '). Ensure it is a Read-only Admin Key (sk-admin-…) with Usage/Billing Read permission.'
            : 'OpenAI billing report unavailable. Check Admin Key access and try again.';
          providers[id] = { status: 'error', message };
        }
        return;
      }

      if (!workspaceKey) {
        providers[id] = { status: 'setup_required', message: 'This provider uses a system API key. Exact workspace spend needs a dedicated workspace key and billing scope.' };
        return;
      }
      const scopeId = scopes.claude_workspace_id;
      const adminKey = process.env.ANTHROPIC_ADMIN_KEY;
      if (!scopeId || !adminKey) {
        providers[id] = { status: 'setup_required', message: 'Connect a Claude Admin key and this workspace’s Claude workspace ID.' };
        return;
      }
      try {
        const cacheKey = `${storageKey}:claude:${scopeId}:${window.rangeKey}`;
        providers[id] = await cachedCost(cacheKey, () => claudeCosts(scopeId, window));
      } catch (error) {
        console.error('AI billing claude failed:', error);
        providers[id] = { status: 'error', message: 'Provider billing report unavailable. Check billing access and try again.' };
      }
    }));

    // Calculate OpenAI spend since manual wallet snapshot (when connected)
    let spendSinceWalletUsd = null;
    if (resolvedOpenAiAdminKey && walletData.as_of_iso && providers.openai?.status === 'ready') {
      try {
        const sinceCacheKey = `${storageKey}:openai_since:${adminKeySource}:${configuredApiKeyId || 'org'}:${walletData.as_of_iso}`;
        spendSinceWalletUsd = await cachedCost(sinceCacheKey, () => openAiCostsSince(resolvedOpenAiAdminKey, configuredApiKeyId || null, walletData.as_of_iso));
      } catch (err) {
        console.error('openAiCostsSince failed:', err);
      }
    }

    const wallet = buildWalletSummary(
      walletData,
      adminKeySource,
      savedWorkspaceAdminKey ? maskSecret(savedWorkspaceAdminKey) : (envAdminKey && adminKeySource === 'env' ? maskSecret(envAdminKey) : ''),
      configuredApiKeyId,
      spendSinceWalletUsd
    );

    // Tenant-scoped Internal CRM AI Voice Usage (`ai_voice_usage_logs`)
    let voiceUsage = null;
    try {
      const { data: vRows, error: vErr } = await db
        .from('ai_voice_usage_logs')
        .select('tenant_id, llm_tokens, stt_seconds, tts_chars, plivo_seconds, estimated_cost_usd')
        .gte('created_at', window.startIso)
        .lte('created_at', window.endIso)
        .limit(5000);
      if (!vErr && Array.isArray(vRows)) {
        const scopedVoice = vRows.filter(v => {
          const t = norm(v.tenant_id);
          if (master && (requested === 'all' || !requested)) return true;
          if (t === requested || (actor?.tenant_id && t === norm(actor.tenant_id)) || (actor?.company && t === norm(actor.company))) return true;
          const isDefault = requested === '00000000-0000-0000-0000-000000000001' || requested.includes('swan');
          return isDefault && (!t || t === '00000000-0000-0000-0000-000000000001' || t.includes('swan'));
        });
        voiceUsage = scopedVoice.reduce((acc, row) => ({
          calls: acc.calls + 1,
          llmTokens: acc.llmTokens + (Number(row.llm_tokens) || 0),
          sttSeconds: acc.sttSeconds + (Number(row.stt_seconds) || 0),
          ttsChars: acc.ttsChars + (Number(row.tts_chars) || 0),
          plivoSeconds: acc.plivoSeconds + (Number(row.plivo_seconds) || 0),
          estimatedCostUsd: acc.estimatedCostUsd + (Number(row.estimated_cost_usd) || 0),
        }), { calls: 0, llmTokens: 0, sttSeconds: 0, ttsChars: 0, plivoSeconds: 0, estimatedCostUsd: 0 });
      }
    } catch (_) {}

    // Tenant-scoped Internal CRM Chatbot Token Usage (`ai_token_usage` + `user_roles`)
    let chatUsage = null;
    try {
      const [usersRes, tokenRes] = await Promise.all([
        db.from('user_roles').select('user_id, emp_name, email, role, company, tenant_id, module_access'),
        db.from('ai_token_usage').select('user_id, total_tokens, token_limit')
      ]);
      if (!usersRes.error && !tokenRes.error && Array.isArray(usersRes.data) && Array.isArray(tokenRes.data)) {
        const usageByUser = new Map();
        for (const u of tokenRes.data) {
          usageByUser.set(u.user_id, {
            totalTokens: Number(u.total_tokens) || 0,
            tokenLimit: Number(u.token_limit) || 100000
          });
        }
        const scopedUsers = usersRes.data.filter(u => matchesWorkspaceUser(u, requested, actor));
        let totalTokens = 0;
        let totalLimit = 0;
        let activeUsers = 0;
        const ranked = [];
        for (const u of scopedUsers) {
          const rec = usageByUser.get(u.user_id);
          if (!rec) continue;
          totalTokens += rec.totalTokens;
          totalLimit += rec.tokenLimit;
          if (rec.totalTokens > 0) activeUsers += 1;
          ranked.push({
            userId: u.user_id,
            name: u.emp_name || u.email || 'Unknown User',
            email: u.email || '',
            role: u.role || '',
            totalTokens: rec.totalTokens,
            tokenLimit: rec.tokenLimit
          });
        }
        ranked.sort((a, b) => b.totalTokens - a.totalTokens);
        chatUsage = {
          totalTokens,
          totalLimit,
          activeUsers,
          trackedUsers: ranked.length,
          topUsers: ranked.slice(0, 5),
          allUsers: ranked.slice(0, 100)
        };
      }
    } catch (_) {}

    return {
      success: true,
      providers,
      wallet,
      voiceUsage,
      chatUsage,
      range: window.range,
      startDate: window.startDate,
      endDate: window.endDate,
      rangeLabel: window.labelPrefix,
      periodLabel: window.periodLabel,
      isMaster: master
    };
  } catch (error) {
    console.error('getAiBillingSummary failed:', error);
    return { success: false, error: 'Billing data unavailable. Try again later.' };
  }
}

export async function saveAiBillingSettings(workspace, payload = {}) {
  try {
    const auth = await authorizeBillingActor(workspace);
    if (!auth.ok) return { success: false, error: auth.error };
    const { db, requested } = auth;

    const storageKey = configKey(requested);
    const wKey = walletKey(requested);

    const { data: existingRow } = await db.from('global_role_permissions')
      .select('permissions').eq('id', wKey).maybeSingle();
    const existing = existingRow?.permissions && typeof existingRow.permissions === 'object'
      ? existingRow.permissions : {};

    const next = { ...existing };

    if (payload.startingBalanceUsd !== undefined) {
      const raw = String(payload.startingBalanceUsd ?? '').trim();
      if (raw === '') {
        next.starting_balance_usd = null;
      } else {
        const val = Number(raw);
        if (!Number.isFinite(val) || val < 0 || val > 1000000) {
          return { success: false, error: 'Starting wallet balance must be between $0 and $1,000,000.' };
        }
        next.starting_balance_usd = Number(val.toFixed(4));
      }
    }

    if (payload.lowBalanceThresholdUsd !== undefined) {
      const raw = String(payload.lowBalanceThresholdUsd ?? '').trim();
      if (raw === '') {
        next.low_balance_threshold_usd = 5;
      } else {
        const val = Number(raw);
        if (!Number.isFinite(val) || val < 0 || val > 100000) {
          return { success: false, error: 'Low balance alert threshold must be between $0 and $100,000.' };
        }
        next.low_balance_threshold_usd = Number(val.toFixed(4));
      }
    }

    if (payload.asOfIso !== undefined) {
      const raw = String(payload.asOfIso || '').trim();
      if (!raw) {
        next.as_of_iso = new Date().toISOString();
      } else {
        const parsed = Date.parse(raw);
        if (!Number.isFinite(parsed)) {
          return { success: false, error: 'Invalid balance date/time.' };
        }
        next.as_of_iso = new Date(parsed).toISOString();
      }
    } else if (payload.startingBalanceUsd !== undefined && !next.as_of_iso) {
      next.as_of_iso = new Date().toISOString();
    }

    if (payload.clearAdminKey === true) {
      next.openai_admin_key = '';
    } else if (payload.openaiAdminKey !== undefined) {
      const rawKey = String(payload.openaiAdminKey || '').trim();
      if (rawKey && !rawKey.includes('••••')) {
        if (!rawKey.startsWith('sk-')) {
          return { success: false, error: 'OpenAI Admin Key should start with sk-admin- (or sk-).' };
        }
        if (rawKey.startsWith('sk-proj-')) {
          return { success: false, error: 'This is a Project key (sk-proj-…). OpenAI billing requires an Admin Key (sk-admin-…).' };
        }
        next.openai_admin_key = encryptSecret(rawKey);
      }
    }

    if (payload.openAiApiKeyId !== undefined) {
      const rawId = String(payload.openAiApiKeyId || '').trim();
      if (rawId.length > 160) {
        return { success: false, error: 'Invalid OpenAI API Key ID.' };
      }
      next.openai_api_key_id = rawId;
    }

    next.updated_at = new Date().toISOString();

    const { error: upsertErr } = await db.from('global_role_permissions')
      .upsert({ id: wKey, permissions: next }, { onConflict: 'id' });
    if (upsertErr) throw upsertErr;

    clearWorkspaceCache(storageKey);
    return { success: true, message: 'Billing & wallet settings saved.' };
  } catch (error) {
    console.error('saveAiBillingSettings failed:', error);
    return { success: false, error: 'Could not save billing settings.' };
  }
}
