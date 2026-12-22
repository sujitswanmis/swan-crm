/**
 * Shared pure helpers for extracting and deduplicating ALL partner contact numbers
 * in strict order: Business Contact (1+2+3+4) -> CP1 -> CP2 -> CP3.
 */

function normalizePhoneKey(raw) {
  const digits = String(raw || '').replace(/\D/g, '');
  if (!digits) return '';
  return digits.length >= 10 ? digits.slice(-10) : digits;
}

function splitPhoneCandidates(values) {
  const out = [];
  for (const val of values) {
    if (!val) continue;
    const str = String(val).trim();
    if (!str || str === '-' || str.toLowerCase() === 'null' || str.toLowerCase() === 'undefined') continue;
    const parts = str.split(/[,|/;\n\r]+/).map(p => p.trim()).filter(Boolean);
    for (const part of parts) {
      if (part && part !== '-') out.push(part);
    }
  }
  return out;
}

function dedupePhones(values, seenKeys = new Set()) {
  const out = [];
  for (const candidate of splitPhoneCandidates(values)) {
    const key = normalizePhoneKey(candidate) || candidate.toLowerCase();
    if (!key || seenKeys.has(key)) continue;
    seenKeys.add(key);
    out.push(candidate);
  }
  return out;
}

export function buildPartyContactEntries(party, { includeEmptyName = false } = {}) {
  if (!party) return [];
  const entries = [];
  const seenKeys = new Set();

  // 1. Business Contacts (1 + 2 + 3 + 4) FIRST
  const bizPhones = dedupePhones([
    party.biz_contact_no_1,
    party.biz_contact_no_2,
    party.biz_alt_no_1,
    party.biz_alt_no_2,
  ], seenKeys);
  const bizEntry = bizPhones.length > 0
    ? { tag: 'Biz', name: 'Office', phones: bizPhones, color: '#38bdf8' }
    : null;
  if (bizEntry) entries.push(bizEntry);

  // 2. Contact Person 1 (Primary / Owner)
  const cp1Phones = dedupePhones([
    party.contact_mobile_1_1,
    party.primary_mobile,
    party.contact_mobile_1_2,
    party.contact_alt_mobile_1_1,
    party.contact_alt_mobile_1_2,
  ], seenKeys);
  const cp1Name = String(party.contact_person_name_1 || party.owner_name || '').trim() || 'Principal';
  if (cp1Phones.length > 0 || (includeEmptyName && cp1Name)) {
    entries.push({ tag: 'CP1', name: cp1Name, phones: cp1Phones, color: '#10b981' });
  }

  // 3. Contact Person 2 (Partner / Manager)
  const cp2Phones = dedupePhones([
    party.contact_mobile_2_1,
    party.contact_mobile_2_2,
    party.contact_alt_mobile_2_1,
    party.contact_alt_mobile_2_2,
  ], seenKeys);
  const cp2Name = String(party.contact_person_name_2 || '').trim();
  if (cp2Phones.length > 0 || (includeEmptyName && cp2Name)) {
    entries.push({ tag: 'CP2', name: cp2Name || 'Partner / Manager', phones: cp2Phones, color: '#f59e0b' });
  }

  // 4. Contact Person 3 (Accounts / Ops)
  const cp3Phones = dedupePhones([
    party.contact_mobile_3_1,
    party.contact_mobile_3_2,
    party.contact_alt_mobile_3_1,
    party.contact_alt_mobile_3_2,
  ], seenKeys);
  const cp3Name = String(party.contact_person_name_3 || '').trim();
  if (cp3Phones.length > 0 || (includeEmptyName && cp3Name)) {
    entries.push({ tag: 'CP3', name: cp3Name || 'Accounts / Ops', phones: cp3Phones, color: '#8b5cf6' });
  }

  // Fallback: any leftover unique numbers from party_contacts[] / phone / mobile / lead
  const extraCandidates = [];
  if (Array.isArray(party.party_contacts)) {
    for (const c of party.party_contacts) {
      if (!c) continue;
      if (c.primary_mobile) extraCandidates.push(c.primary_mobile);
      if (c.alt_mobile) extraCandidates.push(c.alt_mobile);
      if (c.phone) extraCandidates.push(c.phone);
      if (c.mobile) extraCandidates.push(c.mobile);
    }
  }
  const extraPhones = dedupePhones([
    party.phone,
    party.mobile,
    party.lead?.phone,
    party.lead?.mobile,
    ...extraCandidates,
  ], seenKeys);
  if (extraPhones.length > 0) {
    if (bizEntry) {
      bizEntry.phones.push(...extraPhones);
    } else {
      entries.unshift({ tag: 'Biz', name: 'Office', phones: extraPhones, color: '#38bdf8' });
    }
  }

  return entries;
}

export function extractAllPartyPhones(party) {
  if (!party) return [];
  const entries = buildPartyContactEntries(party);
  return entries.flatMap(e => e.phones);
}

export function getPartyContactGroupPhones(party, group) {
  if (!party) return [];
  if (group === 'BIZ') {
    return dedupePhones([
      party.biz_contact_no_1,
      party.biz_contact_no_2,
      party.biz_alt_no_1,
      party.biz_alt_no_2,
      party.primary_mobile,
    ]);
  }
  if (group === 'CP1') {
    return dedupePhones([
      party.contact_mobile_1_1,
      party.primary_mobile,
      party.contact_mobile_1_2,
      party.contact_alt_mobile_1_1,
      party.contact_alt_mobile_1_2,
    ]);
  }
  if (group === 'CP2') {
    return dedupePhones([
      party.contact_mobile_2_1,
      party.contact_mobile_2_2,
      party.contact_alt_mobile_2_1,
      party.contact_alt_mobile_2_2,
    ]);
  }
  if (group === 'CP3') {
    return dedupePhones([
      party.contact_mobile_3_1,
      party.contact_mobile_3_2,
      party.contact_alt_mobile_3_1,
      party.contact_alt_mobile_3_2,
    ]);
  }
  return extractAllPartyPhones(party);
}
