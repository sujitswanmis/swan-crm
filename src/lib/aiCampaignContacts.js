/**
 * Pure mapping & normalization helpers for AI Voice Call Center campaign contacts.
 * Keeps Business / Firm Name, Contact Person (CP1/CP2/CP3) Names, and labeled
 * Business vs CP phone/email contacts strictly separated without duplicating firm
 * names into contact person names.
 */

export const LEAD_DETAIL_SELECT_COLUMNS = [
  'id',
  'created_at',
  'updated_at',
  'lead_ref_id',
  'lead_date',
  'name',
  'company',
  'cp1_name',
  'cp2_name',
  'cp3_name',
  'phone',
  'business_contact_1',
  'business_contact_2',
  'business_alt_1',
  'business_alt_2',
  'business_email_1',
  'business_email_2',
  'business_alt_email_1',
  'business_alt_email_2',
  'cp1_mobile_1',
  'cp1_mobile_2',
  'cp1_alt_1',
  'cp1_alt_2',
  'email',
  'cp1_email_2',
  'cp2_mobile_1',
  'cp2_mobile_2',
  'cp2_alt_1',
  'cp2_alt_2',
  'cp2_email_1',
  'cp2_email_2',
  'cp3_mobile_1',
  'cp3_mobile_2',
  'cp3_alt_1',
  'cp3_alt_2',
  'cp3_email_1',
  'cp3_email_2',
  'state_name',
  'district_name',
  'city_name',
  'tehsil_name',
  'block_name',
  'pin_code',
  'address',
  'requirement',
  'investment',
  'buying_timeline',
  'status',
  'client_status',
  'priority',
  'source',
  'source_name',
  'our_company',
  'business_type',
  'business_gst',
  'assigned_to',
  'entry_by',
  'follow_up_date',
].join(', ');

export function digitsOnly(val) {
  return String(val || '').replace(/\D/g, '');
}

export function phoneKey(val) {
  const d = digitsOnly(val);
  return d.length >= 10 ? d.slice(-10) : d;
}

export function extractValidMobiles(raw) {
  const text = String(raw || '').trim();
  if (!text) return [];
  // Split delimited lists (e.g. "9876543210 | 9812345678" from CRM AIO export)
  const parts = text.split(/[|,;\n/]+/).map((p) => p.trim()).filter(Boolean);
  const out = [];
  const seen = new Set();
  for (const part of parts) {
    // Reject masked strings containing '*'
    if (part.includes('*')) continue;
    const digits = digitsOnly(part);
    if (digits.length < 10 || digits.length > 15) continue;
    const pk = digits.slice(-10);
    if (!seen.has(pk)) {
      seen.add(pk);
      out.push(part);
    }
  }
  return out;
}

export function pickValidMobile(...candidates) {
  for (const cand of candidates) {
    const valid = extractValidMobiles(cand);
    if (valid.length > 0) return valid[0];
  }
  return '';
}

export function cleanPersonName(val) {
  const text = String(val || '').trim();
  if (!text) return '';
  if (/^(?:null|undefined|n\/?a|none|unnamed lead|contact person|unknown|-+|—)$/i.test(text)) {
    return '';
  }
  return text;
}

export function cleanFirmName(val) {
  const text = String(val || '').trim();
  if (!text) return '';
  if (/^(?:null|undefined|n\/?a|none|-+|—)$/i.test(text)) {
    return '';
  }
  return text;
}

export function formatLeadStage(rawStatus) {
  const raw = String(rawStatus || '').trim();
  if (!raw) return '';
  if (raw.includes('>')) {
    const parts = raw.split('>').map((s) => s.trim()).filter(Boolean);
    return parts[parts.length - 1] || raw;
  }
  return raw;
}

export function formatLeadStageBreadcrumb(rawStatus) {
  const raw = String(rawStatus || '').trim();
  if (!raw) return '';
  if (raw.includes('>')) {
    const cleaned = raw.replace(/^\d+;\d+>/, '');
    const parts = cleaned.split('>').map((s) => s.trim()).filter(Boolean);
    return parts.join(' • ');
  }
  return raw;
}

