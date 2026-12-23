import { NextResponse } from 'next/server';
import {
  requireAuthenticatedUser,
  checkRateLimit,
  authErrorResponse,
  AuthGuardError,
} from '@/lib/serverAuthGuard';
import { STT_PROVIDERS, TTS_PROVIDERS, VOICE_MODEL_CAPABILITIES } from '@/lib/aiConfigInternal';

export const dynamic = 'force-dynamic';

const MODELS_CACHE_TTL_MS = 10 * 60 * 1000;
let cachedOpenAiModels = { models: null, expiresAt: 0 };

const DEFAULT_MODELS = [
  "gpt-4o-mini",
  "gpt-4o",
  "gpt-4-turbo",
  "gpt-4.1",
  "gpt-4.1-mini",
  "gpt-5",
  "gpt-5-mini",
  "gpt-5.4-mini",
  "gpt-5.5",
  "gpt-5.5-instant",
  "gpt-5.5-thinking",
  "gpt-5.5-pro",
  "o3-mini",
  "o1"
];

export async function GET(req) {
  try {
    const actor = await requireAuthenticatedUser();
    const includeVoice = req ? new URL(req.url).searchParams.get('includeVoice') === 'true' : false;
    const rate = checkRateLimit(`ai_models:${actor.user.id}`, {
      maxRequests: 30,
      windowMs: 5 * 60_000,
    });
    if (!rate.allowed) {
      return NextResponse.json(
        { error: 'Too many requests. Please try again shortly.' },
        { status: 429, headers: { 'Retry-After': String(rate.retryAfterSec) } }
      );
    }

    const apiKey = process.env.OPENAI_API_KEY;
    let fetchedModels = [];

    if (apiKey) {
      if (Array.isArray(cachedOpenAiModels.models) && cachedOpenAiModels.expiresAt > Date.now()) {
        fetchedModels = cachedOpenAiModels.models;
      } else {
        try {
          const response = await fetch('https://api.openai.com/v1/models', {
            headers: { 'Authorization': `Bearer ${apiKey}` },
            cache: 'no-store',
            signal: AbortSignal.timeout(5000),
          });

          if (response.ok) {
            const data = await response.json();
            if (Array.isArray(data.data)) {
              // Filter for general chat/completion models
              fetchedModels = data.data
                .map(m => m.id)
                .filter(id => {
                  const isChatPrefix = id.startsWith('gpt-') || id.startsWith('o1') || id.startsWith('o3') || id.startsWith('o4');
                  const isExcluded = id.includes('embedding') || 
                                     id.includes('tts') || 
                                     id.includes('whisper') || 
                                     id.includes('transcribe') || 
                                     id.includes('realtime') || 
                                     id.includes('audio') || 
                                     id.includes('image');
                  return isChatPrefix && !isExcluded;
                });
              cachedOpenAiModels = { models: fetchedModels, expiresAt: Date.now() + MODELS_CACHE_TTL_MS };
            }
          }
        } catch (fetchErr) {
          console.warn('OpenAI models sync timed out/failed, falling back:', fetchErr?.message || fetchErr);
          if (Array.isArray(cachedOpenAiModels.models)) fetchedModels = cachedOpenAiModels.models;
        }
      }
    }

    // Merge default/custom models & fetched OpenAI models, deduplicating
    const allModelsSet = new Set([
      "gpt-4o-mini",
      "gpt-4o",
      "gpt-4.1",
      "gpt-4.1-mini",
      "gpt-5",
      "gpt-5-mini",
      "gpt-5.4-mini",
      "gpt-5.5-instant",
      "gpt-5.5-thinking",
      "gpt-5.5-pro",
      "o3-mini",
      "o1",
      ...fetchedModels
    ]);

    // Helper to calculate model rank score for descending order
    const getModelScore = (model) => {
      const explicit = {
        'gpt-5.5-pro': 553,
        'gpt-5.5-thinking': 552,
        'gpt-5.5-instant': 551,
        'gpt-5.5': 550,
        'gpt-5.4-pro': 543,
        'gpt-5.4-mini': 542,
        'gpt-5.4': 540,
        'gpt-5.2': 520,
        'gpt-5.1': 510,
        'gpt-5-pro': 503,
        'gpt-5-mini': 501,
        'gpt-5': 500,
        'gpt-4.1': 410,
        'gpt-4.1-mini': 409,
        'gpt-4o': 405,
        'gpt-4o-mini': 404,
        'gpt-4-turbo': 401,
        'gpt-4': 400,
        'gpt-3.5-turbo': 350,
        'o3-mini': 200,
        'o1': 100
      };
      if (explicit[model] !== undefined) return explicit[model];

      const match = model.match(/(\d+(?:\.\d+)?)/);
      if (match) {
        return parseFloat(match[1]) * 100;
      }
      return 0;
    };

    const sortedModels = Array.from(allModelsSet).sort((a, b) => {
      const scoreA = getModelScore(a);
      const scoreB = getModelScore(b);
      if (scoreA !== scoreB) {
        return scoreB - scoreA; // Descending
      }
      return b.localeCompare(a, undefined, { numeric: true, sensitivity: 'base' });
    });

    return NextResponse.json({
      models: sortedModels,
      liveSynced: fetchedModels.length > 0,
      ...(includeVoice ? {
        voiceCapabilities: VOICE_MODEL_CAPABILITIES,
        sttProviders: STT_PROVIDERS,
        ttsProviders: TTS_PROVIDERS,
      } : {}),
    }, { status: 200 });
  } catch (error) {
    if (error instanceof AuthGuardError) {
      return authErrorResponse(error);
    }
    console.error('Error fetching AI models:', error);
    return NextResponse.json({ models: DEFAULT_MODELS, liveSynced: false }, { status: 200 });
  }
}
