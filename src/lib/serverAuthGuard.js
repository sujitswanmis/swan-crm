import 'server-only';
import { AsyncLocalStorage } from 'node:async_hooks';
import dns from 'node:dns/promises';
import net from 'node:net';
import { cookies, headers } from 'next/headers';
import { NextResponse } from 'next/server';
import { createClient as createSupabaseClient } from '@supabase/supabase-js';
import { createClient as createServerClient } from '@/utils/supabase/server';

const trustedJobStore = new AsyncLocalStorage();

export function runAsTrustedServerJob(fn) {
  return trustedJobStore.run({ trustedJob: true }, fn);
}

export function isTrustedServerJob() {
  return trustedJobStore.getStore()?.trustedJob === true;
}

export const MASTER_ADMIN_EMAIL = 'supujacreations@gmail.com';
export const DEFAULT_SWAN_TENANT_ID = '00000000-0000-0000-0000-000000000001';
export const SUPUJA_TENANT_ID = '0a37b8e8-1c28-4e19-8891-951fc3f8f8af';
export const TESTING_TENANT_ID = '922d3e72-6588-457f-a562-4f1bdbf10d98';

export const SWAN_COMPANIES = new Set([
  'nsmlr',
  'nstlp',
  'nstl',
  'new swan group',
  'new swan',
  'swan agro',
  'nse-1',
  'nse-2',
  'nse-6',
  'nse1',
  'nscpl',
  'nsacpl',
  'tnt00002',
]);

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const INACTIVE_STATUSES = new Set([
  'inactive',
  'terminated',
  'resigned',
  'hold',
  'trash',
  'suspended',
  'deleted',
]);

export class AuthGuardError extends Error {
  constructor(status, message) {
    super(message);
    this.name = 'AuthGuardError';
    this.status = status;
  }
}

export function getGuardAdminClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) {
    throw new AuthGuardError(500, 'Server database configuration is missing.');
  }
  return createSupabaseClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

function norm(val) {
  return String(val || '').trim().toLowerCase();
}

export function isMasterAdminRole(user, roleRow) {
  const emailLower = norm(user?.email || roleRow?.email || roleRow?.emp_official_mail_id);
  const roleLower = norm(roleRow?.role);
  return (
    emailLower === MASTER_ADMIN_EMAIL ||
    roleLower === 'masteradmin' ||
    roleLower === 'master_admin' ||
    roleRow?.module_access?.is_master_admin === true
  );
}

export function isAdminRole(user, roleRow) {
  if (isMasterAdminRole(user, roleRow)) return true;
  const roleLower = norm(roleRow?.role);
  return roleLower === 'admin' || roleLower === 'superadmin' || roleLower === 'tenant_admin';
}

export function resolveUserTenantId(roleRow, fallbackEmail = '') {
  const explicit = String(roleRow?.tenant_id || '').trim();
  if (UUID_RE.test(explicit)) return explicit;

  const accessTenant = String(roleRow?.module_access?._tenantId || '').trim();
  if (UUID_RE.test(accessTenant)) return accessTenant;

  const compLower = norm(roleRow?.company || roleRow?.company_name);
  const emailLower = norm(roleRow?.email || roleRow?.emp_official_mail_id || fallbackEmail);

  if (compLower === 'tnt00001' || compLower.includes('supuja') || emailLower.includes('supuja')) {
    return SUPUJA_TENANT_ID;
  }
  if (
    compLower === 'tnt00003' ||
    compLower.includes('testing') ||
    emailLower.includes('testing') ||
    emailLower === 'sujitswanmis@gmail.com'
  ) {
    return TESTING_TENANT_ID;
  }
  return DEFAULT_SWAN_TENANT_ID;
}

export function isSwanTenantOrCompany(tenantId = '', company = '') {
  const tLower = norm(tenantId);
  const cLower = norm(company);
  if (tLower === DEFAULT_SWAN_TENANT_ID || tLower === 'tnt00002') return true;
  if (SWAN_COMPANIES.has(cLower)) return true;
  if (cLower.includes('swan') && !cLower.includes('testing')) return true;
  return false;
}

