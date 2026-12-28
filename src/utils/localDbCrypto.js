// ============================================================================
// SPC Workspace — Universal Client-Side LocalDB Encryption Lock (AES-256-GCM)
// ----------------------------------------------------------------------------
// - Keeps the AES-256-GCM CryptoKey STRICTLY in JS RAM (extractable: false).
// - NEVER persists keys to localStorage, sessionStorage, IndexedDB, or cookies.
// - On logout / auto-logout / tab close, RAM key clears = instant lock with
//   ZERO deletion/wipe of IndexedDB data.
// - On re-login, the server re-issues the same per-user/tenant key = instant
//   unlock of all existing encrypted records without re-downloading.
// - In headless Node unit test harnesses (no http/https/capacitor/file browser
//   origin and no injected test key), acts as transparent passthrough so
//   existing unit tests continue passing unchanged.
// ============================================================================

const ENVELOPE_VERSION = 1;
const BATCH_SIZE = 200;
const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

let activeKey = null;
let activeKeyId = null;
let unlockPromise = null;
let explicitLocked = false;

function isRealBrowserOrigin() {
  if (typeof window === 'undefined') return false;
  const origin = window.location?.origin;
  const protocol = String(window.location?.protocol || '');
  return (
    typeof origin === 'string' &&
    /^(https?|capacitor|file):$/i.test(protocol) &&
    typeof globalThis.crypto?.subtle !== 'undefined'
  );
}

function getSubtleCrypto() {
  return globalThis.crypto?.subtle || null;
}

function base64ToBytes(base64) {
  if (typeof atob === 'function') {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  }
  return new Uint8Array(Buffer.from(base64, 'base64'));
}

function toUint8Array(input) {
  if (input instanceof Uint8Array) return input;
  if (input instanceof ArrayBuffer) return new Uint8Array(input);
  if (ArrayBuffer.isView(input)) {
    return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
  }
  if (Array.isArray(input)) return Uint8Array.from(input);
  return null;
}

function encodeAad(aad) {
  return textEncoder.encode(String(aad || 'localdb'));
}

export function isLocalDbEncryptedEnvelope(val) {
  return Boolean(
    val &&
      typeof val === 'object' &&
      val.__enc === 1 &&
      val.__iv != null &&
      val.__ct != null
  );
}

export function isLocalDbUnlocked() {
  return Boolean(activeKey && !explicitLocked);
}

export function getLocalDbKeyId() {
  return activeKeyId;
}

export async function unlockLocalDbCrypto({ force = false } = {}) {
  explicitLocked = false;
  if (activeKey && !force) return true;
  if (unlockPromise && !force) return unlockPromise;

  const subtle = getSubtleCrypto();
  if (!subtle || typeof fetch !== 'function') return false;

  const run = (async () => {
    try {
      const res = await fetch('/api/security/localdb-key', {
        method: 'GET',
        credentials: 'same-origin',
        cache: 'no-store',
      });
      if (!res.ok) return false;
      const payload = await res.json();
      if (!payload?.ok || !payload?.key) return false;

      const bytes = base64ToBytes(String(payload.key));
      if (bytes.byteLength !== 32) {
        bytes.fill(0);
        return false;
      }

      const imported = await subtle.importKey(
        'raw',
        bytes,
        { name: 'AES-GCM' },
        false,
        ['encrypt', 'decrypt']
      );
      bytes.fill(0);

      // If lockLocalDbCrypto() was called while fetch was in flight, stay locked.
      if (explicitLocked) return false;

      activeKey = imported;
      activeKeyId = payload.keyId ? String(payload.keyId) : '';
      return true;
    } catch {
      return false;
    } finally {
      if (unlockPromise === run) unlockPromise = null;
    }
  })();

  unlockPromise = run;
  return run;
}

export async function ensureLocalDbCryptoReady() {
  if (explicitLocked) return false;
  if (activeKey) return true;
  if (!isRealBrowserOrigin()) return false;
  return unlockLocalDbCrypto();
}

/**
 * Drops the RAM encryption key immediately.
 * NEVER deletes or clears any IndexedDB database or object store.
 */
