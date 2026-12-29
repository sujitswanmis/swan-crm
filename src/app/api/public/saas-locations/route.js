import { NextResponse } from 'next/server';
import { createClient as createSupabaseClient } from '@supabase/supabase-js';
import { checkRateLimit } from '@/lib/serverAuthGuard';
import { INDIAN_STATES, INDIAN_DISTRICTS_MAP } from '@/constants/indianLocations';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CACHE_HEADERS = { 'Cache-Control': 'public, s-maxage=300, stale-while-revalidate=600' };

function getReadOnlyAdmin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createSupabaseClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

function fallbackCountries() {
  return [{ id: 'fallback:IND', code: 'IND', name: 'India' }];
}

function fallbackStates() {
  return INDIAN_STATES
    .slice()
    .sort((a, b) => a.localeCompare(b))
    .map(name => ({ id: `fallback:${name}`, country_id: 'fallback:IND', code: '', name }));
}

function fallbackDistricts(stateName, stateId) {
  const target = String(stateName || '').trim();
  const key = Object.keys(INDIAN_DISTRICTS_MAP).find(k => k.toLowerCase() === target.toLowerCase());
  if (!key) return [];
  return (INDIAN_DISTRICTS_MAP[key] || [])
    .slice()
    .sort((a, b) => a.localeCompare(b))
    .map(name => ({ id: `fallback:${name}`, state_id: stateId || `fallback:${key}`, code: '', name }));
}

/**
 * Public, strictly read-only Location Master endpoint for /workspace-signup.
 * Returns ONLY active country/state/district names & IDs (zero tenant or user data).
 */
export async function GET(request) {
  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim()
    || request.headers.get('x-real-ip')?.trim()
    || 'unknown';
  const rate = checkRateLimit(`saas_pub_loc:${ip}`, { maxRequests: 120, windowMs: 60_000 });
  if (!rate.allowed) {
    return NextResponse.json(
      { success: false, error: 'Too many location requests. Please slow down.' },
      { status: 429, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const { searchParams } = new URL(request.url);
  const rawLevel = String(searchParams.get('level') || 'states').trim().toLowerCase();
  const level = ['countries', 'states', 'districts'].includes(rawLevel) ? rawLevel : 'states';
  const countryId = String(searchParams.get('countryId') || '').trim();
  const stateId = String(searchParams.get('stateId') || '').trim();
  const stateName = String(searchParams.get('stateName') || '').trim().slice(0, 120);

  const admin = getReadOnlyAdmin();

  try {
    if (level === 'countries') {
      if (!admin) {
        return NextResponse.json({ success: true, level: 'countries', items: fallbackCountries() }, { status: 200, headers: CACHE_HEADERS });
      }
      const { data, error } = await admin
        .from('location_countries')
        .select('id,code,name')
        .neq('status', 'INACTIVE')
        .order('name', { ascending: true })
        .limit(300);
      if (error || !Array.isArray(data) || data.length === 0) {
        return NextResponse.json({ success: true, level: 'countries', items: fallbackCountries() }, { status: 200, headers: CACHE_HEADERS });
      }
      return NextResponse.json({ success: true, level: 'countries', items: data }, { status: 200, headers: CACHE_HEADERS });
    }

    if (level === 'states') {
      const wantsDefaultIndia = !countryId || countryId === 'fallback:IND';
      if (!admin) {
        return NextResponse.json(
          { success: true, level: 'states', items: wantsDefaultIndia ? fallbackStates() : [] },
          { status: 200, headers: CACHE_HEADERS }
        );
      }

      let resolvedCountryId = UUID_REGEX.test(countryId) ? countryId : '';
      let isIndia = wantsDefaultIndia;

      if (!resolvedCountryId && wantsDefaultIndia) {
        const { data: indiaRow } = await admin
          .from('location_countries')
          .select('id,code,name')
          .or('code.eq.IND,name.ilike.India')
          .neq('status', 'INACTIVE')
          .limit(1)
          .maybeSingle();
        if (indiaRow?.id) resolvedCountryId = indiaRow.id;
      } else if (resolvedCountryId) {
        const { data: cRow } = await admin
          .from('location_countries')
          .select('code,name')
          .eq('id', resolvedCountryId)
          .maybeSingle();
        if (cRow) {
          isIndia = String(cRow.code || '').toUpperCase() === 'IND' || String(cRow.name || '').toLowerCase() === 'india';
        }
      }

      if (!resolvedCountryId) {
        return NextResponse.json(
          { success: true, level: 'states', items: isIndia ? fallbackStates() : [] },
          { status: 200, headers: CACHE_HEADERS }
        );
      }

      const { data, error } = await admin
        .from('location_states')
        .select('id,country_id,code,name')
        .eq('country_id', resolvedCountryId)
        .neq('status', 'INACTIVE')
        .order('name', { ascending: true })
        .limit(500);

      if (error || !Array.isArray(data) || data.length === 0) {
        return NextResponse.json(
          { success: true, level: 'states', items: isIndia ? fallbackStates() : [] },
          { status: 200, headers: CACHE_HEADERS }
        );
      }
      return NextResponse.json({ success: true, level: 'states', items: data }, { status: 200, headers: CACHE_HEADERS });
    }

    // level === 'districts'
    if (stateId.startsWith('fallback:')) {
      const fbName = stateName || stateId.slice('fallback:'.length);
      return NextResponse.json(
        { success: true, level: 'districts', items: fallbackDistricts(fbName, stateId) },
        { status: 200, headers: CACHE_HEADERS }
      );
    }

    if (!UUID_REGEX.test(stateId)) {
      return NextResponse.json(
        { success: true, level: 'districts', items: fallbackDistricts(stateName, stateId) },
        { status: 200, headers: CACHE_HEADERS }
      );
    }

    if (!admin) {
      return NextResponse.json(
        { success: true, level: 'districts', items: fallbackDistricts(stateName, stateId) },
        { status: 200, headers: CACHE_HEADERS }
      );
    }

    const { data, error } = await admin
      .from('location_districts')
      .select('id,state_id,code,name')
      .eq('state_id', stateId)
      .neq('status', 'INACTIVE')
      .order('name', { ascending: true })
      .limit(500);

    if (error || !Array.isArray(data) || data.length === 0) {
      return NextResponse.json(
        { success: true, level: 'districts', items: fallbackDistricts(stateName, stateId) },
        { status: 200, headers: CACHE_HEADERS }
      );
    }

    return NextResponse.json({ success: true, level: 'districts', items: data }, { status: 200, headers: CACHE_HEADERS });
  } catch {
    if (level === 'countries') {
      return NextResponse.json({ success: true, level: 'countries', items: fallbackCountries() }, { status: 200, headers: CACHE_HEADERS });
    }
    if (level === 'states' && (!countryId || countryId === 'fallback:IND')) {
      return NextResponse.json({ success: true, level: 'states', items: fallbackStates() }, { status: 200, headers: CACHE_HEADERS });
    }
    if (level === 'districts') {
      return NextResponse.json({ success: true, level: 'districts', items: fallbackDistricts(stateName, stateId) }, { status: 200, headers: CACHE_HEADERS });
    }
    return NextResponse.json({ success: true, level, items: [] }, { status: 200, headers: CACHE_HEADERS });
  }
}
