import { createCipheriv, createDecipheriv, createECDH, createHash, createHmac, randomBytes } from 'node:crypto';
import { normalizeIndianPhoneNumber } from '@/app/api/plivo/phone-number';
import { getCallContactsPermissions, getSubItemPermissions } from '@/utils/permissionUtils';
import { expandCompanyAliases, formatBranchStandard } from '@/utils/branchAccess';
import { isFeatureEntitled } from '@/utils/saasEntitlements';
import { SWAN_COMPANIES } from '@/utils/telephonyConfig';
import {
  addStaffPartyLocations, billingRoutes, branchFilterLabels, matchesPartyPickerSearch, partyBusinessSlots, partyDialSlots,
  partyPersonSlots, partyPhoneSuffix, readAdminPartyDirectory,
} from './callContactAdminParties';

const DEFAULT_TENANT = '00000000-0000-0000-0000-000000000001';
const ID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const BRANCH_CODE = /^TNT\d+-B\d+$/i;
const ROOM = /^room_[A-Za-z0-9_]{1,64}$/;
const SOURCES = ['private', 'shared', 'party'];
const clean = value => typeof value === 'string' ? value.trim() : '';
const lower = value => clean(value).toLowerCase();
const text = (value, limit) => clean(value).slice(0, limit);
const array = value => Array.isArray(value) ? value : [];
const allBranches = value => ['', 'all', 'all branches', 'all companies'].includes(lower(value));
const allowProfile = row => row && row.is_approved !== false &&
  !['inactive', 'suspended', 'blocked', 'deleted', 'trash', 'terminated', 'resigned'].includes(lower(row.emp_status || row.status));
const roleColumns = 'user_id,tenant_id,company,role,module_access,is_approved,emp_status,status,emp_name,emp_id,emp_code,branch_code,branch_name,email,emp_official_mail_id';
const masked = number => number ? `••••••${number.slice(-4)}` : '';
const displayCode = value => ID.test(clean(value)) ? '' : text(value, 64);
const hash = value => createHash('sha256').update(value).digest('base64url');

export class CallContactsError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

const deny = (message = 'You do not have access to this contact.') => new CallContactsError(message, 403);
const unavailable = () => new CallContactsError('Contacts are unavailable right now. You can enter a number manually.', 503);
const mustId = (value, message = 'Invalid contact selection.') => {
  if (!ID.test(value || '')) throw new CallContactsError(message);
  return value;
};
const optionalId = value => value ? mustId(value) : null;

async function read(query) {
  const result = await query.abortSignal(AbortSignal.timeout(6000));
  if (result.error) throw unavailable();
  return result.data;
}

async function resolveTenant(db, role) {
  const hint = clean(role.tenant_id || role.module_access?._tenantId);
  const company = clean(role.company);
  const legacySwan = SWAN_COMPANIES.includes(lower(company)) ||
    (!company && [role.email, role.emp_official_mail_id].some(mail => lower(mail).endsWith('@newswangroup.com')));
  if ((hint === DEFAULT_TENANT && (!company || legacySwan)) || (!hint && legacySwan)) {
    return { id: DEFAULT_TENANT, code: 'TNT00002' };
  }
  let query = db.from('tenants').select('id,tenant_code');
  if (hint && hint !== DEFAULT_TENANT && (ID.test(hint) || /^TNT\d+$/i.test(hint))) {
    query = query.eq(ID.test(hint) ? 'id' : 'tenant_code', ID.test(hint) ? hint : hint.toUpperCase());
  } else if ((!hint || hint === DEFAULT_TENANT) && company) {
    query = query.eq('name', company);
  } else if (!hint && clean(role.email)) {
    query = query.eq('primary_contact_email', role.email);
  } else {
    throw deny('Your workspace could not be verified.');
  }
  const tenants = await read(query.limit(2));
  if (tenants.length !== 1) throw deny('Your workspace could not be verified.');
  return { id: tenants[0].id, code: tenants[0].tenant_code };
}

function branchTokens(branch) {
  return [...new Set([branch.branch_code, branch.branch_name, branch.custom_code]
    .flatMap(expandCompanyAliases).map(lower).filter(Boolean))];
}

function branchesFor(role, branches, admin) {
  const access = role.module_access || {};
  if (admin || access.assigned_branch_scope === 'ALL' ||
      array(access.assigned_branch_codes).some(code => lower(code) === 'all')) return branches;
  const direct = [
    role.branch_code, role.branch_name,
    ...array(access.assigned_branch_codes), ...array(access.assigned_branch_names), ...array(access.assigned_branches),
  ].filter(value => clean(value) && !allBranches(value));
  const tokens = new Set((direct.length ? direct : [role.company]).flatMap(expandCompanyAliases).map(lower));
  return branches.filter(branch => branchTokens(branch).some(token => tokens.has(token)));
}

function selectBranch(branches, raw) {
  if (allBranches(raw)) return null;
  const wanted = lower(raw).split(' — ')[0];
  const matches = branches.filter(branch => branchTokens(branch).includes(wanted));
  if (matches.length !== 1) throw deny('This branch is outside your Contacts access.');
  return matches[0];
}

export async function contactsContext(db, userId, { tenantId, branch } = {}) {
  mustId(userId, 'A signed-in user is required.');
  const role = await read(db.from('user_roles').select(roleColumns).eq('user_id', userId).maybeSingle());
  if (!allowProfile(role)) throw deny('Contacts are unavailable for this account.');
  const permissions = getCallContactsPermissions(role.module_access, role.role);
  if (!permissions.view) throw deny('Contacts permission is required.');
  const tenant = await resolveTenant(db, role);
  if (tenantId && ![tenant.id, tenant.code].includes(tenantId)) throw deny('This workspace is outside your Contacts access.');
  const [entitlements, rawBranches] = await Promise.all([
    read(db.from('tenant_entitlements').select('module_key,is_enabled').eq('tenant_id', tenant.id)
      .in('module_key', ['CALLING_STANDALONE', 'LEADS_WITH_CALLING'])),
    read(db.from('tenant_branches').select('branch_code,branch_name,custom_code,is_active').eq('tenant_id', tenant.id)
      .order('branch_code').limit(500)),
  ]);
  const entitlementMap = Object.fromEntries(entitlements.map(item => [item.module_key, item.is_enabled === true]));
  if (!isFeatureEntitled('call_contacts', entitlementMap, tenant.id)) throw deny('Contacts are not enabled for this workspace.');
  const branches = rawBranches.filter(row => BRANCH_CODE.test(row.branch_code || '') && clean(row.branch_name) && row.is_active !== false &&
    (!tenant.code || row.branch_code.toUpperCase().startsWith(`${tenant.code.toUpperCase()}-B`)));
  const permitted = branchesFor(role, branches, permissions.is_manager);
  const selected = selectBranch(permitted, branch);
  return { db, userId, tenant, role, permissions, admin: permissions.is_manager,
    branches, permitted, selected, visible: selected ? [selected] : permitted };
}

