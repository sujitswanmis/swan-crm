import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { requireAdminUser, authErrorResponse } from '@/lib/serverAuthGuard';
import { AiVoiceScopeError, resolveVoiceActorTenant } from '@/lib/aiVoiceTenantScope';
import { backfillPlivoRecordingUrl } from '@/lib/aiVoicePipeline';
import { getWorkspaceTelephonyConfig } from '@/utils/telephonyConfig';

const AI_CALL_MODULES = ['aicallcenter', 'aiadmin', 'calladmin'];
const MAX_CACHED_RECORDINGS = 24;
const RECORDING_CACHE_TTL_MS = 5 * 60_000;
const MAX_RECORDING_BYTES = 64 * 1024 * 1024;
const recordingAudioCache = new Map();

function getAdmin() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY,
    { auth: { persistSession: false, autoRefreshToken: false } }
  );
}

function buildRecordingFilename(callLog, contentType) {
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
  return `AI_Call_${cleanPhone}_${istDate}.${/wav/i.test(contentType) ? 'wav' : 'mp3'}`;
}

function approvedRecordingUrl(value, plivoConfig) {
  let url;
  try { url = new URL(value); } catch { return null; }
  if (url.username || url.password || url.port) return null;
  const providerHost = url.hostname === 'media.plivo.com' || url.hostname === 'api.plivo.com';
  const accountPath = providerHost && plivoConfig?.authId &&
    url.pathname.startsWith(`/v1/Account/${encodeURIComponent(plivoConfig.authId)}/Recording/`);
  // The Plivo Recording API also has historical recordings in dedicated public S3 buckets.
  const legacyPath = url.hostname === 's3.amazonaws.com' && /^\/recordings_\d{4}\//.test(url.pathname);
  const legacyBucket = /^recordings-\d{4}\.s3(?:[.-][a-z0-9-]+)?\.amazonaws\.com$/.test(url.hostname);
  const publicArchive = (legacyPath || legacyBucket) && /\.(?:mp3|wav)$/i.test(url.pathname);
  if (publicArchive && url.protocol === 'http:') url.protocol = 'https:';
  return url.protocol === 'https:' && (accountPath || publicArchive) ? { url, accountPath } : null;
}

async function fetchRecordingResponse(recording, plivoConfig) {
  let target = recording;
  const signal = AbortSignal.timeout(15000);
  let authenticated = false;
  for (let redirects = 0; redirects <= 3;) {
    const basic = authenticated && target.accountPath && plivoConfig?.authToken
      ? Buffer.from(`${plivoConfig.authId}:${plivoConfig.authToken}`).toString('base64')
      : '';
    const result = await fetch(target.url, {
      redirect: 'manual',
      signal,
      ...(basic ? { headers: { Authorization: `Basic ${basic}` } } : {}),
    });
    if (result.ok) return result;
    if (!authenticated && target.accountPath && plivoConfig?.authToken && [401, 403].includes(result.status)) {
      await result.body?.cancel();
      authenticated = true;
      continue;
    }
    const location = result.headers.get('location');
    await result.body?.cancel();
    if (![301, 302, 303, 307, 308].includes(result.status) || !location) break;
    target = approvedRecordingUrl(new URL(location, target.url).href, plivoConfig);
    if (!target) break;
    authenticated = false;
    redirects += 1;
  }
  throw new AiVoiceScopeError(502, 'The recording provider did not return an audio file.');
}

async function readRecordingBuffer(response) {
  const reader = response.body?.getReader();
  if (!reader) throw new AiVoiceScopeError(502, 'The recording provider returned an empty file.');
  const chunks = [];
  let length = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    length += value.byteLength;
    if (length > MAX_RECORDING_BYTES) {
      await reader.cancel();
      throw new AiVoiceScopeError(413, 'This recording exceeds the supported playback size.');
    }
    chunks.push(value);
  }
  if (!length) throw new AiVoiceScopeError(502, 'The recording provider returned an empty file.');
  return Buffer.concat(chunks, length);
}

