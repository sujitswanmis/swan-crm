import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_ACTIVE_DEVICES,
  MAX_ACTIVE_MOBILE_DEVICES,
  normalizeSidParam,
  selectSessionIdsToCloseOnLogout,
  selectSessionIdsToEvictOnLogin,
  selectOtherSessionIds
} from '../src/utils/sessionDevicePolicy.js';

test('single-device logout closes only the matching SID and keeps other PCs/mobiles active', () => {
  const rows = [
    { id: 'pc1', device: 'Mozilla/5.0 Windows NT Chrome [SID:AAA111]' },
    { id: 'pc2', device: 'Mozilla/5.0 Windows NT Edge [SID:BBB222]' },
    { id: 'mob1', device: 'Mozilla/5.0 Android SPC Workspace APK [SID:CCC333]' }
  ];

  const closeIds = selectSessionIdsToCloseOnLogout(rows, {
    sid: 'aaa111',
    userAgent: 'Mozilla/5.0 Windows NT Chrome'
  });

  assert.deepEqual(closeIds, ['pc1']);
});

test('logout on Phone 1 leaves Phone 2 untouched when both have distinct SIDs', () => {
  const rows = [
    { id: 'mob1', device: 'Mozilla/5.0 Android SPC Workspace APK [SID:MOB111]' },
    { id: 'mob2', device: 'Mozilla/5.0 Android SPC Workspace APK [SID:MOB222]' }
  ];

  const closeIds = selectSessionIdsToCloseOnLogout(rows, {
    sid: 'MOB111',
    userAgent: 'Mozilla/5.0 Android SPC Workspace APK'
  });

  assert.deepEqual(closeIds, ['mob1']);
});

test('logout without SID does not kick unrelated tagged devices, but closes untagged legacy row', () => {
  const taggedOnly = [
    { id: 'pc1', device: 'Mozilla/5.0 Windows NT Chrome [SID:AAA111]' },
    { id: 'pc2', device: 'Mozilla/5.0 Windows NT Edge [SID:BBB222]' }
  ];
  assert.deepEqual(
    selectSessionIdsToCloseOnLogout(taggedOnly, { sid: '', userAgent: 'Mozilla/5.0 Windows NT Chrome' }),
    []
  );

  const withLegacy = [
    { id: 'legacy', device: 'Mozilla/5.0 Windows NT Chrome' },
    { id: 'pc2', device: 'Mozilla/5.0 Windows NT Edge [SID:BBB222]' }
  ];
  assert.deepEqual(
    selectSessionIdsToCloseOnLogout(withLegacy, { sid: '', userAgent: 'Mozilla/5.0 Windows NT Chrome' }),
    ['legacy']
  );
});

test('normalizeSidParam sanitizes invalid values', () => {
  assert.equal(normalizeSidParam('ab12cd'), 'AB12CD');
  assert.equal(normalizeSidParam('  bad sid!  '), '');
  assert.equal(normalizeSidParam('x'), '');
});

test('Plan B 1-mobile rule evicts older mobile while keeping up to 2 desktops active', () => {
  const rows = [
    {
      id: 'pc1',
      device: 'Mozilla/5.0 Windows NT Chrome [SID:PC0001]',
      last_active: '2026-12-29T10:00:00.000Z'
    },
    {
      id: 'pc2',
      device: 'Mozilla/5.0 Windows NT Edge [SID:PC0002]',
      last_active: '2026-12-29T11:00:00.000Z'
    },
    {
      id: 'mob1',
      device: 'Mozilla/5.0 Android SPC Workspace APK [SID:MOB001]',
      last_active: '2026-12-29T12:00:00.000Z'
    },
    {
      id: 'mob2',
      device: 'Mozilla/5.0 Android SPC Workspace APK [SID:MOB002]',
      last_active: '2026-12-29T12:05:00.000Z'
    }
  ];

  const evictIds = selectSessionIdsToEvictOnLogin(rows, {
    currentSessionId: 'mob2',
    currentDevice: 'Mozilla/5.0 Android SPC Workspace APK [SID:MOB002]',
    maxDevices: MAX_ACTIVE_DEVICES,
    maxMobileDevices: MAX_ACTIVE_MOBILE_DEVICES
  });

  assert.deepEqual(evictIds, ['mob1']);
});

test('max 3 devices rule evicts only the oldest excess session and preserves current device', () => {
  const rows = [
    {
      id: 'pc1',
      device: 'Mozilla/5.0 Windows NT Chrome [SID:PC0001]',
      last_active: '2026-12-29T08:00:00.000Z'
    },
    {
      id: 'pc2',
      device: 'Mozilla/5.0 Windows NT Edge [SID:PC0002]',
      last_active: '2026-12-29T09:00:00.000Z'
    },
    {
      id: 'mob1',
      device: 'Mozilla/5.0 Android SPC Workspace APK [SID:MOB001]',
      last_active: '2026-12-29T10:00:00.000Z'
    },
    {
      id: 'pc3',
      device: 'Mozilla/5.0 Windows NT Firefox [SID:PC0003]',
      last_active: '2026-12-29T11:00:00.000Z'
    }
  ];

  const evictIds = selectSessionIdsToEvictOnLogin(rows, {
    currentSessionId: 'pc3',
    currentDevice: 'Mozilla/5.0 Windows NT Firefox [SID:PC0003]'
  });

  assert.deepEqual(evictIds, ['pc1']);
});

test('max 3 devices rule also handles 4 desktops cleanly', () => {
  const rows = [
    { id: 'd1', device: 'Windows Chrome [SID:D11111]', last_active: '2026-12-29T08:00:00.000Z' },
    { id: 'd2', device: 'Windows Edge [SID:D22222]', last_active: '2026-12-29T09:00:00.000Z' },
    { id: 'd3', device: 'Windows Firefox [SID:D33333]', last_active: '2026-12-29T10:00:00.000Z' },
    { id: 'd4', device: 'macOS Safari [SID:D44444]', last_active: '2026-12-29T11:00:00.000Z' }
  ];

  const evictIds = selectSessionIdsToEvictOnLogin(rows, {
    currentSessionId: 'd4',
    currentDevice: 'macOS Safari [SID:D44444]'
  });

  assert.deepEqual(evictIds, ['d1']);
});

test('selectOtherSessionIds excludes current device by SID even when UA changes', () => {
  const rows = [
    { id: 'pc1', device: 'Mozilla/5.0 Windows Chrome/130 [SID:AAA111]' },
    { id: 'pc2', device: 'Mozilla/5.0 Windows Edge/130 [SID:BBB222]' },
    { id: 'mob1', device: 'Mozilla/5.0 Android APK [SID:CCC333]' }
  ];

  const others = selectOtherSessionIds(rows, 'Mozilla/5.0 Windows Chrome/131 [SID:AAA111]');
  assert.deepEqual(others, ['pc2', 'mob1']);
});