const pageSize = value => Math.min(1000, Math.max(1, Number.parseInt(value, 10) || 20));
const pageOffset = (value, limit) => Math.min(1000000, Math.max(0, (Number.parseInt(value, 10) || 1) - 1) * limit);
const branchLabel = (ctx, code) => code ? formatBranchStandard(ctx.branches.find(item => item.branch_code === code)) : '';

async function directoryRows(ctx, source, options = {}) {
  const limit = options.limit || 20;
  const args = {
    p_tenant: ctx.tenant.id, p_actor: ctx.userId, p_admin: ctx.admin,
    p_codes: ctx.visible.map(item => item.branch_code), p_unscoped: !ctx.selected,
    p_scope: source, p_group: options.groupId || null, p_contact: options.contactId || null,
    p_archived: options.archived === true, p_search: options.search || '',
    p_limit: limit, p_offset: options.offset || 0,
  };
  if (!options.filters) return read(ctx.db.rpc('call_contacts_read', args));
  const branches = ctx.visible.map(branch => [branch.branch_code, branch]);
  return readFilteredDirectory(ctx.db.rpc('call_contacts_read_filtered', {
    ...args, ...directoryFilterArgs(options.filters, branches),
  }));
}

async function staffPartyScope(ctx) {
  const members = await read(ctx.db.from('employees').select('id').eq('tenant_id', ctx.tenant.id)
    .eq('user_id', ctx.userId).limit(20));
  if (!members.length || !ctx.visible.length) return null;
  const aliases = new Set(ctx.visible.flatMap(branchTokens));
  // Passing an ambiguous branch name to the database would widen the branch filter.
  for (const locked of ctx.branches.filter(branch => !ctx.visible.includes(branch))) {
    for (const alias of branchTokens(locked)) aliases.delete(alias);
  }
  return { p_tenant: ctx.tenant.id, p_employees: members.map(item => item.id), p_branches: [...aliases] };
}

function staffPartyPage(ctx, scope, options) {
  return read(ctx.db.rpc('call_contact_party_list', {
    ...scope,
    p_party: options.contactId || null, p_search: options.search || '',
    p_limit: options.limit || 20, p_offset: options.offset || 0,
  }));
}

async function partyRows(ctx, options = {}) {
  const scope = await staffPartyScope(ctx);
  return scope ? staffPartyPage(ctx, scope, options) : { items: [], total: 0 };
}

async function staffDirectoryPickerRows(ctx, { limit, offset, search }) {
  const branches = partyDirectoryBranches(ctx);
  if (!branches.size) return { items: [], total: 0 };
  const size = 250;
  const first = await queryPartyDirectory(ctx, branches, { limit: search ? size : limit, offset: search ? 0 : offset, search: '' });
  const rows = [...first.items];
  if (search) {
    for (let start = size; start < first.total; start += size) {
      const next = await queryPartyDirectory(ctx, branches, { limit: size, offset: start, search: '' });
      if (!next.items.length) break;
      rows.push(...next.items);
    }
  }
  const eligible = rows
    .filter(row => branches.has(lower(row.branch)))
    .map(row => partyPickerRow(row, 'staffPartyCode'))
    .filter(row => row.staffPartyCode && row.mobile);
  if (!search) return { total: first.total, items: eligible };
  const matches = eligible.filter(row => matchesPartyPickerSearch(row, search));
  return { total: matches.length, items: matches.slice(offset, offset + limit) };
}

async function staffPartyPickerRows(ctx, { limit, offset, search }) {
  const scope = await staffPartyScope(ctx);
  try {
    if (scope) {
      if (!search) {
        const result = await staffPartyPage(ctx, scope, { limit, offset });
        if (result.total > 0) return { ...result, items: await addStaffPartyLocations(ctx, result.items) };
      } else {
        const size = 250;
        const first = await staffPartyPage(ctx, scope, { limit: size, offset: 0 });
        if (first.total > 0) {
          const rows = [...first.items];
          for (let start = size; start < first.total; start += size) {
            const next = await staffPartyPage(ctx, scope, { limit: size, offset: start });
            if (!next.items.length) break;
            rows.push(...next.items);
          }
          const matches = (await addStaffPartyLocations(ctx, rows)).filter(row => matchesPartyPickerSearch(row, search));
          return { total: matches.length, items: matches.slice(offset, offset + limit) };
        }
      }
    }
    return await staffDirectoryPickerRows(ctx, { limit, offset, search });
  } catch (error) {
    if (error instanceof CallContactsError) throw error;
    throw new CallContactsError('Assigned Parties could not be loaded. Please retry.', 503);
  }
}

function partyDirectoryBranches(ctx) {
  const aliases = new Map();
  for (const branch of ctx.branches) {
    for (const token of branchTokens(branch)) {
      aliases.set(token, aliases.has(token) ? null : branch);
    }
  }
  for (const [token, branch] of aliases) {
    if (!branch || !ctx.visible.includes(branch)) aliases.delete(token);
  }
  return aliases;
}

const partyPhoneColumns = [...partyBusinessSlots, 'cp1', 'cp2'];
const contactFilterColumns = new Set(['name', 'number', 'department', 'designation', 'group', 'branch']);
const partyFilterColumns = new Set(['code', 'name', ...partyPhoneColumns, 'cp1Name', 'cp2Name',
  'billingRoute', 'partyHub', 'state', 'district', 'marketCoverageAreas', 'branch', 'status']);
const filterConditions = new Set(['contains', 'start_with', 'equal', 'not_equal']);

function validateDirectoryFilters(source, input) {
  if (!['AND', 'OR'].includes(input?.match) || !input.rules ||
      typeof input.rules !== 'object' || Array.isArray(input.rules)) {
    throw new CallContactsError('Invalid Contact List filters.');
  }
  const columns = source === 'party' ? partyFilterColumns : contactFilterColumns;
  const rules = Object.entries(input.rules);
  if (!rules.length || rules.length > columns.size) throw new CallContactsError('Invalid Contact List filters.');
  for (const [key, rule] of rules) {
    const value = clean(rule?.value);
    if (!columns.has(key) || !filterConditions.has(rule?.condition) || !value || value.length > 120) {
      throw new CallContactsError('Invalid Contact List filter.');
    }
    if ((key === 'number' || partyPhoneColumns.includes(key)) && !/^\d{4}$/.test(value)) {
      throw new CallContactsError('Enter the last 4 digits for a number filter.');
    }
  }
  return { match: input.match, rules: Object.fromEntries(rules.map(([key, rule]) =>
    [key, { condition: rule.condition, value: clean(rule.value) }])) };
}

