'use server';

import { publicOrder,cycleCodes } from '@/lib/saasCommercial';
import { getPublishedPublicCatalog } from './saasPublic';
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import dns from 'node:dns/promises';
import { headers } from 'next/headers';
import { createClient as createSupabaseClient } from '@supabase/supabase-js';
import { requireSaasMaster, SAAS_UUID } from '@/lib/saasAccess';
import { saasNumber, SAAS_INTERNAL_KEYS } from '@/lib/saasBilling';
import { DEFAULT_PROCESS_CATALOG } from '@/utils/saasEntitlements';
import { checkRateLimit } from '@/lib/serverAuthGuard';
import {
  checkOtpProgressiveCooldown,
  formatOtpWaitDuration,
  recordOtpAuditEvent,
  resolveOtpClientIp,
} from '@/lib/otpCooldown';
import { createTenantWorkspace, getProcessCatalog } from '@/app/actions/saasSubscription';
import { deterministicUuid, isValidIndianMobile, sanitizeIndianPhone } from '@/lib/cashfree';
import { sendAdminAccountEmailOtp } from '@/lib/adminEmailOtpInternal';

const DEFAULT_TRIAL_DAYS = 3;
const DEFAULT_TRIAL_SEATS = 3;
const DEFAULT_TRIAL_STARTER_MODULES = [
  'LEADS_ONLY',
  'TASK_DELEGATION',
  'SMART_CHECKLIST',
  'ATTENDANCE',
];

const COST_BEARING_MODULES = new Set([
  'LEADS_WITH_CALLING',
  'CALLING_STANDALONE',
  'WHATSAPP_OFFICIAL',
  'AI_SUITE',
  'AI_VOICE_CALL_CENTER',
]);

function isPubliclyOfferedModule(p) {
  if (!p || p.is_active === false || SAAS_INTERNAL_KEYS.has(p.process_code)) return false;
  const code = String(p.process_code || '').trim();
  const name = String(p.display_name || '').trim();
  if (!code || !name) return false;
  if (/(^|[_-\s])(test|dummy|sample|sandbox|internal)([_-\s]|$)/i.test(code)) return false;
  if (/(^|[_-\s])(spc-test|test|dummy|sample|sandbox)([_-\s]|$)/i.test(name)) return false;
  const rate = Number(p.monthly_rate_per_user);
  if (!Number.isFinite(rate) || rate <= 0) return false;
  return true;
}

function normalizeSelectedModules(codes) {
  const unique = [...new Set(
    (Array.isArray(codes) ? codes : [])
      .map(m => String(m || '').trim().toUpperCase())
      .filter(Boolean)
  )];
  // Avoid double-selecting combo + standalone leads/calling modules
  if (unique.includes('LEADS_WITH_CALLING')) {
    return unique.filter(c => c !== 'LEADS_ONLY' && c !== 'CALLING_STANDALONE');
  }
  return unique;
}

function getAdminClient() {
  return createSupabaseClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY,
    { auth: { persistSession: false, autoRefreshToken: false } }
  );
}

function getSignupCipherKey(slot = 'int') {
  if (slot === 'int') {
    const rawHex = String(process.env.INTEGRATIONS_ENCRYPTION_KEY || '').trim();
    if (/^[a-f0-9]{64}$/i.test(rawHex)) {
      return Buffer.from(rawHex, 'hex');
    }
    return null;
  }
  const srv = String(process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (!srv) throw new Error('Server encryption configuration missing.');
  return createHash('sha256').update(`spc-signup:${srv}`).digest();
}

function encryptSignupPassword(plainPassword) {
  const intKey = getSignupCipherKey('int');
  const slot = intKey ? 'int' : 'srv';
  const key = intKey || getSignupCipherKey('srv');
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(String(plainPassword), 'utf8'), cipher.final()]);
  return `v1:${slot}:${[iv, cipher.getAuthTag(), encrypted].map(b => b.toString('base64url')).join('.')}`;
}

function decryptSignupPassword(payload) {
  const parts = String(payload || '').split(':');
  if (parts.length !== 3 || parts[0] !== 'v1') {
    throw new Error('Stored signup credential format is invalid. Ask client to re-register.');
  }
  const slot = parts[1];
  const key = getSignupCipherKey(slot);
  if (!key) {
    throw new Error('INTEGRATIONS_ENCRYPTION_KEY is required to decrypt this signup request.');
  }
  const [ivB64, tagB64, dataB64] = parts[2].split('.');
  const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(ivB64, 'base64url'));
  decipher.setAuthTag(Buffer.from(tagB64, 'base64url'));
  return Buffer.concat([decipher.update(Buffer.from(dataB64, 'base64url')), decipher.final()]).toString('utf8');
}

