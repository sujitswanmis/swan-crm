import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  isLocalDbEncryptedEnvelope,
  isLocalDbUnlocked,
  getLocalDbKeyId,
  lockLocalDbCrypto,
  setLocalDbCryptoKeyForTest,
  resetLocalDbCryptoForTest,
  encryptLocalValue,
  decryptLocalValue,
  encryptLocalRecord,
  decryptLocalRecord,
  encryptLocalRecordsBatch,
  decryptLocalRecordsBatch,
  readSessionFastCache,
  writeSessionFastCache,
  removeSessionFastCache,
} from '../src/utils/localDbCrypto.js';

function makeMemoryStorage() {
  const map = new Map();
  return {
    get length() { return map.size; },
    key(i) { return Array.from(map.keys())[i] ?? null; },
    getItem(k) { return map.has(k) ? map.get(k) : null; },
    setItem(k, v) { map.set(String(k), String(v)); },
    removeItem(k) { map.delete(k); },
    clear() { map.clear(); },
    _map: map,
  };
}

function serializeEnvelopeForLeakCheck(val) {
  return JSON.stringify(val, (_k, v) => {
    if (v instanceof Uint8Array) return Array.from(v);
    if (v instanceof ArrayBuffer) return Array.from(new Uint8Array(v));
    return v;
  });
}

let savedWindow;

beforeEach(() => {
  savedWindow = globalThis.window;
  resetLocalDbCryptoForTest();
});

afterEach(() => {
  resetLocalDbCryptoForTest();
  if (savedWindow === undefined) {
    delete globalThis.window;
  } else {
    globalThis.window = savedWindow;
  }
});

test('encryptLocalValue & encryptLocalRecord produce AES-256-GCM envelopes with zero plaintext leakage', async () => {
  const keyA = crypto.randomBytes(32);
  await setLocalDbCryptoKeyForTest(keyA, 'kid-user-a');
  assert.equal(isLocalDbUnlocked(), true);
  assert.equal(getLocalDbKeyId(), 'kid-user-a');

  const sensitiveRecord = {
    id: 'lead-101',
    __cacheScope: 'user-a',
    __cacheGeneration: 'gen-1',
    savedAt: 1798482000000,
    customer_name: 'Secret Client',
    phone: '9876543210',
    gstin: 'GSTIN22AAAAA0000A1Z5',
    nested: { note: 'Confidential pricing deal ₹50L' },
  };

  const encryptedValue = await encryptLocalValue(sensitiveRecord, 'test:val');
  assert.equal(isLocalDbEncryptedEnvelope(encryptedValue), true);
  assert.equal(encryptedValue.__v, 1);
  assert.equal(encryptedValue.__kid, 'kid-user-a');
  assert.ok(encryptedValue.__iv instanceof Uint8Array && encryptedValue.__iv.byteLength === 12);
  assert.ok(encryptedValue.__ct instanceof Uint8Array && encryptedValue.__ct.byteLength > 16);

  const rawValueJson = serializeEnvelopeForLeakCheck(encryptedValue);
  assert.ok(!rawValueJson.includes('9876543210'));
  assert.ok(!rawValueJson.includes('GSTIN22AAAAA0000A1Z5'));
  assert.ok(!rawValueJson.includes('Secret Client'));
  assert.ok(!rawValueJson.includes('Confidential pricing'));

  const encryptedRecord = await encryptLocalRecord(
    sensitiveRecord,
    ['id', '__cacheScope', '__cacheGeneration', 'savedAt'],
    'supuja_crm_offline_db:leads'
  );
  assert.equal(isLocalDbEncryptedEnvelope(encryptedRecord), true);
  assert.equal(encryptedRecord.id, 'lead-101');
  assert.equal(encryptedRecord.__cacheScope, 'user-a');
  assert.equal(encryptedRecord.__cacheGeneration, 'gen-1');
  assert.equal(encryptedRecord.savedAt, 1798482000000);
  assert.equal(encryptedRecord.phone, undefined);
  assert.equal(encryptedRecord.gstin, undefined);
  assert.equal(encryptedRecord.customer_name, undefined);

  const rawRecJson = serializeEnvelopeForLeakCheck(encryptedRecord);
  assert.ok(!rawRecJson.includes('9876543210'));
  assert.ok(!rawRecJson.includes('GSTIN22AAAAA0000A1Z5'));
  assert.ok(!rawRecJson.includes('Secret Client'));

  const decryptedValue = await decryptLocalValue(encryptedValue, 'test:val');
  assert.deepEqual(decryptedValue, sensitiveRecord);

  const decryptedRecord = await decryptLocalRecord(encryptedRecord, 'supuja_crm_offline_db:leads');
  assert.deepEqual(decryptedRecord, sensitiveRecord);

  // Wrong AAD must fail safely (return null)
  const wrongAad = await decryptLocalRecord(encryptedRecord, 'different_store');
  assert.equal(wrongAad, null);
});