function directoryFilterArgs(filters, branches) {
  return {
    p_rules: filters?.rules || {}, p_match: filters?.match || 'AND',
    p_branch_values: filters?.rules.branch ? Object.fromEntries(Array.from(branches, ([key, branch]) =>
      [key, branchFilterLabels(branch)])) : {},
  };
}

const missingDirectoryRpc = error => ['PGRST202', '42883'].includes(error?.code);
const filterMigrationError = () => new CallContactsError('Column filters need the Contact List database update. Clear filters to view the list.', 503);

async function readFilteredDirectory(query) {
  const result = await query.abortSignal(AbortSignal.timeout(6000));
  if (missingDirectoryRpc(result.error)) throw filterMigrationError();
  if (result.error) throw new CallContactsError('Filtered contacts could not be loaded. Please retry.', 503);
  return result.data;
}

function partyPhoneLabel(value) {
  return masked(partyPhoneSuffix(value));
}

function partyPersonNumbers(phones, person) {
  return partyPersonSlots(person).flatMap(([slot, key]) => {
    const label = partyPhoneLabel(phones[key]);
    return label ? [{ slot, key, label }] : [];
  });
}

async function queryPartyDirectory(ctx, branches, { limit, offset, search, filters }) {
  if (!branches.size) return { items: [], total: 0 };
  const args = {
    p_tenant: ctx.tenant.id, p_viewer: ctx.userId, p_admin: ctx.admin,
    p_branches: [...branches.keys()], p_search: search, p_limit: limit, p_offset: offset,
  };
  let result = await ctx.db.rpc('call_contact_party_directory_filtered', {
    ...args, ...directoryFilterArgs(filters, branches),
  }).abortSignal(AbortSignal.timeout(6000));
  if (missingDirectoryRpc(result.error)) {
    if (filters) throw filterMigrationError();
    result = await ctx.db.rpc('call_contact_party_directory_details', args).abortSignal(AbortSignal.timeout(6000));
  }
  if (missingDirectoryRpc(result.error)) {
    throw new CallContactsError('Assigned Parties needs the new Contact List database update.', 503);
  }
  if (result.error) throw new CallContactsError('Assigned Parties could not be loaded. Please retry.', 503);
  return result.data;
}

async function adminPartyDirectory(ctx, branches, options) {
  try {
    return await readAdminPartyDirectory(ctx, branches, options);
  } catch {
    throw new CallContactsError('Assigned Parties could not be loaded. Please retry.', 503);
  }
}

async function partyForCode(ctx, contactId, code) {
  const partyCode = displayCode(code);
  if (!partyCode) throw new CallContactsError('This party has no valid code.');
  const branches = partyDirectoryBranches(ctx);
  const options = { limit: 2, offset: 0, search: '' };
  const { items } = ctx.admin ? await adminPartyDirectory(ctx, branches, { ...options, contactId, picker: true })
    : await queryPartyDirectory(ctx, branches, {
      ...options, filters: { match: 'AND', rules: { code: { condition: 'equal', value: partyCode } } },
    });
  const row = items.find(item => item.id === contactId && lower(item.code) === lower(partyCode) && branches.has(lower(item.branch)));
  if (!row) throw deny('This party is no longer available.');
  return row;
}

function partyPickerRow(row, claimField = 'adminPartyCode') {
  const [mobile, alternate] = new Set(partyDialSlots
    .map(slot => normalizeIndianPhoneNumber(row.phones?.[slot])).filter(Boolean));
  return { id: row.id, name: row.name, code: row.code, branch: row.branch, mobile, alternate, state: row.state, district: row.district,
    [claimField]: displayCode(row.code) };
}

async function adminPartyPickerRows(ctx, options) {
  const branches = partyDirectoryBranches(ctx);
  const result = await adminPartyDirectory(ctx, branches, { ...options, picker: true });
  return { total: result.total, items: result.items
    .filter(row => branches.has(lower(row.branch)))
    .map(row => partyPickerRow(row, 'adminPartyCode'))
    .filter(row => row.adminPartyCode && row.mobile) };
}

async function partyDirectory(ctx, options) {
  const branches = partyDirectoryBranches(ctx);
  const result = ctx.admin ? await adminPartyDirectory(ctx, branches, options) : await queryPartyDirectory(ctx, branches, options);
  return {
    total: result.total,
    items: result.items.flatMap(row => {
      const branch = branches.get(lower(row.branch));
      if (!branch) return [];
      const phones = row.phones || {};
      const billingRoute = displayCode(row.billing_route);
      const rawAreas = typeof row.market_coverage_areas === 'string'
        ? row.market_coverage_areas.split(',') : array(row.market_coverage_areas);
      return [{
        id: row.id, name: row.name, code: displayCode(row.code), branchLabel: formatBranchStandard(branch), status: 'Active',
        businessNumbers: Object.fromEntries(partyBusinessSlots.map(key => [key, partyPhoneLabel(phones[key])])),
        cp1Name: text(row.cp1_name, 120), cp2Name: text(row.cp2_name, 120),
        cp1Numbers: partyPersonNumbers(phones, 1), cp2Numbers: partyPersonNumbers(phones, 2),
        dialableSlots: partyDialSlots.filter(slot => normalizeIndianPhoneNumber(phones[slot])),
        billingRoute: Object.hasOwn(billingRoutes, billingRoute) ? billingRoutes[billingRoute] : billingRoute,
        partyHub: ID.test(clean(row.party_hub)) ? '' : text(row.party_hub, 120),
        state: displayCode(row.state), district: displayCode(row.district),
        marketCoverageAreas: [...new Set(rawAreas.map(value => ID.test(clean(value)) ? '' : text(value, 120)).filter(Boolean))],
      }];
    }),
  };
}

async function groupFor(ctx, groupId, source, { manage = false } = {}) {
  mustId(groupId, 'Select a group.');
  const { groups } = await directoryRows(ctx, source, { groupId, limit: 1 });
  const group = groups.find(row => row.id === groupId && !row.archived_at);
  if (!group || (manage && !(group.can_manage || group.can_edit_owned))) throw deny();
  return group;
}

