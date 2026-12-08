import { NextResponse } from 'next/server';
import { recordEmailClick } from '@/app/actions/emailConfig';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

const TRUSTED_BRAND_DOMAINS = ['supujacreations.com', 'newswangroup.com'];

function isBlockedPrivateHost(hostname = '') {
  const host = String(hostname || '').trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return true;
  if (
    host === 'localhost' ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.localhost')
  ) {
    return true;
  }
  if (/^127\./.test(host)) return true;
  if (/^10\./.test(host)) return true;
  if (/^192\.168\./.test(host)) return true;
  if (/^169\.254\./.test(host)) return true;
  if (/^172\.(1[6-9]|2\d|3[0-1])\./.test(host)) return true;
  if (/^(fc|fd|fe80):/i.test(host)) return true;
  return false;
}

function isTrustedBrandHost(hostname = '') {
  const host = String(hostname || '').trim().toLowerCase();
  return TRUSTED_BRAND_DOMAINS.some(
    (domain) => host === domain || host.endsWith(`.${domain}`)
  );
}

export async function GET(request) {
  const appOrigin = new URL(request.url).origin;
  const fallbackUrl = new URL('/', appOrigin).toString();

  try {
    const { searchParams } = new URL(request.url);
    const trackingId = (searchParams.get('tid') || searchParams.get('id') || '').trim();
    const rawTargetUrl = searchParams.get('url') || searchParams.get('dest');

    let candidateUrl = fallbackUrl;
    let candidateHostname = '';
    let isSameOrigin = true;

    if (rawTargetUrl) {
      try {
        const decoded = decodeURIComponent(rawTargetUrl).trim();
        if (decoded.startsWith('/') && !decoded.startsWith('//')) {
          const resolved = new URL(decoded, appOrigin);
          if (resolved.origin === appOrigin) {
            candidateUrl = resolved.toString();
            candidateHostname = resolved.hostname;
            isSameOrigin = true;
          }
        } else if (/^https?:\/\//i.test(decoded)) {
          const parsed = new URL(decoded);
          if (
            (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
            !parsed.username &&
            !parsed.password &&
            !isBlockedPrivateHost(parsed.hostname)
          ) {
            candidateUrl = parsed.toString();
            candidateHostname = parsed.hostname;
            isSameOrigin = parsed.origin === appOrigin;
          }
        }
      } catch {
        candidateUrl = fallbackUrl;
        isSameOrigin = true;
      }
    }

    let trackingVerified = false;
    let timedOut = false;

    if (trackingId) {
      const userAgent = request.headers.get('user-agent') || '';
      const ip = request.headers.get('x-forwarded-for') || request.headers.get('x-real-ip') || '';
      const trackRes = await Promise.race([
        recordEmailClick(trackingId, candidateUrl, { userAgent, ip }).catch((err) => {
          console.error('Error recording email click event:', err);
          return { success: false };
        }),
        new Promise((resolve) => setTimeout(() => resolve({ timeout: true }), 2500)),
      ]);
      trackingVerified = trackRes?.success === true;
      timedOut = trackRes?.timeout === true;
    }

    let destinationUrl = fallbackUrl;
    if (isSameOrigin) {
      destinationUrl = candidateUrl;
    } else if (trackingVerified || (timedOut && isTrustedBrandHost(candidateHostname))) {
      destinationUrl = candidateUrl;
    }

    return NextResponse.redirect(destinationUrl, 302);
  } catch (err) {
    console.error('Track click route error:', err);
    return NextResponse.redirect(fallbackUrl, 302);
  }
}
