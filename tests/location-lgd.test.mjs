import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { validate, reconcile, planChanges } from '../scripts/sync-location-lgd.mjs';

const source = JSON.parse(readFileSync(new URL('../src/config/locationLgdIndia.json', import.meta.url)));
const before = {
  states: source.states.map(([code, name]) => ({
    id: 's' + code, code: code === 38 ? 'DN|26' : 'ST|' + code, name, status: 'ACTIVE'
  })),
  districts: [
    ['asr', 28, 'ASR|745', 'Alluri Sitharama Raju'],
    ['var', 9, 'VAR|187', 'Varanasi'],
    ['cg', 22, 'BLB|644', 'Balodabazar-Bhatapara'],
    ['dup', 22, 'BLB|644', 'Baloda Bazar'],
    ['sample', 10, 'DIST-1', 'Central District'],
    ['renamed', 18, 'DIST-AS-1', 'Karimganj']
  ].map(([id, state, code, name]) => ({id, state_id:'s' + state, code, name, status:'ACTIVE'})),
  subdistricts: [
    { id:'moved', district_id:'asr', code:'4732|MANDAL', name:'Chintur', status:'ACTIVE' },
    { id:'bad', district_id:'var', code:'SUB-MS5WOQYY', name:'Ananthagiri Updated', status:'ACTIVE' }
  ],
  blocks: [{ id:'araku', district_id:'asr', code:'BLK-123', name:'Araku Valley', subdistrict_id:null, status:'ACTIVE' }],
  aliases: []
};
const after = reconcile(before, source);
const active = rows => rows.filter(r => r.status === 'ACTIVE');
const get = (key, id) => after[key].find(r => r.id === id);
const codeOf = row => Number(row.code.split('|')[1]);

test('LGD coverage and distinct block counting, including cross-state quarantine', () => {
  assert.deepEqual(validate(source), [36,790,7112,7427]);
  assert.equal(source.states.filter(r => r[2] === 'U').length, 8);
  assert.equal(after.blocks.length, 7435);
  assert.equal(new Set(after.blocks.map(b => b.code)).size, 7427);
  assert.deepEqual(source.blocks.filter(([code]) => code === 701), [[701,104,'Bhinmal']]);
  assert.equal(source.blocks.filter(([code]) => code === 2494).length, 2);
  assert.equal(source.districts.filter(row => row[1] === 34).length, 2);
  assert.equal(source.districts.filter(row => row[1] === 10).length, 38);
  assert.equal(source.districts.filter(row => row[1] === 9).length, 75);
});

test('preserves IDs and aliases, retires examples and moves Chinturu', () => {
  assert.equal(get('states','s38').code, 'DN|38');
  assert.equal(get('districts','renamed').name, 'Sribhumi');
  assert.equal(after.aliases.find(a => a.raw_alias === 'Karimganj').target_district_id, 'renamed');
  assert.equal(get('districts','sample').status, 'INACTIVE');
  assert.equal(get('districts','dup').status, 'INACTIVE');
  assert.equal(get('districts','cg').status, 'ACTIVE');
  assert.equal(get('subdistricts','bad').status, 'INACTIVE');
  assert.equal(codeOf(get('districts', get('subdistricts','moved').district_id)), 791);
  assert.equal(get('blocks','araku').code, '5585');
  assert.equal(active(after.subdistricts).filter(s => s.district_id === 'var').length, 3);
  assert.equal(active(after.districts).length, 790);
  assert.equal(active(after.subdistricts).length, 7112);
});

test('every child matches an official code, parent, and name', () => {
  const parents = new Map(active(after.districts).map(row => [row.id, codeOf(row)]));
  for (const key of ['subdistricts','blocks']) {
    const expected = new Set(source[key].map(row => JSON.stringify(row)));
    for (const row of active(after[key])) {
      assert.ok(expected.delete(JSON.stringify([Number(row.code.split('|')[0]), parents.get(row.district_id), row.name])));
    }
    assert.equal(expected.size, 0);
  }
});

test('rejects corrupt, incomplete or ambiguous source rows', () => {
  const bad = structuredClone(source);
  bad.blocks.push([701,799,'Bhinmal']);
  assert.throws(() => validate(bad), /Conflicting LGD/);
  bad.blocks.pop();
  bad.blocks.push(bad.blocks[0]);
  assert.throws(() => validate(bad), /Duplicate/);
  bad.blocks.pop();
  bad.subdistricts.pop();
  assert.throws(() => validate(bad), /expected/);
  bad.subdistricts[0][1] = -1;
  assert.throws(() => validate(bad), /Unknown parent/);
});

test('safe resume, no duplicate inserts, and non-destructive restoration', () => {
  assert.deepEqual(reconcile(after, source), after);
  const repeat = planChanges(after, before, after);
  assert.ok(Object.values(repeat).every(c => !c.insert.length && !c.update.length));
  const partial = { ...before, districts: after.districts };
  const resume = planChanges(partial, before, after);
  assert.equal(resume.districts.insert.length, 0);
  assert.equal(resume.subdistricts.insert.length, 7111);
  const restore = planChanges(after, before, after, true);
  assert.equal(restore.blocks.update.find(x => x.row.id === 'araku').next.code, 'BLK-123');
  assert.ok(restore.blocks.update.every(x => x.row.id === 'araku' || x.next.status === 'INACTIVE'));
});

test('concurrent edits and unknown locations stop the sync', () => {
  const changed = structuredClone(before);
  changed.districts[0].name = 'Concurrent change';
  assert.throws(() => planChanges(changed, before, after), /Concurrent change/);
  changed.districts.push({id:'custom', status:'ACTIVE', name:'Custom', state_id:'s10', code:'USER'});
  assert.throws(() => reconcile(changed, source), /Unreviewed district/);
});