function signSignupToken(payloadObj) {
  const intKey = getSignupCipherKey('int');
  const slot = intKey ? 'int' : 'srv';
  const key = intKey || getSignupCipherKey('srv');
  const encoded = Buffer.from(JSON.stringify(payloadObj), 'utf8').toString('base64url');
  const sig = createHmac('sha256', key).update(`${slot}.${encoded}`).digest('base64url');
  return `${slot}.${encoded}.${sig}`;
}

function verifySignupToken(token, expectedPurpose) {
  const parts = String(token || '').split('.');
  if (parts.length !== 3) return null;
  const [slot, encoded, sig] = parts;
  const key = getSignupCipherKey(slot);
  if (!key) return null;
  const expectedSig = createHmac('sha256', key).update(`${slot}.${encoded}`).digest('base64url');
  const a = Buffer.from(sig, 'utf8');
  const b = Buffer.from(expectedSig, 'utf8');
  if (a.length === 0 || a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
    if (!parsed || parsed.purpose !== expectedPurpose) return null;
    if (!Number.isFinite(parsed.exp) || parsed.exp < Date.now()) return null;
    return parsed;
  } catch {
    return null;
  }
}

const DISPOSABLE_EMAIL_DOMAINS = new Set([
  'mailinator.com',
  'tempmail.com',
  'temp-mail.org',
  '10minutemail.com',
  'guerrillamail.com',
  'yopmail.com',
  'trashmail.com',
  'sharklasers.com',
  'dispostable.com',
  'getnada.com',
  'mohmal.com',
  'maildrop.cc',
]);

const USED_SIGNUP_GATE_KEY = '__CRM_USED_SIGNUP_GATE_NONCES__';
if (!global[USED_SIGNUP_GATE_KEY]) {
  global[USED_SIGNUP_GATE_KEY] = new Map();
}

function markGateNonceUsed(nonce, exp) {
  const store = global[USED_SIGNUP_GATE_KEY];
  const now = Date.now();
  if (store.size > 2000) {
    for (const [k, expAt] of store.entries()) {
      if (!expAt || expAt <= now) store.delete(k);
    }
  }
  store.set(nonce, exp);
}

function createSignedHumanChallenge() {
  const a = randomInt(2, 10);
  const b = randomInt(1, 10);
  const answer = String(a + b);
  const nonce = randomBytes(12).toString('base64url');
  const ansHash = createHash('sha256').update(`${nonce}:${answer}`).digest('hex');
  const iat = Date.now();
  const gateToken = signSignupToken({
    purpose: 'signup_human_gate',
    nonce,
    ansHash,
    iat,
    exp: iat + 15 * 60 * 1000,
  });
  return { question: `${a} + ${b}`, gateToken };
}

export async function issueSignupHumanChallenge() {
  return { success: true, ...createSignedHumanChallenge() };
}

async function verifyEmailDomainAcceptsMail(email) {
  const domain = String(email.split('@')[1] || '').trim().toLowerCase();
  if (!domain || !domain.includes('.')) {
    return { ok: false, reason: 'Enter a valid official email domain.' };
  }
  if (DISPOSABLE_EMAIL_DOMAINS.has(domain)) {
    return { ok: false, reason: 'Disposable or temporary email addresses are not allowed for workspace signup.' };
  }
  try {
    const mxRecords = await Promise.race([
      dns.resolveMx(domain),
      new Promise((_, reject) => setTimeout(() => reject(new Error('MX_TIMEOUT')), 2500)),
    ]);
    if (!Array.isArray(mxRecords) || mxRecords.length === 0) {
      return { ok: false, reason: 'This email domain cannot receive mail. Please enter a valid official email.' };
    }
    return { ok: true };
  } catch (err) {
    if (['ENOTFOUND', 'ENODATA', 'ENOTIMP', 'EREFUSED'].includes(err?.code)) {
      return { ok: false, reason: 'Email domain does not exist or cannot receive email.' };
    }
    return { ok: true };
  }
}

