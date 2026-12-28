import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { normalizeIndianPhoneNumber } from '../src/app/api/plivo/phone-number.js';

const require = createRequire(import.meta.url);
const swc = require('next/dist/build/swc');
await swc.loadBindings();
function compile(file, extra = '') {
  const source = fs.readFileSync(new URL('../src/components/' + file, import.meta.url), 'utf8');
  return swc.transformSync(source + extra, {
    filename: file,
    jsc: { parser: { syntax: 'ecmascript', jsx: true }, target: 'es2022', transform: { react: { runtime: 'classic' } } },
    module: { type: 'commonjs' }
  }).code;
}
const displayCode = compile('common/MaskedPhoneDisplay.jsx');
const panelCode = compile('LeadProfilePanel.jsx', '\nexport { historyContacts, historyHeaderLead, callHistoryContact };');

// Render the actual read-only panel and masked buttons. No SDK, browser navigation or DB.
function fixture({ available = true } = {}) {
  const calls = [], warnings = [], buttons = [];
  const window = available ? { __crm_direct_call: (phone, options) => calls.push([phone, options.source]) } : {};
  const react = { ...React, createElement(type, props, ...children) {
    if (type === 'button' && props?.title?.endsWith('via Softphone')) buttons.push(props);
    return React.createElement(type, props, ...children);
  } };
  const display = {}, panel = {};
  const context = { window, require(id) {
    if (id === 'react') return react;
    if (id === 'lucide-react') return require(id);
    if (id.endsWith('/phone-number')) return { normalizeIndianPhoneNumber };
    if (id.endsWith('/MaskedPhoneDisplay')) return display;
    if (id.endsWith('/tenantProductsLocalDb')) return require('../src/utils/tenantProductsLocalDb.js');
    if (id.endsWith('/client')) return { createClient: () => ({}) };
    if (id.endsWith('/offlineSync')) return { showSyncToast: message => warnings.push(message) };
    if (id === './LeadWorkSessionBar') return { __esModule: true, default: () => null, isAdminOrSuperAdminRole: () => false };
    return {};
  } };
  vm.runInNewContext(displayCode, { ...context, exports: display });
  vm.runInNewContext(panelCode, { ...context, exports: panel });
  function render(lead, options = {}) {
    buttons.length = 0;
    return renderToStaticMarkup(React.createElement(panel.default, {
      mode: 'history', userRole: 'agent', lead: { id: 'example', ...lead }, ...options
    }));
  }
  function click(index) {
    buttons[index].onClick({ stopPropagation() {}, preventDefault() {} });
  }
  return { panel, render, calls, click, warnings, buttons };
}

test('only reference and controls stay in the toolbar, with contacts above status in the left panel', () => {
  const h = fixture();
  const names = ['Example Motors', 'Example Diesel Sales and Services International'.repeat(3)];
  for (const [index, company] of names.entries()) {
    const html = h.render({
      company, lead_ref_id: '202612160053150',
      ...(index && { phone: '9876543210', business_alt_1: '9876543211', email: 'contact@example.com' })
    }, { currentLeadIndex: 40 + index, totalLeadsCount: 52665, onMinimizeProfile() {} });
    const $ = require('cheerio').load(html);
    const header = $('.lead-history-header');
    assert.equal(header.css('display'), 'grid');
    assert.deepEqual(header.children().map((_, el) => $(el).attr('class')).get(), [
      'lead-history-identity', 'lead-history-nav', 'lead-history-actions'
    ]);
    assert.equal(header.find('h2, .lead-history-contacts').length, 0);
    const leadId = header.find('.lead-history-identity span');
    assert.equal(leadId.length, 1);
    assert.equal(leadId.text().trim(), 'REF: #202612160053150');
    assert.equal(header.find('.lead-history-nav button').length, 2);
    assert.equal(header.find('.lead-history-actions button').length, 4);
    const summary = $('.lead-modal-left > .lead-history-summary:first-child');
    assert.equal(summary.find('h2').attr('title'), company);
    assert.equal(summary.find('h2').text(), company);
    assert.equal(summary.find('h2 + .lead-history-contacts').length, 1);
    assert.equal(summary.find('.lead-history-contacts').text().includes('contact@example.com'), Boolean(index));
    assert.match(summary.nextAll().text(), /Lead Status/);
    assert.match($('.lead-modal-right').text(), /Interaction & Call History/);
    assert.equal($('.lead-history-contacts').length, 1);
  }
});

test('business comes first, then each contact name precedes their own phones and email', () => {
  const h = fixture();
  const html = h.render({
    company: 'Example Enterprises', name: 'Primary Person', phone: '9876545504', email: 'one@example.com',
    business_contact_1: '9876542435', business_contact_2: '9876542436',
    business_alt_1: '9876542437', business_alt_2: '9876542438',
    business_contact_aio: '9876542435 | 9876542439', business_email_1: 'office@example.com',
    cp1_mobile_2: '9876545505', cp2_name: 'Second Person', cp2_alt_1: '9876546606', cp2_email_2: 'two@example.com',
    cp3_name: 'Third Person', cp3_mobile_1: '9876547707', cp3_email_1: 'three@example.com',
    cp_mobile_aio: '9876545504,9876546606,9876547707,9876548808'
  });
  const $ = require('cheerio').load(html);
  const rows = $('.lead-history-contact-group');
  assert.deepEqual(rows.map((_, row) => $(row).attr('aria-label')).get(), ['Business', 'CP1', 'CP2', 'CP3', 'Other']);
  assert.equal($('.lead-history-summary h2').text(), 'Example Enterprises');
  assert.match(rows.eq(0).text(), /Business 1.*2435.*2436.*2437.*2438.*2439.*office@example.com/);
  assert.match(rows.eq(1).text(), /CP1.*Primary Person.*5504.*5505.*one@example.com/);
  assert.match(rows.eq(2).text(), /CP2.*Second Person.*6606.*two@example.com/);
  assert.match(rows.eq(3).text(), /CP3.*Third Person.*7707.*three@example.com/);
  assert.match(rows.eq(4).text(), /Other.*8808/);
  assert.equal(h.buttons.length, 10);
  h.click(0);
  h.click(5);
  assert.deepEqual(h.calls, [['+919876542435', 'lead-data'], ['+919876545504', 'lead-data']]);
});

