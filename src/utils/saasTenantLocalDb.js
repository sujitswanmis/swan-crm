'use client';

import { createClient } from './supabase/client';
import { enqueueOfflineAction, syncPendingQueue } from './offlineSync';
import { changeTenantCenter } from '@/app/actions/saasTenantCenter';
import { encryptLocalValue, decryptLocalValue } from './localDbCrypto.js';

const DB_NAME = 'spc-subscriptions';
const entity = 'saas_tenant_change';
export const centerEvent = 'spc:subscription:update';
const key = ({tenantId,actor}, suffix) => ['subscription',tenantId,actor,suffix].join(':');

async function store(id, value) {
  let payload;
  if (value !== undefined) {
    payload = await encryptLocalValue(value, DB_NAME);
    if (value !== null && payload === null) return null;
  }
  const raw = await new Promise((resolve,reject)=>{
    const open = indexedDB.open(DB_NAME,1);
    open.onupgradeneeded=()=>open.result.createObjectStore('data');
    open.onerror=()=>reject(open.error);
    open.onsuccess=()=>{
      const db=open.result;
      const tx=db.transaction('data',value===undefined?'readonly':'readwrite');
      const table=tx.objectStore('data');
      const action=value===undefined?table.get(id):table.put(payload,id);
      tx.oncomplete=()=>{db.close();resolve(action.result);};
      tx.onabort=()=>{db.close();reject(tx.error);};
    };
  });
  if (value === undefined) {
    if (raw === null || raw === undefined) return raw;
    return decryptLocalValue(raw, DB_NAME);
  }
  return raw;
}

export async function readLocalCenter(tenantId,master) {
  const {data}=await createClient().auth.getSession();
  const actor=data?.session?.user?.id;
  if (!actor || !tenantId) return null;
  const id=key({tenantId,actor},master?'master':'billing');
  let value;
  try { value=JSON.parse(sessionStorage.getItem(id)); } catch { /* fall back to IndexedDB */ }
  value ||= await store(id).catch(()=>null);
  return value?.actor===actor && value.tenantId===tenantId ? value:null;
}

export async function saveLocalCenter(data,master) {
  const id=key(data,master?'master':'billing');
  try { sessionStorage.setItem(id,JSON.stringify(data)); } catch { /* optional fast path */ }
  await store(id,data);
}

function notify() {
  window.dispatchEvent(new Event(centerEvent));
  try { localStorage.setItem(centerEvent,crypto.randomUUID()); } catch { /* periodic refresh */ }
}

export async function sendCenterChange(scope,change) {
  const {actor,tenantId}=scope;
  const requestId=crypto.randomUUID();
  const input={...change,actor,tenantId,requestId};
  if (navigator.onLine) {
    try {
      const result=await changeTenantCenter(input);
      if (result.success) notify();
      return result;
    } catch { /* connection dropped, replay the same ID */ }
  }
  await store(key(input,requestId),input);
  const queued=await enqueueOfflineAction('update',entity,{actor,tenantId,requestId,title:'Subscription request'});
  if (!queued) throw new Error('Queue unavailable. Keep this window open and retry.');
  return {success:true,queued:true};
}

export async function replayTenantChange(payload) {
  const input=await store(key(payload,payload.requestId));
  if (!input || ['actor','tenantId','requestId'].some(field=>input[field]!==payload[field])) throw new Error('Request identity mismatch.');
  const result=await changeTenantCenter(input);
  if (!result.success) throw new Error(result.error);
  notify();
}
export async function flushTenantChanges() {
  await syncPendingQueue(createClient(),null,{entityType:entity});
}
