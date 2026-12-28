import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

const require = createRequire(import.meta.url);
const swc = require('next/dist/build/swc');
await swc.loadBindings();
const source = fs.readFileSync(new URL('../src/components/LeadProfilePanel.jsx', import.meta.url), 'utf8');
const { code } = swc.transformSync(source + '\nexport { DEFAULT_STAGES, statusOnSelection, renderLeadStageOptgroups };', {
  filename: 'LeadProfilePanel.jsx',
  jsc: { parser: { syntax: 'ecmascript', jsx: true }, target: 'es2022', transform: { react: { runtime: 'classic' } } },
  module: { type: 'commonjs' }
});
const panel = {};
vm.runInNewContext(code, { exports: panel, require(id) {
  if (id === 'react') return React;
  if (id === 'lucide-react') return require(id);
  if (id.endsWith('/phone-number')) return require('../src/app/api/plivo/phone-number.js');
  if (id === './LeadWorkSessionBar') return { __esModule: true, default: () => null, isAdminOrSuperAdminRole: () => false };
  if (id.endsWith('/tenantProductsLocalDb')) return require('../src/utils/tenantProductsLocalDb.js');
  if (id.endsWith('/client')) return { createClient: () => ({}) };
  return {};
} });
const { DEFAULT_STAGES: stages, formatStatusWithNumbers: format } = panel;
const select = value => panel.statusOnSelection(value, 'history');

test('all eight parent stages preserve repeated sub-statuses and numbered values', () => {
  for (const [i, stage] of stages.entries()) {
    for (const [j, sub] of stage.substages.entries()) {
      const value = `${i + 1};${String(j + 1).padStart(2, '0')}>${stage.name.slice(5)}>${sub}`;
      assert.equal(format(stage.name + '>' + sub), value);
      assert.equal(format('S0' + (i + 1) + ' > ' + sub), value);
      assert.equal(format(value), value);
    }
  }
});

test('partial names do not match, and only selecting Won starts pending confirmation', () => {
  assert.equal(format('Unqualified'), '3;03>Qualification Stage>Unqualified');
  assert.equal(format('Qualified'), '3;02>Qualification Stage>Qualified');
  assert.equal(format('Won - Transferred'), '8;03>Transfer to Party>Won - Transferred');
  assert.equal(format('Won'), '7;04>Final Stage>Won');
  assert.equal(select(format('Won')), '8;01>Transfer to Party>Pending Confirmation');
  for (const text of [format('Won - Transferred'), '7;09>Final Stage>Won Later']) assert.equal(select(text), text);
});

test('unknown, ambiguous and mismatched statuses remain intact', () => {
  for (const text of ['No Response', 'Call not connected', 'ReSchedule', 'Other>Won', 'S04>Qualified',
    'Not Qualified', '07 - Final Stage>Won - Transferred', '4;92>Old name>Custom', 'None']) {
    assert.equal(format(text), text);
  }
  assert.equal(format('  Follow Up Stage > no response  '), '4;06>Follow Up Stage>No Response');
  assert.equal(format('S04 – No Response'), '4;06>Follow Up Stage>No Response');
});

test('custom stage numbers survive reordering, disabled stages and repeated names', () => {
  const custom = [
    { name: 'S06 - Retention', substages: ['Review', 'Revisit'] },
    { name: '02 - Trial', enabled: false, substages: ['Review'] },
    { name: 'Sales', substages: ['Review'] }
  ];
  assert.equal(format('Review', custom), 'Review');
  assert.equal(format('Retention>Review', custom), '6;01>Retention>Review');
  assert.equal(format('S02>Review', custom), '2;01>Trial>Review');
  assert.equal(format('Sales>Review', custom), '3;01>Sales>Review');
});

function dropdowns(status) {
  const html = renderToStaticMarkup(React.createElement(panel.default, {
    mode: 'history', lead: { id: 'fixture', status },
    stages: stages.map((stage, i) => ({ ...stage, enabled: i !== 2 }))
  }));
  return [...html.matchAll(/<select\b[^>]*>([\s\S]*?)<\/select>/g)]
    .map(match => match[1]).filter(options => options.includes('04 - Follow Up Stage'));
}

test('both history dropdowns show identical enabled values without renumbering', () => {
  const controls = dropdowns('04 - Follow Up Stage>No Response');
  assert.equal(controls.length, 2);
  for (const options of controls) {
    assert.doesNotMatch(options, /03 - Qualification Stage/);
    assert.match(options, /4;06&gt;Follow Up Stage&gt;No Response/);
    assert.match(options, /8;03&gt;Transfer to Party&gt;Won - Transferred/);
  }
  const values = html => [...html.matchAll(/value="([^"]+)"/g)].map(match => match[1]);
  assert.deepEqual(values(controls[0]), values(controls[1]));
  assert.match(dropdowns('No Response')[0], /value="No Response"[^>]*selected/);
  assert.match(dropdowns('03 - Qualification Stage>Unqualified')[0], /value="3;03&gt;Qualification Stage&gt;Unqualified"[^>]*selected/);
});

test('field task dropdowns keep their pre-existing option generator', () => {
  for (const key of ['assign', 'edit-task']) {
    const html = renderToStaticMarkup(panel.renderLeadStageOptgroups(stages, '', key));
    assert.match(html, /4;06&gt;Follow Up Stage&gt;No Response/);
    assert.match(html, /8;03&gt;Transfer to Party&gt;Won - Transferred/);
  }
});
