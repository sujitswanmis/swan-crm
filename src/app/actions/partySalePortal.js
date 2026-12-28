'use server';

import { createClient } from '@supabase/supabase-js';
import fs from 'fs/promises';
import path from 'path';
import { randomUUID } from 'crypto';
import { createClient as createSessionClient } from '@/utils/supabase/server';
import { getSubItemPermissions } from '@/utils/permissionUtils';
import { calculateWarrantyStatus } from '@/utils/warrantyUtils';
import { createPartySaleToken, generateFourDigitPin, isPartyActiveForPortal } from '@/lib/partySaleToken';
import { createEndCustomer, getEndCustomers } from '@/app/actions/endCustomers';
import { logAuditAction } from '@/app/actions/audit';
import { partyCode, endCustomerDealerCompany } from '@/utils/endCustomerTransfer';

const PORTAL_FILE_PATH = path.join(process.cwd(), 'src', 'config', 'dealer_sale_portal.json');

const KNOWN_TENANTS = [
  { code: 'TNT00001', id: '0a37b8e8-1c28-4e19-8891-951fc3f8f8af', name: 'SuPuja Creations' },
  { code: 'TNT00002', id: '00000000-0000-0000-0000-000000000001', name: 'New Swan Group' },
  { code: 'TNT00003', id: '922d3e72-6588-457f-a562-4f1bdbf10d98', name: 'Testing New Swan Group' }
];

let portalWriteQueue = Promise.resolve();
function withPortalWrite(task) {
  const result = portalWriteQueue.then(task);
  portalWriteQueue = result.catch(() => {});
  return result;
}

function getAdminClient() {
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) return null;
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
}

function getISTTimestamp() {
  const now = new Date();
  const ist = new Date(now.getTime() + 5.5 * 60 * 60 * 1000);
  return ist.toISOString().replace('Z', '+05:30');
}

const missingTable = error => ['42P01', 'PGRST205'].includes(error?.code);

async function readLocalPortal() {
  try {
    const raw = await fs.readFile(PORTAL_FILE_PATH, 'utf-8');
    const parsed = JSON.parse(raw || '{}');
    return {
      links: parsed?.links && typeof parsed.links === 'object' ? parsed.links : {},
      submissions: parsed?.submissions && typeof parsed.submissions === 'object' ? parsed.submissions : {}
    };
  } catch (err) {
    if (err.code === 'ENOENT') return { links: {}, submissions: {} };
    return { links: {}, submissions: {} };
  }
}

async function writeLocalPortal(data) {
  await fs.mkdir(path.dirname(PORTAL_FILE_PATH), { recursive: true });
  await fs.writeFile(PORTAL_FILE_PATH, JSON.stringify(data, null, 2), 'utf-8');
}

async function resolveTenantInfo(db, rawValue) {
  const raw = String(rawValue || '').trim();
  const known = KNOWN_TENANTS.find(t =>
    [t.code, t.id, t.name].some(alias => alias.toLowerCase() === raw.toLowerCase())
  );
  if (known) return known;
  if (db && raw) {
    const field = /^TNT\d{5,}$/i.test(raw) ? 'tenant_code' : /^[0-9a-f-]{36}$/i.test(raw) ? 'id' : null;
    if (field) {
      const { data } = await db.from('tenants').select('id,tenant_code,name').eq(field, raw).maybeSingle();
      if (data?.tenant_code) return { id: data.id, code: data.tenant_code, name: data.name || data.tenant_code };
    }
  }
  if (/^TNT\d+$/i.test(raw)) return { id: raw, code: raw.toUpperCase(), name: raw.toUpperCase() };
  return KNOWN_TENANTS[1];
}

