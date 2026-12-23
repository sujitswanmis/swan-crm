'use server';

import { createClient as createSupabaseClient } from '@supabase/supabase-js';
import { requireAuthenticatedUser, requireAdminUser, requireMasterAdmin, resolveScopedTenantId } from '@/lib/serverAuthGuard';
import locationLgdIndia from '@/config/locationLgdIndia.json';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isUuid = (val) => Boolean(val && UUID_REGEX.test(String(val).trim()));
const DEFAULT_COUNTRY_ID = '00000000-0000-0000-0000-000000000001';
const VALID_SUBDISTRICT_TYPES = new Set(['TEHSIL', 'SUB_DISTRICT', 'TALUKA', 'MANDAL', 'CIRCLE', 'REVENUE_DIVISION', 'OTHER']);
const VALID_SETTLEMENT_TYPES = new Set(['CITY', 'TOWN', 'VILLAGE', 'MUNICIPALITY', 'NAGAR_PANCHAYAT', 'CENSUS_TOWN', 'OTHER']);
const VALID_REQUEST_STATUSES = new Set(['PENDING', 'UNDER_VERIFICATION', 'APPROVED', 'REJECTED', 'DUPLICATE', 'MAPPED_TO_EXISTING']);
const VALID_ALIAS_TYPES = new Set(['COUNTRY', 'STATE', 'DISTRICT', 'SUBDISTRICT', 'BLOCK', 'SETTLEMENT', 'POST_OFFICE']);

let codeSeq = 0;
function makeUniqueCode(prefix = 'LOC') {
  codeSeq = (codeSeq + 1) % 100000;
  const rnd = typeof globalThis.crypto?.randomUUID === 'function'
    ? globalThis.crypto.randomUUID().slice(0, 8).toUpperCase()
    : `${Date.now().toString(36).toUpperCase()}${codeSeq}`;
  return `${prefix}-${rnd}`;
}

function splitCodeParts(raw) {
  const val = String(raw || '').trim();
  if (!val) return [];
  return val.split('|').map(p => String(p || '').trim());
}

function splitCodePair(raw, fallbackSecond = '') {
  const parts = splitCodeParts(raw);
  if (parts.length === 0) return { first: '', second: fallbackSecond };
  return { first: parts[0] || '', second: parts[1] || fallbackSecond };
}

function joinCodePair(first, second) {
  const a = String(first || '').trim().toUpperCase();
  const b = String(second || '').trim().toUpperCase();
  if (a && b) return `${a}|${b}`;
  return a || b || '';
}

function isSchemaColumnOrTableError(error) {
  if (!error) return false;
  const code = String(error.code || '').toUpperCase();
  const msg = String(error.message || '').toLowerCase();
  return (
    code === '42703' ||
    code === '42P01' ||
    code === 'PGRST204' ||
    code === 'PGRST205' ||
    msg.includes('does not exist') ||
    msg.includes('could not find the') ||
    msg.includes('schema cache')
  );
}

function isMissingTableError(error) {
  if (!error) return false;
  const code = String(error.code || '').toUpperCase();
  const msg = String(error.message || '').toLowerCase();
  return code === '42P01' || code === 'PGRST205' || (msg.includes('relation') && msg.includes('does not exist'));
}

function normalizeActiveFlag(row) {
  if (row?.status !== undefined && row?.status !== null) {
    return String(row.status).toUpperCase() !== 'INACTIVE';
  }
  return row?.is_active !== false;
}

function sanitizeSubdistrictType(raw) {
  const upper = String(raw || 'TEHSIL').trim().toUpperCase();
  if (upper === 'SUBDIVISION') return 'SUB_DISTRICT';
  if (upper === 'BLOCK') return 'OTHER';
  return VALID_SUBDISTRICT_TYPES.has(upper) ? upper : 'TEHSIL';
}

function sanitizeSettlementType(raw) {
  const upper = String(raw || 'VILLAGE').trim().toUpperCase();
  return VALID_SETTLEMENT_TYPES.has(upper) ? upper : 'VILLAGE';
}

function normalizePinCode(raw) {
  return String(raw || '').replace(/\D/g, '').slice(0, 6);
}

async function resolveDefaultCountryId(adminClient, preferredId = null) {
  if (isUuid(preferredId)) {
    try {
      const { data } = await adminClient.from('location_countries').select('id').eq('id', preferredId).maybeSingle();
      if (data?.id) return data.id;
    } catch {}
  }
  try {
    const { data: india } = await adminClient.from('location_countries').select('id').limit(1).maybeSingle();
    if (india?.id) return india.id;
  } catch {}
  return DEFAULT_COUNTRY_ID;
}

async function fetchAllRows(buildQuery, pageSize = 1000) {
  const all = [];
  let from = 0;
  while (true) {
    const { data, error } = await buildQuery().range(from, from + pageSize - 1);
    if (error) throw new Error(error.message || String(error));
    const batch = data || [];
    all.push(...batch);
    if (batch.length < pageSize) break;
    from += pageSize;
  }
  return all;
}

async function logLocationHistory(adminClient, entry) {
  if (!entry?.location_id || !entry?.location_type || !entry?.change_type) return;
  try {
    const { error } = await adminClient.from('location_change_history').insert([{
      location_type: String(entry.location_type).toUpperCase(),
      location_id: entry.location_id,
      change_type: String(entry.change_type).toUpperCase(),
      old_values: entry.old_values || null,
      new_values: entry.new_values || null,
      reason: entry.reason || null,
      changed_by: isUuid(entry.changed_by) ? entry.changed_by : null,
      changed_at: new Date().toISOString()
    }]);
    if (error && !isMissingTableError(error)) {
      console.warn('location_change_history log skipped:', error.message);
    }
  } catch {}
}

function mapSubdistrictRow(row) {
  const parts = splitCodeParts(row.code);
  const isActive = normalizeActiveFlag(row);
  return {
    ...row,
    subdistrict_name: row.subdistrict_name || row.name || '',
    subdistrict_code: parts[0] || row.subdistrict_code || '',
    subdistrict_type: sanitizeSubdistrictType(parts[1] || row.subdistrict_type || 'TEHSIL'),
    subdistrict_short_name: parts[2] || row.subdistrict_short_name || '',
    is_active: isActive,
    status: isActive ? 'ACTIVE' : 'INACTIVE'
  };
}

function mapBlockRow(row) {
  const { first: codeVal, second: shortVal } = splitCodePair(row.code);
  const isActive = normalizeActiveFlag(row);
  return {
    ...row,
    block_name: row.block_name || row.name || '',
    block_code: codeVal || row.block_code || '',
    block_short_name: shortVal || row.block_short_name || '',
    is_active: isActive,
    status: isActive ? 'ACTIVE' : 'INACTIVE'
  };
}

function mapSettlementRow(row) {
  const isActive = normalizeActiveFlag(row);
  return {
    ...row,
    settlement_name: row.settlement_name || row.name || '',
    settlement_code: row.settlement_code || row.code || '',
    settlement_type: sanitizeSettlementType(row.settlement_type),
    pin_code: String(row.pin_code || row.pincode || '').trim(),
    pincode: String(row.pincode || row.pin_code || '').trim(),
    district_name: row.district?.name || row.district?.district_name || row.district_name || '',
    state_name: row.district?.state?.name || row.state?.name || row.state_name || '',
    subdistrict_name: row.subdistrict?.name || row.subdistrict?.subdistrict_name || row.subdistrict_name || '',
    block_name: row.block?.name || row.block?.block_name || row.block_name || '',
    is_active: isActive,
    status: isActive ? 'ACTIVE' : 'INACTIVE'
  };
}

function mapPostOfficeRow(row) {
  const isActive = normalizeActiveFlag(row);
  return {
    ...row,
    post_office_name: row.post_office_name || row.office_name || row.name || '',
    office_name: row.office_name || row.post_office_name || row.name || '',
    pin_code: String(row.pin_code || row.pincode || '').trim(),
    pincode: String(row.pincode || row.pin_code || '').trim(),
    post_office_type: row.post_office_type || '',
    delivery_status: row.delivery_status || '',
    district_name: row.district?.name || row.district?.district_name || row.district_name || '',
    state_id: row.state_id || row.district?.state_id || null,
    state_name: row.district?.state?.name || row.state?.name || row.state_name || '',
    settlement_name: row.settlement?.settlement_name || row.settlement?.name || row.settlement_name || '',
    is_active: isActive,
    status: isActive ? 'ACTIVE' : 'INACTIVE'
  };
}

function mapAliasRow(row) {
  const isActive = normalizeActiveFlag(row);
  return {
    ...row,
    alias_name: row.alias_name || row.raw_alias || '',
    raw_alias: row.raw_alias || row.alias_name || '',
    official_name: row.official_name || '',
    location_type: String(row.location_type || 'DISTRICT').toUpperCase(),
    canonical_location_id: row.canonical_location_id || row.target_district_id || null,
    target_district_id: row.target_district_id || row.canonical_location_id || null,
    source: row.source || 'ADMIN',
    language_code: row.language_code || 'en',
    is_active: isActive,
    status: isActive ? 'ACTIVE' : 'INACTIVE'
  };
}

function mapRequestRow(row) {
  const rawStatus = String(row.request_status || row.status || 'PENDING').toUpperCase();
  return {
    ...row,
    proposed_name: row.proposed_name || row.requested_location_name || '',
    requested_location_name: row.requested_location_name || row.proposed_name || '',
    requested_location_type: String(row.requested_location_type || 'SETTLEMENT').toUpperCase(),
    request_status: rawStatus,
    status: rawStatus,
    proposed_pin_code: row.proposed_pin_code || '',
    state_name: row.state?.name || row.state_name || row.requested_state || '',
    district_name: row.district?.name || row.district_name || row.requested_district || '',
    requested_at: row.requested_at || row.created_at || null
  };
}

const getAdminClient = () => {
  return createSupabaseClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY
  );
};

/**
 * Server-side Text Normalizer:
 * Lowercases, trims, strips punctuation, and removes Dist/Distt/District prefixes/suffixes.
 */
export async function normalizeLocationText(rawText) {
  if (!rawText) return '';
  let norm = String(rawText).trim().toLowerCase();
  norm = norm.replace(/[^\w\s]/g, ' ');
  norm = norm.replace(/\b(distt|dist|district)\b/g, '');
  norm = norm.replace(/\s+/g, ' ');
  return norm.trim();
}

// 1. COUNTRIES
export async function getCountriesCentral() {
  await requireAuthenticatedUser();
  const adminClient = getAdminClient();
  const { data, error } = await adminClient
    .from('location_countries')
    .select('*')
    .order('name', { ascending: true });

  if (!error && data) {
    return data
      .filter(normalizeActiveFlag)
      .map(c => ({
        ...c,
        country_name: c.country_name || c.name || '',
        country_code: c.country_code || c.code || '',
        is_active: normalizeActiveFlag(c)
      }));
  }

  const { data: v20, error: v20Err } = await adminClient
    .from('location_countries')
    .select('*')
    .order('country_name', { ascending: true });
  if (v20Err) return [];
  return (v20 || []).filter(normalizeActiveFlag);
}

export async function createCountryCentral(payload, userId = null) {
  const actor = await requireMasterAdmin();
  const adminClient = getAdminClient();
  const nameNorm = await normalizeLocationText(payload.country_name);
  const codeUpper = String(payload.country_code || '').trim().toUpperCase();

  let res = await adminClient
    .from('location_countries')
    .insert([{
      country_code: codeUpper,
      country_name: payload.country_name,
      official_code: payload.official_code || null,
      name_normalized: nameNorm,
      created_by: actor.user?.id || userId
    }])
    .select()
    .single();

  if (res.error && isSchemaColumnOrTableError(res.error)) {
    res = await adminClient
      .from('location_countries')
      .insert([{ code: codeUpper, name: payload.country_name, status: 'ACTIVE' }])
      .select()
      .single();
  }

  if (res.error) throw new Error(res.error.message);
  return res.data;
}

// lgd_code = Official Government LGD (Local Government Directory) numerical code
const OFFICIAL_INDIAN_STATES = [
  { lgd_code: '28', code: 'AP', name: 'Andhra Pradesh', capital: 'Amaravati', type: 'STATE' },
  { lgd_code: '12', code: 'AR', name: 'Arunachal Pradesh', capital: 'Itanagar', type: 'STATE' },
  { lgd_code: '18', code: 'AS', name: 'Assam', capital: 'Dispur', type: 'STATE' },
  { lgd_code: '10', code: 'BR', name: 'Bihar', capital: 'Patna', type: 'STATE' },
  { lgd_code: '22', code: 'CG', name: 'Chhattisgarh', capital: 'Raipur', type: 'STATE' },
  { lgd_code: '30', code: 'GA', name: 'Goa', capital: 'Panaji', type: 'STATE' },
  { lgd_code: '24', code: 'GJ', name: 'Gujarat', capital: 'Gandhinagar', type: 'STATE' },
  { lgd_code: '6',  code: 'HR', name: 'Haryana', capital: 'Chandigarh', type: 'STATE' },
  { lgd_code: '2',  code: 'HP', name: 'Himachal Pradesh', capital: 'Shimla', type: 'STATE' },
  { lgd_code: '20', code: 'JH', name: 'Jharkhand', capital: 'Ranchi', type: 'STATE' },
  { lgd_code: '29', code: 'KA', name: 'Karnataka', capital: 'Bangalore', type: 'STATE' },
  { lgd_code: '32', code: 'KL', name: 'Kerala', capital: 'Thiruvananthapuram', type: 'STATE' },
  { lgd_code: '23', code: 'MP', name: 'Madhya Pradesh', capital: 'Bhopal', type: 'STATE' },
  { lgd_code: '27', code: 'MH', name: 'Maharashtra', capital: 'Mumbai', type: 'STATE' },
  { lgd_code: '14', code: 'MN', name: 'Manipur', capital: 'Imphal', type: 'STATE' },
  { lgd_code: '17', code: 'ML', name: 'Meghalaya', capital: 'Shillong', type: 'STATE' },
  { lgd_code: '15', code: 'MZ', name: 'Mizoram', capital: 'Aizawl', type: 'STATE' },
  { lgd_code: '13', code: 'NL', name: 'Nagaland', capital: 'Kohima', type: 'STATE' },
  { lgd_code: '21', code: 'OD', name: 'Odisha', capital: 'Bhubaneshwar', type: 'STATE' },
  { lgd_code: '3',  code: 'PB', name: 'Punjab', capital: 'Chandigarh', type: 'STATE' },
  { lgd_code: '8',  code: 'RJ', name: 'Rajasthan', capital: 'Jaipur', type: 'STATE' },
  { lgd_code: '11', code: 'SK', name: 'Sikkim', capital: 'Gangtok', type: 'STATE' },
  { lgd_code: '33', code: 'TN', name: 'Tamil Nadu', capital: 'Chennai', type: 'STATE' },
  { lgd_code: '36', code: 'TS', name: 'Telangana', capital: 'Hyderabad', type: 'STATE' },
  { lgd_code: '16', code: 'TR', name: 'Tripura', capital: 'Agartala', type: 'STATE' },
  { lgd_code: '5',  code: 'UT', name: 'Uttarakhand', capital: 'Dehradun', type: 'STATE' },
  { lgd_code: '9',  code: 'UP', name: 'Uttar Pradesh', capital: 'Lucknow', type: 'STATE' },
  { lgd_code: '19', code: 'WB', name: 'West Bengal', capital: 'Kolkata', type: 'STATE' },
  { lgd_code: '35', code: 'AN', name: 'Andaman and Nicobar Islands', capital: 'Port Blair', type: 'UNION_TERRITORY' },
  { lgd_code: '4',  code: 'CH', name: 'Chandigarh', capital: 'Chandigarh', type: 'UNION_TERRITORY' },
  { lgd_code: '38', code: 'DN', name: 'Dadra and Nagar Haveli and Daman and Diu', capital: 'Daman', type: 'UNION_TERRITORY' },
  { lgd_code: '7',  code: 'DL', name: 'Delhi', capital: 'New Delhi', type: 'UNION_TERRITORY' },
  { lgd_code: '1',  code: 'JK', name: 'Jammu and Kashmir', capital: 'Srinagar & Jammu', type: 'UNION_TERRITORY' },
  { lgd_code: '37', code: 'LA', name: 'Ladakh', capital: 'Leh', type: 'UNION_TERRITORY' },
  { lgd_code: '31', code: 'LD', name: 'Lakshadweep', capital: 'Kavaratti', type: 'UNION_TERRITORY' },
  { lgd_code: '34', code: 'PY', name: 'Puducherry', capital: 'Puducherry (Pondicherry)', type: 'UNION_TERRITORY' }
];

