import { expandCompanyAliases, formatBranchStandard } from '@/utils/branchAccess';

const META_PREFIX = 'SWAN_PARTY_META:';
const ID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const clean = value => typeof value === 'string' ? value.trim() : '';
const lower = value => clean(value).toLowerCase();
const searchable = value => lower(value).replace(/\s+/g, ' ');
const filled = (...values) => values.map(clean).find(Boolean) || '';
const active = value => lower(value ?? 'active') === 'active';
export const partyPhoneSuffix = value => {
  const saved = clean(value);
  if (!/^\+?[\d\s().-]+$/.test(saved)) return '';
  const digits = saved.replace(/\D/g, '');
  return digits.length >= 7 && digits.length <= 15 ? digits.slice(-4) : '';
};

export const partyBusinessSlots = ['biz_contact_no_1', 'biz_contact_no_2', 'biz_alt_no_1', 'biz_alt_no_2'];
export const partyPersonSlots = person => [
  ['Mobile 1', `contact_mobile_${person}_1`], ['Mobile 2', `contact_mobile_${person}_2`],
  ['Alt 1', `contact_alt_mobile_${person}_1`], ['Alt 2', `contact_alt_mobile_${person}_2`],
];
const personPhoneKeys = [1, 2].map(person => partyPersonSlots(person).map(([, key]) => key));
export const partyDialSlots = [...partyBusinessSlots, ...personPhoneKeys.flat()];
export const billingRoutes = {
  DIRECT_COMPANY_BILLING: 'Direct Company',
  DISTRIBUTOR_BILLED: 'Distributor Billed',
  DEALER_BILLED: 'Dealer Billed',
};

function metadata(row) {
  if (!row.business_nature?.startsWith(META_PREFIX)) return {};
  try {
    const value = JSON.parse(row.business_nature.slice(META_PREFIX.length));
    return value && typeof value === 'object' ? value : {};
  } catch {
    return {};
  }
}

async function readPages(query, signal) {
  const rows = [];
  const size = 500;
  for (let offset = 0; ; offset += size) {
    const { data, error } = await query.range(offset, offset + size - 1).abortSignal(signal);
    if (error) throw new Error('Party data could not be loaded.');
    rows.push(...data);
    if (data.length < size) return rows;
  }
}

async function readByIds(ids, queryForIds, signal) {
  const rows = [];
  for (let offset = 0; offset < ids.length; offset += 100) {
    rows.push(...await readPages(queryForIds(ids.slice(offset, offset + 100)), signal));
  }
  return rows;
}

function byParty(rows) {
  const result = new Map();
  for (const row of rows) {
    const list = result.get(row.party_id) || [];
    list.push(row);
    result.set(row.party_id, list);
  }
  return result;
}

function stageConfirmed(meta, stage) {
  const audit = meta.stage_audit?.[stage];
  return String(meta.stages?.[stage]) === 'true' && String(audit?.completed) === 'true' && audit?.status === 'CONFIRM';
}

function scopedMasterRow(row, branches) {
  const meta = metadata(row);
  const branch = filled(row.our_company, meta.our_company);
  if (!branches.has(lower(branch)) || !stageConfirmed(meta, 's08') ||
      !active(meta.activation_status) || !active(meta.operational_status?.status)) return null;
  return { row, meta, branch };
}

const sortedAddresses = query => query.order('party_id').order('is_primary', { ascending: false, nullsFirst: false })
  .order('created_at').order('id');

async function partyLocations(db, entries, signal) {
  const incomplete = entries.filter(({ row, meta }) => !filled(row.state_name, meta.state_name) ||
    !filled(row.district_name, meta.district_name)).map(({ row }) => row.id);
  const addresses = await readByIds(incomplete, ids => sortedAddresses(db.from('party_addresses')
    .select('id,party_id,state_name,district_name,is_primary,status,created_at').in('party_id', ids)), signal);
  const grouped = byParty(addresses.filter(row => active(row.status)));
  return new Map(entries.map(({ row, meta }) => {
    const address = grouped.get(row.id)?.[0];
    return [row.id, {
      state: filled(row.state_name, meta.state_name, address?.state_name),
      district: filled(row.district_name, meta.district_name, address?.district_name),
    }];
  }));
}