async function requirePartyPortalAccess(tenantId, operation = 'view') {
  const db = getAdminClient();
  const session = await createSessionClient();
  const { data: { user } } = await session.auth.getUser();
  if (!user) throw new Error('Please sign in again.');

  let role = null;
  if (db) {
    const { data, error } = await db.from('user_roles').select('*').eq('user_id', user.id).maybeSingle();
    if (error || !data || data.is_approved === false) throw new Error('Could not verify workspace access.');
    role = data;
  }

  const roleLower = String(role?.role || '').trim().toLowerCase();
  const isAdminOrMaster = ['masteradmin', 'master_admin', 'admin', 'tenant_admin'].includes(roleLower) || role?.module_access?.is_master_admin === true;
  const chDir = getSubItemPermissions(role?.module_access, role?.role, 'channel_ops', 'end_customers');
  const chApp = getSubItemPermissions(role?.module_access, role?.role, 'channel_ops', 'end_customer_approvals');
  const chLinks = getSubItemPermissions(role?.module_access, role?.role, 'channel_ops', 'end_customer_party_links');
  const chTracker = getSubItemPermissions(role?.module_access, role?.role, 'channel_ops', 'end_customer_daily_tracker');
  const pt = getSubItemPermissions(role?.module_access, role?.role, 'party', 'end_customers');

  if (!isAdminOrMaster) {
    if (operation === 'view' && !(chDir.view || chApp.view || chLinks.view || chTracker.view || pt.view)) {
      throw new Error('You do not have permission to view Party Sale Portal.');
    }
    if (operation === 'manage' && !(chLinks.edit || chLinks.add)) {
      throw new Error('You do not have permission to manage Party Sale links.');
    }
    if (operation === 'approve' && !(chApp.edit || chApp.add)) {
      throw new Error('You do not have permission to approve or reject party submissions.');
    }
  }

  const tenant = await resolveTenantInfo(db, tenantId);
  const actorName =
    role?.employee_name ||
    role?.full_name ||
    role?.name ||
    role?.emp_name ||
    user.user_metadata?.full_name ||
    user.user_metadata?.emp_name ||
    (user.email ? user.email.split('@')[0] : 'Admin');

  return { db, tenant, actorName: String(actorName).trim(), isAdminOrMaster };
}

function extractPartyPhones(party) {
  if (!party || typeof party !== 'object') return [];
  let parsedBiz = {};
  if (typeof party.business_nature === 'string' && party.business_nature.trim().startsWith('{')) {
    try { parsedBiz = JSON.parse(party.business_nature) || {}; } catch (_) {}
  } else if (party.business_nature && typeof party.business_nature === 'object') {
    parsedBiz = party.business_nature;
  }
  const candidates = [
    party.biz_contact_no_1,
    party.primary_mobile,
    party.mobile,
    party.contact_mobile_1_1,
    party.phone,
    party.meta?.biz_contact_no_1,
    party.meta?.contact_mobile_1_1,
    party.meta?.primary_mobile,
    parsedBiz.biz_contact_no_1,
    parsedBiz.contact_mobile_1_1
  ];
  const seen = new Set();
  const out = [];
  for (const val of candidates) {
    const raw = String(val || '').trim();
    const digits = raw.replace(/\D/g, '');
    if (digits.length >= 10 && !seen.has(digits.slice(-10))) {
      seen.add(digits.slice(-10));
      out.push(raw);
    }
  }
  return out;
}

async function lookupPartyPhonesById(db, partyId) {
  if (!db || !partyId) return [];
  try {
    const { data, error } = await db
      .from('party_master')
      .select('primary_mobile, business_nature, meta')
      .eq('id', partyId)
      .maybeSingle();
    if (error || !data) return [];
    return extractPartyPhones(data);
  } catch (_) {
    return [];
  }
}

function attachSignedUrl(linkRow) {
  if (!linkRow) return null;
  try {
    const token = createPartySaleToken({
      tenantId: linkRow.tenant_id,
      partyId: linkRow.party_id,
      tokenVersion: linkRow.token_version || 1
    });
    return {
      ...linkRow,
      token,
      relativeUrl: `/party-sale?t=${encodeURIComponent(token)}`
    };
  } catch {
    return { ...linkRow, token: '', relativeUrl: '' };
  }
}

