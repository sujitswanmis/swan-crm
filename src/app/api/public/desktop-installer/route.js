import { NextResponse } from 'next/server';
import fs from 'fs';
import fsp from 'fs/promises';
import path from 'path';
import { createClient as createSupabaseClient } from '@supabase/supabase-js';
import { DEFAULT_WINDOWS_RELEASE_POLICY, formatAppVersionTag, sanitizeReleasePolicy } from '@/config/appReleaseConfig';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const POLICY_FALLBACK_PATH = path.join(/*turbopackIgnore: true*/ process.cwd(), 'src', 'config', 'app_release_policy.json');

function getDirectStorageUrl(versionCode) {
  const safeCode = Math.max(1, Number(versionCode) || Number(DEFAULT_WINDOWS_RELEASE_POLICY.latest_version_code) || 302);
  const versionTag = formatAppVersionTag(safeCode);
  const supabaseUrl = (process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://qosmckbxvzpdccbrttkd.supabase.co').replace(/\/+$/, '');
  const filename = `SPC-Workspace-Setup-v${versionTag}.exe`;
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

/** Resolve active Windows release policy from DB, then local JSON policy, then code defaults. */
async function resolveWindowsPolicy() {
  try {
    const admin = getAdminClient();
    if (admin) {
      const { data, error } = await admin
        .from('app_release_policies')
        .select('*')
        .eq('platform', 'windows')
        .maybeSingle();
      if (!error && data) {
        return sanitizeReleasePolicy(data, 'windows');
      }
    }
  } catch {
    // Fallback to local policy JSON
  }

  try {
    const raw = await fsp.readFile(POLICY_FALLBACK_PATH, 'utf-8');
    const parsed = JSON.parse(raw || '{}');
    if (parsed?.platforms?.windows) {
      return sanitizeReleasePolicy(parsed.platforms.windows, 'windows');
    }
  } catch {
    // Fallback to code defaults
  }

  return sanitizeReleasePolicy(DEFAULT_WINDOWS_RELEASE_POLICY, 'windows');
}

async function handleInstallerRequest(request, isHead = false) {
  try {
    const windowsPolicy = await resolveWindowsPolicy();
    const versionCode = Math.max(1, Number(windowsPolicy.latest_version_code) || 302);
    const versionTag = formatAppVersionTag(versionCode);
    const downloadFilename = `SPC-Workspace-Setup-v${versionTag}.exe`;

    // 1. Serve from local SPC-APPS if available (local dev / self-hosted)
    const localCandidates = [
      path.join(/*turbopackIgnore: true*/ process.cwd(), 'SPC-APPS', `SPC Workspace Setup v${versionTag}.exe`),
      path.join(/*turbopackIgnore: true*/ process.cwd(), 'SPC-APPS', 'SPC Workspace Setup (Installer).exe')
    ];

    for (const candidate of localCandidates) {
      const stat = await fsp.stat(/*turbopackIgnore: true*/ candidate).catch(() => null);
      if (stat && stat.isFile() && stat.size > 0) {
        const headers = {
          'Content-Type': 'application/vnd.microsoft.portable-executable',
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

    // 2. On serverless hosts (Vercel), redirect to configured external URL or Supabase Storage public bucket
    const configuredUrl = String(windowsPolicy.download_url || '').trim();
    const requestPath = new URL(request.url).pathname;
    const isSelfReferencing =
      !configuredUrl ||
      configuredUrl.includes('/api/public/desktop-installer') ||
      configuredUrl === requestPath ||
      configuredUrl === request.url;

    const targetUrl = isSelfReferencing ? getDirectStorageUrl(versionCode) : configuredUrl;
    return NextResponse.redirect(new URL(targetUrl, request.url), 307);
  } catch (err) {
    console.error('[desktop-installer] Download error:', err);
    return NextResponse.redirect(
      getDirectStorageUrl(DEFAULT_WINDOWS_RELEASE_POLICY.latest_version_code),
      307
    );
  }
}

export async function GET(request) {
  return handleInstallerRequest(request, false);
}

export async function HEAD(request) {
  return handleInstallerRequest(request, true);
}