export async function requestWorkspaceSignupEmailOtp(rawEmail, rawName = '', options = {}) {
  const admin = getAdminClient();
  const clientIp = await resolveOtpClientIp();

  try {
    const email = String(rawEmail || '').trim().toLowerCase().slice(0, 160);
    const honeypot = String(options?.honeypot || '').trim();
    const gateToken = String(options?.gateToken || '').trim();
    const humanAnswer = String(options?.humanAnswer || '').trim();

    if (honeypot.length > 0) {
      await recordOtpAuditEvent(admin, {
        action: 'Workspace Signup OTP Blocked',
        email,
        clientIp,
        empName: 'Signup Bot Guard',
        target: 'Honeypot field triggered on workspace signup OTP',
        recordInLadder: false,
      });
      return {
        success: false,
        humanChallenge: createSignedHumanChallenge(),
        error: 'Automated request blocked. Please refresh and try again.',
      };
    }

    const gatePayload = verifySignupToken(gateToken, 'signup_human_gate');
    if (!gatePayload || global[USED_SIGNUP_GATE_KEY].has(gatePayload.nonce)) {
      return {
        success: false,
        humanChallenge: createSignedHumanChallenge(),
        error: 'Security check expired or already used. Please solve the new human verification question.',
      };
    }

    if (!Number.isFinite(gatePayload.iat) || Date.now() - gatePayload.iat < 2500) {
      await recordOtpAuditEvent(admin, {
        action: 'Workspace Signup OTP Blocked',
        email,
        clientIp,
        empName: 'Signup Bot Guard',
        target: 'Submitted signup OTP too quickly (<2.5s)',
        recordInLadder: false,
      });
      return {
        success: false,
        humanChallenge: createSignedHumanChallenge(),
        error: 'Please complete the human verification check and try again in a moment.',
      };
    }

    const expectedAnsHash = createHash('sha256').update(`${gatePayload.nonce}:${humanAnswer}`).digest('hex');
    const ansA = Buffer.from(expectedAnsHash, 'utf8');
    const ansB = Buffer.from(String(gatePayload.ansHash || ''), 'utf8');
    if (!humanAnswer || ansA.length !== ansB.length || !timingSafeEqual(ansA, ansB)) {
      return {
        success: false,
        humanChallenge: createSignedHumanChallenge(),
        error: 'Incorrect human verification answer. Please solve the new check to send OTP.',
      };
    }
    markGateNonceUsed(gatePayload.nonce, gatePayload.exp);

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return {
        success: false,
        humanChallenge: createSignedHumanChallenge(),
        error: 'Enter a valid official email address first.',
      };
    }

    const cooldown = await checkOtpProgressiveCooldown(admin, {
      action: 'Workspace Signup OTP',
      email,
      clientIp,
      enforceIpLadder: true,
    });
    if (!cooldown.allowed) {
      await recordOtpAuditEvent(admin, {
        action: 'Workspace Signup OTP Blocked',
        email,
        clientIp,
        empName: 'Signup Rate Guard',
        target: `Rate limited (${cooldown.reason}, attempt #${cooldown.attemptCount}, wait ${cooldown.retryAfterSec}s)`,
        recordInLadder: false,
      });
      return {
        success: false,
        retryAfterSeconds: cooldown.retryAfterSec,
        humanChallenge: createSignedHumanChallenge(),
        error: `Too many OTP requests. Please wait ${formatOtpWaitDuration(cooldown.retryAfterSec)} before trying again.`,
      };
    }

    const domainCheck = await verifyEmailDomainAcceptsMail(email);
    if (!domainCheck.ok) {
      await recordOtpAuditEvent(admin, {
        action: 'Workspace Signup OTP Blocked',
        email,
        clientIp,
        empName: 'Signup Domain Guard',
        target: domainCheck.reason,
        recordInLadder: false,
      });
      return {
        success: false,
        humanChallenge: createSignedHumanChallenge(),
        error: domainCheck.reason,
      };
    }

    const emailPattern = email.replace(/[\\%_]/g, ch => `\\${ch}`);
    const emailFilter = JSON.stringify(emailPattern);
    const [{ data: existingTenant }, { data: existingRole }, { data: existingPending, error: pendingErr }] = await Promise.all([
      admin.from('tenants').select('id').ilike('primary_contact_email', email).limit(1).maybeSingle(),
      admin.from('user_roles').select('user_id').or(`email.ilike.${emailFilter},emp_official_mail_id.ilike.${emailFilter}`).limit(1).maybeSingle(),
      admin.from('saas_workspace_requests').select('id').ilike('admin_email', email).eq('status', 'PENDING_APPROVAL').maybeSingle(),
    ]);

    if (pendingErr && ['42P01', 'PGRST205'].includes(pendingErr.code)) {
      return {
        success: false,
        humanChallenge: createSignedHumanChallenge(),
        error: 'Workspace signup table (migration 76) is not ready yet. Please contact support.',
      };
    }
    if (existingPending) {
      return {
        success: false,
        humanChallenge: createSignedHumanChallenge(),
        error: 'A registration request with this email is already pending Master Admin approval.',
      };
    }
    if (existingTenant || existingRole) {
      return {
        success: false,
        humanChallenge: createSignedHumanChallenge(),
        error: 'This email is already registered with an existing workspace. Please sign in instead.',
      };
    }

    const otp = String(randomInt(100000, 1000000));
    const nonce = randomBytes(16).toString('base64url');
    const otpHash = createHash('sha256').update(`${email}:${otp}:${nonce}`).digest('hex');

    const sent = await sendAdminAccountEmailOtp(email, otp, 'signup_verification_otp', {
      name: String(rawName || '').trim() || 'Workspace Admin',
      email,
      company: 'SPC Workspace Signup Verification',
    });

    if (!sent?.success) {
      return {
        success: false,
        humanChallenge: createSignedHumanChallenge(),
        error: sent?.error || 'Could not send verification OTP email. Please try again shortly.',
      };
    }

    await recordOtpAuditEvent(admin, {
      action: 'Workspace Signup OTP',
      email,
      clientIp,
      empName: String(rawName || '').trim() || 'Workspace Signup',
      target: `Workspace signup OTP sent (attempt #${cooldown.attemptCount + 1})`,
      recordInLadder: true,
      recordIpMirror: true,
    });

    const otpToken = signSignupToken({
      purpose: 'signup_otp',
      email,
      nonce,
      otpHash,
      exp: Date.now() + 10 * 60 * 1000,
    });

    return {
      success: true,
      otpToken,
      expiresInSeconds: 600,
      nextCooldownSeconds: cooldown.nextCooldownSeconds,
      humanChallenge: createSignedHumanChallenge(),
      message: `6-digit verification OTP sent to ${email}. Valid for 10 minutes.`,
    };
  } catch (err) {
    return {
      success: false,
      humanChallenge: createSignedHumanChallenge(),
      error: err?.message || 'Unable to send email OTP.',
    };
  }
}