function extractAccessTokenFromSupabaseCookies(cookieList = []) {
  if (!Array.isArray(cookieList) || cookieList.length === 0) return null;
  const groups = new Map();

  for (const c of cookieList) {
    const name = String(c?.name || '');
    const m = name.match(/^(sb-[^-]+-auth-token)(?:\.(\d+))?$/);
    if (!m) continue;
    const base = m[1];
    const idx = m[2] !== undefined ? Number(m[2]) : -1;
    if (!groups.has(base)) groups.set(base, []);
    groups.get(base).push({ idx, value: String(c?.value || '') });
  }

  for (const parts of groups.values()) {
    parts.sort((a, b) => a.idx - b.idx);
    const raw = parts.map((p) => p.value).join('');
    if (!raw) continue;

    const candidates = [];
    if (raw.startsWith('base64-')) {
      try {
        const b64 = raw.slice(7).replace(/-/g, '+').replace(/_/g, '/');
        candidates.push(Buffer.from(b64, 'base64').toString('utf8'));
      } catch {}
    } else {
      try {
        candidates.push(decodeURIComponent(raw));
      } catch {}
      candidates.push(raw);
    }

    for (const jsonStr of candidates) {
      try {
        const parsed = JSON.parse(jsonStr);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed) && typeof parsed.access_token === 'string') {
          return parsed.access_token;
        }
        if (Array.isArray(parsed) && typeof parsed[0] === 'string') {
          return parsed[0];
        }
      } catch {}
    }
  }
  return null;
}

export async function getOptionalAuthenticatedUser({ allowCustomer = false, allowUnapproved = false } = {}) {
  const supabase = await createServerClient();
  let { data: { user } = {}, error } = await supabase.auth.getUser();
  const adminClient = getGuardAdminClient();

  if (error || !user?.id) {
    try {
      const hdrs = await headers();
      const authHeader = hdrs.get('authorization') || hdrs.get('Authorization') || '';
      const bearerMatch = authHeader.match(/^Bearer\s+(.+)$/i);
      const token = bearerMatch?.[1]?.trim();
      if (token && token.length > 20) {
        const res = await adminClient.auth.getUser(token);
        if (res?.data?.user?.id) {
          user = res.data.user;
          error = null;
        }
      }
    } catch {
      // headers() may not be available in non-request contexts
    }
  }

  if (error || !user?.id) {
    try {
      const cookieStore = await cookies();
      const cookieToken = extractAccessTokenFromSupabaseCookies(cookieStore.getAll());
      if (cookieToken && cookieToken.length > 20) {
        const res = await adminClient.auth.getUser(cookieToken);
        if (res?.data?.user?.id) {
          user = res.data.user;
          error = null;
        }
      }
    } catch {
      // cookies() may not be available outside request lifecycle
    }
  }

  if (error || !user?.id) {
    return null;
  }
  const { data: roleRow, error: roleError } = await adminClient
    .from('user_roles')
    .select('*')
    .eq('user_id', user.id)
    .maybeSingle();

  if (roleError) {
    throw new AuthGuardError(500, 'Unable to verify user permissions.');
  }

  const isMaster = isMasterAdminRole(user, roleRow);
  const roleLower = norm(roleRow?.role);
  const isCustomer = roleLower === 'customer';
  const isAdmin = isAdminRole(user, roleRow);

  if (!isMaster && !isCustomer && !allowUnapproved) {
    if (!roleRow) {
      throw new AuthGuardError(403, 'Workplace profile not found.');
    }
    if (roleRow.is_approved === false) {
      throw new AuthGuardError(403, 'Your account is pending administrator approval.');
    }
    const statusLower = norm(roleRow.emp_status || roleRow.module_access?.emp_status || 'active');
    if (INACTIVE_STATUSES.has(statusLower)) {
      throw new AuthGuardError(403, 'Your workplace access is currently inactive.');
    }
  }

  if (isCustomer && !allowCustomer) {
    return {
      user,
      roleRow: roleRow || null,
      isMaster: false,
      isAdmin: false,
      isCustomer: true,
      tenantId: resolveUserTenantId(roleRow, user.email),
      company: String(roleRow?.company || '').trim(),
      role: 'customer',
      adminClient,
    };
  }

  const tenantId = resolveUserTenantId(roleRow, user.email);
  let company = String(roleRow?.company || roleRow?.company_name || '').trim();
  if (!company) {
    if (tenantId === SUPUJA_TENANT_ID) company = 'SuPuja Creations';
    else if (tenantId === TESTING_TENANT_ID) company = 'Testing New Swan Group';
    else company = 'New Swan Group';
  }

  return {
    user,
    roleRow: roleRow || null,
    isMaster,
    isAdmin,
    isCustomer,
    tenantId,
    company,
    role: roleRow?.role || (isMaster ? 'Admin' : 'agent'),
    adminClient,
  };
}