// The caller supplies only party IDs already allowed by the staff assignment query.
export async function addStaffPartyLocations(ctx, rows) {
  if (!rows.length) return rows;
  const signal = AbortSignal.timeout(6000);
  const entries = (await readByIds([...new Set(rows.map(row => row.id))], ids => ctx.db.from('party_master')
    .select('*').eq('tenant_id', ctx.tenant.id).in('id', ids).order('id'), signal))
    .map(row => ({ row, meta: metadata(row) }));
  const locations = await partyLocations(ctx.db, entries, signal);
  return rows.map(row => ({ ...row, ...locations.get(row.id) }));
}

export function matchesPartyPickerSearch(row, search) {
  const haystack = searchable([row.name, row.code, row.state, row.district].map(clean).join(' '));
  return searchable(search).split(' ').every(term => haystack.includes(term));
}

function parentLinks({ row, meta }) {
  return [filled(row.parent_distributor_id, meta.parent_distributor_id), filled(row.parent_dealer_id, meta.parent_dealer_id)];
}

async function partyDetails(ctx, entries, locations, withPageFields, signal) {
  const ids = entries.map(({ row }) => row.id);
  const territoryIds = withPageFields ? entries
    .filter(({ meta }) => meta.territory?.market_coverage_area == null).map(({ row }) => row.id) : [];
  const parentIds = withPageFields ? [...new Set(entries.flatMap(parentLinks).filter(id => ID.test(id)))] : [];
  const [contacts, territories, parents] = await Promise.all([
    readByIds(ids, group => ctx.db.from('party_contacts').select('id,party_id,contact_name,primary_mobile,alternate_mobile,is_primary,status,created_at')
      .in('party_id', group).order('party_id').order('created_at').order('id'), signal),
    readByIds(territoryIds, group => ctx.db.from('party_territory_allocations').select('id,party_id,market_coverage_area,territory_status,effective_date,created_at')
      .eq('tenant_id', ctx.tenant.id).in('party_id', group).order('party_id')
      .order('effective_date', { ascending: false, nullsFirst: false }).order('created_at', { ascending: false }).order('id'), signal),
    readByIds(parentIds, group => ctx.db.from('party_master').select('id,firm_name').eq('tenant_id', ctx.tenant.id)
      .in('id', group).order('id'), signal),
  ]);
  const contactsByParty = byParty(contacts.filter(row => active(row.status)));
  const territoriesByParty = byParty(territories.filter(row => active(row.territory_status)));
  const parentNames = new Map(parents.map(parent => [parent.id, parent.firm_name]));
  return entries.map(entry => {
    const { row, meta, branch } = entry;
    const people = contactsByParty.get(row.id) || [];
    const primary = people.find(person => person.is_primary === true);
    const cp2Name = filled(row.contact_person_name_2, meta.contact_person_name_2);
    const secondary = cp2Name && people.find(person => person.is_primary === false && lower(person.contact_name) === lower(cp2Name));
    const fallback = { biz_contact_no_1: row.primary_mobile, contact_mobile_1_1: primary?.primary_mobile,
      contact_alt_mobile_1_1: primary?.alternate_mobile, contact_mobile_2_1: secondary?.primary_mobile,
      contact_alt_mobile_2_1: secondary?.alternate_mobile };
    const phones = Object.fromEntries(partyDialSlots.map(slot => [slot, filled(row[slot], meta[slot], fallback[slot])]));
    const result = { id: row.id, name: row.firm_name, code: row.party_universal_code, branch, phones,
      cp1_name: filled(row.contact_person_name_1, meta.contact_person_name_1, primary?.contact_name), cp2_name: cp2Name,
      ...locations.get(row.id) };
    if (!withPageFields) return result;
    const [distributorId, dealerId] = parentLinks(entry);
    const distributor = filled(distributorId === row.id ? '' : parentNames.get(distributorId), !distributorId && meta.parent_distributor_name);
    const dealer = filled(dealerId === row.id ? '' : parentNames.get(dealerId), !dealerId && meta.parent_dealer_name);
    const type = lower(filled(row.party_type, meta.party_type));
    return { ...result, billing_route: filled(row.billing_route_type, meta.billing_route_type),
      party_hub: type === 'distributor' ? 'Top Regional Hub' : type === 'dealer' ? distributor : dealer || distributor,
      market_coverage_areas: meta.territory?.market_coverage_area ?? territoriesByParty.get(row.id)?.[0]?.market_coverage_area };
  });
}

