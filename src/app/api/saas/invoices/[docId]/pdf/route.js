import { NextResponse } from 'next/server';
import { createClient as createSupabaseClient } from '@supabase/supabase-js';
import { requireSaasTenant, SAAS_UUID } from '@/lib/saasAccess';
import { canOpenBilling } from '@/lib/saasTenantCenter';
import sharp from 'sharp';
import { renderBillingDocumentHtml, renderBillingPdf } from '@/lib/saasInvoices';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

function getAdminClient() {
  return createSupabaseClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY,
    { auth: { persistSession: false, autoRefreshToken: false } }
  );
}

/**
 * Serves an immutable, printable HTML/PDF billing document strictly scoped to
 * the owning Tenant Admin or Master Admin.
 */
export async function GET(_request, context) {
  try {
    const resolved = await context.params;
    const docId = String(resolved?.docId || '').trim();
    if (!SAAS_UUID.test(docId)) {
      return NextResponse.json({ error: 'Invalid document ID.' }, { status: 400 });
    }

    const admin = getAdminClient();
    const { data: doc, error } = await admin
      .from('saas_billing_documents')
      .select('*')
      .eq('id', docId)
      .maybeSingle();
    if (error) {
      if (['42P01', 'PGRST205'].includes(error.code)) {
        return NextResponse.json({ error: 'Billing documents migration 83 is pending.' }, { status: 503 });
      }
      throw error;
    }
    if (!doc) {
      return NextResponse.json({ error: 'Document not found.' }, { status: 404 });
    }

    const actor=await requireSaasTenant(admin, doc.tenant_id, { manage: true });
    if (!actor.master && (!canOpenBilling(actor.role.role,actor.role.module_access) || actor.role.is_approved !== true)) throw new Error('Billing permission required.');

    if (new URL(_request.url).searchParams.get('view') !== 'print') {
      const pdf = await renderBillingPdf(doc, sharp);
      return new NextResponse(pdf, { headers: {
        'Content-Type':'application/pdf','Cache-Control':'no-store','X-Content-Type-Options':'nosniff',
        'Content-Disposition':'attachment; filename="'+doc.doc_number.replace(/[^A-Za-z0-9_-]/g,'_')+'.pdf"',
      }});
    }
    const html = renderBillingDocumentHtml(doc);
    return new NextResponse(html, {
      status: 200,
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
        'Content-Disposition': `inline; filename="${doc.doc_number.replace(/[^A-Za-z0-9_-]/g, '_')}.html"`,
      },
    });
  } catch (err) {
    return NextResponse.json(
      { error: err?.message || 'Unable to load billing document.' },
      { status: 403, headers: { 'Cache-Control': 'no-store' } }
    );
  }
}
