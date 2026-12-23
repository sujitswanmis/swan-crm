import { test } from 'node:test';
import assert from 'node:assert/strict';
import { categorizeHangupCause } from '../src/app/api/plivo/utils.js';
import { normalizeIndianPhoneNumber } from '../src/app/api/plivo/phone-number.js';
import { outboundRoomToken, shouldAutoAnswerOutbound } from '../src/app/api/plivo/outbound-intent.js';
import { buildOutboundDialXml } from '../src/app/api/plivo/outbound-dial-xml.js';
import fs from 'node:fs';
import vm from 'node:vm';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url), swc = require('next/dist/build/swc');
await swc.loadBindings();
const statusCode = swc.transformSync(fs.readFileSync(new URL('../src/app/api/plivo/session-status/route.js', import.meta.url), 'utf8'), {
  filename: 'route.js', jsc: { parser: { syntax: 'ecmascript' }, target: 'es2022' }, module: { type: 'commonjs' }
}).code;
async function endedStatus(cause, payload, fail = false, answered = false, fields = {}) {
  let diagnosisReads = 0;
  const session = { id: 'session', room_name: 'room_test_123', status: 'ended', hangup_cause: cause,
    customer_answer_time: answered ? '2026-11-30T12:00:00+05:30' : null, ...fields };
  const db = { from(table) {
    const query = { select() { return this; }, eq() { return this; }, in() { return this; }, order() { return this; }, limit(value) { assert.ok(value <= 8); return this; },
      maybeSingle() { return Promise.resolve({ data: session, error: null }); }, abortSignal(signal) { assert.ok(signal); return this; },
      then(resolve, reject) { diagnosisReads++; assert.equal(table, 'call_events'); return Promise.resolve(fail ? { error: { code: 'PGRST205' } } : { data: [{ raw_payload: payload }] }).then(resolve, reject); } };
    return query;
  } };
  const dependencies = { 'next/server': { NextResponse: { json: body => body } }, '@supabase/supabase-js': { createClient: () => db },
    '@/lib/serverAuthGuard': {
      requireAuthenticatedUser: async () => ({ user: { id: 'agent' } }),
      assertCanControlPlivoRoom: async (actor, room) => {
        assert.equal(actor.user.id, 'agent'); assert.equal(room, session.room_name);
      },
    },
    plivo: { Client: class { constructor() { throw new Error('Diagnostics must not mutate or call the provider'); } } },
    '@/app/api/plivo/utils': { categorizeHangupCause }, '@/lib/plivoConsultation': { isConsultationSession: () => false } };
  const loaded = { exports: {} };
  vm.runInNewContext(statusCode, { module: loaded, exports: loaded.exports, URL, AbortSignal, process: { env: {} }, console,
    require(name) { assert.ok(name in dependencies, name); return dependencies[name]; } });
  const result = await loaded.exports.GET({ url: 'https://crm.test/api/plivo/session-status?room=room_test_123' });
  return { result, diagnosisReads };
}

test('browser 2020, no-answer and inconclusive events are distinct and never trigger for mobile or inbound', async () => {
  for (const [HangupCauseCode, code] of [['2020', 'ENDPOINT_NOT_REGISTERED'], ['6010', 'AGENT_TIMEOUT'], ['9999', 'AGENT_UNAVAILABLE']]) {
    const { result } = await endedStatus('agent_unavailable', { HangupCauseCode }, false, false, { calling_mode: 'browser_webrtc' });
    assert.equal(result.activeSession.failure_details.code, code);
  }
  for (const fields of [{ calling_mode: 'mobile' }, { calling_mode: 'browser_webrtc', call_direction: 'inbound' }]) {
    const { diagnosisReads } = await endedStatus('agent_unavailable', { HangupCauseCode: 2020 }, false, false, fields);
    assert.equal(diagnosisReads, 0);
  }
});

test('ended setup status exposes fixed provider diagnosis without URLs, tokens or raw payload', async () => {
  for (const [payload, expected] of [
    [{ DialBLegHangupCause: 'PLIVO_UNKNOWN_CALLER_ID' }, 'PLIVO_UNKNOWN_CALLER_ID'],
    [{ HangupCauseCode: '7011', secret: 'test-token', URL: 'https://private.test/webhook' }, 'WEBHOOK_UNAVAILABLE'],
    [{ HangupCauseCode: '8011' }, 'INVALID_ANSWER_XML'],
    [{ HangupCause: 'Insufficient credits' }, 'CALLING_BALANCE'],
    [{ HangupCause: 'Payment required (402)' }, 'PAYMENT_REQUIRED'],
    [{ HangupCause: 'Insufficient bandwidth' }, 'CALL_SETUP_ERROR']
  ]) {
    const { result, diagnosisReads } = await endedStatus('setup_error', payload);
    assert.equal(result.activeSession.failure_details.code, expected);
    assert.equal(result.isEnded, true); assert.equal(diagnosisReads, 1);
    assert.ok(!JSON.stringify(result).includes('test-token') && !JSON.stringify(result).includes('private.test'));
  }
});

test('diagnostic read failure retains the normal session response; normal answered hangups perform no extra query', async () => {
  const failed = await endedStatus('setup_error', {}, true);
  assert.equal(failed.result.activeSession.failure_details.code, 'CALL_SETUP_ERROR');
  const ended = await endedStatus('customer_hangup', {}, false, true);
  assert.equal(ended.diagnosisReads, 0); assert.equal(ended.result.activeSession.failure_details, undefined);
});