function matchesRule(values, { condition, value }) {
  const needle = lower(value);
  const matches = values.map(lower).filter(Boolean).some(text => {
    if (condition === 'contains') return text.includes(needle);
    if (condition === 'start_with') return text.startsWith(needle);
    return text === needle;
  });
  return condition === 'not_equal' ? !matches : matches;
}

export function branchFilterLabels(branch) {
  if (!branch) return [];
  return [...new Set([
    branch.branch_code, branch.branch_name, branch.custom_code, formatBranchStandard(branch),
    ...(branch.custom_code ? expandCompanyAliases(branch.custom_code) : []),
  ].filter(Boolean))];
}

function matchesFilters(row, branches, filters) {
  const branch = branches.get(lower(row.branch));
  const code = row.billing_route;
  const areas = Array.isArray(row.market_coverage_areas) ? row.market_coverage_areas : clean(row.market_coverage_areas).split(',');
  const fields = {
    code: [row.code], name: [row.name], cp1Name: [row.cp1_name], cp2Name: [row.cp2_name],
    ...Object.fromEntries(partyBusinessSlots.map(slot => [slot, [partyPhoneSuffix(row.phones?.[slot])]])),
    cp1: personPhoneKeys[0].map(slot => partyPhoneSuffix(row.phones?.[slot])),
    cp2: personPhoneKeys[1].map(slot => partyPhoneSuffix(row.phones?.[slot])),
    billingRoute: [Object.hasOwn(billingRoutes, code) ? billingRoutes[code] : code],
    partyHub: [row.party_hub], state: [row.state], district: [row.district], marketCoverageAreas: areas,
    branch: branchFilterLabels(branch), status: ['Active'],
  };
  const matches = Object.entries(filters.rules).map(([key, rule]) => matchesRule(fields[key] || [], rule));
  return filters.match === 'OR' ? matches.some(Boolean) : matches.every(Boolean);
}

export async function readAdminPartyDirectory(ctx, branches, { limit, offset, search, filters, contactId, picker = false }) {
  if (!ctx.admin || !branches.size) return { total: 0, items: [] };
  const signal = AbortSignal.timeout(6000);
  // Some deployments store these Party Master fields as columns, others store them in the existing metadata.
  let query = ctx.db.from('party_master').select('*').eq('tenant_id', ctx.tenant.id)
    .ilike('party_status', 'active').eq('onboarding_stage', 'S08_Party_Activation')
    .order('firm_name').order('id');
  if (contactId) query = query.eq('id', contactId);
  let entries = (await readPages(query, signal)).map(row => scopedMasterRow(row, branches)).filter(Boolean);
  if (!picker) {
    const needle = lower(search);
    entries = entries.filter(({ row }) => lower(`${row.firm_name || ''} ${row.party_universal_code || ''}`).includes(needle));
  }
  let locations;
  if (picker && search) {
    locations = await partyLocations(ctx.db, entries, signal);
    entries = entries.filter(({ row }) =>
      matchesPartyPickerSearch({ name: row.firm_name, code: row.party_universal_code, ...locations.get(row.id) }, search));
  }
  const total = entries.length;
  if (!filters) entries = entries.slice(offset, offset + limit);
  locations ||= await partyLocations(ctx.db, entries, signal);
  let items = await partyDetails(ctx, entries, locations, !picker, signal);
  if (!filters) return { total, items };
  items = items.filter(row => matchesFilters(row, branches, filters));
  return { total: items.length, items: items.slice(offset, offset + limit) };
}
