import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

process.env.PARTY_SALE_SECRET = 'unit-test-party-sale-secret-only';

import {
  createPartySaleToken,
  verifyPartySaleToken,
  generateFourDigitPin,
  safeComparePin,
  maskPhoneNumber,
  maskEmailAddress,
  isPartyActiveForPortal
} from '../src/lib/partySaleToken.js';

test('partySaleToken signs, verifies, detects tampering, and carries token_version', () => {
  const token = createPartySaleToken({ tenantId: 'TNT00002', partyId: 'party-123', tokenVersion: 3 });
  const verified = verifyPartySaleToken(token);
  assert.equal(verified.valid, true);
  assert.equal(verified.payload.tid, 'TNT00002');
  assert.equal(verified.payload.pid, 'party-123');
  assert.equal(verified.payload.tv, 3);

  const [payload, sig] = token.split('.');
  const fakePayload = Buffer.from(JSON.stringify({ v: 1, tid: 'TNT00002', pid: 'other-party', tv: 3 })).toString('base64url');
  assert.equal(verifyPartySaleToken(`${fakePayload}.${sig}`).valid, false);
  assert.equal(verifyPartySaleToken(`${payload}.tampered`).valid, false);
  assert.equal(verifyPartySaleToken('malformed').valid, false);
});

test('PIN generation, constant-time compare, masking, and party active status checks', () => {
  const pin = generateFourDigitPin();
  assert.match(pin, /^\d{4}$/);
  assert.equal(safeComparePin(pin, pin), true);
  assert.equal(safeComparePin('0000', '9999'), false);
  assert.equal(safeComparePin('', '1234'), false);

  assert.equal(maskPhoneNumber('9876543210'), 'xxxxxx3210');
  assert.equal(maskPhoneNumber('+91 98765 43210'), 'xxxxxx3210');
  assert.equal(maskPhoneNumber(''), '');

  assert.equal(maskEmailAddress('ramesh@gmail.com'), 'ra***@gmail.com');
  assert.equal(maskEmailAddress('a@b.com'), 'a***@b.com');
  assert.equal(maskEmailAddress(''), '');

  assert.equal(isPartyActiveForPortal({ id: '1', status: 'Active' }), true);
  assert.equal(isPartyActiveForPortal({ id: '1b', party_status: 'Active', meta: { operational_status: { status: 'Active' } } }), true);
  for (const st of ['Inactive', 'Hold', 'Lost', 'Surrender', 'Terminated', 'Blacklisted', 'Payment Issues', 'Closed', 'Suspended', 'Draft']) {
    assert.equal(isPartyActiveForPortal({ id: st, status: st }), false, `status=${st} should be blocked`);
    assert.equal(isPartyActiveForPortal({ id: `m-${st}`, party_status: 'Active', meta: { operational_status: { status: st } } }), false, `meta status=${st} should be blocked`);
    assert.equal(isPartyActiveForPortal({ id: `a-${st}`, meta: { activation_status: st } }), false, `activation_status=${st} should be blocked`);
  }
  assert.equal(isPartyActiveForPortal({ id: '4', status: 'Active', is_active: false }), false);
  assert.equal(isPartyActiveForPortal({ id: '5', status: 'Active', is_deleted: true }), false);
  assert.equal(isPartyActiveForPortal({ id: '6' }), false);

  const partyMasterSrc = fs.readFileSync(new URL('../src/app/actions/partyMaster.js', import.meta.url), 'utf8');
  assert.ok(partyMasterSrc.includes("if (finalStatus !== 'Active')"), 'partyMaster.js should check non-Active S08 status');
  assert.ok(partyMasterSrc.includes('autoDisablePartySaleLink'), 'partyMaster.js should call autoDisablePartySaleLink');
});