async function fetchTenantLinks(db, tenantCode) {
  let dbRows = null;
  if (db) {
    const { data, error } = await db
      .from('party_sale_links')
      .select('*')
      .eq('tenant_id', tenantCode)
      .order('updated_at', { ascending: false });
    if (!error && Array.isArray(data)) dbRows = data;
    else if (error && !missingTable(error)) throw new Error('Could not load Party Sale links.');
  }
  const local = await readLocalPortal();
  const localRows = Array.isArray(local.links[tenantCode]) ? local.links[tenantCode] : [];
  if (dbRows === null) return localRows;
  // Merge local-only pin_reset_requested_at if DB row is missing it
  const localByParty = new Map(localRows.map(r => [String(r.party_id), r]));
  const seen = new Set();
  const merged = dbRows.map(row => {
    seen.add(String(row.party_id));
    const localMatch = localByParty.get(String(row.party_id));
    return {
      ...row,
      pin_reset_requested_at: row.pin_reset_requested_at || localMatch?.pin_reset_requested_at || null
    };
  });
  for (const localRow of localRows) {
    if (!seen.has(String(localRow.party_id))) merged.push(localRow);
  }
  return merged;
}

async function fetchTenantSubmissions(db, tenantCode) {
  let dbRows = null;
  if (db) {
    const all = [];
    for (let offset = 0; ; offset += 1000) {
      const { data, error } = await db
        .from('end_customer_pending_submissions')
        .select('*')
        .eq('tenant_id', tenantCode)
        .order('created_at', { ascending: false })
        .range(offset, offset + 999);
      if (error) {
        if (missingTable(error)) { dbRows = null; break; }
        throw new Error('Could not load pending party submissions.');
      }
      if (!Array.isArray(data) || data.length === 0) break;
      all.push(...data);
      if (data.length < 1000) break;
    }
    if (all.length > 0 || dbRows !== null) dbRows = all;
  }
  const local = await readLocalPortal();
  const localRows = Array.isArray(local.submissions[tenantCode]) ? local.submissions[tenantCode] : [];
  if (dbRows === null) return localRows;
  const byId = new Map(dbRows.map(r => [r.id, r]));
  for (const row of localRows) {
    if (!byId.has(row.id)) byId.set(row.id, row);
  }
  return Array.from(byId.values()).sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
}

async function saveLinkRow(db, tenantCode, row) {
  let dbSaved = false;
  if (db) {
    const { error } = await db
      .from('party_sale_links')
      .upsert([row], { onConflict: 'tenant_id,party_id' });
    if (!error) dbSaved = true;
    else if (!missingTable(error)) {
      throw new Error('Party Sale link could not be saved.');
    }
  }
  await withPortalWrite(async () => {
    const local = await readLocalPortal();
    const list = Array.isArray(local.links[tenantCode]) ? local.links[tenantCode] : [];
    const idx = list.findIndex(r => String(r.party_id) === String(row.party_id));
    if (idx !== -1) list[idx] = row;
    else list.unshift(row);
    local.links[tenantCode] = list;
    await writeLocalPortal(local);
  });
  return dbSaved;
}

async function updateSubmissionRow(db, tenantCode, submissionId, updates) {
  let dbUpdated = false;
  if (db) {
    const { data, error } = await db
      .from('end_customer_pending_submissions')
      .update(updates)
      .eq('id', submissionId)
      .eq('tenant_id', tenantCode)
      .select()
      .maybeSingle();
    if (!error && data) dbUpdated = true;
    else if (error && !missingTable(error)) {
      throw new Error('Submission status could not be updated.');
    }
  }
  let updatedLocal = null;
  await withPortalWrite(async () => {
    const local = await readLocalPortal();
    const list = Array.isArray(local.submissions[tenantCode]) ? local.submissions[tenantCode] : [];
    const idx = list.findIndex(r => r.id === submissionId);
    if (idx !== -1) {
      list[idx] = { ...list[idx], ...updates };
      updatedLocal = list[idx];
      local.submissions[tenantCode] = list;
      await writeLocalPortal(local);
    }
  });
  return dbUpdated || Boolean(updatedLocal);
}

/**
 * 1. GET ALL LINKS & SUBMISSIONS FOR TENANT
 */
export async function getPartySalePortalOverview(tenantId) {
  try {
    const { db, tenant } = await requirePartyPortalAccess(tenantId, 'view');
    const [links, submissions] = await Promise.all([
      fetchTenantLinks(db, tenant.code),
      fetchTenantSubmissions(db, tenant.code)
    ]);
    return {
      success: true,
      tenantCode: tenant.code,
      workspaceName: tenant.name,
      links: links.map(attachSignedUrl),
      submissions: submissions.map(s => ({
        ...s,
        warranty_info: calculateWarrantyStatus(s.purchase_date, s.warranty_months || 12)
      }))
    };
  } catch (error) {
    return { success: false, error: error.message || 'Could not load Party Sale Portal data.' };
  }
}

