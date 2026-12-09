import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { waitUntil } from '@vercel/functions';
import { verifyVoiceSessionToken, saveInterimVoiceSpeech } from '@/lib/aiVoicePipeline';

export const preferredRegion = ['bom1'];
export const maxDuration = 15;

function getAdmin() {
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
    return null;
  }
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY,
    { auth: { persistSession: false, autoRefreshToken: false } }
  );
}

/**
 * Receives real-time Plivo `<GetInput interimSpeechResultsCallback>` events so short Hindi/Hinglish
 * utterances are recovered even if Plivo later emits a timeout or blank final `Speech` field.
 */
export async function POST(req) {
  try {
    const url = new URL(req.url);
    const token = url.searchParams.get('token') || '';
    const session = verifyVoiceSessionToken(token);
    if (!session) {
      return NextResponse.json({ ok: false }, { status: 403 });
    }

    const turnIndex = Math.max(1, Number.parseInt(url.searchParams.get('turn') || '1', 10) || 1);
    const rawBody = await req.text().catch(() => '');
    const form = Object.fromEntries(new URLSearchParams(rawBody));

    const stable = String(form.StableSpeech || form.stable_speech || '').trim();
    const unstable = String(form.UnstableSpeech || form.unstable_speech || '').trim();
    const speech = stable || unstable || String(form.Speech || form.SpeechResult || '').trim();
    const callUuid = String(form.CallUUID || form.call_uuid || session.callUuid || '').trim();
    const stability = Number.parseFloat(form.Stability || form.stability || '0') || 0;

    if (speech) {
      const supabase = getAdmin();
      const saveJob = saveInterimVoiceSpeech({
        supabase,
        callUuid,
        callLogId: session.callLogId,
        turnIndex,
        speech,
        stability,
      });
      if (supabase && session.callLogId) {
        waitUntil(saveJob);
      } else {
        await saveJob;
      }
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    console.warn('AI Voice Interim warning:', err?.message || err);
    return NextResponse.json({ ok: true });
  }
}
