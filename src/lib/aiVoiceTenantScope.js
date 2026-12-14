const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const TENANT_CODE = /^TNT\d+$/i;
const BRANCH_CODE = /^TNT\d+-B\d+$/i;
const BRANCH_ALIAS = /^[A-Z0-9_-]{1,40}$/i;
const LEGACY_SWAN_ID = '00000000-0000-0000-0000-000000000001';
const DID_SEPARATOR = '[[:space:]().-]*';

export class AiVoiceScopeError extends Error {
  constructor(status, message, options) {
    super(message, options);
    this.name = 'AiVoiceScopeError';
    this.status = status;
  }
}

async function readScopeRows(query) {
  const { data, error } = await query.limit(2);
  if (error) {
    throw new AiVoiceScopeError(503, 'Voice workspace information is unavailable.', { cause: error });
  }
  return data || [];
}

async function readOneScopeRow(query, conflictMessage) {
  const rows = await readScopeRows(query);
  if (rows.length > 1) throw new AiVoiceScopeError(409, conflictMessage);
  return rows[0] || null;
}

export async function resolveVoiceTenant(supabase, identity) {
  const requested = String(identity ?? '').trim();
  if (!requested) throw new AiVoiceScopeError(403, 'A verified voice workspace is required.');

  const tenants = () => supabase.from('tenants').select('id, tenant_code, name');
  const isId = UUID.test(requested);
  const isCode = TENANT_CODE.test(requested) || requested.toUpperCase() === 'SWAN_DEFAULT';
  const column = isId ? 'id' : isCode ? 'tenant_code' : 'name';
  const value = isId ? requested.toLowerCase() : isCode ? requested.toUpperCase() : requested;
  const conflict = 'More than one voice workspace matches.';
  let row = await readOneScopeRow(tenants().eq(column, value), conflict);

  if (!row && value === 'TNT00002') {
    row = await readOneScopeRow(tenants().eq('id', LEGACY_SWAN_ID).eq('tenant_code', 'SWAN_DEFAULT'), conflict);
  }
  if (!row?.id) throw new AiVoiceScopeError(404, 'Voice workspace not found.');

  const isSwanWorkspace = row.id === LEGACY_SWAN_ID;
  const tenantCode = isSwanWorkspace && row.tenant_code === 'SWAN_DEFAULT' ? 'TNT00002' : row.tenant_code;
  if (!TENANT_CODE.test(tenantCode || '')) {
    throw new AiVoiceScopeError(409, 'Set a standard tenant code before using AI Voice.');
  }
  const companyName = row.name || tenantCode;
  return { dbTenantId: row.id, tenantCode, companyName, companyLower: companyName.toLowerCase(), isSwanWorkspace };
}

export async function resolveVoiceActorTenant(supabase, actor, requestedTenant) {
  const profile = actor?.roleRow;
  const membership = profile?.tenant_id || profile?.module_access?._tenantId || profile?.company || profile?.company_name;
  const requested = String(requestedTenant ?? '').trim();
  if (actor?.isMaster) return resolveVoiceTenant(supabase, requested || membership || actor.tenantId);
  if (!membership) throw new AiVoiceScopeError(403, 'A verified voice workspace membership is required.');

  const tenant = await resolveVoiceTenant(supabase, membership);
  if (requested) {
    const accessible = [tenant.dbTenantId, tenant.tenantCode, tenant.companyName, membership]
      .some((value) => String(value).trim().toLowerCase() === requested.toLowerCase());
    if (!accessible) throw new AiVoiceScopeError(403, 'You do not have access to this voice workspace.');
  }
  return tenant;
}

async function readTenantBranch(supabase, tenantId, branchCode) {
  const code = String(branchCode ?? '').trim().toUpperCase();
  if (!BRANCH_ALIAS.test(code)) return null;
  const query = supabase.from('tenant_branches').select('branch_code, custom_code, legacy_code, is_active')
    .eq('tenant_id', tenantId);
  const branch = await readOneScopeRow(
    BRANCH_CODE.test(code) ? query.eq('branch_code', code) : query.or(`custom_code.eq.${code},legacy_code.eq.${code}`),
    'The branch code is assigned more than once in this workspace.'
  );
  if (!BRANCH_CODE.test(branch?.branch_code || '') || branch.is_active === false) return null;
  return branch;
}

async function branchSettingsCodes(supabase, tenantId, branch) {
  const aliases = [...new Set([branch.custom_code, branch.legacy_code].filter((code) =>
    code && BRANCH_ALIAS.test(code) && !BRANCH_CODE.test(code) && code.toLowerCase() !== 'all'
  ))];
  const owners = await Promise.all(aliases.map((code) => readTenantBranch(supabase, tenantId, code)));
  return [branch.branch_code, ...aliases.filter((_, index) => owners[index]?.branch_code === branch.branch_code)];
}

export async function validateVoiceBranch(supabase, tenant, rawBranchCode) {
  const code = String(rawBranchCode ?? '').trim().toUpperCase();
  if (!code || code === 'ALL') return 'all';
  const branch = await readTenantBranch(supabase, tenant.dbTenantId, code);
  if (!branch?.branch_code.toUpperCase().startsWith(`${tenant.tenantCode.toUpperCase()}-B`)) {
    throw new AiVoiceScopeError(400, 'Select an active branch from the current workspace.');
  }
  return branch.branch_code;
}