/**
 * 2. MANAGE SINGLE PARTY SALE LINK (generate / regenerate / enable / disable / reset_pin / dismiss_pin_request)
 */
export async function managePartySaleLink(party, tenantId, options = {}) {
  try {
    const { action = 'generate', customPin = '' } = options || {};
    const { db, tenant, actorName } = await requirePartyPortalAccess(tenantId, 'manage');
    const partyId = String(party?.id || party?.party_id || '').trim();
    if (!partyId) return { success: false, error: 'Valid Party ID is required.' };

    if (['generate', 'enable', 'regenerate'].includes(action) && !isPartyActiveForPortal(party)) {
      return { success: false, error: 'Party must be Active in Party Master (S08) to generate or enable a Party Sale link.' };
    }

    const existingLinks = await fetchTenantLinks(db, tenant.code);
    const existing = existingLinks.find(r => String(r.party_id) === partyId) || null;
    const now = getISTTimestamp();
    const resolvedCode = partyCode(party) || existing?.party_code || '';
    const resolvedName = party?.firm_name || party?.legal_name || party?.name || existing?.party_name || 'Party';
    const resolvedType = party?.party_type || existing?.party_type || 'Dealer';
    const resolvedCompany = party?.our_company || party?.meta?.our_company || existing?.our_company || endCustomerDealerCompany(party);

    let nextRow;
    if (action === 'generate') {
      if (existing) {
        return { success: true, link: attachSignedUrl(existing), alreadyExists: true };
      }
      nextRow = {
        id: `psl_${randomUUID()}`,
        tenant_id: tenant.code,
        party_id: partyId,
        party_code: resolvedCode,
        party_name: resolvedName,
        party_type: resolvedType,
        our_company: resolvedCompany,
        token_version: 1,
        history_pin: /^\d{4}$/.test(String(customPin).trim()) ? String(customPin).trim() : generateFourDigitPin(),
        is_active: true,
        pin_reset_requested_at: null,
        created_by: actorName,
        updated_by: actorName,
        created_at: now,
        updated_at: now
      };
    } else {
      if (!existing) return { success: false, error: 'Generate a link first for this party.' };
      nextRow = {
        ...existing,
        party_code: resolvedCode,
        party_name: resolvedName,
        party_type: resolvedType,
        our_company: resolvedCompany,
        updated_by: actorName,
        updated_at: now
      };
      if (action === 'regenerate') {
        nextRow.token_version = (Number(existing.token_version) || 1) + 1;
        nextRow.is_active = true;
      } else if (action === 'disable') {
        nextRow.is_active = false;
      } else if (action === 'enable') {
        nextRow.is_active = true;
      } else if (action === 'reset_pin') {
        const cleanPin = String(customPin || '').trim();
        if (cleanPin && !/^\d{4}$/.test(cleanPin)) {
          return { success: false, error: 'PIN must be exactly 4 digits (e.g. 4829).' };
        }
        nextRow.history_pin = cleanPin || generateFourDigitPin();
        nextRow.pin_reset_requested_at = null;
      } else if (action === 'dismiss_pin_request') {
        nextRow.pin_reset_requested_at = null;
      } else {
        return { success: false, error: 'Unsupported link action.' };
      }
    }

    await saveLinkRow(db, tenant.code, nextRow);

    try {
      await logAuditAction(
        `Party Sale Link: ${action}`,
        `${action} Party Sale link for "${resolvedName}" [${resolvedCode || partyId}] by ${actorName}`
      );
    } catch (_) {}

    const signedLink = attachSignedUrl(nextRow);

    if (['generate', 'regenerate', 'reset_pin'].includes(action)) {
      try {
        let partyPhones = extractPartyPhones(party);
        if (partyPhones.length === 0) partyPhones = await lookupPartyPhonesById(db, partyId);
        const baseUrl = String(process.env.NEXT_PUBLIC_APP_URL || process.env.NEXT_PUBLIC_SITE_URL || '').replace(/\/$/, '');
        const relPath = signedLink?.relativeUrl || '';
        const portalUrl = baseUrl && relPath ? `${baseUrl}${relPath}` : relPath;
        if (partyPhones.length > 0) {
          const { triggerWhatsappAutomationForModule } = await import('@/app/actions/whatsapp');
          await triggerWhatsappAutomationForModule({
            moduleId: 'end_customers',
            stageName: action === 'reset_pin' ? 'Party Sale PIN Reset' : 'Party Sale Portal Link / PIN Sent',
            company: resolvedCompany || tenant.code,
            entityId: resolvedCode || partyId,
            recipientPhones: partyPhones,
            recipientPhoneMap: {
              linked_party_master: partyPhones,
              end_customer_p1: partyPhones,
              end_customer_p2: partyPhones,
              end_customer_all: partyPhones
            },
            templateParams: [
              resolvedName,
              partyPhones[0] || '',
              resolvedCode || partyId,
              portalUrl,
              nextRow.history_pin || '',
              resolvedType || 'Dealer',
              tenant.name || ''
            ],
            recipientName: resolvedName
          });
        }
      } catch (_) {}
    }

    return { success: true, link: signedLink };
  } catch (error) {
    return { success: false, error: error.message || 'Could not update Party Sale link.' };
  }
}

