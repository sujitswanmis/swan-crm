// Official-only cache. No auth tokens, media URLs or provider credentials.
let opening;
const memory = new Map();
const prefix = 'wa.official.v1/';
function database() {
  if (!opening) opening = new Promise((resolve,reject) => {
    const req = indexedDB.open('spc_wa_official_operations',1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore('records',{keyPath:['scope','key']}).createIndex('scope','scope');
      req.result.createObjectStore('snapshots');
    };
    req.onblocked = req.onerror = () => reject(Error('Storage unavailable'));
    req.onsuccess = () => resolve(req.result);
  });
  return opening;
}

export function cacheScope(user,office,provider,page) {
  return user && office && provider ? prefix + JSON.stringify([user,office,provider,page]) : '';
}

export function fastSnapshot(scope) {
  if (!scope) return null;
  try { return memory.get(scope) || JSON.parse(sessionStorage.getItem(scope) || 'null'); }
  catch { return null; }
}

export function rememberSnapshot(scope,data) {
  if (!scope) return;
  if (memory.size >= 50) memory.delete(memory.keys().next().value);
  memory.set(scope,data);
  try { sessionStorage.setItem(scope,JSON.stringify(data)); } catch { /* Memory fallback. */ }
}

export async function readSnapshot(scope) {
  if (!scope) return null;
  try {
    const db = await database();
    return await new Promise((resolve,reject) => {
      const tx = db.transaction(['records','snapshots']);
      const meta = tx.objectStore('snapshots').get(scope);
      const records = tx.objectStore('records').index('scope').getAll(scope);
      tx.oncomplete = () => resolve(meta.result ? {...meta.result,rows:records.result.map(r=>r.value)} : null);
      tx.onerror = tx.onabort = reject;
    });
  } catch { return null; }
}

export async function writeSnapshot(scope,meta,rows) {
  if (!scope) return;
  try {
    const db = await database();
    await new Promise((resolve,reject) => {
      const tx = db.transaction(['records','snapshots'],'readwrite');
      tx.objectStore('snapshots').put(meta,scope);
      const store = tx.objectStore('records');
      for (const row of rows) store.put({scope,key:row.key,value:row});
      tx.oncomplete = resolve;
      tx.onerror = tx.onabort = reject;
    });
  } catch { /* Private browsing or unavailable storage. */ }
}

export function mergeChat(previous,incoming) {
  const map = new Map(previous.map(row=>[row.key,row]));
  for (const row of incoming) {
    const old = map.get(row.key);
    if (!old || Date.parse(old.changed) <= Date.parse(row.changed)) map.set(row.key,row);
  }
  return [...map.values()].sort((a,b)=> Date.parse(b.at)-Date.parse(a.at) || b.key.localeCompare(a.key));
}

export function signalUpdate(scope) {
  if (!scope) return;
  try { localStorage.setItem(scope, String(Date.now())); } catch { /* Optional cross-tab notification. */ }
}