export async function requireAuthenticatedUser(options = {}) {
  const actor = await getOptionalAuthenticatedUser(options);
  if (!actor) {
    throw new AuthGuardError(401, 'Authentication required.');
  }
  if (!options.allowCustomer && actor.isCustomer) {
    throw new AuthGuardError(403, 'Customer accounts cannot access internal workspace endpoints.');
  }
  return actor;
}

export async function requireAdminUser({ allowModuleKeys = [], requireWrite = false } = {}) {
  const actor = await requireAuthenticatedUser({ allowCustomer: false });
  if (actor.isMaster || actor.isAdmin) {
    return actor;
  }

  const ma = actor.roleRow?.module_access || {};
  const hasModuleGrant = allowModuleKeys.some((key) => {
    const mod = ma?.[key];
    if (!mod || typeof mod !== 'object') return false;
    if (requireWrite) {
      return mod.write === true || mod.edit === true || mod.add === true;
    }
    return mod.write === true || mod.edit === true || mod.add === true || mod.view === true;
  });

  if (!hasModuleGrant) {
    throw new AuthGuardError(403, 'Administrator permission required.');
  }
  return actor;
}

export async function requireMasterAdmin() {
  const actor = await requireAuthenticatedUser({ allowCustomer: false });
  if (!actor.isMaster) {
    throw new AuthGuardError(403, 'Master Admin permission required.');
  }
  return actor;
}

export async function requireAuthenticatedOrTrustedJob(options = {}) {
  if (isTrustedServerJob()) {
    return {
      trustedJob: true,
      isMaster: true,
      isAdmin: true,
      isCustomer: false,
      tenantId: DEFAULT_SWAN_TENANT_ID,
      company: '',
      adminClient: getGuardAdminClient(),
    };
  }
  return await requireAuthenticatedUser(options);
}

export async function requireAdminOrTrustedJob(options = {}) {
  if (isTrustedServerJob()) {
    return {
      trustedJob: true,
      isMaster: true,
      isAdmin: true,
      isCustomer: false,
      tenantId: DEFAULT_SWAN_TENANT_ID,
      company: '',
      adminClient: getGuardAdminClient(),
    };
  }
  return await requireAdminUser(options);
}

export function resolveScopedTenantId(actor, requestedTenantId = null) {
  if (actor?.trustedJob || actor?.isMaster) {
    return requestedTenantId || actor?.tenantId || DEFAULT_SWAN_TENANT_ID;
  }
  return actor?.tenantId || DEFAULT_SWAN_TENANT_ID;
}

export async function assertCanControlPlivoRoom(actor, roomName) {
  if (!roomName) {
    throw new AuthGuardError(400, 'Missing roomName');
  }
  if (actor.isMaster) {
    return { allowed: true };
  }

  const adminClient = actor.adminClient || getGuardAdminClient();
  const { data: session } = await adminClient
    .from('call_sessions')
    .select('id, room_name, agent_id')
    .eq('room_name', roomName)
    .maybeSingle();

  const { data: actorAgent } = await adminClient
    .from('call_agents')
    .select('id, is_active')
    .eq('user_id', actor.user.id)
    .maybeSingle();

  if (session?.agent_id && actorAgent?.id && String(session.agent_id) === String(actorAgent.id)) {
    return { session, allowed: true };
  }

  const hasCallAdminAccess =
    actor.isAdmin ||
    actor.roleRow?.module_access?.calladmin?.view === true ||
    actor.roleRow?.module_access?.calladmin?.write === true;

  if (hasCallAdminAccess) {
    if (!session?.agent_id) {
      return { session: null, allowed: true };
    }
    const { data: sessionAgent } = await adminClient
      .from('call_agents')
      .select('user_id')
      .eq('id', session.agent_id)
      .maybeSingle();
    if (sessionAgent?.user_id) {
      const { data: targetRole } = await adminClient
        .from('user_roles')
        .select('user_id, email, role, company, tenant_id, module_access')
        .eq('user_id', sessionAgent.user_id)
        .maybeSingle();
      if (targetRole) {
        assertCanManageTargetUser(actor, targetRole);
        return { session, allowed: true };
      }
    }
    return { session, allowed: true };
  }

  if (!session && actorAgent?.id && actorAgent.is_active !== false) {
    return { session: null, allowed: true };
  }

  throw new AuthGuardError(403, 'You do not have permission to control this call room.');
}

