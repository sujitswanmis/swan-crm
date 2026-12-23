'use server';

import {
  getStatesCentral,
  createStateCentral,
  getDistrictsCentral,
  createDistrictCentral,
  createSubdistrictCentral,
  resolveLocationAliasCentral,
  submitLocationRequest
} from '@/app/actions/centralLocationMaster';

/**
 * Legacy compatibility facade delegating directly to centralLocationMaster.js
 * Preserves existing signatures & field shapes (name/code + state_name/district_name).
 */

export async function getStates() {
  const rows = await getStatesCentral();
  return (rows || []).map(s => ({
    ...s,
    name: s.name || s.state_name || '',
    code: s.state_code || s.code || ''
  }));
}

export async function createState(stateData = {}) {
  const data = await createStateCentral({
    country_id: stateData.country_id,
    state_name: stateData.state_name || stateData.name,
    state_code: stateData.state_code || stateData.code,
    state_type: stateData.state_type || 'STATE',
    official_code: stateData.official_code || ''
  });
  return {
    ...data,
    name: data.name || data.state_name || '',
    code: data.state_code || data.code || ''
  };
}

export async function getDistricts(stateId) {
  if (!stateId) return [];
  const rows = await getDistrictsCentral(stateId);
  return (rows || []).map(d => ({
    ...d,
    name: d.name || d.district_name || '',
    code: d.district_code || d.code || ''
  }));
}

export async function createDistrict(districtData = {}) {
  const data = await createDistrictCentral({
    state_id: districtData.state_id,
    district_name: districtData.district_name || districtData.name,
    district_code: districtData.district_code || districtData.code,
    official_code: districtData.official_code || ''
  });
  return {
    ...data,
    name: data.name || data.district_name || '',
    code: data.district_code || data.code || ''
  };
}

export async function createSubdistrict(subdistrictData = {}) {
  const res = await createSubdistrictCentral({
    state_id: subdistrictData.state_id,
    district_id: subdistrictData.district_id,
    district_name: subdistrictData.district_name,
    subdistrict_name: subdistrictData.subdistrict_name || subdistrictData.name,
    subdistrict_code: subdistrictData.subdistrict_code || subdistrictData.code,
    subdistrict_type: subdistrictData.subdistrict_type || 'TEHSIL'
  });
  if (res && res.success === false) {
    throw new Error(res.error || 'Failed to register sub-district.');
  }
  const data = res?.data || res;
  return {
    ...data,
    name: data?.name || data?.subdistrict_name || '',
    code: data?.subdistrict_code || data?.code || ''
  };
}

export async function resolveLocationAlias(rawName) {
  if (!rawName) return null;
  const result = await resolveLocationAliasCentral(rawName, 'DISTRICT');
  if (result?.name) return result.name;
  return String(rawName).trim();
}

export async function createLocationRequest(reqData = {}) {
  return await submitLocationRequest(reqData);
}