function collectLabeledPhones(entries) {
  const list = [];
  const seen = new Set();
  for (const { label, value, group } of entries) {
    const validList = extractValidMobiles(value);
    for (const num of validList) {
      const pk = phoneKey(num);
      if (!pk || seen.has(pk)) continue;
      seen.add(pk);
      list.push({ label, number: num, key: pk, group });
    }
  }
  return list;
}

function collectUniqueEmails(candidates) {
  const out = [];
  const seen = new Set();
  for (const raw of candidates) {
    const parts = String(raw || '').split(/[|,;\n]+/).map((s) => s.trim()).filter(Boolean);
    for (const email of parts) {
      const lower = email.toLowerCase();
      if (!lower.includes('@') || seen.has(lower)) continue;
      seen.add(lower);
      out.push(email);
    }
  }
  return out;
}

export function extractLeadContacts(l = {}) {
  const allContacts = collectLabeledPhones([
    { label: 'CP1 Mobile 1', value: l.phone, group: 'cp' },
    { label: 'Business Contact 1', value: l.business_contact_1, group: 'business' },
    { label: 'CP1 Mobile 1 (Alt Col)', value: l.cp1_mobile_1, group: 'cp' },
    { label: 'Business Contact 2', value: l.business_contact_2, group: 'business' },
    { label: 'CP1 Mobile 2', value: l.cp1_mobile_2, group: 'cp' },
    { label: 'CP2 Mobile 1', value: l.cp2_mobile_1, group: 'cp' },
    { label: 'CP2 Mobile 2', value: l.cp2_mobile_2, group: 'cp' },
    { label: 'CP3 Mobile 1', value: l.cp3_mobile_1, group: 'cp' },
    { label: 'CP3 Mobile 2', value: l.cp3_mobile_2, group: 'cp' },
    { label: 'Business Alt 1', value: l.business_alt_1, group: 'business' },
    { label: 'Business Alt 2', value: l.business_alt_2, group: 'business' },
    { label: 'CP1 Alt 1', value: l.cp1_alt_1, group: 'cp' },
    { label: 'CP1 Alt 2', value: l.cp1_alt_2, group: 'cp' },
    { label: 'CP2 Alt 1', value: l.cp2_alt_1, group: 'cp' },
    { label: 'CP2 Alt 2', value: l.cp2_alt_2, group: 'cp' },
    { label: 'CP3 Alt 1', value: l.cp3_alt_1, group: 'cp' },
    { label: 'CP3 Alt 2', value: l.cp3_alt_2, group: 'cp' },
  ]);

  const businessContacts = allContacts.filter((c) => c.group === 'business');
  const cpContacts = allContacts.filter((c) => c.group === 'cp');

  const businessEmails = collectUniqueEmails([
    l.business_email_1,
    l.business_email_2,
    l.business_alt_email_1,
    l.business_alt_email_2,
  ]);
  const cpEmails = collectUniqueEmails([
    l.email,
    l.cp1_email_2,
    l.cp2_email_1,
    l.cp2_email_2,
    l.cp3_email_1,
    l.cp3_email_2,
  ]);

  return {
    allContacts,
    businessContacts,
    cpContacts,
    businessEmails,
    cpEmails,
    primaryMobile: allContacts[0]?.number || '',
    primaryMobileLabel: allContacts[0]?.label || '',
  };
}