/**
 * 3. BULK GENERATE LINKS FOR ALL ACTIVE PARTIES WITHOUT A LINK
 */
export async function bulkGeneratePartySaleLinks(partiesList = [], tenantId) {
  try {
    const { db, tenant, actorName } = await requirePartyPortalAccess(tenantId, 'manage');
    if (!Array.isArray(partiesList) || partiesList.length === 0) {
      return { success: false, error: 'No parties provided for bulk link generation.' };
    }
    const existingLinks = await fetchTenantLinks(db, tenant.code);
    const existingIds = new Set(existingLinks.map(l => String(l.party_id)));
    const now = getISTTimestamp();
    const created = [];

    for (const party of partiesList) {
      const pid = String(party?.id || '').trim();
      if (!pid || existingIds.has(pid) || !isPartyActiveForPortal(party)) continue;
      const row = {
        id: `psl_${randomUUID()}`,
        tenant_id: tenant.code,
        party_id: pid,
        party_code: partyCode(party) || '',
        party_name: party?.firm_name || party?.legal_name || party?.name || 'Party',
        party_type: party?.party_type || 'Dealer',
        our_company: party?.our_company || party?.meta?.our_company || endCustomerDealerCompany(party),
        token_version: 1,
        history_pin: generateFourDigitPin(),
        is_active: true,
        pin_reset_requested_at: null,
        created_by: actorName,
        updated_by: actorName,
        created_at: now,
        updated_at: now
      };
      await saveLinkRow(db, tenant.code, row);
      existingIds.add(pid);
      created.push(attachSignedUrl(row));
    }

    try {
      await logAuditAction(
        'Bulk Generate Party Sale Links',
        `Generated ${created.length} Party Sale links by ${actorName}`
      );
    } catch (_) {}

    return { success: true, createdCount: created.length, links: created };
  } catch (error) {
    return { success: false, error: error.message || 'Bulk link generation failed.' };
  }
}

/**
 * 4. APPROVE (OR EDIT & APPROVE) A PENDING PARTY SUBMISSION
 */
