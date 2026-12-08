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
    if (action === 'hold') {
      // Do NOT deafen the member, otherwise they cannot hear the hold music!
      await client.conferences.muteMember(roomName, memberId);
      try {
        await client.conferences.playAudioToMember(roomName, memberId, `https://www.soundhelix.com/examples/mp3/SoundHelix-Song-1.mp3`);
      } catch (e) {
        console.error('Failed to play hold music:', e);
      }
    } else if (action === 'unhold') {
      try {
        await client.conferences.stopPlayingAudioToMember(roomName, memberId);
      } catch (e) {
        console.error('Failed to stop hold music:', e);
      }
      await client.conferences.unmuteMember(roomName, memberId);
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    if (error?.status) return authErrorResponse(error);
    console.error('Hold action error:', error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