export function mapLeadRow(l, existingPhones = new Set()) {
  const contacts = extractLeadContacts(l);
  const companyName = cleanFirmName(l.company);
  let cp1Name = cleanPersonName(l.name) || cleanPersonName(l.cp1_name);
  const cp2Name = cleanPersonName(l.cp2_name);
  const cp3Name = cleanPersonName(l.cp3_name);

  // Guard: if legacy import put exact same firm name into `name` while `company` matches,
  // avoid showing duplicate firm name as CP1 unless there is no companyName.
  const cpNames = [cp1Name, cp2Name, cp3Name].filter(Boolean);
  const primaryCpName = cp1Name || cp2Name || cp3Name || '';

  const stageLabel = formatLeadStage(l.status);
  const stageBreadcrumb = formatLeadStageBreadcrumb(l.status);
  const primaryKey = phoneKey(contacts.primaryMobile);
  const alreadyInCampaign = Boolean(
    (primaryKey && existingPhones.has(primaryKey)) ||
    contacts.allContacts.some((c) => existingPhones.has(c.key))
  );

  const contactPersons = [];
  if (cp1Name || l.phone || l.cp1_mobile_1 || l.cp1_mobile_2 || l.email) {
    contactPersons.push({
      slot: 'CP1',
      name: cp1Name,
      phones: extractValidMobiles([l.phone, l.cp1_mobile_1, l.cp1_mobile_2, l.cp1_alt_1, l.cp1_alt_2].filter(Boolean).join('|')),
      emails: collectUniqueEmails([l.email, l.cp1_email_2]),
    });
  }
  if (cp2Name || l.cp2_mobile_1 || l.cp2_mobile_2 || l.cp2_email_1) {
    contactPersons.push({
      slot: 'CP2',
      name: cp2Name,
      phones: extractValidMobiles([l.cp2_mobile_1, l.cp2_mobile_2, l.cp2_alt_1, l.cp2_alt_2].filter(Boolean).join('|')),
      emails: collectUniqueEmails([l.cp2_email_1, l.cp2_email_2]),
    });
  }
  if (cp3Name || l.cp3_mobile_1 || l.cp3_mobile_2 || l.cp3_email_1) {
    contactPersons.push({
      slot: 'CP3',
      name: cp3Name,
      phones: extractValidMobiles([l.cp3_mobile_1, l.cp3_mobile_2, l.cp3_alt_1, l.cp3_alt_2].filter(Boolean).join('|')),
      emails: collectUniqueEmails([l.cp3_email_1, l.cp3_email_2]),
    });
  }

  return {
    id: l.id,
    lead_id: l.id,
    lead_ref_id: String(l.lead_ref_id || '').trim(),
    lead_date: String(l.lead_date || '').trim(),
    // Strictly keep `name` = Contact Person name (never copy Business Name into it)
    name: primaryCpName,
    cp1_name: cp1Name,
    cp2_name: cp2Name,
    cp3_name: cp3Name,
    cp_names: cpNames,
    contact_persons: contactPersons,
    company_name: companyName,
    business_type: String(l.business_type || '').trim(),
    business_gst: String(l.business_gst || '').trim(),
    mobile: contacts.primaryMobile,
    mobile_label: contacts.primaryMobileLabel,
    business_contacts: contacts.businessContacts,
    cp_contacts: contacts.cpContacts,
    all_contacts: contacts.allContacts,
    business_emails: contacts.businessEmails,
    cp_emails: contacts.cpEmails,
    state: String(l.state_name || '').trim(),
    district: String(l.district_name || '').trim(),
    city: String(l.city_name || '').trim(),
    tehsil: String(l.tehsil_name || '').trim(),
    block: String(l.block_name || '').trim(),
    pin_code: String(l.pin_code || '').trim(),
    address: String(l.address || '').trim(),
    product_interest: String(l.requirement || '').trim(),
    investment: String(l.investment || '').trim(),
    buying_timeline: String(l.buying_timeline || '').trim(),
    stage: stageLabel,
    stage_breadcrumb: stageBreadcrumb,
    raw_status: String(l.status || '').trim(),
    client_status: String(l.client_status || '').trim(),
    priority: String(l.priority || '').trim(),
    our_company: String(l.our_company || '').trim(),
    source: String(l.source || '').trim(),
    source_name: String(l.source_name || '').trim(),
    assigned_to: String(l.assigned_to || '').trim(),
    entry_by: String(l.entry_by || '').trim(),
    follow_up_date: l.follow_up_date || null,
    custom_1: stageLabel || String(l.status || '').trim(),
    custom_2: String(l.our_company || '').trim(),
    custom_3: String(l.source_name || l.source || l.business_type || '').trim(),
    source_type: 'leads',
    created_at: l.created_at || null,
    hasValidMobile: Boolean(contacts.primaryMobile),
    alreadyInCampaign,
  };
}

