import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { MessageChannel } from 'node:worker_threads';

// Load pure ESM helpers with zero DB calls for unit verification
function readModuleNoAlias(relPath) {
  return fs.readFileSync(path.join(process.cwd(), relPath), 'utf8');
}

// 1. Test RFC 8291 (aes128gcm) + RFC 8292 (VAPID ES256) via dynamic import
const webPushMod = await import('../src/utils/webPushSender.js');

function generateP256KeyPairRaw() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const jwk = publicKey.export({ format: 'jwk' });
  const rawPub = Buffer.concat([
    Buffer.from([0x04]),
    Buffer.from(jwk.x, 'base64url'),
    Buffer.from(jwk.y, 'base64url')
  ]);
  const privJwk = privateKey.export({ format: 'jwk' });
  return { rawPub, jwk, privJwk, publicKey, privateKey };
}

function decryptAes128GcmPayload(encryptedBuf, uaPrivateKey, uaRawPub, authSecret) {
  const salt = encryptedBuf.subarray(0, 16);
  const rs = encryptedBuf.readUInt32BE(16);
  assert.equal(rs, 4096);
  const idlen = encryptedBuf.readUInt8(20);
  assert.equal(idlen, 65);
  const asPublicRaw = encryptedBuf.subarray(21, 21 + idlen);
  const cipherAndTag = encryptedBuf.subarray(21 + idlen);
  const ciphertext = cipherAndTag.subarray(0, cipherAndTag.length - 16);
  const authTag = cipherAndTag.subarray(cipherAndTag.length - 16);

  const asPublicKey = crypto.createPublicKey({
    key: {
      kty: 'EC',
      crv: 'P-256',
      x: asPublicRaw.subarray(1, 33).toString('base64url'),
      y: asPublicRaw.subarray(33, 65).toString('base64url')
    },
    format: 'jwk'
  });

  const sharedSecret = crypto.diffieHellman({ privateKey: uaPrivateKey, publicKey: asPublicKey });
  const keyInfo = Buffer.concat([Buffer.from('WebPush: info\0', 'utf8'), uaRawPub, asPublicRaw]);
  const ikm = Buffer.from(crypto.hkdfSync('sha256', sharedSecret, authSecret, keyInfo, 32));
  const cek = Buffer.from(crypto.hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0', 'utf8'), 16));
  const nonce = Buffer.from(crypto.hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: nonce\0', 'utf8'), 12));

  const decipher = crypto.createDecipheriv('aes-128-gcm', cek, nonce);
  decipher.setAuthTag(authTag);
  const plainPadded = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  assert.equal(plainPadded[plainPadded.length - 1], 0x02);
  return plainPadded.subarray(0, plainPadded.length - 1).toString('utf8');
}

// Run Test 1: VAPID ES256 signature verification
{
  const vapidKp = generateP256KeyPairRaw();
  const jwt = webPushMod.createVapidJwt('https://web.push.apple.com/QTestEndpoint', {
    publicKey: vapidKp.rawPub.toString('base64url'),
    privateKey: vapidKp.privJwk.d,
    subject: 'mailto:supujacreations@gmail.com'
  });
  const [h, p, sig] = jwt.split('.');
  const headerObj = JSON.parse(Buffer.from(h, 'base64url').toString('utf8'));
  const payloadObj = JSON.parse(Buffer.from(p, 'base64url').toString('utf8'));
  assert.equal(headerObj.alg, 'ES256');
  assert.equal(payloadObj.aud, 'https://web.push.apple.com');
  assert.equal(payloadObj.sub, 'mailto:supujacreations@gmail.com');
  const verified = crypto.verify(
    'sha256',
    Buffer.from(`${h}.${p}`),
    { key: vapidKp.publicKey, dsaEncoding: 'ieee-p1363' },
    Buffer.from(sig, 'base64url')
  );
  assert.equal(verified, true, 'VAPID ES256 JWT signature must verify');
  console.log('✓ Test 1 passed: VAPID ES256 JWT signing & verification');
}

// Run Test 2: RFC 8291 Web Push payload encryption/decryption roundtrip
{
  const uaKp = generateP256KeyPairRaw();
  const authSecret = crypto.randomBytes(16);
  const sub = {
    endpoint: 'https://fcm.googleapis.com/fcm/send/test-sub',
    keys: {
      p256dh: uaKp.rawPub.toString('base64url'),
      auth: authSecret.toString('base64url')
    }
  };
  const originalPayload = JSON.stringify({
    title: '🎯 New Task Assigned: Test Verification',
    body: 'Multi-platform delivery check — Chrome, Edge, Android, iOS PWA',
    url: '/delegation',
    tag: 'test-tag'
  });
  const encrypted = webPushMod.encryptWebPushPayload(sub, originalPayload);
  const decrypted = decryptAes128GcmPayload(encrypted, uaKp.privateKey, uaKp.rawPub, authSecret);
  assert.equal(decrypted, originalPayload);
  console.log('✓ Test 2 passed: RFC 8291 aes128gcm encrypt/decrypt roundtrip');
}

// Run Test 3: Service account parser edge cases & service worker push compliance
{
  const fcmSrc = readModuleNoAlias('src/utils/fcmPushSender.js');
  assert.ok(fcmSrc.includes("trimmed.startsWith(\"'\")"), 'parseServiceAccount must strip outer single quotes');
  assert.ok(fcmSrc.includes(".replace(/\\\\n/g, '\\n')"), 'parseServiceAccount must normalize escaped newlines');

  const swSrc = readModuleNoAlias('public/sw.js');
  assert.ok(swSrc.includes("addEventListener('push'"), 'Service worker must register push listener');
  assert.ok(swSrc.includes('showFallback'), 'Service worker must enforce Apple iOS fallback showNotification');
  assert.ok(swSrc.includes("addEventListener('notificationclick'"), 'Service worker must handle notificationclick');
  console.log('✓ Test 3 passed: Service account hardening & SW iOS/Web Push guarantees verified');
}

const notificationOrigin = 'https://workspace.example';

async function tapNotification(data, windows = [], { canOpen = true, replyChannels = true } = {}) {
  const calls = [];
  const listeners = {};
  const makeWindow = ({ path, focusFails = false, focused = false, navigationResult, spaHandles = false, frameType = 'top-level' }) => {
    const client = {
      url: `${notificationOrigin}${path}`,
      frameType,
      focused,
      async focus() {
        calls.push(['focus', path]);
        if (focusFails) throw new Error('Window unavailable');
        return { ...client, focused: true };
      },
      async navigate(url) {
        calls.push(['navigate', url]);
        return navigationResult ? makeWindow(navigationResult) : null;
      },
      postMessage({ type, url, expiresAt }, [replyPort] = []) {
        calls.push(['message', type, url]);
        if (replyPort) {
          assert.equal(typeof expiresAt, 'number');
          if (spaHandles !== null) replyPort.postMessage({ handled: spaHandles });
          replyPort.close();
        }
      }
    };
    return client;
  };

  vm.runInNewContext(readModuleNoAlias('public/sw.js'), {
    URL,
    Request,
    MessageChannel: replyChannels ? MessageChannel : undefined,
    clearTimeout,
    setTimeout,
    self: {
      location: { origin: notificationOrigin },
      addEventListener(type, handler) {
        listeners[type] = handler;
      },
      clients: {
        async matchAll() {
          return windows.map(makeWindow);
        },
        async openWindow(url) {
          calls.push(['open', url]);
          return canOpen ? { url } : null;
        }
      }
    }
  });

  let completion;
  listeners.notificationclick({
    notification: { data, close() { calls.push(['close']); } },
    waitUntil(promise) { completion = promise; }
  });
  assert.ok(completion, 'The click keeps the service worker alive while opening the workspace');
  await completion;
  return calls;
}

{
  const path = '/channel_ops?tab=complaints#latest';
  const url = `${notificationOrigin}${path}`;
  const workspaceMessage = ['message', 'SPC_NOTIFICATION_NAVIGATE', url];
  assert.deepEqual(await tapNotification({ route: path }), [['close'], ['open', url]]);
  assert.deepEqual(await tapNotification({ url: 'https://other.example/away' }), [
    ['close'], ['open', `${notificationOrigin}/home`]
  ]);
  assert.deepEqual(await tapNotification({ url: path }, [{ path: '/home' }, { path, spaHandles: true }]), [
    ['close'], ['focus', path], workspaceMessage
  ]);
  assert.deepEqual(await tapNotification({ url: path }, [{ path: '/login' }, { path: '/leads', spaHandles: true }]), [
    ['close'], ['focus', '/leads'], workspaceMessage
  ]);
  assert.deepEqual(await tapNotification({ url: path }, [{ path, spaHandles: null }]), [
    ['close'], ['focus', path], workspaceMessage, ['navigate', url], ['open', url]
  ]);
  assert.deepEqual(await tapNotification({ url: path }, [{ path: '/home', focusFails: true }]), [
    ['close'], ['focus', '/home'], ['open', url]
  ]);
  assert.deepEqual(await tapNotification({ url: path }, [{ path: '/login' }]), [
    ['close'], ['focus', '/login'], ['navigate', url], ['open', url]
  ]);
  assert.deepEqual(await tapNotification({ url: path }, [{ path: '/home', navigationResult: { path } }]), [
    ['close'], ['focus', '/home'], workspaceMessage, ['navigate', url], ['focus', path]
  ]);
  assert.deepEqual(await tapNotification({ url: path }, [{ path: '/home' }], { canOpen: false }), [
    ['close'], ['focus', '/home'], workspaceMessage, ['navigate', url], ['open', url]
  ]);
  assert.deepEqual(await tapNotification({ url: path }, [{ path: '/home' }], { canOpen: false, replyChannels: false }), [
    ['close'], ['focus', '/home'], ['navigate', url], ['open', url], workspaceMessage
  ]);
  assert.deepEqual(await tapNotification({ url: path }, [{ path: '/home?view_as=preview' }]), [
    ['close'], ['open', url]
  ]);
  assert.deepEqual(await tapNotification({ url: path }, [{ path, frameType: 'nested', spaHandles: true }]), [
    ['close'], ['open', url]
  ]);
  console.log('✓ Test 4 passed: Service worker notification tap focuses, navigates, or opens the workspace');
}

console.log('ALL PUSH NOTIFICATION UNIT TESTS PASSED');
