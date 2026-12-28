import { enqueueOfflineAction, getPendingQueue, removeQueueItem, syncPendingQueue } from './offlineSync';
import { createClient } from './supabase/client';
import { savePlanCatalog } from '@/app/actions/saasPlans';
import { encryptLocalValue, decryptLocalValue } from './localDbCrypto.js';

const DB_NAME = 'spc-master-plans';
const ENTITY = 'saas_plan_catalog';
const keyFor = actor => 'spc:master:plans:' + actor;
export const changeEvent = 'spc:catalog-changed';

async function localStore(key, value) {
  let payload;
  if (value !== undefined) {
    payload = await encryptLocalValue(value, DB_NAME);
    if (value !== null && payload === null) return null;
  }
  const raw = await new Promise((resolve, reject) => {
    const open = indexedDB.open(DB_NAME, 1);
    open.onupgradeneeded = () => open.result.createObjectStore('catalog');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction('catalog', value === undefined ? 'readonly' : 'readwrite');
      const store = tx.objectStore('catalog');
      const request = value === undefined ? store.get(key) : store.put(payload, key);
      tx.oncomplete = () => { db.close(); resolve(request.result); };
      tx.onabort = () => { db.close(); reject(tx.error); };
    };
  });
  if (value === undefined) {
    if (raw === null || raw === undefined) return raw;
    return decryptLocalValue(raw, DB_NAME);
  }
  return raw;
}

export async function cachedCatalog() {
  const { data } = await createClient().auth.getSession();
  const actor = data?.session?.user?.id;
  if (!actor) return null;
  const key = keyFor(actor);
  let saved;
  try { saved = JSON.parse(sessionStorage.getItem(key)); } catch { /* Try IndexedDB. */ }
  saved ||= await localStore(key).catch(() => null);
  return saved?.userId === actor ? saved : null;
}

export async function cacheCatalog(snapshot) {
  const key = keyFor(snapshot.userId);
  try { sessionStorage.setItem(key, JSON.stringify(snapshot)); } catch { /* Optional fast path. */ }
  await localStore(key, snapshot);
}

export function notifyCatalogChange() {
  window.dispatchEvent(new Event(changeEvent));
  try { localStorage.setItem(changeEvent, crypto.randomUUID()); } catch { /* Polling is also available. */ }
}

export async function queuePlanChange(request) {
  const { actor, requestId } = request;
  // Never put catalog data in the shared sync center or its history.
  await localStore(keyFor(actor) + ':' + requestId, request);
  const item = await enqueueOfflineAction('update', ENTITY, { actor, requestId, title: 'Plan catalog change' });
  if (!item) throw new Error('Offline queue unavailable. Keep this editor open and retry.');
  return item.queueId;
}

export async function replayPlanChange({ actor, requestId }) {
  const request = await localStore(keyFor(actor) + ':' + requestId);
  if (!request || request.actor !== actor || request.requestId !== requestId) throw new Error('Missing local plan revision.');
  const result = await savePlanCatalog(request);
  if (!result.success) throw new Error(result.error);
  notifyCatalogChange();
}

export async function pendingPlanChange(actor) {
  const item = (await getPendingQueue()).find(row => row.entityType === ENTITY && row.payload?.actor === actor);
  if (!item) return null;
  const request = await localStore(keyFor(actor) + ':' + item.payload.requestId);
  return { id: item.queueId, request, error: item.lastError };
}

export async function reopenQueuedDraft(id, actor) {
  const pending = await pendingPlanChange(actor);
  if (!pending?.request || pending.id !== id) throw new Error('Refresh the catalog first.');
  await removeQueueItem(id);
  return pending.request.catalog;
}

export async function flushPlanChanges() {
  await syncPendingQueue(createClient(), null, { entityType: ENTITY });
}
