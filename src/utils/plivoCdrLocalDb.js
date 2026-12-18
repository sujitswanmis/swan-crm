// Keep one bounded, encrypted snapshot. The key stays in the current tab and
// even a cache hit must be validated by the authenticated read endpoint first.
const TTL = 120000;
const slot = 'latest';
let keyPromise;
async function tabKey() {
  const name = 'plivo-cdr-tab-v1';
  const saved = sessionStorage.getItem(name);
  const bytes = saved ? Uint8Array.from(JSON.parse(saved)) : crypto.getRandomValues(new Uint8Array(32));
  if (!saved) sessionStorage.setItem(name, JSON.stringify([...bytes]));
  return crypto.subtle.importKey('raw', bytes, 'AES-GCM', false, ['encrypt', 'decrypt']);
}

function snapshotStore(value) {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('crm-plivo-cdr-v1', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('pages');
    open.onerror = open.onblocked = () => reject(new Error('Storage unavailable'));
    open.onsuccess = () => {
      const db = open.result;
      try {
        const tx = db.transaction('pages', value ? 'readwrite' : 'readonly');
        const store = tx.objectStore('pages');
        const request = value ? store.put(value, slot) : store.get(slot);
        tx.oncomplete = () => resolve(request.result);
        tx.onabort = () => reject(tx.error);
      } catch (error) { reject(error); }
      finally { db.close(); }
    };
  });
}

async function snapshot(id, page) {
  if (!id || typeof indexedDB === 'undefined') return null;
  try {
    const key = await (keyPromise ||= tabKey());
    const additionalData = new TextEncoder().encode(id);
    if (page) {
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const bytes = new TextEncoder().encode(JSON.stringify({ expires: Date.now() + TTL, page }));
      const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData }, key, bytes);
      await snapshotStore({ iv, data });
    } else {
      const entry = await snapshotStore();
      if (!entry) return null;
      const bytes = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: entry.iv, additionalData }, key, entry.data);
      const cached = JSON.parse(new TextDecoder().decode(bytes));
      if (cached.expires > Date.now()) return cached.page;
    }
  } catch { /* Private mode, another tab or disabled storage. Use Supabase. */ }
  return null;
}

export async function fetchCdrPage({ query, scope, fetchPage, offset = 0, size = 500, current = () => true, expected }) {
  const calls = [];
  let first;
  while (calls.length < size && current()) {
    const params = new URLSearchParams(query);
    params.set('offset', String(offset + calls.length));
    params.set('limit', String(Math.min(500, size - calls.length)));
    const id = !calls.length && scope ? JSON.stringify([scope, String(params)]) : null;
    const cached = id && await Promise.race([snapshot(id), new Promise(resolve => setTimeout(resolve, 150))]);
    if (cached) params.set('revision', cached.revision);
    if (!current()) return null;
    const response = await fetchPage(`/api/plivo/admin/call-logs?${params}`);
    if (!current()) return null;
    const page = response.unchanged ? { ...cached, sync: response.sync } : response;
    if ((expected && expected !== page.snapshot) || (first && first.snapshot !== page.snapshot)) {
      throw new Error('Saved calls changed during loading. Refresh and try again.');
    }
    if (id && !response.unchanged) void snapshot(id, page);
    first ||= page;
    calls.push(...page.calls);
    if (!page.hasMore) break;
    if (!page.calls.length) throw new Error('Incomplete call data. Refresh and try again.');
  }
  if (!first || !current()) return null;
  return { ...first, calls, hasMore: offset + calls.length < first.total };
}
