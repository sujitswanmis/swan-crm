import { NextResponse } from 'next/server';
import { upgradeWebSocket } from '@vercel/functions';
import { verifyVoiceSessionToken } from '@/lib/aiVoicePipeline';
import { handleVoiceStreamConnection } from '@/lib/aiVoiceRealtimeStream';

export const runtime = 'nodejs';
export const preferredRegion = ['bom1'];
export const maxDuration = 800;

export async function GET(req) {
  const url = new URL(req.url);
  const token = url.searchParams.get('token') || '';
  const session = verifyVoiceSessionToken(token);
  if (!session?.tenantId || !session.callLogId || !session.callUuid || session.kind ||
    (session.testCallEvent && session.testCallEvent !== 'answer')) {
    return NextResponse.json({ error: 'Unauthorized voice stream token' }, { status: 401 });
  }

  const upgradeHeader = (req.headers.get('upgrade') || '').toLowerCase();
  if (upgradeHeader !== 'websocket') {
    return NextResponse.json(
      {
        ready: true,
        region: 'bom1',
        maxDuration: 800,
        note: 'Connect via wss:// using Plivo <Stream bidirectional="true">',
      },
      { status: 426, headers: { Upgrade: 'websocket' } }
    );
  }

  return upgradeWebSocket((ws) => handleVoiceStreamConnection(ws, {
    session,
    token,
    urlOrigin: url.origin,
  }));
}