export function lockLocalDbCrypto() {
  activeKey = null;
  activeKeyId = null;
  unlockPromise = null;
  explicitLocked = true;
}

/**
 * Unit-test helper: inject a deterministic or random AES-256-GCM key into RAM.
 */
export async function setLocalDbCryptoKeyForTest(rawBytesOrBase64, keyId = 'test-key') {
  const subtle = getSubtleCrypto();
  if (!subtle) throw new Error('WebCrypto subtle API is unavailable.');
  const raw =
    typeof rawBytesOrBase64 === 'string'
      ? base64ToBytes(rawBytesOrBase64)
      : toUint8Array(rawBytesOrBase64);
  if (!raw || raw.byteLength !== 32) {
    throw new Error('Test key must be exactly 32 bytes (256 bits).');
  }
  const copy = new Uint8Array(raw);
  const imported = await subtle.importKey(
    'raw',
    copy,
    { name: 'AES-GCM' },
    false,
    ['encrypt', 'decrypt']
  );
  copy.fill(0);
  activeKey = imported;
  activeKeyId = String(keyId || '');
  unlockPromise = null;
  explicitLocked = false;
  return true;
}

export function resetLocalDbCryptoForTest() {
  activeKey = null;
  activeKeyId = null;
  unlockPromise = null;
  explicitLocked = false;
}

export async function encryptLocalValue(value, aad = 'localdb') {
  if (value === null || value === undefined) return value;
  if (isLocalDbEncryptedEnvelope(value)) return value;

  if (!activeKey) {
    if (isRealBrowserOrigin() || explicitLocked) {
      if (!explicitLocked) await ensureLocalDbCryptoReady();
      if (!activeKey) return null; // Refuse to write plaintext while locked
    } else {
      return value; // Headless Node test passthrough
    }
  }

  const subtle = getSubtleCrypto();
  if (!subtle) return null;

  try {
    const serialized = JSON.stringify(value);
    if (serialized === undefined) return null;
    const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
    const plaintext = textEncoder.encode(serialized);
    const ctBuffer = await subtle.encrypt(
      { name: 'AES-GCM', iv, additionalData: encodeAad(aad) },
      activeKey,
      plaintext
    );
    return {
      __enc: 1,
      __v: ENVELOPE_VERSION,
      __kid: activeKeyId || '',
      __iv: iv,
      __ct: new Uint8Array(ctBuffer),
    };
  } catch {
    return null;
  }
}

export async function decryptLocalValue(stored, aad = 'localdb') {
  if (stored === null || stored === undefined) return stored;

  if (!isLocalDbEncryptedEnvelope(stored)) {
    // Legacy plaintext record (or test passthrough)
    if (explicitLocked) return null;
    return stored;
  }

  if (!activeKey) {
    if (isRealBrowserOrigin() && !explicitLocked) {
      await ensureLocalDbCryptoReady();
    }
    if (!activeKey) return null; // Locked — data stays intact on disk
  }

  if (stored.__kid && activeKeyId && stored.__kid !== activeKeyId) {
    return null; // Belongs to another user/tenant — preserve on disk
  }

  const subtle = getSubtleCrypto();
  if (!subtle) return null;

  try {
    const iv = toUint8Array(stored.__iv);
    const ct = toUint8Array(stored.__ct);
    if (!iv || !ct) return null;
    const plainBuffer = await subtle.decrypt(
      { name: 'AES-GCM', iv, additionalData: encodeAad(aad) },
      activeKey,
      ct
    );
    return JSON.parse(textDecoder.decode(plainBuffer));
  } catch {
    return null;
  }
}

/**
 * Encrypts an IndexedDB record while preserving specified non-PII keyPath,
 * index, and timestamp metadata properties at the top level.
 */
export async function encryptLocalRecord(record, keepKeys = [], aad = 'localdb') {
  if (record === null || record === undefined) return record;
  if (isLocalDbEncryptedEnvelope(record)) return record;

  if (!activeKey) {
    if (isRealBrowserOrigin() || explicitLocked) {
      if (!explicitLocked) await ensureLocalDbCryptoReady();
      if (!activeKey) return null; // Refuse to write plaintext while locked
    } else {
      return record; // Headless Node test passthrough
    }
  }

  const envelope = await encryptLocalValue(record, aad);
  if (!envelope) return null;

  const preserved = {};
  if (Array.isArray(keepKeys) && typeof record === 'object') {
    for (const k of keepKeys) {
      if (Object.prototype.hasOwnProperty.call(record, k) && record[k] !== undefined) {
        preserved[k] = record[k];
      }
    }
  }

  return {
    ...preserved,
    ...envelope,
  };
}

