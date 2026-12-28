import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { authErrorResponse, requireAuthenticatedUser } from '@/lib/serverAuthGuard';

export const dynamic = 'force-dynamic';

const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store, no-cache, must-revalidate, private',
  Pragma: 'no-cache',
  Expires: '0',
};

function getMasterSecret() {
  return (
    process.env.LOCALDB_ENCRYPTION_SECRET ||
    process.env.INTEGRATIONS_ENCRYPTION_KEY ||
    process.env.IMPERSONATE_SIGN_SECRET ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    ''
  );
}

export async function GET() {
  try {
    const actor = await requireAuthenticatedUser({ allowCustomer: true });
    const masterSecret = getMasterSecret();
    if (!masterSecret) {
      return NextResponse.json(
        { ok: false, error: 'LocalDB encryption key material is not configured.' },
        { status: 500, headers: NO_STORE_HEADERS }
      );
    }

    const tenantId = String(actor.tenantId || 'default').trim().toLowerCase() || 'default';
    const userId = String(actor.user?.id || '').trim();
    if (!userId) {
      return NextResponse.json(
        { ok: false, error: 'Authenticated user identifier is missing.' },
        { status: 401, headers: NO_STORE_HEADERS }
      );
    }

    const salt = Buffer.from(tenantId, 'utf8');
    const info = Buffer.from(`spc-crm-localdb-aes256gcm:v1:${userId}:${tenantId}`, 'utf8');
    const derivedKey = crypto.hkdfSync(
      'sha256',
      Buffer.from(masterSecret, 'utf8'),
      salt,
      info,
      32
    );

    const keyId = crypto
      .createHash('sha256')
      .update(`${tenantId}:${userId}:v1`)
      .digest('hex')
      .slice(0, 16);

    return NextResponse.json(
      {
        ok: true,
        v: 1,
        keyId,
        key: Buffer.from(derivedKey).toString('base64'),
      },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    const res = authErrorResponse(err);
    Object.entries(NO_STORE_HEADERS).forEach(([k, v]) => res.headers.set(k, v));
    return res;
  }
}