async function contactFor(ctx, source, { contactId, groupId, archived = false }) {
  mustId(contactId);
  if (source === 'shared') mustId(groupId, 'Select a shared group.');
  const options = { contactId, groupId, archived, limit: 1 };
  const result = source === 'party' ? await partyRows(ctx, options) : await directoryRows(ctx, source, options);
  if (!result.items[0]) throw deny('This contact is no longer available.');
  return result.items[0];
}

async function requireOwnedRoom(ctx, room) {
  if (!ROOM.test(room || '')) throw new CallContactsError('Open Add Call from an active call.');
  const [agent, session] = await Promise.all([
    read(ctx.db.from('call_agents').select('id,is_active').eq('user_id', ctx.userId).maybeSingle()),
    read(ctx.db.from('call_sessions').select('agent_id,status,customer_number').eq('room_name', room).maybeSingle()),
  ]);
  if (!agent || agent.is_active !== true || session?.agent_id !== agent.id || session.status !== 'connected') {
    throw deny('This call is no longer available.');
  }
  return session;
}

function secretKey(purpose) {
  const secret = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!secret || secret.length < 32) throw unavailable();
  return createHmac('sha256', secret).update(`crm-call-contacts:${purpose}:v1`).digest();
}

function queueAgreement() {
  const agreement = createECDH('prime256v1');
  for (let slot = 0; slot < 8; slot++) {
    try {
      agreement.setPrivateKey(secretKey(`offline:${slot}`));
      return agreement;
    } catch { /* Try another derived scalar if it falls outside the curve order. */ }
  }
  throw unavailable();
}

function decryptPacket(secret, iv, ciphertext, associatedData) {
  const decipher = createDecipheriv('aes-256-gcm', secret, iv);
  decipher.setAAD(Buffer.from(associatedData));
  decipher.setAuthTag(ciphertext.subarray(-16));
  return JSON.parse(Buffer.concat([decipher.update(ciphertext.subarray(0, -16)), decipher.final()]).toString('utf8'));
}

export function openContactDraft(ctx, packet) {
  try {
    const publicKey = Buffer.from(clean(packet?.key), 'base64url');
    const iv = Buffer.from(clean(packet?.iv), 'base64url');
    const cipher = Buffer.from(text(packet?.ciphertext, 24000), 'base64url');
    if (publicKey.length !== 65 || iv.length !== 12 || cipher.length < 17 || cipher.length > 16000) throw new Error();
    return decryptPacket(queueAgreement().computeSecret(publicKey), iv, cipher, `contacts-draft-v1:${ctx.userId}:${ctx.tenant.id}`);
  } catch {
    throw new CallContactsError('The saved draft could not be opened for this workspace.', 409);
  }
}

function sealContactReference(payload, purpose, version) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', secretKey(purpose), iv);
  cipher.setAAD(Buffer.from(version));
  return Buffer.concat([iv, cipher.update(JSON.stringify(payload)), cipher.final(), cipher.getAuthTag()]).toString('base64url');
}

function dialRef(ctx, room, source, row, slot, phone) {
  return sealContactReference({ user: ctx.userId, tenant: ctx.tenant.id, room, source, id: row.id, group: row.group_id || null,
    ...(source === 'party' && row.adminPartyCode && { adminPartyCode: row.adminPartyCode }),
    ...(source === 'party' && row.staffPartyCode && { staffPartyCode: row.staffPartyCode }),
    branch: ctx.selected?.branch_code || null, slot, numberHash: hash(phone), expires: Date.now() + 120000 }, 'dial', 'contacts-dial-v1');
}

async function outboundContact(ctx, source, { id, group, slot, code }) {
  const allowedSlots = source === 'party' ? partyDialSlots : ['mobile', 'alternate'];
  if (!SOURCES.includes(source) || !allowedSlots.includes(slot)) throw new CallContactsError('Invalid saved phone selection.');
  const contactId = mustId(id);
  if (source !== 'party') {
    const row = await contactFor(ctx, source, { contactId, groupId: source === 'shared' ? group : null });
    return { number: normalizeIndianPhoneNumber(row[slot]), name: text(row.name, 120) };
  }
  const row = await partyForCode(ctx, contactId, code);
  return { number: normalizeIndianPhoneNumber(row.phones?.[slot]), name: text(row.name, 120) };
}

export async function prepareOutboundContact(ctx, source, selection) {
  const agent = await read(ctx.db.from('call_agents').select('id,is_active').eq('user_id', ctx.userId).maybeSingle());
  if (!agent || agent.is_active !== true) throw deny('An active calling agent profile is required.');
  const { id, group, slot, code } = selection || {};
  const { number, name } = await outboundContact(ctx, source, { id, group, slot, code });
  if (!number) throw new CallContactsError('This saved number cannot be dialed.');
  const roomName = `room_${randomBytes(12).toString('hex')}`;
  const ref = sealContactReference({
    user: ctx.userId, tenant: ctx.tenant.id, room: roomName, source, id, group: source === 'shared' ? group : null,
    code: source === 'party' ? code : null, branch: ctx.selected?.branch_code || null,
    slot, numberHash: hash(number), expires: Date.now() + 120000,
  }, 'outbound', 'contacts-outbound-v1');
  return { roomName, contactRef: ref, display: masked(number), name };
}

export async function resolveOutboundContact(db, userId, room, reference) {
  let claims;
  try {
    if (!ROOM.test(room) || typeof reference !== 'string' || reference.length > 1024) throw new Error();
    const packet = Buffer.from(reference, 'base64url');
    claims = decryptPacket(secretKey('outbound'), packet.subarray(0, 12), packet.subarray(12), 'contacts-outbound-v1');
    if (claims.user !== userId || claims.room !== room || claims.expires < Date.now()) throw new Error();
  } catch {
    throw deny('Saved number selection expired. Select the contact again.');
  }
  const ctx = await contactsContext(db, userId, { tenantId: claims.tenant, branch: claims.branch });
  const { number } = await outboundContact(ctx, claims.source, claims);
  if (!number || hash(number) !== claims.numberHash) throw deny('Saved number changed. Select the contact again.');
  return number;
}