test('provider codes distinguish busy, invalid, unavailable and timeout', () => {
  assert.equal(categorizeHangupCause('', 'Busy Line', 'Carrier', 30, false, 3010), 'busy');
  assert.equal(categorizeHangupCause('', 'User Busy', 'Carrier', 5, false, 17), 'busy');
  assert.equal(categorizeHangupCause('', 'Call Rejected', 'Carrier', 2, false, 21), 'rejected');
  assert.equal(categorizeHangupCause('', 'Subscriber Absent', 'Carrier', 0, false, 20), 'unreachable');
  assert.equal(categorizeHangupCause('', 'Unallocated Number', 'Carrier', 0, false, 3050), 'invalid_number');
  assert.equal(categorizeHangupCause('', 'Destination Out of Service', 'Carrier', 2, false, 2010), 'unreachable');
  assert.equal(categorizeHangupCause('', 'Ring Timeout', 'Carrier', 35, false, 6010), 'no_answer');
  assert.equal(categorizeHangupCause('', 'Routing Error', 'Error', 0, false, 5020), 'network_error');
  assert.equal(categorizeHangupCause('timeout', '', '', 35), 'no_answer');
  assert.equal(categorizeHangupCause('busy', 'USER_BUSY', 'Carrier', 12), 'busy');
  assert.equal(categorizeHangupCause('completed', 'Normal Clearing', 'Carrier', 0, false, 16, 'false'), 'unreachable');
});

test('outbound Dial passes real carrier audio and reports final status', () => {
  const xml = buildOutboundDialXml({
    roomName: 'room_123_abc',
    customerNumber: '9876543210',
    callerId: '+918035340622',
    baseUrl: 'https://crm.example.com'
  });
  assert.match(xml, /<Dial [^>]*dialMusic="real"/);
  assert.match(xml, /callbackUrl="https:\/\/crm\.example\.com\/api\/plivo\/dial-callback\?room=room_123_abc"/);
  assert.match(xml, /action="https:\/\/crm\.example\.com\/api\/plivo\/dial-action\?room=room_123_abc"/);
  assert.match(xml, /<Number>\+919876543210<\/Number>/);
  assert.match(xml, /startOnDialAnswer="true"/);
  assert.throws(() => buildOutboundDialXml({ roomName: 'bad', customerNumber: '9876543210', callerId: '+918035340622', baseUrl: 'https://crm.example.com' }));
});

test('outbound auto-answer requires the active room and provider call marker', () => {
  const room = 'room_123_abc';
  const pending = { roomName: room, startedAt: 1000 };
  const marker = outboundRoomToken(room);
  assert.equal(shouldAutoAnswerOutbound(pending, room, { 'X-PH-CrmRoom': marker }, '', 2000), true);
  assert.equal(shouldAutoAnswerOutbound(pending, room, {}, `CRM${marker}`, 2000), true);
  assert.equal(shouldAutoAnswerOutbound(pending, room, {}, '', 2000), false);
  assert.equal(shouldAutoAnswerOutbound(pending, 'room_other', { 'X-PH-CrmRoom': marker }, '', 2000), false);
  assert.equal(shouldAutoAnswerOutbound(pending, room, { 'X-PH-CrmRoom': marker }, '', 22000), false);
});

test('ambiguous and app-cancelled calls do not claim the phone was switched off', () => {
  assert.equal(categorizeHangupCause('', 'Cancelled', 'API Request', 10, false, 1000), 'call_cancelled');
  assert.equal(categorizeHangupCause('completed', 'Normal Clearing', 'Carrier', 10), 'failed');
  assert.equal(categorizeHangupCause('completed', 'Normal Clearing', 'Carrier', 29), 'failed');
});

test('a failed Dial with an unknown caller ID is a setup error, not a switched-off customer', () => {
  // Exact action payload: no B-leg UUID or numeric code was created.
  assert.equal(categorizeHangupCause('failed', 'PLIVO_UNKNOWN_CALLER_ID', 'plivo_dial', 0, false, null, 'false'), 'setup_error');
  assert.equal(categorizeHangupCause('failed', 'Unknown Caller ID', 'Plivo', 0, false, 3030, false), 'setup_error');
  assert.equal(categorizeHangupCause('failed', 'unknown-caller-id', 'Plivo', 0, false, null, '0'), 'setup_error');
});

test('known provider setup codes retain their meaning even when the destination never rang', () => {
  for (const code of [2030, 2040, 2050, 2060, 2070, 3030, 3040, 3130, 3140, 5010, 7011, 8011]) {
    assert.equal(categorizeHangupCause('failed', '', 'Plivo', 0, false, code, 'false'), 'setup_error', String(code));
  }
  assert.equal(categorizeHangupCause('failed', 'USER_BUSY', 'Carrier', 0, false, 3010, 'false'), 'busy');
  assert.equal(categorizeHangupCause('failed', 'Call Rejected', 'Carrier', 0, false, 3020, 'false'), 'rejected');
  assert.equal(categorizeHangupCause('failed', 'Subscriber Absent', 'Carrier', 0, false, 2010, 'false'), 'unreachable');
});

test('outbound customer number accepts Indian mobile and landline formats', () => {
  assert.equal(normalizeIndianPhoneNumber('98765 43210'), '+919876543210');
  assert.equal(normalizeIndianPhoneNumber('09876543210'), '+919876543210');
  assert.equal(normalizeIndianPhoneNumber('+91-98765-43210'), '+919876543210');
  assert.equal(normalizeIndianPhoneNumber('3312345678'), '+913312345678');
  for (const input of ['1234567890', '+91987654321099', '99999', '++919876543210', 'foo9876543210']) {
    assert.equal(normalizeIndianPhoneNumber(input), null, input);
  }
});