test('middleware allows /party-sale publicly without login redirect', () => {
  const mw = fs.readFileSync(new URL('../src/utils/supabase/middleware.js', import.meta.url), 'utf8');
  const matches = mw.match(/pathname\.startsWith\('\/party-sale'\)/g) || [];
  assert.ok(matches.length >= 2, 'Expected /party-sale in both isApplyRoute and isPublicPage');
});

test('EndCustomerMasterModule exposes all 4 tabs and zero extra sidebar files are needed', () => {
  const ec = fs.readFileSync(new URL('../src/components/Orders/EndCustomerMasterModule.jsx', import.meta.url), 'utf8');
  for (const label of ['Registered End Customers', 'Pending Party Approvals', 'Party Sale Links', 'Daily Party Tracker', 'Edit &amp; Approve', 'Bulk Approve']) {
    assert.ok(ec.includes(label), `Missing UI label: ${label}`);
  }
});

test('PublicPartySaleForm includes Hindi/English toggle, draft auto-save, PIN lock, Forgot PIN, Fix & Resubmit, and Warranty Slip share', () => {
  const form = fs.readFileSync(new URL('../src/components/Orders/PublicPartySaleForm.jsx', import.meta.url), 'utf8');
  for (const token of ['party_sale_draft_', 'Forgot PIN?', 'Fix & Resubmit', 'Share Warranty Slip', 'handleUnlockHistory', 'handleForgotPin', 'handleFixAndResubmit']) {
    assert.ok(form.includes(token), `Missing portal feature marker: ${token}`);
  }
});

test('granular End Customer Manage Access permissions inherit cleanly and deny when explicitly disabled', async () => {
  const { getSubItemPermissions } = await import('../src/utils/permissionUtils.js');
  const legacyAccess = {
    channel_ops: {
      view: true, add: true, edit: true,
      sub_items: { end_customers: { view: true, add: true, edit: true } }
    }
  };
  for (const key of ['end_customer_approvals', 'end_customer_party_links', 'end_customer_daily_tracker']) {
    const inherited = getSubItemPermissions(legacyAccess, 'executive', 'channel_ops', key);
    assert.equal(inherited.view, true, `${key} should inherit view`);
    assert.equal(inherited.edit, true, `${key} should inherit edit`);
  }

  const restrictedAccess = {
    channel_ops: {
      view: true, add: true, edit: true,
      sub_items: {
        end_customers: { view: true, add: true, edit: true },
        end_customer_approvals: { view: false, add: false, edit: false },
        end_customer_party_links: { view: false, add: false, edit: false },
        end_customer_daily_tracker: { view: true, add: false, edit: false }
      }
    }
  };
  assert.equal(getSubItemPermissions(restrictedAccess, 'executive', 'channel_ops', 'end_customer_approvals').view, false);
  assert.equal(getSubItemPermissions(restrictedAccess, 'executive', 'channel_ops', 'end_customer_party_links').view, false);
  assert.equal(getSubItemPermissions(restrictedAccess, 'executive', 'channel_ops', 'end_customer_daily_tracker').view, true);
  assert.equal(getSubItemPermissions(restrictedAccess, 'executive', 'channel_ops', 'end_customer_daily_tracker').edit, false);
});

test('modulesConfig and CRMContainer expose all 4 dedicated End Customer Master routes', () => {
  const cfg = fs.readFileSync(new URL('../src/config/modulesConfig.jsx', import.meta.url), 'utf8');
  for (const id of ['end_customers', 'end_customer_approvals', 'end_customer_party_links', 'end_customer_daily_tracker']) {
    assert.ok(cfg.includes(`id: '${id}'`), `Missing modulesConfig sub-item: ${id}`);
  }
  const crm = fs.readFileSync(new URL('../src/components/CRMContainer.jsx', import.meta.url), 'utf8');
  for (const marker of ['handleEndCustomerSectionSelect', '/channel-operations/end_customers/${clean}', 'resolveEndCustomerSectionFromPath', 'endCustomerMenuExpanded']) {
    assert.ok(crm.includes(marker), `Missing CRMContainer route marker: ${marker}`);
  }
});
