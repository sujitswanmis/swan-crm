import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { requireAdminUser, authErrorResponse } from '@/lib/serverAuthGuard';
import { resolveAiTenantContext } from '@/lib/aiChatContext';
import { backfillPlivoRecordingUrl } from '@/lib/aiVoicePipeline';
import { getWorkspaceTelephonyConfig } from '@/utils/telephonyConfig';

const AI_CALL_MODULES = ['aicallcenter', 'aiadmin', 'calladmin'];
const MAX_CACHED_RECORDINGS = 24;
const RECORDING_CACHE_TTL_MS = 5 * 60_000;
const recordingAudioCache = new Map();

function getAdmin() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY,
    { auth: { persistSession: false, autoRefreshToken: false } }
  );
}

function buildRecordingFilename(callLog) {
  const rawPhone =
    callLog?.call_direction === 'incoming'
      ? callLog?.caller_number
      : callLog?.receiver_number;
  const cleanPhone = String(rawPhone || callLog?.id || 'call')
    .replace(/[^0-9a-zA-Z_-]/g, '')
    .slice(-15) || 'call';
  let istDate = 'recording';
  try {
    const d = callLog?.created_at ? new Date(callLog.created_at) : new Date();
    if (!Number.isNaN(d.getTime())) {
      istDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(d);
    }
  } catch {}
  return `AI_Call_${cleanPhone}_${istDate}.mp3`;
}

async function fetchCachedRecordingBuffer(recordingUrl, plivoConfig) {
  const now = Date.now();
  const cached = recordingAudioCache.get(recordingUrl);
  if (cached && now - cached.ts < RECORDING_CACHE_TTL_MS) {
    return { buffer: cached.buffer, contentType: cached.contentType };
  }

  let res = await fetch(recordingUrl, { signal: AbortSignal.timeout(15000) });
  // Only send Plivo Basic Auth if the URL targets Plivo API directly and unauthenticated fetch failed.
  if (!res.ok && /api\.plivo\.com/i.test(recordingUrl) && plivoConfig?.authId && plivoConfig?.authToken) {
    const basic = Buffer.from(`${plivoConfig.authId}:${plivoConfig.authToken}`).toString('base64');
    res = await fetch(recordingUrl, {
      headers: { Authorization: `Basic ${basic}` },
      signal: AbortSignal.timeout(15000),
    });
  }
  if (!res.ok) {
    throw new Error(`Recording upstream returned ${res.status}`);
  }

  const buffer = Buffer.from(await res.arrayBuffer());
  const contentType = res.headers.get('content-type') || 'audio/mpeg';

  if (buffer.length > 0 && buffer.length <= 25 * 1024 * 1024) {
    if (recordingAudioCache.size >= MAX_CACHED_RECORDINGS) {
      const oldestKey = recordingAudioCache.keys().next().value;
      if (oldestKey) recordingAudioCache.delete(oldestKey);
    }
    recordingAudioCache.set(recordingUrl, { buffer, contentType, ts: now });
  }

  return { buffer, contentType };
}

function parseByteRange(rangeHeader, totalLength) {
  if (!rangeHeader || !rangeHeader.startsWith('bytes=')) return null;
  const spec = rangeHeader.replace(/^bytes=/, '').split(',')[0].trim();
  const match = /^(\d*)-(\d*)$/.exec(spec);
  if (!match) return { invalid: true };

  let start = match[1] ? Number.parseInt(match[1], 10) : NaN;
  let end = match[2] ? Number.parseInt(match[2], 10) : NaN;

  if (Number.isNaN(start) && Number.isNaN(end)) return { invalid: true };

  if (Number.isNaN(start)) {
    const suffixLen = Math.min(totalLength, end);
    start = Math.max(0, totalLength - suffixLen);
    end = totalLength - 1;
  } else {
    end = Number.isNaN(end) ? totalLength - 1 : Math.min(totalLength - 1, end);
  }

  if (start < 0 || start >= totalLength || start > end) {
    return { invalid: true };
  }
  return { start, end, invalid: false };
}

