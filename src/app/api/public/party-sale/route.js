import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import fs from 'fs/promises';
import path from 'path';
import { randomUUID } from 'crypto';
import nodemailer from 'nodemailer';
import {
  verifyPartySaleToken,
  safeComparePin,
  maskPhoneNumber,
  maskEmailAddress,
  isPartyActiveForPortal
} from '@/lib/partySaleToken';
import { getPartyList } from '@/app/actions/partyMaster';
import { getTenantProducts } from '@/app/actions/tenantProducts';
import { INDIAN_STATE_DISTRICTS } from '@/config/indianStateDistricts';
import { PRODUCT_GROUPS } from '@/config/productCatalog';
import { calculateWarrantyStatus } from '@/utils/warrantyUtils';
import { runAsTrustedServerJob } from '@/lib/serverAuthGuard';

export const dynamic = 'force-dynamic';

const PORTAL_FILE_PATH = path.join(process.cwd(), 'src', 'config', 'dealer_sale_portal.json');
const CUSTOMERS_FILE_PATH = path.join(process.cwd(), 'src', 'config', 'end_customers.json');
const EMAIL_SETTINGS_PATH = path.join(process.cwd(), 'src', 'config', 'email_campaign_settings.json');

function partyCode(party) {
  return String(party?.party_universal_code || party?.distributor_code || party?.dealer_code || party?.sub_dealer_code || party?.external_sap_code || '').trim();
}

function endCustomerDealerCompany(party) {
  const company = String(party?.our_company || party?.meta?.our_company || 'NSMLR').trim().toUpperCase();
  if (company === 'NSTL') return 'NSTLP';
  return company;
}

const KNOWN_TENANTS = [
  { code: 'TNT00001', id: '0a37b8e8-1c28-4e19-8891-951fc3f8f8af', name: 'SuPuja Creations' },
  { code: 'TNT00002', id: '00000000-0000-0000-0000-000000000001', name: 'New Swan Group' },
  { code: 'TNT00003', id: '922d3e72-6588-457f-a562-4f1bdbf10d98', name: 'Testing New Swan Group' }
];

// Rate-limit & PIN lockout guards (per tenant:partyId)
const pinAttempts = new Map(); // key -> { count, lockedUntil }
const forgotCooldowns = new Map(); // key -> lastMs
const submitBuckets = new Map(); // key -> timestamps[]

let writeQueue = Promise.resolve();
function withWrite(task) {
  const res = writeQueue.then(task);
  writeQueue = res.catch(() => {});
  return res;
}

function getAdminClient() {
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) return null;
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
}

function getISTTimestamp() {
  const ist = new Date(Date.now() + 5.5 * 60 * 60 * 1000);
  return ist.toISOString().replace('Z', '+05:30');
}

