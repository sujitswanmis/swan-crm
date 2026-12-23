import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import React from 'react';
import { createIncomingCallGuard, incomingCallUuid } from '../src/lib/softphoneIncomingCall.js';
import { createSoftphoneConnectionRecovery } from '../src/lib/softphoneConnectionRecovery.js';
import { normalizeIndianPhoneNumber } from '../src/app/api/plivo/phone-number.js';

const require = createRequire(import.meta.url);
const swc = require('next/dist/build/swc');
await swc.loadBindings();
const widgetCode = swc.transformSync(fs.readFileSync(new URL('../src/components/CallCenter/GlobalSoftphoneWidget.jsx', import.meta.url), 'utf8') +
  '\nexport { protectPlivoLogs, protectSpeakerOutput };', {
  filename: 'GlobalSoftphoneWidget.jsx',
  jsc: { parser: { syntax: 'ecmascript', jsx: true }, target: 'es2022', transform: { react: { runtime: 'classic' } } },
  module: { type: 'commonjs' }
}).code;
const flush = () => new Promise(resolve => setImmediate(resolve));
const slots = { minimized: 0, activeCall: 5, optimisticCall: 6, duration: 9, session: 10, agent: 13 };
const agent = { id: 'agent-a', user_id: 'user-a', plivo_endpoint_key: '174793004058391' };
const connectedSession = overrides => ({ id: 'session-a', room_name: 'room-a', status: 'connected',
  customer_answer_time: '2026-11-07T11:59:45+05:30', ...overrides });
const flatten = node => !node || typeof node !== 'object' ? [] :
  [node, ...React.Children.toArray(node.props?.children).flatMap(flatten)];
const textOf = node => typeof node === 'string' ? node : React.Children.toArray(node?.props?.children).map(textOf).join(' ');

