import { NextResponse } from 'next/server';
import plivo from 'plivo';
import {
  requireAuthenticatedUser,
  assertCanControlPlivoRoom,
  authErrorResponse,
} from '@/lib/serverAuthGuard';

export async function POST(req) {
  try {
    const actor = await requireAuthenticatedUser();
    const { roomName, memberId, action } = await req.json();
    if (!roomName || !memberId || !action) {
      return NextResponse.json({ error: 'Missing parameters' }, { status: 400 });
    }

    await assertCanControlPlivoRoom(actor, roomName);

    const client = new plivo.Client(process.env.PLIVO_AUTH_ID, process.env.PLIVO_AUTH_TOKEN);

    if (action === 'mute') {
      await client.conferences.muteMember(roomName, memberId);
    } else if (action === 'unmute') {
      await client.conferences.unmuteMember(roomName, memberId);
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    if (error?.status) return authErrorResponse(error);
    console.error('Mute action error:', error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