export async function approvePartySubmission(submissionId, tenantId, overrides = null) {
  try {
    if (!submissionId) return { success: false, error: 'Submission ID is required.' };
    const { db, tenant, actorName } = await requirePartyPortalAccess(tenantId, 'approve');
    const submissions = await fetchTenantSubmissions(db, tenant.code);
    const submission = submissions.find(s => s.id === submissionId);
    if (!submission) return { success: false, error: 'Submission not found.' };
    if (submission.status !== 'PENDING') {
      return { success: false, error: `Submission is already ${submission.status}.` };
    }

    const merged = {
      our_company: submission.our_company,
      full_name: submission.full_name,
      mobile_1: submission.mobile_1,
      mobile_2: submission.mobile_2,
      alternate_mobile_1: submission.alternate_mobile_1,
      alternate_mobile_2: submission.alternate_mobile_2,
      email_1: submission.email_1,
      alternate_email_1: submission.alternate_email_1,
      state_name: submission.state_name,
      district_name: submission.district_name,
      pin_code: submission.pin_code,
      landmark: submission.landmark,
      block_area_name: submission.block_area_name,
      full_address: submission.full_address,
      linked_party_id: submission.linked_party_id,
      linked_party_code: submission.linked_party_code,
      linked_party_name: submission.linked_party_name,
      dealer_city_district: submission.dealer_city_district,
      purchase_invoice_no: submission.purchase_invoice_no,
      purchase_date: submission.purchase_date,
      invoice_document_url: submission.invoice_document_url,
      product_id: submission.product_id,
      product_name: submission.product_name,
      chassis_serial_number: submission.chassis_serial_number,
      chassis_plate_photo_url: submission.chassis_plate_photo_url,
      warranty_months: submission.warranty_months || 12,
      ...(overrides && typeof overrides === 'object' ? overrides : {}),
      performed_by: `Approved by ${actorName} (${submission.linked_party_name || 'Party Portal'})`
    };

    // Duplicate chassis check against active End Customers
    const chassis = String(merged.chassis_serial_number || '').trim().toLowerCase();
    if (chassis) {
      const existingCustomers = await getEndCustomers(tenant.code);
      const dup = existingCustomers.find(c => String(c.chassis_serial_number || '').trim().toLowerCase() === chassis);
      if (dup) {
        return {
          success: false,
          error: `Duplicate Chassis No "${merged.chassis_serial_number}" already registered under ${dup.customer_code} (${dup.full_name}).`
        };
      }
    }

    const createRes = await createEndCustomer(merged, tenant.code);
    if (!createRes?.success || !createRes.customer) {
      return { success: false, error: createRes?.error || 'Could not create End Customer record.' };
    }

    const now = getISTTimestamp();
    const updates = {
      status: 'APPROVED',
      our_company: createRes.customer.our_company || merged.our_company,
      full_name: createRes.customer.full_name || merged.full_name,
      mobile_1: createRes.customer.mobile_1 || merged.mobile_1,
      product_name: createRes.customer.product_name || merged.product_name,
      chassis_serial_number: createRes.customer.chassis_serial_number || merged.chassis_serial_number,
      purchase_invoice_no: createRes.customer.purchase_invoice_no || merged.purchase_invoice_no,
      purchase_date: createRes.customer.purchase_date || merged.purchase_date,
      warranty_months: createRes.customer.warranty_months || merged.warranty_months,
      reviewed_by: actorName,
      reviewed_at: now,
      approved_customer_id: createRes.customer.id,
      approved_customer_code: createRes.customer.customer_code,
      rejection_reason: '',
      updated_at: now
    };
    await updateSubmissionRow(db, tenant.code, submissionId, updates);

    try {
      await logAuditAction(
        'Approve Party Sale Submission',
        `Approved ${submission.submission_code} -> ${createRes.customer.customer_code} (${merged.full_name}) from ${submission.linked_party_name}`
      );
    } catch (_) {}

    return {
      success: true,
      customer: createRes.customer,
      submission: { ...submission, ...updates }
    };
  } catch (error) {
    return { success: false, error: error.message || 'Could not approve submission.' };
  }
}

/**
 * 5. BULK APPROVE MULTIPLE PENDING SUBMISSIONS
 */
export async function bulkApprovePartySubmissions(submissionIds = [], tenantId) {
  try {
    if (!Array.isArray(submissionIds) || submissionIds.length === 0) {
      return { success: false, error: 'Select at least one pending submission.' };
    }
    let approvedCount = 0;
    const failed = [];
    for (const id of submissionIds) {
      const res = await approvePartySubmission(id, tenantId);
      if (res.success) approvedCount++;
      else failed.push({ id, error: res.error || 'Failed to approve' });
    }
    return { success: true, approvedCount, failed };
  } catch (error) {
    return { success: false, error: error.message || 'Bulk approval failed.' };
  }
}

/**
 * 7. AUTO-DISABLE PARTY SALE LINK WHEN PARTY LEAVES S08 ACTIVE STATUS
 */
