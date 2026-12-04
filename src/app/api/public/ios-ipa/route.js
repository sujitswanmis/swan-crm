import { NextResponse } from 'next/server';
import { createClient as createSupabaseClient } from '@supabase/supabase-js';
import fs from 'fs';
import fsp from 'fs/promises';
import path from 'path';
import { DEFAULT_IOS_RELEASE_POLICY, formatAppVersionTag, sanitizeReleasePolicy } from '@/config/appReleaseConfig';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const POLICY_FALLBACK_PATH = path.join(/*turbopackIgnore: true*/ process.cwd(), 'src', 'config', 'app_release_policy.json');

function getDirectStorageUrl(versionCode) {
  const safeCode = Math.max(1, Number(versionCode) || Number(DEFAULT_IOS_RELEASE_POLICY.latest_version_code) || 1);
  const versionTag = formatAppVersionTag(safeCode);
  const supabaseUrl = (process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://qosmckbxvzpdccbrttkd.supabase.co').replace(/\/+$/, '');
  const filename = `SPC-Workspace-iOS-v${versionTag}.ipa`;
  return `${supabaseUrl}/storage/v1/object/public/app_releases/${filename}?download=${encodeURIComponent(filename)}`;
}

function getAdminClient() {
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
    return null;
  }
  return createSupabaseClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY
  );
}

/** Resolve active iOS release metadata from DB, then local JSON policy, then code defaults. */
async function resolveIosPolicy() {
  try {
    const admin = getAdminClient();
    if (admin) {
      const { data, error } = await admin
        .from('app_release_policies')
        .select('*')
        .eq('platform', 'ios')
        .maybeSingle();
      if (!error && data) {
        return sanitizeReleasePolicy(data, 'ios');
      }
    }
  } catch {
    // Fallback to local policy JSON
  }

  try {
    const raw = await fsp.readFile(POLICY_FALLBACK_PATH, 'utf-8');
    const parsed = JSON.parse(raw || '{}');
    if (parsed?.platforms?.ios) {
      return sanitizeReleasePolicy(parsed.platforms.ios, 'ios');
    }
  } catch {
    // Fallback to code defaults
  }

  return sanitizeReleasePolicy(DEFAULT_IOS_RELEASE_POLICY, 'ios');
}

async function handleIpaRequest(request, isHead = false) {
  try {
    const iosPolicy = await resolveIosPolicy();
    const versionCode = Math.max(1, Number(iosPolicy.latest_version_code) || 1);
    const versionTag = formatAppVersionTag(versionCode);
    const downloadFilename = `SPC-Workspace-iOS-v${versionTag}.ipa`;

    const localCandidates = [
      path.join(/*turbopackIgnore: true*/ process.cwd(), 'SPC-APPS', `SPC Workspace (iOS) v${versionTag}.ipa`),
      path.join(/*turbopackIgnore: true*/ process.cwd(), 'SPC-APPS', 'SPC Workspace (iOS).ipa'),
      path.join(/*turbopackIgnore: true*/ process.cwd(), 'SPC-APPS', 'SPC-Workspace-iOS.ipa')
    ];

    for (const candidate of localCandidates) {
      const stat = await fsp.stat(/*turbopackIgnore: true*/ candidate).catch(() => null);
      if (stat && stat.isFile() && stat.size > 0) {
        const headers = {
          'Content-Type': 'application/octet-stream',
          'Content-Disposition': `attachment; filename="${downloadFilename}"`,
          'Content-Length': String(stat.size),
          'Cache-Control': 'no-store, no-cache, must-revalidate',
          'X-Content-Type-Options': 'nosniff'
        };
        if (isHead) {
          return new NextResponse(null, { status: 200, headers });
        }
        const fileStream = fs.createReadStream(/*turbopackIgnore: true*/ candidate);
        const webStream = new ReadableStream({
          start(controller) {
            fileStream.on('data', (chunk) => controller.enqueue(chunk));
            fileStream.on('end', () => controller.close());
            fileStream.on('error', (err) => controller.error(err));
          },
          cancel() {
            fileStream.destroy();
          }
        });
        return new NextResponse(webStream, { status: 200, headers });
      }
    }

    const configuredUrl = String(iosPolicy.download_url || '').trim();
    const requestPath = new URL(request.url).pathname;
    const isSelfReferencing =
      !configuredUrl ||
      configuredUrl.includes('/api/public/ios-ipa') ||
      configuredUrl === requestPath ||
      configuredUrl === request.url;

    const targetUrl = isSelfReferencing ? getDirectStorageUrl(versionCode) : configuredUrl;
    return NextResponse.redirect(new URL(targetUrl, request.url), 307);
  } catch (err) {
    console.error('[ios-ipa] Download error:', err);
    return NextResponse.redirect(
      getDirectStorageUrl(DEFAULT_IOS_RELEASE_POLICY.latest_version_code),
      307
    );
  }
}

export async function GET(request) {
  return handleIpaRequest(request, false);
}

export async function HEAD(request) {
  return handleIpaRequest(request, true);
}