export async function verifyWorkspaceSignupEmailOtp(rawEmail, rawOtp, otpToken) {
  try {
    const email = String(rawEmail || '').trim().toLowerCase().slice(0, 160);
    const otp = String(rawOtp || '').replace(/\D/g, '');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return { success: false, error: 'Invalid email address.' };
    }
    if (otp.length !== 6) {
      return { success: false, error: 'Enter the 6-digit OTP received in your email.' };
    }

    const payload = verifySignupToken(otpToken, 'signup_otp');
    if (!payload || payload.email !== email) {
      return { success: false, error: 'OTP expired or invalid. Please request a fresh OTP.' };
    }

    const computedHash = createHash('sha256').update(`${email}:${otp}:${payload.nonce}`).digest('hex');
    const a = Buffer.from(computedHash, 'utf8');
    const b = Buffer.from(String(payload.otpHash || ''), 'utf8');
    if (a.length !== b.length || !timingSafeEqual(a, b)) {
      return { success: false, error: 'Incorrect OTP. Please check your inbox and try again.' };
    }

    const verifiedToken = signSignupToken({
      purpose: 'signup_email_verified',
      email,
      exp: Date.now() + 30 * 60 * 1000,
    });

    return {
      success: true,
      verifiedToken,
      message: 'Email verified successfully.',
    };
  } catch (err) {
    return {
      success: false,
      error: err?.message || 'Could not verify OTP.',
    };
  }
}

export async function getPublicSignupCatalog() {
  try {
    const {data:policy,error}=await getAdminClient().from('saas_trial_policies').select('*').eq('id','DEFAULT').single();
    if(error) throw error;
    const pub=await getPublishedPublicCatalog();
    const trialPlan=pub.plans.find(p=>p.id===policy.eligible_plan_ids[0]);
    const res = await getProcessCatalog(null);
    const list = Array.isArray(res?.catalog) && res.catalog.length > 0 ? res.catalog : DEFAULT_PROCESS_CATALOG;
    const modules = list
      .filter(p=>isPubliclyOfferedModule(p) && trialPlan?.access[p.process_code]==='included')
      .map(p => ({
        process_code: p.process_code,
        display_name: p.display_name,
        category: p.category || 'OPERATIONS',
        description: p.description || '',
        monthly_rate_per_user: Number(p.monthly_rate_per_user || 0),
        requires_approval_note: COST_BEARING_MODULES.has(p.process_code),
      }));
    return {
      success: true,
      humanChallenge: createSignedHumanChallenge(),
      defaults: {
        trialDays:policy.duration_days,seats:policy.max_users,branches:policy.max_branches,
        enabled:policy.trial_enabled && !policy.require_payment_method,eligible:policy.eligible_plan_ids,
        starterModules:modules.map(p=>p.process_code),
      },
      modules,
    };
  } catch (err) {
    return {
      success: false,
      humanChallenge: createSignedHumanChallenge(),
      error: err?.message || 'Unable to load available CRM modules.',
      defaults: {
        enabled:false,trialDays: DEFAULT_TRIAL_DAYS,
        seats: DEFAULT_TRIAL_SEATS,
        starterModules: DEFAULT_TRIAL_STARTER_MODULES,
      },
      modules: DEFAULT_PROCESS_CATALOG
        .filter(p => p.is_active !== false)
        .map(p => ({
          process_code: p.process_code,
          display_name: p.display_name,
          category: p.category || 'OPERATIONS',
          description: p.description || '',
          monthly_rate_per_user: Number(p.monthly_rate_per_user || 0),
          requires_approval_note: COST_BEARING_MODULES.has(p.process_code),
        })),
    };
  }
}