async function resolveRecordingAsset(req) {
  const actor = await requireAdminUser({ allowModuleKeys: AI_CALL_MODULES });
  const supabase = getAdmin();
  const { searchParams } = new URL(req.url);
  const id = String(searchParams.get('id') || searchParams.get('callLogId') || '').trim();
  const download = searchParams.get('download') === '1';
  const checkOnly = searchParams.get('check') === '1';

  if (!id) {
    return { errorResponse: NextResponse.json({ error: 'Call log id is required' }, { status: 400 }) };
  }

  const tenant = await resolveAiTenantContext(
    supabase,
    actor.isMaster
      ? searchParams.get('tenantId') || actor.tenantId || 'TNT00002'
      : actor.tenantId || actor.company || 'TNT00002'
  );

  const { data: callLog, error } = await supabase
    .from('ai_call_logs')
    .select('id, tenant_id, plivo_call_uuid, recording_url, caller_number, receiver_number, call_direction, created_at')
    .eq('id', id)
    .maybeSingle();

  if (error) throw error;
  if (!callLog) {
    return { errorResponse: NextResponse.json({ error: 'Call record not found' }, { status: 404 }) };
  }

  if (callLog.tenant_id && !actor.isMaster && callLog.tenant_id !== tenant.dbTenantId) {
    return { errorResponse: NextResponse.json({ error: 'Forbidden' }, { status: 403 }) };
  }

  const plivoConfig = await getWorkspaceTelephonyConfig(
    tenant.companyName || '',
    callLog.tenant_id || tenant.dbTenantId
  ).catch(() => null);

  let recordingUrl = String(callLog.recording_url || '').trim();
  if (!recordingUrl && callLog.plivo_call_uuid) {
    recordingUrl = await backfillPlivoRecordingUrl({ supabase, callLog, plivoConfig });
  }

  if (!recordingUrl) {
    return {
      errorResponse: NextResponse.json(
        { available: false, error: 'Recording file not generated for this call' },
        { status: 404 }
      ),
    };
  }

  if (checkOnly) {
    return {
      jsonResponse: NextResponse.json({
        available: true,
        recordingUrl,
        proxyUrl: `/api/ai/voice/recording?id=${encodeURIComponent(id)}`,
        downloadUrl: `/api/ai/voice/recording?id=${encodeURIComponent(id)}&download=1`,
      }),
    };
  }

  const { buffer, contentType } = await fetchCachedRecordingBuffer(recordingUrl, plivoConfig);
  const filename = buildRecordingFilename(callLog);
  return { buffer, contentType, filename, download };
}

export async function GET(req) {
  try {
    const asset = await resolveRecordingAsset(req);
    if (asset.errorResponse) return asset.errorResponse;
    if (asset.jsonResponse) return asset.jsonResponse;

    const { buffer, contentType, filename, download } = asset;
    const total = buffer.length;
    const baseHeaders = {
      'Content-Type': contentType || 'audio/mpeg',
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'private, max-age=300',
      'Content-Disposition': `${download ? 'attachment' : 'inline'}; filename="${filename}"`,
    };

    const range = parseByteRange(req.headers.get('range'), total);
    if (range?.invalid) {
      return new NextResponse(null, {
        status: 416,
        headers: {
          ...baseHeaders,
          'Content-Range': `bytes */${total}`,
        },
      });
    }

    if (range) {
      const chunk = buffer.subarray(range.start, range.end + 1);
      return new NextResponse(chunk, {
        status: 206,
        headers: {
          ...baseHeaders,
          'Content-Range': `bytes ${range.start}-${range.end}/${total}`,
          'Content-Length': String(chunk.length),
        },
      });
    }

    return new NextResponse(buffer, {
      status: 200,
      headers: {
        ...baseHeaders,
        'Content-Length': String(total),
      },
    });
  } catch (err) {
    return authErrorResponse(err);
  }
}

export async function HEAD(req) {
  try {
    const asset = await resolveRecordingAsset(req);
    if (asset.errorResponse) return asset.errorResponse;
    const { buffer, contentType, filename, download } = asset;
    return new NextResponse(null, {
      status: 200,
      headers: {
        'Content-Type': contentType || 'audio/mpeg',
        'Accept-Ranges': 'bytes',
        'Content-Length': String(buffer.length),
        'Content-Disposition': `${download ? 'attachment' : 'inline'}; filename="${filename}"`,
      },
    });
  } catch (err) {
    return authErrorResponse(err);
  }
}