// 2. STATES
export async function getStatesCentral(countryId = null) {
  await requireAuthenticatedUser();
  const adminClient = getAdminClient();
  let query = adminClient
    .from('location_states')
    .select('id, country_id, code, name, status')
    .order('name', { ascending: true });

  if (countryId && isUuid(countryId)) {
    query = query.or(`country_id.eq.${String(countryId).trim()},country_id.is.null`);
  }

  // Directory reads must never seed or resurrect a retired administrative unit.
  const result = await query;
  if (result.error) throw new Error(result.error.message);
  let data = result.data;
  if (!data?.length && isUuid(countryId)) {
    const fallback = await adminClient.from('location_states')
      .select('id, country_id, code, name, status').order('name');
    if (fallback.error) throw new Error(fallback.error.message);
    data = fallback.data;
  }

  const countMap = {};
  const distRows = await fetchAllRows(() => adminClient.from('location_districts')
    .select('state_id').eq('status', 'ACTIVE').order('id'));
  for (const d of distRows) {
    if (d.state_id) countMap[d.state_id] = (countMap[d.state_id] || 0) + 1;
  }

  const seenNames = new Set();
  const uniqueStates = [];
  (data || []).forEach(s => {
    const norm = (s.name || '').toLowerCase().trim();
    if (!seenNames.has(norm)) {
      seenNames.add(norm);
      uniqueStates.push(s);
    }
  });

  const metadataMap = new Map();
  OFFICIAL_INDIAN_STATES.forEach(meta => {
    metadataMap.set((meta.name || '').toLowerCase().trim(), meta);
    metadataMap.set((meta.code || '').toLowerCase().trim(), meta);
  });

  return uniqueStates.map(s => {
    const meta = metadataMap.get((s.name || '').toLowerCase().trim()) || {};
    const parts = splitCodeParts(s.code);
    const shortCode = parts[0] || '';
    const lgdCode = parts[1] || meta.lgd_code || '';
    const stateType = parts[2] || meta.type || s.state_type || 'STATE';
    const capital = parts[3] || meta.capital || s.capital || '—';
    const isActive = normalizeActiveFlag(s);

    return {
      ...s,
      state_name: s.name || '',
      state_code: shortCode,
      short_name: shortCode,
      official_code: lgdCode,
      state_lgd_code: lgdCode,
      capital,
      state_type: stateType === 'UNION_TERRITORY' ? 'UNION_TERRITORY' : 'STATE',
      district_count: countMap[s.id] || 0,
      is_active: isActive,
      status: isActive ? 'ACTIVE' : 'INACTIVE'
    };
  });
}

export async function createStateCentral(payload, userId = null) {
  const actor = await requireMasterAdmin();
  const adminClient = getAdminClient();
  const stateName = String(payload?.state_name || '').trim();
  if (!stateName) throw new Error('State name is required.');
  const shortCode = String(payload.state_short_name || payload.state_code || stateName.slice(0, 3)).trim().toUpperCase();
  const lgdCode = String(payload.state_lgd_code || payload.official_code || '').trim();
  const stateType = payload.state_type === 'UNION_TERRITORY' ? 'UNION_TERRITORY' : 'STATE';
  const capital = String(payload.capital || '').trim();
  const finalCode = capital
    ? `${shortCode}|${lgdCode}|${stateType}|${capital}`
    : (stateType === 'UNION_TERRITORY' ? `${shortCode}|${lgdCode}|${stateType}` : joinCodePair(shortCode, lgdCode));
  const countryId = await resolveDefaultCountryId(adminClient, payload.country_id);

  let insertRes = await adminClient
    .from('location_states')
    .insert([{
      country_id: countryId,
      code: finalCode,
      name: stateName,
      status: 'ACTIVE'
    }])
    .select()
    .single();

  if (insertRes.error && isSchemaColumnOrTableError(insertRes.error)) {
    insertRes = await adminClient
      .from('location_states')
      .insert([{ code: finalCode, name: stateName, status: 'ACTIVE' }])
      .select()
      .single();
  }

  const { data, error } = insertRes;
  if (error) throw new Error(error.message || String(error));

  await logLocationHistory(adminClient, {
    location_type: 'STATE',
    location_id: data.id,
    change_type: 'CREATED',
    new_values: { name: data.name, code: data.code, state_type: stateType, capital: capital || null, status: 'ACTIVE' },
    reason: payload.change_reason || 'Created via Location Master',
    changed_by: actor.user?.id || userId
  });

  const parts = splitCodeParts(data.code);
  const isActive = normalizeActiveFlag(data);
  return {
    ...data,
    state_name: data.name,
    state_code: parts[0] || shortCode,
    short_name: parts[0] || shortCode,
    official_code: parts[1] || lgdCode,
    state_lgd_code: parts[1] || lgdCode,
    state_type: parts[2] || stateType,
    capital: parts[3] || capital || '—',
    district_count: 0,
    is_active: isActive,
    status: isActive ? 'ACTIVE' : 'INACTIVE'
  };
}

export async function updateStateCentral(id, payload, userId = null) {
  const actor = await requireMasterAdmin();
  const adminClient = getAdminClient();

  let targetId = id;
  if (!isUuid(targetId) && payload?.state_name) {
    const { data: stMatch } = await adminClient
      .from('location_states')
      .select('id')
      .ilike('name', String(payload.state_name).trim())
      .maybeSingle();
    if (stMatch?.id) targetId = stMatch.id;
  }

  if (!isUuid(targetId)) {
    throw new Error('Valid State ID is required to update.');
  }

  const { data: existing } = await adminClient
    .from('location_states')
    .select('*')
    .eq('id', targetId)
    .maybeSingle();

  const existingParts = splitCodeParts(existing?.code);
  const hasShort = payload.state_short_name !== undefined || payload.state_code !== undefined;
  const hasLgd = payload.state_lgd_code !== undefined || payload.official_code !== undefined;
  const hasType = payload.state_type !== undefined;
  const hasCapital = payload.capital !== undefined;

  const updatePayload = {};
  if (payload.state_name && String(payload.state_name).trim()) {
    updatePayload.name = String(payload.state_name).trim();
  }
  if (hasShort || hasLgd || hasType || hasCapital) {
    const nextShort = (hasShort ? String(payload.state_short_name ?? payload.state_code ?? '').trim() : existingParts[0] || '').toUpperCase();
    const nextLgd = hasLgd ? String(payload.state_lgd_code ?? payload.official_code ?? '').trim() : (existingParts[1] || '');
    const nextType = hasType ? (payload.state_type === 'UNION_TERRITORY' ? 'UNION_TERRITORY' : 'STATE') : (existingParts[2] || '');
    const nextCapital = hasCapital ? String(payload.capital || '').trim() : (existingParts[3] || '');
    const partsOut = [nextShort, nextLgd, nextType, nextCapital];
    while (partsOut.length > 0 && !partsOut[partsOut.length - 1]) partsOut.pop();
    if (partsOut.some(Boolean)) {
      updatePayload.code = partsOut.join('|');
    }
  }

  if (Object.keys(updatePayload).length === 0) {
    throw new Error('No changes provided to update.');
  }

  const { data, error } = await adminClient
    .from('location_states')
    .update(updatePayload)
    .eq('id', targetId)
    .select()
    .single();

  if (error) throw new Error(error.message || 'Failed to update State.');

  const changeType = existing && updatePayload.name && existing.name !== updatePayload.name ? 'RENAMED' : 'CORRECTED';
  await logLocationHistory(adminClient, {
    location_type: 'STATE',
    location_id: data.id,
    change_type: changeType,
    old_values: existing ? { name: existing.name, code: existing.code, status: existing.status } : null,
    new_values: { name: data.name, code: data.code, status: data.status },
    reason: payload.change_reason || null,
    changed_by: actor.user?.id || userId
  });

  const parts = splitCodeParts(data.code);
  const isActive = normalizeActiveFlag(data);
  return {
    ...data,
    state_name: data.name,
    state_code: parts[0] || '',
    short_name: parts[0] || '',
    official_code: parts[1] || '',
    state_lgd_code: parts[1] || '',
    state_type: parts[2] || 'STATE',
    capital: parts[3] || '—',
    is_active: isActive,
    status: isActive ? 'ACTIVE' : 'INACTIVE'
  };
}


/**
 * Returns all active States and their linked Districts in a clean hierarchy from Location Master
 * Used for dynamic dependent dropdowns in bulk upload templates and filters
 */
export async function getLocationMasterHierarchyCentral() {
  try {
    await requireAuthenticatedUser();
    const adminClient = getAdminClient();
    const states = await fetchAllRows(() =>
      adminClient.from('location_states').select('id, name').eq('status', 'ACTIVE').order('name').order('id')
    );
    const dists = await fetchAllRows(() =>
      adminClient.from('location_districts').select('id, state_id, name').eq('status', 'ACTIVE').order('name').order('id')
    );

    if (!states || states.length === 0) {
      return { states: [], stateDistrictMap: {} };
    }

    const stateDistrictMap = {};
    const stateIdToName = {};
    states.forEach(s => {
      const cleanName = String(s.name || '').trim();
      stateIdToName[s.id] = cleanName;
      stateDistrictMap[cleanName] = [];
    });

    dists.forEach(d => {
      const sName = stateIdToName[d.state_id];
      if (sName && stateDistrictMap[sName]) {
        const dName = String(d.name || '').trim();
        if (dName && !stateDistrictMap[sName].includes(dName)) {
          stateDistrictMap[sName].push(dName);
        }
      }
    });

    return {
      states: states.map(s => String(s.name || '').trim()),
      stateDistrictMap
    };
  } catch (err) {
    console.warn('Error fetching location master hierarchy:', err);
    return { states: [], stateDistrictMap: {} };
  }
}

export async function deleteStateCentral(id) {
  const actor = await requireMasterAdmin();
  if (!isUuid(id)) throw new Error('Valid State ID is required.');
  const adminClient = getAdminClient();
  const { data: existing } = await adminClient.from('location_states').select('*').eq('id', id).maybeSingle();
  const { error } = await adminClient.from('location_states').delete().eq('id', id);
  if (error) throw new Error(error.message);
  await logLocationHistory(adminClient, {
    location_type: 'STATE',
    location_id: id,
    change_type: 'DEACTIVATED',
    old_values: existing ? { name: existing.name, code: existing.code, status: existing.status } : null,
    reason: 'Deleted via Location Master',
    changed_by: actor.user?.id || null
  });
  return true;
}

// 3. DISTRICTS
export async function getDistrictsCentral(stateId, stateName = null) {
  await requireAuthenticatedUser();
  if (!stateId && !stateName) return [];
  const adminClient = getAdminClient();

  let targetStateId = stateId;
  let resolvedStateName = stateName;

  if (!isUuid(targetStateId)) {
    const sName = stateName || (typeof stateId === 'string' ? stateId : null);
    if (sName) {
      try {
        const { data: stObj } = await adminClient
          .from('location_states')
          .select('id, name')
          .ilike('name', sName.trim())
          .maybeSingle();
        if (stObj?.id) targetStateId = stObj.id;
        if (stObj?.name) resolvedStateName = stObj.name;
      } catch (e) {}
    }
  } else if (!resolvedStateName) {
    try {
      const { data: stObj } = await adminClient
        .from('location_states')
        .select('name')
        .eq('id', targetStateId)
        .maybeSingle();
      if (stObj?.name) resolvedStateName = stObj.name;
    } catch (e) {}
  }

  if (!isUuid(targetStateId)) return [];
  const { data, error } = await adminClient.from('location_districts')
    .select('*').eq('state_id', targetStateId).order('name');
  if (error) throw new Error(error.message);

  return (data || []).map(d => {
    const { first: shortCode, second: lgdCode } = splitCodePair(d.code);
    const isActive = normalizeActiveFlag(d);
    return {
      ...d,
      district_name: d.name || '',
      district_code: shortCode,
      short_name: shortCode,
      official_code: lgdCode,
      lgd_code: lgdCode,
      state_name: resolvedStateName || d.state_name || '',
      is_active: isActive,
      status: isActive ? 'ACTIVE' : 'INACTIVE'
    };
  });
}

export async function createDistrictCentral(payload, userId = null) {
  const actor = await requireMasterAdmin();
  const adminClient = getAdminClient();
  const districtName = String(payload?.district_name || '').trim();
  if (!districtName) throw new Error('District name is required.');
  if (!isUuid(payload?.state_id)) throw new Error('Valid State ID is required.');

  const shortCode = String(payload.district_code || payload.district_short_name || makeUniqueCode('DIST')).trim().toUpperCase();
  const lgdCode = String(payload.district_lgd_code || payload.official_code || payload.lgd_code || '').trim();
  const finalCode = joinCodePair(shortCode, lgdCode);

  const row = {
    state_id: payload.state_id,
    code: finalCode,
    name: districtName,
    status: 'ACTIVE'
  };

  let res = await adminClient.from('location_districts').insert([row]).select().single();
  if (res.error && isSchemaColumnOrTableError(res.error)) {
    res = await adminClient
      .from('location_districts')
      .insert([{ state_id: payload.state_id, code: finalCode, name: districtName }])
      .select()
      .single();
  }
  const { data, error } = res;
  if (error) throw new Error(error.message);

  await logLocationHistory(adminClient, {
    location_type: 'DISTRICT',
    location_id: data.id,
    change_type: 'CREATED',
    new_values: { state_id: data.state_id, name: data.name, code: data.code, status: 'ACTIVE' },
    reason: payload.change_reason || 'Created via Location Master',
    changed_by: actor.user?.id || userId
  });

  const { first: sCode, second: lCode } = splitCodePair(data.code);
  const isActive = normalizeActiveFlag(data);
  return {
    ...data,
    district_name: data.name,
    district_code: sCode || shortCode,
    short_name: sCode || shortCode,
    official_code: lCode || lgdCode,
    lgd_code: lCode || lgdCode,
    is_active: isActive,
    status: isActive ? 'ACTIVE' : 'INACTIVE'
  };
}

