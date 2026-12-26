import { NextResponse } from 'next/server';
import {
  requireAuthenticatedUser,
  checkRateLimit,
  authErrorResponse,
  AuthGuardError,
} from '@/lib/serverAuthGuard';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MAX_AUDIO_BYTES = 5 * 1024 * 1024; // 5 MB safety cap
const MIN_AUDIO_BYTES = 256;
const ALLOWED_MIME_PREFIXES = [
  'audio/webm',
  'audio/ogg',
  'audio/wav',
  'audio/x-wav',
  'audio/mpeg',
  'audio/mp3',
  'audio/mp4',
  'audio/x-m4a',
  'audio/flac',
];

function getExtensionForMime(mime = '') {
  const clean = String(mime || '').toLowerCase().split(';')[0].trim();
  if (clean.includes('ogg')) return 'ogg';
  if (clean.includes('wav')) return 'wav';
  if (clean.includes('mp4') || clean.includes('m4a')) return 'm4a';
  if (clean.includes('mpeg') || clean.includes('mp3')) return 'mp3';
  if (clean.includes('flac')) return 'flac';
  return 'webm';
}

function normalizeLanguageCode(rawLang = '') {
  const clean = String(rawLang || '').trim().toLowerCase();
  if (!clean) return '';
  const code = clean.split(/[-_]/)[0];
  return /^[a-z]{2}$/.test(code) ? code : '';
}

export async function POST(req) {
  try {
    const actor = await requireAuthenticatedUser();

    const rate = checkRateLimit(`stt:${actor.user.id}`, {
      maxRequests: 60,
      windowMs: 5 * 60_000,
    });
    if (!rate.allowed) {
      return NextResponse.json(
        { error: 'Too many voice dictation requests. Please wait a moment and try again.' },
        {
          status: 429,
          headers: { 'Retry-After': String(rate.retryAfterSec) },
        }
      );
    }

    const apiKey = process.env.OPENAI_API_KEY;
    if (!apiKey) {
      return NextResponse.json(
        { error: 'Speech-to-Text service is not configured on this server.' },
        { status: 503 }
      );
    }

    const formData = await req.formData().catch(() => null);
    if (!formData) {
      return NextResponse.json({ error: 'Invalid audio upload payload.' }, { status: 400 });
    }

    const audio = formData.get('audio') || formData.get('file');
    if (!audio || typeof audio.arrayBuffer !== 'function') {
      return NextResponse.json({ error: 'Audio file is required.' }, { status: 400 });
    }

    const size = Number(audio.size || 0);
    if (size < MIN_AUDIO_BYTES) {
      return NextResponse.json({ success: true, text: '' });
    }
    if (size > MAX_AUDIO_BYTES) {
      return NextResponse.json(
        { error: 'Audio clip exceeds the 5 MB limit.' },
        { status: 413 }
      );
    }

    const baseMime = String(audio.type || 'audio/webm').toLowerCase().split(';')[0].trim();
    const mimeAllowed = !baseMime || ALLOWED_MIME_PREFIXES.some((p) => baseMime.startsWith(p));
    if (!mimeAllowed) {
      return NextResponse.json(
        { error: `Unsupported audio format: ${baseMime}` },
        { status: 400 }
      );
    }

    const ext = getExtensionForMime(baseMime);
    const arrayBuffer = await audio.arrayBuffer();
    const uploadBlob = new Blob([arrayBuffer], { type: baseMime || 'audio/webm' });

    const upstreamForm = new FormData();
    upstreamForm.append('file', uploadBlob, `dictation.${ext}`);
    upstreamForm.append('model', 'gpt-4o-mini-transcribe');
    const langCode = normalizeLanguageCode(formData.get('lang'));
    if (langCode) {
      upstreamForm.append('language', langCode);
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 20_000);
    let upstreamRes;
    try {
      upstreamRes = await fetch('https://api.openai.com/v1/audio/transcriptions', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
        },
        body: upstreamForm,
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timeout);
    }

    if (!upstreamRes.ok) {
      const errText = await upstreamRes.text().catch(() => '');
      console.error('[api/stt] OpenAI transcription failed:', upstreamRes.status, errText.slice(0, 300));
      return NextResponse.json(
        { error: 'Voice transcription failed. Please try again.' },
        { status: 502 }
      );
    }

    const result = await upstreamRes.json().catch(() => ({}));
    const text = typeof result?.text === 'string' ? result.text.trim() : '';

    return NextResponse.json({
      success: true,
      text,
    });
  } catch (err) {
    if (err instanceof AuthGuardError) {
      return authErrorResponse(err);
    }
    if (err?.name === 'AbortError') {
      return NextResponse.json({ error: 'Voice transcription timed out.' }, { status: 504 });
    }
    console.error('[api/stt] Unexpected error:', err?.message || err);
    return NextResponse.json(
      { error: 'Unable to process voice dictation.' },
      { status: 500 }
    );
  }
}