export async function submitWorkspaceSignupRequest({
  companyName,
  adminName,
  adminEmail,
  adminMobile,
  password,
  gstin = '',
  emailVerifiedToken = '',
  requestedModules = DEFAULT_TRIAL_STARTER_MODULES,
  requestedSeats = DEFAULT_TRIAL_SEATS,
  intent='trial', branches=1, quantities={},referralCode='',quoteToken='',
  selectedPlanId = null,
  billingCycleMonths = 12,
  couponCode = '',
  billingAddress = '',
  regionType = 'NATIONAL',
  country = 'India',
  state = '',
  district = '',
  pincode = '',
  termsAccepted = false,
  analyticsConsent = false,
} = {}) {
  try {
    let clientIp = 'unknown';
    try {
      const hdrs = await headers();
      clientIp = hdrs.get('x-forwarded-for')?.split(',')[0]?.trim() || hdrs.get('x-real-ip')?.trim() || 'unknown';
    } catch {
      /* ignore header lookup outside request */
    }

    const rate = checkRateLimit(`saas_signup:${clientIp}`, { maxRequests: 8, windowMs: 15 * 60_000 });
    if (!rate.allowed) {
      return {
        success: false,
        error: 'Too many signup requests from this network. Please wait a few minutes and try again.',
      };
    }

    const company = String(companyName || '').trim().slice(0, 140);
    const name = String(adminName || '').trim().slice(0, 120);
    const email = String(adminEmail || '').trim().toLowerCase().slice(0, 160);
    const cleanRegionType = String(regionType || 'NATIONAL').trim().toUpperCase() === 'INTERNATIONAL' ? 'INTERNATIONAL' : 'NATIONAL';
    const cleanCountry = cleanRegionType === 'NATIONAL' ? 'India' : String(country || '').trim().slice(0, 80);
    if (cleanRegionType === 'INTERNATIONAL' && cleanCountry.length < 2) {
      throw new Error('Enter your Country name.');
    }
    const rawMobile = String(adminMobile || '').trim();
    let mobile = '';
    if (cleanRegionType === 'NATIONAL') {
      mobile = sanitizeIndianPhone(rawMobile);
    } else {
      const intlDigits = rawMobile.replace(/\D/g, '');
      mobile = intlDigits ? (rawMobile.startsWith('+') ? `+${intlDigits}` : intlDigits) : '';
    }
    const cleanGstin = String(gstin || '').trim().toUpperCase().slice(0, cleanRegionType === 'NATIONAL' ? 20 : 24);
    const rawPassword = String(password || '');

    if (company.length < 2) throw new Error('Enter your Company / Business name.');
    if (name.length < 2) throw new Error('Enter the Administrator full name.');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('Enter a valid official email address.');
    const verifiedProof = verifySignupToken(emailVerifiedToken, 'signup_email_verified');
    if (!verifiedProof || verifiedProof.email !== email) {
      throw new Error('Please verify your email address via OTP before submitting registration.');
    }
    if (cleanRegionType === 'NATIONAL') {
      if (!isValidIndianMobile(mobile)) throw new Error('Enter a valid 10-digit Indian mobile number.');
    } else {
      const intlDigits = mobile.replace(/\D/g, '');
      if (intlDigits.length < 7 || intlDigits.length > 15) {
        throw new Error('Enter a valid international phone number (7-15 digits).');
      }
    }
    if (rawPassword.length < 8) throw new Error('Password must be at least 8 characters long.');

    if (termsAccepted!==true) throw new Error('Please accept the terms and privacy policy.');
    if (!['buy','trial'].includes(intent)) throw new Error('Invalid order type.');
    const paid=intent==='buy';
    const catRes = await getProcessCatalog(null);
    const validCodes = new Set(
      (catRes?.catalog || DEFAULT_PROCESS_CATALOG)
        .filter(isPubliclyOfferedModule)
        .map(p => p.process_code)
    );
    let cleanModules = normalizeSelectedModules(
      (Array.isArray(requestedModules) ? requestedModules : DEFAULT_TRIAL_STARTER_MODULES)
        .map(m => String(m || '').trim().toUpperCase())
        .filter(m => validCodes.has(m))
    );
    if (!paid && !selectedPlanId && cleanModules.length === 0) {
      throw new Error('Select at least one CRM module for your trial request.');
    }

    const admin = getAdminClient();

    // Prevent duplicates against active tenants, existing users, and pending requests
    const emailPattern = email.replace(/[\\%_]/g, ch => `\\${ch}`);
    const emailFilter = JSON.stringify(emailPattern);
    const [{ data: existingTenant }, { data: existingRole }, { data: existingPending, error: pendingErr }] = await Promise.all([
      admin.from('tenants').select('id').ilike('primary_contact_email', email).limit(1).maybeSingle(),
      admin.from('user_roles').select('user_id').or(`email.ilike.${emailFilter},emp_official_mail_id.ilike.${emailFilter}`).limit(1).maybeSingle(),
      admin.from('saas_workspace_requests').select('id,status').ilike('admin_email', email).eq('status', 'PENDING_APPROVAL').maybeSingle(),
    ]);

    if (pendingErr && ['42P01', 'PGRST205'].includes(pendingErr.code)) {
      throw new Error('Workspace signup table (migration 76) is not ready yet. Please contact support.');
    }
    if (existingPending) {
      throw new Error('A registration request with this email is already pending Master Admin approval.');
    }
    if (existingTenant || existingRole) {
      throw new Error('This email is already registered with an existing workspace. Please sign in instead.');
    }

    const emailHash=createHash('sha256').update(email).digest('hex');
    const mobileHash=createHash('sha256').update(mobile).digest('hex');
    const {data:policy,error:policyError}=await admin.from('saas_trial_policies').select('*').eq('id','DEFAULT').single();
    if(policyError || !policy) throw new Error('Trial and purchase configuration unavailable.');
    if(!paid && (!policy.trial_enabled || policy.require_payment_method)) throw new Error('Self-service free trials are currently paused. Please contact sales.');
    const policyDuration=policy.duration_days;
    const policySeats=paid?Number(requestedSeats):policy.max_users;
    const pub=await getPublishedPublicCatalog();
    if(pub.isPreview && (paid || selectedPlanId)) throw new Error('Wait for the published price list before ordering.');
    const planId=selectedPlanId || policy.eligible_plan_ids[0];
    const order=publicOrder(pub,{planId,users:policySeats,months:Number(billingCycleMonths),branches:paid?Number(branches):policy.max_branches,quantities:paid?quantities:{}});
    if(!paid && (!policy.eligible_plan_ids.includes(planId) || (selectedPlanId && !pub.plans.find(p=>p.id===planId)?.trial))) throw new Error('Plan unavailable for trial.');
    if(paid || selectedPlanId) cleanModules=normalizeSelectedModules(order.modules);
    else if(cleanModules.some(c=>!order.modules.includes(c))) throw new Error('Review the trial plan modules before submission.');
    if(!cleanModules.length) throw new Error('Select a module included in the trial plan.');
    let quoteId=null;
    if(quoteToken){
      const hash=createHash('sha256').update(String(quoteToken)).digest('hex');
      const {data:q,error:qErr}=await admin.from('saas_sales_quotations').select('id,status,valid_until,catalog_revision,enquiry_id')
        .eq('share_token_hash',hash).single();
      if(!paid || qErr || q.status!=='ACCEPTED' || q.catalog_revision!==pub.revision || Date.parse(q.valid_until)<=Date.now()) throw new Error('Request a current quotation.');
      if(q.enquiry_id){
        const {data:contact}=await admin.from('saas_sales_enquiries').select('contact_email').eq('id',q.enquiry_id).single();
        if(contact?.contact_email?.toLowerCase()!==email) throw new Error('Verify the email used for this quotation.');
      }
      quoteId=q.id;
    }
    const commercial={intent,selection:order.selection,revision:pub.revision,emailHash,mobileHash,quoteId,
      regionType:cleanRegionType,country:cleanCountry,
      consent:analyticsConsent===true,termsAccepted:true,referralCode:String(referralCode).trim().toUpperCase().slice(0,40),
      couponCode:String(couponCode||(!paid && policy.conversion_coupon_code)||'').trim().toUpperCase().slice(0,40),
      address:[billingAddress,district,pincode,cleanRegionType==='INTERNATIONAL'?cleanCountry:''].filter(Boolean).join(', ').slice(0,300),state:String(state).trim().slice(0,80)};

    const encryptedPassword = encryptSignupPassword(rawPassword);

    const { data: inserted, error: insErr } = await admin
      .from('saas_workspace_requests')
      .insert({
        commercial,
        company_name: company,
        admin_name: name,
        admin_email: email,
        admin_mobile: mobile,
        gstin: cleanGstin || null,
        requested_modules: cleanModules,
        requested_seats: policySeats,
        trial_days: policyDuration,
        encrypted_password: encryptedPassword,
        status: 'PENDING_APPROVAL',
        ip_address: clientIp,
      })
      .select('id,company_name,admin_email,requested_seats,trial_days,status,created_at')
      .single();

    if (insErr) {
      if (insErr.code === '23505') {
        throw new Error('A registration request with this email is already pending approval.');
      }
      throw insErr;
    }

    return {
      success: true,
      request: inserted,
      message: paid ? 'After Master approval, sign in and open Settings → Subscription & Billing to verify the order and pay. Modules activate after settlement.' :
        'Trial requested for '+policyDuration+' days and '+policySeats+' seats. Access starts after Master approval.',
    };
  } catch (err) {
    return {
      success: false,
      error: err?.message || 'Unable to submit workspace registration.',
    };
  }
}

