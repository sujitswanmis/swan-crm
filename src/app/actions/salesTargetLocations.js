'use server';

import { createClient as createSupabaseClient } from '@supabase/supabase-js';
import { requireAuthenticatedUser, requireAdminUser, resolveScopedTenantId } from '@/lib/serverAuthGuard';
import { expandCompanyAliases, matchesCompanyToken } from '@/utils/branchAccess';

const DEFAULT_TENANT_ID = '00000000-0000-0000-0000-000000000001';

const TENANT_UUID_MAP = {
  TNT00001: '0a37b8e8-1c28-4e19-8891-951fc3f8f8af',
  TNT00002: '00000000-0000-0000-0000-000000000001',
  TNT00003: '922d3e72-6588-457f-a562-4f1bdbf10d98'
};

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isUuid = (val) => Boolean(val && UUID_REGEX.test(String(val).trim()));

const getAdminClient = () => {
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
    return null;
  }
  return createSupabaseClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY
  );
};

export async function resolveSalesTargetTenantUuid(tenantId) {
  const actor = await requireAuthenticatedUser();
  tenantId = resolveScopedTenantId(actor, tenantId);
  if (!tenantId) return DEFAULT_TENANT_ID;
  const str = String(tenantId).trim();
  const upper = str.toUpperCase();
  if (TENANT_UUID_MAP[upper]) return TENANT_UUID_MAP[upper];
  const lower = str.toLowerCase();
  if (lower.includes('supuja')) return '0a37b8e8-1c28-4e19-8891-951fc3f8f8af';
  if (lower.includes('testing')) return '922d3e72-6588-457f-a562-4f1bdbf10d98';
  if (lower.includes('swan') || lower.includes('nsmlr') || lower.includes('nstl')) return DEFAULT_TENANT_ID;
  if (isUuid(str)) return str;
  return DEFAULT_TENANT_ID;
}