export function mapCallContactRow(r, groupNamesByContact = new Map(), existingPhones = new Set()) {
  const allContacts = collectLabeledPhones([
    { label: 'Primary Mobile', value: r.mobile, group: 'cp' },
    { label: 'Alternate Mobile', value: r.alternate, group: 'cp' },
  ]);
  const mobile = allContacts[0]?.number || '';
  const details = r.details && typeof r.details === 'object' ? r.details : {};
  const firmOrDept = cleanFirmName(
    details.firm_name || details.company || details.company_name || details.designation || details.department || ''
  );
  const groupNames = groupNamesByContact.get(String(r.id)) || [];
  const pk = phoneKey(mobile);
  return {
    id: r.id,
    source_contact_id: r.id,
    name: cleanPersonName(r.name),
    cp1_name: cleanPersonName(r.name),
    cp_names: cleanPersonName(r.name) ? [cleanPersonName(r.name)] : [],
    mobile,
    mobile_label: allContacts[0]?.label || '',
    all_contacts: allContacts,
    business_contacts: [],
    cp_contacts: allContacts,
    company_name: firmOrDept,
    branch_code: String(r.branch_code || '').trim(),
    scope: String(r.scope || 'shared'),
    groups: groupNames,
    details,
    state: String(details.state || details.state_name || '').trim(),
    district: String(details.district || details.district_name || details.city || '').trim(),
    business_emails: collectUniqueEmails([details.email]),
    cp_emails: [],
    custom_1: String(r.branch_code || '').trim(),
    custom_2: groupNames.join(', '),
    custom_3: String(r.scope || 'shared'),
    source_type: 'contact_list',
    hasValidMobile: Boolean(mobile),
    alreadyInCampaign: Boolean((pk && existingPhones.has(pk)) || allContacts.some((c) => existingPhones.has(c.key))),
  };
}

export function normalizeRawRecordKeys(raw) {
  const norm = {};
  if (!raw || typeof raw !== 'object') return norm;
  for (const key of Object.keys(raw)) {
    const lower = String(key).toLowerCase().trim();
    const compact = lower.replace(/[^a-z0-9]/g, '');
    if (norm[lower] === undefined || norm[lower] === '') norm[lower] = raw[key];
    if (compact && (norm[compact] === undefined || norm[compact] === '')) norm[compact] = raw[key];
  }
  return norm;
}

