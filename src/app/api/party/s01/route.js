import { NextResponse } from 'next/server';
import { createClient as createSessionClient } from '@/utils/supabase/server';
import { createPartyMaster, updatePartyStep } from '@/app/actions/partyMaster';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request) {
  try {
    const supabase = await createSessionClient();
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) {
      return NextResponse.json(
        { success: false, error: 'Session expired. Please sign in again.' },
        { status: 401 }
      );
    }

    const body = await request.json();
    const {
      partyId = null,
      payload = null,
      tenantId = null,
      userName = null,
      mode = 'CONFIRM'
    } = body || {};

    if (!payload || typeof payload !== 'object') {
      return NextResponse.json(
        { success: false, error: 'Invalid S01 party payload.' },
        { status: 400 }
      );
    }

    const effectiveActor = userName || user.email || 'System Admin';
    let partyObj = null;

    if (partyId) {
      partyObj = await updatePartyStep(
        partyId,
        'S00_Party_Master',
        payload,
        tenantId,
        effectiveActor,
        mode
      );
    } else {
      partyObj = await createPartyMaster(
        {
          ...payload,
          party_status: 'Draft',
          onboarding_stage: 'S01_Registration',
          acquisition_source: 'DIRECT_PARTY_ENTRY'
        },
        tenantId,
        effectiveActor
      );
    }

    return NextResponse.json(
      { success: true, party: partyObj },
      {
        status: 200,
        headers: {
          'Cache-Control': 'no-store, no-cache, must-revalidate'
        }
      }
    );
  } catch (err) {
    console.error('[API /api/party/s01] Save error:', err);
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to save S01 Party Master.' },
      { status: 500 }
    );
  }
}
