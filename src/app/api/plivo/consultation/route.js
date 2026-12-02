import { NextResponse } from 'next/server';
import { createClient } from '@/utils/supabase/server';
import { CallContactsError, resolveContactDial } from '@/lib/callCenterContacts';
import {
  ConsultationError, openConsultation, consultationBaseUrl,
  startConsultation, prepareCallControls, consultationAction, consultationStatus,
} from '@/lib/plivoConsultation';

export const maxDuration = 60;

async function handle(req) {
  try {
    const auth = await createClient();
    const { data: { user } } = await auth.auth.getUser();
    if (!user) return NextResponse.json({ error: 'Please sign in again.' }, { status: 401 });
    const body = req.method === 'GET'
      ? { roomName: new URL(req.url).searchParams.get('room') }
      : await req.json();
    const ctx = await openConsultation(body.roomName, user.id);
    const directoryContact = req.method === 'POST' && body.action === 'start' && body.contactRef
      ? await resolveContactDial(ctx.db, user.id, body.roomName, body.contactRef)
      : null;
    const result = req.method === 'GET'
      ? await consultationStatus(ctx)
      : body.action === 'start'
        ? await startConsultation(ctx, directoryContact?.phone ?? body.participantNumber, consultationBaseUrl(req),
          directoryContact ? { directoryContact } : undefined)
        : body.action === 'prepare-controls'
          ? await prepareCallControls(ctx, body.role, body.control, consultationBaseUrl(req))
          : await consultationAction(ctx, body.action, body);
    return NextResponse.json({ success: true, consultation: result }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    const safe = error instanceof ConsultationError || error instanceof CallContactsError;
    if (!safe) console.error('Consultation controls:', error.message);
    return NextResponse.json({ error: safe ? error.message : 'Call controls could not complete. Please check the call status.' },
      { status: safe ? error.status : 502 });
  }
}

export const GET = handle;
export const POST = handle;