export function assertCanManageTargetUser(actor, targetRoleRow, { allowCustomer = true } = {}) {
  if (!targetRoleRow) {
    throw new AuthGuardError(404, 'Target user not found.');
  }

  const targetIsMaster = isMasterAdminRole({ email: targetRoleRow.email }, targetRoleRow);
  if (targetIsMaster && !actor.isMaster) {
    throw new AuthGuardError(403, 'Master Admin accounts can only be modified by Master Admin.');
  }

  if (actor.isMaster) {
    return;
  }

  const targetRoleLower = norm(targetRoleRow.role);
  if (targetRoleLower === 'customer') {
    if (!allowCustomer) {
      throw new AuthGuardError(403, 'Cannot manage customer account via this action.');
    }
    return;
  }

  const targetTenantId = resolveUserTenantId(targetRoleRow, targetRoleRow.email);
  if (targetTenantId !== actor.tenantId) {
    throw new AuthGuardError(403, 'Cross-tenant user management is not permitted.');
  }
}

export function assertSameTenantOrMaster(actor, requestedTenantId = '', requestedCompany = '') {
  if (actor.isMaster) {
    return;
  }
  const reqTenant = String(requestedTenantId || '').trim();
  const reqComp = String(requestedCompany || '').trim();

  if (reqTenant && UUID_RE.test(reqTenant) && reqTenant !== actor.tenantId) {
    throw new AuthGuardError(403, 'Access to another tenant workspace is not permitted.');
  }

  if (reqTenant && !UUID_RE.test(reqTenant)) {
    const reqLower = norm(reqTenant);
    if (reqLower === 'tnt00001' && actor.tenantId !== SUPUJA_TENANT_ID) {
      throw new AuthGuardError(403, 'Access to another tenant workspace is not permitted.');
    }
    if (reqLower === 'tnt00003' && actor.tenantId !== TESTING_TENANT_ID) {
      throw new AuthGuardError(403, 'Access to another tenant workspace is not permitted.');
    }
    if (reqLower === 'tnt00002' && actor.tenantId !== DEFAULT_SWAN_TENANT_ID) {
      throw new AuthGuardError(403, 'Access to another tenant workspace is not permitted.');
    }
  }

  if (reqComp && norm(reqComp) !== 'all' && norm(reqComp) !== 'all companies') {
    if (UUID_RE.test(reqComp)) {
      if (reqComp !== actor.tenantId) {
        throw new AuthGuardError(403, 'Access to another tenant workspace is not permitted.');
      }
      return;
    }
    const reqCompLower = norm(reqComp);
    if (/^tnt\d+$/i.test(reqCompLower)) {
      if (reqCompLower === 'tnt00001' && actor.tenantId !== SUPUJA_TENANT_ID) {
        throw new AuthGuardError(403, 'Access to another tenant workspace is not permitted.');
      }
      if (reqCompLower === 'tnt00003' && actor.tenantId !== TESTING_TENANT_ID) {
        throw new AuthGuardError(403, 'Access to another tenant workspace is not permitted.');
      }
      if (reqCompLower === 'tnt00002' && actor.tenantId !== DEFAULT_SWAN_TENANT_ID) {
        throw new AuthGuardError(403, 'Access to another tenant workspace is not permitted.');
      }
      if (['tnt00001', 'tnt00002', 'tnt00003'].includes(reqCompLower)) return;
    }
    const reqIsSwan = isSwanTenantOrCompany('', reqComp);
    const actorIsSwan = actor.tenantId === DEFAULT_SWAN_TENANT_ID;
    if (reqIsSwan && actorIsSwan) return;
    if (reqCompLower !== norm(actor.company)) {
      if (actor.tenantId === SUPUJA_TENANT_ID && reqCompLower.includes('supuja')) return;
      if (actor.tenantId === TESTING_TENANT_ID && reqCompLower.includes('testing')) return;
      throw new AuthGuardError(403, 'Access to another company workspace is not permitted.');
    }
  }
}