async function fetchCachedRecordingBuffer(recording, plivoConfig, tenantId, callId) {
  const now = Date.now();
  const key = JSON.stringify([tenantId, callId, recording.url.href]);
  const cached = recordingAudioCache.get(key);
  if (cached && now - cached.ts < RECORDING_CACHE_TTL_MS) {
    return { buffer: cached.buffer, contentType: cached.contentType };
  }

  const res = await fetchRecordingResponse(recording, plivoConfig);
  const upstreamType = (res.headers.get('content-type') || '').split(';', 1)[0].toLowerCase();
  if (upstreamType && !upstreamType.startsWith('audio/') && upstreamType !== 'application/octet-stream') {
    await res.body?.cancel();
    throw new AiVoiceScopeError(502, 'The recording provider returned an unsupported file type.');
  }
  const buffer = await readRecordingBuffer(res);
  const contentType = upstreamType.startsWith('audio/') ? upstreamType
    : /.wav$/i.test(recording.url.pathname) ? 'audio/wav' : 'audio/mpeg';

  if (buffer.length > 0 && buffer.length <= 25 * 1024 * 1024) {
    if (recordingAudioCache.size >= MAX_CACHED_RECORDINGS) {
      const oldestKey = recordingAudioCache.keys().next().value;
      if (oldestKey) recordingAudioCache.delete(oldestKey);
    }
    recordingAudioCache.set(key, { buffer, contentType, ts: now });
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

  const tenant = await resolveVoiceActorTenant(supabase, actor, searchParams.get('tenantId'));

  const { data: callLog, error } = await supabase
    .from('ai_call_logs')
    .select('id, tenant_id, plivo_call_uuid, recording_url, caller_number, receiver_number, call_direction, created_at')
    .eq('tenant_id', tenant.dbTenantId)
    .eq('id', id)
    .maybeSingle();

  if (error) throw error;
  if (!callLog) {
    return { errorResponse: NextResponse.json({ error: 'Call record not found' }, { status: 404 }) };
  }

  const plivoConfig = await getWorkspaceTelephonyConfig(
    tenant.companyName || '',
    tenant.dbTenantId
  ).catch(() => null);

  let recordingUrl = String(callLog.recording_url || '').trim();
  if (!recordingUrl && callLog.plivo_call_uuid) {
    recordingUrl = await backfillPlivoRecordingUrl({ supabase, callLog, plivoConfig });
  }

  const recording = approvedRecordingUrl(recordingUrl, plivoConfig);
  if (!recording) {
    return {
      errorResponse: NextResponse.json(
        { available: false, error: 'Recording file not generated for this call' },
        { status: 404 }
      ),
    };
  }

  if (checkOnly) {
    const proxyUrl = `/api/ai/voice/recording?id=${encodeURIComponent(id)}&tenantId=${encodeURIComponent(tenant.tenantCode)}`;
    return {
      jsonResponse: NextResponse.json({
        available: true,
        recordingUrl: proxyUrl,
        proxyUrl,
        downloadUrl: `${proxyUrl}&download=1`,
      }, { headers: { 'Cache-Control': 'private, no-store' } }),
    };
  }

  const { buffer, contentType } = await fetchCachedRecordingBuffer(recording, plivoConfig, tenant.dbTenantId, id);
  const filename = buildRecordingFilename(callLog, contentType);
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
      'Cache-Control': 'private, no-store',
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
    if (err instanceof AiVoiceScopeError) return NextResponse.json({ error: err.message }, { status: err.status });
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
        'Cache-Control': 'private, no-store',
        'Content-Disposition': `${download ? 'attachment' : 'inline'}; filename="${filename}"`,
      },
    });
  } catch (err) {
    if (err instanceof AiVoiceScopeError) return new NextResponse(null, { status: err.status });
    return authErrorResponse(err);
  }
}
