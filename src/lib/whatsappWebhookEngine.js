import { createHmac, createHash, timingSafeEqual, randomBytes, createCipheriv, createDecipheriv } from 'node:crypto';

const hash = input => createHash('sha256').update(input).digest('hex');
const aad = binding => Buffer.from(JSON.stringify([binding.tenant_id, binding.workspace, binding.provider, binding.adapter, binding.account]));
function key() {
  const value = process.env.WHATSAPP_APITXT_ENCRYPTION_KEY;
  if (!/^[0-9a-f]{64}$/i.test(value || '')) throw Error('Missing server encryption key.');
  return Buffer.from(value, 'hex');
}

export function protectHook(binding, secret, verifyToken) {
  if (typeof secret !== 'string' || secret.length < 16 || secret.length > 512 ||
      (binding.adapter === 'meta' && (typeof verifyToken !== 'string' || verifyToken.length < 16 || verifyToken.length > 256))) {
    throw Error('Use 16 or more characters for each required secret.');
  }
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key(), iv);
  cipher.setAAD(aad(binding));
  const data = Buffer.concat([cipher.update(JSON.stringify({ secret, verifyToken })), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), data]).toString('base64');
}

export function unlockHook(binding) {
  const bytes = Buffer.from(binding.sealed, 'base64');
  const decipher = createDecipheriv('aes-256-gcm', key(), bytes.subarray(0, 12));
  decipher.setAAD(aad(binding));
  decipher.setAuthTag(bytes.subarray(12, 28));
  return JSON.parse(Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString());
}

export function equalSecret(a,b) {
  return !!a && !!b && timingSafeEqual(Buffer.from(hash(a)),Buffer.from(hash(b)));
}

export function verifySignature(raw, signature, secret) {
  if (!secret || !/^(sha256=)?[a-f0-9]{64}$/i.test(signature || '')) return false;
  const digest = createHmac('sha256', secret).update(raw).digest();
  return timingSafeEqual(digest, Buffer.from(signature.replace(/^sha256=/i,''), 'hex'));
}

const cleanId = value => typeof value === 'string' && /^[\w.:+/=-]{1,240}$/.test(value) ? value : '';
function instant(value, now) {
  const epoch = /^\d{10}$/.test(value) ? Number(value)*1000 : /^\d{13}$/.test(value) ? Number(value) :
    typeof value === 'string' && /(?:Z|[+-]\d\d:\d\d)$/.test(value) ? Date.parse(value) : NaN;
  if (!Number.isFinite(epoch) || epoch > now + 60000) throw Error('Invalid event timestamp');
  return new Date(epoch).toISOString();
}

export function parseEvents(body, binding, now = Date.now()) {
  const result = [];
  const append = (entry, value, item, status) => {
    const phone = String(status ? item.recipient_id || item.to || '' : item.from || '').replace(/^\+/, '');
    const at = instant(item.timestamp ?? entry.time, now);
    const ids = [...new Set([item.id,item.wamid,item.message_id,item.request_id,value.request_id].map(cleanId).filter(Boolean))];
    if (!status && !ids.length) ids.push(hash(JSON.stringify([phone,at,item])));
    if (!/^[1-9]\d{9,14}$/.test(phone) || !ids.length || result.length >= 100) throw Error('Invalid message');
    const state = status ? String(item.status).toLowerCase() : 'received';
    if (status && !['read','delivered','sent','failed'].includes(state)) return;
    const kind = status ? 'status' : item.interactive?.nfm_reply || item.type === 'flow' ? 'flow' :
      ['image','audio','video','document','sticker','voice'].includes(item.type) ? 'media' : 'message';
    const failure = item.errors?.[0] || item.error || {};
    const code = String(failure.code || item.error_code || '');
    const reason = code === '131049' ? 'WhatsApp declined marketing delivery for engagement reasons. Wait at least 24 hours.' :
      String(failure.title || failure.message || item.failed_reason || '').slice(0,250);
    const contactName = String(
      value.contacts?.find?.(c => !c.wa_id || String(c.wa_id).replace(/^\+/, '') === phone)?.profile?.name ||
      value.contacts?.[0]?.profile?.name || value.contact?.name || ''
    ).trim().slice(0, 120);
    const payload = status ? { ids, state, code: /^\d{1,8}$/.test(code) ? code : '', reason } :
      (contactName && !item.contact ? { ...item, contact: { name: contactName } } : item);
    result.push({ key: hash(JSON.stringify([binding.account,ids[0],phone,state])), account: binding.account, phone, at, state, kind, payload });
  };
  if (!Array.isArray(body?.entry)) throw Error('Expected an entry array');
  for (const entry of body.entry) {
    if (binding.adapter !== 'meta' && entry.id !== binding.account) throw Error('Account mismatch');
    for (const change of entry.changes || []) {
      const value = change.value || {};
      if (binding.adapter === 'meta' && value.metadata?.phone_number_id !== binding.account) throw Error('Sender mismatch');
      if (value.type && !value.status && !value.messages) append(entry,value,value,false);
      if (value.status && !value.statuses) append(entry,value,value,true);
      for (const item of value.messages || []) append(entry,value,item,false);
      if (value.message && typeof value.message === 'object' && !value.messages && !value.type) {
        append(entry,value,value.message,false);
      }
      for (const item of value.statuses || []) append(entry,value,item,true);
      for (const item of value.flow_responses || []) append(entry,value,{ ...item, type:'flow' },false);
    }
  }
  return result;
}

