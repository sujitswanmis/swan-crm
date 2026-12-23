// Run from the CRM root with node scripts/sync-location-lgd.mjs [--backup|--apply|--restore].
// Without a flag this only reads the directory. Never import this module into the client.
import { createClient } from '@supabase/supabase-js';
import { readFileSync, writeFileSync } from 'node:fs';
import { parseEnv, isDeepStrictEqual } from 'node:util';
import { createHash } from 'node:crypto';

const backupPath = 'backups/location-master-before-2.5.1800.json';
const sourcePath = 'src/config/locationLgdIndia.json';
const keys = ['states', 'districts', 'subdistricts', 'blocks', 'aliases'];
const fail = message => { throw new Error(message); };
const digest = data => createHash('sha256').update(JSON.stringify(data)).digest('hex');
const counts = tables => Object.fromEntries(keys.map(k => [k, tables[k].length]));

function connect() {
  const env = parseEnv(readFileSync('.env.local', 'utf8'));
  const url = env.NEXT_PUBLIC_SUPABASE_URL;
  const db = createClient(url, env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false }
  });
  return { db, project: new URL(url).hostname };
}

async function readAll(db, table, columns = '*') {
  const rows = [];
  for (;;) {
    const { data, error, count } = await db.from(table).select(columns, { count: 'exact' })
      .order('id').range(rows.length, rows.length + 999);
    if (error) fail(table + ': ' + error.message);
    rows.push(...data);
    if (rows.length === count) return rows;
    if (!data.length || rows.length > count) fail('Incomplete read of ' + table);
  }
}

async function snapshot(db) {
  return Object.fromEntries(await Promise.all(keys.map(async k => [k, await readAll(db, 'location_' + k)])));
}

function loadBackup(project) {
  const backup = JSON.parse(readFileSync(backupPath, 'utf8'));
  if (backup.project !== project || digest(backup.tables) !== backup.sha256) fail('Backup verification failed');
  return backup.tables;
}