test('encryptLocalRecord omits undefined keepKeys (safe for autoIncrement IDB stores)', async () => {
  await setLocalDbCryptoKeyForTest(crypto.randomBytes(32), 'kid-autoinc');
  const rec = { timestamp: 1798482123456, lat: 28.6139, lng: 77.2090 };
  const enc = await encryptLocalRecord(rec, ['id', 'timestamp', 'savedAt'], 'supuja_field_offline_vault');
  assert.equal(Object.prototype.hasOwnProperty.call(enc, 'id'), false);
  assert.equal(Object.prototype.hasOwnProperty.call(enc, 'savedAt'), false);
  assert.equal(enc.timestamp, 1798482123456);
  assert.equal(enc.lat, undefined);
  assert.deepEqual(await decryptLocalRecord(enc, 'supuja_field_offline_vault'), rec);
});

test('lockLocalDbCrypto locks data WITHOUT wiping, refuses plaintext writes, and re-unlock restores losslessly', async () => {
  const keyA = crypto.randomBytes(32);
  await setLocalDbCryptoKeyForTest(keyA, 'kid-user-a');

  const diskStore = new Map();
  const original = {
    scopeKey: 'finance_gst::tenant-1',
    savedAt: '2026-12-28T18:00:00.000Z',
    invoices: [{ party: 'Secret Client', gstin: 'GSTIN22AAAAA0000A1Z5', phone: '9876543210', amount: 125000 }],
  };

  const encrypted = await encryptLocalRecord(original, ['scopeKey', 'savedAt'], 'supuja_finance_gst_localdb_v1');
  diskStore.set(original.scopeKey, structuredClone(encrypted));

  // Simulate logout: drop RAM key (Zero Wipe)
  lockLocalDbCrypto();
  assert.equal(isLocalDbUnlocked(), false);
  assert.equal(getLocalDbKeyId(), null);

  // Disk data stays 100% intact
  assert.equal(diskStore.size, 1);
  assert.equal(isLocalDbEncryptedEnvelope(diskStore.get(original.scopeKey)), true);

  // Reading while locked returns null (unreadable)
  assert.equal(await decryptLocalRecord(diskStore.get(original.scopeKey), 'supuja_finance_gst_localdb_v1'), null);

  // Legacy plaintext record is also blocked while explicitly locked
  assert.equal(await decryptLocalValue({ secret: 'legacy-plaintext' }, 'supuja_finance_gst_localdb_v1'), null);

  // Attempting to write while locked refuses to emit plaintext
  globalThis.window = {
    location: { origin: 'https://app.supujacreations.com', protocol: 'https:' },
    localStorage: makeMemoryStorage(),
    sessionStorage: makeMemoryStorage(),
  };
  assert.equal(await encryptLocalValue({ phone: '9876543210' }, 'supuja_finance_gst_localdb_v1'), null);
  assert.equal(await encryptLocalRecord({ id: 'x', phone: '9876543210' }, ['id'], 'supuja_finance_gst_localdb_v1'), null);

  // Re-login with same user key unlocks all existing ciphertext losslessly
  await setLocalDbCryptoKeyForTest(keyA, 'kid-user-a');
  const unlocked = await decryptLocalRecord(diskStore.get(original.scopeKey), 'supuja_finance_gst_localdb_v1');
  assert.deepEqual(unlocked, original);
});

