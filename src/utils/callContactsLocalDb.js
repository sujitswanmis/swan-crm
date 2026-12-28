'use client';

import {
  encryptLocalValue,
  decryptLocalValue,
  readSessionFastCache,
  writeSessionFastCache,
} from './localDbCrypto.js';

const DB_NAME = 'crm-call-contacts-v1';
const STORE = 'private-pages';
const memory = new Map();
const keyPrefix = 'crm-call-contacts:';

function openDirectoryDb() {
  return new Promise(resolve => {
    if (typeof indexedDB === 'undefined') return resolve(null);
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => resolve(null);
    request.onblocked = () => resolve(null);
  });
}

export function getFastContactsPage(key) {
  if (memory.has(key)) return memory.get(key);
  try { return JSON.parse(readSessionFastCache(keyPrefix + key) || 'null'); }
  catch { return null; }
}

export async function getContactsPage(key) {
  const db = await openDirectoryDb();
  if (!db) return null;
  const raw = await new Promise(resolve => {
    const tx = db.transaction(STORE, 'readonly');
    const request = tx.objectStore(STORE).get(key);
    tx.oncomplete = () => { db.close(); resolve(request.result || null); };
    tx.onerror = tx.onabort = () => { db.close(); resolve(null); };
  });
  if (raw === null || raw === undefined) return null;
  return (await decryptLocalValue(raw, DB_NAME)) || null;
}

export async function cacheContactsPage(key, data) {
  // Keep a small, masked private page. Shared memberships and Party Master
  // visibility are verified online; never write those rows into LocalDB.
  const snapshot = {
    ...data,
    items: data.items.map(item => ({
      id: item.id, name: item.name, department: item.department, designation: item.designation,
      branchCode: item.branchCode, branchLabel: item.branchLabel, groups: item.groups, archived: item.archived,
      revision: item.revision, numbers: item.numbers.map(number => ({ slot: number.slot, label: number.label })),
    })),
  };
  memory.set(key, snapshot);
  if (memory.size > 24) memory.delete(memory.keys().next().value);
  try { writeSessionFastCache(keyPrefix + key, JSON.stringify(snapshot)); } catch { /* Storage quota may be unavailable. */ }
  const encrypted = await encryptLocalValue(snapshot, DB_NAME);
  if (!encrypted) return;
  const db = await openDirectoryDb();
  if (!db) return;
  await new Promise(resolve => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(encrypted, key);
    tx.oncomplete = tx.onerror = tx.onabort = () => { db.close(); resolve(); };
  });
}

function fromBase64(value) {
  return Uint8Array.from(atob(value.replace(/-/g, '+').replace(/_/g, '/')), char => char.charCodeAt(0));
}

function toBase64(value) {
  return btoa(String.fromCharCode(...new Uint8Array(value))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export async function sealContactsDraft(scope, queueKey, body) {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle || !queueKey || !scope.tenantId) throw new Error('Open Contacts online once to enable safe offline saves.');
  const params = { name: 'ECDH', namedCurve: 'P-256' };
  const server = await subtle.importKey('raw', fromBase64(queueKey), params, false, []);
  const local = await subtle.generateKey(params, false, ['deriveKey']);
  const key = await subtle.deriveKey({ name: 'ECDH', public: server }, local.privateKey, { name: 'AES-GCM', length: 256 }, false, ['encrypt']);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encode = value => new TextEncoder().encode(value);
  const ciphertext = await subtle.encrypt({ name: 'AES-GCM', iv,
    additionalData: encode(`contacts-draft-v1:${scope.userId}:${scope.tenantId}`) }, key, encode(JSON.stringify(body)));
  if (ciphertext.byteLength > 16000) throw new Error('This change is too large to save offline.');
  return { key: toBase64(await subtle.exportKey('raw', local.publicKey)), iv: toBase64(iv), ciphertext: toBase64(ciphertext) };
}