function getISTYear() {
  return Number(new Intl.DateTimeFormat('en', { timeZone: 'Asia/Kolkata', year: 'numeric' }).format(new Date()));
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

async function resolveTenantByCode(db, code) {
  const clean = String(code || '').trim().toUpperCase();
  const known = KNOWN_TENANTS.find(t => t.code === clean);
  if (known) return known;
  if (db) {
    const { data } = await db.from('tenants').select('id,tenant_code,name').eq('tenant_code', clean).maybeSingle();
    if (data?.tenant_code) return { id: data.id, code: data.tenant_code, name: data.name || clean };
  }
  return { id: clean, code: clean, name: clean };
}

function extractPartyEmail(party) {
  const candidates = [
    party?.biz_email_id,
    party?.biz_email,
    party?.email,
    party?.primary_email,
    party?.cp1_email,
    party?.contact_email,
    party?.meta?.email
  ];
  for (const val of candidates) {
    const clean = String(val || '').trim();
    if (clean && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) return clean;
  }
  return '';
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

async function findLink(db, tenantCode, partyId) {
  if (db) {
    const { data, error } = await db
      .from('party_sale_links')
      .select('*')
      .eq('tenant_id', tenantCode)
      .eq('party_id', partyId)
      .maybeSingle();
    if (!error && data) return data;
    if (error && !missingTable(error)) throw new Error('Could not verify link status.');
  }
  const local = await readLocalPortal();
  const list = Array.isArray(local.links[tenantCode]) ? local.links[tenantCode] : [];
  return list.find(l => String(l.party_id) === String(partyId)) || null;
}

async function verifyActivePortalToken(rawToken) {
  const verified = verifyPartySaleToken(rawToken);
  if (!verified.valid) return { ok: false, status: 403, error: verified.error || 'Invalid Party Sale link.' };
  const { tid: tenantCode, pid: partyId, tv } = verified.payload;
  const db = getAdminClient();

  const link = await findLink(db, tenantCode, partyId);
  if (!link) {
    return { ok: false, status: 403, error: 'This Party Sale link is not active or was removed. Contact company admin.' };
  }
  if (!link.is_active) {
    return { ok: false, status: 403, error: 'This Party Sale link has been disabled. Contact company admin.' };
  }
  if (Number(link.token_version) !== Number(tv)) {
    return { ok: false, status: 403, error: 'This link has expired because a new link was generated. Ask admin for your latest link.' };
  }

  const tenant = await resolveTenantByCode(db, tenantCode);
  let party = null;
  try {
    const partyRes = await getPartyList(tenant.id);
    const list = Array.isArray(partyRes) ? partyRes : (Array.isArray(partyRes?.data) ? partyRes.data : []);
    party = list.find(p => String(p.id) === String(partyId)) || null;
  } catch (_) {}

  if (!party) {
    return { ok: false, status: 403, error: 'Partner record not found in this workspace.' };
  }
  if (!isPartyActiveForPortal(party)) {
    return { ok: false, status: 403, error: 'Your partner account is currently inactive. Contact company admin.' };
  }

  return { ok: true, db, tenant, link, party };
}

async function fetchPartySubmissions(db, tenantCode, partyId) {
  let dbRows = null;
  if (db) {
    const { data, error } = await db
      .from('end_customer_pending_submissions')
      .select('*')
      .eq('tenant_id', tenantCode)
      .eq('linked_party_id', partyId)
      .order('created_at', { ascending: false });
    if (!error && Array.isArray(data)) dbRows = data;
    else if (error && !missingTable(error)) throw new Error('Could not load submissions.');
  }
  const local = await readLocalPortal();
  const localList = (Array.isArray(local.submissions[tenantCode]) ? local.submissions[tenantCode] : [])
    .filter(s => String(s.linked_party_id) === String(partyId));
  if (dbRows === null) return localList;
  const byId = new Map(dbRows.map(r => [r.id, r]));
  for (const row of localList) {
    if (!byId.has(row.id)) byId.set(row.id, row);
  }
  return Array.from(byId.values()).sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
}

async function checkDuplicateChassisOrInvoice(db, tenantCode, chassisRaw, invoiceRaw, resubmittedFromId = '') {
  const chassis = String(chassisRaw || '').trim().toLowerCase();
  const invoice = String(invoiceRaw || '').trim().toLowerCase();
  if (!chassis) return null;

  // 1. Check active end_customers
  if (db) {
    const { data, error } = await db
      .from('end_customers')
      .select('customer_code,chassis_serial_number')
      .eq('tenant_id', tenantCode)
      .ilike('chassis_serial_number', chassisRaw.trim())
      .limit(1);
    if (!error && Array.isArray(data) && data.length > 0) {
      return `Chassis Serial No "${chassisRaw.trim()}" is already registered (${data[0].customer_code}).`;
    }
  }
  try {
    const localCust = JSON.parse(await fs.readFile(CUSTOMERS_FILE_PATH, 'utf-8'));
    const list = Array.isArray(localCust[tenantCode]) ? localCust[tenantCode] : [];
    const hit = list.find(c => String(c.chassis_serial_number || '').trim().toLowerCase() === chassis);
    if (hit) {
      return `Chassis Serial No "${chassisRaw.trim()}" is already registered (${hit.customer_code}).`;
    }
  } catch (_) {}

  // 2. Check pending submissions
  if (db) {
    const { data, error } = await db
      .from('end_customer_pending_submissions')
      .select('id,submission_code,status,purchase_invoice_no')
      .eq('tenant_id', tenantCode)
      .eq('status', 'PENDING')
      .ilike('chassis_serial_number', chassisRaw.trim())
      .limit(5);
    if (!error && Array.isArray(data)) {
      const hit = data.find(r => r.id !== resubmittedFromId);
      if (hit) {
        return `Chassis Serial No "${chassisRaw.trim()}" is already pending approval (${hit.submission_code}).`;
      }
    }
  }
  const localPortal = await readLocalPortal();
  const pendingList = Array.isArray(localPortal.submissions[tenantCode]) ? localPortal.submissions[tenantCode] : [];
  const pendingHit = pendingList.find(
    r => r.status === 'PENDING' && r.id !== resubmittedFromId && String(r.chassis_serial_number || '').trim().toLowerCase() === chassis
  );
  if (pendingHit) {
    return `Chassis Serial No "${chassisRaw.trim()}" is already pending approval (${pendingHit.submission_code}).`;
  }

  // Exact invoice + chassis already approved check
  if (invoice) {
    const approvedHit = pendingList.find(
      r => r.status === 'APPROVED' &&
        String(r.chassis_serial_number || '').trim().toLowerCase() === chassis &&
        String(r.purchase_invoice_no || '').trim().toLowerCase() === invoice
    );
    if (approvedHit) {
      return `This Invoice & Chassis combination was already approved (${approvedHit.approved_customer_code || approvedHit.submission_code}).`;
    }
  }

  return null;
}

async function nextSubmissionCode(db, tenantCode) {
  const year = getISTYear();
  let maxSeq = 0;
  const pattern = new RegExp(`^SUB-${year}-(\\d+)$`);
  const local = await readLocalPortal();
  for (const row of local.submissions[tenantCode] || []) {
    const m = String(row.submission_code || '').match(pattern);
    if (m) maxSeq = Math.max(maxSeq, Number(m[1]));
  }
  if (db) {
    const { data, error } = await db
      .from('end_customer_pending_submissions')
      .select('submission_code')
      .eq('tenant_id', tenantCode)
      .order('created_at', { ascending: false })
      .limit(200);
    if (!error && Array.isArray(data)) {
      for (const row of data) {
        const m = String(row.submission_code || '').match(pattern);
        if (m) maxSeq = Math.max(maxSeq, Number(m[1]));
      }
    }
  }
  return `SUB-${year}-${String(maxSeq + 1).padStart(5, '0')}`;
}

async function trySendPinEmail(db, tenant, partyEmail, partyName, pin) {
  if (!partyEmail) return false;
  try {
    let smtp = null;
    if (db && tenant?.id && /^[0-9a-f-]{36}$/i.test(String(tenant.id))) {
      try {
        const { data: cfg } = await db
          .from('tenant_configurations')
          .select('config_value')
          .eq('tenant_id', tenant.id)
          .eq('config_key', 'email_config')
          .maybeSingle();
        const val = cfg?.config_value;
        const dbSmtp = val?.smtp || (Array.isArray(val?.smtp_accounts) ? val.smtp_accounts.find(a => a.is_default) || val.smtp_accounts[0] : null);
        if (dbSmtp?.host && dbSmtp?.username && dbSmtp?.password) smtp = dbSmtp;
      } catch (_) {}
    }
    if (!smtp) {
      try {
        const raw = JSON.parse(await fs.readFile(EMAIL_SETTINGS_PATH, 'utf-8'));
        const candidate = raw?.[tenant.code]?.smtp || raw?.[tenant.name]?.smtp || raw?.smtp ||
          (Array.isArray(raw?.[tenant.code]?.smtp_accounts) ? raw[tenant.code].smtp_accounts.find(a => a.is_default) || raw[tenant.code].smtp_accounts[0] : null);
        if (candidate?.host && candidate?.username && candidate?.password) smtp = candidate;
      } catch (_) {}
    }
    if (!smtp) return false;
    const port = Number(smtp.port) || 587;
    const transporter = nodemailer.createTransport({
      host: smtp.host,
      port,
      secure: port === 465 || smtp.secure === true,
      auth: { user: String(smtp.username).trim(), pass: String(smtp.password).replace(/\s+/g, '') },
      tls: { rejectUnauthorized: false }
    });
    await transporter.sendMail({
      from: smtp.from_email ? `"${smtp.from_name || tenant.name}" <${smtp.from_email}>` : smtp.username,
      to: partyEmail,
      subject: `${tenant.name} — Your Party Sale Portal PIN`,
      text: `Hello ${partyName},\n\nYour 4-digit PIN to view "My Submitted Sales" on the Party Sale Portal is: ${pin}\n\nIf you did not request this, please contact ${tenant.name} admin immediately to reset your PIN.\n`,
      html: `<div style="font-family:sans-serif;max-width:520px;padding:20px;border:1px solid #e2e8f0;border-radius:10px;">
        <h2 style="margin:0 0 12px;color:#0f172a;">${tenant.name} — Party Sale Portal</h2>
        <p>Hello <strong>${partyName}</strong>,</p>
        <p>Your 4-digit PIN to unlock <strong>My Submitted Sales</strong> is:</p>
        <div style="font-size:28px;font-weight:800;letter-spacing:8px;padding:14px 20px;background:#f1f5f9;border-radius:8px;display:inline-block;margin:8px 0;color:#1d4ed8;">${pin}</div>
        <p style="color:#64748b;font-size:12px;margin-top:16px;">If you did not request this, contact ${tenant.name} admin to reset your PIN.</p>
      </div>`
    });
    return true;
  } catch {
    return false;
  }
}

export async function GET(request) {
  try {
    const rawToken = request.nextUrl.searchParams.get('t') || '';
    const check = await verifyActivePortalToken(rawToken);
    if (!check.ok) {
      return NextResponse.json({ success: false, error: check.error }, { status: check.status });
    }
    const { db, tenant, party } = check;

    const [productRes, statesRes, districtsRes] = await Promise.all([
      getTenantProducts(tenant.name || tenant.code).catch(() => []),
      db ? db.from('location_states').select('id,name') : Promise.resolve({ data: [] }),
      db ? db.from('location_districts').select('state_id,name') : Promise.resolve({ data: [] })
    ]);

    const rawProducts = Array.isArray(productRes) ? productRes : (Array.isArray(productRes?.products) ? productRes.products : []);
    const products = (rawProducts.length ? rawProducts : PRODUCT_GROUPS)
      .filter(p => p && p.is_active !== false)
      .map(p => ({ id: p.id, name: p.name, sku: p.sku || '', category: p.category || '' }));

    const districtsByState = Object.fromEntries(
      Object.entries(INDIAN_STATE_DISTRICTS).map(([st, list]) => [st, [...list]])
    );
    const stateMap = new Map((statesRes?.data || []).map(s => [s.id, s.name]));
    for (const d of districtsRes?.data || []) {
      const st = stateMap.get(d.state_id);
      if (st && d.name) {
        districtsByState[st] = [...new Set([...(districtsByState[st] || []), d.name])];
      }
    }

    const partyEmail = extractPartyEmail(party);
    return NextResponse.json({
      success: true,
      workspaceName: tenant.name,
      party: {
        firm_name: party.firm_name || party.legal_name || 'Partner',
        party_code: partyCode(party) || '',
        party_type: party.party_type || 'Dealer',
        city_district: [party.city_name || party.city_village, party.district_name, party.state_name].filter(Boolean).join(', '),
        our_company: endCustomerDealerCompany(party)
      },
      products,
      districtsByState,
      hasRegisteredEmail: Boolean(partyEmail)
    });
  } catch (err) {
    return NextResponse.json({ success: false, error: err.message || 'Could not load Party Sale Portal.' }, { status: 500 });
  }
}

export async function POST(request) {
  try {
    const body = await request.json();
    const rawToken = String(body?.token || '').trim();
    const action = String(body?.action || 'submit').trim().toLowerCase();

    const check = await verifyActivePortalToken(rawToken);
    if (!check.ok) {
      return NextResponse.json({ success: false, error: check.error }, { status: check.status });
    }
    const { db, tenant, link, party } = check;
    const rateKey = `${tenant.code}:${party.id}`;

    // 1. PIN-LOCKED HISTORY VIEW
    if (action === 'history') {
      const now = Date.now();
      const attempt = pinAttempts.get(rateKey) || { count: 0, lockedUntil: 0 };
      if (attempt.lockedUntil && now < attempt.lockedUntil) {
        const minsLeft = Math.ceil((attempt.lockedUntil - now) / 60000);
        return NextResponse.json(
          { success: false, locked: true, error: `Too many wrong PIN attempts. Try again in ${minsLeft} minute${minsLeft === 1 ? '' : 's'}.` },
          { status: 429 }
        );
      }

      const providedPin = String(body?.pin || '').trim();
      if (!/^\d{4}$/.test(providedPin) || !safeComparePin(providedPin, link.history_pin)) {
        const nextCount = (attempt.lockedUntil && now >= attempt.lockedUntil ? 0 : attempt.count) + 1;
        if (nextCount >= 5) {
          pinAttempts.set(rateKey, { count: nextCount, lockedUntil: now + 15 * 60 * 1000 });
          return NextResponse.json(
            { success: false, locked: true, error: 'Too many wrong PIN attempts. Locked for 15 minutes.' },
            { status: 429 }
          );
        }
        pinAttempts.set(rateKey, { count: nextCount, lockedUntil: 0 });
        return NextResponse.json(
          { success: false, error: `Incorrect 4-digit PIN. ${5 - nextCount} attempt${5 - nextCount === 1 ? '' : 's'} remaining.` },
          { status: 401 }
        );
      }

      pinAttempts.delete(rateKey);
      const rows = await fetchPartySubmissions(db, tenant.code, String(party.id));
      return NextResponse.json({
        success: true,
        submissions: rows.map(s => ({
          id: s.id,
          submission_code: s.submission_code,
          status: s.status,
          full_name: s.full_name,
          mobile_masked: maskPhoneNumber(s.mobile_1),
          district_name: s.district_name || '',
          state_name: s.state_name || '',
          product_name: s.product_name || '',
          chassis_serial_number: s.chassis_serial_number || '',
          purchase_invoice_no: s.purchase_invoice_no || '',
          purchase_date: s.purchase_date || '',
          warranty_months: s.warranty_months || 12,
          warranty_info: calculateWarrantyStatus(s.purchase_date, s.warranty_months || 12),
          rejection_reason: s.rejection_reason || '',
          approved_customer_code: s.approved_customer_code || '',
          created_at: s.created_at,
          reviewed_at: s.reviewed_at || null,
          ...(s.status === 'REJECTED' ? {
            resubmit_data: {
              id: s.id,
              full_name: s.full_name || '',
              mobile_1: s.mobile_1 || '',
              mobile_2: s.mobile_2 || '',
              email_1: s.email_1 || '',
              state_name: s.state_name || 'Punjab',
              district_name: s.district_name || '',
              pin_code: s.pin_code || '',
              landmark: s.landmark || '',
              block_area_name: s.block_area_name || '',
              full_address: s.full_address || '',
              product_id: s.product_id || '',
              product_name: s.product_name || '',
              warranty_months: s.warranty_months || 12,
              chassis_serial_number: s.chassis_serial_number || '',
              purchase_invoice_no: s.purchase_invoice_no || '',
              purchase_date: s.purchase_date || ''
            }
          } : {})
        }))
      });
    }

    // 2. FORGOT PIN (Auto-email if configured + CRM PIN Reset Alert badge)
    if (action === 'forgot_pin') {
      const now = Date.now();
      const last = forgotCooldowns.get(rateKey) || 0;
      if (now - last < 60000) {
        const secs = Math.ceil((60000 - (now - last)) / 1000);
        return NextResponse.json(
          { success: false, error: `Please wait ${secs}s before requesting your PIN again.` },
          { status: 429 }
        );
      }
      forgotCooldowns.set(rateKey, now);

      const requestedAt = getISTTimestamp();
      if (db) {
        await db
          .from('party_sale_links')
          .update({ pin_reset_requested_at: requestedAt, updated_at: requestedAt })
          .eq('tenant_id', tenant.code)
          .eq('party_id', String(party.id));
      }
      await withWrite(async () => {
        const local = await readLocalPortal();
        const list = Array.isArray(local.links[tenant.code]) ? local.links[tenant.code] : [];
        const idx = list.findIndex(l => String(l.party_id) === String(party.id));
        if (idx !== -1) {
          list[idx] = { ...list[idx], pin_reset_requested_at: requestedAt, updated_at: requestedAt };
          local.links[tenant.code] = list;
          await writeLocalPortal(local);
        }
      });

      const partyEmail = extractPartyEmail(party);
      const emailSent = await trySendPinEmail(db, tenant, partyEmail, party.firm_name || 'Partner', link.history_pin);
      const maskedEmail = emailSent ? maskEmailAddress(partyEmail) : '';

      let whatsappSent = false;
      try {
        const partyPhones = extractPartyPhones(party);
        if (partyPhones.length > 0) {
          const { triggerWhatsappAutomationForModule } = await import('@/app/actions/whatsapp');
          const waRes = await runAsTrustedServerJob(() =>
            triggerWhatsappAutomationForModule({
              moduleId: 'end_customers',
              stageName: 'Party Sale PIN Reset',
              company: party.our_company || party.meta?.our_company || link.our_company || tenant.code,
              entityId: link.party_code || String(party.id),
              recipientPhones: partyPhones,
              recipientPhoneMap: {
                linked_party_master: partyPhones,
                end_customer_p1: partyPhones,
                end_customer_p2: partyPhones,
                end_customer_all: partyPhones
              },
              templateParams: [
                party.firm_name || party.legal_name || 'Partner',
                partyPhones[0] || '',
                link.party_code || String(party.id),
                '',
                link.history_pin || '',
                party.party_type || 'Dealer',
                tenant.name || ''
              ],
              recipientName: party.firm_name || party.legal_name || 'Partner'
            })
          );
          whatsappSent = Boolean(waRes?.success && (waRes?.sentCount || 0) > 0);
        }
      } catch (_) {}

      let msg = `PIN reset alert has been sent to ${tenant.name} admin. They will share your PIN on WhatsApp shortly.`;
      if (emailSent && whatsappSent) {
        msg = `Your PIN has been sent to your WhatsApp and emailed to ${maskedEmail}. An alert has also been sent to ${tenant.name} admin.`;
      } else if (whatsappSent) {
        msg = `Your PIN has been sent to your registered WhatsApp number. An alert has also been sent to ${tenant.name} admin.`;
      } else if (emailSent) {
        msg = `Your PIN has been emailed to ${maskedEmail}. An alert has also been sent to ${tenant.name} admin.`;
      }

      return NextResponse.json({
        success: true,
        emailSent,
        whatsappSent,
        maskedEmail,
        message: msg
      });
    }

    // 3. SUBMIT NEW (OR RESUBMITTED) RETAIL SALE
    const now = Date.now();
    const recent = (submitBuckets.get(rateKey) || []).filter(ts => now - ts < 10 * 60 * 1000);
    if (recent.length >= 20) {
      return NextResponse.json(
        { success: false, error: 'Submission limit reached. Please wait a few minutes and retry.' },
        { status: 429 }
      );
    }

    const form = body?.data || body || {};
    const fullName = String(form.full_name || '').trim();
    const mobile1 = String(form.mobile_1 || '').replace(/\D/g, '').slice(-10);
    const mobile2 = String(form.mobile_2 || '').replace(/\D/g, '').slice(-10);
    const email1 = String(form.email_1 || '').trim();
    const pinCode = String(form.pin_code || '').replace(/\D/g, '').slice(0, 6);
    const chassis = String(form.chassis_serial_number || '').trim();
    const invoiceNo = String(form.purchase_invoice_no || '').trim();
    const purchaseDate = String(form.purchase_date || '').trim() || null;
    const warrantyMonths = Math.max(1, Math.min(120, Math.round(Number(form.warranty_months) || 12)));
    const invoiceUrl = String(form.invoice_document_url || '');
    const chassisUrl = String(form.chassis_plate_photo_url || '');
    const resubmittedFromId = String(form.resubmitted_from_id || '').trim();

    if (!fullName) return NextResponse.json({ success: false, error: 'Customer Full Name is required.' }, { status: 400 });
    if (!/^[6-9]\d{9}$/.test(mobile1)) return NextResponse.json({ success: false, error: 'Enter a valid 10-digit Indian mobile number.' }, { status: 400 });
    if (mobile2 && !/^[6-9]\d{9}$/.test(mobile2)) return NextResponse.json({ success: false, error: 'Mobile 2 must be a valid 10-digit Indian number.' }, { status: 400 });
    if (email1 && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email1)) return NextResponse.json({ success: false, error: 'Enter a valid email address.' }, { status: 400 });
    if (pinCode && !/^[1-9]\d{5}$/.test(pinCode)) return NextResponse.json({ success: false, error: 'PIN Code must be 6 digits.' }, { status: 400 });
    if (!String(form.product_name || '').trim()) return NextResponse.json({ success: false, error: 'Please select a Product Model.' }, { status: 400 });
    if (invoiceUrl.length > 250000 || chassisUrl.length > 250000) {
      return NextResponse.json({ success: false, error: 'Uploaded files must be 100KB or smaller.' }, { status: 400 });
    }

    const dupError = await checkDuplicateChassisOrInvoice(db, tenant.code, chassis, invoiceNo, resubmittedFromId);
    if (dupError) {
      return NextResponse.json({ success: false, error: dupError }, { status: 409 });
    }

    recent.push(now);
    submitBuckets.set(rateKey, recent);

    const resolvedCode = partyCode(party) || link.party_code || '';
    const resolvedName = party.firm_name || party.legal_name || link.party_name || 'Partner';
    const resolvedType = party.party_type || link.party_type || 'Dealer';
    const resolvedCompany = party.our_company || party.meta?.our_company || link.our_company || endCustomerDealerCompany(party);
    const dealerCity = [party.city_name || party.city_village, party.district_name].filter(Boolean).join(', ');
    const submissionCode = await nextSubmissionCode(db, tenant.code);
    const timestamp = getISTTimestamp();
    const submittedIp = String(request.headers.get('x-forwarded-for') || '').split(',')[0].trim().slice(0, 80);
    const submittedDevice = String(request.headers.get('user-agent') || '').slice(0, 200);

    const row = {
      id: `sub_${randomUUID()}`,
      submission_code: submissionCode,
      tenant_id: tenant.code,
      status: 'PENDING',
      our_company: resolvedCompany,
      linked_party_id: String(party.id),
      linked_party_code: resolvedCode,
      linked_party_name: resolvedName,
      linked_party_type: resolvedType,
      dealer_city_district: dealerCity,
      full_name: fullName,
      mobile_1: mobile1,
      mobile_2: mobile2,
      alternate_mobile_1: String(form.alternate_mobile_1 || '').replace(/\D/g, '').slice(-10),
      alternate_mobile_2: String(form.alternate_mobile_2 || '').replace(/\D/g, '').slice(-10),
      email_1: email1,
      alternate_email_1: String(form.alternate_email_1 || '').trim(),
      state_name: String(form.state_name || '').trim(),
      district_name: String(form.district_name || '').trim(),
      pin_code: pinCode,
      landmark: String(form.landmark || '').trim(),
      block_area_name: String(form.block_area_name || '').trim(),
      full_address: String(form.full_address || '').trim(),
      purchase_invoice_no: invoiceNo,
      purchase_date: purchaseDate,
      invoice_document_url: invoiceUrl,
      product_id: String(form.product_id || '').trim(),
      product_name: String(form.product_name || '').trim(),
      chassis_serial_number: chassis,
      chassis_plate_photo_url: chassisUrl,
      warranty_months: warrantyMonths,
      resubmitted_from_id: resubmittedFromId || null,
      submitted_ip: submittedIp,
      submitted_device: submittedDevice,
      submitted_by_label: `Party Portal: ${resolvedName}${resolvedCode ? ` [${resolvedCode}]` : ''}`,
      reviewed_by: null,
      reviewed_at: null,
      rejection_reason: null,
      approved_customer_id: null,
      approved_customer_code: null,
      created_at: timestamp,
      updated_at: timestamp
    };

    if (db) {
      const { error } = await db.from('end_customer_pending_submissions').insert([row]);
      if (error && !missingTable(error)) {
        return NextResponse.json({ success: false, error: 'Could not save your submission. Please retry.' }, { status: 500 });
      }
    }
    await withWrite(async () => {
      const local = await readLocalPortal();
      if (!Array.isArray(local.submissions[tenant.code])) local.submissions[tenant.code] = [];
      local.submissions[tenant.code].unshift(row);
      await writeLocalPortal(local);
    });

    // Non-blocking WhatsApp Official Automation on Public Party Sale Submission
    try {
      const partyPhones = extractPartyPhones(party);
      const p1 = [row.mobile_1].filter(Boolean);
      const p2 = [row.mobile_2 || row.mobile_1].filter(Boolean);
      const all = Array.from(new Set([...partyPhones, row.mobile_1].filter(Boolean)));
      const defaultPhones = partyPhones.length > 0 ? partyPhones : p1;
      if (all.length > 0) {
        const { triggerWhatsappAutomationForModule } = await import('@/app/actions/whatsapp');
        await runAsTrustedServerJob(() =>
          triggerWhatsappAutomationForModule({
            moduleId: 'end_customers',
            stageName: 'Party Sale Submitted (Pending Approval)',
            company: resolvedCompany || tenant.code,
            entityId: row.submission_code,
            recipientPhones: defaultPhones,
            recipientPhoneMap: {
              linked_party_master: partyPhones,
              end_customer_p1: p1,
              end_customer_p2: p2,
              end_customer_all: all
            },
            templateParams: [
              row.full_name,
              row.mobile_1,
              resolvedName,
              row.product_name,
              row.chassis_serial_number || 'N/A',
              row.purchase_date || '',
              row.submission_code
            ],
            recipientName: resolvedName
          })
        );
      }
    } catch (_) {}

    return NextResponse.json({
      success: true,
      submission: {
        submission_code: row.submission_code,
        status: row.status,
        full_name: row.full_name,
        mobile_masked: maskPhoneNumber(row.mobile_1),
        product_name: row.product_name,
        chassis_serial_number: row.chassis_serial_number,
        purchase_invoice_no: row.purchase_invoice_no,
        purchase_date: row.purchase_date,
        warranty_months: row.warranty_months,
        warranty_info: calculateWarrantyStatus(row.purchase_date, row.warranty_months),
        linked_party_name: row.linked_party_name,
        linked_party_code: row.linked_party_code,
        created_at: row.created_at
      }
    });
  } catch (err) {
    return NextResponse.json({ success: false, error: err.message || 'Submission failed.' }, { status: 500 });
  }
}