export async function updateDistrictCentral(id, payload, userId = null) {
  const actor = await requireMasterAdmin();
  const adminClient = getAdminClient();

  let targetId = id;
  if (!isUuid(targetId) && payload?.district_name) {
    const { data: dMatch } = await adminClient
      .from('location_districts')
      .select('id')
      .ilike('name', String(payload.district_name).trim())
      .maybeSingle();
    if (dMatch?.id) targetId = dMatch.id;
  }

  if (!isUuid(targetId)) {
    throw new Error('Valid District ID is required to update.');
  }

  const { data: existing } = await adminClient
    .from('location_districts')
    .select('*')
    .eq('id', targetId)
    .maybeSingle();

  const existingPair = splitCodePair(existing?.code);
  const hasShort = payload.district_code !== undefined || payload.district_short_name !== undefined;
  const hasLgd = payload.district_lgd_code !== undefined || payload.official_code !== undefined || payload.lgd_code !== undefined;

  const updatePayload = {};
  if (payload.district_name && String(payload.district_name).trim()) {
    updatePayload.name = String(payload.district_name).trim();
  }
  if (hasShort || hasLgd) {
    const nextShort = (hasShort ? String(payload.district_code ?? payload.district_short_name ?? '').trim() : existingPair.first).toUpperCase();
    const nextLgd = hasLgd ? String(payload.district_lgd_code ?? payload.official_code ?? payload.lgd_code ?? '').trim() : existingPair.second;
    const finalCode = nextShort && nextLgd
      ? `${nextShort}|${nextLgd}`
      : (nextShort || (existingPair.first ? `${existingPair.first.toUpperCase()}|${nextLgd}` : nextLgd));
    if (finalCode) updatePayload.code = finalCode;
  }

  if (Object.keys(updatePayload).length === 0) {
    throw new Error('No changes provided to update.');
  }

  const { data, error } = await adminClient
    .from('location_districts')
    .update(updatePayload)
    .eq('id', targetId)
    .select()
    .single();

  if (error) throw new Error(error.message || 'Failed to update District.');

  const changeType = existing && updatePayload.name && existing.name !== updatePayload.name ? 'RENAMED' : 'CORRECTED';
  await logLocationHistory(adminClient, {
    location_type: 'DISTRICT',
    location_id: data.id,
    change_type: changeType,
    old_values: existing ? { name: existing.name, code: existing.code, status: existing.status } : null,
    new_values: { name: data.name, code: data.code, status: data.status },
    reason: payload.change_reason || null,
    changed_by: actor.user?.id || userId
  });

  const { first: mappedShort, second: mappedLgd } = splitCodePair(data.code);
  const isActive = normalizeActiveFlag(data);
  return {
    ...data,
    district_name: data.name,
    district_code: mappedShort,
    short_name: mappedShort,
    official_code: mappedLgd,
    lgd_code: mappedLgd,
    is_active: isActive,
    status: isActive ? 'ACTIVE' : 'INACTIVE'
  };
}

export async function updateSubdistrictCentral(id, payload) {
  const actor = await requireMasterAdmin();
  if (!isUuid(id)) throw new Error('Valid Sub-District ID is required.');
  const adminClient = getAdminClient();

  const { data: existing } = await adminClient
    .from('location_subdistricts')
    .select('*')
    .eq('id', id)
    .maybeSingle();

  const existingParts = splitCodeParts(existing?.code);
  const updatePayload = {};
  if (payload.subdistrict_name && String(payload.subdistrict_name).trim()) {
    updatePayload.name = String(payload.subdistrict_name).trim();
  }

  const hasBase = payload.subdistrict_code !== undefined;
  const hasType = payload.subdistrict_type !== undefined;
  const hasShort = payload.subdistrict_short_name !== undefined;

  if (hasBase || hasType || hasShort) {
    const finalBase = (hasBase ? String(payload.subdistrict_code || '').trim() : existingParts[0] || makeUniqueCode('TEH')).toUpperCase();
    const finalType = sanitizeSubdistrictType(hasType ? payload.subdistrict_type : (existingParts[1] || 'TEHSIL'));
    const finalShort = (hasShort ? String(payload.subdistrict_short_name || '').trim() : existingParts[2] || '').toUpperCase();
    updatePayload.code = finalShort ? `${finalBase}|${finalType}|${finalShort}` : `${finalBase}|${finalType}`;
  }

  if (Object.keys(updatePayload).length === 0) {
    throw new Error('No changes provided to update.');
  }

  const { data, error } = await adminClient
    .from('location_subdistricts')
    .update(updatePayload)
    .eq('id', id)
    .select()
    .single();

  if (error) throw new Error(error.message);

  const changeType = existing && updatePayload.name && existing.name !== updatePayload.name ? 'RENAMED' : 'CORRECTED';
  await logLocationHistory(adminClient, {
    location_type: 'SUBDISTRICT',
    location_id: data.id,
    change_type: changeType,
    old_values: existing ? { name: existing.name, code: existing.code, status: existing.status } : null,
    new_values: { name: data.name, code: data.code, status: data.status },
    reason: payload.change_reason || null,
    changed_by: actor.user?.id || null
  });

  return mapSubdistrictRow(data);
}

export async function deleteSubdistrictCentral(id) {
  const actor = await requireMasterAdmin();
  if (!isUuid(id)) throw new Error('Valid Sub-District ID is required.');
  const adminClient = getAdminClient();
  const { data: existing } = await adminClient.from('location_subdistricts').select('*').eq('id', id).maybeSingle();
  const { error } = await adminClient.from('location_subdistricts').delete().eq('id', id);
  if (error) throw new Error(error.message);
  await logLocationHistory(adminClient, {
    location_type: 'SUBDISTRICT',
    location_id: id,
    change_type: 'DEACTIVATED',
    old_values: existing ? { name: existing.name, code: existing.code, district_id: existing.district_id } : null,
    reason: 'Deleted via Location Master',
    changed_by: actor.user?.id || null
  });
  return true;
}

export async function updateBlockCentral(id, payload) {
  const actor = await requireMasterAdmin();
  if (!isUuid(id)) throw new Error('Valid Block ID is required.');
  const adminClient = getAdminClient();

  const { data: existing } = await adminClient
    .from('location_blocks')
    .select('*')
    .eq('id', id)
    .maybeSingle();

  const existingPair = splitCodePair(existing?.code);
  const updatePayload = {};
  if (payload.block_name && String(payload.block_name).trim()) {
    updatePayload.name = String(payload.block_name).trim();
  }
  const hasCode = payload.block_code !== undefined;
  const hasShort = payload.block_short_name !== undefined;
  if (hasCode || hasShort) {
    const finalCode = (hasCode ? String(payload.block_code || '').trim() : existingPair.first || makeUniqueCode('BLK')).toUpperCase();
    const finalShort = (hasShort ? String(payload.block_short_name || '').trim() : existingPair.second || '').toUpperCase();
    updatePayload.code = joinCodePair(finalCode, finalShort);
  }

  if (Object.keys(updatePayload).length === 0) {
    throw new Error('No changes provided to update.');
  }

  const { data, error } = await adminClient
    .from('location_blocks')
    .update(updatePayload)
    .eq('id', id)
    .select()
    .single();

  if (error) throw new Error(error.message);

  const changeType = existing && updatePayload.name && existing.name !== updatePayload.name ? 'RENAMED' : 'CORRECTED';
  await logLocationHistory(adminClient, {
    location_type: 'BLOCK',
    location_id: data.id,
    change_type: changeType,
    old_values: existing ? { name: existing.name, code: existing.code, status: existing.status } : null,
    new_values: { name: data.name, code: data.code, status: data.status },
    reason: payload.change_reason || null,
    changed_by: actor.user?.id || null
  });

  return mapBlockRow(data);
}

export async function deleteBlockCentral(id) {
  const actor = await requireMasterAdmin();
  if (!isUuid(id)) throw new Error('Valid Block ID is required.');
  const adminClient = getAdminClient();
  const { data: existing } = await adminClient.from('location_blocks').select('*').eq('id', id).maybeSingle();
  const { error } = await adminClient.from('location_blocks').delete().eq('id', id);
  if (error) throw new Error(error.message);
  await logLocationHistory(adminClient, {
    location_type: 'BLOCK',
    location_id: id,
    change_type: 'DEACTIVATED',
    old_values: existing ? { name: existing.name, code: existing.code, district_id: existing.district_id } : null,
    reason: 'Deleted via Location Master',
    changed_by: actor.user?.id || null
  });
  return true;
}

export async function deleteDistrictCentral(id) {
  const actor = await requireMasterAdmin();
  if (!isUuid(id)) throw new Error('Valid District ID is required.');
  const adminClient = getAdminClient();
  const { data: existing } = await adminClient.from('location_districts').select('*').eq('id', id).maybeSingle();
  const { error } = await adminClient
    .from('location_districts')
    .delete()
    .eq('id', id);

  if (error) throw new Error(error.message);
  await logLocationHistory(adminClient, {
    location_type: 'DISTRICT',
    location_id: id,
    change_type: 'DEACTIVATED',
    old_values: existing ? { name: existing.name, code: existing.code, state_id: existing.state_id } : null,
    reason: 'Deleted via Location Master',
    changed_by: actor.user?.id || null
  });
  return true;
}

export async function toggleLocationStatusCentral(locationType, id, nextActive = true, reason = '') {
  if (!isUuid(id)) throw new Error('Valid location ID is required.');
  const typeUpper = String(locationType || '').trim().toUpperCase();
  const actor = typeUpper === 'ZONE'
    ? await requireAdminUser({ allowModuleKeys: ['location_master', 'settings'], requireWrite: true })
    : await requireMasterAdmin();
  const tableMap = {
    ZONE: 'location_zones',
    STATE: 'location_states',
    DISTRICT: 'location_districts',
    SUBDISTRICT: 'location_subdistricts',
    BLOCK: 'location_blocks',
    SETTLEMENT: 'location_settlements',
    POST_OFFICE: 'location_post_offices',
    ALIAS: 'location_aliases'
  };
  const table = tableMap[typeUpper];
  if (!table) throw new Error(`Unsupported location type: ${typeUpper}`);

  const adminClient = getAdminClient();
  const activeBool = Boolean(nextActive);
  const statusStr = activeBool ? 'ACTIVE' : 'INACTIVE';

  if (typeUpper === 'ZONE') {
    const { data: existingZone } = await adminClient.from('location_zones').select('id, tenant_id').eq('id', id).maybeSingle();
    if (!existingZone) throw new Error('Zone not found.');
    if (!actor.isMaster) {
      if (!existingZone.tenant_id) {
        throw new Error('Only Master Admin can change Global Zone status.');
      }
      if (existingZone.tenant_id !== actor.tenantId) {
        throw new Error('You do not have permission to modify another tenant zone.');
      }
    }
  }

  let res = await adminClient.from(table).update({ status: statusStr }).eq('id', id).select().single();
  if (res.error && isSchemaColumnOrTableError(res.error)) {
    res = await adminClient.from(table).update({ is_active: activeBool }).eq('id', id).select().single();
  }
  if (res.error) throw new Error(res.error.message || 'Failed to update status.');

  await logLocationHistory(adminClient, {
    location_type: typeUpper,
    location_id: id,
    change_type: activeBool ? 'REACTIVATED' : 'DEACTIVATED',
    new_values: { status: statusStr, is_active: activeBool },
    reason: reason || `Marked ${statusStr} via Location Master`,
    changed_by: actor.user?.id || null
  });

  return { id, is_active: activeBool, status: statusStr };
}

async function resolveOrCreateDistrictId(adminClient, districtId, districtName, stateId) {
  if (isUuid(districtId)) return districtId;

  const dName = String(districtName || '').trim();
  if (dName) {
    try {
      let query = adminClient.from('location_districts').select('id').ilike('name', dName);
      if (isUuid(stateId)) query = query.eq('state_id', stateId);
      const { data: distMatch } = await query.limit(1).maybeSingle();
      if (distMatch?.id) return distMatch.id;
    } catch (e) {}
  }

  // Only create a new district when both a valid state UUID and an explicit district name are provided
  if (dName && isUuid(stateId)) {
    const distRow = {
      state_id: stateId,
      code: makeUniqueCode('DIST'),
      name: dName,
      status: 'ACTIVE'
    };
    let res = await adminClient.from('location_districts').insert([distRow]).select('id').maybeSingle();
    if (res.error && isSchemaColumnOrTableError(res.error)) {
      res = await adminClient.from('location_districts').insert([{ state_id: stateId, code: distRow.code, name: dName }]).select('id').maybeSingle();
    }
    if (res.data?.id) return res.data.id;
  }

  // Do NOT fall back to an arbitrary unrelated district from the database
  return null;
}

// Names like Bilaspur occur in more than one state. Never union unrelated districts.
async function districtChildren(db, table, districtId, districtName) {
  let id = districtId;
  if (!isUuid(id)) {
    const name = String(districtName || districtId || '').trim();
    if (!name || /[%_]/.test(name)) return [];
    const hits = await db.from('location_districts').select('id')
      .eq('status', 'ACTIVE').ilike('name', name).limit(2);
    if (hits.error) throw new Error(hits.error.message);
    if (hits.data.length !== 1) return [];
    id = hits.data[0].id;
  }
  const { data, error } = await db.from(table).select('*').eq('district_id', id).order('name').order('id');
  if (error) throw new Error(error.message);
  return data || [];
}

// 4. SUBDISTRICTS (TEHSILS / MANDALS)
export async function getSubdistrictsCentral(districtId, districtName = null) {
  await requireAuthenticatedUser();
  const rows = await districtChildren(getAdminClient(), 'location_subdistricts', districtId, districtName);
  return rows.map(mapSubdistrictRow);
}

export async function createSubdistrictCentral(payload, userId = null) {
  const actor = await requireMasterAdmin();
  const adminClient = getAdminClient();
  const subName = String(payload?.subdistrict_name || '').trim();
  if (!subName) return { success: false, error: 'Sub-District / Tehsil name is required.' };

  const targetDistrictId = await resolveOrCreateDistrictId(
    adminClient,
    payload.district_id,
    payload.district_name,
    payload.state_id
  );

  if (!targetDistrictId) {
    return { success: false, error: 'Selected District could not be found in database.' };
  }

  const baseCode = String(payload.subdistrict_code || makeUniqueCode('TEH')).trim().toUpperCase();
  const subType = sanitizeSubdistrictType(payload.subdistrict_type);
  const shortName = String(payload.subdistrict_short_name || '').trim().toUpperCase();
  const dbCode = shortName ? `${baseCode}|${subType}|${shortName}` : `${baseCode}|${subType}`;

  let res = await adminClient
    .from('location_subdistricts')
    .insert([{ district_id: targetDistrictId, code: dbCode, name: subName, status: 'ACTIVE' }])
    .select()
    .single();

  if (res.error && isSchemaColumnOrTableError(res.error)) {
    res = await adminClient
      .from('location_subdistricts')
      .insert([{ district_id: targetDistrictId, code: dbCode, name: subName }])
      .select()
      .single();
  }

  const { data, error } = res;
  if (!error && data) {
    await logLocationHistory(adminClient, {
      location_type: 'SUBDISTRICT',
      location_id: data.id,
      change_type: 'CREATED',
      new_values: { district_id: targetDistrictId, name: data.name, code: data.code },
      reason: payload.change_reason || 'Created via Location Master',
      changed_by: actor.user?.id || userId
    });
    return { success: true, data: mapSubdistrictRow(data) };
  }

  if (error?.code === '23505') {
    const { data: existing } = await adminClient
      .from('location_subdistricts')
      .select('*')
      .eq('district_id', targetDistrictId)
      .ilike('name', subName)
      .maybeSingle();
    if (existing) {
      return { success: true, data: mapSubdistrictRow(existing), duplicate: true };
    }
  }

  return { success: false, error: error?.message || 'Database rejected Tehsil save.' };
}