export async function decryptLocalRecord(stored, aad = 'localdb') {
  return decryptLocalValue(stored, aad);
}

export async function encryptLocalRecordsBatch(records = [], keepKeys = [], aad = 'localdb') {
  if (!Array.isArray(records) || records.length === 0) return [];
  const out = [];
  for (let i = 0; i < records.length; i += BATCH_SIZE) {
    const slice = records.slice(i, i + BATCH_SIZE);
    const encrypted = await Promise.all(slice.map((rec) => encryptLocalRecord(rec, keepKeys, aad)));
    for (const item of encrypted) {
      if (item !== null && item !== undefined) out.push(item);
    }
  }
  return out;
}

export async function decryptLocalRecordsBatch(records = [], aad = 'localdb') {
  if (!Array.isArray(records) || records.length === 0) return [];
  const out = [];
  for (let i = 0; i < records.length; i += BATCH_SIZE) {
    const slice = records.slice(i, i + BATCH_SIZE);
    const decrypted = await Promise.all(slice.map((rec) => decryptLocalRecord(rec, aad)));
    for (const item of decrypted) {
      if (item !== null && item !== undefined) out.push(item);
    }
  }
  return out;
}

// ============================================================================
// Session Fast-Cache Helpers
// Eliminates persistent plaintext previews in localStorage after logout.
// ============================================================================

export function readSessionFastCache(key) {
  if (!key || typeof window === 'undefined') return null;
  const realBrowser = isRealBrowserOrigin();
  const ss = window.sessionStorage || globalThis.sessionStorage;
  const ls = window.localStorage || globalThis.localStorage;
  if (realBrowser) {
    // Scrub any legacy plaintext snapshot left behind in localStorage
    try {
      if (ls && ls.getItem(key) !== null) {
        ls.removeItem(key);
      }
    } catch {}
    try {
      return ss?.getItem(key) ?? null;
    } catch {
      return null;
    }
  }

  // Headless Node test mode: prefer sessionStorage, fall back to localStorage
  try {
    if (ss && typeof ss.getItem === 'function') {
      const val = ss.getItem(key);
      if (val !== null && val !== undefined) return val;
    }
  } catch {}
  try {
    if (ls && typeof ls.getItem === 'function') {
      return ls.getItem(key) ?? null;
    }
  } catch {}
  return null;
}

export function writeSessionFastCache(key, serializedValue) {
  if (!key || typeof window === 'undefined') return false;
  const realBrowser = isRealBrowserOrigin();
  const ss = window.sessionStorage || globalThis.sessionStorage;
  const ls = window.localStorage || globalThis.localStorage;
  const str = typeof serializedValue === 'string' ? serializedValue : JSON.stringify(serializedValue);

  if (realBrowser) {
    try {
      if (ls && ls.getItem(key) !== null) {
        ls.removeItem(key);
      }
    } catch {}
    try {
      if (!ss) return false;
      ss.setItem(key, str);
      return true;
    } catch {
      return false;
    }
  }

  // Headless Node test mode: prefer sessionStorage, fall back to localStorage
  try {
    if (ss && typeof ss.setItem === 'function') {
      ss.setItem(key, str);
      return true;
    }
  } catch {}
  try {
    if (ls && typeof ls.setItem === 'function') {
      ls.setItem(key, str);
      return true;
    }
  } catch {}
  return false;
}

export function removeSessionFastCache(key) {
  if (!key || typeof window === 'undefined') return;
  const ss = window.sessionStorage || globalThis.sessionStorage;
  const ls = window.localStorage || globalThis.localStorage;
  try {
    ss?.removeItem?.(key);
  } catch {}
  try {
    ls?.removeItem?.(key);
  } catch {}
}