export async function readVoiceSettings(supabase, tenantId, branchCode = 'all', { fallbackToTenant = true } = {}) {
  if (!UUID.test(tenantId || '')) throw new AiVoiceScopeError(403, 'A verified voice workspace is required.');
  const conflict = 'More than one incoming setting exists for this workspace and branch.';
  const settingsQuery = () => supabase.from('ai_settings').select('*').eq('tenant_id', tenantId);
  const scope = String(branchCode || 'all').trim().toLowerCase();
  if (scope && scope !== 'all') {
    const branch = await readTenantBranch(supabase, tenantId, branchCode);
    const scoped = branch && await readOneScopeRow(
      settingsQuery().in('branch_code', await branchSettingsCodes(supabase, tenantId, branch)),
      conflict
    );
    if (scoped || !fallbackToTenant) return scoped;
  }
  return readOneScopeRow(settingsQuery().or('branch_code.is.null,branch_code.eq.,branch_code.ilike.all'), conflict);
}

export async function readVoiceAgent(supabase, tenantId, agentId, branchCode = null) {
  if (!agentId || !UUID.test(tenantId || '') || !UUID.test(agentId)) return null;
  const agent = await readOneScopeRow(
    supabase.from('ai_agents').select('*').eq('tenant_id', tenantId).eq('id', agentId),
    'More than one voice agent matches.'
  );
  if (!agent || branchCode === null) return agent;
  const agentBranch = String(agent.branch_code || 'all').trim().toLowerCase();
  if (agentBranch === 'all' || agentBranch === branchCode.toLowerCase()) return agent;
  if (branchCode === 'all' || BRANCH_CODE.test(agentBranch)) return null;
  const branch = await readTenantBranch(supabase, tenantId, agentBranch);
  return branch?.branch_code.toLowerCase() === branchCode.toLowerCase() ? agent : null;
}

export async function validateVoiceDocumentIds(supabase, tenant, values) {
  if (!Array.isArray(values) || values.length === 0) return [];
  const ids = [...new Set(values.map((value) => String(value).trim().toLowerCase()))];
  if (ids.length > 250 || ids.some((id) => !UUID.test(id))) {
    throw new AiVoiceScopeError(400, 'Select valid documents from the current voice workspace.');
  }
  const { data, error } = await supabase.from('company_documents').select('id').in('id', ids)
    .in('tenant_id', [tenant.dbTenantId, tenant.tenantCode]);
  if (error) throw new AiVoiceScopeError(503, 'Voice documents could not be verified.', { cause: error });
  const owned = new Set((data || []).map(({ id }) => id));
  if (ids.some((id) => !owned.has(id))) throw new AiVoiceScopeError(400, 'Select documents from the current voice workspace.');
  return ids;
}

export function normalizeVoiceDid(value) {
  const input = String(value ?? '').trim().replace(/[\s().-]/g, '');
  if (!/^\+?\d+$/.test(input)) return '';

  let digits = input.replace(/^\+|^00/, '');
  if (!input.startsWith('+') && !input.startsWith('00')) {
    if (/^0\d{10}$/.test(digits)) digits = digits.slice(1);
    if (/^[1-9]\d{9}$/.test(digits)) digits = `91${digits}`;
  }
  return /^[1-9]\d{7,14}$/.test(digits) ? `+${digits}` : '';
}

function didQuery(supabase, did) {
  const digits = did.slice(1);
  const separatedDigits = (value) => value.split('').join(DID_SEPARATOR);
  const prefix = `(\\+|0${DID_SEPARATOR}0)`;
  const international = `${prefix}${digits.length === 10 ? '' : '?'}${DID_SEPARATOR}${separatedDigits(digits)}`;
  const national = /^91[1-9]\d{9}$/.test(digits)
    ? `|0?${DID_SEPARATOR}${separatedDigits(digits.slice(2))}`
    : '';
  const pattern = `^${DID_SEPARATOR}(${international}${national})${DID_SEPARATOR}$`;
  return supabase.from('ai_settings').select('id, tenant_id, branch_code').regexMatch('inbound_did', pattern);
}

export async function assertVoiceDidAvailable(supabase, inboundDid, settingsId = null) {
  if (!inboundDid) return;
  const did = normalizeVoiceDid(inboundDid);
  if (!did) throw new AiVoiceScopeError(400, 'Enter a valid inbound number.');
  const query = didQuery(supabase, did);
  const rows = await readScopeRows(settingsId ? query.neq('id', settingsId) : query);
  if (rows.length) throw new AiVoiceScopeError(409, 'This inbound number is already assigned.');
}

export async function readInboundVoiceContext(supabase, receiverNumber, { tenantId } = {}) {
  const did = normalizeVoiceDid(receiverNumber);
  if (!did) return null;
  const matches = await readScopeRows(didQuery(supabase, did));
  if (matches.length !== 1) return null;

  const row = matches[0];
  if (!row.tenant_id || (tenantId && row.tenant_id !== tenantId)) return null;
  const tenant = await resolveVoiceTenant(supabase, row.tenant_id);
  const branchCode = await validateVoiceBranch(supabase, tenant, row.branch_code);
  const settings = await readVoiceSettings(supabase, tenant.dbTenantId, branchCode, { fallbackToTenant: false });
  return settings?.id === row.id && normalizeVoiceDid(settings.inbound_did) === did
    ? { tenant, branchCode, settings }
    : null;
}