function normalizeText(val) {
  if (!val) return '';
  return String(val)
    .trim()
    .toLowerCase()
    .replace(/[^\w\s-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function parsePartyMeta(businessNature) {
  if (!businessNature || typeof businessNature !== 'string') return {};
  if (businessNature.startsWith('SWAN_PARTY_META:')) {
    try {
      return JSON.parse(businessNature.slice('SWAN_PARTY_META:'.length));
    } catch {
      return {};
    }
  }
  return {};
}

function isMissingTableError(error) {
  if (!error) return false;
  const msg = String(error.message || '').toLowerCase();
  const code = String(error.code || '').toUpperCase();
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    code === '42703' ||
    msg.includes('does not exist') ||
    msg.includes('could not find the table') ||
    msg.includes('schema cache')
  );
}

function getTodayIST() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
}

function getISTPeriodDateRange(periodType = 'MONTH', periodValue = '') {
  const todayIST = getTodayIST();
  const [curYearStr, curMonthStr] = todayIST.split('-');
  const curYear = Number(curYearStr);
  const curMonth = Number(curMonthStr);

  const pType = String(periodType || 'MONTH').toUpperCase();
  const pVal = String(periodValue || '').trim();

  let startDate = `${curYearStr}-${curMonthStr}-01`;
  let endDate = `${curYearStr}-${curMonthStr}-${String(new Date(Date.UTC(curYear, curMonth, 0)).getUTCDate()).padStart(2, '0')}`;

  if (pType === 'MONTH' && /^\d{4}-\d{2}$/.test(pVal)) {
    const [yStr, mStr] = pVal.split('-');
    const y = Number(yStr);
    const m = Number(mStr);
    const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
    startDate = `${yStr}-${mStr}-01`;
    endDate = `${yStr}-${mStr}-${String(lastDay).padStart(2, '0')}`;
  } else if (pType === 'QUARTER') {
    const qMatch = pVal.match(/FY(\d{2})-(\d{2})-Q([1-4])/i);
    if (qMatch) {
      const startYr = 2000 + Number(qMatch[1]);
      const qNum = Number(qMatch[3]);
      if (qNum === 1) {
        startDate = `${startYr}-04-01`;
        endDate = `${startYr}-06-30`;
      } else if (qNum === 2) {
        startDate = `${startYr}-07-01`;
        endDate = `${startYr}-09-30`;
      } else if (qNum === 3) {
        startDate = `${startYr}-10-01`;
        endDate = `${startYr}-12-31`;
      } else {
        const endYr = startYr + 1;
        const febLast = new Date(Date.UTC(endYr, 2, 0)).getUTCDate();
        startDate = `${endYr}-01-01`;
        endDate = `${endYr}-03-31`;
        if (febLast < 28) endDate = `${endYr}-03-31`;
      }
    }
  } else if (pType === 'FINANCIAL_YEAR') {
    const fyMatch = pVal.match(/FY(\d{2})-(\d{2})/i);
    if (fyMatch) {
      const startYr = 2000 + Number(fyMatch[1]);
      const endYr = startYr + 1;
      startDate = `${startYr}-04-01`;
      endDate = `${endYr}-03-31`;
    }
  } else if (pType === 'CUSTOM' && pVal.includes('..')) {
    const [s, e] = pVal.split('..').map(x => x.trim());
    if (/^\d{4}-\d{2}-\d{2}$/.test(s) && /^\d{4}-\d{2}-\d{2}$/.test(e)) {
      startDate = s;
      endDate = e;
    }
  }

  return {
    startDate,
    endDate,
    startIso: `${startDate}T00:00:00+05:30`,
    endIso: `${endDate}T23:59:59.999+05:30`
  };
}

function branchMatches(rowBranchCode, filterBranchCode) {
  if (!filterBranchCode || filterBranchCode === 'All' || filterBranchCode.toLowerCase() === 'all companies') {
    return true;
  }
  if (!rowBranchCode) return true; // Tenant-wide locations remain accessible across branches
  const allowedTokens = expandCompanyAliases(filterBranchCode);
  return matchesCompanyToken(rowBranchCode, allowedTokens);
}

function parsePinCodes(raw) {
  if (Array.isArray(raw)) {
    return Array.from(new Set(raw.map(x => String(x || '').replace(/\D/g, '').slice(0, 6)).filter(x => x.length === 6)));
  }
  if (typeof raw === 'string') {
    return Array.from(new Set(
      raw.split(/[,;\s]+/)
        .map(x => x.replace(/\D/g, '').slice(0, 6))
        .filter(x => x.length === 6)
    ));
  }
  return [];
}

function generateLocationCode(indexOffset = 0) {
  const rand = Math.floor(1000 + (Date.now() + indexOffset) % 9000);
  const suffix = Math.random().toString(36).slice(2, 4).toUpperCase();
  return `LOC-${rand}${suffix}`;
}

export async function getSalesTargetLocations({
  tenantId = DEFAULT_TENANT_ID,
  branchCode = 'All',
  since = null,
  includeInactive = false
} = {}) {
  await requireAuthenticatedUser();
  const adminClient = getAdminClient();
  if (!adminClient) {
    return { locations: [], serverTime: new Date().toISOString(), migrationPending: false, error: 'Supabase not configured' };
  }
  const dbTenantId = await resolveSalesTargetTenantUuid(tenantId);
  const serverTime = new Date().toISOString();

  try {
    let query = adminClient
      .from('sales_target_locations')
      .select('*')
      .eq('tenant_id', dbTenantId)
      .order('location_name', { ascending: true });

    if (!includeInactive && !since) {
      query = query.eq('status', 'ACTIVE');
    }
    if (since) {
      query = query.gt('updated_at', since);
    }

    const { data, error } = await query;
    if (error) {
      if (isMissingTableError(error)) {
        return { locations: [], serverTime, migrationPending: true };
      }
      return { locations: [], serverTime, migrationPending: false, error: error.message };
    }

    let assignMap = {};
    try {
      const { data: assigns } = await adminClient
        .from('sales_target_location_assignments')
        .select('*')
        .eq('tenant_id', dbTenantId)
        .eq('status', 'ACTIVE');
      (assigns || []).forEach(a => {
        if (!assignMap[a.location_id]) assignMap[a.location_id] = [];
        assignMap[a.location_id].push(a);
      });
    } catch (_) {}

    const filtered = (data || [])
      .filter(row => branchMatches(row.branch_code, branchCode))
      .map(row => {
        const areaAssigns = assignMap[row.id] || [];
        const primary = areaAssigns.find(a => a.ownership_type === 'PRIMARY') || areaAssigns[0] || null;
        return {
          ...row,
          assigned_employees: areaAssigns,
          primary_salesperson_id: primary?.employee_id || null,
          primary_salesperson_name: primary?.employee_name || null
        };
      });

    return { locations: filtered, serverTime, migrationPending: false };
  } catch (err) {
    return { locations: [], serverTime, migrationPending: false, error: err.message };
  }
}

export async function upsertSalesTargetLocation(payload = {}, tenantId = DEFAULT_TENANT_ID, userId = null) {
  await requireAdminUser({ allowModuleKeys: ['leads', 'party', 'analytics', 'settings'], requireWrite: true });
  const adminClient = getAdminClient();
  if (!adminClient) throw new Error('Supabase not configured');
  const dbTenantId = await resolveSalesTargetTenantUuid(tenantId);

  const locationName = String(payload.location_name || '').trim();
  if (!locationName) throw new Error('Location Name is required');

  const normName = normalizeText(locationName);
  const stateName = String(payload.state_name || '').trim() || null;
  const districtName = String(payload.district_name || '').trim() || null;
  const tehsilName = String(payload.tehsil_name || '').trim() || null;
  const zoneName = String(payload.zone_name || '').trim() || null;
  const branchCode = (!payload.branch_code || payload.branch_code === 'All') ? null : String(payload.branch_code).trim();
  const pinCodes = parsePinCodes(payload.pin_codes);
  const nowIso = new Date().toISOString();

  if (payload.id) {
    const { data, error } = await adminClient
      .from('sales_target_locations')
      .update({
        branch_code: branchCode,
        location_name: locationName,
        location_name_normalized: normName,
        state_name: stateName,
        district_name: districtName,
        tehsil_name: tehsilName,
        zone_name: zoneName,
        pin_codes: pinCodes,
        status: payload.status || 'ACTIVE',
        updated_at: nowIso
      })
      .eq('id', payload.id)
      .eq('tenant_id', dbTenantId)
      .select()
      .single();

    if (error) {
      if (isMissingTableError(error)) {
        return { migrationPending: true, error: 'Database migration 61_sales_target_locations_and_area_targets.sql pending.' };
      }
      throw new Error(error.message);
    }
    return { location: data, migrationPending: false };
  }

  // Duplicate check on normalized name + state + district within scope
  const { data: existingRows, error: checkErr } = await adminClient
    .from('sales_target_locations')
    .select('*')
    .eq('tenant_id', dbTenantId)
    .eq('location_name_normalized', normName);

  if (checkErr && isMissingTableError(checkErr)) {
    return { migrationPending: true, error: 'Database migration 61_sales_target_locations_and_area_targets.sql pending.' };
  }

  const dup = (existingRows || []).find(r =>
    normalizeText(r.state_name) === normalizeText(stateName) &&
    normalizeText(r.district_name) === normalizeText(districtName) &&
    String(r.branch_code || '') === String(branchCode || '')
  );

  if (dup) {
    const { data: updated, error: updErr } = await adminClient
      .from('sales_target_locations')
      .update({
        location_name: locationName,
        tehsil_name: tehsilName || dup.tehsil_name,
        zone_name: zoneName || dup.zone_name,
        pin_codes: pinCodes.length > 0 ? Array.from(new Set([...(dup.pin_codes || []), ...pinCodes])) : dup.pin_codes,
        status: 'ACTIVE',
        updated_at: nowIso
      })
      .eq('id', dup.id)
      .select()
      .single();
    if (updErr) throw new Error(updErr.message);
    return { location: updated, duplicateUpdated: true, migrationPending: false };
  }

  const locationCode = String(payload.location_code || '').trim() || generateLocationCode();
  const insertRow = {
    tenant_id: dbTenantId,
    branch_code: branchCode,
    location_code: locationCode,
    location_name: locationName,
    location_name_normalized: normName,
    state_name: stateName,
    district_name: districtName,
    tehsil_name: tehsilName,
    zone_name: zoneName,
    pin_codes: pinCodes,
    status: payload.status || 'ACTIVE',
    created_by: isUuid(userId) ? userId : null,
    created_at: nowIso,
    updated_at: nowIso
  };

  const { data, error } = await adminClient
    .from('sales_target_locations')
    .insert([insertRow])
    .select()
    .single();

  if (error) throw new Error(error.message);
  return { location: data, migrationPending: false };
}

export async function toggleSalesTargetLocationStatus(id, status = 'INACTIVE', tenantId = DEFAULT_TENANT_ID) {
  await requireAdminUser({ allowModuleKeys: ['leads', 'party', 'analytics', 'settings'], requireWrite: true });
  const adminClient = getAdminClient();
  if (!adminClient) throw new Error('Supabase not configured');
  const dbTenantId = await resolveSalesTargetTenantUuid(tenantId);

  const { data, error } = await adminClient
    .from('sales_target_locations')
    .update({ status, updated_at: new Date().toISOString() })
    .eq('id', id)
    .eq('tenant_id', dbTenantId)
    .select()
    .single();

  if (error) throw new Error(error.message);
  return { location: data };
}

export async function bulkUpsertSalesTargetLocations(rows = [], tenantId = DEFAULT_TENANT_ID, userId = null) {
  await requireAdminUser({ allowModuleKeys: ['leads', 'party', 'analytics', 'settings'], requireWrite: true });
  const adminClient = getAdminClient();
  if (!adminClient) throw new Error('Supabase not configured');
  const dbTenantId = await resolveSalesTargetTenantUuid(tenantId);

  const { data: existing, error: fetchErr } = await adminClient
    .from('sales_target_locations')
    .select('*')
    .eq('tenant_id', dbTenantId);

  if (fetchErr) {
    if (isMissingTableError(fetchErr)) {
      return { inserted: 0, updated: 0, skipped: rows.length, errors: ['Migration 61 pending in Supabase'], migrationPending: true };
    }
    throw new Error(fetchErr.message);
  }

  const lookup = new Map();
  (existing || []).forEach(r => {
    const key = `${r.location_name_normalized}|${normalizeText(r.district_name)}|${normalizeText(r.state_name)}|${String(r.branch_code || '')}`;
    lookup.set(key, r);
  });

  let inserted = 0;
  let updated = 0;
  let skipped = 0;
  const errors = [];
  const toInsert = [];
  const nowIso = new Date().toISOString();

  for (let idx = 0; idx < rows.length; idx++) {
    const raw = rows[idx] || {};
    const locName = String(raw.location_name || raw['Location Name'] || raw.city_name || raw.City || '').trim();
    if (!locName) {
      skipped++;
      errors.push(`Row ${idx + 1}: Missing Location Name`);
      continue;
    }
    const stateName = String(raw.state_name || raw['State'] || raw.State || '').trim() || null;
    const districtName = String(raw.district_name || raw['District'] || raw.District || '').trim() || null;
    const tehsilName = String(raw.tehsil_name || raw['Tehsil'] || '').trim() || null;
    const zoneName = String(raw.zone_name || raw['Zone'] || '').trim() || null;
    const branchRaw = String(raw.branch_code || raw['Operating Branch'] || raw['Branch'] || '').trim();
    const branchCode = (!branchRaw || branchRaw.toLowerCase() === 'all') ? null : branchRaw;
    const pinCodes = parsePinCodes(raw.pin_codes || raw['PIN Codes'] || raw['PIN Code'] || raw.pincode || '');

    const norm = normalizeText(locName);
    const key = `${norm}|${normalizeText(districtName)}|${normalizeText(stateName)}|${String(branchCode || '')}`;
    const match = lookup.get(key);

    if (match) {
      const mergedPins = Array.from(new Set([...(match.pin_codes || []), ...pinCodes]));
      const { error: uErr } = await adminClient
        .from('sales_target_locations')
        .update({
          location_name: locName,
          tehsil_name: tehsilName || match.tehsil_name,
          zone_name: zoneName || match.zone_name,
          pin_codes: mergedPins,
          status: 'ACTIVE',
          updated_at: nowIso
        })
        .eq('id', match.id);
      if (uErr) errors.push(`Row ${idx + 1}: ${uErr.message}`);
      else updated++;
    } else {
      const newObj = {
        tenant_id: dbTenantId,
        branch_code: branchCode,
        location_code: String(raw.location_code || raw['Location Code'] || '').trim() || generateLocationCode(idx),
        location_name: locName,
        location_name_normalized: norm,
        state_name: stateName,
        district_name: districtName,
        tehsil_name: tehsilName,
        zone_name: zoneName,
        pin_codes: pinCodes,
        status: 'ACTIVE',
        created_by: isUuid(userId) ? userId : null,
        created_at: nowIso,
        updated_at: nowIso
      };
      toInsert.push(newObj);
      lookup.set(key, newObj);
    }
  }

  if (toInsert.length > 0) {
    const chunkSize = 100;
    for (let i = 0; i < toInsert.length; i += chunkSize) {
      const chunk = toInsert.slice(i, i + chunkSize);
      const { error: insErr } = await adminClient.from('sales_target_locations').insert(chunk);
      if (insErr) {
        errors.push(insErr.message);
      } else {
        inserted += chunk.length;
      }
    }
  }

  return { inserted, updated, skipped, errors, migrationPending: false };
}

export async function resolveLocationNameMatch({
  tenantId = DEFAULT_TENANT_ID,
  branchCode = 'All',
  locationName = '',
  stateName = '',
  districtName = '',
  pinCode = ''
} = {}) {
  await requireAuthenticatedUser();
  const cleanName = normalizeText(locationName);
  const cleanPin = String(pinCode || '').replace(/\D/g, '').slice(0, 6);
  if (!cleanName && cleanPin.length !== 6) return null;

  const { locations, migrationPending } = await getSalesTargetLocations({ tenantId, branchCode });
  if (migrationPending || !locations || locations.length === 0) return null;

  const normState = normalizeText(stateName);
  const normDistrict = normalizeText(districtName);

  if (cleanName) {
    // 1. Exact Location Name + District + State
    const exactFull = locations.find(l =>
      l.location_name_normalized === cleanName &&
      (!normDistrict || normalizeText(l.district_name) === normDistrict) &&
      (!normState || normalizeText(l.state_name) === normState)
    );
    if (exactFull) return exactFull;

    // 2. Exact Location Name only
    const exactName = locations.find(l => l.location_name_normalized === cleanName);
    if (exactName) return exactName;
  }

  // 3. Fallback by PIN code match
  if (cleanPin.length === 6) {
    const pinMatch = locations.find(l => Array.isArray(l.pin_codes) && l.pin_codes.includes(cleanPin));
    if (pinMatch) return pinMatch;
  }

  return null;
}

export async function getSalesLocationAssignments({
  tenantId = DEFAULT_TENANT_ID,
  branchCode = 'All',
  since = null,
  includeInactive = false
} = {}) {
  await requireAuthenticatedUser();
  const adminClient = getAdminClient();
  if (!adminClient) return { assignments: [], serverTime: new Date().toISOString(), migrationPending: false };
  const dbTenantId = await resolveSalesTargetTenantUuid(tenantId);
  const serverTime = new Date().toISOString();

  try {
    let query = adminClient
      .from('sales_target_location_assignments')
      .select('*, location:sales_target_locations(id, location_code, location_name, state_name, district_name, branch_code)')
      .eq('tenant_id', dbTenantId)
      .order('created_at', { ascending: false });

    if (!includeInactive && !since) query = query.eq('status', 'ACTIVE');
    if (since) query = query.gt('updated_at', since);

    const { data, error } = await query;
    if (error) {
      if (isMissingTableError(error)) return { assignments: [], serverTime, migrationPending: true };
      return { assignments: [], serverTime, migrationPending: false, error: error.message };
    }

    const filtered = (data || []).filter(row => branchMatches(row.branch_code || row.location?.branch_code, branchCode));
    return { assignments: filtered, serverTime, migrationPending: false };
  } catch (err) {
    return { assignments: [], serverTime, migrationPending: false, error: err.message };
  }
}

export async function saveSalesLocationAssignment(payload = {}, tenantId = DEFAULT_TENANT_ID) {
  await requireAdminUser({ allowModuleKeys: ['leads', 'party', 'analytics', 'settings'], requireWrite: true });
  const adminClient = getAdminClient();
  if (!adminClient) throw new Error('Supabase not configured');
  const dbTenantId = await resolveSalesTargetTenantUuid(tenantId);

  if (!payload.location_id) throw new Error('Location Name is required');
  if (!payload.employee_id) throw new Error('Salesperson is required');

  const todayIST = getTodayIST();
  const nowIso = new Date().toISOString();
  const branchCode = (!payload.branch_code || payload.branch_code === 'All') ? null : String(payload.branch_code).trim();

  if (payload.id) {
    const { data, error } = await adminClient
      .from('sales_target_location_assignments')
      .update({
        branch_code: branchCode,
        location_id: payload.location_id,
        employee_id: String(payload.employee_id),
        employee_name: payload.employee_name || null,
        role_in_area: payload.role_in_area || 'Sales Executive',
        ownership_type: payload.ownership_type || 'PRIMARY',
        effective_from: payload.effective_from || todayIST,
        effective_to: payload.effective_to || null,
        status: payload.status || 'ACTIVE',
        updated_at: nowIso
      })
      .eq('id', payload.id)
      .eq('tenant_id', dbTenantId)
      .select('*, location:sales_target_locations(id, location_code, location_name, state_name, district_name, branch_code)')
      .single();

    if (error) throw new Error(error.message);
    return { assignment: data };
  }

  // Prevent duplicate active mapping for same employee + location
  const { data: existing } = await adminClient
    .from('sales_target_location_assignments')
    .select('id')
    .eq('tenant_id', dbTenantId)
    .eq('location_id', payload.location_id)
    .eq('employee_id', String(payload.employee_id))
    .eq('status', 'ACTIVE')
    .maybeSingle();

  if (existing?.id) {
    const { data: updated, error: updErr } = await adminClient
      .from('sales_target_location_assignments')
      .update({
        branch_code: branchCode,
        employee_name: payload.employee_name || null,
        role_in_area: payload.role_in_area || 'Sales Executive',
        ownership_type: payload.ownership_type || 'PRIMARY',
        effective_from: payload.effective_from || todayIST,
        effective_to: payload.effective_to || null,
        updated_at: nowIso
      })
      .eq('id', existing.id)
      .select('*, location:sales_target_locations(id, location_code, location_name, state_name, district_name, branch_code)')
      .single();
    if (updErr) throw new Error(updErr.message);
    return { assignment: updated, updatedExisting: true };
  }

  const { data, error } = await adminClient
    .from('sales_target_location_assignments')
    .insert([{
      tenant_id: dbTenantId,
      branch_code: branchCode,
      location_id: payload.location_id,
      employee_id: String(payload.employee_id),
      employee_name: payload.employee_name || null,
      role_in_area: payload.role_in_area || 'Sales Executive',
      ownership_type: payload.ownership_type || 'PRIMARY',
      effective_from: payload.effective_from || todayIST,
      effective_to: payload.effective_to || null,
      status: 'ACTIVE',
      created_at: nowIso,
      updated_at: nowIso
    }])
    .select('*, location:sales_target_locations(id, location_code, location_name, state_name, district_name, branch_code)')
    .single();

  if (error) throw new Error(error.message);
  return { assignment: data };
}

export async function bulkSaveSalesLocationAssignments(payload = {}, tenantId = DEFAULT_TENANT_ID) {
  await requireAdminUser({ allowModuleKeys: ['sales_target_locations', 'leads', 'party', 'analytics', 'settings'], requireWrite: true });
  const adminClient = getAdminClient();
  if (!adminClient) throw new Error('Supabase not configured');
  const dbTenantId = await resolveSalesTargetTenantUuid(tenantId);

  const rawEmployees = Array.isArray(payload.employees) && payload.employees.length > 0
    ? payload.employees
    : (Array.isArray(payload.employee_ids) ? payload.employee_ids.map(id => ({ id, name: '' })) : []);
  const empMap = new Map();
  rawEmployees.forEach(e => {
    const id = String(e?.id ?? e ?? '').trim();
    if (!id) return;
    if (!empMap.has(id)) {
      empMap.set(id, { id, name: String(e?.name || '').trim() || null });
    }
  });
  const employees = Array.from(empMap.values());
  const locationIds = Array.from(new Set(
    (Array.isArray(payload.location_ids) ? payload.location_ids : [])
      .map(id => String(id || '').trim())
      .filter(Boolean)
  ));

  if (employees.length === 0) throw new Error('Select at least one Salesperson');
  if (locationIds.length === 0) throw new Error('Select at least one Location Name');

  const todayIST = getTodayIST();
  const effectiveFrom = /^\d{4}-\d{2}-\d{2}$/.test(String(payload.effective_from || '').trim())
    ? String(payload.effective_from).trim()
    : todayIST;
  const rawEffectiveTo = String(payload.effective_to || '').trim();
  const effectiveTo = rawEffectiveTo
    ? (/^\d{4}-\d{2}-\d{2}$/.test(rawEffectiveTo) ? rawEffectiveTo : null)
    : null;
  if (rawEffectiveTo && !effectiveTo) {
    throw new Error('Effective To date must be in YYYY-MM-DD format');
  }
  if (effectiveTo && effectiveTo < effectiveFrom) {
    throw new Error('Effective To date cannot be before Effective From date');
  }

  const ownershipType = String(payload.ownership_type || 'PRIMARY').trim().toUpperCase() === 'SECONDARY'
    ? 'SECONDARY'
    : 'PRIMARY';
  const roleInArea = String(payload.role_in_area || 'Sales Executive').trim() || 'Sales Executive';
  const branchCode = (!payload.branch_code || payload.branch_code === 'All') ? null : String(payload.branch_code).trim();
  const updateExisting = payload.update_existing !== false;
  const nowIso = new Date().toISOString();

  // Fetch active existing mappings for selected locations in chunks
  const activeByPair = new Map();
  const activePrimaryByLoc = new Map();
  const idChunkSize = 200;
  for (let i = 0; i < locationIds.length; i += idChunkSize) {
    const locChunk = locationIds.slice(i, i + idChunkSize);
    const { data: existingRows, error: fetchErr } = await adminClient
      .from('sales_target_location_assignments')
      .select('id, location_id, employee_id, ownership_type, status')
      .eq('tenant_id', dbTenantId)
      .eq('status', 'ACTIVE')
      .in('location_id', locChunk);

    if (fetchErr) {
      if (isMissingTableError(fetchErr)) {
        return {
          created: 0,
          updated: 0,
          skipped: employees.length * locationIds.length,
          primaryWarnings: 0,
          totalRequested: employees.length * locationIds.length,
          errors: ['Database migration 61_sales_target_locations_and_area_targets.sql pending.'],
          migrationPending: true
        };
      }
      throw new Error(fetchErr.message);
    }

    (existingRows || []).forEach(r => {
      activeByPair.set(`${String(r.employee_id)}::${String(r.location_id)}`, r);
      if (r.ownership_type === 'PRIMARY') {
        if (!activePrimaryByLoc.has(r.location_id)) activePrimaryByLoc.set(r.location_id, new Set());
        activePrimaryByLoc.get(r.location_id).add(String(r.employee_id));
      }
    });
  }

  const toInsert = [];
  const toUpdate = [];
  const primaryWarningLocIds = new Set();
  let skipped = 0;
  const errors = [];

  for (const locId of locationIds) {
    const plannedPrimaryOwners = new Set(activePrimaryByLoc.get(locId) || []);

    for (const emp of employees) {
      const pairKey = `${emp.id}::${locId}`;
      const existing = activeByPair.get(pairKey);

      if (existing?.id) {
        if (updateExisting) {
          toUpdate.push({
            id: existing.id,
            branch_code: branchCode,
            employee_name: emp.name,
            role_in_area: roleInArea,
            ownership_type: ownershipType,
            effective_from: effectiveFrom,
            effective_to: effectiveTo,
            updated_at: nowIso
          });
          if (ownershipType === 'PRIMARY') {
            plannedPrimaryOwners.add(emp.id);
          } else {
            plannedPrimaryOwners.delete(emp.id);
          }
        } else {
          skipped++;
        }
      } else {
        toInsert.push({
          tenant_id: dbTenantId,
          branch_code: branchCode,
          location_id: locId,
          employee_id: emp.id,
          employee_name: emp.name,
          role_in_area: roleInArea,
          ownership_type: ownershipType,
          effective_from: effectiveFrom,
          effective_to: effectiveTo,
          status: 'ACTIVE',
          created_at: nowIso,
          updated_at: nowIso
        });
        if (ownershipType === 'PRIMARY') {
          plannedPrimaryOwners.add(emp.id);
        }
      }
    }

    if (ownershipType === 'PRIMARY' && plannedPrimaryOwners.size > 1) {
      primaryWarningLocIds.add(locId);
    }
  }

  let created = 0;
  let updated = 0;

  // Execute chunked inserts
  const insertChunkSize = 100;
  for (let i = 0; i < toInsert.length; i += insertChunkSize) {
    const chunk = toInsert.slice(i, i + insertChunkSize);
    const { data: insData, error: insErr } = await adminClient
      .from('sales_target_location_assignments')
      .insert(chunk)
      .select('id');
    if (insErr) {
      errors.push(`Insert batch failed: ${insErr.message}`);
    } else {
      created += (insData || []).length;
    }
  }

  // Execute controlled parallel updates
  const updateBatchSize = 15;
  for (let i = 0; i < toUpdate.length; i += updateBatchSize) {
    const batch = toUpdate.slice(i, i + updateBatchSize);
    const results = await Promise.all(
      batch.map(item =>
        adminClient
          .from('sales_target_location_assignments')
          .update({
            branch_code: item.branch_code,
            employee_name: item.employee_name,
            role_in_area: item.role_in_area,
            ownership_type: item.ownership_type,
            effective_from: item.effective_from,
            effective_to: item.effective_to,
            updated_at: item.updated_at
          })
          .eq('id', item.id)
          .eq('tenant_id', dbTenantId)
      )
    );
    results.forEach((res) => {
      if (res.error) errors.push(`Update failed: ${res.error.message}`);
      else updated++;
    });
  }

  return {
    created,
    updated,
    skipped,
    primaryWarnings: primaryWarningLocIds.size,
    totalRequested: employees.length * locationIds.length,
    errors,
    migrationPending: false
  };
}

export async function toggleSalesLocationAssignmentStatus(id, status = 'INACTIVE', tenantId = DEFAULT_TENANT_ID) {
  await requireAdminUser({ allowModuleKeys: ['leads', 'party', 'analytics', 'settings'], requireWrite: true });
  const adminClient = getAdminClient();
  if (!adminClient) throw new Error('Supabase not configured');
  const dbTenantId = await resolveSalesTargetTenantUuid(tenantId);

  const { data, error } = await adminClient
    .from('sales_target_location_assignments')
    .update({ status, updated_at: new Date().toISOString() })
    .eq('id', id)
    .eq('tenant_id', dbTenantId)
    .select()
    .single();

  if (error) throw new Error(error.message);
  return { assignment: data };
}

export async function getSalespersonAreaTargets({
  tenantId = DEFAULT_TENANT_ID,
  branchCode = 'All',
  periodType = null,
  periodValue = null,
  employeeId = null,
  locationId = null,
  since = null
} = {}) {
  await requireAuthenticatedUser();
  const adminClient = getAdminClient();
  if (!adminClient) return { targets: [], serverTime: new Date().toISOString(), migrationPending: false };
  const dbTenantId = await resolveSalesTargetTenantUuid(tenantId);
  const serverTime = new Date().toISOString();

  try {
    let query = adminClient
      .from('salesperson_area_targets')
      .select('*, location:sales_target_locations(id, location_code, location_name, state_name, district_name, branch_code)')
      .eq('tenant_id', dbTenantId)
      .eq('status', 'ACTIVE')
      .order('updated_at', { ascending: false });

    if (periodType) query = query.eq('period_type', periodType);
    if (periodValue) query = query.eq('period_value', periodValue);
    if (employeeId) query = query.eq('employee_id', String(employeeId));
    if (locationId) query = query.eq('location_id', locationId);
    if (since) query = query.gt('updated_at', since);

    const { data, error } = await query;
    if (error) {
      if (isMissingTableError(error)) return { targets: [], serverTime, migrationPending: true };
      return { targets: [], serverTime, migrationPending: false, error: error.message };
    }

    const filtered = (data || []).filter(row => branchMatches(row.branch_code || row.location?.branch_code, branchCode));
    return { targets: filtered, serverTime, migrationPending: false };
  } catch (err) {
    return { targets: [], serverTime, migrationPending: false, error: err.message };
  }
}

export async function upsertSalespersonAreaTarget(payload = {}, tenantId = DEFAULT_TENANT_ID, userId = null) {
  await requireAdminUser({ allowModuleKeys: ['leads', 'party', 'analytics', 'settings'], requireWrite: true });
  const adminClient = getAdminClient();
  if (!adminClient) throw new Error('Supabase not configured');
  const dbTenantId = await resolveSalesTargetTenantUuid(tenantId);

  if (!payload.employee_id) throw new Error('Salesperson is required');
  if (!payload.location_id) throw new Error('Location Name is required');
  if (!payload.period_value) throw new Error('Target Period is required');

  const nowIso = new Date().toISOString();
  const branchCode = (!payload.branch_code || payload.branch_code === 'All') ? null : String(payload.branch_code).trim();

  const row = {
    tenant_id: dbTenantId,
    branch_code: branchCode,
    employee_id: String(payload.employee_id),
    employee_name: payload.employee_name || null,
    location_id: payload.location_id,
    period_type: payload.period_type || 'MONTH',
    period_value: String(payload.period_value).trim(),
    target_leads: Math.max(0, parseInt(payload.target_leads, 10) || 0),
    target_conversions: Math.max(0, parseInt(payload.target_conversions, 10) || 0),
    target_new_parties: Math.max(0, parseInt(payload.target_new_parties, 10) || 0),
    target_orders: Math.max(0, parseInt(payload.target_orders, 10) || 0),
    target_sales_amount: Math.max(0, Number(payload.target_sales_amount) || 0),
    notes: payload.notes || null,
    status: payload.status || 'ACTIVE',
    created_by: isUuid(userId) ? userId : null,
    updated_at: nowIso
  };

  const { data, error } = await adminClient
    .from('salesperson_area_targets')
    .upsert(row, { onConflict: 'tenant_id,employee_id,location_id,period_type,period_value' })
    .select('*, location:sales_target_locations(id, location_code, location_name, state_name, district_name, branch_code)')
    .single();

  if (error) {
    if (isMissingTableError(error)) {
      return { migrationPending: true, error: 'Database migration 61_sales_target_locations_and_area_targets.sql pending.' };
    }
    throw new Error(error.message);
  }
  return { target: data, migrationPending: false };
}

export async function bulkUpsertSalespersonAreaTargets(
  rows = [],
  employees = [],
  tenantId = DEFAULT_TENANT_ID,
  userId = null
) {
  await requireAdminUser({ allowModuleKeys: ['leads', 'party', 'analytics', 'settings'], requireWrite: true });
  const adminClient = getAdminClient();
  if (!adminClient) throw new Error('Supabase not configured');
  const dbTenantId = await resolveSalesTargetTenantUuid(tenantId);

  const { locations, migrationPending } = await getSalesTargetLocations({ tenantId: dbTenantId });
  if (migrationPending) {
    return { upserted: 0, skipped: rows.length, errors: ['Migration 61 pending in Supabase'], migrationPending: true };
  }

  const locByName = new Map();
  const locByCode = new Map();
  locations.forEach(l => {
    locByName.set(l.location_name_normalized, l);
    if (l.location_code) locByCode.set(String(l.location_code).trim().toLowerCase(), l);
  });

  const empMap = new Map();
  (employees || []).forEach(e => {
    const id = String(e.user_id || e.id || '');
    if (!id) return;
    if (e.emp_code) empMap.set(String(e.emp_code).trim().toLowerCase(), { id, name: e.emp_name || e.email });
    if (e.emp_name) empMap.set(String(e.emp_name).trim().toLowerCase(), { id, name: e.emp_name });
    if (e.email) empMap.set(String(e.email).trim().toLowerCase(), { id, name: e.emp_name || e.email });
    empMap.set(id.toLowerCase(), { id, name: e.emp_name || e.email });
  });

  const toUpsert = [];
  const errors = [];
  let skipped = 0;
  const nowIso = new Date().toISOString();

  rows.forEach((raw, idx) => {
    const empKey = String(raw.employee || raw['Employee Name / Code'] || raw['Salesperson'] || raw.employee_name || raw.employee_code || '').trim().toLowerCase();
    const locKeyRaw = String(raw.location_name || raw['Location Name'] || raw['Location Code'] || '').trim();
    const periodType = String(raw.period_type || raw['Period Type'] || 'MONTH').trim().toUpperCase();
    const periodVal = String(raw.period_value || raw['Period'] || raw['Period Value'] || '').trim();

    const emp = empMap.get(empKey);
    const loc = locByCode.get(locKeyRaw.toLowerCase()) || locByName.get(normalizeText(locKeyRaw));

    if (!emp) {
      skipped++;
      errors.push(`Row ${idx + 1}: Salesperson "${empKey || 'blank'}" not found`);
      return;
    }
    if (!loc) {
      skipped++;
      errors.push(`Row ${idx + 1}: Location Name "${locKeyRaw || 'blank'}" not found in Location Master`);
      return;
    }
    if (!periodVal) {
      skipped++;
      errors.push(`Row ${idx + 1}: Missing Period Value (e.g. 2026-12)`);
      return;
    }

    const branchRaw = String(raw.branch_code || raw['Operating Branch'] || loc.branch_code || '').trim();
    const branchCode = (!branchRaw || branchRaw.toLowerCase() === 'all') ? null : branchRaw;

    toUpsert.push({
      tenant_id: dbTenantId,
      branch_code: branchCode,
      employee_id: emp.id,
      employee_name: emp.name,
      location_id: loc.id,
      period_type: ['MONTH', 'QUARTER', 'FINANCIAL_YEAR', 'CUSTOM'].includes(periodType) ? periodType : 'MONTH',
      period_value: periodVal,
      target_leads: Math.max(0, parseInt(raw.target_leads ?? raw['Lead Target'] ?? 0, 10) || 0),
      target_conversions: Math.max(0, parseInt(raw.target_conversions ?? raw['Conversion Target'] ?? 0, 10) || 0),
      target_new_parties: Math.max(0, parseInt(raw.target_new_parties ?? raw['New Party Target'] ?? 0, 10) || 0),
      target_orders: Math.max(0, parseInt(raw.target_orders ?? raw['Order Target'] ?? 0, 10) || 0),
      target_sales_amount: Math.max(0, Number(raw.target_sales_amount ?? raw['Sales Amount Target'] ?? 0) || 0),
      notes: raw.notes || raw['Notes'] || null,
      status: 'ACTIVE',
      created_by: isUuid(userId) ? userId : null,
      updated_at: nowIso
    });
  });

  if (toUpsert.length === 0) {
    return { upserted: 0, skipped, errors, migrationPending: false };
  }

  const { data, error } = await adminClient
    .from('salesperson_area_targets')
    .upsert(toUpsert, { onConflict: 'tenant_id,employee_id,location_id,period_type,period_value' })
    .select();

  if (error) throw new Error(error.message);
  return { upserted: (data || []).length, skipped, errors, migrationPending: false };
}

export async function getSalesTargetDashboardMetrics({
  tenantId = DEFAULT_TENANT_ID,
  branchCode = 'All',
  periodType = 'MONTH',
  periodValue = '',
  employeeId = 'ALL',
  locationId = 'ALL'
} = {}) {
  await requireAuthenticatedUser();
  const adminClient = getAdminClient();
  if (!adminClient) {
    return { rows: [], summary: {}, migrationPending: false };
  }
  const dbTenantId = await resolveSalesTargetTenantUuid(tenantId);
  const { startDate, endDate, startIso, endIso } = getISTPeriodDateRange(periodType, periodValue);

  const [locRes, targetRes] = await Promise.all([
    getSalesTargetLocations({ tenantId: dbTenantId, branchCode }),
    getSalespersonAreaTargets({
      tenantId: dbTenantId,
      branchCode,
      periodType,
      periodValue: periodValue || undefined,
      employeeId: employeeId && employeeId !== 'ALL' ? employeeId : undefined,
      locationId: locationId && locationId !== 'ALL' ? locationId : undefined
    })
  ]);

  if (locRes.migrationPending || targetRes.migrationPending) {
    return {
      rows: [],
      summary: {
        totalTargetLeads: 0, totalAchievedLeads: 0,
        totalTargetConversions: 0, totalAchievedConversions: 0,
        totalTargetParties: 0, totalAchievedParties: 0,
        totalTargetOrders: 0, totalAchievedOrders: 0,
        totalTargetSales: 0, totalAchievedSales: 0
      },
      periodRange: { startDate, endDate },
      migrationPending: true
    };
  }

  const locations = locRes.locations || [];
  const locMap = new Map(locations.map(l => [l.id, l]));
  const targets = targetRes.targets || [];

  // Fetch leads, parties, orders in IST window defensively
  let leads = [];
  let parties = [];
  let orders = [];

  try {
    const { data: leadRows, error: leadErr } = await adminClient
      .from('leads')
      .select('id, assigned_to, status, city_name, state_name, district_name, our_company, sales_target_location_id, created_at, lead_date')
      .eq('tenant_id', dbTenantId)
      .gte('created_at', startIso)
      .lte('created_at', endIso);
    if (!leadErr) {
      leads = leadRows || [];
    } else {
      const { data: fallbackLeads } = await adminClient
        .from('leads')
        .select('id, assigned_to, status, city_name, state_name, district_name, our_company, created_at, lead_date')
        .eq('tenant_id', dbTenantId)
        .gte('created_at', startIso)
        .lte('created_at', endIso);
      leads = fallbackLeads || [];
    }
  } catch (_) {}

  try {
    const { data: partyRows, error: partyErr } = await adminClient
      .from('party_master')
      .select('id, firm_name, party_status, business_nature, sales_target_location_id, created_at')
      .eq('tenant_id', dbTenantId);
    if (!partyErr) {
      parties = partyRows || [];
    } else {
      const { data: fallbackParties } = await adminClient
        .from('party_master')
        .select('id, firm_name, party_status, business_nature, created_at')
        .eq('tenant_id', dbTenantId);
      parties = fallbackParties || [];
    }
  } catch (_) {}

  try {
    const { data: orderRows } = await adminClient
      .from('sales_orders')
      .select('id, party_id, total_amount, order_status, created_at')
      .eq('tenant_id', dbTenantId)
      .gte('created_at', startIso)
      .lte('created_at', endIso);
    orders = (orderRows || []).filter(o => o.order_status !== 'CANCELLED');
  } catch (_) {}

  const ordersByParty = new Map();
  orders.forEach(o => {
    if (!o.party_id) return;
    const prev = ordersByParty.get(o.party_id) || { count: 0, amount: 0 };
    prev.count += 1;
    prev.amount += Number(o.total_amount || 0);
    ordersByParty.set(o.party_id, prev);
  });

  const isConvertedLead = (st = '') => {
    const s = String(st).toLowerCase();
    return s.startsWith('07') || s.startsWith('08') || s.includes('won') || s.includes('converted') || s.includes('transfer');
  };

  const rows = targets.map(t => {
    const loc = t.location || locMap.get(t.location_id) || {};
    const locNorm = normalizeText(loc.location_name);

    const matchedLeads = leads.filter(l => {
      const locMatch = l.sales_target_location_id === t.location_id || (locNorm && normalizeText(l.city_name) === locNorm);
      if (!locMatch) return false;
      if (t.employee_id && l.assigned_to && String(l.assigned_to) !== String(t.employee_id)) return false;
      return true;
    });

    const achievedLeads = matchedLeads.length;
    const achievedConversions = matchedLeads.filter(l => isConvertedLead(l.status)).length;

    const matchedParties = parties.filter(p => {
      const meta = parsePartyMeta(p.business_nature);
      return (
        p.sales_target_location_id === t.location_id ||
        meta.sales_target_location_id === t.location_id ||
        (locNorm && normalizeText(meta.city_village || meta.location_name || '') === locNorm)
      );
    });
    const totalActiveParties = matchedParties.filter(p => String(p.party_status || '').toLowerCase() === 'active').length;
    const achievedNewParties = matchedParties.filter(p => {
      if (!p.created_at) return false;
      const dt = new Date(p.created_at);
      return dt >= new Date(startIso) && dt <= new Date(endIso);
    }).length;

    let achievedOrders = 0;
    let achievedSalesAmount = 0;
    matchedParties.forEach(p => {
      const ord = ordersByParty.get(p.id);
      if (ord) {
        achievedOrders += ord.count;
        achievedSalesAmount += ord.amount;
      }
    });

    return {
      ...t,
      location_name: loc.location_name || 'Unknown Location',
      location_code: loc.location_code || '',
      state_name: loc.state_name || '',
      district_name: loc.district_name || '',
      achieved_leads: achievedLeads,
      achieved_conversions: achievedConversions,
      achieved_new_parties: achievedNewParties,
      total_active_parties: totalActiveParties,
      achieved_orders: achievedOrders,
      achieved_sales_amount: achievedSalesAmount
    };
  });

  const summary = rows.reduce((acc, r) => {
    acc.totalTargetLeads += Number(r.target_leads || 0);
    acc.totalAchievedLeads += Number(r.achieved_leads || 0);
    acc.totalTargetConversions += Number(r.target_conversions || 0);
    acc.totalAchievedConversions += Number(r.achieved_conversions || 0);
    acc.totalTargetParties += Number(r.target_new_parties || 0);
    acc.totalAchievedParties += Number(r.achieved_new_parties || 0);
    acc.totalTargetOrders += Number(r.target_orders || 0);
    acc.totalAchievedOrders += Number(r.achieved_orders || 0);
    acc.totalTargetSales += Number(r.target_sales_amount || 0);
    acc.totalAchievedSales += Number(r.achieved_sales_amount || 0);
    return acc;
  }, {
    totalTargetLeads: 0, totalAchievedLeads: 0,
    totalTargetConversions: 0, totalAchievedConversions: 0,
    totalTargetParties: 0, totalAchievedParties: 0,
    totalTargetOrders: 0, totalAchievedOrders: 0,
    totalTargetSales: 0, totalAchievedSales: 0
  });

  return {
    rows,
    summary,
    periodRange: { startDate, endDate },
    migrationPending: false
  };
}

export async function previewExistingCityBackfill({
  tenantId = DEFAULT_TENANT_ID,
  branchCode = 'All'
} = {}) {
  await requireAuthenticatedUser();
  const adminClient = getAdminClient();
  if (!adminClient) throw new Error('Supabase not configured');
  const dbTenantId = await resolveSalesTargetTenantUuid(tenantId);

  const [locRes, leadsRes, partiesRes] = await Promise.all([
    getSalesTargetLocations({ tenantId: dbTenantId, branchCode }),
    adminClient.from('leads').select('id, city_name, state_name, district_name, our_company, sales_target_location_id').eq('tenant_id', dbTenantId),
    adminClient.from('party_master').select('id, business_nature, sales_target_location_id').eq('tenant_id', dbTenantId)
  ]);

  if (locRes.migrationPending) {
    return { migrationPending: true, uniqueCities: [], totalLeadsToLink: 0, totalPartiesToLink: 0 };
  }

  const existingByNorm = new Map();
  (locRes.locations || []).forEach(l => existingByNorm.set(l.location_name_normalized, l));

  const citySummary = new Map();
  let totalLeadsToLink = 0;
  let totalPartiesToLink = 0;

  (leadsRes.data || []).forEach(l => {
    if (!branchMatches(l.our_company, branchCode)) return;
    const raw = String(l.city_name || '').trim();
    const norm = normalizeText(raw);
    if (!norm || l.sales_target_location_id) return;
    totalLeadsToLink++;
    const prev = citySummary.get(norm) || {
      location_name: raw,
      state_name: l.state_name || '',
      district_name: l.district_name || '',
      already_in_master: existingByNorm.has(norm),
      leads_count: 0,
      parties_count: 0
    };
    prev.leads_count++;
    citySummary.set(norm, prev);
  });

  (partiesRes.data || []).forEach(p => {
    const meta = parsePartyMeta(p.business_nature);
    const ourCompany = meta.our_company || '';
    if (!branchMatches(ourCompany, branchCode)) return;
    const raw = String(meta.city_village || meta.location_name || '').trim();
    const norm = normalizeText(raw);
    if (!norm || p.sales_target_location_id || meta.sales_target_location_id) return;
    totalPartiesToLink++;
    const prev = citySummary.get(norm) || {
      location_name: raw,
      state_name: meta.state_name || meta.territory?.state || '',
      district_name: meta.district_name || (Array.isArray(meta.territory?.districts) ? meta.territory.districts[0] : '') || '',
      already_in_master: existingByNorm.has(norm),
      leads_count: 0,
      parties_count: 0
    };
    prev.parties_count++;
    citySummary.set(norm, prev);
  });

  return {
    migrationPending: false,
    uniqueCities: Array.from(citySummary.values()).sort((a, b) => (b.leads_count + b.parties_count) - (a.leads_count + a.parties_count)),
    totalLeadsToLink,
    totalPartiesToLink
  };
}

export async function executeExistingCityBackfill({
  tenantId = DEFAULT_TENANT_ID,
  branchCode = 'All',
  userId = null
} = {}) {
  await requireAdminUser({ allowModuleKeys: ['leads', 'party', 'analytics', 'settings'], requireWrite: true });
  const adminClient = getAdminClient();
  if (!adminClient) throw new Error('Supabase not configured');
  const dbTenantId = await resolveSalesTargetTenantUuid(tenantId);

  const preview = await previewExistingCityBackfill({ tenantId: dbTenantId, branchCode });
  if (preview.migrationPending) return { migrationPending: true, createdLocations: 0, linkedLeads: 0, linkedParties: 0 };

  const missingCities = preview.uniqueCities.filter(c => !c.already_in_master);
  let createdLocations = 0;

  if (missingCities.length > 0) {
    const bulkRes = await bulkUpsertSalesTargetLocations(
      missingCities.map(c => ({
        location_name: c.location_name,
        state_name: c.state_name,
        district_name: c.district_name,
        branch_code: branchCode === 'All' ? null : branchCode
      })),
      dbTenantId,
      userId
    );
    createdLocations = bulkRes.inserted;
  }

  const { locations } = await getSalesTargetLocations({ tenantId: dbTenantId, branchCode });
  const locByNorm = new Map();
  locations.forEach(l => locByNorm.set(l.location_name_normalized, l.id));

  let linkedLeads = 0;
  let linkedParties = 0;

  const { data: unlinkedLeads } = await adminClient
    .from('leads')
    .select('id, city_name, sales_target_location_id')
    .eq('tenant_id', dbTenantId)
    .is('sales_target_location_id', null)
    .not('city_name', 'is', null);

  for (const [norm, locId] of locByNorm.entries()) {
    const matchingLeadIds = (unlinkedLeads || [])
      .filter(l => normalizeText(l.city_name) === norm)
      .map(l => l.id);
    if (matchingLeadIds.length > 0) {
      for (let i = 0; i < matchingLeadIds.length; i += 200) {
        const chunk = matchingLeadIds.slice(i, i + 200);
        const { error } = await adminClient
          .from('leads')
          .update({ sales_target_location_id: locId })
          .in('id', chunk);
        if (!error) linkedLeads += chunk.length;
      }
    }
  }

  const { data: unlinkedParties } = await adminClient
    .from('party_master')
    .select('id, business_nature, sales_target_location_id')
    .eq('tenant_id', dbTenantId)
    .is('sales_target_location_id', null);

  for (const [norm, locId] of locByNorm.entries()) {
    const matchingPartyIds = (unlinkedParties || [])
      .filter(p => {
        const meta = parsePartyMeta(p.business_nature);
        return normalizeText(meta.city_village || meta.location_name || '') === norm;
      })
      .map(p => p.id);
    if (matchingPartyIds.length > 0) {
      for (let i = 0; i < matchingPartyIds.length; i += 200) {
        const chunk = matchingPartyIds.slice(i, i + 200);
        const { error } = await adminClient
          .from('party_master')
          .update({ sales_target_location_id: locId })
          .in('id', chunk);
        if (!error) linkedParties += chunk.length;
      }
    }
  }

  return { migrationPending: false, createdLocations, linkedLeads, linkedParties };
}
