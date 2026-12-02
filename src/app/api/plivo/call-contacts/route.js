import { NextResponse } from 'next/server';
import { createClient } from '@/utils/supabase/server';
import { createClient as createAdminClient } from '@supabase/supabase-js';
import { CallContactsError, contactsContext, prepareOutboundContact, readContactDirectory, writeContactDirectory } from '@/lib/callCenterContacts';

const headers = { 'Cache-Control': 'private, no-store, max-age=0', Vary: 'Cookie' };

async function run(req) {
  try {
    const auth = await createClient();
    const { data: { user } } = await auth.auth.getUser();
    if (!user) throw new CallContactsError('Please sign in again.', 401);

    const params = new URL(req.url).searchParams;
    if (params.get('viewer') && params.get('viewer') !== user.id) throw new CallContactsError('Access denied.', 403);
    if (params.get('source') === 'team') throw new CallContactsError('The old Team lookup has been retired.', 410);
    const db = createAdminClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
    const context = await contactsContext(db, user.id, { tenantId: params.get('tenant_id'), branch: params.get('branch') });
    if (req.method === 'GET') return NextResponse.json(await readContactDirectory(context, params), { headers });

    if (!req.headers.get('content-type')?.startsWith('application/json') || req.headers.get('sec-fetch-site') === 'cross-site') {
      throw new CallContactsError('Open Contacts from the CRM.', 403);
    }
    if (Number(req.headers.get('content-length')) > 32000) throw new CallContactsError('Contact details are too large.', 413);
    const text = await req.text();
    if (text.length > 32000) throw new CallContactsError('Contact details are too large.', 413);
    let data;
    try { data = JSON.parse(text); } catch { throw new CallContactsError('Invalid Contacts data.'); }
    if (params.get('mode') === 'filter') {
      return NextResponse.json(await readContactDirectory(context, params, data), { headers });
    }
    if (params.get('mode') === 'outbound-contact') {
      return NextResponse.json(await prepareOutboundContact(context, params.get('source'), data), { headers });
    }
    return NextResponse.json(await writeContactDirectory(context, data), { headers });
  } catch (error) {
    const safe = error instanceof CallContactsError;
    return NextResponse.json(
      { error: safe ? error.message : 'Contacts are unavailable right now. You can enter a number manually.',
        ...(safe && error.existing && { existing: error.existing }) },
      { status: safe ? error.status : 503, headers }
    );
  }
}

export const GET = run;
export const POST = run;