test('a shared business phone has one masked dial button and keeps the person association', () => {
  const h = fixture();
  const html = h.render({ business_name: 'Example', business_contact_1: '9876542435',
    cp1_name: 'Primary Person', phone: '+91 98765 42435', cp1_mobile_1: '09876542435',
    cp2_name: 'Second Person', cp2_email_1: 'second@example.com', cp_mobile_in_aio: '9876542435' });
  const $ = require('cheerio').load(html);
  assert.equal(h.buttons.length, 1);
  assert.equal($('.lead-history-contact-group[aria-label="Business"] button[title*="Softphone"]').length, 1);
  assert.match($('.lead-history-contact-group[aria-label="CP1"]').text(), /Primary Person.*xxxxxx2435.*Same as Business 1/);
  assert.match($('.lead-history-contact-group[aria-label="CP2"]').text(), /Second Person.*second@example.com/);
  assert.doesNotMatch(html, /9876542435/);
  assert.equal($('.lead-history-contact-group').length, 3);
});

test('legacy CP1 fields work without a company and empty groups stay hidden', () => {
  const h = fixture();
  const html = h.render({ cp1_name: 'Only Person', cp1_mobile_1: '9876545504', cp1_email_1: 'one@example.com' });
  const $ = require('cheerio').load(html);
  assert.equal($('.lead-history-summary h2').text(), 'Only Person');
  assert.equal($('.lead-history-contact-group').length, 1);
  assert.match($('.lead-history-contacts').text(), /CP1.*5504.*one@example.com/);
});

test('business-only lead shows the company, masking, and a working call button before check-in', () => {
  const h = fixture();
  const html = h.render({ company: 'Example Works', business_contact_1: ' 98765 43210 ' });
  assert.match(html, /<h2[^>]*>Example Works<\/h2>/);
  assert.match(html, /Read-Only Mode/);
  assert.match(html, /Business 1/);
  assert.match(html, /xxxxxx3210/);
  assert.doesNotMatch(html, /98765|Unnamed Lead/);
  assert.equal(h.buttons.length, 1);
  assert.equal(h.calls.length, 0);
  h.click(0);
  assert.deepEqual(h.calls, [['+919876543210', 'lead-data']]);
});

test('all business and CP slots dial their own number once, including separate cp1_mobile_1', () => {
  const h = fixture();
  const fields = ['phone', 'business_contact_1', 'business_contact_2', 'business_alt_1', 'business_alt_2'];
  for (const n of [1, 2, 3]) {
    for (const field of ['mobile_1', 'mobile_2', 'alt_1', 'alt_2']) fields.push('cp' + n + '_' + field);
  }
  const lead = Object.fromEntries(fields.map((field, i) => [field, String(9000000000 + i)]));
  const html = h.render(lead);
  assert.match(html, /CP3 Alt 2/);
  assert.equal(h.buttons.length, fields.length);
  h.buttons.forEach((button, index) => {
    const suffix = button.title.match(/xxxxxx(\d{4})/)[1];
    h.click(index);
    assert.deepEqual(h.calls[index], ['+91900000' + suffix, 'lead-data']);
  });
  assert.equal(new Set(h.calls.map(([number]) => number)).size, fields.length);
});

test('formatted numbers and legacy contact lists are deduplicated without joining fragments', () => {
  const h = fixture();
  const html = h.render({ company: ' ', business_name: 'Example Company', phone: '09876543210',
    business_alt_2: '+91 (98765) 43210', cp_mobile_in_aio: '9876543210 | 98765-43211; invalid',
    'Business Contact in AIO': '9876543211 / 9876543212', mobile: '1234', contact_no_2: '456789' });
  assert.match(html, /<h2[^>]*>Example Company<\/h2>/);
  assert.equal(h.buttons.length, 3);
  h.buttons.forEach((_, i) => h.click(i));
  assert.deepEqual(h.calls.map(([phone]) => phone).sort(), ['+919876543210', '+919876543211', '+919876543212']);
});

test('invalid contacts and unavailable Softphone never trigger an outside dialer', () => {
  const h = fixture({ available: false });
  h.render({ phone: 'null', mobile: '123', business_contact_1: '0000000000', cp1_alt_1: '  ' });
  assert.equal(h.buttons.length, 0);
  h.panel.callHistoryContact('123');
  assert.equal(h.warnings.length, 0);
  h.render({ phone: '9876543210' });
  h.click(0);
  assert.match(h.warnings[0], /Softphone unavailable/);
  assert.equal(h.calls.length, 0);
});

test('Prev/Next uses the selected lead immediately and accepts fresh data for that ID only', () => {
  const h = fixture();
  const a = { id: 'a', phone: '9876543210' }, b = { id: 'b', phone: '9876543211' };
  for (const [selected, active] of [[b, a], [a, b], [a, { ...a, phone: '9876543212' }]]) {
    h.render(h.panel.historyHeaderLead(selected, active));
    h.click(0);
  }
  assert.deepEqual(h.calls.map(([phone]) => phone), ['+919876543211', '+919876543210', '+919876543212']);
});
