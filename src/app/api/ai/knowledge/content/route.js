import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import {
  requireAuthenticatedUser,
  isSwanTenantOrCompany,
  authErrorResponse,
} from '@/lib/serverAuthGuard';

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY
);

const SWAN_DOC_IDS = [
  '00000000-0000-0000-0000-000000000001',
  'tnt00002',
  'swan',
  'nsmlr',
  'nstlp',
  'nstl',
  'nse',
  'nse-1',
  'nse-2',
  'nse-6',
  'nscpl',
  'nsacpl',
];

function canAccessDocument(rawTitle, actor) {
  if (actor.isMaster) return true;
  const titleStr = String(rawTitle || '');
  if (/^(?:\[tenant:[^\]]+\])?(?:\[branch:[^\]]+\])?\[public\]/.test(titleStr)) {
    // Public docs still respect tenant prefix if present
    const tMatch = titleStr.match(/^\[tenant:([^\]]+)\]/);
    if (!tMatch) return true;
  }

  const tenantMatch = titleStr.match(/^\[tenant:([^\]]+)\]/);
  const actorIsSwan = isSwanTenantOrCompany(actor.tenantId, actor.company);
  if (!tenantMatch) {
    return actorIsSwan;
  }
  const docTenantLower = tenantMatch[1].toLowerCase().trim();
  if (actorIsSwan) {
    return SWAN_DOC_IDS.some((id) => docTenantLower.includes(id));
  }
  const tLower = String(actor.tenantId || '').toLowerCase().trim();
  const cLower = String(actor.company || '').toLowerCase().trim();
  return docTenantLower === tLower || (cLower && docTenantLower === cLower);
}

export async function GET(req) {
  try {
    const actor = await requireAuthenticatedUser();
    const { searchParams } = new URL(req.url);
    const id = searchParams.get('id');

    if (!id) return NextResponse.json({ error: 'ID required' }, { status: 400 });

    const { data, error } = await supabase
      .from('company_documents')
      .select('title, content')
      .eq('id', id)
      .single();

    if (error) throw error;
    if (!canAccessDocument(data?.title, actor)) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    return NextResponse.json({ content: data.content });
  } catch (error) {
    if (error?.status) return authErrorResponse(error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