export async function resolveContactDial(db, userId, room, reference) {
  let claims;
  try {
    if (!ROOM.test(room) || typeof reference !== 'string' || reference.length > 1024) throw new Error();
    const packet = Buffer.from(reference, 'base64url');
    claims = decryptPacket(secretKey('dial'), packet.subarray(0, 12), packet.subarray(12), 'contacts-dial-v1');
    if (claims.user !== userId || claims.room !== room || claims.expires < Date.now() ||
        !SOURCES.includes(claims.source) || !['mobile', 'alternate'].includes(claims.slot)) throw new Error();
  } catch {
    throw deny('Contact selection expired. Please select it again.');
  }
  const ctx = await contactsContext(db, userId, { tenantId: claims.tenant, branch: claims.branch });
  const session = await requireOwnedRoom(ctx, room);
  if (claims.adminPartyCode && (claims.source !== 'party' || !ctx.admin)) throw deny();
  if (claims.staffPartyCode && claims.source !== 'party') throw deny();
  const partyClaim = claims.adminPartyCode || claims.staffPartyCode;
  const row = partyClaim
    ? partyPickerRow(await partyForCode(ctx, claims.id, partyClaim), claims.adminPartyCode ? 'adminPartyCode' : 'staffPartyCode')
    : await contactFor(ctx, claims.source, { contactId: claims.id, groupId: claims.group });
  const phone = normalizeIndianPhoneNumber(row[claims.slot]);
  if (!phone || hash(phone) !== claims.numberHash) throw deny('Contact details changed. Please select it again.');
  if (phone === normalizeIndianPhoneNumber(session.customer_number)) throw new CallContactsError('This number is already in the call.', 409);
  return { phone, name: text(row.name, 120), display: masked(phone) };
}

function cleanGroup(ctx, group) {
  return { id: group.id, name: group.name, branchCode: group.branch_code || '',
    branchLabel: branchLabel(ctx, group.branch_code), revision: group.revision, audience: group.audience,
    archived: Boolean(group.archived_at), canManage: Boolean(group.can_manage || group.can_edit_owned) };
}

function listRow(ctx, row, source, room) {
  const branch = source === 'party'
    ? ctx.visible.find(item => branchTokens(item).includes(lower(row.branch)))?.branch_code
    : row.branch_code;
  const numbers = ['mobile', 'alternate'].flatMap(slot => {
    const phone = normalizeIndianPhoneNumber(row[slot]);
    if (!phone || (slot === 'alternate' && phone === normalizeIndianPhoneNumber(row.mobile))) return [];
    return [{ slot, label: masked(phone), ...(room ? { ref: dialRef(ctx, room, source, row, slot, phone) } : {}) }];
  });
  return { id: row.id, name: row.name, code: source === 'party' ? displayCode(row.code) : '',
    ...(source === 'party' && room && { state: displayCode(row.state), district: displayCode(row.district) }),
    branchCode: branch || '', branchLabel: branchLabel(ctx, branch),
    department: row.details?.department || '', designation: row.details?.designation || '',
    groups: row.groups || [], groupId: row.group_id || null, groupName: row.group_name || '',
    archived: Boolean(row.archived_at), revision: row.revision, canManage: Boolean(row.can_manage),
    numbers };
}

async function definitions(ctx, groupId) {
  let query = ctx.db.from('call_contact_field_definitions').select('id,label,field_type,choices').eq('tenant_id', ctx.tenant.id);
  query = groupId ? query.eq('group_id', groupId) : query.is('group_id', null).eq('owner_user_id', ctx.userId);
  return read(query.order('label').limit(24));
}

async function isGroupWorkspaceUser(ctx, row) {
  const tenantId = clean(row.tenant_id);
  if (ID.test(tenantId) && tenantId !== DEFAULT_TENANT) return lower(tenantId) === lower(ctx.tenant.id);
  try {
    return (await resolveTenant(ctx.db, row)).id === ctx.tenant.id;
  } catch (error) {
    if (error instanceof CallContactsError && error.status === 403) return false;
    throw error;
  }
}

const allowGroupEmployee = row => allowProfile(row) && lower(row.role) !== 'customer' &&
  !['draft', 'hold'].includes(lower(row.emp_status || row.status));

const canGrantContactsView = ctx => ctx.admin &&
  getSubItemPermissions(ctx.role.module_access, ctx.role.role, 'user_management_new', 'user_manage', 'web').edit;

function groupAccessEligibility(ctx, row, group) {
  if (!allowGroupEmployee(row)) return { blockedReason: 'This employee must be active and approved.' };
  const permissions = getCallContactsPermissions(row.module_access, row.role);
  if (group.branch_code && !branchesFor(row, ctx.branches, permissions.is_manager).some(item => item.branch_code === group.branch_code)) {
    return { blockedReason: `Branch access required: ${branchLabel(ctx, group.branch_code) || group.branch_code}.` };
  }
  if (permissions.view) return { blockedReason: '' };
  const entry = row.module_access?.call_contacts || {};
  if (entry.add === true || entry.edit === true || entry.delete === true) {
    return { blockedReason: 'Review this employee’s Contact List permissions in User Manage before enabling View.' };
  }
  return { blockedReason: 'Contact List → View permission is required.', canEnableView: canGrantContactsView(ctx) };
}

function groupAccessPerson(row) {
  const rawCode = clean(row.emp_code || row.emp_id);
  const storedName = text(row.emp_name, 120);
  const suffix = rawCode && [' - ', ' – ', ' — '].map(separator => separator + rawCode)
    .find(ending => lower(storedName).endsWith(lower(ending)));
  const name = suffix ? storedName.slice(0, -suffix.length) : storedName;
  return { id: row.user_id, name: name || 'Workspace user', code: displayCode(rawCode) };
}

async function groupEmployee(ctx, userId) {
  const row = await read(ctx.db.from('user_roles').select(roleColumns).eq('user_id', mustId(userId)).maybeSingle());
  if (!row || !(await isGroupWorkspaceUser(ctx, row))) throw deny('Select an employee from this workspace.');
  return row;
}

async function memberProfile(ctx, userId, group) {
  const row = await groupEmployee(ctx, userId);
  const { blockedReason } = groupAccessEligibility(ctx, row, group);
  if (blockedReason) throw deny(blockedReason);
  return groupAccessPerson(row);
}