test('different user/tenant key cannot decrypt existing ciphertext and preserves it intact', async () => {
  const keyA = crypto.randomBytes(32);
  const keyB = crypto.randomBytes(32);

  await setLocalDbCryptoKeyForTest(keyA, 'kid-tenant-a');
  const enc = await encryptLocalRecord(
    { id: 'rec-1', phone: '9876543210', name: 'Secret Client' },
    ['id'],
    'crm_party_workspace_v1'
  );

  // Switch to another user/tenant
  await setLocalDbCryptoKeyForTest(keyB, 'kid-tenant-b');
  assert.equal(await decryptLocalRecord(enc, 'crm_party_workspace_v1'), null);

  // Also test tampered kid (same keyId mismatch check bypassed) -> AES-GCM authentication fails cleanly
  const tampered = { ...enc, __kid: 'kid-tenant-b' };
  assert.equal(await decryptLocalRecord(tampered, 'crm_party_workspace_v1'), null);

  // Original ciphertext remains intact and decryptable by User A
  await setLocalDbCryptoKeyForTest(keyA, 'kid-tenant-a');
  assert.deepEqual(await decryptLocalRecord(enc, 'crm_party_workspace_v1'), {
    id: 'rec-1',
    phone: '9876543210',
    name: 'Secret Client',
  });
});

test('batch encrypt/decrypt handles 450+ records cleanly across sub-batches', async () => {
  await setLocalDbCryptoKeyForTest(crypto.randomBytes(32), 'kid-batch');
  const items = Array.from({ length: 450 }, (_, i) => ({
    id: `lead-${i}`,
    __cacheScope: 's1',
    __cacheGeneration: 'g1',
    phone: `98765${String(i).padStart(5, '0')}`,
    name: `Client ${i}`,
  }));

  const encrypted = await encryptLocalRecordsBatch(items, ['id', '__cacheScope', '__cacheGeneration'], 'supuja_crm_offline_db:leads');
  assert.equal(encrypted.length, 450);
  assert.ok(encrypted.every((r) => isLocalDbEncryptedEnvelope(r) && r.phone === undefined));

  const decrypted = await decryptLocalRecordsBatch(encrypted, 'supuja_crm_offline_db:leads');
  assert.deepEqual(decrypted, items);
});

test('readSessionFastCache / writeSessionFastCache in real browser mode uses sessionStorage ONLY and scrubs localStorage', () => {
  const ls = makeMemoryStorage();
  const ss = makeMemoryStorage();
  ls.setItem('fast_leads_preview', JSON.stringify([{ phone: '9876543210' }]));

  globalThis.window = {
    location: { origin: 'https://app.supujacreations.com', protocol: 'https:' },
    localStorage: ls,
    sessionStorage: ss,
  };

  // Reading scrubs legacy plaintext key from localStorage
  assert.equal(readSessionFastCache('fast_leads_preview'), null);
  assert.equal(ls.getItem('fast_leads_preview'), null);

  // Writing stores ONLY in sessionStorage and never in localStorage
  ls.setItem('fast_leads_preview', 'legacy-dirty-value');
  assert.equal(writeSessionFastCache('fast_leads_preview', JSON.stringify([{ id: 1, name: 'Test' }])), true);
  assert.equal(ls.getItem('fast_leads_preview'), null);
  assert.equal(ss.getItem('fast_leads_preview'), JSON.stringify([{ id: 1, name: 'Test' }]));
  assert.equal(readSessionFastCache('fast_leads_preview'), JSON.stringify([{ id: 1, name: 'Test' }]));

  // Removing clears both
  ls.setItem('fast_leads_preview', 'stale');
  removeSessionFastCache('fast_leads_preview');
  assert.equal(ls.getItem('fast_leads_preview'), null);
  assert.equal(ss.getItem('fast_leads_preview'), null);
});