export function mapCsvOrSubmittedContact(raw, defaultSource = 'csv') {
  const norm = normalizeRawRecordKeys(raw);

  // If pre-mapped object from preview modal already has structured arrays, keep them cleanly
  const isPreMappedLeads = norm.source_type === 'leads' || norm.sourcetype === 'leads' || Boolean(norm.lead_id || norm.leadid);

  // Extract phone candidates in priority order across standard + CRM LeadTable CSV export headers
  const mobile = pickValidMobile(
    norm.mobile,
    norm.phone,
    norm.cp1_mobile_1,
    norm.cp1mobile1,
    norm.cp_mobile_in_aio,
    norm.cpmobileinaio,
    norm.cp_mobile,
    norm.cpmobile,
    norm.business_contact_1,
    norm.businesscontact1,
    norm.business_contact_in_aio,
    norm.businesscontactinaio,
    norm.business_contact,
    norm.businesscontact,
    norm.mobile_no,
    norm.mobileno,
    norm.mobile_number,
    norm.mobilenumber,
    norm.phone_no,
    norm.phoneno,
    norm.phone_number,
    norm.phonenumber,
    norm.contact_no,
    norm.contactno,
    norm.contact_number,
    norm.contactnumber,
    norm.contact,
    norm.whatsapp
  );
  const cleanMobile = digitsOnly(mobile);
  if (cleanMobile.length < 10) return null;

  const resolvedCompany = cleanFirmName(
    norm.company_name ||
    norm.companyname ||
    norm.company ||
    norm.business_name ||
    norm.businessname ||
    norm.firm_name ||
    norm.firmname ||
    norm.firm_company ||
    norm.firmcompany ||
    norm.firm ||
    norm.organization ||
    ''
  );

  // Support `CP Name in AIO` ("Ramesh | Suresh") without duplicating company_name into name
  const rawCpText =
    norm.cp1_name ||
    norm.cp1name ||
    norm.cp_name_in_aio ||
    norm.cpnameinaio ||
    norm.cp_name ||
    norm.cpname ||
    norm.contact_person ||
    norm.contactperson ||
    norm.contact_person_name ||
    norm.contactpersonname ||
    norm.person_name ||
    norm.personname ||
    norm.customer_name ||
    norm.customername ||
    norm.name ||
    '';
  const firstCpPart = String(rawCpText || '').split(/[|\n]+/)[0] || '';
  const resolvedName = cleanPersonName(firstCpPart);

  const rawStage = String(
    norm.stage ||
    norm.lead_status ||
    norm.leadstatus ||
    norm.status ||
    norm.custom_1 ||
    norm.custom1 ||
    norm.branch_code ||
    norm.branchcode ||
    ''
  ).trim();
  const formattedStage = formatLeadStage(rawStage);

  const resolvedState = String(norm.state || norm.state_name || norm.statename || '').trim();
  const resolvedDistrict = String(
    norm.district || norm.district_name || norm.districtname || norm.city || norm.city_name || norm.cityname || norm.location_name || norm.locationname || norm.location || ''
  ).trim();
  const resolvedInterest = String(
    norm.product_interest || norm.productinterest || norm.requirement || norm.product || norm.interest || ''
  ).trim();
  const resolvedCustom2 = String(
    norm.custom_2 || norm.custom2 || norm.our_company || norm.ourcompany || norm.branch || ''
  ).trim();
  const resolvedCustom3 = String(
    norm.custom_3 || norm.custom3 || norm.source_name || norm.sourcename || (isPreMappedLeads ? norm.source : '') || norm.business_type || norm.businesstype || ''
  ).trim();

  return {
    name: resolvedName || null,
    mobile: cleanMobile,
    company_name: resolvedCompany || null,
    state: resolvedState || null,
    district: resolvedDistrict || null,
    product_interest: resolvedInterest || null,
    custom_1: formattedStage || null,
    custom_2: resolvedCustom2 || null,
    custom_3: resolvedCustom3 || null,
    source_type: String(norm.source_type || norm.sourcetype || defaultSource || 'csv').trim(),
    lead_id: norm.lead_id || norm.leadid || null,
    source_contact_id: norm.source_contact_id || norm.sourcecontactid || null,
  };
}

/**
 * Enrich stored `ai_campaign_contacts` rows with live CRM `leads` and `call_contacts`
 * records so existing imported contacts immediately display accurate Business Name,
 * separated CP Names, labeled Business/CP phone numbers, emails, and full metadata.
 */
export function enrichCampaignContacts(contacts = [], leadsById = new Map(), callContactsById = new Map()) {
  return (contacts || []).map((c) => {
    if (c.lead_id && leadsById.has(String(c.lead_id))) {
      const mapped = mapLeadRow(leadsById.get(String(c.lead_id)));
      return {
        ...c,
        // Override stale/duplicated `name` from earlier imports using live CRM lead fields
        name: mapped.name || null,
        company_name: mapped.company_name || c.company_name || null,
        state: mapped.state || c.state || null,
        district: mapped.district || c.district || null,
        product_interest: mapped.product_interest || c.product_interest || null,
        custom_1: mapped.stage || c.custom_1 || null,
        custom_2: mapped.our_company || c.custom_2 || null,
        custom_3: mapped.source_name || mapped.source || c.custom_3 || null,
        lead_details: mapped,
      };
    }

    if (c.source_contact_id && callContactsById.has(String(c.source_contact_id))) {
      const cc = callContactsById.get(String(c.source_contact_id));
      const mapped = mapCallContactRow(cc);
      return {
        ...c,
        name: mapped.name || c.name || null,
        company_name: mapped.company_name || c.company_name || null,
        contact_details: mapped,
      };
    }

    return {
      ...c,
      custom_1: formatLeadStage(c.custom_1) || c.custom_1 || null,
    };
  });
}