async function checkContactsViewSeat(ctx, employee) {
  const { isMasterHqExemptForSeats, userHasModuleProcessAccess } = await import('@/lib/saasSeatLimits');
  if (isMasterHqExemptForSeats(ctx.tenant.id)) return;
  const { isSaasUserActive, userBelongsToSaasTenant } = await import('@/lib/saasAccess');
  const [entitlements, subscription, tenants] = await Promise.all([
    read(ctx.db.from('tenant_entitlements').select('module_key,config_json').eq('tenant_id', ctx.tenant.id)
      .eq('is_enabled', true).in('module_key', ['LEADS_WITH_CALLING', 'CALLING_STANDALONE'])),
    read(ctx.db.from('tenant_subscriptions').select('user_seat_limit').eq('tenant_id', ctx.tenant.id)
      .order('created_at', { ascending: false }).limit(1).maybeSingle()),
    read(ctx.db.from('tenants').select('id,tenant_code,name')),
  ]);
  const process = entitlements.find(item => item.module_key === 'LEADS_WITH_CALLING') || entitlements[0];
  const processCode = process?.module_key || 'CALLING_STANDALONE';
  if (userHasModuleProcessAccess(employee, processCode).hasAccess) return;
  const licensedSeats = Number(process?.config_json?.licensed_seats);
  const limit = licensedSeats > 0 ? licensedSeats : Number(subscription?.user_seat_limit) ||
    (ctx.tenant.id === DEFAULT_TENANT ? 200 : 5);
  const tenant = tenants.find(item => item.id === ctx.tenant.id);
  if (!tenant) throw unavailable();
  let used = 0;
  const batchSize = 500;
  for (let offset = 0; ; offset += batchSize) {
    const users = await read(ctx.db.from('user_roles').select(roleColumns)
      .or(`tenant_id.eq.${ctx.tenant.id},tenant_id.is.null`).order('user_id').range(offset, offset + batchSize - 1));
    used += users.filter(row => row.user_id !== employee.user_id && isSaasUserActive(row) &&
      (userBelongsToSaasTenant(row, tenant, tenants) ||
        (!row.tenant_id && [ctx.tenant.id, ctx.tenant.code].includes(row.module_access?._tenantId))) &&
      (getCallContactsPermissions(row.module_access, row.role).view || userHasModuleProcessAccess(row, processCode).hasAccess)).length;
    if (used >= limit) throw new CallContactsError(`Calling seats are full (${used}/${limit}). Enable another seat before granting Contact List View.`, 409);
    if (users.length < batchSize) return;
  }
}

async function enableContactsView(ctx, group, data, requestId) {
  if (!canGrantContactsView(ctx) || data.confirmed !== true) throw deny('An authorized admin must confirm the View change.');
  const employee = await groupEmployee(ctx, data.userId);
  const { blockedReason, canEnableView } = groupAccessEligibility(ctx, employee, group);
  if (!blockedReason) return { id: employee.user_id, changed: false };
  if (!canEnableView) throw deny(blockedReason);
  if (employee.is_approved !== true) throw deny('Approve this employee in User Manage before enabling Contact List View.');
  const access = employee.module_access || {};
  const moduleAccess = { ...access, call_contacts: { ...access.call_contacts, view: true } };
  if (!getCallContactsPermissions(moduleAccess, employee.role, 'web').view) {
    throw deny('This employee’s platform restrictions must be reviewed in User Manage.');
  }
  await checkContactsViewSeat(ctx, employee);
  let update = ctx.db.from('user_roles').update({ module_access: moduleAccess }).eq('user_id', employee.user_id);
  update = employee.module_access == null ? update.is('module_access', null)
    : update.filter('module_access', 'eq', JSON.stringify(employee.module_access));
  for (const field of ['tenant_id', 'role', 'is_approved', 'emp_status', 'status', 'company', 'branch_code', 'branch_name', 'email', 'emp_official_mail_id']) {
    update = employee[field] == null ? update.is(field, null) : update.eq(field, employee[field]);
  }
  const saved = await read(update.select('user_id').maybeSingle());
  if (!saved) throw new CallContactsError('Employee permissions changed. Search again and retry.', 409);
  const audit = await ctx.db.from('call_contact_audit').upsert({
    tenant_id: ctx.tenant.id, actor_user_id: ctx.userId, actor_label: text(ctx.role.emp_name, 120) || 'Workspace user',
    request_id: requestId, scope: 'shared', group_id: group.id, action: 'enable_contacts_view',
    entity_id: employee.user_id, entity_label: groupAccessPerson(employee).name,
  }, { onConflict: 'tenant_id,actor_user_id,request_id', ignoreDuplicates: true }).abortSignal(AbortSignal.timeout(6000));
  return { id: employee.user_id, changed: true, ...(audit.error && { warning: 'Contact List View was enabled. Change History could not be updated.' }) };
}

const latestEvent = async (ctx, source, after = null) => {
  let query = ctx.db.from('call_contact_audit').select('event_id').eq('tenant_id', ctx.tenant.id).eq('scope', source);
  if (source === 'private') query = query.eq('actor_user_id', ctx.userId);
  if (after !== null) query = query.gt('event_id', after);
  const result = await read(query.order('event_id', { ascending: false }).limit(1));
  return String(result[0]?.event_id || after || '0');
};

