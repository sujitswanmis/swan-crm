import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { protectHook, unlockHook, receiveWebhook, parseEvents } from '../src/lib/whatsappWebhookEngine.js';

process.env.WHATSAPP_APITXT_ENCRYPTION_KEY = randomBytes(32).toString('hex');
const secret = randomBytes(24).toString('hex');
const verifyToken = randomBytes(16).toString('hex');
const gateway = '00000000-0000-4000-8000-000000000001';
const url = 'https://example.org/api/whatsapp/webhook/' + gateway;
const phone = '919876543210';
const stamp = Math.floor(Date.now()/1000)-10;
const event = value => ({entry:[{id:'PROJ_test',time:stamp,changes:[{field:'messages',value}]}]});
function fixture(adapter='apitxt') {
  const binding = {id:gateway,tenant_id:'a',workspace:'TNT00011',provider:'test',adapter,account:adapter === 'meta' ? '123' : 'PROJ_test'};
  binding.sealed = protectHook(binding,secret,verifyToken);
  const stored = new Map();
  const db = {
    from:table => {
      assert.equal(table,'wa_official_hooks');
      return {select(){return this},eq(){return this},maybeSingle:async()=>({data:binding})};
    },
    rpc:async (name,{hook,item}) => {
      assert.equal(name,'wa_receive_event');
      assert.equal(hook,gateway);
      if (!stored.has(item.key)) stored.set(item.key,item);
      return {};
    }
  };
  const send = (body,signed=body) => {
    const signature = createHmac('sha256',secret).update(JSON.stringify(signed)).digest('hex');
    return receiveWebhook(new Request(url,{method:'POST',body:JSON.stringify(body),headers:{'X-Hub-Signature-256':'sha256='+signature}}),gateway,db);
  };
  return {binding,send,db,stored};
}

test('signing credentials are bound to the exact office, adapter and sender', () => {
  const { binding } = fixture();
  assert.equal(unlockHook(binding).secret,secret);
  assert.ok(!binding.sealed.includes(secret));
  for (const field of ['tenant_id','workspace','adapter','account','provider']) {
    assert.throws(() => unlockHook({...binding,[field]:'new'}));
  }
});

test('raw signatures, account, size and sender validated before any write', async () => {
  const {send,db,stored} = fixture();
  const body = event({from:phone,type:'text',text:'hello'});
  assert.equal((await send(body,{})).status,401);
  assert.equal((await send({entry:[{...body.entry[0],id:'wrong'}]})).status,400);
  assert.equal((await send(event({from:'',type:'text'}))).status,400);
  assert.equal((await receiveWebhook(new Request(url,{method:'POST',headers:{'Content-Length':'2000000'}}),gateway,db)).status,413);
  assert.equal(stored.size,0);
  assert.equal((await send(body)).status,200);
  assert.equal(stored.size,1);
});

test('inbound messages, media, flows and statuses deduplicate across signed retries',async () => {
  const {send,stored} = fixture();
  const body = event({
    messages:[{id:'in1',from:phone,type:'text'},{id:'in2',from:phone,type:'image',image:{id:'media1'}}],
    flow_responses:[{id:'in3',from:phone}],
    statuses:['read','delivered','sent','failed'].map(status => ({id:'wamid.id',request_id:'TXN_a',status,recipient_id:phone,errors:[{code:131049}]}))
  });
  for(let i=0;i<2;i++) assert.equal((await send(body)).status,200);
  const items = [...stored.values()];
  assert.deepEqual(items.map(item=>item.kind),['message','media','status','status','status','status','flow']);
  const failure = items.find(item=>item.state === 'failed');
  assert.equal(failure.payload.code,'131049');
  assert.deepEqual(failure.payload.ids,['wamid.id','TXN_a']);
  assert.match(failure.payload.reason,/engagement/);
});

test('voice and nested media resolve to incoming files, status receipts stay separate', () => {
  const {binding}=fixture();
  const rows=parseEvents(event({message:{type:'voice',from:phone,id:'wamid.voice'}}),binding);
  assert.equal(rows.length,1);
  assert.equal(rows[0].kind,'media');
  assert.equal(rows[0].payload.id,'wamid.voice');
});

test('Meta challenge uses verification token, POST matches phone ID and rejects future events',async () => {
  const {db,binding,send} = fixture('meta');
  const get = token => receiveWebhook(new Request(url+'?hub.mode=subscribe&hub.challenge=ok&hub.verify_token='+token),gateway,db);
  assert.equal(await (await get(verifyToken)).text(),'ok');
  assert.equal((await get(secret)).status,403);
  const value = {metadata:{phone_number_id:'123'},messages:[{from:phone,type:'text',id:'m'}]};
  assert.equal((await send(event(value))).status,200);
  assert.equal((await send(event({...value,metadata:{phone_number_id:'456'}}))).status,400);
  value.messages[0].timestamp = stamp+3600;
  assert.throws(()=>parseEvents(event(value),binding));
});

test('provider can retry storage failures, SQL requires sender, office and shared receipt',async () => {
  const {send,db} = fixture();
  db.rpc = async()=>({error:{code:'missing'}});
  assert.equal((await send(event({from:phone,type:'text'}))).status,503);
  const migration = readFileSync(new URL('../migrations/20261213_whatsapp_official_delivery.sql',import.meta.url),'utf8');
  for (const part of ['primary key(hook_id,event_key)',"wa_delivery->>'workspace'=binding.workspace",
    "wa_delivery->>'provider'=binding.provider","wa_delivery->>'account'=binding.account",
    "wa_delivery->>'phone'=item->>'phone'","wa_delivery->>'requestId'","wa_delivery->>'wamid'",
    'on conflict do nothing','from public, anon, authenticated']) assert.ok(migration.includes(part),part);
});