// 5. BLOCKS (DEVELOPMENT BLOCKS)
export async function getBlocksCentral(districtId, districtName = null) {
  await requireAuthenticatedUser();
  const rows = await districtChildren(getAdminClient(), 'location_blocks', districtId, districtName);
  return rows.map(mapBlockRow);
}

export async function createBlockCentral(payload, userId = null) {
  const actor = await requireMasterAdmin();
  const adminClient = getAdminClient();
  const blockName = String(payload?.block_name || '').trim();
  if (!blockName) return { success: false, error: 'Block name is required.' };

  const targetDistrictId = await resolveOrCreateDistrictId(
    adminClient,
    payload.district_id,
    payload.district_name,
    payload.state_id
  );

  if (!targetDistrictId) {
    return { success: false, error: 'Selected District could not be found in database.' };
  }

  const blkCode = String(payload.block_code || makeUniqueCode('BLK')).trim().toUpperCase();
  const shortName = String(payload.block_short_name || '').trim().toUpperCase();
  const dbCode = joinCodePair(blkCode, shortName);

  let res = await adminClient
    .from('location_blocks')
    .insert([{ district_id: targetDistrictId, code: dbCode, name: blockName, status: 'ACTIVE' }])
    .select()
    .single();

  if (res.error && isSchemaColumnOrTableError(res.error)) {
    res = await adminClient
      .from('location_blocks')
      .insert([{ district_id: targetDistrictId, code: dbCode, name: blockName }])
      .select()
      .single();
  }

  const { data, error } = res;
  if (!error && data) {
    await logLocationHistory(adminClient, {
      location_type: 'BLOCK',
      location_id: data.id,
      change_type: 'CREATED',
      new_values: { district_id: targetDistrictId, name: data.name, code: data.code },
      reason: payload.change_reason || 'Created via Location Master',
      changed_by: actor.user?.id || userId
    });
    return { success: true, data: mapBlockRow(data) };
  }

  if (error?.code === '23505') {
    const { data: existing } = await adminClient
      .from('location_blocks')
      .select('*')
      .eq('district_id', targetDistrictId)
      .ilike('name', blockName)
      .maybeSingle();
    if (existing) {
      return { success: true, data: mapBlockRow(existing), duplicate: true };
    }
  }

  return { success: false, error: error?.message || 'Database rejected Block save.' };
}

// 6. SETTLEMENTS (CITIES, TOWNS, VILLAGES)
export async function getSettlementsCentral(districtId, subdistrictId = null, blockId = null, search = '', includeInactive = false) {
  await requireAuthenticatedUser();
  if (!districtId && !search) return [];
  const adminClient = getAdminClient();

  const applyFilters = (q, nameCol) => {
    if (isUuid(districtId)) q = q.eq('district_id', districtId);
    if (isUuid(subdistrictId)) q = q.eq('subdistrict_id', subdistrictId);
    if (isUuid(blockId)) q = q.eq('block_id', blockId);
    if (search && search.trim().length >= 2) {
      q = q.ilike(nameCol, `%${search.trim().replace(/[%_,()]/g, '')}%`).limit(100);
    } else {
      q = q.limit(200);
    }
    return q;
  };

  let res = await applyFilters(
    adminClient.from('location_settlements').select('*').order('settlement_name', { ascending: true }),
    'name_normalized'
  );

  if (res.error && isSchemaColumnOrTableError(res.error)) {
    res = await applyFilters(
      adminClient.from('location_settlements').select('*').order('name', { ascending: true }),
      'name'
    );
  }

  if (res.error) return [];
  const mapped = (res.data || []).map(mapSettlementRow);
  return includeInactive ? mapped : mapped.filter(item => item.is_active !== false);
}

export async function createSettlementCentral(payload) {
  const actor = await requireMasterAdmin();
  const adminClient = getAdminClient();
  const name = String(payload?.settlement_name || payload?.name || '').trim();
  if (!name) throw new Error('City / Town / Village name is required.');
  if (!isUuid(payload?.district_id)) throw new Error('Valid District is required.');

  const settlementType = sanitizeSettlementType(payload.settlement_type);
  const pinCode = normalizePinCode(payload.pin_code || payload.pincode || '');
  if (pinCode && pinCode.length !== 6) throw new Error('PIN code must be exactly 6 digits.');
  const settlementCode = String(payload.settlement_code || makeUniqueCode('SET')).trim().toUpperCase();
  const nameNorm = await normalizeLocationText(name);
  const countryId = await resolveDefaultCountryId(adminClient, payload.country_id);

  let stateId = isUuid(payload.state_id) ? payload.state_id : null;
  if (!stateId) {
    const { data: dist } = await adminClient.from('location_districts').select('state_id').eq('id', payload.district_id).maybeSingle();
    stateId = dist?.state_id || null;
  }

  // Try Migration 20 schema first
  const v20Row = {
    country_id: countryId,
    state_id: stateId,
    district_id: payload.district_id,
    subdistrict_id: isUuid(payload.subdistrict_id) ? payload.subdistrict_id : null,
    block_id: isUuid(payload.block_id) ? payload.block_id : null,
    settlement_code: settlementCode,
    settlement_name: name,
    settlement_type: settlementType,
    name_normalized: nameNorm,
    is_active: true
  };
  let res = await adminClient.from('location_settlements').insert([v20Row]).select().single();

  if (res.error && isSchemaColumnOrTableError(res.error)) {
    const v05Row = {
      district_id: payload.district_id,
      subdistrict_id: isUuid(payload.subdistrict_id) ? payload.subdistrict_id : null,
      block_id: isUuid(payload.block_id) ? payload.block_id : null,
      name,
      pincode: pinCode || null,
      settlement_type: ['CITY', 'TOWN', 'VILLAGE'].includes(settlementType) ? settlementType : 'VILLAGE'
    };
    res = await adminClient.from('location_settlements').insert([v05Row]).select().single();
  }

  if (res.error) throw new Error(res.error.message || 'Failed to create settlement.');

  await logLocationHistory(adminClient, {
    location_type: 'SETTLEMENT',
    location_id: res.data.id,
    change_type: 'CREATED',
    new_values: { name, district_id: payload.district_id, settlement_type: settlementType, pin_code: pinCode || null },
    reason: payload.change_reason || 'Created via Location Master',
    changed_by: actor.user?.id || null
  });

  return mapSettlementRow(res.data);
}

export async function updateSettlementCentral(id, payload) {
  const actor = await requireMasterAdmin();
  if (!isUuid(id)) throw new Error('Valid Settlement ID is required.');
  const adminClient = getAdminClient();
  const name = payload.settlement_name !== undefined ? String(payload.settlement_name).trim() : undefined;
  const settlementType = payload.settlement_type !== undefined ? sanitizeSettlementType(payload.settlement_type) : undefined;
  const pinCode = (payload.pin_code !== undefined || payload.pincode !== undefined)
    ? normalizePinCode(payload.pin_code ?? payload.pincode ?? '')
    : undefined;
  if (pinCode && pinCode.length !== 6) throw new Error('PIN code must be exactly 6 digits.');

  const { data: existing } = await adminClient.from('location_settlements').select('*').eq('id', id).maybeSingle();

  const v20Patch = {};
  if (name) {
    v20Patch.settlement_name = name;
    v20Patch.name_normalized = await normalizeLocationText(name);
  }
  if (payload.settlement_code !== undefined) v20Patch.settlement_code = String(payload.settlement_code).trim().toUpperCase();
  if (settlementType) v20Patch.settlement_type = settlementType;
  if (payload.subdistrict_id !== undefined) v20Patch.subdistrict_id = isUuid(payload.subdistrict_id) ? payload.subdistrict_id : null;
  if (payload.block_id !== undefined) v20Patch.block_id = isUuid(payload.block_id) ? payload.block_id : null;

  let res = await adminClient.from('location_settlements').update(v20Patch).eq('id', id).select().single();
  if (res.error && isSchemaColumnOrTableError(res.error)) {
    const v05Patch = {};
    if (name) v05Patch.name = name;
    if (pinCode !== undefined) v05Patch.pincode = pinCode || null;
    if (settlementType) v05Patch.settlement_type = ['CITY', 'TOWN', 'VILLAGE'].includes(settlementType) ? settlementType : 'VILLAGE';
    if (payload.subdistrict_id !== undefined) v05Patch.subdistrict_id = isUuid(payload.subdistrict_id) ? payload.subdistrict_id : null;
    if (payload.block_id !== undefined) v05Patch.block_id = isUuid(payload.block_id) ? payload.block_id : null;
    res = await adminClient.from('location_settlements').update(v05Patch).eq('id', id).select().single();
  }
  if (res.error) throw new Error(res.error.message || 'Failed to update settlement.');

  await logLocationHistory(adminClient, {
    location_type: 'SETTLEMENT',
    location_id: id,
    change_type: 'CORRECTED',
    old_values: existing || null,
    new_values: res.data || null,
    reason: payload.change_reason || null,
    changed_by: actor.user?.id || null
  });
  return mapSettlementRow(res.data);
}

export async function deleteSettlementCentral(id) {
  const actor = await requireMasterAdmin();
  if (!isUuid(id)) throw new Error('Valid Settlement ID is required.');
  const adminClient = getAdminClient();
  const { data: existing } = await adminClient.from('location_settlements').select('*').eq('id', id).maybeSingle();
  const { error } = await adminClient.from('location_settlements').delete().eq('id', id);
  if (error) throw new Error(error.message);
  await logLocationHistory(adminClient, {
    location_type: 'SETTLEMENT',
    location_id: id,
    change_type: 'DEACTIVATED',
    old_values: existing || null,
    reason: 'Deleted via Location Master',
    changed_by: actor.user?.id || null
  });
  return true;
}

// 7. POST OFFICES & PIN CODES
export async function getPostOfficesCentral(pinCode, districtId = null, includeInactive = false) {
  await requireAuthenticatedUser();
  const cleanPin = normalizePinCode(pinCode);
  if (!cleanPin && !districtId) return [];
  const adminClient = getAdminClient();

  let q20 = adminClient
    .from('location_post_offices')
    .select('*, settlement:location_settlements(name), district:location_districts(name, state_id, state:location_states(name))')
    .order('post_office_name', { ascending: true });
  if (cleanPin) q20 = q20.ilike('pin_code', cleanPin.length === 6 ? cleanPin : `${cleanPin}%`);
  if (isUuid(districtId)) q20 = q20.eq('district_id', districtId);
  let res = await q20.limit(200);

  if (res.error && isSchemaColumnOrTableError(res.error)) {
    let q05 = adminClient
      .from('location_post_offices')
      .select('*, district:location_districts(name, state_id, state:location_states(name))')
      .order('office_name', { ascending: true });
    if (cleanPin) q05 = q05.ilike('pincode', cleanPin.length === 6 ? cleanPin : `${cleanPin}%`);
    if (isUuid(districtId)) q05 = q05.eq('district_id', districtId);
    res = await q05.limit(200);
  }

  if (res.error) return [];
  const mapped = (res.data || []).map(mapPostOfficeRow);
  return includeInactive ? mapped : mapped.filter(item => item.is_active !== false);
}

export async function createPostOfficeCentral(payload) {
  const actor = await requireMasterAdmin();
  const adminClient = getAdminClient();
  const name = String(payload?.post_office_name || payload?.office_name || '').trim();
  const pinCode = normalizePinCode(payload?.pin_code || payload?.pincode || '');
  if (!name) throw new Error('Post Office name is required.');
  if (pinCode.length !== 6) throw new Error('PIN code must be exactly 6 digits.');
  if (!isUuid(payload?.district_id)) throw new Error('Valid District is required.');

  const nameNorm = await normalizeLocationText(name);
  const countryId = await resolveDefaultCountryId(adminClient, payload.country_id);
  let stateId = isUuid(payload.state_id) ? payload.state_id : null;
  if (!stateId) {
    const { data: dist } = await adminClient.from('location_districts').select('state_id').eq('id', payload.district_id).maybeSingle();
    stateId = dist?.state_id || null;
  }

  let res = await adminClient.from('location_post_offices').insert([{
    country_id: countryId,
    state_id: stateId,
    district_id: payload.district_id,
    settlement_id: isUuid(payload.settlement_id) ? payload.settlement_id : null,
    pin_code: pinCode,
    post_office_name: name,
    post_office_type: payload.post_office_type || null,
    delivery_status: payload.delivery_status || null,
    name_normalized: nameNorm,
    is_active: true
  }]).select().single();

  if (res.error && isSchemaColumnOrTableError(res.error)) {
    res = await adminClient.from('location_post_offices').insert([{
      district_id: payload.district_id,
      office_name: name,
      pincode: pinCode
    }]).select().single();
  }

  if (res.error) throw new Error(res.error.message || 'Failed to create post office.');

  await logLocationHistory(adminClient, {
    location_type: 'POST_OFFICE',
    location_id: res.data.id,
    change_type: 'CREATED',
    new_values: { name, pin_code: pinCode, district_id: payload.district_id },
    reason: payload.change_reason || 'Created via Location Master',
    changed_by: actor.user?.id || null
  });
  return mapPostOfficeRow(res.data);
}

export async function updatePostOfficeCentral(id, payload) {
  const actor = await requireMasterAdmin();
  if (!isUuid(id)) throw new Error('Valid Post Office ID is required.');
  const adminClient = getAdminClient();
  const name = payload.post_office_name !== undefined || payload.office_name !== undefined
    ? String(payload.post_office_name ?? payload.office_name ?? '').trim()
    : undefined;
  const pinCode = (payload.pin_code !== undefined || payload.pincode !== undefined)
    ? normalizePinCode(payload.pin_code ?? payload.pincode ?? '')
    : undefined;
  if (pinCode !== undefined && pinCode.length !== 6) throw new Error('PIN code must be exactly 6 digits.');

  const { data: existing } = await adminClient.from('location_post_offices').select('*').eq('id', id).maybeSingle();
  const v20Patch = {};
  if (name) {
    v20Patch.post_office_name = name;
    v20Patch.name_normalized = await normalizeLocationText(name);
  }
  if (pinCode) v20Patch.pin_code = pinCode;
  if (payload.post_office_type !== undefined) v20Patch.post_office_type = payload.post_office_type || null;
  if (payload.delivery_status !== undefined) v20Patch.delivery_status = payload.delivery_status || null;
  if (payload.settlement_id !== undefined) v20Patch.settlement_id = isUuid(payload.settlement_id) ? payload.settlement_id : null;

  let res = await adminClient.from('location_post_offices').update(v20Patch).eq('id', id).select().single();
  if (res.error && isSchemaColumnOrTableError(res.error)) {
    const v05Patch = {};
    if (name) v05Patch.office_name = name;
    if (pinCode) v05Patch.pincode = pinCode;
    res = await adminClient.from('location_post_offices').update(v05Patch).eq('id', id).select().single();
  }
  if (res.error) throw new Error(res.error.message || 'Failed to update post office.');

  await logLocationHistory(adminClient, {
    location_type: 'POST_OFFICE',
    location_id: id,
    change_type: 'CORRECTED',
    old_values: existing || null,
    new_values: res.data || null,
    reason: payload.change_reason || null,
    changed_by: actor.user?.id || null
  });
  return mapPostOfficeRow(res.data);
}

