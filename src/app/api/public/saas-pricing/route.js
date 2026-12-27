import { NextResponse } from 'next/server';
import { createClient as createSupabaseClient } from '@supabase/supabase-js';
import { createPlanCatalog } from '@/config/saasPlanCatalog';
import { sanitizePublicPlanCatalog } from '@/lib/saasPublicCatalog';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

function resolveAllowedOrigin(request) {
  const origin = String(request?.headers?.get('origin') || '').trim();
  if (!origin) return '';
  if (origin === 'https://supujacreations.com' || origin === 'https://www.supujacreations.com') {
    return origin;
  }
  if (process.env.NODE_ENV !== 'production' && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin)) {
    return origin;
  }
  return '';
}

function corsHeaders(request, base = {}) {
  const allowed = resolveAllowedOrigin(request);
  return {
    ...base,
    Vary: 'Origin',
    ...(allowed ? {
      'Access-Control-Allow-Origin': allowed,
      'Access-Control-Allow-Methods': 'GET, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
      'Access-Control-Max-Age': '86400',
    } : {}),
  };
}

export async function OPTIONS(request) {
  return new NextResponse(null, { status: 204, headers: corsHeaders(request) });
}

/**
 * Public, strictly sanitized pricing endpoint (no login required).
 * Returns ONLY active + public plans from the latest effective published revision.
 * Never exposes private plans, drafts, negotiated tenant rates, costs or margins.
 */
export async function GET(request) {
  try {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!url || !key) {
      return NextResponse.json(
        { success: true, ...sanitizePublicPlanCatalog(createPlanCatalog(), { revision: 0, isPreview: true }) },
        { status: 200, headers: corsHeaders(request, { 'Cache-Control': 'public, s-maxage=60, stale-while-revalidate=300' }) }
      );
    }
    const admin = createSupabaseClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data, error } = await admin
      .from('saas_plan_versions')
      .select('revision,catalog,effective_at')
      .eq('operation', 'publish')
      .lte('effective_at', new Date().toISOString())
      .order('revision', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (error && !['42P01', 'PGRST205'].includes(error.code)) throw error;
    const payload = data
      ? sanitizePublicPlanCatalog(data.catalog, { revision: data.revision, effectiveAt: data.effective_at, isPreview: false })
      : sanitizePublicPlanCatalog(createPlanCatalog(), { revision: 0, isPreview: true });

    return NextResponse.json(
      { success: true, ...payload },
      { status: 200, headers: corsHeaders(request, { 'Cache-Control': 'public, s-maxage=60, stale-while-revalidate=300' }) }
    );
  } catch {
    return NextResponse.json(
      { success: false, error: 'Pricing catalog temporarily unavailable.' },
      { status: 500, headers: corsHeaders(request, { 'Cache-Control': 'no-store' }) }
    );
  }
}
