import test from 'node:test';
import assert from 'node:assert/strict';
import {
  gatewayFeatures, gatewayReceipt, gatewayRequest, recipientNumber, freeMessage, metaBody,
  serviceWindow, canRetryDelivery, allowCampaignRetry, writeDeliveryLog
} from '../src/lib/whatsappBspEngine.js';

test('nested BSP receipts and explicit rejection are kept separate', () => {
  for(const [provider,data] of [
    ['gupshup',{messageId:'m'}],['infobip',{messages:[{messageId:'m'}]}],
    ['twilio',{sid:'m'}],['wati',{receivers:[{localMessageId:'m'}]}],
    ['aisensy',{submitted_message_id:'m'}],['kaleyra',{data:[{message_id:'m'}]}]
  ]) assert.equal(gatewayReceipt(data,provider,'123').requestId,'m');
  assert.throws(()=>gatewayReceipt({messages:[{messageId:'m',status:{groupName:'REJECTED'}}]},'infobip','123'));
  assert.throws(()=>gatewayReceipt({sid:'m',error_code:123},'twilio','123'));
});

test('only registered adapters enable free-form tests and remote checks', () => {
  assert.equal(gatewayFeatures('meta').verification,'remote');
  const txt = gatewayFeatures('custom_a',{auth_type:'ApiTxt'});
  assert.equal(txt.verification,'remote');
  assert.equal(txt.wallet,true);
  assert.equal(gatewayFeatures('twilio').wallet,true);
  assert.equal(gatewayFeatures('custom').wallet,false);
  assert.equal(gatewayFeatures('custom').verification,'local');
  assert.ok(txt.modes.includes('document'));
  for (const provider of ['wati','interakt','custom','nextel','aisensy']) {
    assert.deepEqual(gatewayFeatures(provider).modes,['check','template']);
  }
});

test('one recipient, URL validation and adapter-specific body', () => {
  assert.equal(recipientNumber('98765 43210'),'919876543210');
  assert.throws(() => recipientNumber('919876543210,919876543211'));
  for (const url of ['https://localhost/x','http://example.org','https://api:pass@example.org','https://127.0.0.1']) {
    assert.throws(() => freeMessage({ type:'image',url }));
  }
  const file = freeMessage({ type:'document',url:'https://example.org/a.pdf',caption:'Test',filename:'a.pdf' });
  assert.deepEqual(metaBody('123',file).document,{ link:file.media_url,caption:'Test',filename:'a.pdf' });
  assert.deepEqual(metaBody('123',freeMessage({ type:'text', text:'Hi' })).text,{ body:'Hi' });
  assert.throws(() => freeMessage({type:'text',text:' '}));
});

test('JSON tokens substitute once, escape quotes and reject incomplete provider mappings', () => {
  const def = { auth_type:'HeaderKey',auth_header_name:'X-Key',payload_format:'{"name":"{{NAME}}","secret":"{{API_KEY}}"}' };
  const result = gatewayRequest(def,{api_key:'test"key'},{NAME:'{{API_KEY}}"x'});
  assert.equal(result.headers['X-Key'],'test"key');
  assert.deepEqual(JSON.parse(result.body),{name:'{{API_KEY}}"x',secret:'test"key'});
  assert.throws(() => gatewayRequest(def,{},{}),/Missing gateway field/);
  assert.throws(() => gatewayRequest({...def,auth_header_name:'Host'},{api_key:'x'},{}));
});

test('an HTTP response alone cannot confirm a provider submission', () => {
  assert.equal(gatewayReceipt({status:200},'custom','123').success,false);
  assert.equal(gatewayReceipt({messages:[{id:'wamid.example'}]},'meta','123').requestId,'wamid.example');
  assert.throws(() => gatewayReceipt({result:false,id:'rejected'},'wati','123'));
  assert.throws(() => gatewayReceipt({status:'failed',request_id:'declined'},'custom','123'));
});

test('24-hour boundary, operator review, ambiguous responses and automatic retry exclusions', () => {
  const now = Date.parse('2026-12-13T15:00:00+05:30');
  const stamp = delta => new Date(now-delta).toISOString();
  assert.equal(serviceWindow(stamp(86400000),now),false);
  assert.equal(serviceWindow(stamp(86399999),now),true);
  assert.equal(serviceWindow(stamp(-1),now),false);
  const row = {status:'failed',failureCode:'131049',gateway:'g',recipient:'1',templateId:'a',workspaceCode:'TNT00123'};
  assert.equal(canRetryDelivery({...row,failedAt:stamp(100)},now),false);
  assert.equal(canRetryDelivery({...row,failedAt:stamp(86400000)},now),true);
  assert.equal(canRetryDelivery({...row,status:'read'},now),false);
  for (const reason of ['[131049]','timeout','Request unconfirmed','API TXT 200 — Check WhatsApp report','API TXT 311']) {
    assert.equal(allowCampaignRetry(reason),false);
  }
});

test('legacy schema fallback only repeats the log, transport errors return a warning', async () => {
  const writes = [];
  const db = { from: () => ({ insert: ([data]) => {
    writes.push(data);
    if (writes.length === 1) return {error:{code:'42703'}};
    if (writes.length === 2) return {};
    throw Error('storage offline');
  } }) };
  const receipt = {tracking:{workspace:'TNT00011'}};
  await writeDeliveryLog(db,{status:'test'},receipt);
  assert.deepEqual(writes,[{status:'test',wa_delivery:receipt.tracking,wa_updated_at:writes[0].wa_updated_at},{status:'test'}]);
  assert.equal((await writeDeliveryLog(db,{status:'test'},receipt)).error.code,'WA_LOG_UNAVAILABLE');
});