export async function deletePostOfficeCentral(id) {
  const actor = await requireMasterAdmin();
  if (!isUuid(id)) throw new Error('Valid Post Office ID is required.');
  const adminClient = getAdminClient();
  const { data: existing } = await adminClient.from('location_post_offices').select('*').eq('id', id).maybeSingle();
  const { error } = await adminClient.from('location_post_offices').delete().eq('id', id);
  if (error) throw new Error(error.message);
  await logLocationHistory(adminClient, {
    location_type: 'POST_OFFICE',
    location_id: id,
    change_type: 'DEACTIVATED',
    old_values: existing || null,
    reason: 'Deleted via Location Master',
    changed_by: actor.user?.id || null
  });
  return true;
}

// Count each shared LGD code once nationally without fetching all block records.
async function activeBlockCount(db) {
  const codes = locationLgdIndia.source.sharedBlockCodes.map(String);
  const [total, shared] = await Promise.all([
    db.from('location_blocks').select('id', { count: 'exact', head: true }).eq('status', 'ACTIVE'),
    db.from('location_blocks').select('code').eq('status', 'ACTIVE').in('code', codes)
  ]);
  if (total.error || shared.error) throw new Error('Unable to count development blocks.');
  return total.count - shared.data.length + new Set(shared.data.map(row => row.code)).size;
}

// 8. LOCATION EXPLORER & SUMMARY STATS
export async function getLocationExplorer(filters = {}, page = 1, limit = 20) {
  const actor = await requireAuthenticatedUser();
  const adminClient = getAdminClient();

  const [
    totalZones,
    { count: totalStates },
    { count: totalDistricts },
    { count: totalSubdistricts },
    totalBlocks,
    { count: totalSettlements },
    { count: totalPostOffices },
    pendingRequests
  ] = await Promise.all([
    (async () => {
      try {
        let zq = adminClient.from('location_zones').select('*', { count: 'exact', head: true });
        if (!actor.isMaster && isUuid(actor.tenantId)) {
          zq = zq.or(`tenant_id.is.null,tenant_id.eq.${actor.tenantId}`);
        }
        const res = await zq;
        return res.error ? 0 : (res.count || 0);
      } catch {
        return 0;
      }
    })(),
    adminClient.from('location_states').select('*', { count: 'exact', head: true }).eq('status', 'ACTIVE'),
    adminClient.from('location_districts').select('*', { count: 'exact', head: true }).eq('status', 'ACTIVE'),
    adminClient.from('location_subdistricts').select('*', { count: 'exact', head: true }).eq('status', 'ACTIVE'),
    activeBlockCount(adminClient),
    adminClient.from('location_settlements').select('*', { count: 'exact', head: true }),
    adminClient.from('location_post_offices').select('*', { count: 'exact', head: true }),
    (async () => {
      try {
        const res = await adminClient.from('location_requests').select('*', { count: 'exact', head: true }).eq('request_status', 'PENDING');
        if (!res.error) return res.count || 0;
        const fb = await adminClient.from('location_requests').select('*', { count: 'exact', head: true }).in('status', ['pending', 'PENDING']);
        return fb.error ? 0 : (fb.count || 0);
      } catch (_) {
        return 0;
      }
    })()
  ]);

  let query = adminClient
    .from('location_districts')
    .select('id, code, name, status, state_id, state:location_states(name)', { count: 'exact' })
    .eq('status', 'ACTIVE');

  if (filters.state_id && isUuid(filters.state_id)) {
    query = query.eq('state_id', filters.state_id);
  }
  if (filters.search) {
    const norm = await normalizeLocationText(filters.search);
    query = query.ilike('name', `%${norm}%`);
  }

  const fromIndex = (page - 1) * limit;
  const toIndex = fromIndex + limit - 1;
  const { data, count } = await query.range(fromIndex, toIndex).order('name', { ascending: true });

  const formattedRows = (data || []).map(d => {
    const { first: shortCode, second: lgdCode } = splitCodePair(d.code);
    const isActive = normalizeActiveFlag(d);
    return {
      id: d.id,
      district_name: d.name,
      district_code: shortCode,
      official_code: lgdCode,
      lgd_code: lgdCode,
      short_name: shortCode,
      is_active: isActive,
      status: isActive ? 'ACTIVE' : 'INACTIVE',
      state: d.state ? { state_name: d.state.name } : null
    };
  });

  return {
    summary: {
      totalZones: totalZones || 0,
      totalStates: totalStates || 0,
      totalDistricts: totalDistricts || 0,
      totalSubdistricts: totalSubdistricts || 0,
      totalBlocks: totalBlocks || 0,
      totalSettlements: totalSettlements || 0,
      totalPostOffices: totalPostOffices || 0,
      pendingRequests: pendingRequests || 0
    },
    rows: formattedRows,
    totalCount: count || 0,
    page,
    limit
  };
}

// 9. LOCATION ZONES (MULTI-LEVEL: STATE / DISTRICT / TEHSIL / BLOCK)
function buildZoneMappingRows(zoneId, payload = {}) {
  const dedupe = (arr) => Array.from(new Set((Array.isArray(arr) ? arr : []).filter(isUuid)));
  const stateIds = dedupe(payload.state_ids);
  const districtIds = dedupe(payload.district_ids);
  const subdistrictIds = dedupe(payload.subdistrict_ids);
  const blockIds = dedupe(payload.block_ids);

  const rows = [
    ...stateIds.map(id => ({ zone_id: zoneId, state_id: id, district_id: null, subdistrict_id: null, block_id: null })),
    ...districtIds.map(id => ({ zone_id: zoneId, state_id: null, district_id: id, subdistrict_id: null, block_id: null })),
    ...subdistrictIds.map(id => ({ zone_id: zoneId, state_id: null, district_id: null, subdistrict_id: id, block_id: null })),
    ...blockIds.map(id => ({ zone_id: zoneId, state_id: null, district_id: null, subdistrict_id: null, block_id: id }))
  ];
  return { rows, stateIds, districtIds, subdistrictIds, blockIds };
}

export async function getZonesCentral(includeInactive = true) {
  const actor = await requireAuthenticatedUser();
  const adminClient = getAdminClient();
  let q = adminClient.from('location_zones').select('*').order('zone_name', { ascending: true });
  if (!actor.isMaster && isUuid(actor.tenantId)) {
    q = q.or(`tenant_id.is.null,tenant_id.eq.${actor.tenantId}`);
  }
  const { data: zones, error } = await q;
  if (error) {
    if (isMissingTableError(error)) {
      return { rows: [], available: false, message: 'Run migrations/79_location_zones.sql in Supabase SQL Editor to enable Zones.' };
    }
    return { rows: [], available: false, message: error.message };
  }

  const zoneIds = (zones || []).map(z => z.id);
  const mapByZone = new Map();
  const allDistIds = new Set();
  const allSubIds = new Set();
  const allBlkIds = new Set();

  if (zoneIds.length > 0) {
    let mRes = await adminClient
      .from('location_zone_mappings')
      .select('zone_id, state_id, district_id, subdistrict_id, block_id')
      .in('zone_id', zoneIds);

    // Schema tolerance if earlier draft migration lacks subdistrict_id/block_id
    if (mRes.error && isSchemaColumnOrTableError(mRes.error)) {
      mRes = await adminClient
        .from('location_zone_mappings')
        .select('zone_id, state_id, district_id')
        .in('zone_id', zoneIds);
    }

    (mRes.data || []).forEach(m => {
      if (!mapByZone.has(m.zone_id)) {
        mapByZone.set(m.zone_id, { state_ids: [], district_ids: [], subdistrict_ids: [], block_ids: [] });
      }
      const bucket = mapByZone.get(m.zone_id);
      if (m.block_id) {
        bucket.block_ids.push(m.block_id);
        allBlkIds.add(m.block_id);
      } else if (m.subdistrict_id) {
        bucket.subdistrict_ids.push(m.subdistrict_id);
        allSubIds.add(m.subdistrict_id);
      } else if (m.district_id) {
        bucket.district_ids.push(m.district_id);
        allDistIds.add(m.district_id);
      } else if (m.state_id) {
        bucket.state_ids.push(m.state_id);
      }
    });
  }

  // Batch fetch readable names for mapped Districts / Tehsils / Blocks
  const [distRows, subRows, blkRows] = await Promise.all([
    allDistIds.size > 0 ? adminClient.from('location_districts').select('id, name').in('id', Array.from(allDistIds)) : { data: [] },
    allSubIds.size > 0 ? adminClient.from('location_subdistricts').select('id, name').in('id', Array.from(allSubIds)) : { data: [] },
    allBlkIds.size > 0 ? adminClient.from('location_blocks').select('id, name').in('id', Array.from(allBlkIds)) : { data: [] }
  ]);

  const distNameMap = Object.fromEntries((distRows.data || []).map(r => [r.id, r.name]));
  const subNameMap = Object.fromEntries((subRows.data || []).map(r => [r.id, r.name]));
  const blkNameMap = Object.fromEntries((blkRows.data || []).map(r => [r.id, r.name]));

  const rows = (zones || [])
    .map(z => {
      const m = mapByZone.get(z.id) || { state_ids: [], district_ids: [], subdistrict_ids: [], block_ids: [] };
      const isActive = normalizeActiveFlag(z);
      const coverageParts = [];
      if (m.state_ids.length) coverageParts.push(`${m.state_ids.length} state(s)`);
      if (m.district_ids.length) coverageParts.push(`${m.district_ids.length} district(s)`);
      if (m.subdistrict_ids.length) coverageParts.push(`${m.subdistrict_ids.length} tehsil(s)`);
      if (m.block_ids.length) coverageParts.push(`${m.block_ids.length} block(s)`);

      return {
        ...z,
        is_global: z.tenant_id === null,
        state_ids: m.state_ids,
        district_ids: m.district_ids,
        subdistrict_ids: m.subdistrict_ids,
        block_ids: m.block_ids,
        district_labels: Object.fromEntries(m.district_ids.map(id => [id, distNameMap[id] || id])),
        subdistrict_labels: Object.fromEntries(m.subdistrict_ids.map(id => [id, subNameMap[id] || id])),
        block_labels: Object.fromEntries(m.block_ids.map(id => [id, blkNameMap[id] || id])),
        mapped_state_count: m.state_ids.length,
        mapped_district_count: m.district_ids.length,
        mapped_subdistrict_count: m.subdistrict_ids.length,
        mapped_block_count: m.block_ids.length,
        coverage_summary: coverageParts.join(' · ') || 'No locations mapped',
        is_active: isActive,
        status: isActive ? 'ACTIVE' : 'INACTIVE'
      };
    })
    .filter(z => includeInactive || z.is_active);

  return { rows, available: true, message: '' };
}

export async function createZoneCentral(payload = {}) {
  const actor = await requireAdminUser({ allowModuleKeys: ['location_master', 'settings'], requireWrite: true });
  const adminClient = getAdminClient();
  const zoneName = String(payload.zone_name || '').trim();
  if (!zoneName) throw new Error('Zone name is required.');
  const zoneCode = String(payload.zone_code || zoneName.replace(/[^a-zA-Z0-9]+/g, '_')).trim().toUpperCase().slice(0, 32);
  // Only Master Admin may create Global Zones (tenant_id = NULL)
  const isGlobal = Boolean(actor.isMaster && payload.is_global === true);
  const tenantId = isGlobal ? null : resolveScopedTenantId(actor, payload.tenant_id);

  const { data: zone, error } = await adminClient
    .from('location_zones')
    .insert([{
      tenant_id: tenantId,
      zone_code: zoneCode,
      zone_name: zoneName,
      description: String(payload.description || '').trim() || null,
      status: 'ACTIVE',
      created_by: actor.user?.id || null
    }])
    .select()
    .single();
  if (error) throw new Error(error.message);

  const { rows: mapRows, stateIds, districtIds, subdistrictIds, blockIds } = buildZoneMappingRows(zone.id, payload);
  if (mapRows.length > 0) {
    const { error: mapErr } = await adminClient.from('location_zone_mappings').insert(mapRows);
    if (mapErr) {
      if (isSchemaColumnOrTableError(mapErr)) {
        throw new Error('Re-run migrations/79_location_zones.sql in Supabase SQL Editor to enable District / Tehsil / Block zone mappings.');
      }
      throw new Error(mapErr.message);
    }
  }

  await logLocationHistory(adminClient, {
    location_type: 'ZONE',
    location_id: zone.id,
    change_type: 'CREATED',
    new_values: { zone_code: zone.zone_code, zone_name: zone.zone_name, states: stateIds.length, districts: districtIds.length, tehsils: subdistrictIds.length, blocks: blockIds.length },
    reason: payload.change_reason || 'Created via Location Master',
    changed_by: actor.user?.id || null
  });

  return {
    ...zone,
    is_global: zone.tenant_id === null,
    state_ids: stateIds,
    district_ids: districtIds,
    subdistrict_ids: subdistrictIds,
    block_ids: blockIds,
    mapped_state_count: stateIds.length,
    mapped_district_count: districtIds.length,
    mapped_subdistrict_count: subdistrictIds.length,
    mapped_block_count: blockIds.length,
    is_active: true,
    status: 'ACTIVE'
  };
}

