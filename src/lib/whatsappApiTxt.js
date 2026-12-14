import 'server-only';
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

export const API_TXT_ENDPOINT = 'https://apitxt.com/api/sendWA';

export function isApiTxt(bsp) {
  return bsp?.auth_type === 'ApiTxt' ||
    /^https:\/\/apitxt\.com\/api\/sendWA\/?(?:[?#]|$)/i.test(String(bsp?.endpoint_url || '').trim());
}

export function publicGateway(bsp) {
  if (!isApiTxt(bsp)) return bsp;
  // Legacy custom definitions can contain a literal key in both fields.
  return {
    id: bsp.id, name: bsp.name, auth_type: 'ApiTxt', method: 'POST',
    endpoint_url: API_TXT_ENDPOINT, payload_format: '{}', auth_token: ''
  };
}

export class ApiTxtError extends Error {}

const normalize = value => String(value ?? '').trim().toLowerCase();
export function canCheckWallet(actor) {
  return !actor.trustedJob && (actor.isMaster === true || (actor.isAdmin === true && normalize(actor.role) === 'admin'));
}

const commonLabel = /^(?:all|all companies|all branches(?: \(universal\))?)$/i;

// Build the alias index before restricting visibility. A duplicate legacy name in
// a different tenant must never become an apparently unique match for a user.
export function whatsappDirectory(tenants, branches, actor) {
  const offices = new Map(), aliases = new Map();
  const bind = (code, ...names) => {
    for (const name of names.map(normalize).filter(Boolean)) {
      if (!aliases.has(name)) aliases.set(name, new Set());
      aliases.get(name).add(code);
    }
  };
  for (const t of tenants) {
    const code = String(t.tenant_code || '').trim().toUpperCase();
    if (!/^TNT\d+$/.test(code) || !t.id || !t.name || t.is_active === false || /^(inactive|disabled|suspended)$/i.test(t.status)) continue;
    offices.set(code, { code, tenant: code, tenantId: t.id, name: t.name, branch: false });
    bind(code, code, t.name);
  }
  for (const b of branches) {
    const code = String(b.branch_code || '').trim().toUpperCase();
    const parent = offices.get(code.split('-')[0]);
    if (!parent || !/^TNT\d+-B\d+$/.test(code) || b.is_active === false || !b.branch_name ||
        (b.tenant_id && b.tenant_id !== parent.tenantId) ||
        (b.tenant_code && b.tenant_code.toUpperCase() !== parent.code)) continue;
    const hq = normalize(b.location_type) === 'headquarters' || /\bheadquarters\b/i.test(b.branch_name);
    const office = { ...parent, code, branch: true, hq, name: b.branch_name,
      token: b.custom_code || b.legacy_code || code, branchId: b.id };
    offices.set(code, office);
    const shortName = b.branch_name.replace(/\s*\([^()]+\)$/, '');
    bind(code, code, b.custom_code, b.legacy_code, b.branch_name,
      normalize(shortName) !== normalize(parent.name) ? shortName : '');
  }
  const access = actor.roleRow?.module_access || {};
  const assigned = [access.assigned_branches, access.assigned_branch_codes, access.assigned_branch_names]
    .filter(Array.isArray).flat().map(normalize).filter(Boolean);
  const allAssigned = normalize(access.assigned_branch_scope) === 'all' ||
    assigned.includes('all') || assigned.includes('all branches');
  const unrestricted = actor.isMaster || actor.isAdmin || allAssigned;
  const matchesAssignment = office => {
    const allowed = assigned.length ? assigned : [actor.company, access.branch_name].map(normalize).filter(Boolean);
    return allowed.some(value => [office.code, office.name, office.token, office.branchId].map(normalize).includes(value));
  };
  const canSee = office => {
    if (!office || (!actor.isMaster && actor.tenantId !== office.tenantId)) return false;
    return !office.branch || unrestricted || matchesAssignment(office);
  };
  // A tenant admin can browse the directory while account checks remain branch-specific.
  const limited = [access.assigned_branches, access.assigned_branch_codes, access.assigned_branch_names]
    .some(items => Array.isArray(items) && items.length) || !!access.assigned_branch_scope;
  const assignedOffice = office => canSee(office) && (actor.isMaster === true || allAssigned ||
    (actor.isAdmin === true && !limited) || (office.branch && matchesAssignment(office)));
  const byCode = code => {
    const office = offices.get(String(code || '').trim().toUpperCase());
    return canSee(office) ? office : null;
  };
  function owner(row) {
    if (!row) return null;
    const label = String(row.company ?? '').replace(/\s*\[[^\]]*\].*$/, '').replace(/\s*\{category:.*$/, '').trim();
    const declared = row.tenant_id || '';
    const tenant = String(row.tenant_code || '').toUpperCase();
    const explicit = String(row.branch_code || '').toUpperCase();
    const matches = o => (!declared || declared === o.tenantId) && (!tenant || tenant === o.tenant);
    if (!label || commonLabel.test(label)) {
      if (explicit) {
        const branch = byCode(explicit);
        return branch?.branch && matches(branch) ? branch : null;
      }
      if (!declared && !tenant) return null;
      return [...offices.values()].find(o => !o.branch && matches(o) && canSee(o)) || null;
    }
    const key = normalize(label);
    const exact = offices.get(label.toUpperCase());
    const candidates = (exact ? [exact] : [...(aliases.get(key) || [])].map(code => offices.get(code)))
      .filter(o => matches(o) && (!explicit || o.code === explicit));
    return candidates.length === 1 && canSee(candidates[0]) ? candidates[0] : null;
  }
  function accepts(template, target, provider) {
    const source = owner(template);
    if (!source || !target || source.tenant !== target.tenant) return false;
    if (source.branch && source.code !== target.code && !(source.hq && !target.branch)) return false;
    const tag = template.company?.match(/\[([^\]]+)\]/)?.[1];
    return !provider || ((tag || template.provider) === provider && (!template.provider || template.provider === provider));
  }
  const options = [...offices.values()].filter(canSee).map(({ code, tenant, name, branch, hq }) =>
    ({ code, tenant, name, branch, hq, writable: branch || unrestricted }));
  return { options, owner, accepts, byCode, unrestricted, assignedOffice };
}

function encryptionKey() {
  const value = process.env.WHATSAPP_APITXT_ENCRYPTION_KEY || '';
  if (!/^[a-f0-9]{64}$/i.test(value)) {
    throw new ApiTxtError('Set WHATSAPP_APITXT_ENCRYPTION_KEY on the server (32 random bytes as 64 hex characters).');
  }
  return Buffer.from(value, 'hex');
}

// Use server-verified tenant and branch identities, never the browser's display label.
export async function resolveApiTxtScope(actor, target) {
  const label = String(target || '').trim().replace(/\s+\(Headquarters\)$/i, '');
  if (!label || !actor?.adminClient) throw new ApiTxtError('Select a company or branch for API TXT.');
  const branch = /^TNT\d+-B\d+$/i.test(label);
  const query = branch
    ? actor.adminClient.from('tenant_branches').select('tenant_id,branch_code').eq('branch_code', label.toUpperCase()).eq('is_active', true)
    : actor.adminClient.from('tenants').select('id,tenant_code,name').eq(
      /^TNT\d+$/i.test(label) ? 'tenant_code' : 'name',
      /^TNT\d+$/i.test(label) ? label.toUpperCase() : label
    );
  const { data, error } = await query.single();
  const tenantId = branch ? data?.tenant_id : data?.id;
  const code = branch ? data?.branch_code : data?.tenant_code;
  if (error || !tenantId || !code || (!actor.isMaster && actor.tenantId !== tenantId)) {
    throw new ApiTxtError('Select an authorized tenant or branch code for API TXT.');
  }
  return { tenantId, code, name: branch ? '' : data.name, key: tenantId + '/' + (branch ? code : 'HQ') };
}

export function credentialId(scope, provider) {
  return JSON.stringify([scope.key, provider]);
}

export function sealApiTxt(id, input) {
  const project = String(input?.project || '').trim();
  const key = String(input?.key || '').trim();
  if (!/^PROJ_[\w-]{1,128}$/.test(project)) throw new ApiTxtError('Enter a valid API TXT project reference ID.');
  if (!key || key.length > 512 || /[\s{}]/.test(key)) throw new ApiTxtError('Enter a new API TXT authentication key.');
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', encryptionKey(), iv);
  cipher.setAAD(Buffer.from(JSON.stringify([id, project])));
  const encrypted = Buffer.concat([cipher.update(key, 'utf8'), cipher.final()]);
  return { project, sealed: Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString('base64') };
}

function openKey(id, record) {
  if (!record?.sealed) throw new ApiTxtError('Save a new API TXT key and project for this company or branch first.');
  const secret = encryptionKey();
  try {
    const bytes = Buffer.from(record.sealed, 'base64');
    const cipher = createDecipheriv('aes-256-gcm', secret, bytes.subarray(0, 12));
    cipher.setAuthTag(bytes.subarray(12, 28));
    cipher.setAAD(Buffer.from(JSON.stringify([id, record.project])));
    return Buffer.concat([cipher.update(bytes.subarray(28)), cipher.final()]).toString('utf8');
  } catch {
    throw new ApiTxtError('API TXT credentials could not be opened for this workspace. Check the server key.');
  }
}

const errors = {
  101: 'Missing authentication key', 102: 'Missing template name', 103: 'Missing mobile number',
  104: 'Missing or invalid project reference', 202: 'Invalid mobile number',
  203: 'Template not found or not approved', 204: 'Project inactive or misconfigured',
  205: 'Invalid template variables', 301: 'Insufficient wallet balance',
  304: 'Invalid authentication key or restricted IP', 311: 'Duplicate request within 15 seconds',
  403: 'No active plan or subscription suspended'
};

export function apiTxtPayload(template, phone, values, language) {
  const name = String(template?.campaign_name || template?.template_name || '').trim();
  if (!/^[a-z0-9_]+$/i.test(name)) throw new ApiTxtError('Check the exact approved API TXT template name.');
  if (!/^\d{10,15}$/.test(phone)) throw new ApiTxtError('Enter a single mobile number with country code.');
  const body = String(template.message_body || '');
  const numbers = new Set(Array.from(body.matchAll(/\{\{\s*(\d+)\s*\}\}/g), m => Number(m[1])));
  if (numbers.size > 100 || [...numbers].some(n => n < 1 || n > numbers.size) ||
      /\{\{/.test(body.replace(/\{\{\s*\d+\s*\}\}/g, ''))) {
    throw new ApiTxtError('Use consecutive numbered template variables starting at {{1}}.');
  }
  const payload = { template_name: name, mobiles: phone };
  if (numbers.size) {
    payload.body_params = Array.from({ length: numbers.size }, (_, i) => {
      const v = String(values?.[i] ?? '').trim();
      if (!v || v === 'N/A') throw new ApiTxtError('Enter a value for variable ' + (i + 1) + '.');
      return v;
    });
  }
  if (language) {
    if (!/^[a-z]{2,3}(?:_[A-Z]{2})?$/.test(language)) throw new ApiTxtError('Check the language code, for example hi or en_US.');
    payload.language = language;
  }
  if (template.image_url) {
    if (!/^https:\/\/\S+$/i.test(template.image_url)) throw new ApiTxtError('Check the template image URL.');
    payload.header_image_url = template.image_url;
  }
  return payload;
}

export function checkApiTxt(config, provider, scope) {
  const id = credentialId(scope, provider);
  const record = config.apitxt_v1?.[id];
  openKey(id, record);
  return record.project;
}

export async function getApiTxtWallet(config, provider, scope) {
  const id = credentialId(scope, provider);
  const authkey = openKey(id, config.apitxt_v1?.[id]);
  let response, result;
  try {
    response = await fetch('https://apitxt.com/api/balance', {
      // The balance endpoint requires the key in the JSON body on this account.
      method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ authkey }),
      cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(10000)
    });
    if (response.ok) result = await response.json();
  } catch {
    throw new ApiTxtError('Could not read the API TXT account. Check the connection and try again.');
  }
  if (!response.ok || result?.status !== 'success' || result.error || result.success === false) {
    throw new ApiTxtError('API TXT could not verify the account. Check the saved Auth Key and allowed server IPs.');
  }
  const { balance, currency } = result.data || {};
  const amount = typeof balance === 'string' && /^-?\d+(?:\.\d+)?$/.test(balance.trim())
    ? Number(balance) : balance;
  if (!Number.isFinite(amount) || !['INR', 'USD'].includes(currency)) {
    throw new ApiTxtError('API TXT returned an incomplete account balance. Check the provider dashboard.');
  }
  return { amount, currency, asOf: new Date().toISOString() };
}

export async function downloadApiTxtMedia(config, provider, scope, wamid) {
  if (!/^wamid\.[\w.+=/-]{1,400}$/.test(wamid || '')) throw new ApiTxtError('Missing media reference.');
  const id = credentialId(scope, provider);
  const params = new URLSearchParams({ authkey: openKey(id, config.apitxt_v1?.[id]), wamid, action:'download' });
  return fetch('https://apitxt.com/api/wa-media?' + params, {
    redirect:'error', cache:'no-store', signal:AbortSignal.timeout(30000)
  });
}

export async function sendApiTxt({ config, provider, scope, template, phone, values, language, message }) {
  const id = credentialId(scope, provider);
  const record = config.apitxt_v1?.[id];
  const payload = message ? { ...message, to: phone } : apiTxtPayload(template, phone, values, language);
  const authkey = openKey(id, record);
  let response, data;
  try {
    response = await fetch(message ? "https://apitxt.com/api/sendWAMessage" : API_TXT_ENDPOINT, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(12000),
      body: JSON.stringify({ ...payload, authkey, project_ref_id: record.project })
    });
    data = await response.json().catch(() => null);
  } catch {
    throw new ApiTxtError('API TXT request could not be confirmed. Check provider history before retrying.');
  }
  // The template docs show WA_ receipts. API-generated campaign reports also use TXN_ IDs.
  const status = String(data?.status ?? '').trim();
  const code = String(data?.code ?? '').trim();
  const requestId = typeof data?.request_id === 'string' ? data.request_id.trim() : '';
  const validId = /^(?:WA|TXN)_[A-Za-z0-9][\w-]{0,119}$/.test(requestId) && !requestId.includes(authkey);
  const failure = [String(data?.error_code), code, status, String(response.status)]
    .find(v => /^\d{3}$/.test(v) && v !== '200');
  if ([data?.error_code, data?.error?.code, code, status].some(v => String(v) === '131049')) {
    throw new ApiTxtError('WhatsApp 131049 — WhatsApp declined delivery for engagement reasons. Do not resend immediately.');
  }
  if (failure && errors[failure]) throw new ApiTxtError('API TXT ' + failure + ' — ' + errors[failure]);

  let detail;
  if (!response.ok) detail = 'HTTP request failed';
  else if (!data || typeof data !== 'object' || Array.isArray(data)) detail = 'No JSON receipt';
  else if (data.error || data.success === false || data.error_code) {
    detail = 'Provider reported an error';
  } else if (status !== '200' || (code && code !== '200') || typeof data.message !== 'string' || normalize(data.message) !== 'success') {
    detail = 'No success confirmation';
  } else if (!validId) detail = requestId ? 'Unrecognized request ID' : 'Missing request ID';

  if (detail) {
    throw new ApiTxtError('API TXT ' + (failure || response.status) + ' — ' + detail +
      '. Check WhatsApp → Broadcasting → Report before retrying.');
  }
  // Only return explicit, non-secret receipt fields. Acceptance is not delivery.
  const receipt = [requestId];
  if (['UTILITY', 'MARKETING', 'AUTHENTICATION'].includes(data.template_type)) receipt.push(data.template_type);
  if (/^\d+$/.test(data.total_contacts)) receipt.push('Contacts ' + data.total_contacts);
  if (/^\d+(\.\d+)?$/.test(data.total_credits)) receipt.push('Credits ' + data.total_credits);
  const wamid = typeof data.wamid === 'string' && /^wamid\.[\w+/=-]{1,220}$/.test(data.wamid) &&
    !data.wamid.includes(authkey) ? data.wamid : '';
  const tracking = { workspace: scope.code, provider, account: record.project, phone, requestId, wamid, kind: message?.type || 'template' };
  const credits = data.credits_charged ?? data.total_credits;
  if (/^\d{1,10}(\.\d{1,8})?$/.test(String(credits))) {
    tracking.charge = Number(credits);
    tracking.unit = 'credits';
  }
  return { success: true, provider, phone, requestId, tracking, message: 'Accepted by API TXT · ' + receipt.join(' · ') + ' · Delivery pending' };
}