function isRestrictedIpAddress(ip) {
  const cleanIp = String(ip || '').trim().toLowerCase();
  if (!cleanIp) return true;

  if (net.isIPv4(cleanIp)) {
    const parts = cleanIp.split('.').map(Number);
    if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) return true;
    const [a, b] = parts;
    if (a === 0) return true; // 0.0.0.0/8
    if (a === 10) return true; // 10.0.0.0/8
    if (a === 127) return true; // 127.0.0.0/8 loopback
    if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local & cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
    if (a === 192 && b === 168) return true; // 192.168.0.0/16
    if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
    if (a >= 224) return true; // multicast/reserved
    return false;
  }

  if (net.isIPv6(cleanIp)) {
    if (cleanIp === '::' || cleanIp === '::1') return true;
    if (cleanIp.startsWith('::ffff:')) {
      return isRestrictedIpAddress(cleanIp.slice(7));
    }
    if (cleanIp.startsWith('fc') || cleanIp.startsWith('fd')) return true; // ULA fc00::/7
    if (cleanIp.startsWith('fe80') || cleanIp.startsWith('fe9') || cleanIp.startsWith('fea') || cleanIp.startsWith('feb')) {
      return true; // link-local fe80::/10
    }
    if (cleanIp.startsWith('ff')) return true; // multicast
    return false;
  }

  return true;
}

export async function assertSafePublicUrl(rawUrl) {
  let parsed;
  try {
    parsed = new URL(String(rawUrl || '').trim());
  } catch {
    throw new AuthGuardError(400, 'Invalid URL format.');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new AuthGuardError(400, 'Only http:// and https:// URLs are allowed.');
  }

  if (parsed.username || parsed.password) {
    throw new AuthGuardError(400, 'URL credentials are not allowed.');
  }

  const hostname = norm(parsed.hostname).replace(/^\[|\]$/g, '');
  if (
    !hostname ||
    hostname === 'localhost' ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal') ||
    hostname === 'metadata.google.internal' ||
    hostname === 'metadata'
  ) {
    throw new AuthGuardError(400, 'URL targets a restricted or private host.');
  }

  if (net.isIP(hostname)) {
    if (isRestrictedIpAddress(hostname)) {
      throw new AuthGuardError(400, 'URL targets a restricted or private IP address.');
    }
    return parsed.toString();
  }

  let resolved;
  try {
    resolved = await dns.lookup(hostname, { all: true });
  } catch {
    throw new AuthGuardError(400, 'Target URL hostname could not be resolved.');
  }

  if (!Array.isArray(resolved) || resolved.length === 0) {
    throw new AuthGuardError(400, 'Target URL hostname could not be resolved.');
  }

  for (const record of resolved) {
    if (isRestrictedIpAddress(record.address)) {
      throw new AuthGuardError(400, 'URL resolves to a restricted or private network address.');
    }
  }

  return parsed.toString();
}

const RATE_LIMIT_KEY = '__CRM_RATE_LIMIT_STORE__';
if (!global[RATE_LIMIT_KEY]) {
  global[RATE_LIMIT_KEY] = new Map();
}

export function checkRateLimit(key, { maxRequests = 5, windowMs = 60_000 } = {}) {
  const store = global[RATE_LIMIT_KEY];
  const now = Date.now();

  if (store.size > 2000) {
    for (const [k, entry] of store.entries()) {
      if (!entry || entry.resetAt <= now) {
        store.delete(k);
      }
    }
  }

  const existing = store.get(key);
  if (!existing || existing.resetAt <= now) {
    store.set(key, { count: 1, resetAt: now + windowMs });
    return { allowed: true, retryAfterSec: 0 };
  }

  if (existing.count >= maxRequests) {
    const retryAfterSec = Math.max(1, Math.ceil((existing.resetAt - now) / 1000));
    return { allowed: false, retryAfterSec };
  }

  existing.count += 1;
  return { allowed: true, retryAfterSec: 0 };
}

export function authErrorResponse(err, fallbackStatus = 500) {
  const status = err instanceof AuthGuardError ? err.status : (err?.status || fallbackStatus);
  const message = err?.message || 'Internal server error';
  return NextResponse.json({ success: false, error: message }, { status });
}