export async function updateZoneCentral(id, payload = {}) {
  const actor = await requireAdminUser({ allowModuleKeys: ['location_master', 'settings'], requireWrite: true });
  if (!isUuid(id)) throw new Error('Valid Zone ID is required.');
  const adminClient = getAdminClient();

  const { data: existing } = await adminClient.from('location_zones').select('*').eq('id', id).maybeSingle();
  if (!existing) throw new Error('Zone not found.');
  if (!actor.isMaster) {
    if (!existing.tenant_id) {
      throw new Error('Only Master Admin can edit a Global Zone.');
    }
    if (existing.tenant_id !== actor.tenantId) {
      throw new Error('You do not have permission to edit another tenant zone.');
    }
  }

  const patch = { updated_at: new Date().toISOString() };
  if (payload.zone_name && String(payload.zone_name).trim()) patch.zone_name = String(payload.zone_name).trim();
  if (payload.zone_code && String(payload.zone_code).trim()) patch.zone_code = String(payload.zone_code).trim().toUpperCase().slice(0, 32);
  if (payload.description !== undefined) patch.description = String(payload.description || '').trim() || null;
  if (actor.isMaster && typeof payload.is_global === 'boolean') {
    patch.tenant_id = payload.is_global ? null : (existing.tenant_id || resolveScopedTenantId(actor, payload.tenant_id));
  }

  const { data: zone, error } = await adminClient.from('location_zones').update(patch).eq('id', id).select().single();
  if (error) throw new Error(error.message);

  const hasMappings = ['state_ids', 'district_ids', 'subdistrict_ids', 'block_ids'].some(k => Array.isArray(payload[k]));
  let mappingInfo = { stateIds: [], districtIds: [], subdistrictIds: [], blockIds: [] };

  if (hasMappings) {
    const built = buildZoneMappingRows(id, payload);
    mappingInfo = built;
    const { error: delErr } = await adminClient.from('location_zone_mappings').delete().eq('zone_id', id);
    if (delErr) throw new Error(delErr.message);
    if (built.rows.length > 0) {
      const { error: mapErr } = await adminClient.from('location_zone_mappings').insert(built.rows);
      if (mapErr) {
        if (isSchemaColumnOrTableError(mapErr)) {
          throw new Error('Re-run migrations/79_location_zones.sql in Supabase SQL Editor to enable District / Tehsil / Block zone mappings.');
        }
        throw new Error(mapErr.message);
      }
    }
  }

  await logLocationHistory(adminClient, {
    location_type: 'ZONE',
    location_id: id,
    change_type: 'CORRECTED',
    old_values: { zone_code: existing.zone_code, zone_name: existing.zone_name },
    new_values: { zone_code: zone.zone_code, zone_name: zone.zone_name, states: mappingInfo.stateIds.length, districts: mappingInfo.districtIds.length, tehsils: mappingInfo.subdistrictIds.length, blocks: mappingInfo.blockIds.length },
    reason: payload.change_reason || null,
    changed_by: actor.user?.id || null
  });

  const isActive = normalizeActiveFlag(zone);
  return {
    ...zone,
    is_global: zone.tenant_id === null,
    state_ids: mappingInfo.stateIds,
    district_ids: mappingInfo.districtIds,
    subdistrict_ids: mappingInfo.subdistrictIds,
    block_ids: mappingInfo.blockIds,
    mapped_state_count: mappingInfo.stateIds.length,
    mapped_district_count: mappingInfo.districtIds.length,
    mapped_subdistrict_count: mappingInfo.subdistrictIds.length,
    mapped_block_count: mappingInfo.blockIds.length,
    is_active: isActive,
    status: isActive ? 'ACTIVE' : 'INACTIVE'
  };
}

export async function deleteZoneCentral(id) {
  const actor = await requireAdminUser({ allowModuleKeys: ['location_master', 'settings'], requireWrite: true });
  if (!isUuid(id)) throw new Error('Valid Zone ID is required.');
  const adminClient = getAdminClient();
  const { data: existing } = await adminClient.from('location_zones').select('*').eq('id', id).maybeSingle();
  if (!existing) throw new Error('Zone not found.');
  if (!actor.isMaster) {
    if (!existing.tenant_id) {
      throw new Error('Only Master Admin can delete a Global Zone.');
    }
    if (existing.tenant_id !== actor.tenantId) {
      throw new Error('You do not have permission to delete another tenant zone.');
    }
  }
  const { error } = await adminClient.from('location_zones').delete().eq('id', id);
  if (error) throw new Error(error.message);
  await logLocationHistory(adminClient, {
    location_type: 'ZONE',
    location_id: id,
    change_type: 'DEACTIVATED',
    old_values: { zone_code: existing.zone_code, zone_name: existing.zone_name },
    reason: 'Deleted zone via Location Master',
    changed_by: actor.user?.id || null
  });
  return true;
}

// 9. GLOBAL READ-ONLY LOCATION SEARCH (for Territory / Field-Based chip picker)
export async function searchLocationMasterGlobal(searchText = '', options = {}) {
  await requireAuthenticatedUser();
  const raw = String(searchText || '').trim();
  const levelFilter = String(options?.level || 'ALL').toUpperCase();
  const maxPerLevel = Math.min(Math.max(Number(options?.limit) || 15, 5), 30);

  if (!raw || raw.length < 2) {
    if (levelFilter === 'STATE' || levelFilter === 'ALL') {
      try {
        const adminClient = getAdminClient();
        const { data: states } = await adminClient
          .from('location_states')
          .select('id, code, name, status')
          .eq('status', 'ACTIVE')
          .order('name', { ascending: true })
          .limit(maxPerLevel);
        return (states || []).map(s => {
          const shortCode = String(s.code || '').split('|')[0] || '';
          return {
            key: `state:${s.id}`,
            level: 'STATE',
            id: s.id,
            label: s.name || '',
            sublabel: shortCode ? `State · ${shortCode}` : 'State',
            state: s.name || '',
            district: '',
            code: shortCode,
            pinCode: ''
          };
        });
      } catch (_) {
        return [];
      }
    }
    return [];
  }

  const adminClient = getAdminClient();
  const norm = await normalizeLocationText(raw);
  const safeLike = `%${norm.replace(/[%_,()]/g, '')}%`;
  const isDigits = /^\d{3,6}$/.test(raw);
  const want = (lvl) => levelFilter === 'ALL' || levelFilter === lvl;

  const tasks = [];

  if (want('STATE') && !isDigits) {
    tasks.push((async () => {
      try {
        const { data } = await adminClient
          .from('location_states')
          .select('id, code, name')
          .ilike('name', safeLike)
          .eq('status', 'ACTIVE')
          .order('name', { ascending: true })
          .limit(maxPerLevel);
        return (data || []).map(s => {
          const shortCode = String(s.code || '').split('|')[0] || '';
          return {
            key: `state:${s.id}`,
            level: 'STATE',
            id: s.id,
            label: s.name || '',
            sublabel: shortCode ? `State · ${shortCode}` : 'State',
            state: s.name || '',
            district: '',
            code: shortCode,
            pinCode: ''
          };
        });
      } catch (_) {
        return [];
      }
    })());
  }

  if (want('DISTRICT') && !isDigits) {
    tasks.push((async () => {
      try {
        const { data } = await adminClient
          .from('location_districts')
          .select('id, code, name, state:location_states(name)')
          .ilike('name', safeLike)
          .eq('status', 'ACTIVE')
          .order('name', { ascending: true })
          .limit(maxPerLevel);
        return (data || []).map(d => {
          const shortCode = String(d.code || '').split('|')[0] || '';
          const stateName = d.state?.name || '';
          return {
            key: `district:${d.id}`,
            level: 'DISTRICT',
            id: d.id,
            label: d.name || '',
            sublabel: [stateName, shortCode].filter(Boolean).join(' · ') || 'District',
            state: stateName,
            district: d.name || '',
            code: shortCode,
            pinCode: ''
          };
        });
      } catch (_) {
        return [];
      }
    })());
  }

  if ((want('SUBDISTRICT') || want('CITY')) && !isDigits) {
    tasks.push((async () => {
      try {
        const { data } = await adminClient
          .from('location_subdistricts')
          .select('id, code, name, district:location_districts(name, state:location_states(name))')
          .ilike('name', safeLike)
          .eq('status', 'ACTIVE')
          .order('name', { ascending: true })
          .limit(maxPerLevel);
        return (data || []).map(sd => {
          const shortCode = String(sd.code || '').split('|')[0] || '';
          const distName = sd.district?.name || '';
          const stateName = sd.district?.state?.name || '';
          return {
            key: `subdistrict:${sd.id}`,
            level: 'SUBDISTRICT',
            id: sd.id,
            label: sd.name || '',
            sublabel: [distName, stateName].filter(Boolean).join(', ') || 'Tehsil / Sub-District',
            state: stateName,
            district: distName,
            code: shortCode,
            pinCode: ''
          };
        });
      } catch (_) {
        return [];
      }
    })());
  }

  if (levelFilter === 'BLOCK' && !isDigits) {
    tasks.push((async () => {
      const { data } = await adminClient.from('location_blocks')
        .select('id, code, name, district:location_districts(name, state:location_states(name))')
        .eq('status', 'ACTIVE').ilike('name', safeLike).order('name').limit(maxPerLevel);
      return (data || []).map(row => {
        const district = row.district?.name || '';
        const state = row.district?.state?.name || '';
        return {
          key: 'block:' + row.id, level: 'BLOCK', id: row.id, label: row.name,
          sublabel: [district, state].filter(Boolean).join(', '), state, district,
          code: splitCodeParts(row.code)[0] || '', pinCode: ''
        };
      });
    })());
  }

  if ((want('SETTLEMENT') || want('CITY')) && !isDigits) {
    tasks.push((async () => {
      try {
        let res = await adminClient
          .from('location_settlements')
          .select('id, name, district:location_districts(name, state:location_states(name))')
          .ilike('name', safeLike)
          .order('name', { ascending: true })
          .limit(maxPerLevel);
        if (res.error && isSchemaColumnOrTableError(res.error)) {
          res = await adminClient
            .from('location_settlements')
            .select('id, settlement_name, settlement_type, district:location_districts(name, state:location_states(name))')
            .ilike('name_normalized', safeLike)
            .order('settlement_name', { ascending: true })
            .limit(maxPerLevel);
        }
        return (res.data || []).map(st => {
          const distName = st.district?.name || '';
          const stateName = st.district?.state?.name || '';
          return {
            key: `settlement:${st.id}`,
            level: 'SETTLEMENT',
            id: st.id,
            label: st.name || st.settlement_name || '',
            sublabel: [st.settlement_type, distName, stateName].filter(Boolean).join(' · ') || 'City / Village',
            state: stateName,
            district: distName,
            code: '',
            pinCode: ''
          };
        });
      } catch (_) {
        return [];
      }
    })());
  }

  if (want('PINCODE') && (isDigits || levelFilter === 'PINCODE')) {
    tasks.push((async () => {
      try {
        let query = adminClient
          .from('location_post_offices')
          .select('id, pin_code, post_office_name, settlement:location_settlements(name)')
          .eq('is_active', true);
        if (isDigits) {
          query = query.ilike('pin_code', `${raw}%`);
        } else {
          query = query.ilike('post_office_name', safeLike);
        }
        const { data } = await query.order('pin_code', { ascending: true }).limit(maxPerLevel);
        return (data || []).map(po => {
          const settlementName = po.settlement?.name || po.settlement?.settlement_name || '';
          return {
            key: `pincode:${po.id}`,
            level: 'PINCODE',
            id: po.id,
            label: `${po.pin_code || ''}${po.post_office_name ? ` — ${po.post_office_name}` : ''}`,
            sublabel: settlementName || 'PIN Code / Post Office',
            state: '',
            district: '',
            code: String(po.pin_code || ''),
            pinCode: String(po.pin_code || '')
          };
        });
      } catch (_) {
        return [];
      }
    })());
  }

  const buckets = await Promise.all(tasks);
  return buckets.flat();
}

// 10. LOCATION ALIAS RESOLVER & CRUD
export async function getLocationAliasesCentral(search = '', includeInactive = true) {
  await requireAuthenticatedUser();
  const adminClient = getAdminClient();
  const { data, error } = await adminClient.from('location_aliases').select('*').limit(500);
  if (error) {
    if (isMissingTableError(error)) return [];
    throw new Error(error.message);
  }
  const term = String(search || '').trim().toLowerCase();
  return (data || [])
    .map(mapAliasRow)
    .filter(a => (includeInactive || a.is_active) && (!term || a.alias_name.toLowerCase().includes(term) || a.official_name.toLowerCase().includes(term) || a.location_type.toLowerCase().includes(term)))
    .sort((a, b) => a.alias_name.localeCompare(b.alias_name));
}

export async function createLocationAliasCentral(payload) {
  const actor = await requireMasterAdmin();
  const adminClient = getAdminClient();
  const aliasName = String(payload?.alias_name || payload?.raw_alias || '').trim();
  const officialName = String(payload?.official_name || '').trim();
  const locationType = String(payload?.location_type || 'DISTRICT').trim().toUpperCase();
  const targetId = isUuid(payload?.canonical_location_id || payload?.target_district_id)
    ? (payload.canonical_location_id || payload.target_district_id)
    : null;

  if (!aliasName) throw new Error('Alias name is required.');
  if (!VALID_ALIAS_TYPES.has(locationType)) throw new Error('Invalid location type for alias.');
  const aliasNorm = await normalizeLocationText(aliasName);

  // Try Migration 05_06 schema first if official_name is given, otherwise Migration 20
  let res = await adminClient.from('location_aliases').insert([{
    raw_alias: aliasName,
    official_name: officialName || aliasName,
    target_district_id: locationType === 'DISTRICT' ? targetId : null,
    status: 'ACTIVE'
  }]).select().single();

  if (res.error && isSchemaColumnOrTableError(res.error)) {
    if (!targetId) throw new Error('Canonical Location ID is required for alias mapping.');
    res = await adminClient.from('location_aliases').insert([{
      alias_name: aliasName,
      alias_normalized: aliasNorm,
      location_type: locationType,
      canonical_location_id: targetId,
      source: payload.source || 'ADMIN',
      language_code: payload.language_code || 'en',
      is_active: true,
      approved_by: actor.user?.id || null,
      approved_at: new Date().toISOString(),
      created_by: actor.user?.id || null
    }]).select().single();
  }

  if (res.error) throw new Error(res.error.message || 'Failed to create alias.');

  await logLocationHistory(adminClient, {
    location_type: 'ALIAS',
    location_id: res.data.id,
    change_type: 'CREATED',
    new_values: { alias_name: aliasName, official_name: officialName || aliasName, location_type: locationType, canonical_location_id: targetId },
    reason: payload.change_reason || 'Alias created via Location Master',
    changed_by: actor.user?.id || null
  });
  return mapAliasRow(res.data);
}

export async function updateLocationAliasCentral(id, payload) {
  const actor = await requireMasterAdmin();
  if (!isUuid(id)) throw new Error('Valid Alias ID is required.');
  const adminClient = getAdminClient();
  const aliasName = String(payload?.alias_name || payload?.raw_alias || '').trim();
  const officialName = String(payload?.official_name || '').trim();
  const targetId = isUuid(payload?.canonical_location_id || payload?.target_district_id)
    ? (payload.canonical_location_id || payload.target_district_id)
    : null;
  if (!aliasName) throw new Error('Alias name is required.');

  const { data: existing } = await adminClient.from('location_aliases').select('*').eq('id', id).maybeSingle();
  let res = await adminClient.from('location_aliases').update({
    raw_alias: aliasName,
    official_name: officialName || aliasName,
    ...(targetId ? { target_district_id: targetId } : {})
  }).eq('id', id).select().single();

  if (res.error && isSchemaColumnOrTableError(res.error)) {
    const aliasNorm = await normalizeLocationText(aliasName);
    res = await adminClient.from('location_aliases').update({
      alias_name: aliasName,
      alias_normalized: aliasNorm,
      ...(targetId ? { canonical_location_id: targetId } : {})
    }).eq('id', id).select().single();
  }

  if (res.error) throw new Error(res.error.message || 'Failed to update alias.');

  await logLocationHistory(adminClient, {
    location_type: 'ALIAS',
    location_id: id,
    change_type: 'CORRECTED',
    old_values: existing || null,
    new_values: res.data || null,
    reason: payload.change_reason || null,
    changed_by: actor.user?.id || null
  });
  return mapAliasRow(res.data);
}

export async function deleteLocationAliasCentral(id) {
  const actor = await requireMasterAdmin();
  if (!isUuid(id)) throw new Error('Valid Alias ID is required.');
  const adminClient = getAdminClient();
  const { data: existing } = await adminClient.from('location_aliases').select('*').eq('id', id).maybeSingle();
  const { error } = await adminClient.from('location_aliases').delete().eq('id', id);
  if (error) throw new Error(error.message);
  await logLocationHistory(adminClient, {
    location_type: 'ALIAS',
    location_id: id,
    change_type: 'DEACTIVATED',
    old_values: existing || null,
    reason: 'Deleted alias via Location Master',
    changed_by: actor.user?.id || null
  });
  return true;
}

