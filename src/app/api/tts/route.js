import { NextResponse } from 'next/server';
import {
  requireAuthenticatedUser,
  checkRateLimit,
  authErrorResponse,
  AuthGuardError,
} from '@/lib/serverAuthGuard';

const ALLOWED_VOICES = new Set(['alloy', 'echo', 'fable', 'onyx', 'nova', 'shimmer']);
const CHAT_TTS_VOICES = new Set(['ash', 'coral', 'sage']);
const CHAT_MINI_TTS_VOICES = new Set(['ballad', 'verse', 'marin', 'cedar']);
const MAX_TTS_LENGTH = 4096;

export async function POST(req) {
  try {
    const actor = await requireAuthenticatedUser();

    const rate = checkRateLimit(`tts:${actor.user.id}`, {
      maxRequests: 20,
      windowMs: 5 * 60_000,
    });
    if (!rate.allowed) {
      return NextResponse.json(
        { error: 'Too many TTS requests. Please wait a moment and try again.' },
        {
          status: 429,
          headers: { 'Retry-After': String(rate.retryAfterSec) },
        }
      );
    }

    const body = await req.json().catch(() => null);
    const text = typeof body?.text === 'string' ? body.text.trim() : '';
    const rawVoice = typeof body?.voice === 'string' ? body.voice.trim().toLowerCase() : 'alloy';
    const assistantChat = body?.channel === 'ai_assistant_chat';
    const useMiniTts = assistantChat && CHAT_MINI_TTS_VOICES.has(rawVoice);
    const allowed = ALLOWED_VOICES.has(rawVoice) || useMiniTts || (assistantChat && CHAT_TTS_VOICES.has(rawVoice));
    const voice = allowed ? rawVoice : 'alloy';

    if (!text) {
      return NextResponse.json({ error: 'Text is required' }, { status: 400 });
    }
    if (text.length > MAX_TTS_LENGTH) {
      return NextResponse.json(
        { error: `Text must not exceed ${MAX_TTS_LENGTH} characters` },
        { status: 400 }
      );
    }

    const apiKey = process.env.OPENAI_API_KEY;
    if (!apiKey) {
      return NextResponse.json({ error: 'TTS service is not configured' }, { status: 500 });
    }

    const response = await fetch('https://api.openai.com/v1/audio/speech', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${apiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        model: useMiniTts ? 'gpt-4o-mini-tts' : 'tts-1',
        input: text,
        voice
      })
    });

    if (!response.ok) {
      const errorData = await response.text();
      console.error('OpenAI TTS Error:', response.status, errorData);
      return NextResponse.json({ error: 'Failed to generate speech' }, { status: response.status >= 500 ? 502 : response.status });
    }

    const arrayBuffer = await response.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);

    return new NextResponse(buffer, {
      status: 200,
      headers: {
        'Content-Type': 'audio/mpeg',
        'Content-Length': buffer.length.toString()
      }
    });

  } catch (error) {
    if (error instanceof AuthGuardError) {
      return authErrorResponse(error);
    }
    console.error('TTS API Error:', error);
    return NextResponse.json({ error: 'Failed to generate speech' }, { status: 500 });
  }
}
