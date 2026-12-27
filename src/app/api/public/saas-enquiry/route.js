import { NextResponse } from 'next/server';
import { randomBytes } from 'node:crypto';
import { createClient as createSupabaseClient } from '@supabase/supabase-js';
import { checkRateLimit } from '@/lib/serverAuthGuard';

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
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Access-Control-Max-Age': '86400',
    } : {}),
  };
}

export async function OPTIONS(request) {
  return new NextResponse(null, { status: 204, headers: corsHeaders(request) });
}

function makeEnquiryCode() {
  const d = new Date();
  const ymd = `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}${String(d.getUTCDate()).padStart(2, '0')}`;
  return `ENQ-${ymd}-${randomBytes(2).toString('hex').toUpperCase()}`;
}

/**
 * Public Contact Sales / Enterprise / Demo / Callback enquiry intake.
 * Writes strictly to standalone saas_sales_enquiries — zero touch to CRM leads/callcenter.
 */
export async function POST(request) {
  try {
    const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || request.headers.get('x-real-ip')?.trim() || 'unknown';
    const rate = checkRateLimit(`saas_enquiry:${ip}`, { maxRequests: 6, windowMs: 15 * 60_000 });
    if (!rate.allowed) {
      return NextResponse.json(
        { success: false, error: 'Too many enquiries from this network. Please wait a few minutes and try again.' },
        { status: 429, headers: corsHeaders(request, { 'Cache-Control': 'no-store' }) }
      );
    }

    let body = {};
    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { success: false, error: 'Invalid JSON body.' },
        { status: 400, headers: corsHeaders(request) }
      );
    }

    if (String(body?.website || body?.honeypot || '').trim().length > 0) {
      return NextResponse.json(
        { success: true, ignored: true },
        { status: 200, headers: corsHeaders(request, { 'Cache-Control': 'no-store' }) }
      );
    }

    const company = String(body?.companyName || body?.company || '').trim().slice(0, 140);
    const contactName = String(body?.contactName || body?.fullName || body?.name || '').trim().slice(0, 120);
    const contactEmail = String(body?.contactEmail || body?.email || '').trim().toLowerCase().slice(0, 160);
    const contactPhone = String(body?.contactPhone || body?.phone || '').replace(/[^\d+ -]/g, '').trim().slice(0, 20);
    const rawUsers = body?.userCount ?? body?.users;
    const rawBranches = body?.branchCount ?? body?.branches;
    const billingMonths = [1, 3, 6, 12].includes(Number(body?.billingMonths)) ? Number(body.billingMonths) : null;
    const rawMessage = String(body?.notes || body?.message || '').trim().slice(0, 950);
    const notes = [billingMonths ? `Billing cycle: ${billingMonths}m` : '', rawMessage].filter(Boolean).join(' | ').slice(0, 1000) || null;
    const enquiryType = ['CONTACT_SALES', 'PRICING', 'CUSTOM_PLAN', 'ENTERPRISE', 'TRIAL', 'ABANDONED_CHECKOUT', 'DEMO', 'CALLBACK'].includes(String(body?.enquiryType || '').toUpperCase())
      ? String(body.enquiryType).toUpperCase()
      : 'CONTACT_SALES';

    if (company.length < 2 || contactName.length < 2 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactEmail)) {
      return NextResponse.json(
        { success: false, error: 'Enter valid company name, contact name and email.' },
        { status: 400, headers: corsHeaders(request) }
      );
    }

    const admin = createSupabaseClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const enquiryCode = makeEnquiryCode();

    const { error } = await admin.from('saas_sales_enquiries').insert({
      enquiry_code: enquiryCode,
      enquiry_type: enquiryType,
      company_name: company,
      contact_name: contactName,
      contact_email: contactEmail,
      contact_phone: contactPhone || null,
      interested_plan_id: body?.planId ? String(body.planId).slice(0, 48) : null,
      user_count: rawUsers !== undefined && rawUsers !== null && rawUsers !== '' ? Math.max(1, Math.min(100000, Math.floor(Number(rawUsers) || 1))) : null,
      branch_count: rawBranches !== undefined && rawBranches !== null && rawBranches !== '' ? Math.max(1, Math.min(1000, Math.floor(Number(rawBranches) || 1))) : null,
      required_modules: Array.isArray(body?.requiredModules) ? body.requiredModules.slice(0, 30) : [],
      source: String(body?.source || 'website').slice(0, 60),
      campaign: body?.campaign ? String(body.campaign).slice(0, 80) : null,
      notes,
      stage: 'NEW',
      ip_address: ip,
    });

    if (error) {
      if (['42P01', 'PGRST205'].includes(error.code)) {
        return NextResponse.json(
          { success: false, error: 'Sales enquiry table (migration 85) is pending in Supabase.' },
          { status: 503, headers: corsHeaders(request) }
        );
      }
      throw error;
    }

    return NextResponse.json({
      success: true,
      enquiryCode,
      message: `Enquiry ${enquiryCode} received. Our team will follow up shortly.`,
    }, { status: 201, headers: corsHeaders(request, { 'Cache-Control': 'no-store' }) });
  } catch (err) {
    return NextResponse.json(
      { success: false, error: err?.message || 'Could not submit enquiry.' },
      { status: 500, headers: corsHeaders(request) }
    );
  }
}