export async function resolveLocationAliasCentral(rawName, locationType = 'DISTRICT', parentId = null) {
  await requireAuthenticatedUser();
  if (!rawName) return null;
  const adminClient = getAdminClient();
  const norm = await normalizeLocationText(rawName);
  const typeUpper = String(locationType || 'DISTRICT').toUpperCase();

  // The legacy schema only stores district aliases. Scope these to the requested
  // state and do not let a district alias resolve a tehsil or block of the same name.
  const literal = String(rawName).trim().replace(/[%_]/g, '');
  if (!literal || !norm) return { matchType: 'NO_MATCH', id: null, name: null };
  const a05 = await adminClient
    .from('location_aliases')
    .select('target_district_id, official_name, raw_alias, status')
    .ilike('raw_alias', literal)
    .limit(1)
    .maybeSingle();

  if (typeUpper === 'DISTRICT' && !a05.error) {
    let alias = a05.data;
    if (!alias && literal.toLowerCase() !== norm) {
      const fallback = await adminClient.from('location_aliases')
        .select('target_district_id, official_name, status').ilike('raw_alias', norm).maybeSingle();
      alias = fallback.data;
    }
    if (alias && normalizeActiveFlag(alias)) {
      let target = adminClient.from('location_districts').select('id, name').eq('status', 'ACTIVE');
      target = alias.target_district_id ? target.eq('id', alias.target_district_id) : target.eq('name', alias.official_name);
      if (isUuid(parentId)) target = target.eq('state_id', parentId);
      const { data } = await target.limit(2);
      if (data?.length === 1) return { matchType: 'ALIAS_MATCH', id: data[0].id, name: data[0].name };
    }
  }

  if (a05.error && isSchemaColumnOrTableError(a05.error)) {
    const a20 = await adminClient
      .from('location_aliases')
      .select('canonical_location_id, alias_name, location_type, is_active')
      .ilike('alias_normalized', norm)
      .eq('location_type', typeUpper)
      .limit(1)
      .maybeSingle();
    if (!a20.error && a20.data && a20.data.is_active !== false) {
      return {
        matchType: 'ALIAS_MATCH',
        id: a20.data.canonical_location_id || null,
        name: a20.data.alias_name
      };
    }
  }

  // 2. Canonical Match by type (safe maybeSingle, no crash)
  const tableMap = {
    STATE: { table: 'location_states', nameCol: 'name', parentCol: null },
    DISTRICT: { table: 'location_districts', nameCol: 'name', parentCol: 'state_id' },
    SUBDISTRICT: { table: 'location_subdistricts', nameCol: 'name', parentCol: 'district_id' },
    BLOCK: { table: 'location_blocks', nameCol: 'name', parentCol: 'district_id' },
    SETTLEMENT: { table: 'location_settlements', nameCol: 'settlement_name', parentCol: 'district_id' }
  };
  const cfg = tableMap[typeUpper] || tableMap.DISTRICT;

  const lookup = term => {
    let q = adminClient.from(cfg.table).select('*').ilike(cfg.nameCol, term);
    if (typeUpper !== 'SETTLEMENT') q = q.eq('status', 'ACTIVE');
    if (cfg.parentCol && isUuid(parentId)) q = q.eq(cfg.parentCol, parentId);
    return q.limit(2).maybeSingle();
  };
  let cRes = await lookup(literal);
  if (!cRes.error && !cRes.data && literal.toLowerCase() !== norm) cRes = await lookup(norm);

  if (cRes.error && isSchemaColumnOrTableError(cRes.error) && typeUpper === 'SETTLEMENT') {
    let qAlt = adminClient.from('location_settlements').select('*').ilike('name', norm);
    if (isUuid(parentId)) qAlt = qAlt.eq('district_id', parentId);
    cRes = await qAlt.limit(1).maybeSingle();
  }

  if (cRes.data && normalizeActiveFlag(cRes.data)) {
    return {
      matchType: 'EXACT_MATCH',
      id: cRes.data.id,
      name: cRes.data.name || cRes.data.settlement_name || rawName.trim()
    };
  }

  return { matchType: 'NO_MATCH', id: null, name: null };
}

// 11. CHANGE HISTORY AUDIT VIEWER
export async function getLocationChangeHistoryCentral(filters = {}, page = 1, limit = 25) {
  await requireAuthenticatedUser();
  const adminClient = getAdminClient();
  const safePage = Math.max(1, Number(page) || 1);
  const safeLimit = Math.min(Math.max(1, Number(limit) || 25), 100);
  const from = (safePage - 1) * safeLimit;
  const to = from + safeLimit - 1;

  let q = adminClient.from('location_change_history').select('*', { count: 'exact' });
  if (filters.location_type && filters.location_type !== 'ALL') {
    q = q.eq('location_type', String(filters.location_type).toUpperCase());
  }
  if (filters.change_type && filters.change_type !== 'ALL') {
    q = q.eq('change_type', String(filters.change_type).toUpperCase());
  }
  if (filters.search && String(filters.search).trim()) {
    const safe = String(filters.search).trim().replace(/[%_,()]/g, '');
    q = q.ilike('reason', `%${safe}%`);
  }

  const { data, count, error } = await q.order('changed_at', { ascending: false }).range(from, to);
  if (error) {
    if (isMissingTableError(error)) {
      return { rows: [], totalCount: 0, available: false, message: 'location_change_history table is not migrated yet.' };
    }
    return { rows: [], totalCount: 0, available: false, message: error.message };
  }
  return { rows: data || [], totalCount: count || 0, available: true, page: safePage, limit: safeLimit };
}

// 12. LOCATION REQUESTS & APPROVAL WORKFLOW
export async function submitLocationRequest(reqData, userId = null) {
  const actor = await requireAuthenticatedUser();
  const adminClient = getAdminClient();

  const proposedName = String(reqData?.proposed_name || reqData?.requested_location_name || '').trim();
  if (!proposedName) throw new Error('Proposed location name is required.');
  const pinCode = normalizePinCode(reqData?.proposed_pin_code || '');
  if (pinCode && pinCode.length !== 6) throw new Error('PIN code must be exactly 6 digits.');
  const requestedType = String(reqData?.requested_location_type || 'SETTLEMENT').trim().toUpperCase();

  // Explicit allowlist — client cannot spoof tenant_id, requested_by, or request_status
  const v20Payload = {
    tenant_id: actor.tenantId,
    requested_location_type: requestedType,
    state_id: isUuid(reqData?.state_id) ? reqData.state_id : null,
    district_id: isUuid(reqData?.district_id) ? reqData.district_id : null,
    subdistrict_id: isUuid(reqData?.subdistrict_id) ? reqData.subdistrict_id : null,
    block_id: isUuid(reqData?.block_id) ? reqData.block_id : null,
    proposed_name: proposedName,
    proposed_pin_code: pinCode || null,
    reason: String(reqData?.reason || '').trim() || null,
    supporting_reference: String(reqData?.supporting_reference || '').trim() || null,
    request_status: 'PENDING',
    requested_by: actor.user?.id || userId || null,
    requested_at: new Date().toISOString()
  };

  let res = await adminClient.from('location_requests').insert([v20Payload]).select().single();
  if (res.error && isSchemaColumnOrTableError(res.error)) {
    res = await adminClient.from('location_requests').insert([{
      tenant_id: actor.tenantId,
      requested_location_name: proposedName,
      requested_state: String(reqData?.state_name || '').trim() || null,
      requested_district: String(reqData?.district_name || '').trim() || null,
      requested_by: actor.user?.id || userId || null,
      status: 'PENDING'
    }]).select().single();
  }

  if (res.error) throw new Error(res.error.message);
  return mapRequestRow(res.data);
}

export async function getPendingLocationRequests(statusFilter = 'PENDING') {
  const actor = await requireAuthenticatedUser();
  const adminClient = getAdminClient();
  const filterUpper = String(statusFilter || 'PENDING').trim().toUpperCase();

  let q = adminClient
    .from('location_requests')
    .select('*, state:location_states(name), district:location_districts(name)');

  if (!actor.isMaster && isUuid(actor.tenantId)) {
    q = q.eq('tenant_id', actor.tenantId);
  }
  if (filterUpper && filterUpper !== 'ALL') {
    q = q.eq('request_status', filterUpper);
  }
  let res = await q.order('requested_at', { ascending: false }).limit(300);

  if (res.error && isSchemaColumnOrTableError(res.error)) {
    let qAlt = adminClient.from('location_requests').select('*');
    if (!actor.isMaster && isUuid(actor.tenantId)) qAlt = qAlt.eq('tenant_id', actor.tenantId);
    if (filterUpper && filterUpper !== 'ALL') qAlt = qAlt.eq('status', filterUpper);
    res = await qAlt.order('created_at', { ascending: false }).limit(300);
  }

  if (res.error) return [];
  return (res.data || []).map(mapRequestRow);
}

export async function processLocationRequest(requestId, status, matchedLocationId = null, reviewRemarks = '', userId = null) {
  const actor = await requireMasterAdmin();
  if (!isUuid(requestId)) throw new Error('Valid Request ID is required.');
  const nextStatus = String(status || '').trim().toUpperCase();
  if (!VALID_REQUEST_STATUSES.has(nextStatus)) {
    throw new Error(`Invalid request status: ${nextStatus}`);
  }

  const adminClient = getAdminClient();
  const { data: existing, error: fetchErr } = await adminClient
    .from('location_requests')
    .select('*')
    .eq('id', requestId)
    .maybeSingle();

  if (fetchErr || !existing) throw new Error('Location request not found.');
  if (!actor.isMaster && existing.tenant_id && existing.tenant_id !== actor.tenantId) {
    throw new Error('You do not have permission to process another tenant request.');
  }

  const req = mapRequestRow(existing);
  let resolvedMatchId = isUuid(matchedLocationId) ? matchedLocationId : null;
  let createdLocation = null;
  let autoCreateMessage = '';

  // Auto-create the master location record when approving without an existing matched ID
  if (nextStatus === 'APPROVED' && !resolvedMatchId) {
    try {
      if (req.requested_location_type === 'STATE') {
        createdLocation = await createStateCentral({ state_name: req.proposed_name, change_reason: `Approved request ${requestId}` });
        resolvedMatchId = createdLocation?.id || null;
      } else if (req.requested_location_type === 'DISTRICT' && isUuid(req.state_id)) {
        createdLocation = await createDistrictCentral({ state_id: req.state_id, district_name: req.proposed_name, change_reason: `Approved request ${requestId}` });
        resolvedMatchId = createdLocation?.id || null;
      } else if (req.requested_location_type === 'SUBDISTRICT' && isUuid(req.district_id)) {
        const subRes = await createSubdistrictCentral({ state_id: req.state_id, district_id: req.district_id, subdistrict_name: req.proposed_name, change_reason: `Approved request ${requestId}` });
        if (subRes?.success) {
          createdLocation = subRes.data;
          resolvedMatchId = subRes.data?.id || null;
        }
      } else if (req.requested_location_type === 'BLOCK' && isUuid(req.district_id)) {
        const blkRes = await createBlockCentral({ state_id: req.state_id, district_id: req.district_id, block_name: req.proposed_name, change_reason: `Approved request ${requestId}` });
        if (blkRes?.success) {
          createdLocation = blkRes.data;
          resolvedMatchId = blkRes.data?.id || null;
        }
      } else if (req.requested_location_type === 'SETTLEMENT' && isUuid(req.district_id)) {
        createdLocation = await createSettlementCentral({ state_id: req.state_id, district_id: req.district_id, subdistrict_id: req.subdistrict_id, block_id: req.block_id, settlement_name: req.proposed_name, pin_code: req.proposed_pin_code });
        resolvedMatchId = createdLocation?.id || null;
      } else if (req.requested_location_type === 'POST_OFFICE' && isUuid(req.district_id) && req.proposed_pin_code?.length === 6) {
        createdLocation = await createPostOfficeCentral({ state_id: req.state_id, district_id: req.district_id, post_office_name: req.proposed_name, pin_code: req.proposed_pin_code });
        resolvedMatchId = createdLocation?.id || null;
      } else {
        autoCreateMessage = 'Approved — parent location/PIN missing so record was not auto-created.';
      }
      if (resolvedMatchId) {
        autoCreateMessage = `Approved and added to ${req.requested_location_type} master.`;
      }
    } catch (createErr) {
      autoCreateMessage = `Approved, but auto-create failed: ${createErr.message}`;
    }
  }

  let updateRes = await adminClient
    .from('location_requests')
    .update({
      request_status: nextStatus,
      matched_location_id: resolvedMatchId,
      review_remarks: String(reviewRemarks || '').trim() || null,
      reviewed_by: actor.user?.id || userId || null,
      reviewed_at: new Date().toISOString()
    })
    .eq('id', requestId)
    .select()
    .single();

  if (updateRes.error && isSchemaColumnOrTableError(updateRes.error)) {
    updateRes = await adminClient
      .from('location_requests')
      .update({ status: nextStatus })
      .eq('id', requestId)
      .select()
      .single();
  }

  if (updateRes.error) throw new Error(updateRes.error.message);

  return {
    ...mapRequestRow(updateRes.data),
    createdLocation,
    autoCreateMessage
  };
}

// 13. IMPORT STAGING & WIZARD
function pickRowValue(r, keys) {
  for (const k of keys) {
    if (r[k] !== undefined && r[k] !== null && String(r[k]).trim() !== '') {
      return String(r[k]).trim();
    }
  }
  return '';
}

export async function createImportBatchCentral(sourceFileName, userId = null) {
  const actor = await requireMasterAdmin();
  const adminClient = getAdminClient();
  const batchCode = makeUniqueCode('BATCH');

  const { data, error } = await adminClient
    .from('location_import_batches')
    .insert([{
      batch_code: batchCode,
      source_file_name: sourceFileName,
      imported_by: actor.user?.id || userId || null,
      batch_status: 'UPLOADED'
    }])
    .select()
    .single();

  if (error) {
    if (isMissingTableError(error)) {
      return { id: null, batch_code: batchCode, source_file_name: sourceFileName, stagingAvailable: false };
    }
    throw new Error(error.message);
  }
  return { ...data, stagingAvailable: true };
}