function saveBackup(project, tables) {
  const savedIST = new Intl.DateTimeFormat('en-IN', { dateStyle: 'full', timeStyle: 'long', timeZone: 'Asia/Kolkata' }).format(new Date());
  const backup = { savedIST, project, sha256: digest(tables), tables };
  writeFileSync(backupPath, JSON.stringify(backup, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
  if (!isDeepStrictEqual(loadBackup(project), tables)) fail('Backup read-back failed');
  console.log('Verified local backup', counts(tables), savedIST);
}

const normalize = text => text.toLowerCase().replace(/^the /, '').replaceAll('&', 'and').replace(/[^a-z0-9]/g, '');
const byId = rows => new Map(rows.map(row => [row.id, row]));
const sorted = rows => [...rows].sort((a, b) => a.id.localeCompare(b.id));

// Multiple district associations for the same block are legitimate within a state.
export function validate(source) {
  const countsByState = new Map();
  const parents = new Map();
  const shared = new Set();
  for (const [code, name] of source.states) {
    if (!Number.isSafeInteger(code) || !name || countsByState.has(code)) fail('Invalid state ' + code);
    countsByState.set(code, [new Set(), new Set(), new Set()]);
  }
  const actual = [countsByState.size];
  for (const [index, key] of ['districts', 'subdistricts', 'blocks'].entries()) {
    const codes = new Map(), names = new Set(), pairs = new Set();
    for (const [code, parent, name] of source[key]) {
      const state = index === 0 ? parent : parents.get(parent);
      if (!countsByState.has(state)) fail('Unknown parent ' + key + '/' + parent);
      if (!Number.isSafeInteger(code) || code < 1 || !name?.trim() || name !== name.trim() || /[\r\n|]/.test(name)) fail('Invalid ' + key + '/' + code);
      const pair = parent + '/' + code;
      const label = parent + '/' + name.toLowerCase();
      if (names.has(label) || pairs.has(pair)) fail('Duplicate in ' + key + ' ' + pair);
      if (codes.has(code)) {
        if (key !== 'blocks' || codes.get(code) !== state + '/' + name) fail('Conflicting LGD code ' + code);
        shared.add(code);
      }
      names.add(label);
      pairs.add(pair);
      codes.set(code, state + '/' + name);
      if (!index) parents.set(code, state);
      countsByState.get(state)[index].add(code);
    }
    actual.push(codes.size);
  }
  // LGD's state totals include a contradictory second Bhinmal in Nubra.
  // Check the rejected mapping explicitly, never import it as a Ladakh block.
  if (!isDeepStrictEqual(source.source.excludedBlockMappings.map(e => e.row), [[701, 799, 'Bhinmal']]) ||
      !source.blocks.some(([id, district, name]) => id === 701 && district === 104 && name === 'Bhinmal') ||
      parents.get(799) !== 37 || parents.get(104) !== 8) fail('Unexpected exclusion');
  for (const [code, name, , ...expected] of source.states) {
    const found = countsByState.get(code).map(set => set.size);
    if (code === 37) expected[2] -= 1;
    if (!isDeepStrictEqual(found, expected)) fail(name + ' has ' + found + ', expected ' + expected);
  }
  if (!isDeepStrictEqual(actual, [36, 790, 7112, 7427])) fail('Unexpected totals ' + actual);
  if (!isDeepStrictEqual([...shared].sort((a,b) => a - b), source.source.sharedBlockCodes)) fail('Shared block index mismatch');
  return actual;
}

// Reviewed historical names for records without an LGD code. Also require the same state.
const historical = new Map(Object.entries({
  Nicobar: 603, 'South Andaman': 602, Karimganj: 293, Dantewada: 376, Gariaband: 645,
  Kabirdham: 382, Koriya: 384, 'Manendragarh-Chirmiri-Bharatpur': 760, Kanker: 381,
  'Central Delhi': 77, Kutch: 449, 'East Singhbhum': 327, 'Seraikela Kharsawan': 341,
  Ramanagara: 631, Leh: 9, Lakshadweep: 553, Kandhamal: 359, Cuttack: 350,
  Kendrapara: 360, Nayagarh: 367, Sundergarh: 373, 'East Sikkim': 225,
  'West Sikkim': 228, 'North Sikkim': 226, 'South Sikkim': 227,
  'Warangal Urban': 686, 'Warangal Rural': 522
}));

const obsolete = new Map([
  [12, ['Itanagar']], [7, ['Shahdara']], [9, ['Kanpur', 'Noida']],
  [8, ['Anoopgarh','Bhiwadi','Kekri','Khandela','Kishangarh','Kushalgarh','Neem Ka Thana','Ramsar','Revdar','Shahpura','Sujangarh']],
  [23, ['Chachaura', 'Hoshangabad', 'Parasia']], [22, ['Baloda Bazar', 'Balrampur']]
]);

function importId(table, ...identity) {
  const h = digest(['spc-india-lgd', table, ...identity]);
  return [h.slice(0,8), h.slice(8,12), '8' + h.slice(13,16), 'a' + h.slice(17,20), h.slice(20,32)].join('-');
}

export function reconcile(before, source) {
  validate(source);
  const next = structuredClone(before);
  const states = new Map(), districts = new Map(), linked = new Set(), aliases = [];
  for (const [code, name] of source.states) {
    const rows = next.states.filter(r => normalize(r.name) === normalize(name));
    if (rows.length !== 1 || rows[0].status !== 'ACTIVE') fail('State conflict ' + name);
    const [row] = rows;
    const parts = row.code.split('|');
    parts[1] = String(code);
    row.code = parts.join('|');
    states.set(code, row.id);
  }
  if (states.size !== before.states.length) fail('Unreviewed state found');
  for (const [code, state, name] of source.districts) {
    const state_id = states.get(state);
    const candidates = next.districts.filter(d => d.state_id === state_id && d.status === 'ACTIVE');
    let row = candidates.find(d => normalize(d.name) === normalize(name));
    if (row && row.code.split('|')[1] && +row.code.split('|')[1] !== code) fail('District code mismatch ' + name);
    if (!row) {
      const matches = candidates.filter(d => +d.code.split('|')[1] === code || historical.get(d.name) === code);
      if (matches.length > 1) fail('Ambiguous matches for ' + name);
      row = matches[0];
    }
    if (!row) {
      row = { id: importId('districts', code), state_id, code: 'D' + code, name, status: 'ACTIVE' };
      next.districts.push(row);
    }
    if (linked.has(row.id)) fail('District matched twice ' + name);
    if (row.name !== name) aliases.push([row.name, row]);
    row.name = name;
    row.code = row.code.split('|')[0] + '|' + code;
    linked.add(row.id);
    districts.set(code, row);
  }
  const stateById = new Map([...states].map(([code,id]) => [id,code]));
  for (const row of next.districts) {
    if (linked.has(row.id) || row.status === 'INACTIVE') continue;
    const st = stateById.get(row.state_id);
    const example = [2,5,10,11,23,24,29].includes(st) && /^DIST-[1-5]$/.test(row.code)
      && /^(North|South|East|West|Central) District$/.test(row.name);
    if (!example && !obsolete.get(st)?.includes(row.name)) fail('Unreviewed district ' + row.name);
    row.status = 'INACTIVE';
    if (row.name === 'Baloda Bazar') aliases.push([row.name, districts.get(644)]);
    if (row.name === 'Hoshangabad') aliases.push([row.name, districts.get(409)]);
  }

  for (const key of ['subdistricts', 'blocks']) {
    const sub = key === 'subdistricts';
    const old = next[key].filter(r => r.status === 'ACTIVE');
    const lookup = new Map(old.map(r => [r.district_id + '/' + r.name.toLowerCase(), r]));
    const codes = new Map(old.map(r => [r.district_id + '/' + r.code.split('|')[0], r]));
    const children = new Set();
    for (const [code, parent, name] of source[key]) {
      const district_id = districts.get(parent).id;
      let row = codes.get(district_id + '/' + code) || lookup.get(district_id + '/' + name.toLowerCase());
      // Chinturu moved from ASR to Polavaram.
      if (!row && sub && code === 4732 && parent === 791) {
        row = old.find(r => r.district_id === districts.get(745).id && r.name === 'Chintur' && r.code === '4732|MANDAL');
      }
      if (!row) {
        row = { id: importId(key, code, parent), district_id, name, status: 'ACTIVE', code: '' };
        if (!sub) row.subdistrict_id = null;
        next[key].push(row);
      }
      if (children.has(row.id)) fail('Child matched twice ' + name);
      const parts = row.code.split('|');
      if (/^\d+$/.test(parts[0]) && +parts[0] !== code) fail('Child code conflict ' + name);
      const state = stateById.get(districts.get(parent).state_id);
      if (sub && !parts[1]) parts[1] = [28,36].includes(state) ? 'MANDAL' : 'SUB_DISTRICT';
      parts[0] = String(code);
      Object.assign(row, { district_id, name, code: parts.join('|') });
      children.add(row.id);
    }
    for (const row of old) {
      if (children.has(row.id)) continue;
      if (!sub || row.name !== 'Ananthagiri Updated' || row.district_id !== districts.get(187).id) fail('Unreviewed child ' + row.name);
      row.status = 'INACTIVE';
    }
  }
  const active = [...districts.values()];
  for (const a of next.aliases) {
    const target = active.find(d => d.id === a.target_district_id);
    if (target) a.official_name = target.name;
  }
  for (const [raw_alias, district] of aliases) {
    // A global alias must never shadow a different state's canonical name.
    if (active.some(d => d.id !== district.id && normalize(d.name) === normalize(raw_alias))) continue;
    const existing = next.aliases.find(a => normalize(a.raw_alias) === normalize(raw_alias));
    if (existing && existing.target_district_id !== district.id) fail('Alias conflict ' + raw_alias);
    if (!existing) next.aliases.push({ id: importId('aliases', raw_alias), raw_alias,
      official_name: district.name, target_district_id: district.id, status: 'ACTIVE' });
  }
  for (const k of keys) {
    if (byId(next[k]).size !== next[k].length) fail('Duplicate ID in ' + k);
    next[k] = sorted(next[k]);
  }
  return next;
}

export function planChanges(current, before, target, restore = false) {
  const changes = {};
  for (const k of keys) {
    const state = byId(current[k]), original = byId(before[k]), desired = byId(target[k]);
    const insert = [], update = [];
    for (const row of current[k]) {
      const prior = original.get(row.id);
      const after = desired.get(row.id);
      if (!after) fail('Unexpected concurrent addition in ' + k);
      const inactive = { ...after, status: 'INACTIVE' };
      if (!isDeepStrictEqual(row, after) && !isDeepStrictEqual(row, prior || inactive)) {
        fail('Concurrent change in ' + k + ', refusing to overwrite');
      }
      const next = restore ? prior || inactive : after;
      if (!isDeepStrictEqual(row, next)) update.push({ row, next });
    }
    for (const row of target[k]) {
      if (state.has(row.id)) continue;
      if (original.has(row.id)) fail('Original record no longer present in ' + k);
      if (!restore) insert.push(row);
    }
    changes[k] = { insert, update };
  }
  return changes;
}

// Read IDs only, never change the referring tables. Protect moved children too.
async function checkReferences(db, changes) {
  const affected = new Set();
  for (const k of ['districts', 'subdistricts', 'blocks']) {
    for (const { row, next } of changes[k].update) {
      if (next.status === 'INACTIVE' || next.district_id !== row.district_id) affected.add(row.id);
    }
  }
  if (!affected.size) return;
  const references = {
    party_addresses: 'district_id',
    territory_location_mappings: 'district_id,subdistrict_id,block_id',
    location_zone_mappings: 'district_id,subdistrict_id,block_id',
    location_settlements: 'district_id,subdistrict_id,block_id',
    location_post_offices: 'district_id'
  };
  for (const [table, columns] of Object.entries(references)) {
    const rows = await readAll(db, table, columns);
    if (rows.some(row => Object.values(row).some(id => affected.has(id)))) fail('Linked record in ' + table);
  }
}

async function applyChanges(db, changes, restore) {
  for (const k of restore ? keys.toReversed() : keys) {
    const { insert, update } = changes[k];
    const table = 'location_' + k;
    for (let i = 0; i < insert.length; i += 500) {
      const batch = insert.slice(i, i + 500);
      const { error, count } = await db.from(table).insert(batch, { count: 'exact' });
      if (error || count !== batch.length) fail(table + ': ' + (error?.message || 'unexpected insert count'));
    }
    for (const { row, next } of update) {
      const delta = Object.fromEntries(Object.entries(next).filter(([field, value]) => row[field] !== value));
      let query = db.from(table).update(delta, { count: 'exact' });
      for (const [field, value] of Object.entries(row)) {
        query = value === null ? query.is(field, null) : query.eq(field, value);
      }
      const { error, count } = await query;
      if (error || count !== 1) fail(table + ': ' + (error?.message || 'record changed during sync'));
    }
    console.log(table, 'inserts', insert.length, 'updates', update.length);
  }
}

async function main(mode) {
  if (process.argv.length > 3 || ![undefined, '--dry-run', '--backup', '--apply', '--restore'].includes(mode)) fail('Unknown mode');
  const { db, project } = connect();
  const current = await snapshot(db);
  if (mode === '--backup') return saveBackup(project, current);
  const before = loadBackup(project);
  const source = JSON.parse(readFileSync(sourcePath, 'utf8'));
  const target = reconcile(before, source);
  if (!isDeepStrictEqual(reconcile(target, source), target)) fail('Unstable reconciliation');
  const restore = mode === '--restore';
  const changes = planChanges(current, before, target, restore);
  await checkReferences(db, changes);
  console.table(keys.map(key => ({
    table: key, current: current[key].length, insert: changes[key].insert.length,
    update: changes[key].update.length,
    retire: changes[key].update.filter(p => p.next.status === 'INACTIVE').length
  })));
  if (!restore && mode !== '--apply') return console.log('Read-only check passed');
  // PostgREST commits each request separately. Deterministic IDs allow safe
  // resume after interruption, or --restore to retire additions without deletion.
  await applyChanges(db, changes, restore);
  const saved = await snapshot(db);
  const remaining = planChanges(saved, before, target, restore);
  if (keys.some(k => remaining[k].insert.length || remaining[k].update.length)) fail('Read-back mismatch');
  console.log('Verified active records', Object.fromEntries(keys.map(k =>
    [k, saved[k].filter(row => row.status === 'ACTIVE').length])));
}

if (import.meta.main) {
  main(process.argv[2]).catch(error => { console.error(error.message); process.exitCode = 1; });
}