export async function receiveWebhook(request, gateway, db) {
  const reply = (status, text) => new Response(text,{ status, headers: { 'Cache-Control':'no-store','Content-Type':'text/plain' } });
  if (!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(gateway)) return reply(404,'Unknown gateway');
  const limit = 1024 * 1024;
  if (Number(request.headers.get('content-length')) > limit) return reply(413,'Payload too large');
  const {data: binding,error} = await db.from('wa_official_hooks').select('*').eq('id',gateway).eq('enabled',true).maybeSingle();
  if (error) return reply(503,'Webhook unavailable');
  if (!binding) return reply(404,'Unknown gateway');
  const {secret,verifyToken} = unlockHook(binding);
  if (request.method === 'GET') {
    const params = new URL(request.url).searchParams;
    const challenge = params.get('hub.challenge');
    return binding.adapter === 'meta' && challenge && params.get('hub.mode') === 'subscribe' &&
      equalSecret(params.get('hub.verify_token'), verifyToken) ? reply(200,challenge) : reply(403,'Verification failed');
  }
  if (!request.body) return reply(400,'Empty request');
  const reader = request.body.getReader(), chunks = [];
  let size = 0;
  while (true) {
    const { done,value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) { await reader.cancel(); return reply(413,'Payload too large'); }
    chunks.push(value);
  }
  const raw = Buffer.concat(chunks);
  if (!verifySignature(raw,request.headers.get('x-hub-signature-256'),secret)) return reply(401,'Signature mismatch');
  let items;
  try { items = parseEvents(JSON.parse(raw.toString('utf8')),binding); }
  catch { return reply(400,'Invalid webhook event'); }
  for (let i=0;i<items.length;i+=8) {
    const batch = await Promise.all(items.slice(i,i+8).map(item => db.rpc('wa_receive_event',{hook: gateway,item})));
    if (batch.some(row=>row.error)) return reply(503,'Unable to store events');
  }
  return reply(200,'OK');
}

export async function claimTest(db, workspace, provider, phone, kind) {
  const fingerprint = hash(JSON.stringify([workspace,provider,phone,kind]));
  const { data, error } = await db.rpc('wa_claim_test',{fingerprint_in:fingerprint});
  if (error) throw Error('Test protection unavailable. Apply the WhatsApp Official migration first.');
  if (!data) throw Error('A test was already submitted. Wait 30 seconds and check its report.');
}

export async function recentInbound(db, binding, phone) {
  const {data,error} = await db.from('wa_official_events').select('occurred_at')
    .eq('hook_id',binding.id).eq('account',binding.account).eq('phone',phone)
    .in('kind',['message','media','flow']).order('occurred_at',{ascending:false}).limit(1).maybeSingle();
  return !error && data?.occurred_at;
}