export async function processImportStagingRows(batchId, rows = []) {
  await requireMasterAdmin();
  const adminClient = getAdminClient();

  const seenKeys = new Set();
  let validCount = 0;
  let duplicateCount = 0;
  let errorCount = 0;

  const stagingPayloads = rows.map((r, idx) => {
    const stateName = pickRowValue(r, ['state_name_raw', 'state_name', 'state', 'State Name', 'State']);
    const districtName = pickRowValue(r, ['district_name_raw', 'district_name', 'district', 'District Name', 'District']);
    const subdistrictName = pickRowValue(r, ['subdistrict_name_raw', 'subdistrict_name', 'tehsil_name', 'tehsil', 'Tehsil / Subdistrict Name', 'Tehsil Name', 'Subdistrict Name']);
    const blockName = pickRowValue(r, ['block_name_raw', 'block_name', 'block', 'Block Name', 'Block']);
    const settlementName = pickRowValue(r, ['settlement_name_raw', 'settlement_name', 'city_name', 'Settlement Name', 'City / Village']);
    const pinRaw = pickRowValue(r, ['pin_code_raw', 'pin_code', 'pincode', 'PIN Code']);
    const pinClean = normalizePinCode(pinRaw);

    const dedupeKey = [stateName, districtName, subdistrictName, blockName, settlementName, pinClean].map(x => x.toLowerCase()).join('|');
    let validationStatus = 'VALID';
    let importAction = 'CREATE';

    if (!stateName || !districtName) {
      validationStatus = 'INVALID';
      importAction = 'REVIEW';
      errorCount++;
    } else if (pinRaw && pinClean.length !== 6) {
      validationStatus = 'INVALID';
      importAction = 'REVIEW';
      errorCount++;
    } else if (seenKeys.has(dedupeKey)) {
      validationStatus = 'DUPLICATE';
      importAction = 'SKIP';
      duplicateCount++;
    } else {
      seenKeys.add(dedupeKey);
      validCount++;
    }

    return {
      import_batch_id: batchId,
      row_number: idx + 1,
      country_name_raw: pickRowValue(r, ['country_name_raw', 'country', 'Country']) || 'India',
      state_name_raw: stateName,
      district_name_raw: districtName,
      subdistrict_name_raw: subdistrictName,
      block_name_raw: blockName,
      settlement_name_raw: settlementName,
      pin_code_raw: pinClean || pinRaw,
      validation_status: validationStatus,
      import_action: importAction
    };
  });

  if (isUuid(batchId)) {
    const { error: stageErr } = await adminClient.from('location_import_staging').insert(stagingPayloads);
    if (!stageErr) {
      await adminClient.from('location_import_batches').update({
        total_rows: rows.length,
        valid_rows: validCount,
        duplicate_rows: duplicateCount,
        error_rows: errorCount,
        batch_status: 'VALIDATED'
      }).eq('id', batchId);
    }
  }

  return {
    batchId,
    total: rows.length,
    valid: validCount,
    duplicates: duplicateCount,
    invalid: errorCount,
    previewRows: stagingPayloads.slice(0, 50)
  };
}

export async function getImportBatchesCentral(limit = 20) {
  await requireMasterAdmin();
  const adminClient = getAdminClient();
  const { data, error } = await adminClient
    .from('location_import_batches')
    .select('*')
    .order('imported_at', { ascending: false })
    .limit(limit);
  if (error) {
    if (isMissingTableError(error)) return { rows: [], available: false };
    return { rows: [], available: false, error: error.message };
  }
  return { rows: data || [], available: true };
}

export async function getImportStagingRowsCentral(batchId, limit = 100) {
  await requireMasterAdmin();
  if (!isUuid(batchId)) return [];
  const adminClient = getAdminClient();
  const { data, error } = await adminClient
    .from('location_import_staging')
    .select('*')
    .eq('import_batch_id', batchId)
    .order('row_number', { ascending: true })
    .limit(limit);
  if (error) return [];
  return data || [];
}

// 14. BULK EXPORT & IMPORT ENHANCEMENTS
export async function exportAllLocationsCentral() {
  await requireAuthenticatedUser();
  const adminClient = getAdminClient();

  const [states, districts, subdistricts, blocks] = await Promise.all([
    fetchAllRows(() => adminClient.from('location_states').select('id, code, name').eq('status', 'ACTIVE').order('name').order('id')),
    fetchAllRows(() => adminClient.from('location_districts').select('id, state_id, code, name').eq('status', 'ACTIVE').order('name').order('id')),
    fetchAllRows(() => adminClient.from('location_subdistricts').select('id, district_id, code, name').eq('status', 'ACTIVE').order('name').order('id')),
    fetchAllRows(() => adminClient.from('location_blocks').select('id, district_id, code, name').eq('status', 'ACTIVE').order('name').order('id'))
  ]);

  const stateMap = new Map();
  states.forEach(s => {
    const parts = splitCodeParts(s.code);
    stateMap.set(s.id, { name: s.name, short_code: parts[0] || '', lgd_code: parts[1] || '' });
  });

  const subsByDist = new Map();
  subdistricts.forEach(sub => {
    if (!subsByDist.has(sub.district_id)) subsByDist.set(sub.district_id, []);
    subsByDist.get(sub.district_id).push(sub);
  });

  const blksByDist = new Map();
  blocks.forEach(blk => {
    if (!blksByDist.has(blk.district_id)) blksByDist.set(blk.district_id, []);
    blksByDist.get(blk.district_id).push(blk);
  });

  const exportRows = [];
  for (const d of districts) {
    const st = stateMap.get(d.state_id) || { name: '', short_code: '', lgd_code: '' };
    const { first: dShort, second: dLgd } = splitCodePair(d.code);
    const dSubs = subsByDist.get(d.id) || [];
    const dBlks = blksByDist.get(d.id) || [];
    // They are independent district children, not pairs by alphabetical index.
    const maxChildren = Math.max(dSubs.length + dBlks.length, 1);

    for (let i = 0; i < maxChildren; i++) {
      const sub = dSubs[i];
      const subParts = sub ? splitCodeParts(sub.code) : [];
      const blk = dBlks[i - dSubs.length];
      const blkPair = blk ? splitCodePair(blk.code) : { first: '', second: '' };

      exportRows.push({
        'State Name': st.name,
        'State Code': st.short_code,
        'State LGD Code': st.lgd_code,
        'District Name': d.name,
        'District Short Name': dShort,
        'District LGD Code': dLgd,
        'Tehsil / Subdistrict Name': sub?.name || '',
        'Subdistrict Code': subParts[0] || '',
        'Subdistrict Type': sub ? sanitizeSubdistrictType(subParts[1]) : '',
        'Subdistrict Short Name': subParts[2] || '',
        'Block Name': blk?.name || '',
        'Block Code': blkPair.first || '',
        'Block Short Name': blkPair.second || ''
      });
    }
  }

  return exportRows;
}

export async function importBulkLocationsCentral(rows = []) {
  const actor = await requireMasterAdmin();
  if (!rows || rows.length === 0) {
    return { success: false, error: 'No data rows provided in upload.' };
  }

  const adminClient = getAdminClient();
  const countryId = await resolveDefaultCountryId(adminClient);

  const [existingStates, existingDists] = await Promise.all([
    fetchAllRows(() => adminClient.from('location_states').select('*')),
    fetchAllRows(() => adminClient.from('location_districts').select('*'))
  ]);

  const stateMap = new Map();
  existingStates.forEach(s => stateMap.set((s.name || '').toLowerCase().trim(), s));

  const distMap = new Map();
  existingDists.forEach(d => distMap.set(`${d.state_id}_${(d.name || '').toLowerCase().trim()}`, d));

  let createdStates = 0;
  let createdDistricts = 0;
  let createdSubdistricts = 0;
  let createdBlocks = 0;
  let createdSettlements = 0;
  let createdPostOffices = 0;
  let skippedCount = 0;
  const errors = [];

  for (let i = 0; i < rows.length; i++) {
    const r = rows[i] || {};
    const rowNo = i + 1;
    const rawStName = pickRowValue(r, ['state_name', 'state', 'State Name', 'State']);
    if (!rawStName) {
      skippedCount++;
      errors.push(`Row ${rowNo}: Missing State Name`);
      continue;
    }

    const normSt = rawStName.toLowerCase();
    let stateObj = stateMap.get(normSt);
    if (!stateObj) {
      const stCode = pickRowValue(r, ['state_code', 'State Code']) || rawStName.slice(0, 3);
      const stLgd = pickRowValue(r, ['state_lgd_code', 'State LGD Code']);
      const finalStCode = joinCodePair(stCode, stLgd);

      let stRes = await adminClient
        .from('location_states')
        .insert([{ country_id: countryId, code: finalStCode, name: rawStName, status: 'ACTIVE' }])
        .select('*')
        .single();
      if (stRes.error && isSchemaColumnOrTableError(stRes.error)) {
        stRes = await adminClient
          .from('location_states')
          .insert([{ code: finalStCode, name: rawStName, status: 'ACTIVE' }])
          .select('*')
          .single();
      }
      if (stRes.error || !stRes.data) {
        errors.push(`Row ${rowNo}: State "${rawStName}" failed — ${stRes.error?.message || 'Unknown error'}`);
        continue;
      }
      stateObj = stRes.data;
      stateMap.set(normSt, stateObj);
      createdStates++;
    }

    const rawDistName = pickRowValue(r, ['district_name', 'district', 'District Name', 'District']);
    if (!rawDistName) {
      skippedCount++;
      continue;
    }

    const distKey = `${stateObj.id}_${rawDistName.toLowerCase()}`;
    let distObj = distMap.get(distKey);
    if (!distObj) {
      const dCode = pickRowValue(r, ['district_code', 'district_short_name', 'District Code', 'District Short Name']) || makeUniqueCode('DIST');
      const dLgd = pickRowValue(r, ['district_lgd_code', 'lgd_code', 'District LGD Code']);
      const finalDCode = joinCodePair(dCode, dLgd);

      let dRes = await adminClient
        .from('location_districts')
        .insert([{ state_id: stateObj.id, code: finalDCode, name: rawDistName, status: 'ACTIVE' }])
        .select('*')
        .single();
      if (dRes.error && isSchemaColumnOrTableError(dRes.error)) {
        dRes = await adminClient
          .from('location_districts')
          .insert([{ state_id: stateObj.id, code: finalDCode, name: rawDistName }])
          .select('*')
          .single();
      }
      if (dRes.error || !dRes.data) {
        errors.push(`Row ${rowNo}: District "${rawDistName}" failed — ${dRes.error?.message || 'Unknown error'}`);
        continue;
      }
      distObj = dRes.data;
      distMap.set(distKey, distObj);
      createdDistricts++;
    }

    const rawSubName = pickRowValue(r, [
      'subdistrict_name', 'tehsil_name', 'tehsil',
      'Tehsil / Subdistrict Name', 'Tehsil / Sub-District Name', 'Tehsil Name', 'Subdistrict Name'
    ]);
    if (rawSubName) {
      const subType = sanitizeSubdistrictType(pickRowValue(r, ['subdistrict_type', 'type', 'Subdistrict Type']));
      const subCode = (pickRowValue(r, ['subdistrict_code', 'Subdistrict Code']) || makeUniqueCode('TEH')).toUpperCase();
      const subShort = pickRowValue(r, ['subdistrict_short_name', 'Subdistrict Short Name']).toUpperCase();
      const fullSubCode = subShort ? `${subCode}|${subType}|${subShort}` : `${subCode}|${subType}`;

      const { data: existingSub } = await adminClient
        .from('location_subdistricts')
        .select('id')
        .eq('district_id', distObj.id)
        .ilike('name', rawSubName)
        .limit(1)
        .maybeSingle();

      if (!existingSub) {
        let sRes = await adminClient
          .from('location_subdistricts')
          .insert([{ district_id: distObj.id, code: fullSubCode, name: rawSubName, status: 'ACTIVE' }])
          .select('id')
          .maybeSingle();
        if (sRes.error && isSchemaColumnOrTableError(sRes.error)) {
          sRes = await adminClient
            .from('location_subdistricts')
            .insert([{ district_id: distObj.id, code: fullSubCode, name: rawSubName }])
            .select('id')
            .maybeSingle();
        }
        if (sRes.error) {
          errors.push(`Row ${rowNo}: Tehsil "${rawSubName}" failed — ${sRes.error.message}`);
        } else {
          createdSubdistricts++;
        }
      }
    }

    const rawBlkName = pickRowValue(r, ['block_name', 'block', 'Block Name', 'Block']);
    if (rawBlkName) {
      const blkCode = (pickRowValue(r, ['block_code', 'Block Code']) || makeUniqueCode('BLK')).toUpperCase();
      const blkShort = pickRowValue(r, ['block_short_name', 'Block Short Name']).toUpperCase();
      const fullBlkCode = joinCodePair(blkCode, blkShort);

      const { data: existingBlk } = await adminClient
        .from('location_blocks')
        .select('id')
        .eq('district_id', distObj.id)
        .ilike('name', rawBlkName)
        .limit(1)
        .maybeSingle();

      if (!existingBlk) {
        let bRes = await adminClient
          .from('location_blocks')
          .insert([{ district_id: distObj.id, code: fullBlkCode, name: rawBlkName, status: 'ACTIVE' }])
          .select('id')
          .maybeSingle();
        if (bRes.error && isSchemaColumnOrTableError(bRes.error)) {
          bRes = await adminClient
            .from('location_blocks')
            .insert([{ district_id: distObj.id, code: fullBlkCode, name: rawBlkName }])
            .select('id')
            .maybeSingle();
        }
        if (bRes.error) {
          errors.push(`Row ${rowNo}: Block "${rawBlkName}" failed — ${bRes.error.message}`);
        } else {
          createdBlocks++;
        }
      }
    }

    const rawSetName = pickRowValue(r, ['settlement_name', 'city_name', 'Settlement Name', 'City / Village']);
    const rawPin = normalizePinCode(pickRowValue(r, ['pin_code', 'pincode', 'PIN Code']));
    if (rawSetName) {
      try {
        const existingSet = await getSettlementsCentral(distObj.id, null, null, rawSetName, true);
        const dup = (existingSet || []).some(s => (s.settlement_name || '').toLowerCase().trim() === rawSetName.toLowerCase());
        if (!dup) {
          await createSettlementCentral({
            state_id: stateObj.id,
            district_id: distObj.id,
            settlement_name: rawSetName,
            settlement_type: pickRowValue(r, ['settlement_type', 'Settlement Type']) || 'VILLAGE',
            pin_code: rawPin
          });
          createdSettlements++;
        }
      } catch (e) {
        errors.push(`Row ${rowNo}: Settlement "${rawSetName}" failed — ${e.message}`);
      }
    }

    const rawPoName = pickRowValue(r, ['post_office_name', 'office_name', 'Post Office Name']);
    if (rawPoName && rawPin.length === 6) {
      try {
        const existingPo = await getPostOfficesCentral(rawPin, distObj.id, true);
        const dupPo = (existingPo || []).some(p => (p.post_office_name || '').toLowerCase().trim() === rawPoName.toLowerCase() && p.pin_code === rawPin);
        if (!dupPo) {
          await createPostOfficeCentral({
            state_id: stateObj.id,
            district_id: distObj.id,
            post_office_name: rawPoName,
            pin_code: rawPin
          });
          createdPostOffices++;
        }
      } catch (e) {
        errors.push(`Row ${rowNo}: Post Office "${rawPoName}" failed — ${e.message}`);
      }
    }
  }

  await logLocationHistory(adminClient, {
    location_type: 'IMPORT',
    location_id: actor.user?.id || DEFAULT_COUNTRY_ID,
    change_type: 'CREATED',
    new_values: { createdStates, createdDistricts, createdSubdistricts, createdBlocks, createdSettlements, createdPostOffices, totalProcessed: rows.length, errorCount: errors.length },
    reason: 'Bulk import executed via Location Master',
    changed_by: actor.user?.id || null
  });

  return {
    success: true,
    createdStates,
    createdDistricts,
    createdSubdistricts,
    createdBlocks,
    createdSettlements,
    createdPostOffices,
    skippedCount,
    errors: errors.slice(0, 50),
    errorCount: errors.length,
    totalProcessed: rows.length
  };
}