export async function readContactDirectory(ctx, params, filterInput) {
  const mode = params.get('mode') || 'list';
  const source = params.get('source') || 'private';
  if (!SOURCES.includes(source)) throw deny('This contact source is no longer available.');
  const groupId = optionalId(params.get('group'));
  const search = text(params.get('q'), 80);
  const limit = pageSize(params.get('limit'));
  const offset = pageOffset(params.get('page'), limit);
  if (mode === 'delta') {
    const since = params.get('after') || '0';
    if (source === 'party' || !/^\d{1,18}$/.test(since)) throw new CallContactsError('Invalid update cursor.');
    const event = await latestEvent(ctx, source, since);
    return { changed: event !== since, cursor: event };
  }
  if (mode === 'history') {
    if (!ctx.admin) throw deny('Only workspace admins can view shared change history.');
    let query = ctx.db.from('call_contact_audit').select('event_id,actor_label,action,entity_label,created_at,group_id', { count: 'exact' })
      .eq('tenant_id', ctx.tenant.id).eq('scope', 'shared');
    if (groupId) {
      await groupFor(ctx, groupId, 'shared', { manage: true });
      query = query.eq('group_id', groupId);
    } else if (ctx.selected) {
      const { groups } = await directoryRows(ctx, 'shared', { limit: 1 });
      if (!groups.length) return { items: [], total: 0 };
      query = query.in('group_id', groups.map(group => group.id));
    }
    const result = await query.order('event_id', { ascending: false }).range(offset, offset + limit - 1).abortSignal(AbortSignal.timeout(6000));
    if (result.error) throw unavailable();
    return { items: result.data, total: result.count };
  }
  if (mode === 'reveal-number') {
    if (source !== 'private') throw deny();
    const slot = params.get('slot');
    if (slot !== 'mobile' && slot !== 'alternate') throw new CallContactsError('Invalid saved phone selection.');
    const row = await contactFor(ctx, 'private', {
      contactId: params.get('id'), groupId, archived: params.get('archived') === '1',
    });
    const number = normalizeIndianPhoneNumber(row[slot]);
    if (!number) throw new CallContactsError('This saved number is no longer available.', 404);
    return { number };
  }
  if (mode === 'detail') {
    if (source === 'party') throw deny();
    const row = await contactFor(ctx, source, { contactId: params.get('id'), groupId, archived: params.get('archived') === '1' });
    if (source === 'shared' && !row.can_manage) throw deny();
    const { customValues, ...details } = row.details || {};
    return { contact: { ...listRow(ctx, row, source), ...details, customValues: source === 'private' ? customValues : row.custom_values },
      fields: await definitions(ctx, source === 'shared' ? groupId : null) };
  }
  if (mode === 'fields') {
    if (source === 'party') throw deny();
    if (source === 'shared') await groupFor(ctx, groupId, source, { manage: true });
    return { fields: await definitions(ctx, source === 'shared' ? groupId : null) };
  }
  if (mode === 'members' || mode === 'people') {
    if (!ctx.admin || source !== 'shared') throw deny();
    const group = await groupFor(ctx, groupId, source, { manage: true });
    if (mode === 'members') {
      const links = await read(ctx.db.from('call_contact_group_access').select('user_id,can_manage').eq('tenant_id', ctx.tenant.id).eq('group_id', groupId).limit(200));
      const profiles = links.length ? await read(ctx.db.from('user_roles').select(roleColumns)
        .in('user_id', links.map(item => item.user_id))) : [];
      return { members: await Promise.all(links.map(async link => {
        const profile = profiles.find(item => item.user_id === link.user_id);
        if (!profile || !(await isGroupWorkspaceUser(ctx, profile))) {
          return { id: link.user_id, manage: link.can_manage, name: 'Scoped user', code: '',
            blockedReason: 'This employee is unavailable in this workspace.' };
        }
        return { ...groupAccessPerson(profile), manage: link.can_manage, ...groupAccessEligibility(ctx, profile, group) };
      })) };
    }
    const term = search.replace(/[^\p{L}\p{N}\s-]/gu, '').trim();
    if (search && !term) return { people: [] };
    const matches = query => read((term ? query.or(`emp_name.ilike.*${term}*,emp_id.ilike.*${term}*,emp_code.ilike.*${term}*`) : query)
      .order('emp_name').order('user_id').limit(60));
    const [scoped, legacy] = await Promise.all([
      matches(ctx.db.from('user_roles').select(roleColumns).eq('tenant_id', ctx.tenant.id)),
      matches(ctx.db.from('user_roles').select(roleColumns).is('tenant_id', null)),
    ]);
    const candidates = await Promise.all([...scoped, ...legacy].filter(allowGroupEmployee).map(async row => {
      if (!(await isGroupWorkspaceUser(ctx, row))) return null;
      return { ...groupAccessPerson(row), ...groupAccessEligibility(ctx, row, group) };
    }));
    const rank = person => person.canEnableView ? 1 : person.blockedReason ? 2 : 0;
    const people = candidates.filter(Boolean).sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name, 'en-IN'));
    return { people: people.slice(0, 20) };
  }
  if (!['list', 'picker', 'filter'].includes(mode)) throw new CallContactsError('Invalid Contacts view.');
  const room = mode === 'picker' ? params.get('room') : null;
  if (mode === 'picker') await requireOwnedRoom(ctx, room);
  const filters = mode === 'filter' ? validateDirectoryFilters(source, filterInput) : null;
  const options = { limit: room ? Math.min(20, limit) : limit, offset, search, groupId, archived: !room && params.get('archived') === '1', filters };
  const cursor = !room && source !== 'party' ? await latestEvent(ctx, source) : null;
  const partyPage = mode !== 'picker' && source === 'party';
  let result;
  if (partyPage) result = await partyDirectory(ctx, options);
  else if (source === 'party') result = ctx.admin ? await adminPartyPickerRows(ctx, options) : await staffPartyPickerRows(ctx, options);
  else result = await directoryRows(ctx, source, options);
  return {
    items: partyPage ? result.items : result.items.map(row => listRow(ctx, row, source, room)),
    total: result.total,
    groups: array(result.groups).map(group => cleanGroup(ctx, group)),
    ...(!room && { cursor, permissions: ctx.permissions, tenantId: ctx.tenant.id,
      selectedBranchCode: ctx.selected?.branch_code || '',
      branches: ctx.permitted.map(branch => ({
        branch_code: branch.branch_code, branch_name: branch.branch_name,
        ...(branch.custom_code ? { custom_code: branch.custom_code } : {}),
      })), queueKey: queueAgreement().getPublicKey().toString('base64url') }),
  };
}

function required(value, limit, label) {
  const result = text(value, limit);
  if (!result) throw new CallContactsError(`${label} is required.`);
  return result;
}

function email(value, label) {
  const result = text(value, 254);
  if (result && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(result)) throw new CallContactsError(`Enter a valid ${label}.`);
  return result;
}

function initialDetails(data) {
  return { personalEmail: email(data.personalEmail, 'personal email'), officialEmail: email(data.officialEmail, 'official email'),
    department: text(data.department, 80), designation: text(data.designation, 80),
    locations: [...new Set(array(data.locations).slice(0, 15).map(value => text(value, 60)).filter(Boolean))],
    note: text(data.note, 600) };
}

function validatedValues(input, fields) {
  const values = {};
  for (const field of fields) {
    const value = text(input?.[field.id], 220);
    if (!value) continue;
    if ((field.field_type === 'number' && !/^-?\d+(\.\d+)?$/.test(value)) ||
        (field.field_type === 'date' && !/^\d{4}-\d\d-\d\d$/.test(value)) ||
        (field.field_type === 'dropdown' && !array(field.choices).includes(value))) {
      throw new CallContactsError(`Enter a valid value for ${field.label}.`);
    }
    values[field.id] = value;
  }
  return values;
}

async function accessibleDuplicate(ctx, source, args) {
  const phones = [args.mobile, args.alternate].filter(Boolean);
  if (!phones.length) return null;
  const match = phones.flatMap(phone => [`mobile.eq.${phone}`, `alternate.eq.${phone}`]).join(',');
  let query = ctx.db.from('call_contacts').select(source === 'shared' ? 'id,call_contact_group_links!inner(group_id)' : 'id')
    .eq('tenant_id', ctx.tenant.id).eq('scope', source).is('archived_at', null).or(match);
  if (args.id) query = query.neq('id', args.id);
  query = source === 'private' ? query.eq('owner_user_id', ctx.userId)
    : query.eq('call_contact_group_links.tenant_id', ctx.tenant.id).eq('call_contact_group_links.group_id', args.groupId);
  const rows = await read(query.limit(4));
  for (const row of rows) {
    try {
      return listRow(ctx, await contactFor(ctx, source, { contactId: row.id, groupId: args.groupId }), source);
    } catch (error) { if (error.status !== 403) throw error; }
  }
  return null;
}

