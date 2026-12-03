import crypto from 'node:crypto';

function getVapidConfig() {
  const clean = (v) => String(v || '').trim().replace(/^['"]|['"]$/g, '');
  const publicKey = clean(process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY);
  const privateKey = clean(process.env.VAPID_PRIVATE_KEY);
  let subject = clean(process.env.VAPID_SUBJECT || 'mailto:supujacreations@gmail.com');
  if (!subject.startsWith('mailto:') && !subject.startsWith('https://')) {
    subject = 'mailto:supujacreations@gmail.com';
  }
  if (!publicKey || !privateKey) return null;
  return { publicKey, privateKey, subject };
}

function importVapidPrivateKey(publicKeyB64Url, privateKeyB64Url) {
  const rawPub = Buffer.from(publicKeyB64Url, 'base64url');
  if (rawPub.length !== 65 || rawPub[0] !== 0x04) {
    throw new Error('Invalid VAPID public key (expected 65-byte uncompressed P-256 point)');
  }
  const x = rawPub.subarray(1, 33).toString('base64url');
  const y = rawPub.subarray(33, 65).toString('base64url');
  return crypto.createPrivateKey({
    key: {
      kty: 'EC',
      crv: 'P-256',
      x,
      y,
      d: privateKeyB64Url
    },
    format: 'jwk'
  });
}

function importSubscriberPublicKey(p256dhB64Url) {
  const raw = Buffer.from(String(p256dhB64Url || ''), 'base64url');
  if (raw.length !== 65 || raw[0] !== 0x04) {
    throw new Error('Invalid Web Push subscriber p256dh public key');
  }
  const keyObj = crypto.createPublicKey({
    key: {
      kty: 'EC',
      crv: 'P-256',
      x: raw.subarray(1, 33).toString('base64url'),
      y: raw.subarray(33, 65).toString('base64url')
    },
    format: 'jwk'
  });
  return { raw, keyObj };
}

export function createVapidJwt(endpointUrl, vapid) {
  const origin = new URL(endpointUrl).origin;
  const now = Math.floor(Date.now() / 1000);
  const header = Buffer.from(JSON.stringify({ typ: 'JWT', alg: 'ES256' })).toString('base64url');
  const payload = Buffer.from(JSON.stringify({
    aud: origin,
    exp: now + 12 * 3600,
    sub: vapid.subject
  })).toString('base64url');
  const unsigned = `${header}.${payload}`;
  const privKey = importVapidPrivateKey(vapid.publicKey, vapid.privateKey);
  const sig = crypto.sign('sha256', Buffer.from(unsigned), {
    key: privKey,
    dsaEncoding: 'ieee-p1363'
  }).toString('base64url');
  return `${unsigned}.${sig}`;
}

/**
 * Encrypt Web Push payload per RFC 8291 (aes128gcm content-encoding).
 * Works across Chrome FCM Web Push, Edge WNS, Firefox Autopush, and Apple Push (iOS 16.4+ / Safari).
 */
export function encryptWebPushPayload(subscription, payloadString) {
  const p256dh = subscription?.keys?.p256dh;
  const auth = subscription?.keys?.auth;
  if (!subscription?.endpoint || !p256dh || !auth) {
    throw new Error('Incomplete Web Push subscription object');
  }

  const { raw: uaPublicRaw, keyObj: uaPublicKey } = importSubscriberPublicKey(p256dh);
  const authSecret = Buffer.from(auth, 'base64url');
  if (authSecret.length !== 16) {
    throw new Error('Invalid Web Push auth secret length');
  }

  const { publicKey: asPublicKeyObj, privateKey: asPrivateKeyObj } = crypto.generateKeyPairSync('ec', {
    namedCurve: 'prime256v1'
  });
  const asJwk = asPublicKeyObj.export({ format: 'jwk' });
  const asPublicRaw = Buffer.concat([
    Buffer.from([0x04]),
    Buffer.from(asJwk.x, 'base64url'),
    Buffer.from(asJwk.y, 'base64url')
  ]);

  const sharedSecret = crypto.diffieHellman({
    privateKey: asPrivateKeyObj,
    publicKey: uaPublicKey
  });

  const keyInfo = Buffer.concat([
    Buffer.from('WebPush: info\0', 'utf8'),
    uaPublicRaw,
    asPublicRaw
  ]);
  const ikm = Buffer.from(crypto.hkdfSync('sha256', sharedSecret, authSecret, keyInfo, 32));

  const salt = crypto.randomBytes(16);
  const cek = Buffer.from(
    crypto.hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0', 'utf8'), 16)
  );
  const nonce = Buffer.from(
    crypto.hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: nonce\0', 'utf8'), 12)
  );

  const plaintext = Buffer.from(String(payloadString || '{}'), 'utf8');
  const padded = Buffer.concat([plaintext, Buffer.from([0x02])]);
  const cipher = crypto.createCipheriv('aes-128-gcm', cek, nonce);
  const ciphertext = Buffer.concat([cipher.update(padded), cipher.final()]);
  const authTag = cipher.getAuthTag();

  const header = Buffer.alloc(21);
  salt.copy(header, 0);
  header.writeUInt32BE(4096, 16);
  header.writeUInt8(asPublicRaw.length, 20);

  return Buffer.concat([header, asPublicRaw, ciphertext, authTag]);
}

export function isWebPushConfigured() {
  return Boolean(getVapidConfig());
}

export async function sendSingleWebPush(subscription, payloadObj = {}) {
  const vapid = getVapidConfig();
  if (!vapid) {
    return { ok: false, skipped: true, status: 0, error: 'VAPID keys not configured' };
  }

  const endpoint = String(subscription?.endpoint || '').trim();
  if (!endpoint.startsWith('https://')) {
    return { ok: false, expired: true, status: 400, error: 'Invalid push endpoint URL' };
  }

  const bodyBytes = encryptWebPushPayload(subscription, JSON.stringify(payloadObj));
  const jwt = createVapidJwt(endpoint, vapid);

  const headers = {
    'Content-Type': 'application/octet-stream',
    'Content-Encoding': 'aes128gcm',
    TTL: '86400',
    Urgency: 'high',
    Authorization: `vapid t=${jwt}, k=${vapid.publicKey}`
  };
  if (payloadObj?.tag) {
    headers.Topic = String(payloadObj.tag).replace(/[^a-zA-Z0-9\-_]/g, '').slice(0, 32) || 'spc';
  }

  const res = await fetch(endpoint, {
    method: 'POST',
    headers,
    body: bodyBytes,
    cache: 'no-store'
  });

  if (res.ok) {
    return { ok: true, status: res.status };
  }

  const errText = await res.text().catch(() => '');
  const expired = res.status === 404 || res.status === 410;
  return {
    ok: false,
    expired,
    status: res.status,
    error: errText.slice(0, 200) || `HTTP ${res.status}`
  };
}