export async function autoDisablePartySaleLink(partyId, tenantId, statusLabel = 'Inactive', updatedBy = 'System') {
  try {
    const pid = String(partyId || '').trim();
    if (!pid) return { success: false, disabled: false };
    const db = getAdminClient();
    const tenant = await resolveTenantInfo(db, tenantId);
    const now = getISTTimestamp();
    const auditLabel = `Auto-disabled (S08: ${statusLabel})`;
    let disabled = false;

    if (db) {
      const { data, error } = await db
        .from('party_sale_links')
        .update({ is_active: false, updated_by: auditLabel, updated_at: now })
        .eq('tenant_id', tenant.code)
        .eq('party_id', pid)
        .select('id')
        .maybeSingle();
      if (!error && data) disabled = true;
    }

    await withPortalWrite(async () => {
      const local = await readLocalPortal();
      const list = Array.isArray(local.links[tenant.code]) ? local.links[tenant.code] : [];
      const idx = list.findIndex(l => String(l.party_id) === pid);
      if (idx !== -1 && list[idx].is_active !== false) {
        list[idx] = { ...list[idx], is_active: false, updated_by: auditLabel, updated_at: now };
        local.links[tenant.code] = list;
        await writeLocalPortal(local);
        disabled = true;
      }
    });

    if (disabled) {
      try {
        await logAuditAction(
          'Auto-Disable Party Sale Link',
          `Auto-disabled Party Sale link for party ${pid} because S08 status changed to "${statusLabel}" by ${updatedBy}`
        );
      } catch (_) {}
    }

    return { success: true, disabled };
  } catch (error) {
    return { success: false, disabled: false, error: error.message };
  }
}

/**
 * 6. REJECT A PENDING SUBMISSION WITH REASON
 */
export async function rejectPartySubmission(submissionId, tenantId, reason = '') {
  try {
    if (!submissionId) return { success: false, error: 'Submission ID is required.' };
    const cleanReason = String(reason || '').trim();
    if (!cleanReason) return { success: false, error: 'Please provide a rejection reason for the party.' };

    const { db, tenant, actorName } = await requirePartyPortalAccess(tenantId, 'approve');
    const submissions = await fetchTenantSubmissions(db, tenant.code);
    const submission = submissions.find(s => s.id === submissionId);
    if (!submission) return { success: false, error: 'Submission not found.' };
    if (submission.status !== 'PENDING') {
      return { success: false, error: `Submission is already ${submission.status}.` };
    }

    const now = getISTTimestamp();
    const updates = {
      status: 'REJECTED',
      rejection_reason: cleanReason.slice(0, 500),
      reviewed_by: actorName,
      reviewed_at: now,
      updated_at: now
    };
    await updateSubmissionRow(db, tenant.code, submissionId, updates);

    try {
      await logAuditAction(
        'Reject Party Sale Submission',
        `Rejected ${submission.submission_code} (${submission.full_name}) from ${submission.linked_party_name}: ${cleanReason}`
      );
    } catch (_) {}

    // Non-blocking WhatsApp Official Automation on Rejection
    try {
      const partyPhones = await lookupPartyPhonesById(db, submission.linked_party_id);
      const p1 = [submission.mobile_1].filter(Boolean);
      const p2 = [submission.mobile_2 || submission.mobile_1].filter(Boolean);
      const all = Array.from(new Set([...partyPhones, submission.mobile_1].filter(Boolean)));
      const defaultPhones = partyPhones.length > 0 ? partyPhones : p1;
      if (all.length > 0) {
        const { triggerWhatsappAutomationForModule } = await import('@/app/actions/whatsapp');
        await triggerWhatsappAutomationForModule({
          moduleId: 'end_customers',
          stageName: 'Party Sale Rejected (Fix & Resubmit)',
          company: submission.our_company || tenant.code,
          entityId: submission.submission_code || submission.id,
          recipientPhones: defaultPhones,
          recipientPhoneMap: {
            linked_party_master: partyPhones,
            end_customer_p1: p1,
            end_customer_p2: p2,
            end_customer_all: all
          },
          templateParams: [
            submission.full_name || 'Customer',
            submission.mobile_1 || '',
            submission.linked_party_name || 'Partner',
            submission.product_name || 'Equipment',
            submission.chassis_serial_number || 'N/A',
            cleanReason,
            submission.submission_code || ''
          ],
          recipientName: submission.linked_party_name || 'Partner'
        });
      }
    } catch (_) {}

    return { success: true, submission: { ...submission, ...updates } };
  } catch (error) {
    return { success: false, error: error.message || 'Could not reject submission.' };
  }
}