export async function writeContactDirectory(ctx, body) {
  const sealed = Boolean(body?.sealed);
  if (sealed) body = openContactDraft(ctx, body.sealed);
  const { action } = body || {};
  const data = body?.data || {};
  const requestId = mustId(body?.requestId, 'A request ID is required.');
  const source = data.scope;
  if (!['private', 'shared'].includes(source)) throw deny();
  if (action === 'enable_contacts_view' && (sealed || source !== 'shared' || !canGrantContactsView(ctx))) {
    throw deny('An authorized admin must enable Contact List View online.');
  }
  const replay = await read(ctx.db.from('call_contact_audit').select('entity_id')
    .eq('tenant_id', ctx.tenant.id).eq('actor_user_id', ctx.userId).eq('request_id', requestId).maybeSingle());
  if (replay) return { id: replay.entity_id, changed: true };
  const args = { scope: source, groupId: optionalId(data.groupId), id: optionalId(data.id),
    revision: Number.isInteger(data.revision) && data.revision > 0 ? data.revision : null };

  const adminOnly = ['set_access', 'revoke_access', 'link_contact'].includes(action) ||
    (source === 'shared' && (['create_field', 'archive_group', 'restore_group', 'archive_contact', 'restore_contact'].includes(action) ||
      (action === 'save_group' && !args.groupId)));
  if (adminOnly && !ctx.admin) throw deny('Only the workspace admin can change this setting.');
  if (source === 'private') {
    const flag = ['archive_contact', 'restore_contact', 'archive_group', 'restore_group'].includes(action) ? 'delete'
      : (action === 'create_field' || (action === 'save_group' && !args.groupId) || (action === 'save_contact' && !args.id)) ? 'add' : 'edit';
    if (!ctx.permissions[flag]) throw deny('You do not have permission to make this Contacts change.');
  }
  const needsGroup = source === 'shared' && !(action === 'save_group' && !args.groupId);
  if (needsGroup && !args.groupId) throw new CallContactsError('Select a shared group.');
  // The SQL transaction repeats manager membership and record-scope checks while applying the write.
  const group = source === 'shared' && args.groupId && action !== 'restore_group'
    ? await groupFor(ctx, args.groupId, source, { manage: true }) : null;
  if (action === 'enable_contacts_view') return enableContactsView(ctx, group, data, requestId);
  if (action === 'save_contact') {
    const prior = args.id ? await contactFor(ctx, source, { contactId: args.id, groupId: source === 'shared' ? args.groupId : null }) : null;
    if (prior && prior.revision !== args.revision) throw new CallContactsError('Contact changed. Refresh and try again.', 409);
    args.name = required(data.name, 120, 'Contact Name');
    args.mobile = clean(data.mobile) ? normalizeIndianPhoneNumber(data.mobile) : prior?.mobile;
    args.alternate = data.clearAlternate === true ? null
      : clean(data.alternate) ? normalizeIndianPhoneNumber(data.alternate) : prior?.alternate || null;
    if (!args.mobile || (data.clearAlternate !== true && clean(data.alternate) && !args.alternate) || args.alternate === args.mobile) {
      throw new CallContactsError('Enter valid and different mobile numbers.');
    }
    args.branch = source === 'private' ? selectBranch(ctx.visible, data.branch)?.branch_code || null : group.branch_code;
    args.groupIds = [...new Set(array(data.groupIds).slice(0, 20).map(value => mustId(value)))];
    args.details = initialDetails(data);
    const values = validatedValues(data.customValues, await definitions(ctx, source === 'shared' ? args.groupId : null));
    if (source === 'private') args.details.customValues = values;
    else args.values = values;
  } else if (action === 'save_group') {
    args.name = required(data.name, 100, 'Group Name');
    if (!args.groupId) args.branch = selectBranch(ctx.visible, data.branch)?.branch_code || null;
    if (source === 'shared' && ctx.admin) {
      args.audience = data.audience === 'branch' ? 'branch' : 'members';
      if (args.audience === 'branch' && !(group?.branch_code || args.branch)) throw new CallContactsError('Select a branch for branch-wide sharing.');
    }
  } else if (action === 'set_access' || action === 'revoke_access') {
    const target = action === 'set_access' ? await memberProfile(ctx, data.userId, group) : { id: mustId(data.userId), name: 'Group member' };
    args.userId = target.id;
    args.userLabel = target.name;
    args.manage = data.manage === true;
  } else if (action === 'create_field') {
    args.label = required(data.label, 60, 'Field name');
    args.fieldType = data.fieldType;
    if (!['text', 'number', 'date', 'dropdown'].includes(args.fieldType)) throw new CallContactsError('Choose a field type.');
    args.choices = args.fieldType === 'dropdown'
      ? [...new Set(array(data.choices).slice(0, 30).map(value => text(value, 70)).filter(Boolean))] : [];
    if (args.fieldType === 'dropdown' && !args.choices.length) throw new CallContactsError('Add at least one dropdown option.');
  } else if (!['archive_contact', 'restore_contact', 'unlink_contact', 'link_contact', 'archive_group', 'restore_group'].includes(action)) {
    throw new CallContactsError('Invalid Contacts action.');
  }
  const result = await ctx.db.rpc('call_contacts_write', {
    p_tenant: ctx.tenant.id, p_actor: ctx.userId, p_actor_label: text(ctx.role.emp_name, 120) || 'Workspace user',
    p_admin: ctx.admin, p_codes: ctx.visible.map(branch => branch.branch_code),
    p_request: requestId, p_action: action, p_args: args,
  }).abortSignal(AbortSignal.timeout(10000));
  if (result.error) {
    if (result.error.code === '23505') {
      const error = new CallContactsError('This number or field is already saved in this list.', 409);
      if (action === 'save_contact') {
        try { error.existing = await accessibleDuplicate(ctx, source, args); } catch { /* The duplicate remains blocked if preview fails. */ }
      }
      throw error;
    }
    if (result.error.code === '40001') throw new CallContactsError('This record changed. Refresh and try again.', 409);
    if (result.error.code === '42501') throw deny();
    if (result.error.code === '22023') throw new CallContactsError(result.error.message);
    throw unavailable();
  }
  return { id: result.data, changed: true };
}