export async function getPendingWorkspaceRequests() {
  try {
    const admin = getAdminClient();
    await requireSaasMaster(admin);
    const { data, error } = await admin
      .from('saas_workspace_requests')
      .select('id,company_name,admin_name,admin_email,admin_mobile,gstin,requested_modules,requested_seats,trial_days,commercial,status,rejection_reason,approved_tenant_id,approved_tenant_code,approved_modules,approved_seats,approved_trial_days,reviewed_at,created_at')
      .order('created_at', { ascending: false })
      .limit(150);
    if (error) {
      if (['42P01', 'PGRST205'].includes(error.code)) {
        return { success: true, migrationPending: true, requests: [] };
      }
      throw error;
    }
    return { success: true, migrationPending: false, requests: data || [] };
  } catch (err) {
    return { success: false, error: err?.message || 'Unable to load workspace requests.', requests: [] };
  }
}

export async function approveWorkspaceSignupRequest({
  requestId,
  trialDays = DEFAULT_TRIAL_DAYS,
  userSeats = DEFAULT_TRIAL_SEATS,
  processCodes = null,
} = {}) {
  try {
    const admin = getAdminClient();
    const actor = await requireSaasMaster(admin);
    if (!SAAS_UUID.test(String(requestId || ''))) {
      throw new Error('Valid signup request ID is required.');
    }

    const cleanDays = saasNumber(trialDays ?? DEFAULT_TRIAL_DAYS, 'Trial days', { min: 1, max: 365, integer: true });
    const cleanSeats = saasNumber(userSeats ?? DEFAULT_TRIAL_SEATS, 'Trial seats', { min: 1, max: 10000, integer: true });

    const { data: reqRow, error: fetchErr } = await admin
      .from('saas_workspace_requests')
      .select('*')
      .eq('id', requestId)
      .maybeSingle();

    if (fetchErr) throw fetchErr;
    if (!reqRow) throw new Error('Signup request not found.');
    if (reqRow.status === 'APPROVED') {
      return {
        success: true,
        alreadyApproved: true,
        tenantCode: reqRow.approved_tenant_code,
        message: `Already approved (${reqRow.approved_tenant_code || 'Active'}).`,
      };
    }
    if (reqRow.status === 'REJECTED') {
      throw new Error('This request was already rejected.');
    }
    if (!reqRow.encrypted_password) {
      throw new Error('Stored signup credential is missing. Ask the client to submit a fresh registration.');
    }

    const finalModules = [...new Set(
      (Array.isArray(processCodes) && processCodes.length > 0
        ? processCodes
        : (Array.isArray(reqRow.requested_modules) ? reqRow.requested_modules : DEFAULT_TRIAL_STARTER_MODULES))
        .map(m => String(m || '').trim().toUpperCase())
        .filter(Boolean)
    )];
    if (finalModules.length === 0) {
      throw new Error('Select at least one module to approve.');
    }

    const selection=reqRow.commercial?.selection;
    const paid=reqRow.commercial?.intent==='buy';
    if(selection){
      if(paid && reqRow.commercial.quoteId){
        const {data:quote,error}=await admin.from('saas_sales_quotations').select('id').eq('id',reqRow.commercial.quoteId)
          .eq('status','ACCEPTED').gt('valid_until',new Date().toISOString()).single();
        if(error || !quote) throw new Error('Resolve the expired or superseded quote before approval.');
      }
      if(paid && cleanSeats!==selection.users) throw new Error('Purchased seat selection changed.');
      if(!paid){
        const {data:p,error}=await admin.from('saas_trial_policies').select('*').eq('id','DEFAULT').single();
        if(error || !p.trial_enabled || p.require_payment_method || !p.eligible_plan_ids.includes(selection.planId) ||
          cleanDays>p.duration_days || cleanSeats>p.max_users || finalModules.some(c=>!reqRow.requested_modules.includes(c))) {
          throw new Error('Review the current trial limits and requested modules.');
        }
      }
    }
    const adminPassword = decryptSignupPassword(reqRow.encrypted_password);
    const provisionReqId = deterministicUuid(`SIGNUP_APPROVE:${reqRow.id}`);

    const created = await createTenantWorkspace({
      companyName: reqRow.company_name,
      adminEmail: reqRow.admin_email,
      adminPassword,
      adminName: reqRow.admin_name,
      adminMobile: reqRow.admin_mobile,
      processCodes: paid ? reqRow.requested_modules : finalModules,
      userSeats: cleanSeats,
      cycleCode: selection ? cycleCodes[selection.months] : 'YEARLY',
      trialDays: paid ? 0 : cleanDays,
      isDraft: paid,
      pendingPurchase:paid,
      dealNotes: `Approved self-registration request (${reqRow.id})`,
      requestId: provisionReqId,
    });

    if (!created?.success) {
      throw new Error(created?.error || 'Could not provision approved workspace.');
    }

    // Update GSTIN if client supplied one
    if (reqRow.gstin && created.tenantId) {
      await admin.from('tenants').update({ gstin: reqRow.gstin }).eq('id', created.tenantId);
    }

    // Immediately erase encrypted password after provisioning succeeds
    const {error:approvalError}=await admin
      .from('saas_workspace_requests')
      .update({
        status: 'APPROVED',
        encrypted_password: null,
        approved_tenant_id: created.tenantId || null,
        approved_tenant_code: created.tenantCode || null,
        approved_modules: paid ? [] : finalModules,
        approved_seats: cleanSeats,
        approved_trial_days: paid ? 0 : cleanDays,
        reviewed_by: actor.user.id,
        reviewed_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .eq('id',reqRow.id).eq('status','PENDING_APPROVAL').select('id').single();
    if(approvalError) throw approvalError;

    // Non-blocking Welcome Tenant dispatch
    try {
      const siteUrl = String(process.env.NEXT_PUBLIC_SITE_URL || 'https://app.supujacreations.com').replace(/\/+$/, '');
      await sendAdminAccountEmailOtp(reqRow.admin_email, '', 'welcome_tenant', {
        name: reqRow.admin_name || 'Workspace Admin',
        company: reqRow.company_name || 'Your Company',
        tenant_code: created.tenantCode || '',
        trial_days: String(paid ? 0 : cleanDays),
        seats: String(cleanSeats),
        login_url: `${siteUrl}/login`,
      });
    } catch {
      /* do not block approval if email dispatch fails */
    }

    return {
      success: true,
      tenantId: created.tenantId,
      tenantCode: created.tenantCode,
      message:paid ? 'Billing workspace ready. Paid modules await settlement.' : 'Trial activated for '+cleanDays+' days and '+cleanSeats+' seats.',
    };
  } catch (err) {
    return {
      success: false,
      error: err?.message || 'Approval failed.',
    };
  }
}

export async function rejectWorkspaceSignupRequest({ requestId, reason = '' } = {}) {
  try {
    const admin = getAdminClient();
    const actor = await requireSaasMaster(admin);
    if (!SAAS_UUID.test(String(requestId || ''))) {
      throw new Error('Valid signup request ID is required.');
    }
    const { data: reqRow, error: fetchErr } = await admin
      .from('saas_workspace_requests')
      .select('id,status')
      .eq('id', requestId)
      .maybeSingle();
    if (fetchErr) throw fetchErr;
    if (!reqRow) throw new Error('Signup request not found.');
    if (reqRow.status !== 'PENDING_APPROVAL') {
      throw new Error('Only pending requests can be rejected.');
    }
    const {error:rejectionError}=await admin
      .from('saas_workspace_requests')
      .update({
        status: 'REJECTED',
        encrypted_password: null,
        rejection_reason: String(reason || 'Rejected by Master Admin').trim().slice(0, 400),
        reviewed_by: actor.user.id,
        reviewed_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .eq('id',requestId).eq('status','PENDING_APPROVAL').select('id').single();
    if(rejectionError) throw rejectionError;

    return { success: true, message: 'Signup request rejected.' };
  } catch (err) {
    return { success: false, error: err?.message || 'Unable to reject request.' };
  }
}