function fixture({ effects = [], session = null, activeCall = null, optimisticCall = null,
  duration = 0, savedPosition = null, storageFailure = false, assignedAgent = agent,
  component = 'widget', launcherPlacement = 'floating', bus = null, initialState = {}, fetcher = null,
  device = { platform: 'Win32', userAgent: 'Windows' }, viewportWidth = 1200 } = {}) {
  let now = Date.parse('2026-11-07T12:00:00+05:30'), nextTask = 0;
  const tasks = new Map(), requests = [], errors = [], refs = [], callbacks = [], registeredEffects = [];
  const state = component === 'header' ? { ...initialState }
    : { 0: false, 1: true, 3: 'online', 5: activeCall, 6: optimisticCall, 9: duration, 10: session, 13: assignedAgent, ...initialState };
  const listeners = bus?.listeners || new Map(), events = bus?.events || [];
  const props = { userId: 'user-a', launcherPlacement };
  const storage = new Map(savedPosition === null ? [] : [['softphone_position', savedPosition]]);
  const localStorage = {
    getItem(key) { if (storageFailure) throw new Error('Storage unavailable'); return storage.get(key) ?? null; },
    setItem(key, value) { if (storageFailure) throw new Error('Storage unavailable'); storage.set(key, value); }
  };
  const schedule = (kind, fn, delay) => {
    const id = ++nextTask;
    tasks.set(id, { kind, fn, delay, at: now + delay });
    return id;
  };
  const cancel = id => tasks.delete(id);
  const window = { innerWidth: viewportWidth, innerHeight: 900, localStorage, navigator: device,
    requestAnimationFrame: fn => schedule('frame', fn, 16), cancelAnimationFrame: cancel,
    addEventListener(name, fn) { if (!listeners.has(name)) listeners.set(name, new Set()); listeners.get(name).add(fn); },
    removeEventListener(name, fn) { listeners.get(name)?.delete(fn); },
    dispatchEvent(event) { events.push(event); for (const fn of [...(listeners.get(event.type) || [])]) fn(event); return true; } };
  class CustomEvent {
    constructor(type, options = {}) { this.type = type; this.detail = options.detail; }
  }
  class ClockDate extends Date {
    constructor(...args) { super(...(args.length ? args : [now])); }
    static now() { return now; }
  }
  let stateAt = 0, refAt = 0, callbackAt = 0, effectAt = 0;
  const hooks = { ...React,
    useState(initial) {
      const at = stateAt++;
      if (!(at in state)) state[at] = typeof initial === 'function' ? initial() : initial;
      return [state[at], value => { state[at] = typeof value === 'function' ? value(state[at]) : value; }];
    },
    useRef(initial) { return refs[refAt++] ||= { current: initial }; },
    useCallback(fn, deps) {
      const at = callbackAt++, previous = callbacks[at];
      if (!previous || deps.some((value, i) => !Object.is(value, previous.deps[i]))) callbacks[at] = { fn, deps };
      return callbacks[at].fn;
    },
    useEffect(fn, deps) {
      const at = effectAt++, previous = registeredEffects[at];
      const changed = !previous || !deps || deps.some((value, i) => !Object.is(value, previous.deps[i]));
      registeredEffects[at] = { fn, deps, changed, cleanup: previous?.cleanup };
    }
  };
  const Draggable = () => null, ActiveCallPanel = () => null;
  let sessionListener;
  const channel = {
    on(_event, _filter, listener) { sessionListener = listener; return channel; },
    subscribe() { return channel; }
  };
  const supabase = { channel: () => channel, removeChannel() { sessionListener = undefined; } };
  const dependencies = {
    react: hooks, 'lucide-react': require('lucide-react'), 'react-draggable': Draggable,
    './ActiveCallPanel': ActiveCallPanel,
    './Softphone.module.css': { __esModule: true, default: new Proxy({}, { get: (_, key) => key }) },
    './useSoftphoneContacts': { useSoftphoneContacts: () => () => ({ name: 'Test contact' }) },
    './useIncomingRingtone': { useIncomingRingtone: () => ({ enabled: true }) },
    '@/utils/supabase/client': { createClient: () => supabase },
    '@/app/actions/team': { getRecentCalls: async () => ({ data: [] }) },
    '@/app/api/plivo/phone-number': { normalizeIndianPhoneNumber },
    '@/app/api/plivo/outbound-intent': { incomingMatchesOutboundRoom: () => false, shouldAutoAnswerOutbound: () => false },
    '@/lib/softphoneIncomingCall': { createIncomingCallGuard, incomingCallUuid },
    '@/lib/softphoneConnectionRecovery': {}
  };
  const loaded = { exports: {} };
  vm.runInNewContext(widgetCode, {
    module: loaded, exports: loaded.exports, window, document: { querySelectorAll: () => window.speakers || [] }, localStorage, Date: ClockDate, CustomEvent,
    alert: message => errors.push(message),
    setTimeout: (fn, delay) => schedule('timeout', fn, delay), clearTimeout: cancel,
    setInterval: (fn, delay) => schedule('interval', fn, delay), clearInterval: cancel,
    fetch: async (url, init) => {
      if (fetcher) { requests.push({ url, init, at: now }); return fetcher(url, init); }
      assert.ok(url.startsWith('/api/plivo/session-status?'), 'The fixture must never call a live service');
      requests.push({ url, init, at: now });
      const result = { activeSession: state[slots.session] || null };
      return { ok: true, headers: { get: () => 'application/json' }, json: async () => result };
    },
    console: { log() {}, warn() {}, error: (...args) => errors.push(args) },
    require(name) { assert.ok(name in dependencies, `Unexpected dependency: ${name}`); return dependencies[name]; }
  });
  const effectPatterns = {
    position: /window\.requestAnimationFrame/,
    polling: /const initialRefresh/,
    realtime: /agent_call_sessions_/,
    duration: /let timerInterval/,
    ringing: /if \(hasActiveSession/,
    launcher: /LAUNCHER_(?:STATE|REQUEST|RETRY)_EVENT/,
    visibility: /window.addEventListener\(['"]open-softphone/,
    chooser: /handleMakeCallEvent|if \(!directCallChoice\)|if \(!directChoiceNumber\)|dialScopeRef.current =/
  };
  // The SDK lifecycle is exercised separately. Its nested callbacks also
  // assign refs, but must not be mistaken for the small ref-sync effects.
  const selected = fn => !/const initPlivo/.test(String(fn)) &&
    (/(?:activeSession|optimisticCall|agentData)Ref\.current =/.test(String(fn)) ||
      /handleStartCallRef.current =/.test(String(fn)) || effects.some(name => effectPatterns[name].test(String(fn))));
  let tree = [];
  const h = { state, requests, errors, tasks, storage, props, refs, window, helpers: loaded.exports, bus: { listeners, events },
    emit(type, detail) { window.dispatchEvent(new CustomEvent(type, { detail })); },
    directCall(number, options) { window.__crm_direct_call(number, options); },
    sessionUpdate(payload) { sessionListener(payload); },
    render() {
      stateAt = refAt = callbackAt = effectAt = 0;
      tree = flatten(component === 'header' ? loaded.exports.SoftphoneHeaderLauncher(props) : loaded.exports.default(props));
      for (const effect of registeredEffects) {
        if (!effect.changed || !selected(effect.fn)) continue;
        effect.cleanup?.(); effect.cleanup = effect.fn(); effect.changed = false;
      }
      return tree;
    },
    advance(ms) {
      const until = now + ms;
      while (true) {
        const due = [...tasks.entries()].filter(([, task]) => task.at <= until).sort((a, b) => a[1].at - b[1].at || a[0] - b[0])[0];
        if (!due) break;
        const [id, task] = due;
        now = task.at;
        if (task.kind === 'interval') task.at += task.delay;
        else tasks.delete(id);
        task.fn();
      }
      now = until;
    },
    pending(kind) { return [...tasks.values()].filter(task => task.kind === kind); },
    position() { return tree.find(node => node.type === Draggable).props.position; },
    durationLabel() { return tree.find(node => node.type === ActiveCallPanel)?.props.durationLabel; },
    button(title) { return tree.find(node => node.type === 'button' && node.props.title === title); },
    shell() { return tree.find(node => node.props?.className === 'shell'); },
    launcher() { return tree.find(node => node.type === 'button' && /CRM Softphone/.test(node.props['aria-label'] || '')); },
    unmount() { for (const effect of registeredEffects) effect.cleanup?.(); }
  };
  h.render();
  if (component === 'widget') refs[2].current = { readyForCall: () => true, cancelWait() {} };
  return h;
}

test('Plivo log guard bounds valid JSON, handles corrupt and full storage and leaves other keys alone', () => {
  const h = fixture();
  class Storage {
    data = new Map();
    setItem(k, v) { if (this.full) throw new DOMException('Full', 'QuotaExceededError'); this.data.set(k, v); }
    getItem(k) { return this.data.get(k) ?? null; }
    removeItem(k) { this.data.delete(k); }
  }
  const storage = new Storage(), other = new Storage(), original = Storage.prototype.setItem;
  const key = 'PlivoLogStorage';
  storage.setItem(key, 'malformed'); storage.setItem('session', 'keep');
  h.window.localStorage = storage;
  const release = h.helpers.protectPlivoLogs(), releaseSecond = h.helpers.protectPlivoLogs();
  assert.equal(storage.getItem(key), null);
  storage.setItem(key, JSON.stringify('\n'.repeat(90000) + 'newest'));
  assert.ok(storage.getItem(key).length <= 65536);
  assert.ok(JSON.parse(storage.getItem(key)).endsWith('newest'));
  release();
  storage.full = other.full = true;
  assert.doesNotThrow(() => storage.setItem(key, '"test"'));
  assert.equal(storage.getItem('session'), 'keep');
  assert.throws(() => storage.setItem('session', 'replace'), /Full/);
  assert.throws(() => other.setItem(key, '"test"'), /Full/);
  releaseSecond();
  assert.equal(Storage.prototype.setItem, original);
});

test('missing speaker falls back to system output, valid device works and cleanup restores SDK methods', async () => {
  const h = fixture(), selected = [], sinks = [], messages = [];
  let changed, available = true;
  h.window.navigator.mediaDevices = {
    enumerateDevices: async () => available ? [{ kind: 'audiooutput', deviceId: 'usb' }] : [],
    addEventListener(name, fn) { if (name === 'devicechange') changed = fn; },
    removeEventListener(name, fn) { if (fn === changed) changed = null; },
  };
  h.window.speakers = [{ sinkId: 'usb', async setSinkId(id) { this.sinkId = id; sinks.push(id); } }];
  const speakers = { set(id) { selected.push(id); return true; } };
  const client = { audio: { speakerDevices: speakers } };
  const release = h.helpers.protectSpeakerOutput(client, msg => messages.push(msg));
  await flush();
  client.audio.speakerDevices.set('usb');
  available = false; await changed();
  for (const id of ['usb', ' ', 'default']) client.audio.speakerDevices.set(id);
  assert.deepEqual(selected, ['usb']);
  assert.deepEqual(sinks, ['']);
  assert.equal(messages.length, 1);
  release();
  assert.equal(changed, null);
  assert.equal(client.audio.speakerDevices, speakers);
});

const reply = (status, data) => ({ ok: status === 200, status, headers: { get: () => 'application/json' }, json: async () => data });
const unregistered = () => reply(409, { code: 'ENDPOINT_NOT_REGISTERED', dialStarted: false });

test('only a definite pre-dial rejection is retried once, using the original room and number', async () => {
  let resume, attempts = 0, dials = 0;
  const h = fixture({ effects: ['chooser'], fetcher: async () => {
    if (!attempts++) return unregistered();
    dials++;
    return reply(200, { session: connectedSession() });
  } });
  h.refs[2].current = { readyForCall: () => true, recoverRegistration(force) {
    assert.equal(force, true); return new Promise(resolve => { resume = resolve; });
  } };
  h.directCall('9876543210', { source: 'lead-data' }); await flush();
  h.directCall('9123456789', { source: 'lead-data' });
  assert.equal(attempts, 1); assert.equal(dials, 0);
  resume(true); await flush();
  assert.equal(dials, 1);
  assert.equal(h.requests[0].init.body, h.requests[1].init.body);
  h.unmount();
});

test('ambiguous responses, provider failures and dropped requests are never replayed', async () => {
  for (const fetcher of [async () => reply(409, { code: 'ENDPOINT_NOT_REGISTERED' }),
    async () => reply(502, { error: 'failed' }), async () => { throw new Error('dropped'); }]) {
    const h = fixture({ effects: ['chooser'], fetcher });
    h.directCall('9876543210', { source: 'lead-data' }); await flush();
    assert.equal(h.requests.length, 1);
    assert.equal(h.state[slots.optimisticCall], null);
    h.unmount();
  }
});

test('a stale SDK recovers once and a second server rejection leaves the widget disconnected', async () => {
  const h = fixture({ effects: ['chooser'], fetcher: async () => unregistered() });
  let registered = true, logouts = 0, signins = 0, retry;
  const recovery = createSoftphoneConnectionRecovery({
    client: { isConnected: () => registered, isRegistered: () => registered,
      logout() { logouts++; registered = false; recovery.loggedOut(); } },
    onState: state => { h.state[3] = state.status; },
    authenticate: async () => { signins++; registered = true; recovery.registered(); return { accepted: true }; },
    schedule(fn, ms) { if (ms === 2000) retry = fn; return ms; }, cancel() {}
  });
  h.refs[2].current = recovery;
  recovery.registered();
  h.directCall('9876543210', { source: 'lead-data' }); await flush();
  assert.equal(h.state[3], 'connecting');
  assert.equal(logouts, 1);
  retry(); await flush();
  assert.equal(signins, 1);
  assert.equal(h.requests.length, 2);
  assert.equal(h.state[3], 'error');
  assert.equal(recovery.readyForCall(), false);
  assert.equal(h.state[slots.optimisticCall], null);
  recovery.destroy(); h.unmount();
});

test('a changed branch or expired click cannot start a delayed browser call', async () => {
  for (const reason of ['branch', 'expired']) {
    const h = fixture({ effects: ['chooser'], fetcher: async () => unregistered() });
    let resume;
    h.refs[2].current = { readyForCall: () => true, recoverRegistration: () => new Promise(resolve => { resume = resolve; }) };
    h.directCall('9876543210', { source: 'lead-data' }); await flush();
    if (reason === 'branch') { h.props.adminCompanyFilter = 'Another branch'; h.render(); }
    else h.advance(18000);
    resume(true); await flush();
    assert.equal(h.requests.length, 1);
    assert.equal(h.state[slots.optimisticCall], null);
    h.unmount();
  }
});

test('direct call opens a scoped chooser, cancellation places no call, and confirmation sends exactly one selected method', async () => {
  let finish;
  const h = fixture({ effects: ['chooser'], initialState: { 16: '9988776655' }, fetcher: (url, init) => {
    assert.equal(url, '/api/plivo/start-call');
    assert.equal(JSON.parse(init.body).callingMode, 'mobile');
    assert.equal(JSON.parse(init.body).customerNumber, '+919876543210');
    assert.equal(JSON.parse(init.body).agentMobile, '9988776655');
    return new Promise(resolve => { finish = () => resolve({ ok: true, headers: { get: () => 'application/json' }, json: async () => ({ session: connectedSession() }) }); });
  } });
  const button = name => h.render().find(node => node.type === 'button' && textOf(node).trim() === name);
  h.emit('crm:make-call', { number: '9876543210', startImmediately: true }); h.render();
  assert.ok(h.render().some(node => node.props?.role === 'dialog'));
  assert.equal(h.requests.length, 0);
  button('Cancel').props.onClick(); assert.equal(h.requests.length, 0);
  assert.ok(!h.render().some(node => node.props?.role === 'dialog'));
  h.emit('crm:make-call', { number: '9876543210' }); h.render();
  button('Via Mobile').props.onClick(); h.render();
  const form = h.render().find(node => node.type === 'form' && textOf(node).includes('Start call'));
  const attempt = form.props.onSubmit({ preventDefault() {} });
  form.props.onSubmit({ preventDefault() {} });
  assert.equal(h.requests.length, 1);
  finish(); await attempt; await flush(); h.render();
  assert.equal(h.state[slots.session].room_name, 'room-a');
  assert.equal(h.storage.get('softphone_call_method::user-a'), 'mobile');
  h.unmount();
});

test('Lead Data on a PC dials once with the current method, even in a narrow window', async () => {
  for (const method of ['browser_webrtc', 'mobile']) {
    const h = fixture({ effects: ['chooser'], viewportWidth: 600, initialState: { 15: method, 16: '9988776655' },
      fetcher: async () => ({ ok: true, headers: { get: () => 'application/json' },
        json: async () => ({ session: connectedSession() }) }) });
    h.directCall('+91 98765 43210', { source: 'lead-data' });
    h.directCall('9123456789', { source: 'lead-data' });
    assert.equal(h.requests.length, 1, method);
    assert.equal(h.requests[0].url, '/api/plivo/start-call');
    const body = JSON.parse(h.requests[0].init.body);
    assert.equal(body.customerNumber, '+919876543210');
    assert.equal(body.callingMode, method);
    assert.equal(body.agentMobile, method === 'mobile' ? '9988776655' : undefined);
    assert.ok(!h.render().some(node => node.props?.['aria-labelledby'] === 'crm-direct-call-title'));
    await flush();
    h.unmount();
  }
});

test('Lead Data on mobile and other callers on PC still show the calling-method chooser', () => {
  const cases = [
    { device: { userAgent: 'Android' }, options: { source: 'lead-data' } },
    { device: { userAgentData: { platform: 'Android', mobile: false } }, options: { source: 'lead-data' } },
    { device: { userAgent: 'iPhone' }, options: { source: 'lead-data' } },
    { device: { userAgent: 'Macintosh', platform: 'MacIntel', maxTouchPoints: 5 }, options: { source: 'lead-data' } },
    { device: { platform: 'Win32' } },
  ];
  for (const { device, options } of cases) {
    const h = fixture({ effects: ['chooser'], device });
    h.directCall('9876543210', options);
    assert.ok(h.render().some(node => node.props?.['aria-labelledby'] === 'crm-direct-call-title'));
    assert.equal(h.requests.length, 0);
    h.unmount();
  }
});

test('Lead Data on PC honors the existing call readiness and busy checks', () => {
  for (const options of [
    { initialState: { 3: 'offline' } },
    { initialState: { 15: 'mobile', 16: '' } },
    { initialState: { 7: { callUUID: 'incoming', from: '+919123456789' } } },
    { session: connectedSession() },
  ]) {
    const h = fixture({ effects: ['chooser'], ...options });
    h.directCall('9876543210', { source: 'lead-data' });
    assert.equal(h.requests.length, 0);
    assert.ok(!h.render().some(node => node.props?.['aria-labelledby'] === 'crm-direct-call-title'));
    h.unmount();
  }
});

test('incoming invite, user changes and active calls invalidate a queued direct choice without auto-dialing', () => {
  for (const change of ['incoming', 'user', 'session']) {
    const h = fixture({ effects: ['chooser'] });
    h.emit('crm:make-call', { phoneNumber: '9876543210' });
    const form = h.render().find(node => node.type === 'form' && textOf(node).includes('Start call'));
    if (change === 'incoming') h.state[7] = { callUUID: 'invite-new', from: '+919123456789' };
    if (change === 'user') h.props.userId = 'user-b';
    if (change === 'session') h.state[slots.session] = connectedSession();
    h.render(); h.advance(0); h.render();
    form.props.onSubmit({ preventDefault() {} });
    assert.equal(h.requests.length, 0, change);
    assert.ok(!h.render().some(node => node.props?.role === 'dialog'), change);
    h.unmount();
  }
});

test('the direct chooser requires browser readiness or a valid mobile landing number and Escape cancels', () => {
  const h = fixture({ effects: ['chooser'], initialState: { 3: 'offline', 16: '' } });
  h.emit('crm:make-call', '9876543210');
  const button = name => h.render().find(node => node.type === 'button' && textOf(node).trim() === name);
  assert.equal(button('Start call').props.disabled, true);
  button('Via Mobile').props.onClick(); assert.equal(button('Start call').props.disabled, true);
  const input = h.render().find(node => node.props?.id === 'crm-direct-agent-mobile');
  input.props.onChange({ target: { value: '9988776655' } });
  assert.equal(button('Start call').props.disabled, false);
  h.render().find(node => node.props?.role === 'dialog').props.onKeyDown({ key: 'Escape', preventDefault() {} });
  assert.equal(h.requests.length, 0);
  h.unmount();
});

test('a saved contact without the one-click flag still uses the masked chooser and room-scoped reference', async () => {
  const contactRef = 'opaque-reference-for-this-saved-contact';
  const h = fixture({ effects: ['chooser'], fetcher: async () => ({
    ok: true, headers: { get: () => 'application/json' }, json: async () => ({ session: connectedSession() }),
  }) });
  const selection = { contactRef, roomName: 'room_saved_contact', display: '••••••3212', name: 'Saved contact', branch: 'All', viewer: 'user-a' };
  h.emit('crm:make-call', { ...selection, viewer: 'user-b' });
  assert.ok(!h.render().some(node => node.props?.role === 'dialog'));
  h.emit('crm:make-call', { ...selection, branch: 'TNT00004-B0001' });
  assert.ok(!h.render().some(node => node.props?.role === 'dialog'));
  h.emit('crm:make-call', selection);
  const dialog = h.render().find(node => node.props?.role === 'dialog');
  assert.match(textOf(dialog), /Saved contact.*••••••3212/);
  assert.equal(h.requests.length, 0);
  const form = h.render().find(node => node.type === 'form' && textOf(node).includes('Start call'));
  form.props.onSubmit({ preventDefault() {} });
  form.props.onSubmit({ preventDefault() {} });
  assert.equal(h.requests.length, 1);
  const body = JSON.parse(h.requests[0].init.body);
  assert.equal(body.contactRef, contactRef);
  assert.equal(body.roomName, 'room_saved_contact');
  assert.equal(body.callingMode, 'browser_webrtc');
  assert.equal(body.customerNumber, undefined);
  await flush();
  h.unmount();
});

const oneClickContact = {
  contactRef: 'opaque-reference-for-this-saved-contact',
  roomName: 'room_saved_contact',
  display: '••••••3212',
  name: 'Saved contact',
  branch: 'All',
  viewer: 'user-a',
  startImmediately: true,
};

test('Contact List starts one call with the current Softphone method and room-scoped reference', async () => {
  for (const method of ['browser_webrtc', 'mobile']) {
    let finish;
    const h = fixture({ effects: ['chooser'], initialState: { 15: method, 16: '9988776655' },
      fetcher: () => new Promise(resolve => { finish = resolve; }) });
    const storageKey = 'softphone_call_method::user-a';
    const priorMethod = method === 'mobile' ? 'browser_webrtc' : 'mobile';
    h.storage.set(storageKey, priorMethod);
    h.emit('crm:make-call', oneClickContact);
    h.emit('crm:make-call', { ...oneClickContact, roomName: 'room_second_click' });
    assert.equal(h.requests.length, 1);
    assert.equal(h.requests[0].url, '/api/plivo/start-call');
    const body = JSON.parse(h.requests[0].init.body);
    assert.equal(body.contactRef, oneClickContact.contactRef);
    assert.equal(body.roomName, oneClickContact.roomName);
    assert.equal(body.callingMode, method);
    assert.equal(body.customerNumber, undefined);
    assert.equal(body.agentMobile, method === 'mobile' ? '9988776655' : undefined);
    assert.equal(h.storage.get(storageKey), priorMethod);
    assert.equal(h.state[slots.optimisticCall].contactDisplay, oneClickContact.display);
    assert.ok(!h.render().some(node => node.props?.role === 'dialog'));
    finish({ ok: true, headers: { get: () => 'application/json' },
      json: async () => ({ session: connectedSession({ room_name: oneClickContact.roomName }) }) });
    await flush();
    h.render();
    h.emit('crm:make-call', oneClickContact);
    assert.equal(h.requests.length, 1, method);
    h.unmount();
  }
});

test('Contact List one-click honors workspace, agent, browser, landing number and active-call checks', () => {
  const cases = [
    { name: 'wrong viewer', event: { viewer: 'user-b' } },
    { name: 'wrong tenant', event: { tenantId: 'tenant-b' } },
    { name: 'wrong branch', event: { branch: 'TNT00004-B0001' } },
    { name: 'browser offline', state: { 3: 'offline' } },
    { name: 'missing landing number', state: { 15: 'mobile', 16: '' } },
    { name: 'incoming invite', state: { 7: { callUUID: 'pending', callerNumber: '+919876543210' } } },
    { name: 'active session', options: { session: connectedSession() } },
    { name: 'missing agent', options: { assignedAgent: null } },
  ];
  for (const { name, state, options, event } of cases) {
    const h = fixture({ effects: ['chooser'], initialState: state, ...options });
    h.emit('crm:make-call', { ...oneClickContact, ...event });
    assert.equal(h.requests.length, 0, name);
    assert.ok(!h.render().some(node => node.props?.['aria-labelledby'] === 'crm-direct-call-title'), name);
    h.unmount();
  }
});

test('restored outbound duration starts from the answer timestamp, ticks every second and stops on unmount', () => {
  const h = fixture({ effects: ['duration'], session: connectedSession() });
  h.advance(0); h.render();
  assert.equal(h.durationLabel(), '00:15');
  assert.deepEqual(h.pending('interval').map(task => task.delay), [1000]);
  h.advance(1000); h.render();
  assert.equal(h.durationLabel(), '00:16');
  h.unmount(); h.advance(5000);
  assert.equal(h.state[slots.duration], 16);
  assert.equal(h.tasks.size, 0);
});

test('an inbound call without a backend timestamp ticks and resets after the call ends', () => {
  const h = fixture({ effects: ['duration'], activeCall: { direction: 'inbound', remote: 'test-caller' } });
  h.advance(3000);
  assert.equal(h.state[slots.duration], 3);
  h.state[slots.activeCall] = null; h.render(); h.advance(0);
  assert.equal(h.state[slots.duration], 0);
  assert.equal(h.tasks.size, 0);
  h.advance(5000);
  assert.equal(h.state[slots.duration], 0);
  h.unmount();
});

test('a session metadata refresh does not restart the duration interval or reset its next tick', () => {
  const h = fixture({ effects: ['duration'], session: connectedSession() });
  h.advance(400);
  const interval = [...h.tasks.keys()];
  h.state[slots.session] = { ...h.state[slots.session], customer_member_id: 'member-b' }; h.render();
  assert.deepEqual([...h.tasks.keys()], interval);
  h.advance(600); h.render();
  assert.equal(h.durationLabel(), '00:16');
  h.unmount();
});

test('a rapid idle-to-connected transition cancels a queued stale duration reset', () => {
  const h = fixture({ effects: ['duration'], duration: 41 });
  h.state[slots.session] = connectedSession(); h.render(); h.advance(0); h.render();
  assert.equal(h.durationLabel(), '00:15');
  assert.equal(h.pending('interval').length, 1);
  h.unmount();
});

test('replaced answer timestamps resynchronize safely and never display a negative duration', () => {
  const h = fixture({ effects: ['duration'], session: connectedSession() });
  h.state[slots.session] = connectedSession({ customer_answer_time: '2026-11-07T12:00:05+05:30' });
  h.render(); h.advance(0); h.render();
  assert.equal(h.durationLabel(), '00:00');
  h.state[slots.session] = connectedSession({ customer_answer_time: '2026-11-07T11:59:30+05:30' });
  h.render(); h.advance(0); h.render();
  assert.equal(h.durationLabel(), '00:30');
  h.unmount();
});

test('unmount before clock initialization cancels the pending synchronization', () => {
  const h = fixture({ effects: ['duration'], session: connectedSession(), duration: 7 });
  h.unmount(); h.advance(1000);
  assert.equal(h.state[slots.duration], 7);
  assert.equal(h.tasks.size, 0);
});

test('session polling retains the 60-second idle and 2-second engaged intervals without duplicates', async () => {
  const h = fixture({ effects: ['polling'] });
  assert.equal(h.requests.length, 0);
  h.advance(0); await flush();
  assert.equal(h.requests.length, 1);
  assert.deepEqual(h.pending('interval').map(task => task.delay), [60000]);
  h.advance(59999); assert.equal(h.requests.length, 1);
  h.advance(1); await flush(); assert.equal(h.requests.length, 2);
  h.state[slots.optimisticCall] = { roomName: 'new-room', startTime: Date.parse('2026-11-07T12:01:00+05:30') };
  h.render(); h.advance(0); await flush();
  assert.equal(h.requests.length, 3);
  assert.match(h.requests[2].url, /room=new-room/);
  assert.deepEqual(h.pending('interval').map(task => task.delay), [2000]);
  h.advance(1999); assert.equal(h.requests.length, 3);
  h.advance(1); await flush(); assert.equal(h.requests.length, 4);
  assert.ok(h.state[slots.optimisticCall], 'A fresh optimistic call must survive an empty server response');
  h.state[slots.optimisticCall] = null; h.render(); h.advance(0); await flush();
  assert.deepEqual(h.pending('interval').map(task => task.delay), [60000]);
  h.unmount(); const count = h.requests.length;
  h.advance(60000); await flush();
  assert.equal(h.requests.length, count);
  assert.equal(h.tasks.size, 0);
});

test('session status changes refresh immediately while metadata updates do not create more requests', async () => {
  const h = fixture({ effects: ['polling'], session: connectedSession({ status: 'ringing', customer_answer_time: null }) });
  h.advance(0); await flush(); h.render();
  assert.equal(h.requests.length, 1);
  h.state[slots.session] = connectedSession(); h.render(); h.advance(0); await flush();
  assert.equal(h.requests.length, 2);
  h.state[slots.session] = { ...h.state[slots.session], customer_member_id: 'updated-member' };
  h.render(); h.advance(0); await flush();
  assert.equal(h.requests.length, 2);
  assert.equal(h.pending('interval').length, 1);
  h.unmount();
});

test('a new optimistic room refreshes immediately even when the poller is already engaged', async () => {
  const h = fixture({ effects: ['polling'], optimisticCall: {
    roomName: 'first-room', startTime: Date.parse('2026-11-07T12:00:00+05:30')
  } });
  h.advance(0); await flush();
  h.state[slots.optimisticCall] = { ...h.state[slots.optimisticCall], roomName: 'replacement-room' };
  h.render(); h.advance(0); await flush();
  assert.equal(h.requests.length, 2);
  assert.match(h.requests[1].url, /room=replacement-room/);
  assert.equal(h.pending('interval').length, 1);
  h.unmount();
});

test('late realtime events from the previous call leave the next Lead Data call active', async () => {
  const previous = connectedSession({ created_at: '2026-11-07T11:59:30+05:30' });
  const ended = { ...previous, status: 'ended', hangup_cause: 'agent_hangup' };
  let finishStart;
  const h = fixture({ effects: ['chooser', 'realtime'], session: previous, fetcher: (url, init) => {
    assert.equal(url, '/api/plivo/start-call');
    const { roomName } = JSON.parse(init.body);
    return new Promise(resolve => {
      finishStart = () => resolve({ ok: true, headers: { get: () => 'application/json' },
        json: async () => ({ session: { id: 'session-b', room_name: roomName, status: 'initiated' } }) });
    });
  } });
  h.render().find(node => typeof node.props?.onCallEnded === 'function').props.onCallEnded(ended);
  h.render();
  h.directCall('9876543210', { source: 'lead-data' });
  const pendingRoom = h.state[slots.optimisticCall].roomName;
  h.sessionUpdate({ eventType: 'UPDATE', new: ended });
  assert.equal(h.state[slots.optimisticCall]?.roomName, pendingRoom);

  finishStart();
  await flush();
  h.render();
  h.sessionUpdate({ eventType: 'UPDATE', new: ended });
  h.sessionUpdate({ eventType: 'UPDATE', new: previous });
  h.sessionUpdate({ eventType: 'DELETE', old: { id: previous.id } });
  assert.equal(h.state[slots.session]?.room_name, pendingRoom);
  assert.equal(h.requests.length, 1);

  h.sessionUpdate({ eventType: 'UPDATE', new: { ...h.state[slots.session], status: 'ended', hangup_cause: 'agent_hangup' } });
  assert.equal(h.state[slots.session], null, 'A terminal update can still end the matching call');
  h.unmount();
});

test('a delayed status response from a previous call cannot replace or end the new room', async () => {
  for (const status of ['ended', 'connected', null]) {
    const previous = connectedSession();
    const current = connectedSession({ id: 'session-b', room_name: 'room-b', status: 'initiated', customer_answer_time: null });
    let finishPreviousPoll;
    const h = fixture({ effects: ['polling'], session: previous, fetcher: (url) => {
      const createResponse = (session, isEnded) => ({ ok: true, headers: { get: () => 'application/json' },
        json: async () => ({ activeSession: session, isEnded }) });
      if (url.endsWith('room=room-a')) {
        return new Promise(resolve => {
          finishPreviousPoll = () => resolve(createResponse(status && { ...previous, status }, status === 'ended'));
        });
      }
      assert.match(url, /room=room-b$/);
      return createResponse({ ...current, status: 'ended', hangup_cause: 'agent_hangup' }, true);
    } });
    h.advance(0);
    h.state[slots.session] = current;
    h.render();
    finishPreviousPoll();
    await flush();
    assert.equal(h.state[slots.session]?.room_name, current.room_name);

    h.advance(0);
    await flush();
    assert.equal(h.state[slots.session], null, 'The current room still processes its own status');
    h.unmount();
  }
});

test('unmount and agent replacement cancel queued initial session requests', async () => {
  const unmounted = fixture({ effects: ['polling'] });
  unmounted.unmount(); unmounted.advance(0); await flush();
  assert.equal(unmounted.requests.length, 0);
  assert.equal(unmounted.tasks.size, 0);
  const replaced = fixture({ effects: ['polling'] });
  replaced.state[slots.agent] = { ...agent, id: 'agent-b' }; replaced.render(); replaced.advance(0); await flush();
  assert.equal(replaced.requests.length, 1);
  assert.match(replaced.requests[0].url, /agent_id=agent-b/);
  replaced.unmount();
  const noAgent = fixture({ effects: ['polling'], assignedAgent: null });
  noAgent.advance(60000); await flush();
  assert.equal(noAgent.requests.length, 0);
  assert.equal(noAgent.tasks.size, 0);
  noAgent.unmount();
});

test('saved widget position stays within the existing expanded and minimized bounds', () => {
  const h = fixture({ effects: ['position'], savedPosition: JSON.stringify({ x: -9000, y: -9000 }) });
  h.advance(16); h.render();
  assert.equal(h.position().x, -792); assert.equal(h.position().y, -352);
  h.button('Minimize').props.onClick(); h.render(); h.advance(16); h.render();
  assert.equal(h.position().x, -892); assert.equal(h.position().y, -822);
  h.button('Expand').props.onClick(); h.render(); h.advance(16); h.render();
  assert.equal(h.position().x, -792); assert.equal(h.position().y, -352);
  h.unmount();
});

test('rapid minimize/expand and unmount cancel stale layout callbacks', () => {
  const h = fixture({ effects: ['position'], savedPosition: JSON.stringify({ x: -9000, y: -9000 }) });
  h.button('Minimize').props.onClick(); h.render();
  h.button('Expand').props.onClick(); h.render();
  assert.equal(h.pending('frame').length, 1);
  h.advance(16); h.render();
  assert.equal(h.position().x, -792); assert.equal(h.position().y, -352);
  h.button('Minimize').props.onClick(); h.render(); h.unmount();
  h.advance(16);
  assert.equal(h.tasks.size, 0);
});

test('invalid or unavailable saved position storage degrades without throwing', () => {
  for (const options of [{ savedPosition: '{invalid' }, { savedPosition: '{"x":"invalid","y":2}' }, { storageFailure: true }]) {
    const h = fixture({ effects: ['position'], ...options });
    assert.doesNotThrow(() => { h.advance(16); h.render(); });
    assert.equal(h.position().x, 0); assert.equal(h.position().y, 0);
    h.unmount();
  }
});

test('the header opens a closed widget without a floating launcher or losing the current call', async () => {
  const session = connectedSession();
  const widget = fixture({ effects: ['launcher', 'visibility', 'duration', 'polling'],
    launcherPlacement: 'header', session });
  const client = { identity: 'existing-sdk-instance' };
  widget.refs[1].current = client;
  widget.advance(0); await flush(); widget.render();
  const header = fixture({ component: 'header', effects: ['launcher'], bus: widget.bus });
  header.render();
  assert.equal(widget.shell().props.style.display, 'none');
  assert.equal(widget.launcher(), undefined, 'The closed panel must not create a bottom overlay');
  assert.equal(header.launcher().props.disabled, false);
  assert.equal(header.render().find(node => node.props?.className === 'statusDot').props['data-state'], 'online');
  header.launcher().props.onClick(); widget.render(); header.render();
  assert.equal(widget.shell().props.style.display, undefined);
  assert.equal(header.launcher().props['aria-expanded'], true);
  widget.button('Hide Softphone').props.onClick(); widget.render(); header.render();
  assert.equal(widget.shell().props.style.display, 'none');
  assert.equal(header.launcher().props['aria-expanded'], false);
  assert.equal(widget.state[slots.session], session);
  assert.equal(widget.refs[1].current, client);
  assert.equal(widget.durationLabel(), '00:15', 'Call controls stay mounted while closed');
  assert.equal(widget.pending('interval').length, 2, 'Duration and engaged polling keep their original intervals');
  widget.unmount(); header.unmount();
});

test('header remount and page rerenders recover the current status without resetting the widget', () => {
  const widget = fixture({ effects: ['launcher', 'visibility'], launcherPlacement: 'header' });
  const firstHeader = fixture({ component: 'header', effects: ['launcher'], bus: widget.bus });
  firstHeader.render(); firstHeader.launcher().props.onClick(); widget.render();
  widget.button('Minimize').props.onClick(); widget.render();
  const savedPosition = widget.position();
  firstHeader.unmount();
  const nextHeader = fixture({ component: 'header', effects: ['launcher'], bus: widget.bus });
  nextHeader.render();
  assert.equal(nextHeader.launcher().props['aria-expanded'], true);
  for (let page = 0; page < 4; page++) { widget.render(); nextHeader.render(); }
  assert.equal(widget.state[slots.minimized], true);
  assert.equal(widget.position(), savedPosition);
  assert.equal(widget.bus.listeners.get('crm:softphone-launcher-request').size, 1);
  assert.equal(widget.bus.listeners.get('crm:softphone-launcher-state').size, 1);
  nextHeader.launcher().props.onClick(); widget.render();
  assert.equal(widget.state[slots.minimized], false, 'Header open expands a minimized panel');
  assert.equal(widget.requests.length, 0, 'Display changes must not fetch credentials or call a provider');
  nextHeader.unmount(); widget.unmount();
  assert.equal(widget.bus.listeners.get('crm:softphone-launcher-request').size, 0);
  assert.equal(widget.bus.listeners.get('crm:softphone-launcher-state').size, 0);
});

test('a closed header-mode widget still reveals an incoming invitation and keeps its controls', () => {
  const widget = fixture({ effects: ['launcher'], launcherPlacement: 'header' });
  const header = fixture({ component: 'header', effects: ['launcher'], bus: widget.bus });
  widget.state[7] = { callerName: '+919876543210', callerNumber: '+919876543210', callInfo: { callUUID: 'inbound-call' } };
  widget.render(); header.render();
  assert.equal(widget.shell().props.style.display, undefined);
  assert.equal(header.launcher().props['aria-expanded'], true);
  assert.equal(widget.state[1], true, 'An incoming popup must not overwrite the saved closed preference');
  assert.ok(widget.render().some(node => node.type === 'button' && node.props.onClick?.name === 'answerCall'));
  widget.state[7] = null; widget.render(); header.render();
  assert.equal(widget.shell().props.style.display, 'none');
  assert.equal(header.launcher().props['aria-expanded'], false);
  widget.unmount(); header.unmount();
});

test('profile loading, retry and unavailable feedback move into the header without another overlay', () => {
  const widget = fixture({ effects: ['launcher'], launcherPlacement: 'header', assignedAgent: null });
  const header = fixture({ component: 'header', effects: ['launcher'], bus: widget.bus });
  header.render();
  assert.equal(widget.render().length, 0);
  assert.equal(header.launcher().props['aria-busy'], true);
  assert.equal(header.launcher().props.disabled, true);
  widget.state[20] = { userId: 'user-a', status: 'error' }; widget.render(); header.render();
  assert.equal(header.launcher().props['aria-label'], 'Retry loading CRM Softphone');
  assert.equal(header.launcher().props.disabled, false);
  header.launcher().props.onClick(); widget.render(); header.render();
  assert.equal(widget.state[21], 1);
  assert.equal(header.launcher().props.disabled, true);
  widget.state[slots.agent] = agent; widget.render(); header.render();
  assert.equal(header.launcher().props['aria-label'], 'Open CRM Softphone');
  widget.state[slots.agent] = null; widget.state[20] = { userId: 'user-a', status: 'ready' };
  widget.render(); header.render();
  assert.equal(header.launcher().props['aria-label'], 'CRM Softphone unavailable');
  assert.equal(header.launcher().props.disabled, true);
  assert.equal(widget.render().length, 0);
  widget.unmount(); header.unmount();
});

test('header feedback is user-scoped and ignores late updates after unmount', () => {
  const header = fixture({ component: 'header', effects: ['launcher'] });
  const publish = userId => header.emit('crm:softphone-launcher-state', {
    userId, profileState: 'ready', connectionState: 'online', isOpen: true
  });
  publish('other-user'); header.render();
  assert.equal(header.launcher().props.disabled, true);
  publish('user-a'); header.render();
  assert.equal(header.launcher().props.disabled, false);
  header.props.userId = 'user-b'; header.render();
  assert.equal(header.launcher().props.disabled, true);
  publish('user-a'); header.render();
  assert.equal(header.launcher().props.disabled, true);
  publish('user-b'); header.render();
  assert.equal(header.launcher().props.disabled, false);
  header.unmount();
  assert.equal(header.bus.listeners.get('crm:softphone-launcher-state').size, 0);
  const previous = header.state[0]; publish('user-b');
  assert.equal(header.state[0], previous);
});

test('CRM opts into one header launcher and its styles do not create a fixed footer overlay', () => {
  const crm = fs.readFileSync(new URL('../src/components/CRMContainer.jsx', import.meta.url), 'utf8');
  assert.equal((crm.match(/<SoftphoneHeaderLauncher\b/g) || []).length, 1);
  assert.match(crm, /isCallingEntitled && !isThemePreview && \(\s*<SoftphoneHeaderLauncher userId=\{userId\} \/>/);
  assert.match(crm, /isCallingEntitled && !isThemePreview && <GlobalSoftphoneWidget userId=\{userId\} launcherPlacement="header" tenantId=\{effectiveTenantId\} adminCompanyFilter=\{adminCompanyFilter\} \/>/);
  const css = fs.readFileSync(new URL('../src/components/CallCenter/Softphone.module.css', import.meta.url), 'utf8');
  assert.match(css, /\.launcherRoot\.headerLauncher\s*\{[^}]*position:\s*relative;[^}]*inset:\s*auto;[^}]*z-index:\s*auto;/);
  assert.match(css, /\.launcherButton\.headerLauncherButton\s*\{[^}]*width:\s*36px;[^}]*height:\s*36px;/);
});
