'use server';

import {
  getGuardAdminClient,
  getOptionalAuthenticatedUser,
  resolveUserTenantId,
  UUID_RE,
  DEFAULT_SWAN_TENANT_ID,
  SUPUJA_TENANT_ID,
  INACTIVE_STATUSES,
} from '@/lib/serverAuthGuard';
import { createHandoverSignToken, verifyHandoverSignToken } from '@/lib/complianceHandoverToken';
import {
  collectAssetExpiryAlerts,
  complianceMilestones,
  invoiceAmounts,
  groupBillingSims,
  SUPPORTED_REMINDER_STAGES,
  daysUntilIST,
  extractLatestSignatureMetaFromLogs,
  formatEmployeeDisplay,
  getISTTodayISO,
  isContractKind,
  parseCustodySignatureMeta,
  resolveAlertTriggerStage,
} from '@/lib/complianceAssets';
import { getSubItemPermissions } from '@/utils/permissionUtils';
import { getUserBranchAccess, matchesCompanyToken } from '@/utils/branchAccess';
import { getTenantBranches } from '@/app/actions/tenantBranches';

const STORAGE_BUCKET = 'compliance_asset_docs';
const ALLOWED_MIMES = new Set([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/webp',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-excel',
]);

function isMissingTableError(err) {
  const msg = String(err?.message || err || '');
  return (
    err?.code === '42P01' ||
    /relation\s+"?public\.(compliance_|company_assets|asset_)/i.test(msg) ||
    /Could not find the table\s+'public\.(compliance_|company_assets|asset_)/i.test(msg)
  );
}

function normEmail(v) {
  return String(v || '').trim().toLowerCase();
}

function normCode(v) {
  return String(v || '').trim().toUpperCase();
}

// User Manage owns emp_id. emp_code is only the fallback for profiles without it.
function employeeCode(user) {
  return String(user?.emp_id ?? '').trim() || String(user?.emp_code ?? '').trim();
}

function holderProfile(user) {
  const emp_code = employeeCode(user);
  const name = String(user?.emp_name || '').trim();
  // Old display names can still end in " - 12345" after an ID-only change.
  const label = String(user?.emp_id ?? '').trim() ? name.replace(/\s+[-–]\s+\d{3,10}$/, '') : name;
  const emp_name = label ? formatEmployeeDisplay(label, emp_code, 'clean_name') : '';
  return { emp_code, emp_name };
}

// Project the current identity on linked assets only. Custody logs remain snapshots.
function currentHolder(asset, profile) {
  if (!asset?.assigned_user_id || !profile) return asset;
  return {
    ...asset,
    assigned_emp_code: profile.emp_code || asset.assigned_emp_code,
    assigned_emp_name: profile.emp_name || asset.assigned_emp_name,
  };
}

async function linkedProfile(db, tenantId, userId, required = false) {
  if (!userId) return null;
  const { data, error } = await db.from('user_roles')
    .select('emp_id, emp_code, emp_name')
    .eq('tenant_id', tenantId).eq('user_id', userId).maybeSingle();
  if (error) throw error;
  if (!data && required) throw new Error('Employee not found in this workspace. Refresh and select the employee again.');
  return data ? holderProfile(data) : null;
}

function getActorIds(actor) {
  return {
    userId: actor.user?.id ? String(actor.user.id) : null,
    empCode: normCode(employeeCode(actor.roleRow)),
    legacyCode: normCode(actor.roleRow?.emp_code),
    email: normEmail(actor.user?.email || actor.roleRow?.email || actor.roleRow?.emp_official_mail_id),
  };
}

function isAssetAssignedToIds(asset, ids) {
  if (!asset) return false;
  if (ids.userId && asset.assigned_user_id) return String(asset.assigned_user_id) === ids.userId;
  if (!asset.assigned_user_id && ids.legacyCode && normCode(asset.assigned_emp_code) === ids.legacyCode) return true;
  if (ids.empCode && asset.assigned_emp_code && normCode(asset.assigned_emp_code) === ids.empCode) return true;
  if (ids.email && asset.assigned_email && normEmail(asset.assigned_email) === ids.email) return true;
  return false;
}

function findInactiveForAsset(asset, inactiveMap) {
  if (!asset || !inactiveMap) return null;
  if (asset.assigned_user_id) {
    return inactiveMap.get(`uid:${asset.assigned_user_id}`) || null;
  }
  const code = normCode(asset.assigned_emp_code);
  if (code && inactiveMap.has(`code:${code}`)) {
    return inactiveMap.get(`code:${code}`);
  }
  const em = normEmail(asset.assigned_email);
  if (em && inactiveMap.has(`email:${em}`)) {
    return inactiveMap.get(`email:${em}`);
  }
  return null;
}

const CUSTOM_FIELDS_MARKER = '\n\n[Custom Fields]\n';

function escapeRegExp(str) {
  return String(str || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function cleanTagPrefixToken(val) {
  return String(val || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 20);
}

function deriveBranchCodeFromName(branchName) {
  const raw = String(branchName || '').trim();
  if (!raw) return 'HO';
  const lower = raw.toLowerCase();
  if (lower === 'head office' || lower === 'headquarters' || lower === 'hq') return 'HO';
  const words = raw
    .replace(/[()]/g, ' ')
    .split(/[\s/&_-]+/)
    .map((w) => w.replace(/[^a-zA-Z0-9]/g, ''))
    .filter((w) => w.length > 0 && !['the', 'and', 'of'].includes(w.toLowerCase()));
  if (words.length >= 2) {
    return words.map((w) => w[0].toUpperCase()).join('').slice(0, 8) || 'HO';
  }
  if (words.length === 1) {
    return words[0].toUpperCase().slice(0, 8);
  }
  return 'HO';
}

function buildBranchPrefixMap(branches = []) {
  const map = new Map();
  for (const b of branches || []) {
    const preferred =
      cleanTagPrefixToken(b?.custom_code || b?.legacy_code) ||
      (b?.branch_code && !/^TNT\d+-B\d+$/i.test(String(b.branch_code)) ? cleanTagPrefixToken(b.branch_code) : '') ||
      deriveBranchCodeFromName(b?.branch_name || b?.name || '');
    if (!preferred) continue;
    const keys = [b?.branch_name, b?.name, b?.location_name, b?.branch_code, b?.id, b?.custom_code, b?.legacy_code];
    for (const k of keys) {
      const cleanK = String(k || '').trim().toLowerCase();
      if (cleanK && !map.has(cleanK)) map.set(cleanK, preferred);
    }
  }
  return map;
}

async function loadTenantBranchPrefixMap(tenantId) {
  try {
    const res = await getTenantBranches(tenantId || 'Default');
    if (res?.success && Array.isArray(res.branches)) {
      return buildBranchPrefixMap(res.branches);
    }
  } catch {}
  return new Map();
}

function resolveTagBasePrefix({ branchName = 'Head Office', customPrefix = '', branchPrefixMap = new Map() } = {}) {
  const customClean = cleanTagPrefixToken(customPrefix);
  if (customClean) {
    if (customClean === 'AST' || customClean.endsWith('-AST')) return `${customClean}-`;
    return `${customClean}-AST-`;
  }
  const branchKey = String(branchName || '').trim().toLowerCase();
  const mappedCode = branchPrefixMap.get(branchKey) || deriveBranchCodeFromName(branchName);
  const code = cleanTagPrefixToken(mappedCode) || 'HO';
  if (code === 'AST' || code.endsWith('-AST')) return `${code}-`;
  return `${code}-AST-`;
}

function generateNextBranchAssetTag(existingTags = [], tagBasePrefix = 'HO-AST-') {
  const seen = new Set();
  let maxNum = 0;
  const rx = new RegExp(`^${escapeRegExp(tagBasePrefix)}(\\d+)$`, 'i');
  for (const raw of existingTags || []) {
    const upper = String(raw || '').trim().toUpperCase();
    if (!upper) continue;
    seen.add(upper);
    const m = upper.match(rx);
    if (m) {
      const n = Number(m[1]);
      if (Number.isFinite(n) && n > maxNum) maxNum = n;
    }
  }
  let next = maxNum + 1;
  let candidate = `${tagBasePrefix}${String(next).padStart(4, '0')}`;
  while (seen.has(candidate)) {
    next += 1;
    candidate = `${tagBasePrefix}${String(next).padStart(4, '0')}`;
  }
  return candidate;
}

function normalizeCustomFieldsObject(raw) {
  if (!raw) return {};
  const out = {};
  const pushPair = (k, v) => {
    const key = String(k || '').trim().slice(0, 80);
    const val = v === null || v === undefined ? '' : String(v).trim().slice(0, 300);
    if (key && val !== '') out[key] = val;
  };
  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (item && typeof item === 'object') {
        pushPair(item.key ?? item.label ?? item.name, item.value ?? item.val);
      }
    }
    return out;
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return {};
    if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
      try {
        return normalizeCustomFieldsObject(JSON.parse(trimmed));
      } catch {}
    }
    for (const part of trimmed.split(/[;\n]+/)) {
      const idx = part.indexOf(':');
      if (idx > 0) {
        pushPair(part.slice(0, idx), part.slice(idx + 1));
      }
    }
    return out;
  }
  if (typeof raw === 'object') {
    for (const [k, v] of Object.entries(raw)) {
      pushPair(k, v);
    }
  }
  return out;
}

function hydrateAssetRow(row) {
  if (!row || typeof row !== 'object') return row;
  const colFields = normalizeCustomFieldsObject(row.custom_fields_json);
  const rawNotes = typeof row.notes === 'string' ? row.notes : '';
  const markerIdx = rawNotes.indexOf(CUSTOM_FIELDS_MARKER);
  if (markerIdx === -1) {
    return {
      ...row,
      custom_fields_json: colFields,
    };
  }
  const cleanNotes = rawNotes.slice(0, markerIdx).trim() || null;
  const blockText = rawNotes.slice(markerIdx + CUSTOM_FIELDS_MARKER.length);
  const noteFields = normalizeCustomFieldsObject(blockText);
  return {
    ...row,
    notes: cleanNotes,
    custom_fields_json: Object.keys(colFields).length > 0 ? colFields : noteFields,
  };
}

function isMissingCustomFieldsColumnError(err) {
  const msg = String(err?.message || err || '');
  return (
    err?.code === 'PGRST204' ||
    err?.code === '42703' ||
    /custom_fields_json/i.test(msg)
  );
}

async function persistAssetRecord(db, { id = null, tenantId, record, createdBy = null, customFields = {} }) {
  const cleanFields = normalizeCustomFieldsObject(customFields);
  const baseNotes = typeof record.notes === 'string'
    ? record.notes.split(CUSTOM_FIELDS_MARKER)[0].trim() || null
    : null;
  const withCol = {
    ...record,
    notes: baseNotes,
    custom_fields_json: cleanFields,
  };

  const runSave = async (payload) => {
    if (id) {
      return db
        .from('company_assets')
        .update(payload)
        .eq('id', id)
        .eq('tenant_id', tenantId)
        .select('*')
        .single();
    }
    return db
      .from('company_assets')
      .insert({ ...payload, ...(createdBy ? { created_by: createdBy } : {}) })
      .select('*')
      .single();
  };

  let res = await runSave(withCol);
  if (res.error && isMissingCustomFieldsColumnError(res.error)) {
    const lines = Object.entries(cleanFields).map(([k, v]) => `${k}: ${v}`);
    const fallbackNotes = lines.length > 0
      ? `${baseNotes || ''}${CUSTOM_FIELDS_MARKER}${lines.join('\n')}`
      : baseNotes;
    const withoutCol = { ...record, notes: fallbackNotes || null };
    res = await runSave(withoutCol);
  }
  if (res.error) throw res.error;
  return hydrateAssetRow(res.data);
}

const COMPLIANCE_SUBTAB_IDS = [
  'dashboard',
  'compliance_vault',
  'contracts_renewals',
  'monthly_billing',
  'alerts_calendar',
  'assets_register',
  'asset_custody',
  'maintenance_logs',
  'audit_export',
];

// Stable ordering avoids losing records that have the same timestamp.
async function readPages(query, key = 'id') {
  const rows = [];
  const size = 400;
  const ordered = query.order(key, { ascending: true });
  for (let offset = 0; ; offset += size) {
    const { data, error } = await ordered.range(offset, offset + size - 1);
    if (error) throw error;
    rows.push(...(data || []));
    if (!data || data.length < size) return { data: rows, error: null };
  }
}

async function fetchMonthlyBillingSafe(db, tenantId, safeSince = null, directoryUserNames = {}) {
  try {
    let accQ = db
      .from('compliance_billing_accounts')
      .select('*')
      .eq('tenant_id', tenantId);
    let invQ = db
      .from('compliance_monthly_invoices')
      .select('*')
      .eq('tenant_id', tenantId);

    if (safeSince) {
      accQ = accQ.gte('updated_at', safeSince);
      invQ = invQ.gte('updated_at', safeSince);
    } else {
      accQ = accQ.eq('is_archived', false).order('account_name', { ascending: true });
      invQ = invQ.eq('is_archived', false).order('due_date', { ascending: false, nullsFirst: false }).order('created_at', { ascending: false });
    }

    const [accRes, invRes] = await Promise.all([readPages(accQ), readPages(invQ)]);
    if (accRes.error) throw accRes.error;
    if (invRes.error) throw invRes.error;

    return {
      billingAccounts: enrichAuditActorNames(accRes.data || [], directoryUserNames),
      monthlyInvoices: enrichAuditActorNames(invRes.data || [], directoryUserNames),
      billingSchemaPending: false,
    };
  } catch (err) {
    if (isMissingTableError(err)) {
      return {
        billingAccounts: [],
        monthlyInvoices: [],
        billingSchemaPending: true,
      };
    }
    throw err;
  }
}

async function requireComplianceActor({ write = false, manage = false, exportAccess = false, subTabId = null, allowSelfAssetAck = false, requestedTenantId = null } = {}) {
  const auth = await getOptionalAuthenticatedUser({ allowCustomer: false });
  if (!auth?.user?.id || auth.isCustomer) {
    throw new Error('Please sign in with an active workplace account.');
  }

  const db = auth.adminClient;
  const moduleAccess = auth.roleRow?.module_access || {};
  const userRole = auth.roleRow?.role || '';
  const mod = moduleAccess?.compliance_assets;
  const isPrivileged = auth.isMaster || auth.isAdmin;
  const canView = isPrivileged || mod === true || mod?.view === true;
  const canWrite = isPrivileged || (canView && (mod?.add === true || mod?.edit === true || mod?.write === true || mod === true));
  const canManage = isPrivileged || (canView && mod?.is_manager === true);
  const canExport = isPrivileged || (canView && (mod === true || mod?.export === true || canManage));

  if (!allowSelfAssetAck) {
    if (!canView) {
      throw new Error('You do not have permission to access Compliance & Assets.');
    }
    if (subTabId && !isPrivileged && mod !== true) {
      const hasExplicitSub = (mod?.sub_items?.[subTabId] ?? mod?.[subTabId]) !== undefined;
      const effectiveSubId = subTabId === 'monthly_billing' && !hasExplicitSub ? 'contracts_renewals' : subTabId;
      const subPerm = getSubItemPermissions(moduleAccess, userRole, 'compliance_assets', effectiveSubId);
      if (!subPerm.view) {
        throw new Error('You do not have permission to access this Compliance & Assets section.');
      }
      if (write && !subPerm.add && !subPerm.edit) {
        throw new Error('Read-only access: you cannot create or modify records in this section.');
      }
    } else if (write && !canWrite) {
      throw new Error('Read-only access: you cannot create or modify Compliance/Asset records.');
    }
    if (exportAccess && !canExport) {
      throw new Error('You do not have permission to export Compliance & Assets data.');
    }
    if (manage && !canManage) {
      throw new Error('Only Administrators or Module Managers can perform this action.');
    }
  }

  let tenantId = auth.tenantId;
  if (auth.isMaster && requestedTenantId && UUID_RE.test(String(requestedTenantId).trim())) {
    tenantId = String(requestedTenantId).trim();
  }

  const isHqOrDefault = tenantId === DEFAULT_SWAN_TENANT_ID || tenantId === SUPUJA_TENANT_ID;
  if (!auth.isMaster && !isHqOrDefault) {
    const { data: ent } = await db
      .from('tenant_entitlements')
      .select('is_enabled')
      .eq('tenant_id', tenantId)
      .eq('module_key', 'COMPLIANCE_ASSETS')
      .maybeSingle();
    if (!ent || ent.is_enabled !== true) {
      throw new Error('Compliance Vault & Company Assets add-on is not enabled for this workspace.');
    }
  }

  const subTabs = {};
  for (const tid of COMPLIANCE_SUBTAB_IDS) {
    if (isPrivileged || mod === true) {
      subTabs[tid] = { view: true, write: true };
    } else {
      const sp = getSubItemPermissions(moduleAccess, userRole, 'compliance_assets', tid);
      subTabs[tid] = { view: Boolean(sp.view), write: Boolean(sp.add || sp.edit) };
    }
  }
  const hasExplicitMonthly = (mod?.sub_items?.monthly_billing ?? mod?.monthly_billing) !== undefined;
  if (!isPrivileged && !hasExplicitMonthly && subTabs.contracts_renewals) {
    subTabs.monthly_billing = { ...subTabs.contracts_renewals };
  }

  const actorName = auth.roleRow?.emp_name || auth.roleRow?.name || auth.user.email || 'User';
  const actorRole = auth.isMaster
    ? 'MASTER_ADMIN'
    : auth.isAdmin
      ? 'ADMIN'
      : canManage
        ? 'OPS_MANAGER'
        : canWrite
          ? 'OPS_ADMIN'
          : 'EMPLOYEE';

  return {
    db,
    tenantId,
    user: auth.user,
    roleRow: auth.roleRow,
    isMaster: auth.isMaster,
    isAdmin: auth.isAdmin,
    actorName,
    actorRole,
    perms: {
      view: canView,
      add: canWrite,
      edit: canWrite,
      export: canExport,
      manage: canManage,
      selfOnly: !canWrite && !canManage && !isPrivileged &&
        !COMPLIANCE_SUBTAB_IDS.some(key => key !== 'asset_custody' && subTabs[key].view),
      custodySelfOnly: !canWrite && !canManage && !isPrivileged,
      privileged: isPrivileged,
      subTabs,
    },
  };
}

async function writeComplianceAudit(actor, { action, entityType, entityId = null, summary = '' }) {
  try {
    await actor.db.from('compliance_assets_audit_logs').insert({
      tenant_id: actor.tenantId,
      actor_user_id: actor.user.id,
      actor_email: actor.user.email || null,
      actor_name: actor.actorName,
      actor_role: actor.actorRole,
      action,
      entity_type: entityType,
      entity_id: entityId,
      summary,
    });
  } catch (err) {
    console.warn('compliance_assets_audit_logs write warning:', err?.message);
  }
}

async function fetchTenantDirectory(db, tenantId) {
  const { data: users, error } = await readPages(db
    .from('user_roles')
    .select('user_id, email, emp_official_mail_id, emp_name, emp_id, emp_code, department, company, branch_name, role, emp_status, is_approved, tenant_id, module_access'), 'user_id');
  if (error) throw error;

  const active = [];
  const inactiveMap = new Map();
  const userNameById = new Map();
  const holdersById = new Map();
  const legacyCodes = new Map();

  for (const u of users || []) {
    if (String(u.role || '').trim().toLowerCase() === 'customer') continue;
    if (resolveUserTenantId(u, u.email || u.emp_official_mail_id || '') !== tenantId) continue;
    const profile = holderProfile(u);
    if (u.user_id) holdersById.set(u.user_id, profile);
    const displayName = String(u.emp_name || profile.emp_code || u.email || u.emp_official_mail_id || '').trim();
    if (u.user_id && displayName) {
      userNameById.set(String(u.user_id), displayName);
    }


    const email = normEmail(u.email || u.emp_official_mail_id);
    const empCode = profile.emp_code;
    const empKey = u.user_id ? String(u.user_id) : (normCode(empCode) ? `code:${normCode(empCode)}` : email);
    if (!empKey) continue;

    const st = String(u.emp_status || u.module_access?.emp_status || 'active').trim().toLowerCase();
    const isInactive = u.is_approved === false || INACTIVE_STATUSES.has(st);

    if (isInactive) {
      const info = {
        emp_name: profile.emp_name || empCode || email || 'Staff',
        emp_code: empCode,
        emp_status: u.emp_status || 'Inactive',
        department: u.department || 'General',
      };
      if (u.user_id) inactiveMap.set(`uid:${u.user_id}`, info);
      if (normCode(empCode)) inactiveMap.set(`code:${normCode(empCode)}`, info);
      if (email) inactiveMap.set(`email:${email}`, info);
    } else if (st !== 'draft') {
      if (u.emp_code && normCode(u.emp_code) !== normCode(empCode)) legacyCodes.set(empKey, normCode(u.emp_code));
      active.push({
        emp_key: empKey,
        user_id: u.user_id || null,
        email,
        emp_code: empCode,
        emp_name: profile.emp_name || empCode || (email ? email.split('@')[0] : 'Employee'),
        department: u.department || 'General',
        branch_name: u.branch_name || u.company || 'Head Office',
      });
    }
  }

  active.sort((a, b) => a.emp_name.localeCompare(b.emp_name));
  return { active, inactiveMap, userNameById, holdersById, legacyCodes };
}

const VALID_CUSTOM_CATEGORY_KINDS = new Set([
  'LICENSE',
  'VEHICLE_DOC',
  'CONTRACT',
  'RENT_LEASE',
  'INSURANCE',
  'AMC',
  'SUBSCRIPTION',
]);

function extractCustomCategories({ customLogRows = [], itemRows = [], assetRows = [] } = {}) {
  const buckets = {
    licenses: new Map(),
    contracts: new Map(),
    assets: new Map(),
  };
  const byKind = {};
  for (const k of VALID_CUSTOM_CATEGORY_KINDS) byKind[k] = new Map();

  const push = (bucket, raw) => {
    const clean = String(raw || '').trim();
    if (!clean) return;
    const key = clean.toLowerCase();
    if (!bucket.has(key)) bucket.set(key, clean);
  };
  for (const row of customLogRows || []) {
    const et = String(row?.entity_type || '').trim();
    const [baseType, kindTag] = et.split(':');
    const cleanKind = String(kindTag || '').trim().toUpperCase();
    if (baseType === 'custom_category_licenses') {
      push(buckets.licenses, row.summary);
      if (VALID_CUSTOM_CATEGORY_KINDS.has(cleanKind)) push(byKind[cleanKind], row.summary);
    } else if (baseType === 'custom_category_contracts') {
      push(buckets.contracts, row.summary);
      if (VALID_CUSTOM_CATEGORY_KINDS.has(cleanKind)) push(byKind[cleanKind], row.summary);
    } else if (baseType === 'custom_category_assets') {
      push(buckets.assets, row.summary);
    }
  }
  for (const it of itemRows || []) {
    if (isContractKind(it?.record_kind)) push(buckets.contracts, it?.category);
    else push(buckets.licenses, it?.category);
    const kind = String(it?.record_kind || '').trim().toUpperCase();
    if (VALID_CUSTOM_CATEGORY_KINDS.has(kind)) push(byKind[kind], it?.category);
  }
  for (const a of assetRows || []) {
    push(buckets.assets, a?.asset_category);
  }
  const byKindArrays = {};
  for (const [k, m] of Object.entries(byKind)) {
    byKindArrays[k] = Array.from(m.values());
  }
  return {
    licenses: Array.from(buckets.licenses.values()),
    contracts: Array.from(buckets.contracts.values()),
    assets: Array.from(buckets.assets.values()),
    byKind: byKindArrays,
  };
}

function enrichAuditActorNames(rows = [], userNameById = new Map(), fallbackName = 'Admin') {
  return (rows || []).map((row) => ({
    ...row,
    created_by_name: row.created_by ? (userNameById.get(String(row.created_by)) || fallbackName) : fallbackName,
    updated_by_name: row.updated_by
      ? (userNameById.get(String(row.updated_by)) || fallbackName)
      : (row.created_by ? (userNameById.get(String(row.created_by)) || fallbackName) : fallbackName),
  }));
}

/**
 * 1. Load complete Compliance & Assets Workspace snapshot
 */
export async function getComplianceAssetsWorkspace({ requestedTenantId = null, branch = 'All' } = {}) {
  try {
    const actor = await requireComplianceActor({ requestedTenantId });
    const { db, tenantId } = actor;
    const ids = getActorIds(actor);
    const serverSyncedAt = new Date().toISOString();

    if (actor.perms.selfOnly && (!branch || branch === "All" || branch === "All Branches")) {
      const { data: allAssigned, error: aErr } = await readPages(db
        .from('company_assets')
        .select('*')
        .eq('tenant_id', tenantId)
        .eq('is_archived', false)
        .eq('status', 'ASSIGNED')
        .order('assigned_at', { ascending: false }));
      if (aErr) throw aErr;
      const myAssets = (allAssigned || []).filter((a) => isAssetAssignedToIds(a, ids))
        .map(row => currentHolder(hydrateAssetRow(row), holderProfile(actor.roleRow)));

      return {
        success: true,
        tenantId,
        serverSyncedAt,
        perms: actor.perms,
        actor: { name: actor.actorName, role: actor.actorRole, email: ids.email, userId: ids.userId, empCode: ids.empCode },
        items: [],
        renewals: [],
        alertLogs: [],
        assets: myAssets,
        myAssets,
        custodyLogs: [],
        maintenanceLogs: [],
        auditLogs: [],
        employees: [],
        inactiveDirectory: {},
        exitClearanceAlerts: [],
      };
    }

    const [
      itemsRes,
      renewalsRes,
      alertsRes,
      assetsRes,
      custodyRes,
      maintRes,
      auditRes,
      customCatRes,
      directory,
    ] = await Promise.all([
      readPages(db.from('compliance_items').select('*').eq('tenant_id', tenantId).eq('is_archived', false).order('expiry_date', { ascending: true, nullsFirst: false })),
      readPages(db.from('compliance_renewal_history').select('*').eq('tenant_id', tenantId).order('renewed_at', { ascending: false })),
      readPages(db.from('compliance_alert_logs').select('*').eq('tenant_id', tenantId).order('sent_at', { ascending: false })),
      readPages(db.from('company_assets').select('*').eq('tenant_id', tenantId).eq('is_archived', false).order('updated_at', { ascending: false, nullsFirst: false }).order('created_at', { ascending: false })),
      readPages(db.from('asset_custody_logs').select('*').eq('tenant_id', tenantId).order('created_at', { ascending: false })),
      readPages(db.from('asset_maintenance_logs').select('*').eq('tenant_id', tenantId).order('service_date', { ascending: false })),
      readPages(db.from('compliance_assets_audit_logs').select('*').eq('tenant_id', tenantId).order('created_at', { ascending: false })),
      readPages(db.from('compliance_assets_audit_logs').select('entity_type, summary').eq('tenant_id', tenantId).eq('action', 'ADD_CUSTOM_CATEGORY').order('created_at', { ascending: true })),
      fetchTenantDirectory(db, tenantId),
    ]);

    if (itemsRes.error) throw itemsRes.error;
    if (renewalsRes.error) throw renewalsRes.error;
    if (alertsRes.error) throw alertsRes.error;
    if (assetsRes.error) throw assetsRes.error;
    if (custodyRes.error) throw custodyRes.error;
    if (maintRes.error) throw maintRes.error;
    if (auditRes.error) throw auditRes.error;
    if (customCatRes.error) throw customCatRes.error;

    const billingData = await fetchMonthlyBillingSafe(db, tenantId, null, directory.userNameById);

    const { subTabs, privileged, custodySelfOnly } = actor.perms;
    const allowed = key => actor.perms.selfOnly ? key === 'asset_custody' : subTabs[key]?.view === true;
    const access = getUserBranchAccess({ ...actor.roleRow, isMasterAdmin: privileged }, tenantId);
    const restricted = !privileged && !access.isAllBranches;
    const filter = branch && branch !== 'All' && branch !== 'All Branches' ? String(branch) : '';
    const branches = filter || restricted ? (await getTenantBranches(tenantId))?.branches || [] : [];
    const aliasMap = new Map();
    for (const b of branches) {
      const values = [b.branch_name, b.branch_code, b.custom_code, b.legacy_code, b.name].filter(Boolean);
      for (const v of values) aliasMap.set(normCode(v), values);
    }
    const aliases = value => aliasMap.get(normCode(value)) || [value];
    const permitted = [...(access.allowedCompanies || []), ...(access.allowedBranchNames || []), ...(access.allowedBranchCodes || [])];
    const inScope = row => {
      const values = aliases(row.branch_name);
      return (!filter || values.some(v => matchesCompanyToken(v, aliases(filter)))) &&
        (!restricted || !permitted.length || values.some(v => matchesCompanyToken(v, permitted)));
    };
    const items = enrichAuditActorNames(itemsRes.data.filter(row => inScope(row) &&
      allowed(isContractKind(row.record_kind) ? 'contracts_renewals' : 'compliance_vault')), directory.userNameById);
    const itemIds = new Set(items.map(row => row.id));
    const showRegister = allowed('assets_register') || (allowed('asset_custody') && !custodySelfOnly);
    const billingAccounts = allowed('monthly_billing') ? billingData.billingAccounts.filter(inScope) : [];
    const scopedAssets = enrichAuditActorNames(assetsRes.data.filter(row => inScope(row) && (showRegister ||
      (allowed('asset_custody') && isAssetAssignedToIds(row, ids)) || allowed('maintenance_logs') ||
      (allowed('monthly_billing') && /sim/i.test(row.asset_category)))), directory.userNameById)
      .map(row => currentHolder(hydrateAssetRow(row), directory.holdersById.get(row.assigned_user_id)));
    // Match before redaction so billing-only viewers get the same totals without private SIM fields.
    const linkedAccounts = new Map();
    if (!showRegister && billingAccounts.length) {
      for (const [accountId, sims] of groupBillingSims(scopedAssets, billingAccounts).groups) {
        for (const sim of sims) linkedAccounts.set(sim.id, accountId);
      }
    }
    const assets = scopedAssets.map(row => showRegister || (allowed('asset_custody') && isAssetAssignedToIds(row, ids)) ? row : ({
        billing_match_id: linkedAccounts.get(row.id) || null,
        id: row.id, asset_name: row.asset_name, asset_tag: row.asset_tag, branch_name: row.branch_name,
        asset_category: row.asset_category, status: row.status, vendor_name: row.vendor_name, brand_model: row.brand_model,
      }));
    const assetIds = new Set(assets.map(row => row.id));
    const accountIds = new Set(billingAccounts.map(row => row.id));
    const monthlyInvoices = billingData.monthlyInvoices.filter(row => accountIds.has(row.account_id));
    const visibleIds = new Set([...itemIds, ...assetIds, ...accountIds, ...monthlyInvoices.map(row => row.id)]);
    const unrestricted = !filter && !restricted && COMPLIANCE_SUBTAB_IDS.every(allowed) && !custodySelfOnly;
    const history = (rows, key, ids) => rows.filter(row => ids.has(row[key]));
    const auditLogs = allowed('audit_export') ? auditRes.data.filter(row => unrestricted || visibleIds.has(row.entity_id)) : [];
    const alertLogs = allowed('alerts_calendar') ? alertsRes.data.filter(row => unrestricted ||
      itemIds.has(row.item_id) || (showRegister && assetIds.has(row.asset_id)) ||
      (row.invoice_id && visibleIds.has(row.invoice_id))) : [];
    const customCategories = extractCustomCategories({
      customLogRows: unrestricted ? customCatRes.data : [],
      itemRows: items,
      assetRows: assets,
    });
    const myAssets = assets.filter((a) => a.status === 'ASSIGNED' && isAssetAssignedToIds(a, ids));
    const inactiveDirectory = Object.fromEntries(directory.inactiveMap.entries());

    // Exit Clearance Radar: Assigned assets held by inactive/resigned/terminated staff (matched by user_id / emp_code / email)
    const exitClearanceAlerts = assets
      .filter((a) => a.status === 'ASSIGNED' && findInactiveForAsset(a, directory.inactiveMap))
      .map((a) => ({
        asset: a,
        employeeInfo: findInactiveForAsset(a, directory.inactiveMap),
      }));

    return {
      success: true,
      tenantId,
      serverSyncedAt,
      perms: actor.perms,
      actor: { name: actor.actorName, role: actor.actorRole, email: ids.email, userId: ids.userId, empCode: ids.empCode },
      items,
      renewals: history(renewalsRes.data, 'item_id', itemIds),
      alertLogs,
      assets,
      myAssets,
      custodyLogs: allowed('asset_custody') && !custodySelfOnly ? history(custodyRes.data, 'asset_id', assetIds) : [],
      maintenanceLogs: allowed('maintenance_logs') ? history(maintRes.data, 'asset_id', assetIds) : [],
      auditLogs,
      employees: actor.perms.edit ? directory.active.filter(inScope) : [],
      inactiveDirectory: showRegister && actor.perms.edit ? inactiveDirectory : {},
      exitClearanceAlerts,
      customCategories,
      billingAccounts,
      monthlyInvoices,
      allowDelta: unrestricted && privileged,
      billingSchemaPending: billingData.billingSchemaPending,
    };
  } catch (err) {
    if (isMissingTableError(err)) {
      return {
        success: false,
        schemaPending: true,
        error: 'Compliance & Assets database tables are not initialized yet. Please execute migrations/73_compliance_assets_core.sql in Supabase.',
      };
    }
    return { success: false, error: err?.message || 'Failed to load Compliance & Assets workspace.' };
  }
}

/**
 * 1b. Incremental Delta Sync — fetches ONLY rows created/updated after `since`
 */
export async function getComplianceAssetsDelta({ requestedTenantId = null, since = null, viewerId = null } = {}) {
  try {
    const actor = await requireComplianceActor({ requestedTenantId });
    const { db, tenantId } = actor;
    const ids = getActorIds(actor);
    const serverSyncedAt = new Date().toISOString();

    if (!since || Number.isNaN(Date.parse(since))) {
      return { success: false, requiresFullSync: true, error: 'Missing sync cursor.' };
    }

    const safeSince = new Date(Date.parse(since) - 2000).toISOString();

    if (!actor.perms.privileged || ids.userId !== viewerId) {
      return { success: false, requiresFullSync: true };
    }

    const [
      itemsRes,
      renewalsRes,
      alertsRes,
      assetsRes,
      custodyRes,
      maintRes,
      auditRes,
      customCatRes,
      directory,
    ] = await Promise.all([
      readPages(db.from('compliance_items').select('*').eq('tenant_id', tenantId).gte('updated_at', safeSince)),
      readPages(db.from('compliance_renewal_history').select('*').eq('tenant_id', tenantId).gte('renewed_at', safeSince)),
      readPages(db.from('compliance_alert_logs').select('*').eq('tenant_id', tenantId).gte('sent_at', safeSince)),
      readPages(db.from('company_assets').select('*').eq('tenant_id', tenantId).gte('updated_at', safeSince)),
      readPages(db.from('asset_custody_logs').select('*').eq('tenant_id', tenantId).gte('recorded_at', safeSince)),
      readPages(db.from('asset_maintenance_logs').select('*').eq('tenant_id', tenantId).gte('updated_at', safeSince)),
      readPages(db.from('compliance_assets_audit_logs').select('*').eq('tenant_id', tenantId).gte('created_at', safeSince)),
      readPages(db.from('compliance_assets_audit_logs').select('entity_type, summary, created_at').eq('tenant_id', tenantId).eq('action', 'ADD_CUSTOM_CATEGORY').order('created_at', { ascending: true })),
      fetchTenantDirectory(db, tenantId),
    ]);

    if (itemsRes.error) throw itemsRes.error;
    if (renewalsRes.error) throw renewalsRes.error;
    if (alertsRes.error) throw alertsRes.error;
    if (assetsRes.error) throw assetsRes.error;
    if (custodyRes.error) throw custodyRes.error;
    if (maintRes.error) throw maintRes.error;
    if (auditRes.error) throw auditRes.error;
    if (customCatRes.error) throw customCatRes.error;

    const delta = {
      items: enrichAuditActorNames(itemsRes.data || [], directory.userNameById),
      renewals: renewalsRes.data || [],
      alertLogs: alertsRes.data || [],
      assets: enrichAuditActorNames(assetsRes.data || [], directory.userNameById).map(row => currentHolder(hydrateAssetRow(row), directory.holdersById.get(row.assigned_user_id))),
      custodyLogs: custodyRes.data || [],
      maintenanceLogs: maintRes.data || [],
      auditLogs: auditRes.data || [],
    };
    const deltaCustomCategories = extractCustomCategories({
      customLogRows: customCatRes.data || [],
      itemRows: delta.items,
      assetRows: delta.assets,
    });
    const billingDelta = await fetchMonthlyBillingSafe(db, tenantId, safeSince, directory.userNameById);
    const changedCount =
      Object.values(delta).reduce((sum, arr) => sum + (arr?.length || 0), 0) +
      billingDelta.billingAccounts.length +
      billingDelta.monthlyInvoices.length;

    return {
      success: true,
      tenantId,
      serverSyncedAt,
      changedCount,
      perms: actor.perms,
      hasChanges: changedCount > 0,
      employees: directory.active,
      inactiveDirectory: Object.fromEntries(directory.inactiveMap.entries()),
      customCategories: deltaCustomCategories,
      billingAccounts: billingDelta.billingAccounts,
      monthlyInvoices: billingDelta.monthlyInvoices,
      billingSchemaPending: billingDelta.billingSchemaPending,
      delta,
    };
  } catch (err) {
    // The pre-upgrade logs have no reliable cursor for backdated issues or edited repairs.
    // Retry via the tenant- and permission-scoped full read instead of dropping these rows.
    if (err?.code === '42703' || err?.code === 'PGRST204') {
      const message = String(err.message || '');
      if ((/\basset_custody_logs\b/i.test(message) && /\brecorded_at\b/i.test(message)) ||
          (/\basset_maintenance_logs\b/i.test(message) && /\bupdated_at\b/i.test(message))) {
        return { success: false, requiresFullSync: true };
      }
    }
    if (isMissingTableError(err)) {
      return {
        success: false,
        schemaPending: true,
        error: 'Compliance & Assets database tables are not initialized yet. Please execute migrations/73_compliance_assets_core.sql in Supabase.',
      };
    }
    return { success: false, error: err?.message || 'Delta sync failed.' };
  }
}

/**
 * 2. Upload Private Document Proof (PDF / Image / Excel)
 */
export async function uploadComplianceAssetDocument(formData) {
  try {
    const requestedTenantId = formData.get('tenantId') || null;
    const folder = String(formData.get('folder') || 'compliance').replace(/[^a-z0-9_-]/gi, '');
    const file = formData.get('file');
    const section = { licenses: 'compliance_vault', contracts: 'contracts_renewals', assets: 'assets_register',
      'monthly-bills': 'monthly_billing', maintenance: 'maintenance_logs' }[folder];
    if (!section) throw new Error('Unknown document section.');
    const actor = await requireComplianceActor({ write: true, subTabId: section, requestedTenantId });

    if (!file || typeof file.arrayBuffer !== 'function') {
      return { success: false, error: 'Please select a valid file.' };
    }
    if (file.size > 15 * 1024 * 1024) {
      return { success: false, error: 'File size exceeds 15 MB limit.' };
    }
    const mime = String(file.type || 'application/octet-stream');
    if (!ALLOWED_MIMES.has(mime)) {
      return { success: false, error: 'Unsupported file type. Upload PDF, PNG, JPG, WEBP, or Excel.' };
    }

    const safeName = String(file.name || 'document').replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 90);
    const storagePath = `${actor.tenantId}/${folder}/${Date.now()}_${safeName}`;
    const buffer = Buffer.from(await file.arrayBuffer());

    const { error } = await actor.db.storage
      .from(STORAGE_BUCKET)
      .upload(storagePath, buffer, { contentType: mime, upsert: false });
    if (error) throw error;

    return { success: true, storagePath, fileName: safeName, mime };
  } catch (err) {
    return { success: false, error: err?.message || 'Document upload failed.' };
  }
}

/**
 * 3. Get 10-Minute Signed Download URL (Strict Tenant Path Check)
 */
export async function getComplianceAssetSignedUrl(storagePath, requestedTenantId = null) {
  try {
    const actor = await requireComplianceActor({ requestedTenantId });
    const cleanPath = String(storagePath || '').trim();
    if (!cleanPath || !cleanPath.startsWith(`${actor.tenantId}/`)) {
      return { success: false, error: 'Invalid or unauthorized document path.' };
    }
    const section = { licenses: 'compliance_vault', contracts: 'contracts_renewals', assets: 'assets_register',
      'monthly-bills': 'monthly_billing', maintenance: 'maintenance_logs' }[cleanPath.split('/')[1]];
    if (!actor.perms.privileged && (!section || !actor.perms.subTabs[section]?.view || actor.perms.selfOnly)) {
      throw new Error('You do not have access to this document.');
    }
    const { data, error } = await actor.db.storage
      .from(STORAGE_BUCKET)
      .createSignedUrl(cleanPath, 600);
    if (error) throw error;
    return { success: true, url: data.signedUrl };
  } catch (err) {
    return { success: false, error: err?.message || 'Could not generate download link.' };
  }
}

async function resolveTenantCompanyLabel(db, tenantId) {
  try {
    const { data } = await db
      .from('tenants')
      .select('name, tenant_code')
      .eq('id', tenantId)
      .maybeSingle();
    if (data?.name) return data.name;
  } catch {}
  return tenantId === SUPUJA_TENANT_ID ? 'SuPuja Creations' : 'New Swan Group';
}

async function fetchTenantContactDirectory(db, tenantId) {
  const byUid = new Map();
  const byCode = new Map();
  const byEmail = new Map();
  const adminEmails = [];
  const adminPhones = [];
  try {
    const { data: users } = await readPages(db
      .from('user_roles')
      .select('user_id, email, emp_official_mail_id, emp_name, emp_id, emp_code, emp_mobile, emp_alt_mobile, role, emp_status, is_approved, tenant_id, module_access'), 'user_id');
    for (const u of users || []) {
      if (String(u.role || '').trim().toLowerCase() === 'customer') continue;
      const email = normEmail(u.email || u.emp_official_mail_id);
      if (resolveUserTenantId(u, email) !== tenantId) continue;
      const st = String(u.emp_status || u.module_access?.emp_status || 'active').trim().toLowerCase();
      if (u.is_approved === false || INACTIVE_STATUSES.has(st)) continue;

      const phones = [u.emp_mobile, u.emp_alt_mobile]
        .map((p) => String(p || '').replace(/\D/g, ''))
        .filter((p) => p.length >= 10);
      const entry = {
        user_id: u.user_id || null,
        email,
        emp_code: normCode(employeeCode(u)),
        emp_name: String(u.emp_name || employeeCode(u) || email || 'Staff').trim(),
        phones,
      };
      if (entry.user_id) byUid.set(String(entry.user_id), entry);
      if (entry.emp_code) byCode.set(entry.emp_code, entry);
      if (entry.email) byEmail.set(entry.email, entry);

      const isAdminOrMgr =
        u.module_access?.is_master_admin === true ||
        u.module_access?.compliance_assets?.is_manager === true ||
        ['admin', 'masteradmin', 'owner'].includes(String(u.role || '').trim().toLowerCase());
      if (isAdminOrMgr) {
        if (entry.email) adminEmails.push(entry.email);
        adminPhones.push(...entry.phones);
      }
    }
  } catch {}
  return {
    byUid,
    byCode,
    byEmail,
    adminEmails: Array.from(new Set(adminEmails)),
    adminPhones: Array.from(new Set(adminPhones)),
  };
}

function resolveContactTargets(directory, targetList = []) {
  const emails = [];
  const phones = [];
  for (const t of targetList || []) {
    if (!t) continue;
    const matched =
      (t.userId && directory.byUid.get(String(t.userId))) ||
      (t.empCode && directory.byCode.get(normCode(t.empCode))) ||
      (t.email && directory.byEmail.get(normEmail(t.email))) ||
      null;
    if (t.email) emails.push(normEmail(t.email));
    if (matched?.email) emails.push(matched.email);
    if (t.phone) phones.push(String(t.phone));
    if (matched?.phones?.length) phones.push(...matched.phones);
  }
  return {
    emails: Array.from(new Set(emails.filter(Boolean))),
    phones: Array.from(new Set(phones.filter(Boolean))),
  };
}

async function dispatchComplianceAutomationChannels({
  db,
  tenantId,
  companyLabel = 'New Swan Group',
  directory = null,
  targets = [],
  itemId = null,
  assetId = null,
  invoiceId = null,
  eventKey = '',
  targetTitle = '',
  categoryOrTag = '',
  branchName = 'Head Office',
  expiryDate = null,
  triggerStage = 'MANUAL',
  stageName = '',
  stageSummary = '',
  daysLeft = null,
  recipientName = 'Responsible Owner',
  preview = '',
  todayIso = getISTTodayISO(),
  existingChannelKeys = null,
  existingDispatchKeys = null,
  existingItemDedupeKeys = null,
}) {
  if (!stageName) return { emailSent: 0, waSent: 0 };
  const dir = directory || (await fetchTenantContactDirectory(db, tenantId));
  let { emails, phones } = resolveContactTargets(dir, targets);
  if (emails.length === 0 && dir.adminEmails.length > 0) emails = dir.adminEmails.slice(0, 2);
  if (phones.length === 0 && dir.adminPhones.length > 0) phones = dir.adminPhones.slice(0, 2);

  const entityKey = itemId || assetId || invoiceId || '';
  const emailDedupeKey = `${entityKey}:${targetTitle}:${expiryDate || ''}:${triggerStage}:EMAIL`;
  const waDedupeKey = `${entityKey}:${targetTitle}:${expiryDate || ''}:${triggerStage}:WHATSAPP`;

  let emailSent = 0;
  let waSent = 0;

  // Reserve before contacting a provider. A concurrent sweep cannot send the same event.
  async function deliver(channel, send) {
    const key = eventKey || `${entityKey}:${itemId ? 'expiry' : targetTitle}:${expiryDate}:${triggerStage}`;
    const resolvedExpiry = expiryDate || todayIso;
    const dispatchKey = existingChannelKeys ? `${key}:${channel}` : null;
    const itemDedupeKey =
      itemId && triggerStage !== 'OVERDUE_WEEKLY' && triggerStage !== 'MANUAL'
        ? `${itemId}:${resolvedExpiry}:${triggerStage}:${channel}`
        : null;
    if ((dispatchKey && existingDispatchKeys?.has(dispatchKey)) || (itemDedupeKey && existingItemDedupeKeys?.has(itemDedupeKey))) {
      return 0;
    }
    const { data, error } = await db.from('compliance_alert_logs').insert({
      tenant_id: tenantId, item_id: itemId, asset_id: assetId, invoice_id: invoiceId,
      target_title: targetTitle, expiry_date: resolvedExpiry, trigger_stage: triggerStage,
      channel, dispatch_key: dispatchKey,
      recipient_email: emails[0] || null, recipient_name: recipientName, sent_date_ist: todayIso,
      delivery_status: 'SKIPPED', message_preview: 'Dispatch reserved',
    }).select('id').single();
    if (error?.code === '23505') return 0;
    if (error) throw error;
    let response;
    try {
      response = await send();
    } catch (err) {
      response = { success: false, error: err?.message || 'Provider unavailable' };
    }
    const count = Number(response?.sentCount || 0);
    const status = count > 0 ? 'SENT' : response?.error || response?.success === false ? 'FAILED' : 'SKIPPED';
    const reason = status === 'SENT' ? '' : String(response?.error || response?.message || 'No matching automation').slice(0, 160);
    const { error: logError } = await db.from('compliance_alert_logs').update({
      delivery_status: status, sent_at: new Date().toISOString(),
      message_preview: [preview || targetTitle, reason].filter(Boolean).join(' · '),
      ...(status === 'SENT' ? {} : { dispatch_key: null, item_id: null }),
    }).eq('tenant_id', tenantId).eq('id', data.id);
    if (logError) throw logError;
    if (status === 'SENT') {
      if (dispatchKey) existingDispatchKeys?.add(dispatchKey);
      if (itemDedupeKey) existingItemDedupeKeys?.add(itemDedupeKey);
    }
    return count;
  }

  if (emails.length > 0 && (!existingChannelKeys || !existingChannelKeys.has(emailDedupeKey))) {
    emailSent = await deliver('EMAIL', async () => {
      const { triggerEmailAutomationForModule } = await import('@/app/actions/emailConfig');
      return triggerEmailAutomationForModule({
        moduleId: 'compliance_assets',
        stageName,
        company: companyLabel,
        entityId: entityKey || null,
        recipientEmails: emails,
        recipientName,
        entityData: {
          title: targetTitle,
          category: categoryOrTag,
          asset_tag: categoryOrTag,
          branch: branchName,
          expiry_date: expiryDate || todayIso,
          stage: stageSummary || triggerStage,
          days_left: daysLeft === null || daysLeft === undefined ? '' : String(daysLeft),
          company: companyLabel,
        },
      });
    });
  }

  if (phones.length > 0 && (!existingChannelKeys || !existingChannelKeys.has(waDedupeKey))) {
    waSent = await deliver('WHATSAPP', async () => {
      const { triggerWhatsappAutomationForModule } = await import('@/app/actions/whatsapp');
      return triggerWhatsappAutomationForModule({
        moduleId: 'compliance_assets',
        stageName,
        company: companyLabel,
        entityId: entityKey || null,
        recipientPhones: phones,
        recipientName,
        templateParams: [
          targetTitle || 'Compliance Record',
          categoryOrTag || 'Compliance',
          branchName || 'Head Office',
          expiryDate || todayIso,
          stageSummary || triggerStage,
          recipientName || 'Responsible Owner',
        ],
      });
    });
  }

  return { emailSent, waSent };
}

function formatComplianceStageForLogs(daysLeft, stage) {
  if (daysLeft === null || daysLeft === undefined) return stage || 'ALERT';
  if (daysLeft < 0) return `Expired ${Math.abs(daysLeft)}d ago`;
  if (daysLeft === 0) return 'Due Today';
  return `${daysLeft}d left (${stage})`;
}

async function fireAssetIssuedAutomationNonBlocking({ db, tenantId, assetRow }) {
  if (!assetRow || assetRow.status !== 'ASSIGNED') return;
  try {
    const [companyLabel, directory] = await Promise.all([
      resolveTenantCompanyLabel(db, tenantId),
      fetchTenantContactDirectory(db, tenantId),
    ]);
    await dispatchComplianceAutomationChannels({
      db,
      tenantId,
      companyLabel,
      directory,
      targets: [
        {
          userId: assetRow.assigned_user_id,
          empCode: assetRow.assigned_emp_code,
          email: assetRow.assigned_email,
        },
      ],
      assetId: assetRow.id,
      targetTitle: `${assetRow.asset_tag} · ${assetRow.asset_name}`,
      categoryOrTag: `${assetRow.asset_tag} (${assetRow.asset_category || 'Asset'})`,
      branchName: assetRow.branch_name || 'Head Office',
      expiryDate: getISTTodayISO(),
      triggerStage: 'MANUAL',
      stageName: 'Asset Issued & Handover Ack Pending',
      stageSummary: 'Handover Ack Pending',
      recipientName: assetRow.assigned_emp_name || assetRow.assigned_emp_code || 'Employee',
      preview: `Asset ${assetRow.asset_tag} (${assetRow.asset_name}) issued to ${assetRow.assigned_emp_name || 'Employee'} — Acknowledgement pending.`,
    });
  } catch (e) {
    console.warn('[Compliance Asset Issued Automation]', e?.message || e);
  }
}

export async function runComplianceAlertSweepForTenant({
  db,
  tenantId,
  fallbackEmail = null,
  fallbackName = 'Admin',
  manualTrigger = false,
} = {}) {
  const todayIso = getISTTodayISO();
  const [{ data: items, error }, { data: assets, error: aErr }, { data: todayLogs, error: logError },
    billing, companyLabel, directory, tenantDir] = await Promise.all([
    readPages(db.from('compliance_items').select('*').eq('tenant_id', tenantId).eq('is_archived', false).neq('workflow_status', 'ARCHIVED')),
    readPages(db.from('company_assets').select('*').eq('tenant_id', tenantId).eq('is_archived', false)),
    readPages(db.from('compliance_alert_logs').select('item_id, asset_id, invoice_id, target_title, expiry_date, trigger_stage, channel, delivery_status, dispatch_key')
      .eq('tenant_id', tenantId)),
    fetchMonthlyBillingSafe(db, tenantId, null, new Map()),
    resolveTenantCompanyLabel(db, tenantId),
    fetchTenantContactDirectory(db, tenantId),
    fetchTenantDirectory(db, tenantId),
  ]);
  if (error) throw error;
  if (aErr) throw aErr;

  if (logError) throw logError;
  const existingChannelKeys = new Set();
  const existingDispatchKeys = new Set();
  const existingItemDedupeKeys = new Set();
  for (const l of todayLogs || []) {
    if (l.delivery_status === 'SENT') {
      existingChannelKeys.add(`${l.item_id || l.asset_id || l.invoice_id || ''}:${l.target_title}:${l.expiry_date}:${l.trigger_stage}:${l.channel || 'IN_APP'}`);
    }
    if (l.dispatch_key) {
      existingDispatchKeys.add(String(l.dispatch_key));
    }
    if (l.item_id && l.trigger_stage !== 'OVERDUE_WEEKLY' && l.trigger_stage !== 'MANUAL') {
      existingItemDedupeKeys.add(`${l.item_id}:${l.expiry_date}:${l.trigger_stage}:${l.channel || 'IN_APP'}`);
    }
  }

  let evaluated = 0;
  let alertsCreated = 0;
  let emailSent = 0;
  let waSent = 0;

  async function remind({ item, invoice, account, title, date, stage, event, label }) {
    const owner = item || account || {};
    const daysLeft = daysUntilIST(date, todayIso);
    const eventKey = `${item?.id || invoice.id}:${event}:${date}:${stage}`;
    const dispatchKey = `${eventKey}:IN_APP`;
    const inAppChannelKey = `${item?.id || invoice?.id || ''}:${title}:${date}:${stage}:IN_APP`;
    const itemDedupeKey =
      item?.id && stage !== 'OVERDUE_WEEKLY' && stage !== 'MANUAL'
        ? `${item.id}:${date}:${stage}:IN_APP`
        : null;
    const preview = `${title} · ${label} · ${date}`;
    if (
      !existingChannelKeys.has(inAppChannelKey) &&
      !existingDispatchKeys.has(dispatchKey) &&
      !(itemDedupeKey && existingItemDedupeKeys.has(itemDedupeKey))
    ) {
      const { error: insertError } = await db.from('compliance_alert_logs').insert({
        tenant_id: tenantId, item_id: item?.id || null, invoice_id: invoice?.id || null,
        target_title: title, expiry_date: date, trigger_stage: stage, channel: 'IN_APP',
        recipient_email: owner.owner_email || fallbackEmail, recipient_name: owner.owner_name || fallbackName,
        delivery_status: 'SENT', message_preview: preview, sent_date_ist: todayIso, dispatch_key: dispatchKey,
      });
      if (!insertError) {
        alertsCreated++;
        existingChannelKeys.add(inAppChannelKey);
        existingDispatchKeys.add(dispatchKey);
        if (itemDedupeKey) existingItemDedupeKeys.add(itemDedupeKey);
      } else if (insertError.code !== '23505') {
        throw insertError;
      }
    }
    const result = await dispatchComplianceAutomationChannels({
      db, tenantId, companyLabel, directory, existingChannelKeys, existingDispatchKeys, existingItemDedupeKeys,
      eventKey, todayIso, preview, daysLeft,
      itemId: item?.id || null, invoiceId: invoice?.id || null, targetTitle: title, triggerStage: stage,
      stageName: daysLeft < 0 ? 'Compliance / Contract Expired (Overdue)' : 'Compliance / Renewal Reminder (60/30/15/7/1 Days)',
      stageSummary: label, categoryOrTag: event, branchName: owner.branch_name, recipientName: owner.owner_name || fallbackName,
      expiryDate: date, targets: [{ userId: owner.owner_user_id, email: owner.owner_email },
        { userId: owner.escalation_user_id, email: owner.escalation_email }],
    });
    emailSent += result.emailSent;
    waSent += result.waSent;
  }

  const accounts = new Map(billing.billingAccounts.map(a => [a.id, a]));
  for (const invoice of billing.monthlyInvoices) {
    if (!invoice.due_date || ['PAID', 'DISPUTED'].includes(invoice.status) || Number(invoice.outstanding_amount) <= 0) continue;
    evaluated++;
    const stage = resolveAlertTriggerStage(invoice.due_date, [7, 1], todayIso);
    if (stage) await remind({ invoice, account: accounts.get(invoice.account_id), date: invoice.due_date, stage,
      title: `Monthly bill ${invoice.invoice_id} · ₹${Number(invoice.outstanding_amount).toFixed(2)}`, event: 'Monthly bill',
      label: formatComplianceStageForLogs(daysUntilIST(invoice.due_date, todayIso), stage) });
  }

  for (const item of items || []) {
    evaluated += 1;
    if (item.snoozed_until && daysUntilIST(item.snoozed_until, todayIso) > 0) continue;
    for (const [event, date] of complianceMilestones(item)) {
      if (date === todayIso) await remind({ item, date, event, stage: 'MANUAL', title: `${event} · ${item.title}`, label: 'Due today' });
    }
    const stage = resolveAlertTriggerStage(item.expiry_date, item.reminder_days, todayIso);
    if (!stage) continue;

    const triggerStage = stage;
    const inAppKey = `${item.id}:${item.title}:${item.expiry_date}:${triggerStage}:IN_APP`;
    const itemInAppDedupeKey =
      triggerStage !== 'OVERDUE_WEEKLY' && triggerStage !== 'MANUAL'
        ? `${item.id}:${item.expiry_date}:${triggerStage}:IN_APP`
        : null;
    const daysLeft = daysUntilIST(item.expiry_date, todayIso);
    const preview =
      daysLeft < 0
        ? `OVERDUE: "${item.title}" (${item.branch_name}) expired ${Math.abs(daysLeft)} day(s) ago (${item.expiry_date}).`
        : `RENEWAL ALERT (${stage}): "${item.title}" (${item.branch_name}) expires in ${daysLeft} day(s) on ${item.expiry_date}.`;

    if (!existingChannelKeys.has(inAppKey) && !(itemInAppDedupeKey && existingItemDedupeKeys.has(itemInAppDedupeKey))) {
      const { error: logErr } = await db.from('compliance_alert_logs').insert({
        tenant_id: tenantId,
        item_id: item.id,
        target_title: item.title,
        expiry_date: item.expiry_date,
        trigger_stage: triggerStage,
        channel: 'IN_APP',
        recipient_email: item.owner_email || item.escalation_email || fallbackEmail || null,
        recipient_name: item.owner_name || item.escalation_name || fallbackName,
        delivery_status: 'SENT',
        message_preview: preview,
        sent_date_ist: todayIso,
      });
      if (!logErr) {
        alertsCreated += 1;
        existingChannelKeys.add(inAppKey);
        if (itemInAppDedupeKey) existingItemDedupeKeys.add(itemInAppDedupeKey);
      }
    }

    const automationStage = daysLeft < 0
      ? 'Compliance / Contract Expired (Overdue)'
      : 'Compliance / Renewal Reminder (60/30/15/7/1 Days)';
    const dispatchRes = await dispatchComplianceAutomationChannels({
      db,
      tenantId,
      companyLabel,
      directory,
      targets: [
        { userId: item.owner_user_id, email: item.owner_email },
        { userId: item.escalation_user_id, email: item.escalation_email },
      ],
      itemId: item.id,
      targetTitle: item.title,
      categoryOrTag: item.category || item.record_kind || 'Compliance',
      branchName: item.branch_name || 'Head Office',
      expiryDate: item.expiry_date,
      triggerStage,
      stageName: automationStage,
      stageSummary: formatComplianceStageForLogs(daysLeft, stage),
      daysLeft,
      recipientName: item.owner_name || item.escalation_name || fallbackName,
      preview,
      todayIso,
      existingChannelKeys,
      existingDispatchKeys,
      existingItemDedupeKeys,
    });
    emailSent += dispatchRes.emailSent;
    waSent += dispatchRes.waSent;

    if (daysLeft < 0 && item.workflow_status === 'ACTIVE') {
      await db.from('compliance_items').update({ workflow_status: 'EXPIRED', updated_at: new Date().toISOString() }).eq('id', item.id);
    }
  }

  for (const ae of collectAssetExpiryAlerts(assets || [], todayIso)) {
    evaluated += 1;
    const stage = resolveAlertTriggerStage(ae.expiry_date, [60, 30, 15, 7, 1], todayIso);
    if (!stage) continue;
    const triggerStage = stage;
    const inAppKey = `${ae.asset_id}:${ae.title}:${ae.expiry_date}:${triggerStage}:IN_APP`;
    const assetDispatchKey = `${ae.asset_id}:${ae.fieldKey}:${ae.expiry_date}:${triggerStage}:IN_APP`;
    const daysLeft = ae.health.daysLeft;
    const preview =
      daysLeft < 0
        ? `ASSET OVERDUE: "${ae.title}" (${ae.branch_name}) expired ${Math.abs(daysLeft)} day(s) ago (${ae.expiry_date}).`
        : `ASSET ALERT (${stage}): "${ae.title}" (${ae.branch_name}) due in ${daysLeft} day(s) on ${ae.expiry_date}.`;

    if (!existingChannelKeys.has(inAppKey) && !existingDispatchKeys.has(assetDispatchKey)) {
      const { error: logErr } = await db.from('compliance_alert_logs').insert({
        tenant_id: tenantId,
        asset_id: ae.asset_id,
        dispatch_key: assetDispatchKey,
        target_title: ae.title,
        expiry_date: ae.expiry_date,
        trigger_stage: triggerStage,
        channel: 'IN_APP',
        recipient_email: ae.owner_email || fallbackEmail || null,
        recipient_name: ae.owner_name || fallbackName,
        delivery_status: 'SENT',
        message_preview: preview,
        sent_date_ist: todayIso,
      });
      if (!logErr) {
        alertsCreated += 1;
        existingChannelKeys.add(inAppKey);
        existingDispatchKeys.add(assetDispatchKey);
      }
    }

    const assetRow = (assets || []).find((a) => a.id === ae.asset_id);
    const dispatchRes = await dispatchComplianceAutomationChannels({
      db,
      tenantId,
      companyLabel,
      directory,
      targets: assetRow
        ? [{ userId: assetRow.assigned_user_id, empCode: assetRow.assigned_emp_code, email: assetRow.assigned_email }]
        : [{ email: ae.owner_email }],
      assetId: ae.asset_id,
      targetTitle: ae.title,
      eventKey: `${ae.asset_id}:${ae.fieldKey}:${ae.expiry_date}:${triggerStage}`,
      categoryOrTag: ae.asset_tag || ae.category || 'Company Asset',
      branchName: ae.branch_name || 'Head Office',
      expiryDate: ae.expiry_date,
      triggerStage,
      stageName: 'Asset Warranty / Service / Insurance Due',
      stageSummary: formatComplianceStageForLogs(daysLeft, stage),
      daysLeft,
      recipientName: ae.owner_name || fallbackName,
      preview,
      todayIso,
      existingChannelKeys,
      existingDispatchKeys,
      existingItemDedupeKeys,
    });
    emailSent += dispatchRes.emailSent;
    waSent += dispatchRes.waSent;
  }

  for (const asset of assets || []) {
    if (asset.status !== 'ASSIGNED') continue;
    const inactiveInfo = findInactiveForAsset(asset, tenantDir.inactiveMap);
    if (!inactiveInfo) continue;
    const exitKey = `${asset.id}:Exit Clearance (${asset.asset_tag}):${todayIso}:MANUAL:EMAIL`;
    if (existingChannelKeys.has(exitKey)) continue;
    const dispatchRes = await dispatchComplianceAutomationChannels({
      db,
      tenantId,
      companyLabel,
      directory,
      targets: directory.adminEmails.map((em) => ({ email: em })),
      assetId: asset.id,
      targetTitle: `Exit Clearance: ${asset.asset_tag} (${asset.asset_name})`,
      categoryOrTag: `${asset.asset_tag} · Held by ${inactiveInfo.emp_name} (${inactiveInfo.emp_status})`,
      branchName: asset.branch_name || 'Head Office',
      expiryDate: todayIso,
      triggerStage: 'MANUAL',
      stageName: 'Exit Clearance — Asset Recovery Alert',
      stageSummary: `Pending Recovery (${inactiveInfo.emp_status})`,
      recipientName: inactiveInfo.emp_name || asset.assigned_emp_name || 'Employee',
      preview: `Exit Clearance Recovery: ${asset.asset_tag} (${asset.asset_name}) still assigned to inactive employee ${inactiveInfo.emp_name}.`,
      todayIso,
      existingChannelKeys,
      existingDispatchKeys,
      existingItemDedupeKeys,
    });
    emailSent += dispatchRes.emailSent;
    waSent += dispatchRes.waSent;
  }

  return { evaluated, alertsCreated, emailSent, waSent, manualTrigger };
}

/**
 * 4. Create / Update Compliance License or Contract Item
 */
async function assertItemAccess(actor, id) {
  const { data, error } = await actor.db.from('compliance_items').select('record_kind')
    .eq('tenant_id', actor.tenantId).eq('id', id).eq('is_archived', false).single();
  if (error || !data) throw new Error('Active record not found.');
  const key = isContractKind(data.record_kind) ? 'contracts_renewals' : 'compliance_vault';
  if (!actor.perms.subTabs[key]?.write) throw new Error('No write permission for this section.');
}

export async function saveComplianceItem(payload = {}, requestedTenantId = null) {
  try {
    const subTabId = ['CONTRACT', 'INSURANCE', 'SUBSCRIPTION', 'RENT_LEASE', 'AMC'].includes(payload.record_kind)
      ? 'contracts_renewals'
      : 'compliance_vault';
    const actor = await requireComplianceActor({ write: true, subTabId, requestedTenantId });
    const title = String(payload.title || '').trim();
    if (!title) return { success: false, error: 'Title is required.' };

    if (payload.id) await assertItemAccess(actor, payload.id);
    const expiryDate = payload.expiry_date || null;
    if (expiryDate && payload.issue_date && expiryDate < payload.issue_date) throw new Error('Expiry precedes issue date.');
    if (payload.reminder_days?.some(d => !SUPPORTED_REMINDER_STAGES.includes(Number(d)))) {
      throw new Error('Choose reminder days from 60, 30, 15, 7 and 1.');
    }
    let workflowStatus = ['ACTIVE', 'RENEWAL_IN_PROGRESS', 'SNOOZED', 'EXPIRED', 'ARCHIVED'].includes(payload.workflow_status)
      ? payload.workflow_status
      : 'ACTIVE';
    if (workflowStatus === 'EXPIRED' && expiryDate) {
      const dl = daysUntilIST(expiryDate);
      if (dl !== null && dl >= 0) workflowStatus = 'ACTIVE';
    }

    const record = {
      tenant_id: actor.tenantId,
      record_kind: ['LICENSE', 'CONTRACT', 'INSURANCE', 'SUBSCRIPTION', 'VEHICLE_DOC', 'RENT_LEASE', 'AMC'].includes(payload.record_kind)
        ? payload.record_kind
        : 'LICENSE',
      category: String(payload.category || 'Statutory License').trim(),
      title,
      reference_number: String(payload.reference_number || '').trim() || null,
      issuing_authority: String(payload.issuing_authority || '').trim() || null,
      counterparty_name: String(payload.counterparty_name || '').trim() || null,
      branch_name: String(payload.branch_name || 'Head Office').trim(),
      issue_date: payload.issue_date || null,
      expiry_date: expiryDate,
      lock_in_date: payload.lock_in_date || null,
      escalation_date: payload.escalation_date || null,
      renewal_frequency: ['MONTHLY', 'QUARTERLY', 'HALF_YEARLY', 'ANNUAL', 'BIENNIAL', 'TRIENNIAL', 'ONE_TIME', 'CUSTOM'].includes(payload.renewal_frequency)
        ? payload.renewal_frequency
        : 'ANNUAL',
      notice_period_days: Math.max(0, Math.min(365, Number(payload.notice_period_days ?? 30))),
      auto_renew: Boolean(payload.auto_renew),
      contract_value: Math.max(0, Number(payload.contract_value || 0)),
      renewal_fee_estimate: Math.max(0, Number(payload.renewal_fee_estimate || 0)),
      owner_user_id: payload.owner_user_id && UUID_RE.test(String(payload.owner_user_id)) ? payload.owner_user_id : null,
      owner_email: normEmail(payload.owner_email) || null,
      owner_name: normEmail(payload.owner_email) ? (String(payload.owner_name || '').trim() || null) : null,
      escalation_user_id: payload.escalation_user_id && UUID_RE.test(String(payload.escalation_user_id)) ? payload.escalation_user_id : null,
      escalation_email: normEmail(payload.escalation_email) || null,
      escalation_name: normEmail(payload.escalation_email) ? (String(payload.escalation_name || '').trim() || null) : null,
      reminder_days: Array.isArray(payload.reminder_days) && payload.reminder_days.length > 0
        ? payload.reminder_days.map((d) => Number(d)).filter((d) => Number.isFinite(d) && d > 0)
        : [60, 30, 15, 7, 1],
      workflow_status: workflowStatus,
      snoozed_until: workflowStatus === 'SNOOZED' ? (payload.snoozed_until || null) : null,
      document_path: payload.document_path || null,
      document_name: payload.document_name || null,
      document_mime: payload.document_mime || null,
      notes: String(payload.notes || '').trim() || null,
      is_archived: workflowStatus === 'ARCHIVED' || Boolean(payload.is_archived),
      updated_by: actor.user.id,
      updated_at: new Date().toISOString(),
    };

    let saved;
    if (payload.id && UUID_RE.test(String(payload.id))) {
      const { data, error } = await actor.db
        .from('compliance_items')
        .update(record)
        .eq('id', payload.id)
        .eq('tenant_id', actor.tenantId)
        .select('*')
        .single();
      if (error) throw error;
      saved = data;
    } else {
      const { data, error } = await actor.db
        .from('compliance_items')
        .insert({ ...record, created_by: actor.user.id })
        .select('*')
        .single();
      if (error) throw error;
      saved = data;
    }

    await writeComplianceAudit(actor, {
      action: payload.id ? 'UPDATE_COMPLIANCE_ITEM' : 'CREATE_COMPLIANCE_ITEM',
      entityType: 'compliance_items',
      entityId: saved.id,
      summary: `${payload.id ? 'Updated' : 'Added'} ${saved.record_kind}: "${saved.title}" (Expiry: ${saved.expiry_date || 'N/A'})`,
    });

    return { success: true, item: saved };
  } catch (err) {
    return { success: false, error: err?.message || 'Failed to save compliance item.' };
  }
}

/**
 * 5. One-Click Renew Workflow (Archives previous PDF in Renewal History — Zero Deletion)
 */
export async function renewComplianceItem({
  itemId,
  newExpiryDate,
  renewalCost = 0,
  paymentReference = '',
  newDocumentPath = null,
  newDocumentName = null,
  remarks = '',
  requestedTenantId = null,
} = {}) {
  try {
    const actor = await requireComplianceActor({ write: true, requestedTenantId });
    if (!itemId || !UUID_RE.test(String(itemId))) return { success: false, error: 'Invalid item ID.' };
    if (!newExpiryDate) return { success: false, error: 'New expiry date is required.' };

    const { data: item, error: iErr } = await actor.db
      .from('compliance_items')
      .select('*')
      .eq('id', itemId)
      .eq('tenant_id', actor.tenantId)
      .single();
    if (iErr || !item) return { success: false, error: 'Compliance item not found.' };

    await assertItemAccess(actor, itemId);
    if ((item.expiry_date && newExpiryDate <= item.expiry_date) || (item.issue_date && newExpiryDate < item.issue_date)) {
      throw new Error('Choose a later expiry date.');
    }
    const history = {
      tenant_id: actor.tenantId,
      item_id: item.id,
      previous_expiry_date: item.expiry_date || null,
      new_expiry_date: newExpiryDate,
      renewal_cost: Math.max(0, Number(renewalCost || 0)),
      payment_reference: String(paymentReference || '').trim() || null,
      previous_document_path: item.document_path || null,
      previous_document_name: item.document_name || null,
      new_document_path: newDocumentPath || item.document_path || null,
      new_document_name: newDocumentName || item.document_name || null,
      remarks: String(remarks || '').trim() || null,
      renewed_by: actor.user.id,
      renewed_by_name: actor.actorName,
    };
    const { data: updated, error: uErr } = await actor.db.rpc('spc_compliance_renew', { entry: history });
    if (uErr) throw uErr;

    await writeComplianceAudit(actor, {
      action: 'RENEW_COMPLIANCE_ITEM',
      entityType: 'compliance_items',
      entityId: item.id,
      summary: `Renewed "${item.title}" to ${newExpiryDate} (Cost ₹${renewalCost})`,
    });

    return { success: true, item: updated };
  } catch (err) {
    return { success: false, error: err?.message || 'Renewal failed.' };
  }
}

/**
 * 6. Save / Update Company Asset (Auto-generates sequential AST-0001 tag)
 */
function custodyEvent(actor, type, remarks, accessories) {
  return { id: crypto.randomUUID(), actor: actor.actorName, type, remarks, accessories };
}

export async function saveCompanyAsset(payload = {}, requestedTenantId = null) {
  try {
    const actor = await requireComplianceActor({ write: true, subTabId: 'assets_register', requestedTenantId });
    const assetName = String(payload.asset_name || '').trim();
    if (!assetName) return { success: false, error: 'Asset name is required.' };

    let existingAsset = null;
    if (payload.id && UUID_RE.test(String(payload.id))) {
      const { data: ex } = await actor.db
        .from('company_assets')
        .select('*')
        .eq('id', payload.id)
        .eq('tenant_id', actor.tenantId)
        .maybeSingle();
      existingAsset = ex || null;
    }

    const branchName = String(payload.branch_name || existingAsset?.branch_name || 'Head Office').trim() || 'Head Office';
    const customFields = normalizeCustomFieldsObject(payload.custom_fields_json);

    const rawIncomingTag = String(payload.asset_tag || '').trim().toUpperCase();
    const branchChanged = existingAsset
      ? String(existingAsset.branch_name || '').trim().toLowerCase() !== branchName.toLowerCase()
      : false;
    const shouldRegenerateForBranch = Boolean(existingAsset) && (
      Boolean(payload.regenerate_for_branch) ||
      !rawIncomingTag ||
      (branchChanged && rawIncomingTag === String(existingAsset.asset_tag || '').trim().toUpperCase() && !payload.keep_existing_tag)
    );

    let assetTag = shouldRegenerateForBranch ? '' : rawIncomingTag;
    if (!assetTag) {
      const [branchPrefixMap, { data: tagRows }] = await Promise.all([
        loadTenantBranchPrefixMap(actor.tenantId),
        readPages(actor.db
          .from('company_assets')
          .select('asset_tag')
          .eq('tenant_id', actor.tenantId)),
      ]);
      const tagBasePrefix = resolveTagBasePrefix({
        branchName,
        customPrefix: payload.custom_tag_prefix,
        branchPrefixMap,
      });
      assetTag = generateNextBranchAssetTag((tagRows || []).map((r) => r.asset_tag), tagBasePrefix);
    }

    const allowedStatuses = ['AVAILABLE', 'ASSIGNED', 'ACTIVE', 'INACTIVE', 'HOLD', 'SAFE_CUSTODY', 'IN_REPAIR', 'DEREGISTERED', 'RETIRED', 'LOST'];
    const unassignedStatuses = new Set(['AVAILABLE', 'INACTIVE', 'HOLD', 'SAFE_CUSTODY', 'DEREGISTERED', 'RETIRED', 'LOST']);
    const incomingUserId = payload.assigned_user_id !== undefined
      ? (payload.assigned_user_id && UUID_RE.test(String(payload.assigned_user_id)) ? String(payload.assigned_user_id) : null)
      : (existingAsset?.assigned_user_id || null);
    const incomingEmpCode = payload.assigned_emp_code !== undefined
      ? String(payload.assigned_emp_code || '').trim()
      : String(existingAsset?.assigned_emp_code || '').trim();
    const incomingEmail = payload.assigned_email !== undefined
      ? normEmail(payload.assigned_email)
      : normEmail(existingAsset?.assigned_email);
    const incomingEmpName = payload.assigned_emp_name !== undefined
      ? String(payload.assigned_emp_name || '').trim()
      : String(existingAsset?.assigned_emp_name || '').trim();

    const hasIncomingAssignee = Boolean(incomingUserId || incomingEmpCode || incomingEmail || incomingEmpName);

    let resolvedStatus = allowedStatuses.includes(payload.status)
      ? payload.status
      : (existingAsset?.status || 'AVAILABLE');
    if (hasIncomingAssignee && (resolvedStatus === 'AVAILABLE' || resolvedStatus === 'ASSIGNED')) {
      resolvedStatus = 'ASSIGNED';
    }
    if (resolvedStatus === 'ASSIGNED' && !hasIncomingAssignee) {
      resolvedStatus = 'AVAILABLE';
    }

    const nowIso = new Date().toISOString();
    const prevHolderKey = String(existingAsset?.assigned_user_id || normCode(existingAsset?.assigned_emp_code) || normEmail(existingAsset?.assigned_email) || '');
    const nextHolderKey = String(incomingUserId || normCode(incomingEmpCode) || incomingEmail || '');
    const hadPrevAssignee = Boolean(prevHolderKey);
    const assigneeChanged = Boolean(hasIncomingAssignee && nextHolderKey !== prevHolderKey);
    const shouldClearAssignee = !hasIncomingAssignee || unassignedStatuses.has(resolvedStatus);

    const record = {
      tenant_id: actor.tenantId,
      asset_tag: assetTag,
      asset_name: assetName,
      asset_category: String(payload.asset_category || 'Laptop / Desktop').trim(),
      brand_model: String(payload.brand_model || '').trim() || null,
      serial_or_imei: String(payload.serial_or_imei || '').trim() || null,
      registration_no: String(payload.registration_no || '').trim().toUpperCase() || null,
      branch_name: branchName,
      location_label: String(payload.location_label || '').trim() || null,
      purchase_date: payload.purchase_date || null,
      vendor_name: String(payload.vendor_name || '').trim() || null,
      invoice_number: String(payload.invoice_number || '').trim() || null,
      purchase_cost: Math.max(0, Number(payload.purchase_cost || 0)),
      current_value: Math.max(0, Number(payload.current_value ?? payload.purchase_cost ?? 0)),
      warranty_expiry: payload.warranty_expiry || null,
      insurance_expiry: payload.insurance_expiry || null,
      next_service_due: payload.next_service_due || null,
      condition_grade: ['NEW', 'GOOD', 'FAIR', 'DAMAGED'].includes(payload.condition_grade) ? payload.condition_grade : 'GOOD',
      status: resolvedStatus,
      invoice_doc_path: payload.invoice_doc_path || null,
      invoice_doc_name: payload.invoice_doc_name || null,
      notes: String(payload.notes || '').trim() || null,
      updated_by: actor.user.id,
      updated_at: nowIso,
    };

    if (shouldClearAssignee) {
      record.assigned_user_id = null;
      record.assigned_email = null;
      record.assigned_emp_name = null;
      record.assigned_emp_code = null;
      record.assigned_department = null;
      record.assigned_at = null;
      record.acknowledged_at = null;
      record.accessories_json = [];
    } else if (hasIncomingAssignee) {
      const profile = await linkedProfile(actor.db, actor.tenantId, incomingUserId, assigneeChanged);
      record.assigned_user_id = incomingUserId;
      record.assigned_email = incomingEmail || null;
      record.assigned_emp_name = profile?.emp_name || incomingEmpName || incomingEmpCode || incomingEmail || 'Employee';
      record.assigned_emp_code = profile?.emp_code || incomingEmpCode || null;
      record.assigned_department = String(payload.assigned_department || existingAsset?.assigned_department || 'General').trim();
      const explicitAssignedAt = resolveIssuedTimestampIST(payload.assigned_at, existingAsset?.assigned_at, nowIso);
      if (assigneeChanged || !existingAsset?.assigned_at) {
        record.assigned_at = explicitAssignedAt || nowIso;
        record.acknowledged_at = null;
      } else if (explicitAssignedAt && explicitAssignedAt !== existingAsset?.assigned_at) {
        record.assigned_at = explicitAssignedAt;
      }
      if (Array.isArray(payload.accessories_json)) {
        record.accessories_json = payload.accessories_json;
      }
    }

    if (!shouldClearAssignee && assigneeChanged) {
      record.custody_event = custodyEvent(actor, hadPrevAssignee ? 'TRANSFER' : 'ISSUE',
        hadPrevAssignee ? `Reassigned from ${existingAsset.assigned_emp_name || existingAsset.assigned_emp_code}` : 'Assigned during registration');
    } else if (shouldClearAssignee && hadPrevAssignee) {
      record.custody_event = custodyEvent(actor, resolvedStatus === 'RETIRED' ? 'RETIRE' : 'RETURN', 'Unassigned via Asset Register');
    }
    const saved = await persistAssetRecord(actor.db, {
      id: payload.id && UUID_RE.test(String(payload.id)) ? payload.id : null,
      tenantId: actor.tenantId,
      record,
      createdBy: actor.user.id,
      customFields,
    });

    if (!shouldClearAssignee && assigneeChanged) {
      await fireAssetIssuedAutomationNonBlocking({
        db: actor.db,
        tenantId: actor.tenantId,
        assetRow: saved,
      });
    }

    const tagChangedNote = existingAsset?.asset_tag && saved.asset_tag !== existingAsset.asset_tag
      ? ` · Tag updated: ${existingAsset.asset_tag} -> ${saved.asset_tag}`
      : '';
    await writeComplianceAudit(actor, {
      action: payload.id ? 'UPDATE_ASSET' : 'REGISTER_ASSET',
      entityType: 'company_assets',
      entityId: saved.id,
      summary: `${payload.id ? 'Updated' : 'Registered'} asset ${saved.asset_tag} (${saved.asset_name}) · Status: ${saved.status}${saved.assigned_emp_name ? ` · Holder: ${saved.assigned_emp_name}` : ''}${tagChangedNote}`,
    });

    return { success: true, asset: saved };
  } catch (err) {
    return { success: false, error: err?.message || 'Failed to save company asset.' };
  }
}

/**
 * 7. Issue / Transfer / Return Company Asset
 */
export async function recordAssetCustodyAction({
  assetId,
  actionType = 'ISSUE',
  empUserId = null,
  empEmail = '',
  empName = '',
  empCode = '',
  department = '',
  conditionGrade = 'GOOD',
  accessories = [],
  nextStatusAfterReturn = 'AVAILABLE',
  issuedAt = null,
  remarks = '',
  issuerSignDataUrl = '',
  employeeSignDataUrl = '',
  photoDataUrl = '',
  requestedTenantId = null,
} = {}) {
  try {
    const actor = await requireComplianceActor({ write: true, subTabId: 'asset_custody', requestedTenantId });
    if (!assetId || !UUID_RE.test(String(assetId))) return { success: false, error: 'Invalid asset ID.' };

    const { data: asset, error: aErr } = await actor.db
      .from('company_assets')
      .select('*')
      .eq('id', assetId)
      .eq('tenant_id', actor.tenantId)
      .single();
    if (aErr || !asset) return { success: false, error: 'Asset not found.' };

    const nowIso = new Date().toISOString();
    const cleanAction = ['ISSUE', 'TRANSFER', 'RETURN', 'RETIRE'].includes(actionType) ? actionType : 'ISSUE';
    const priorProfile = await linkedProfile(actor.db, actor.tenantId, asset.assigned_user_id);
    const previousHolder = (asset.assigned_emp_name || asset.assigned_emp_code || asset.assigned_email || asset.assigned_user_id)
      ? {
          userId: asset.assigned_user_id || null,
          email: asset.assigned_email || '',
          empName: priorProfile?.emp_name || asset.assigned_emp_name || asset.assigned_emp_code || 'Employee',
          empCode: priorProfile?.emp_code || asset.assigned_emp_code || '',
          department: asset.assigned_department || 'General',
        }
      : null;

    let assetUpdate = {
      condition_grade: ['NEW', 'GOOD', 'FAIR', 'DAMAGED'].includes(conditionGrade) ? conditionGrade : asset.condition_grade,
      updated_by: actor.user.id,
      updated_at: nowIso,
    };

    if (cleanAction === 'ISSUE' || cleanAction === 'TRANSFER') {
      const cleanEmail = normEmail(empEmail);
      const validUserId = empUserId && UUID_RE.test(String(empUserId)) ? String(empUserId) : null;
      const profile = await linkedProfile(actor.db, actor.tenantId, validUserId, true);
      const cleanCode = profile?.emp_code || String(empCode || '').trim();
      empName = profile?.emp_name || empName;
      if ((!validUserId && !cleanCode && !cleanEmail) || !empName) {
        return { success: false, error: 'Select an employee (Emp ID / Name) to issue/transfer the asset.' };
      }
      const resolvedIssuedAt = resolveIssuedTimestampIST(issuedAt, null, nowIso) || nowIso;
      assetUpdate = {
        ...assetUpdate,
        status: 'ASSIGNED',
        assigned_user_id: validUserId,
        assigned_email: cleanEmail || null,
        assigned_emp_name: String(empName).trim(),
        assigned_emp_code: cleanCode || null,
        assigned_department: String(department || 'General').trim(),
        assigned_at: resolvedIssuedAt,
        acknowledged_at: null,
        accessories_json: Array.isArray(accessories) ? accessories : [],
      };
    } else if (cleanAction === 'RETURN') {
      const returnPoolAllowed = new Set(['AVAILABLE', 'IN_REPAIR', 'SAFE_CUSTODY', 'HOLD', 'INACTIVE', 'DEREGISTERED']);
      const normalizedNextReturn = String(nextStatusAfterReturn || '').trim().toUpperCase().replace(/[\s-]+/g, '_');
      assetUpdate = {
        ...assetUpdate,
        status: returnPoolAllowed.has(normalizedNextReturn) ? normalizedNextReturn : 'AVAILABLE',
        assigned_user_id: null,
        assigned_email: null,
        assigned_emp_name: null,
        assigned_emp_code: null,
        assigned_department: null,
        assigned_at: null,
        acknowledged_at: null,
        accessories_json: [],
      };
    } else if (cleanAction === 'RETIRE') {
      assetUpdate = {
        ...assetUpdate,
        status: 'RETIRED',
        assigned_user_id: null,
        assigned_email: null,
        assigned_emp_name: null,
        assigned_emp_code: null,
        assigned_department: null,
        assigned_at: null,
        acknowledged_at: null,
        accessories_json: [],
      };
    }

    const baseRemarks = String(remarks || '').trim();
    const transferFromLabel = previousHolder
      ? `${previousHolder.empName}${previousHolder.empCode ? ` (${previousHolder.empCode})` : ''}`
      : '';
    const enrichedRemarks = cleanAction === 'TRANSFER' && transferFromLabel && !baseRemarks.toLowerCase().includes('transferred from')
      ? [`Transferred from ${transferFromLabel} to ${String(empName || '').trim() || 'Employee'}`, baseRemarks].filter(Boolean).join(' · ')
      : baseRemarks;

    assetUpdate.custody_event = custodyEvent(actor, cleanAction, enrichedRemarks, accessories);
    const { data: updatedAsset, error: uErr } = await actor.db
      .from('company_assets')
      .update(assetUpdate)
      .eq('id', asset.id)
      .eq('tenant_id', actor.tenantId)
      .select('*')
      .single();
    if (uErr) throw uErr;

    if ((cleanAction === 'RETURN' || cleanAction === 'TRANSFER') && (issuerSignDataUrl || employeeSignDataUrl || photoDataUrl)) {
      try {
        const sigMode = cleanAction === 'RETURN' ? 'return' : 'transfer_release';
        const tagSlug = String(asset.asset_tag || 'ASSET').replace(/[^a-zA-Z0-9_-]/g, '');
        const sigMeta = await uploadCustodySignatureMeta({
          db: actor.db,
          tenantId: actor.tenantId,
          tagSlug,
          mode: sigMode,
          issuerDataUrl: issuerSignDataUrl,
          employeeDataUrl: employeeSignDataUrl,
          photoDataUrl,
          issuerName: actor.actorName,
          employeeName: previousHolder?.empName || 'Previous Holder',
          actorName: actor.actorName,
          canIssuerSign: true,
          nowIso,
        });
        const { data: latestLogs } = await actor.db
          .from('asset_custody_logs')
          .select('id')
          .eq('tenant_id', actor.tenantId)
          .eq('asset_id', asset.id)
          .eq('action_type', cleanAction)
          .order('created_at', { ascending: false })
          .limit(1);
        const latestLogId = latestLogs?.[0]?.id;
        if (latestLogId) {
          await actor.db
            .from('asset_custody_logs')
            .update({
              handover_photo_path: JSON.stringify(sigMeta),
              acknowledged_by_emp: Boolean(sigMeta.employeeSignPath),
              ...(cleanAction === 'TRANSFER' && sigMeta.employeeSignPath
                ? { remarks: `${enrichedRemarks}${enrichedRemarks ? ' · ' : ''}Previous Holder Release Signed (${sigMeta.employeeName})` }
                : {}),
            })
            .eq('id', latestLogId)
            .eq('tenant_id', actor.tenantId);
        }
      } catch {}
    }

    if (cleanAction === 'ISSUE' || cleanAction === 'TRANSFER') {
      await fireAssetIssuedAutomationNonBlocking({
        db: actor.db,
        tenantId: actor.tenantId,
        assetRow: updatedAsset,
      });
    }

    await writeComplianceAudit(actor, {
      action: `ASSET_${cleanAction}`,
      entityType: 'company_assets',
      entityId: asset.id,
      summary: `${cleanAction} asset ${asset.asset_tag} (${asset.asset_name}) ${
        cleanAction === 'RETURN'
          ? `from ${asset.assigned_emp_name || 'Employee'}`
          : cleanAction === 'RETIRE'
            ? '(Retired from active service)'
            : cleanAction === 'TRANSFER'
              ? `from ${asset.assigned_emp_name || 'Pool'} to ${empName}`
              : `to ${empName || 'Pool'}`
      }`,
    });

    return { success: true, asset: updatedAsset, previousHolder };
  } catch (err) {
    return { success: false, error: err?.message || 'Custody action failed.' };
  }
}

/**
 * 8. Employee Digital Handover Acknowledgement (My Assets)
 */
export async function acknowledgeAssetReceipt(assetId, requestedTenantId = null) {
  try {
    const actor = await requireComplianceActor({ allowSelfAssetAck: true, requestedTenantId });
    const ids = getActorIds(actor);

    const { data: asset, error: aErr } = await actor.db
      .from('company_assets')
      .select('*')
      .eq('id', assetId)
      .eq('tenant_id', actor.tenantId)
      .single();
    if (aErr || !asset) return { success: false, error: 'Asset not found.' };
    if (!isAssetAssignedToIds(asset, ids)) {
      return { success: false, error: 'You can only acknowledge assets assigned to your account.' };
    }

    const { data: updated, error } = await actor.db.rpc('spc_compliance_acknowledge', {
      tenant: actor.tenantId, asset_ids: [asset.id], employee: actor.user.id,
      employee_code: ids.empCode, employee_email: ids.email, employee_name: actor.actorName,
    });
    if (error) throw error;
    if (!updated?.length) throw new Error('Asset already acknowledged or reassigned. Refresh your assets.');
    return { success: true, asset: currentHolder(updated[0], holderProfile(actor.roleRow)) };
  } catch (err) {
    return { success: false, error: err?.message || 'Could not acknowledge asset.' };
  }
}

/**
 * 8b. Employee Bulk Acknowledge All Pending Issued Assets
 */
export async function acknowledgeMultipleAssets(assetIds = [], requestedTenantId = null) {
  try {
    const actor = await requireComplianceActor({ allowSelfAssetAck: true, requestedTenantId });
    const ids = getActorIds(actor);
    const validIds = (Array.isArray(assetIds) ? assetIds : []).filter((id) => UUID_RE.test(String(id)));
    if (validIds.length === 0) return { success: false, error: 'No pending assets selected.' };

    const { data: rows, error: fErr } = await actor.db
      .from('company_assets')
      .select('*')
      .eq('tenant_id', actor.tenantId)
      .in('id', validIds);
    if (fErr) throw fErr;

    const minePending = (rows || []).filter((a) => a.status === 'ASSIGNED' && !a.acknowledged_at && isAssetAssignedToIds(a, ids));
    if (minePending.length === 0) return { success: false, error: 'No unacknowledged assets found for your Emp ID.' };

    const { data, error } = await actor.db.rpc('spc_compliance_acknowledge', {
      tenant: actor.tenantId, asset_ids: minePending.map(a => a.id), employee: actor.user.id,
      employee_code: ids.empCode, employee_email: ids.email, employee_name: actor.actorName,
    });
    if (error) throw error;
    if (!data?.length) throw new Error('Assignments changed. Refresh your assets.');
    return { success: true, count: data.length };
  } catch (err) {
    return { success: false, error: err?.message || 'Bulk acknowledgement failed.' };
  }
}

/**
 * 8c. Admin Bulk Return Multiple Assets (e.g. Exit Clearance)
 */
export async function returnMultipleAssets({
  assetIds = [],
  nextStatusAfterReturn = 'AVAILABLE',
  conditionGrade = '',
  remarks = '',
  issuerSignDataUrl = '',
  employeeSignDataUrl = '',
  photoDataUrl = '',
  requestedTenantId = null,
} = {}) {
  try {
    const actor = await requireComplianceActor({ write: true, subTabId: 'asset_custody', requestedTenantId });
    const validIds = (Array.isArray(assetIds) ? assetIds : []).filter((id) => UUID_RE.test(String(id)));
    if (validIds.length === 0) return { success: false, error: 'No assets selected.' };

    const { data: rows, error: fErr } = await actor.db
      .from('company_assets')
      .select('*')
      .eq('tenant_id', actor.tenantId)
      .in('id', validIds);
    if (fErr) throw fErr;

    const assignedRows = (rows || []).filter((a) => a.status === 'ASSIGNED');
    if (assignedRows.length === 0) return { success: false, error: 'Selected assets are not currently assigned.' };

    if (assignedRows.some(row => row.assigned_user_id !== assignedRows[0].assigned_user_id)) {
      return { success: false, error: 'Select assets held by the same employee for a combined return.' };
    }
    const priorProfile = await linkedProfile(actor.db, actor.tenantId, assignedRows[0].assigned_user_id);
    const previousHolder = {
      userId: assignedRows[0]?.assigned_user_id || null,
      email: assignedRows[0]?.assigned_email || '',
      empName: priorProfile?.emp_name || assignedRows[0]?.assigned_emp_name || assignedRows[0]?.assigned_emp_code || 'Employee',
      empCode: priorProfile?.emp_code || assignedRows[0]?.assigned_emp_code || '',
      department: assignedRows[0]?.assigned_department || 'General',
    };

    const nowIso = new Date().toISOString();
    const returnPoolAllowed = new Set(['AVAILABLE', 'IN_REPAIR', 'SAFE_CUSTODY', 'HOLD', 'INACTIVE', 'DEREGISTERED']);
    const normalizedBulkReturn = String(nextStatusAfterReturn || '').trim().toUpperCase().replace(/[\s-]+/g, '_');
    const nextStatus = returnPoolAllowed.has(normalizedBulkReturn) ? normalizedBulkReturn : 'AVAILABLE';
    const cleanCondition = ['NEW', 'GOOD', 'FAIR', 'DAMAGED'].includes(conditionGrade) ? conditionGrade : null;
    const bulkPatch = {
      custody_event: custodyEvent(actor, 'RETURN', remarks || 'Bulk return / Exit clearance'),
      status: nextStatus,
      assigned_user_id: null,
      assigned_email: null,
      assigned_emp_name: null,
      assigned_emp_code: null,
      assigned_department: null,
      assigned_at: null,
      acknowledged_at: null,
      accessories_json: [],
      updated_by: actor.user.id,
      updated_at: nowIso,
      ...(cleanCondition ? { condition_grade: cleanCondition } : {}),
    };
    const beforeReturnStamp = new Date(Date.now() - 5000).toISOString();
    const { error: uErr } = await actor.db
      .from('company_assets')
      .update(bulkPatch)
      .in('id', assignedRows.map((a) => a.id))
      .eq('tenant_id', actor.tenantId);
    if (uErr) throw uErr;

    const holderLabel = previousHolder.empName || previousHolder.empCode || 'Employee';
    if (issuerSignDataUrl || employeeSignDataUrl || photoDataUrl) {
      try {
        const tagSlug = String(assignedRows[0]?.asset_tag || 'BULK_RETURN').replace(/[^a-zA-Z0-9_-]/g, '');
        const sigMeta = await uploadCustodySignatureMeta({
          db: actor.db,
          tenantId: actor.tenantId,
          tagSlug,
          mode: 'return',
          issuerDataUrl: issuerSignDataUrl,
          employeeDataUrl: employeeSignDataUrl,
          photoDataUrl,
          issuerName: actor.actorName,
          employeeName: holderLabel,
          actorName: actor.actorName,
          canIssuerSign: true,
          nowIso,
        });
        const { data: recentLogs } = await actor.db
          .from('asset_custody_logs')
          .select('id, asset_id')
          .eq('tenant_id', actor.tenantId)
          .in('asset_id', assignedRows.map((a) => a.id))
          .eq('action_type', 'RETURN')
          .gte('created_at', beforeReturnStamp)
          .order('created_at', { ascending: false })
          .limit(assignedRows.length * 2);
        const latestByAsset = new Map();
        for (const row of recentLogs || []) {
          if (!latestByAsset.has(row.asset_id)) latestByAsset.set(row.asset_id, row.id);
        }
        const logIds = Array.from(latestByAsset.values());
        if (logIds.length > 0) {
          await actor.db
            .from('asset_custody_logs')
            .update({
              handover_photo_path: JSON.stringify(sigMeta),
              acknowledged_by_emp: Boolean(sigMeta.employeeSignPath),
            })
            .in('id', logIds)
            .eq('tenant_id', actor.tenantId);
        }
      } catch {}
    }

    await writeComplianceAudit(actor, {
      action: 'ASSET_BULK_RETURN',
      entityType: 'company_assets',
      summary: `Returned ${assignedRows.length} asset(s) from ${holderLabel} (${assignedRows.map((a) => a.asset_tag).join(', ')})`,
    });

    return { success: true, count: assignedRows.length, previousHolder };
  } catch (err) {
    return { success: false, error: err?.message || 'Bulk return failed.' };
  }
}

/**
 * 8d. Admin Bulk Issue / Transfer Multiple Assets to Single Employee
 */
export async function issueMultipleAssets({
  assetIds = [],
  empUserId = null,
  empEmail = '',
  empName = '',
  empCode = '',
  department = '',
  conditionGrade = '',
  accessories = null,
  issuedAt = null,
  remarks = '',
  requestedTenantId = null,
} = {}) {
  try {
    const actor = await requireComplianceActor({ write: true, subTabId: 'asset_custody', requestedTenantId });
    const validIds = Array.from(new Set((Array.isArray(assetIds) ? assetIds : []).filter((id) => UUID_RE.test(String(id)))));
    if (validIds.length === 0) return { success: false, error: 'Select at least one asset to issue.' };

    const cleanEmail = normEmail(empEmail);
    const validUserId = empUserId && UUID_RE.test(String(empUserId)) ? String(empUserId) : null;
    const profile = await linkedProfile(actor.db, actor.tenantId, validUserId, true);
    const cleanCode = profile?.emp_code || String(empCode || '').trim();
    empName = profile?.emp_name || empName;
    if ((!validUserId && !cleanCode && !cleanEmail) || !String(empName || '').trim()) {
      return { success: false, error: 'Select an employee (Emp ID / Name) to issue selected assets.' };
    }

    const { data: rows, error: fErr } = await actor.db
      .from('company_assets')
      .select('*')
      .eq('tenant_id', actor.tenantId)
      .in('id', validIds);
    if (fErr) throw fErr;

    const eligibleRows = (rows || []).filter((a) => !['RETIRED', 'LOST', 'DEREGISTERED'].includes(a.status));
    if (eligibleRows.length === 0) {
      return { success: false, error: 'None of the selected assets are eligible for issue (retired/lost/deregistered assets excluded).' };
    }

    const nowIso = new Date().toISOString();
    const resolvedIssuedAt = resolveIssuedTimestampIST(issuedAt, null, nowIso) || nowIso;
    const cleanCond = ['NEW', 'GOOD', 'FAIR', 'DAMAGED'].includes(conditionGrade) ? conditionGrade : '';

    for (const a of eligibleRows) {
      const nextCond = cleanCond || a.condition_grade || 'GOOD';
      const nextAcc = Array.isArray(accessories) ? accessories : (Array.isArray(a.accessories_json) ? a.accessories_json : []);
      const patch = {
        status: 'ASSIGNED',
        assigned_user_id: validUserId,
        assigned_email: cleanEmail || null,
        assigned_emp_name: String(empName).trim(),
        assigned_emp_code: cleanCode || null,
        assigned_department: String(department || 'General').trim(),
        assigned_at: resolvedIssuedAt,
        acknowledged_at: null,
        condition_grade: nextCond,
        accessories_json: nextAcc,
        custody_event: custodyEvent(actor, a.status === 'ASSIGNED' ? 'TRANSFER' : 'ISSUE', remarks),
        updated_by: actor.user.id,
        updated_at: nowIso,
      };
      const { error: uErr } = await actor.db
        .from('company_assets')
        .update(patch)
        .eq('id', a.id)
        .eq('tenant_id', actor.tenantId);
      if (uErr) throw uErr;
    }

    const tags = eligibleRows.map((a) => a.asset_tag);
    await fireAssetIssuedAutomationNonBlocking({
      db: actor.db,
      tenantId: actor.tenantId,
      assetRow: {
        ...eligibleRows[0],
        asset_tag: tags.join(', '),
        asset_name: eligibleRows.length > 1 ? `${eligibleRows[0].asset_name} (+${eligibleRows.length - 1} more)` : eligibleRows[0].asset_name,
        status: 'ASSIGNED',
        assigned_user_id: validUserId,
        assigned_email: cleanEmail || null,
        assigned_emp_name: String(empName).trim(),
        assigned_emp_code: cleanCode || null,
      },
    });
    await writeComplianceAudit(actor, {
      action: 'ASSET_BULK_ISSUE',
      entityType: 'company_assets',
      summary: `Bulk issued ${eligibleRows.length} asset(s) to ${String(empName).trim()} (${tags.join(', ')})`,
    });

    return { success: true, count: eligibleRows.length, assetTags: tags };
  } catch (err) {
    return { success: false, error: err?.message || 'Bulk issue failed.' };
  }
}

/**
 * 9. Record Asset Maintenance / Service / Vehicle Repair Log
 */
export async function addAssetMaintenanceLog(payload = {}, requestedTenantId = null) {
  try {
    const actor = await requireComplianceActor({ write: true, subTabId: 'maintenance_logs', requestedTenantId });
    if (!payload.asset_id || !UUID_RE.test(String(payload.asset_id))) {
      return { success: false, error: 'Select a company asset.' };
    }

    const { data: assetRow } = await actor.db
      .from('company_assets')
      .select('id, status, assigned_email')
      .eq('id', payload.asset_id)
      .eq('tenant_id', actor.tenantId)
      .single();
    if (!assetRow) return { success: false, error: 'Asset not found.' };

    const record = {
      tenant_id: actor.tenantId,
      asset_id: payload.asset_id,
      service_type: ['PREVENTIVE', 'REPAIR', 'AMC_VISIT', 'WARRANTY_CLAIM', 'INSURANCE_RENEWAL', 'VEHICLE_SERVICE'].includes(payload.service_type)
        ? payload.service_type
        : 'PREVENTIVE',
      service_date: payload.service_date || getISTTodayISO(),
      next_due_date: payload.next_due_date || null,
      vendor_name: String(payload.vendor_name || '').trim() || null,
      odometer_km: payload.odometer_km ? Number(payload.odometer_km) : null,
      cost_amount: Math.max(0, Number(payload.cost_amount || 0)),
      invoice_ref: String(payload.invoice_ref || '').trim() || null,
      invoice_doc_path: payload.invoice_doc_path || null,
      status: ['SCHEDULED', 'IN_PROGRESS', 'COMPLETED'].includes(payload.status) ? payload.status : 'COMPLETED',
      description: String(payload.description || '').trim() || null,
      recorded_by: actor.user.id,
      recorded_by_name: actor.actorName,
    };

    const { data, error } = await actor.db
      .from('asset_maintenance_logs')
      .insert(record)
      .select('*')
      .single();
    if (error) throw error;

    await writeComplianceAudit(actor, {
      action: 'ADD_MAINTENANCE_LOG',
      entityType: 'asset_maintenance_logs',
      entityId: data.id,
      summary: `Logged ${record.service_type} (₹${record.cost_amount}) [${record.status}]`,
    });

    return { success: true, log: data };
  } catch (err) {
    return { success: false, error: err?.message || 'Failed to record maintenance log.' };
  }
}

/**
 * 9b. Update Maintenance Log Status (Mark COMPLETED & restore IN_REPAIR asset)
 */
export async function updateAssetMaintenanceStatus({ logId, status = 'COMPLETED', nextDueDate = null, costAmount = null, requestedTenantId = null } = {}) {
  try {
    const actor = await requireComplianceActor({ write: true, subTabId: 'maintenance_logs', requestedTenantId });
    if (!logId || !UUID_RE.test(String(logId))) return { success: false, error: 'Invalid maintenance log ID.' };

    const nextStatus = ['SCHEDULED', 'IN_PROGRESS', 'COMPLETED'].includes(status) ? status : 'COMPLETED';
    const { data: logRow, error: lErr } = await actor.db
      .from('asset_maintenance_logs')
      .select('*')
      .eq('id', logId)
      .eq('tenant_id', actor.tenantId)
      .single();
    if (lErr || !logRow) return { success: false, error: 'Maintenance log not found.' };

    const logPatch = { status: nextStatus };
    if (nextDueDate !== null && nextDueDate !== undefined) logPatch.next_due_date = nextDueDate || null;
    if (costAmount !== null && costAmount !== undefined) logPatch.cost_amount = Math.max(0, Number(costAmount || 0));

    const { data: updatedLog, error: uErr } = await actor.db
      .from('asset_maintenance_logs')
      .update(logPatch)
      .eq('id', logRow.id)
      .eq('tenant_id', actor.tenantId)
      .select('*')
      .single();
    if (uErr) throw uErr;

    await writeComplianceAudit(actor, {
      action: 'UPDATE_MAINTENANCE_STATUS',
      entityType: 'asset_maintenance_logs',
      entityId: logRow.id,
      summary: `Updated maintenance status to ${nextStatus}`,
    });

    return { success: true, log: updatedLog };
  } catch (err) {
    return { success: false, error: err?.message || 'Failed to update maintenance log.' };
  }
}

/**
 * 10. Manual / Scheduled IST Expiry Alert Sweep for Current Tenant (Compliance + Assets)
 */
export async function runComplianceAlertCheck({ requestedTenantId = null, manualTrigger = true } = {}) {
  try {
    const actor = await requireComplianceActor({ write: true, subTabId: 'alerts_calendar', requestedTenantId });
    const { db, tenantId } = actor;
    const sweep = await runComplianceAlertSweepForTenant({
      db,
      tenantId,
      fallbackEmail: actor.user.email || null,
      fallbackName: actor.actorName,
      manualTrigger,
    });

    await writeComplianceAudit(actor, {
      action: 'RUN_EXPIRY_ALERT_SWEEP',
      entityType: 'compliance_alert_logs',
      summary: `Executed IST expiry sweep (${sweep.alertsCreated} in-app, ${sweep.emailSent} email, ${sweep.waSent} WhatsApp)`,
    });

    const totalDispatched = sweep.alertsCreated + sweep.emailSent + sweep.waSent;
    return {
      success: true,
      alertsCreated: sweep.alertsCreated,
      emailSent: sweep.emailSent,
      waSent: sweep.waSent,
      message: totalDispatched > 0
        ? `IST Alert Check completed: ${sweep.alertsCreated} in-app, ${sweep.emailSent} email, ${sweep.waSent} WhatsApp dispatch(es).`
        : 'No new alerts to dispatch today (all active windows already logged or outside alert range).',
    };
  } catch (err) {
    return { success: false, error: err?.message || 'Alert sweep failed.' };
  }
}

/* ============================================================================
 * 11. BULK EXCEL / CSV IMPORT SERVER ACTIONS (All Compliance & Asset Datasets)
 * ========================================================================== */

function normalizeImportDate(val) {
  if (val === null || val === undefined || val === '') return null;
  if (val instanceof Date && !Number.isNaN(val.getTime())) {
    try {
      return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(val);
    } catch {
      return val.toISOString().slice(0, 10);
    }
  }
  const str = String(val).trim();
  if (!str || str === '—' || str === '-') return null;
  if (/^\d{4}-\d{2}-\d{2}/.test(str)) return str.slice(0, 10);
  const dmy = str.match(/^(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})$/);
  if (dmy) {
    const [, dd, mm, yyyy] = dmy;
    return `${yyyy}-${mm.padStart(2, '0')}-${dd.padStart(2, '0')}`;
  }
  const parsed = new Date(str);
  if (!Number.isNaN(parsed.getTime())) {
    try {
      return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(parsed);
    } catch {
      return parsed.toISOString().slice(0, 10);
    }
  }
  return null;
}

function buildEmployeeLookup(activeEmployees = [], legacyCodes = new Map()) {
  const byCode = new Map();
  const byEmail = new Map();
  const byUid = new Map();
  const byName = new Map();
  for (const emp of activeEmployees) {
    if (emp.emp_code) byCode.set(normCode(emp.emp_code), emp);
    if (emp.email) byEmail.set(normEmail(emp.email), emp);
    if (emp.user_id) byUid.set(String(emp.user_id).toLowerCase(), emp);
    if (emp.emp_name) byName.set(String(emp.emp_name).trim().toLowerCase(), emp);
  }
  // Older Excel exports may still carry the old code. Never shadow a current ID.
  for (const emp of activeEmployees) {
    const oldCode = legacyCodes.get(emp.emp_key);
    if (oldCode && !byCode.has(oldCode)) byCode.set(oldCode, emp);
  }
  return { byCode, byEmail, byUid, byName };
}

function resolveIssuedTimestampIST(val, existingIso = null, fallbackNow = new Date().toISOString()) {
  if (!val) return null;
  const clean = String(val).trim();
  if (!clean) return null;

  let existingDateIST = '';
  if (existingIso) {
    try {
      existingDateIST = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(existingIso));
    } catch {}
  }

  const datePart = /^\d{4}-\d{2}-\d{2}/.test(clean) ? clean.slice(0, 10) : normalizeImportDate(clean);
  if (!datePart) return null;

  if (existingIso && existingDateIST && datePart === existingDateIST) {
    return existingIso;
  }
  const todayIST = getISTTodayISO();
  if (datePart === todayIST && !existingIso) {
    return fallbackNow;
  }
  const istMidMorning = new Date(`${datePart}T09:00:00+05:30`);
  return Number.isNaN(istMidMorning.getTime()) ? fallbackNow : istMidMorning.toISOString();
}

function resolveEmployeeFromLookup(lookup, { empCode = '', email = '', userId = '', empName = '' } = {}) {
  const uid = String(userId || '').trim().toLowerCase();
  if (uid && lookup.byUid.has(uid)) return lookup.byUid.get(uid);
  const code = normCode(empCode);
  if (code && lookup.byCode.has(code)) return lookup.byCode.get(code);
  const em = normEmail(email);
  if (em && lookup.byEmail.has(em)) return lookup.byEmail.get(em);
  const nm = String(empName || '').trim().toLowerCase();
  if (nm && lookup.byName.has(nm)) return lookup.byName.get(nm);
  return null;
}

const VALID_COMPLIANCE_KINDS = new Set(['LICENSE', 'CONTRACT', 'INSURANCE', 'SUBSCRIPTION', 'VEHICLE_DOC', 'RENT_LEASE', 'AMC']);
const VALID_FREQUENCIES = new Set(['MONTHLY', 'QUARTERLY', 'HALF_YEARLY', 'ANNUAL', 'BIENNIAL', 'TRIENNIAL', 'ONE_TIME', 'CUSTOM']);
const VALID_WORKFLOW_STATUSES = new Set(['ACTIVE', 'RENEWAL_IN_PROGRESS', 'SNOOZED', 'EXPIRED', 'ARCHIVED']);
const VALID_ASSET_STATUSES = new Set(['AVAILABLE', 'ASSIGNED', 'ACTIVE', 'INACTIVE', 'HOLD', 'SAFE_CUSTODY', 'IN_REPAIR', 'DEREGISTERED', 'RETIRED', 'LOST']);
const VALID_CONDITIONS = new Set(['NEW', 'GOOD', 'FAIR', 'DAMAGED']);
const VALID_MAINT_TYPES = new Set(['PREVENTIVE', 'REPAIR', 'AMC_VISIT', 'WARRANTY_CLAIM', 'INSURANCE_RENEWAL', 'VEHICLE_SERVICE']);
const VALID_MAINT_STATUSES = new Set(['SCHEDULED', 'IN_PROGRESS', 'COMPLETED']);

export async function importComplianceItemsBulk({
  rows = [],
  defaultKind = 'LICENSE',
  requestedTenantId = null,
} = {}) {
  try {
    const isContractDefault = ['CONTRACT', 'INSURANCE', 'SUBSCRIPTION', 'RENT_LEASE', 'AMC'].includes(String(defaultKind).toUpperCase());
    const actor = await requireComplianceActor({
      write: true,
      subTabId: isContractDefault ? 'contracts_renewals' : 'compliance_vault',
      requestedTenantId,
    });
    if (!Array.isArray(rows) || rows.length === 0) {
      return { success: false, error: 'No rows found to import.' };
    }

    const [{ data: existingRows }, directory] = await Promise.all([
      readPages(actor.db
        .from('compliance_items')
        .select('id, record_kind, title, category, branch_name, reference_number')
        .eq('tenant_id', actor.tenantId)
        .eq('is_archived', false)),
      fetchTenantDirectory(actor.db, actor.tenantId),
    ]);

    const empLookup = buildEmployeeLookup(directory.active, directory.legacyCodes);
    const byRefKey = new Map();
    const byTitleKey = new Map();
    for (const ex of existingRows || []) {
      const ref = String(ex.reference_number || '').trim().toUpperCase();
      if (ref) byRefKey.set(`${ex.record_kind}:${ref}`, ex);
      const tKey = `${ex.record_kind}:${String(ex.title || '').trim().toLowerCase()}:${String(ex.branch_name || 'Head Office').trim().toLowerCase()}`;
      byTitleKey.set(tKey, ex);
    }

    let importedCount = 0;
    let updatedCount = 0;
    let skippedCount = 0;
    const errors = [];
    const nowIso = new Date().toISOString();

    for (let idx = 0; idx < rows.length; idx += 1) {
      const r = rows[idx] || {};
      const rowNum = idx + 2;
      const title = String(r.title || '').trim();
      if (!title) {
        skippedCount += 1;
        errors.push(`Row ${rowNum}: Missing Title.`);
        continue;
      }

      const rawKind = String(r.record_kind || defaultKind || 'LICENSE').trim().toUpperCase();
      const recordKind = VALID_COMPLIANCE_KINDS.has(rawKind) ? rawKind : (isContractDefault ? 'CONTRACT' : 'LICENSE');
      if (!actor.perms.subTabs[isContractKind(recordKind) ? 'contracts_renewals' : 'compliance_vault']?.write) {
        skippedCount++;
        errors.push(`Row ${rowNum}: Section access denied.`);
        continue;
      }
      const branchName = String(r.branch_name || 'Head Office').trim() || 'Head Office';
      const refNo = String(r.reference_number || '').trim() || null;
      const issueDate = normalizeImportDate(r.issue_date);
      const expiryDate = normalizeImportDate(r.expiry_date);
      const lockInDate = normalizeImportDate(r.lock_in_date);
      const escalationDate = normalizeImportDate(r.escalation_date);

      const rawFreq = String(r.renewal_frequency || 'ANNUAL').trim().toUpperCase().replace(/[\s-]+/g, '_');
      const renewalFrequency = VALID_FREQUENCIES.has(rawFreq) ? rawFreq : 'ANNUAL';

      const rawStatus = String(r.workflow_status || 'ACTIVE').trim().toUpperCase().replace(/[\s-]+/g, '_');
      let workflowStatus = VALID_WORKFLOW_STATUSES.has(rawStatus) ? rawStatus : 'ACTIVE';
      if (workflowStatus === 'EXPIRED' && expiryDate) {
        const dl = daysUntilIST(expiryDate);
        if (dl !== null && dl >= 0) workflowStatus = 'ACTIVE';
      }

      const ownerEmp = resolveEmployeeFromLookup(empLookup, {
        empCode: r.owner_emp_code,
        email: r.owner_email,
        empName: r.owner_name,
      });

      const payload = {
        tenant_id: actor.tenantId,
        record_kind: recordKind,
        category: String(r.category || (isContractDefault ? 'Other Contract / Subscription' : 'Other Statutory Compliance')).trim(),
        title,
        reference_number: refNo,
        issuing_authority: String(r.issuing_authority || '').trim() || null,
        counterparty_name: String(r.counterparty_name || '').trim() || null,
        branch_name: branchName,
        issue_date: issueDate,
        expiry_date: expiryDate,
        lock_in_date: lockInDate,
        escalation_date: escalationDate,
        renewal_frequency: renewalFrequency,
        notice_period_days: Math.max(0, Math.min(365, Number(r.notice_period_days ?? 30) || 30)),
        auto_renew: ['true', 'yes', '1', 'y'].includes(String(r.auto_renew || '').trim().toLowerCase()),
        contract_value: Math.max(0, Number(r.contract_value || 0) || 0),
        renewal_fee_estimate: Math.max(0, Number(r.renewal_fee_estimate || 0) || 0),
        owner_user_id: ownerEmp?.user_id || null,
        owner_email: ownerEmp?.email || normEmail(r.owner_email) || null,
        owner_name: ownerEmp?.emp_name || String(r.owner_name || '').trim() || null,
        workflow_status: workflowStatus,
        notes: String(r.notes || '').trim() || null,
        updated_by: actor.user.id,
        updated_at: nowIso,
      };

      const existing =
        (refNo && byRefKey.get(`${recordKind}:${refNo.toUpperCase()}`)) ||
        byTitleKey.get(`${recordKind}:${title.toLowerCase()}:${branchName.toLowerCase()}`) ||
        null;

      if (existing?.id) {
        const { error } = await actor.db
          .from('compliance_items')
          .update(payload)
          .eq('id', existing.id)
          .eq('tenant_id', actor.tenantId);
        if (error) {
          skippedCount += 1;
          errors.push(`Row ${rowNum} (${title}): ${error.message}`);
          continue;
        }
        updatedCount += 1;
      } else {
        const { data: inserted, error } = await actor.db
          .from('compliance_items')
          .insert({ ...payload, created_by: actor.user.id })
          .select('id, record_kind, title, branch_name, reference_number')
          .single();
        if (error) {
          skippedCount += 1;
          errors.push(`Row ${rowNum} (${title}): ${error.message}`);
          continue;
        }
        importedCount += 1;
        if (inserted) {
          if (inserted.reference_number) {
            byRefKey.set(`${inserted.record_kind}:${String(inserted.reference_number).toUpperCase()}`, inserted);
          }
          byTitleKey.set(`${inserted.record_kind}:${inserted.title.toLowerCase()}:${inserted.branch_name.toLowerCase()}`, inserted);
        }
      }
    }

    await writeComplianceAudit(actor, {
      action: isContractDefault ? 'BULK_IMPORT_CONTRACTS' : 'BULK_IMPORT_COMPLIANCE',
      entityType: 'compliance_items',
      summary: `Bulk imported ${isContractDefault ? 'Contracts' : 'Licenses'}: ${importedCount} created, ${updatedCount} updated, ${skippedCount} skipped`,
    });

    return {
      success: true,
      importedCount,
      updatedCount,
      skippedCount,
      errors: errors.slice(0, 20),
    };
  } catch (err) {
    return { success: false, error: err?.message || 'Bulk compliance import failed.' };
  }
}

export async function importCompanyAssetsBulk({
  rows = [],
  requestedTenantId = null,
} = {}) {
  try {
    const actor = await requireComplianceActor({ write: true, subTabId: 'assets_register', requestedTenantId });
    if (!Array.isArray(rows) || rows.length === 0) {
      return { success: false, error: 'No asset rows found to import.' };
    }

    const [{ data: existingAssets }, directory, branchPrefixMap] = await Promise.all([
      readPages(actor.db
        .from('company_assets')
        .select('*')
        .eq('tenant_id', actor.tenantId)),
      fetchTenantDirectory(actor.db, actor.tenantId),
      loadTenantBranchPrefixMap(actor.tenantId),
    ]);

    const empLookup = buildEmployeeLookup(directory.active, directory.legacyCodes);
    const byTag = new Map();
    const existingTagSet = new Set();
    for (const ex of existingAssets || []) {
      const tag = String(ex.asset_tag || '').trim().toUpperCase();
      if (tag) {
        byTag.set(tag, hydrateAssetRow(ex));
        existingTagSet.add(tag);
      }
    }

    let importedCount = 0;
    let updatedCount = 0;
    let skippedCount = 0;
    const errors = [];
    const nowIso = new Date().toISOString();

    for (let idx = 0; idx < rows.length; idx += 1) {
      const r = rows[idx] || {};
      const rowNum = idx + 2;
      const assetName = String(r.asset_name || '').trim();
      if (!assetName) {
        skippedCount += 1;
        errors.push(`Row ${rowNum}: Missing Asset Name.`);
        continue;
      }

      const empMatch = resolveEmployeeFromLookup(empLookup, {
        empCode: r.assigned_emp_code,
        email: r.assigned_email,
        empName: r.assigned_emp_name,
      });
      const resolvedBranchName = String(r.branch_name || empMatch?.branch_name || 'Head Office').trim() || 'Head Office';

      let assetTag = String(r.asset_tag || '').trim().toUpperCase();
      if (!assetTag) {
        const tagBasePrefix = resolveTagBasePrefix({
          branchName: resolvedBranchName,
          customPrefix: r.custom_tag_prefix || r.branch_code,
          branchPrefixMap,
        });
        assetTag = generateNextBranchAssetTag(existingTagSet, tagBasePrefix);
        existingTagSet.add(assetTag);
      }

      const existing = byTag.get(assetTag) || null;
      const rawEmpCode = String(r.assigned_emp_code || '').trim();
      const rawEmpName = String(r.assigned_emp_name || '').trim();
      const rawEmpEmail = normEmail(r.assigned_email);
      const hasAssigneeInput = Boolean(empMatch || rawEmpCode || rawEmpEmail || rawEmpName);

      const rawStatusNorm = String(r.status || (hasAssigneeInput ? 'ASSIGNED' : existing?.status || 'AVAILABLE'))
        .trim()
        .toUpperCase()
        .replace(/[\s-]+/g, '_');
      const rawStatus =
        rawStatusNorm === 'DE_REGISTERED'
          ? 'DEREGISTERED'
          : rawStatusNorm === 'IN_ACTIVE'
            ? 'INACTIVE'
            : rawStatusNorm;
      let resolvedStatus = VALID_ASSET_STATUSES.has(rawStatus) ? rawStatus : 'AVAILABLE';
      if (hasAssigneeInput && (resolvedStatus === 'AVAILABLE' || resolvedStatus === 'ASSIGNED')) {
        resolvedStatus = 'ASSIGNED';
      }
      if (resolvedStatus === 'ASSIGNED' && !hasAssigneeInput && !existing?.assigned_emp_name && !existing?.assigned_emp_code) {
        resolvedStatus = 'AVAILABLE';
      }

      const rawCond = String(r.condition_grade || existing?.condition_grade || 'NEW').trim().toUpperCase();
      const conditionGrade = VALID_CONDITIONS.has(rawCond) ? rawCond : 'GOOD';

      const accRaw = r.accessories;
      const accessoriesJson = Array.isArray(accRaw)
        ? accRaw
        : typeof accRaw === 'string' && accRaw.trim()
          ? accRaw.split(',').map((s) => s.trim()).filter(Boolean)
          : (existing?.accessories_json || []);

      const purchaseCost = Math.max(0, Number(r.purchase_cost || 0) || 0);
      const currentVal = r.current_value !== undefined && r.current_value !== ''
        ? Math.max(0, Number(r.current_value || 0) || 0)
        : purchaseCost;

      const record = {
        tenant_id: actor.tenantId,
        asset_tag: assetTag,
        asset_name: assetName,
        asset_category: String(r.asset_category || existing?.asset_category || 'Laptop / Desktop').trim(),
        brand_model: String(r.brand_model || '').trim() || null,
        serial_or_imei: String(r.serial_or_imei || '').trim() || null,
        registration_no: String(r.registration_no || '').trim().toUpperCase() || null,
        branch_name: resolvedBranchName,
        location_label: String(r.location_label || '').trim() || null,
        purchase_date: normalizeImportDate(r.purchase_date),
        vendor_name: String(r.vendor_name || '').trim() || null,
        invoice_number: String(r.invoice_number || '').trim() || null,
        purchase_cost: purchaseCost,
        current_value: currentVal,
        warranty_expiry: normalizeImportDate(r.warranty_expiry),
        insurance_expiry: normalizeImportDate(r.insurance_expiry),
        next_service_due: normalizeImportDate(r.next_service_due),
        condition_grade: conditionGrade,
        status: resolvedStatus,
        notes: String(r.notes || '').trim() || null,
        updated_by: actor.user.id,
        updated_at: nowIso,
      };

      const unassignedSet = new Set(['AVAILABLE', 'INACTIVE', 'HOLD', 'SAFE_CUSTODY', 'DEREGISTERED', 'RETIRED', 'LOST']);
      const shouldClear = unassignedSet.has(resolvedStatus) || !hasAssigneeInput;
      const nextUserId = empMatch?.user_id || null;
      const nextCode = empMatch?.emp_code || rawEmpCode || null;
      const nextEmail = empMatch?.email || rawEmpEmail || null;
      const nextName = empMatch?.emp_name || rawEmpName || rawEmpCode || rawEmpEmail || null;
      const nextDept = empMatch?.department || String(r.assigned_department || 'General').trim();

      const prevHolderKey = String(existing?.assigned_user_id || normCode(existing?.assigned_emp_code) || normEmail(existing?.assigned_email) || '');
      const nextHolderKey = String(nextUserId || normCode(nextCode) || nextEmail || '');
      const assigneeChanged = Boolean(!shouldClear && nextHolderKey && nextHolderKey !== prevHolderKey);

      if (shouldClear && unassignedSet.has(resolvedStatus)) {
        record.assigned_user_id = null;
        record.assigned_email = null;
        record.assigned_emp_name = null;
        record.assigned_emp_code = null;
        record.assigned_department = null;
        record.assigned_at = null;
        record.acknowledged_at = null;
        record.accessories_json = [];
      } else if (!shouldClear && hasAssigneeInput) {
        record.assigned_user_id = nextUserId;
        record.assigned_email = nextEmail;
        record.assigned_emp_name = nextName;
        record.assigned_emp_code = nextCode;
        record.assigned_department = nextDept;
        const explicitAssignedAt = resolveIssuedTimestampIST(r.assigned_at, existing?.assigned_at, nowIso);
        if (assigneeChanged || !existing?.assigned_at) {
          record.assigned_at = explicitAssignedAt || nowIso;
          record.acknowledged_at = null;
        } else if (explicitAssignedAt && explicitAssignedAt !== existing?.assigned_at) {
          record.assigned_at = explicitAssignedAt;
        }
        record.accessories_json = accessoriesJson;
      }

      const parsedCustomFields = normalizeCustomFieldsObject(r.custom_fields_json ?? r.custom_fields);
      const customFields = Object.keys(parsedCustomFields).length > 0
        ? parsedCustomFields
        : (existing?.custom_fields_json || {});

      let saved = null;
      try {
        if (assigneeChanged) {
          record.custody_event = custodyEvent(actor, existing?.status === 'ASSIGNED' ? 'TRANSFER' : 'ISSUE', 'Assigned via Excel import');
        } else if (existing?.status === 'ASSIGNED' && record.status !== 'ASSIGNED') {
          record.custody_event = custodyEvent(actor, 'RETURN', 'Returned via Excel import');
        }
        saved = await persistAssetRecord(actor.db, {
          id: existing?.id || null,
          tenantId: actor.tenantId,
          record,
          createdBy: actor.user.id,
          customFields,
        });
        if (existing?.id) updatedCount += 1;
        else importedCount += 1;
      } catch (saveErr) {
        skippedCount += 1;
        errors.push(`Row ${rowNum} (${assetTag}): ${saveErr?.message || 'Save failed'}`);
        continue;
      }

      if (saved) byTag.set(assetTag, saved);
    }

    await writeComplianceAudit(actor, {
      action: 'BULK_IMPORT_ASSETS',
      entityType: 'company_assets',
      summary: `Bulk imported Company Assets: ${importedCount} registered, ${updatedCount} updated, ${skippedCount} skipped`,
    });

    return {
      success: true,
      importedCount,
      updatedCount,
      skippedCount,
      errors: errors.slice(0, 20),
    };
  } catch (err) {
    return { success: false, error: err?.message || 'Bulk assets import failed.' };
  }
}

export async function importAssetCustodyBulk({
  rows = [],
  requestedTenantId = null,
} = {}) {
  try {
    const actor = await requireComplianceActor({ write: true, subTabId: 'asset_custody', requestedTenantId });
    if (!Array.isArray(rows) || rows.length === 0) {
      return { success: false, error: 'No custody rows found to import.' };
    }

    const [{ data: existingAssets }, directory] = await Promise.all([
      readPages(actor.db.from('company_assets').select('*').eq('tenant_id', actor.tenantId)),
      fetchTenantDirectory(actor.db, actor.tenantId),
    ]);

    const empLookup = buildEmployeeLookup(directory.active, directory.legacyCodes);
    const byTag = new Map((existingAssets || []).map((a) => [String(a.asset_tag || '').trim().toUpperCase(), a]));

    let importedCount = 0;
    let updatedCount = 0;
    let skippedCount = 0;
    const errors = [];
    const nowIso = new Date().toISOString();

    for (let idx = 0; idx < rows.length; idx += 1) {
      const r = rows[idx] || {};
      const rowNum = idx + 2;
      const assetTag = String(r.asset_tag || '').trim().toUpperCase();
      const asset = byTag.get(assetTag);
      if (!asset) {
        skippedCount += 1;
        errors.push(`Row ${rowNum}: Asset Tag "${assetTag || 'blank'}" not found in register.`);
        continue;
      }

      const rawAction = String(r.action_type || 'ISSUE').trim().toUpperCase();
      const actionType = ['ISSUE', 'TRANSFER', 'RETURN', 'RETIRE'].includes(rawAction) ? rawAction : 'ISSUE';
      const rawCond = String(r.condition_grade || asset.condition_grade || 'GOOD').trim().toUpperCase();
      const conditionGrade = VALID_CONDITIONS.has(rawCond) ? rawCond : 'GOOD';
      const accList = Array.isArray(r.accessories)
        ? r.accessories
        : typeof r.accessories === 'string' && r.accessories.trim()
          ? r.accessories.split(',').map((s) => s.trim()).filter(Boolean)
          : [];

      let assetUpdate = {
        condition_grade: conditionGrade,
        updated_by: actor.user.id,
        updated_at: nowIso,
      };
      let logPayload = null;

      if (actionType === 'ISSUE' || actionType === 'TRANSFER') {
        const empMatch = resolveEmployeeFromLookup(empLookup, {
          empCode: r.emp_code,
          email: r.emp_email,
          empName: r.emp_name,
        });
        const empCode = empMatch?.emp_code || String(r.emp_code || '').trim();
        const empEmail = empMatch?.email || normEmail(r.emp_email);
        const empName = empMatch?.emp_name || String(r.emp_name || '').trim() || empCode;
        const empDept = empMatch?.department || String(r.department || 'General').trim();
        const empUserId = empMatch?.user_id || null;

        if (!empUserId && !empCode && !empEmail) {
          skippedCount += 1;
          errors.push(`Row ${rowNum} (${assetTag}): Missing valid Emp ID / Email for ${actionType}.`);
          continue;
        }

        const resolvedIssuedAt = resolveIssuedTimestampIST(r.issued_at, null, nowIso) || nowIso;
        assetUpdate = {
          ...assetUpdate,
          status: 'ASSIGNED',
          assigned_user_id: empUserId,
          assigned_email: empEmail || null,
          assigned_emp_name: empName,
          assigned_emp_code: empCode || null,
          assigned_department: empDept,
          assigned_at: resolvedIssuedAt,
          acknowledged_at: null,
          accessories_json: accList,
        };
        logPayload = {
          tenant_id: actor.tenantId,
          asset_id: asset.id,
          action_type: actionType,
          emp_user_id: empUserId,
          emp_email: empEmail || null,
          emp_name: empName,
          emp_code: empCode || null,
          department: empDept,
          condition_grade: conditionGrade,
          accessories_json: accList,
          remarks: String(r.remarks || '').trim() || `Bulk ${actionType} via Excel Import`,
          actor_user_id: actor.user.id,
          actor_name: actor.actorName,
          created_at: resolvedIssuedAt,
        };
      } else {
        const returnPoolAllowed = new Set(['AVAILABLE', 'IN_REPAIR', 'SAFE_CUSTODY', 'HOLD', 'INACTIVE', 'DEREGISTERED']);
        const rawNextStatus = String(r.next_status || '').trim().toUpperCase().replace(/[\s-]+/g, '_');
        const nextStatus = actionType === 'RETIRE'
          ? 'RETIRED'
          : (returnPoolAllowed.has(rawNextStatus) ? rawNextStatus : 'AVAILABLE');
        assetUpdate = {
          ...assetUpdate,
          status: nextStatus,
          assigned_user_id: null,
          assigned_email: null,
          assigned_emp_name: null,
          assigned_emp_code: null,
          assigned_department: null,
          assigned_at: null,
          acknowledged_at: null,
          accessories_json: [],
        };
        logPayload = {
          tenant_id: actor.tenantId,
          asset_id: asset.id,
          action_type: actionType,
          emp_user_id: asset.assigned_user_id || null,
          emp_email: asset.assigned_email || null,
          emp_name: asset.assigned_emp_name || asset.assigned_emp_code || 'Employee',
          emp_code: asset.assigned_emp_code || null,
          department: asset.assigned_department || null,
          condition_grade: conditionGrade,
          accessories_json: accList,
          remarks: String(r.remarks || '').trim() || `Bulk ${actionType} via Excel Import`,
          actor_user_id: actor.user.id,
          actor_name: actor.actorName,
        };
      }

      const { data: updated, error: uErr } = await actor.db
        .from('company_assets')
        .update({ ...assetUpdate, custody_event: custodyEvent(actor, actionType, logPayload.remarks, accList) })
        .eq('id', asset.id)
        .eq('tenant_id', actor.tenantId)
        .select('*')
        .single();
      if (uErr) {
        skippedCount += 1;
        errors.push(`Row ${rowNum} (${assetTag}): ${uErr.message}`);
        continue;
      }
      byTag.set(assetTag, updated);
      updatedCount += 1;
      importedCount += 1;
    }

    await writeComplianceAudit(actor, {
      action: 'BULK_IMPORT_CUSTODY',
      entityType: 'asset_custody_logs',
      summary: `Bulk processed Custody Excel: ${updatedCount} asset(s) updated, ${skippedCount} skipped`,
    });

    return {
      success: true,
      importedCount,
      updatedCount,
      skippedCount,
      errors: errors.slice(0, 20),
    };
  } catch (err) {
    return { success: false, error: err?.message || 'Bulk custody import failed.' };
  }
}

export async function importMaintenanceLogsBulk({
  rows = [],
  requestedTenantId = null,
} = {}) {
  try {
    const actor = await requireComplianceActor({ write: true, subTabId: 'maintenance_logs', requestedTenantId });
    if (!Array.isArray(rows) || rows.length === 0) {
      return { success: false, error: 'No maintenance rows found to import.' };
    }

    const { data: existingAssets } = await readPages(actor.db
      .from('company_assets')
      .select('id, asset_tag, status, assigned_user_id, assigned_emp_code, assigned_email')
      .eq('tenant_id', actor.tenantId));

    const byTag = new Map((existingAssets || []).map((a) => [String(a.asset_tag || '').trim().toUpperCase(), a]));

    let importedCount = 0;
    let skippedCount = 0;
    const errors = [];
    const todayIso = getISTTodayISO();

    for (let idx = 0; idx < rows.length; idx += 1) {
      const r = rows[idx] || {};
      const rowNum = idx + 2;
      const assetTag = String(r.asset_tag || '').trim().toUpperCase();
      const asset = byTag.get(assetTag);
      if (!asset) {
        skippedCount += 1;
        errors.push(`Row ${rowNum}: Asset Tag "${assetTag || 'blank'}" not found.`);
        continue;
      }

      const rawType = String(r.service_type || 'PREVENTIVE').trim().toUpperCase().replace(/[\s-]+/g, '_');
      const serviceType = VALID_MAINT_TYPES.has(rawType) ? rawType : 'PREVENTIVE';
      const rawStatus = String(r.status || 'COMPLETED').trim().toUpperCase().replace(/[\s-]+/g, '_');
      const status = VALID_MAINT_STATUSES.has(rawStatus) ? rawStatus : 'COMPLETED';
      const serviceDate = normalizeImportDate(r.service_date) || todayIso;
      const nextDueDate = normalizeImportDate(r.next_due_date);

      const record = {
        tenant_id: actor.tenantId,
        asset_id: asset.id,
        service_type: serviceType,
        service_date: serviceDate,
        next_due_date: nextDueDate,
        vendor_name: String(r.vendor_name || '').trim() || null,
        odometer_km: r.odometer_km ? Number(r.odometer_km) || null : null,
        cost_amount: Math.max(0, Number(r.cost_amount || 0) || 0),
        invoice_ref: String(r.invoice_ref || '').trim() || null,
        status,
        description: String(r.description || '').trim() || null,
        recorded_by: actor.user.id,
        recorded_by_name: actor.actorName,
      };

      const { error: insErr } = await actor.db.from('asset_maintenance_logs').insert(record);
      if (insErr) {
        skippedCount += 1;
        errors.push(`Row ${rowNum} (${assetTag}): ${insErr.message}`);
        continue;
      }

      importedCount += 1;
    }

    await writeComplianceAudit(actor, {
      action: 'BULK_IMPORT_MAINTENANCE',
      entityType: 'asset_maintenance_logs',
      summary: `Bulk imported Maintenance Logs: ${importedCount} added, ${skippedCount} skipped`,
    });

    return {
      success: true,
      importedCount,
      updatedCount: 0,
      skippedCount,
      errors: errors.slice(0, 20),
    };
  } catch (err) {
    return { success: false, error: err?.message || 'Bulk maintenance import failed.' };
  }
}

export async function addComplianceAssetCategory({
  scope = 'assets',
  recordKind = '',
  categoryName = '',
  requestedTenantId = null,
} = {}) {
  try {
    const cleanScope = scope === 'licenses' ? 'licenses' : scope === 'contracts' ? 'contracts' : 'assets';
    const subTabId =
      cleanScope === 'licenses'
        ? 'compliance_vault'
        : cleanScope === 'contracts'
          ? 'contracts_renewals'
          : 'assets_register';
    const actor = await requireComplianceActor({ write: true, subTabId, requestedTenantId });

    const cleanName = String(categoryName || '').trim().replace(/\s+/g, ' ');
    if (!cleanName) {
      return { success: false, error: 'Enter a valid category name.' };
    }

    const normalizedKind = String(recordKind || '').trim().toUpperCase();
    const validKind =
      cleanScope !== 'assets' && VALID_CUSTOM_CATEGORY_KINDS.has(normalizedKind)
        ? normalizedKind
        : '';
    const baseEntityType = `custom_category_${cleanScope}`;
    const entityType = validKind ? `${baseEntityType}:${validKind}` : baseEntityType;

    const { data: existingRows } = await actor.db
      .from('compliance_assets_audit_logs')
      .select('id, entity_type, summary')
      .eq('tenant_id', actor.tenantId)
      .eq('action', 'ADD_CUSTOM_CATEGORY')
      .or(`entity_type.eq.${entityType},entity_type.eq.${baseEntityType}`);

    const existingMatch = (existingRows || []).find(
      (r) => String(r.summary || '').trim().toLowerCase() === cleanName.toLowerCase() && r.entity_type === entityType
    );
    if (existingMatch) {
      return { success: true, scope: cleanScope, recordKind: validKind || null, category: existingMatch.summary, alreadyExists: true };
    }

    const { error } = await actor.db.from('compliance_assets_audit_logs').insert({
      tenant_id: actor.tenantId,
      actor_user_id: actor.user.id,
      actor_email: actor.user.email || null,
      actor_name: actor.actorName,
      actor_role: actor.actorRole,
      action: 'ADD_CUSTOM_CATEGORY',
      entity_type: entityType,
      summary: cleanName,
    });
    if (error) throw error;

    return { success: true, scope: cleanScope, recordKind: validKind || null, category: cleanName };
  } catch (err) {
    return { success: false, error: err?.message || 'Could not add category.' };
  }
}

/* ============================================================================
 * 13. QR-SCAN & ON-SCREEN DUAL DIGITAL SIGNATURE + CONDITION PHOTO PROOF
 * ========================================================================== */

function decodeBase64DataUrl(dataUrl = '') {
  const m = String(dataUrl || '').match(/^data:(image\/(?:png|jpeg|jpg|webp));base64,([A-Za-z0-9+/=]+)$/);
  if (!m) return null;
  const mime = m[1] === 'image/jpg' ? 'image/jpeg' : m[1];
  const ext = mime === 'image/png' ? 'png' : mime === 'image/webp' ? 'webp' : 'jpg';
  const buffer = Buffer.from(m[2], 'base64');
  if (!buffer || buffer.length === 0 || buffer.length > 6 * 1024 * 1024) return null;
  return { mime, ext, buffer };
}

async function signStoragePathsBatch(db, tenantId, paths = []) {
  const cleanPaths = Array.from(
    new Set(
      (paths || [])
        .map((p) => String(p || '').trim())
        .filter((p) => p && p.startsWith(`${tenantId}/`))
    )
  );
  if (cleanPaths.length === 0) return {};
  try {
    const { data, error } = await db.storage.from(STORAGE_BUCKET).createSignedUrls(cleanPaths, 600);
    if (error || !Array.isArray(data)) return {};
    const urlMap = {};
    for (const item of data) {
      if (item?.path && item?.signedUrl) {
        urlMap[item.path] = item.signedUrl;
      }
    }
    return urlMap;
  } catch {
    return {};
  }
}

async function signStoragePathSafe(db, tenantId, path) {
  const clean = String(path || '').trim();
  if (!clean || !clean.startsWith(`${tenantId}/`)) return '';
  const urlMap = await signStoragePathsBatch(db, tenantId, [clean]);
  return urlMap[clean] || '';
}

async function resolveLatestSignatureMeta(db, tenantId, validIds = [], receiptMode = 'handover') {
  if (!validIds.length) return {};
  const { data: logs } = await db
    .from('asset_custody_logs')
    .select('asset_id, action_type, handover_photo_path, created_at')
    .eq('tenant_id', tenantId)
    .in('asset_id', validIds)
    .order('created_at', { ascending: false })
    .limit(100);

  return extractLatestSignatureMetaFromLogs(logs || [], validIds, receiptMode);
}

export async function getAssetHandoverSignatureUrls({ assetIds = [], receiptMode = 'handover', requestedTenantId = null } = {}) {
  try {
    const actor = await requireComplianceActor({ allowSelfAssetAck: true, requestedTenantId });
    const ids = getActorIds(actor);
    const validIds = Array.from(new Set((Array.isArray(assetIds) ? assetIds : []).filter((id) => UUID_RE.test(String(id)))));
    if (validIds.length === 0) return { success: true, meta: {}, urls: {} };

    const canWrite = Boolean(actor.perms.subTabs.asset_custody?.write);
    if (!canWrite) {
      const { data: rows } = await actor.db
        .from('company_assets')
        .select('id, assigned_user_id, assigned_emp_code, assigned_email')
        .eq('tenant_id', actor.tenantId)
        .in('id', validIds);
      const unauthorized = (rows || []).some((r) => !isAssetAssignedToIds(r, ids));
      if (unauthorized || rows?.length !== validIds.length) {
        return { success: false, error: 'You do not have permission to view signatures for this asset.' };
      }
    }

    const cleanMode = receiptMode === 'return' ? 'return' : 'handover';
    const meta = await resolveLatestSignatureMeta(actor.db, actor.tenantId, validIds, cleanMode);
    const urlMap = await signStoragePathsBatch(actor.db, actor.tenantId, [
      meta.issuerSignPath,
      meta.employeeSignPath,
      meta.photoPath,
    ]);

    return {
      success: true,
      meta,
      urls: {
        issuerUrl: urlMap[meta.issuerSignPath] || '',
        employeeUrl: urlMap[meta.employeeSignPath] || '',
        photoUrl: urlMap[meta.photoPath] || '',
      },
    };
  } catch (err) {
    return { success: false, error: err?.message || 'Failed to load handover signatures.' };
  }
}

async function uploadCustodySignatureMeta({
  db,
  tenantId,
  tagSlug = 'ASSET',
  baseMeta = {},
  mode = 'handover',
  issuerDataUrl = '',
  employeeDataUrl = '',
  photoDataUrl = '',
  issuerName = '',
  employeeName = '',
  actorName = 'Admin / IT',
  canIssuerSign = true,
  nowIso = new Date().toISOString(),
}) {
  const stamp = Date.now();
  const uploadImage = async (dataUrl, prefix) => {
    const decoded = decodeBase64DataUrl(dataUrl);
    if (!decoded) return null;
    const storagePath = `${tenantId}/signatures/${tagSlug}_${prefix}_${stamp}.${decoded.ext}`;
    const { error: uErr } = await db.storage
      .from(STORAGE_BUCKET)
      .upload(storagePath, decoded.buffer, { contentType: decoded.mime, upsert: false });
    if (uErr) throw uErr;
    return storagePath;
  };

  const nextMeta = { ...baseMeta, mode };
  if (issuerDataUrl && canIssuerSign) {
    const p = await uploadImage(issuerDataUrl, mode === 'return' ? 'recv' : 'issuer');
    if (p) {
      nextMeta.issuerSignPath = p;
      nextMeta.issuerName = String(issuerName || actorName || 'Admin / IT').trim();
      nextMeta.issuerSignedAt = nowIso;
    }
  }
  if (employeeDataUrl) {
    const p = await uploadImage(employeeDataUrl, mode === 'return' ? 'ret_emp' : mode === 'transfer_release' ? 'rel_emp' : 'emp');
    if (p) {
      nextMeta.employeeSignPath = p;
      nextMeta.employeeName = String(employeeName || actorName || 'Employee').trim();
      nextMeta.employeeSignedAt = nowIso;
    }
  }
  if (photoDataUrl) {
    const p = await uploadImage(photoDataUrl, 'photo');
    if (p) {
      nextMeta.photoPath = p;
    }
  }
  return nextMeta;
}

function hasAssignedHolderForHandover(asset) {
  if (!asset) return false;
  const st = String(asset.status || '').toUpperCase();
  if (['AVAILABLE', 'RETIRED', 'LOST', 'INACTIVE', 'SAFE_CUSTODY', 'DEREGISTERED'].includes(st)) return false;
  return Boolean(asset.assigned_user_id || asset.assigned_emp_code || asset.assigned_emp_name);
}

async function persistDigitalSignatureAssets({
  db,
  tenantId,
  targetAssets = [],
  validIds = [],
  receiptMode = 'handover',
  issuerDataUrl = '',
  employeeDataUrl = '',
  photoDataUrl = '',
  issuerName = '',
  employeeName = '',
  actorUserId = null,
  actorEmail = null,
  actorName = 'Admin / IT',
  actorRole = 'USER',
  empFallback = null,
  canIssuerSign = true,
  auditAction = 'ASSET_DIGITAL_SIGNATURE',
  publicTokenJti = '',
}) {
  const cleanMode = receiptMode === 'return' ? 'return' : 'handover';
  if (cleanMode === 'handover' && targetAssets.some((a) => !hasAssignedHolderForHandover(a))) {
    return {
      success: false,
      error: 'Asset abhi Company Pool me hai (unassigned). Digital Handover Sign se pehle Issue & Custody se employee ko Issue karein.',
    };
  }
  if (cleanMode === 'handover' && targetAssets[0]?.assigned_user_id) {
    const userId = targetAssets[0].assigned_user_id;
    const profile = await linkedProfile(db, tenantId, userId);
    targetAssets = targetAssets.map(row => row.assigned_user_id === userId ? currentHolder(row, profile) : row);
  }
  const prevMeta = await resolveLatestSignatureMeta(db, tenantId, validIds, cleanMode);
  const nowIso = new Date().toISOString();
  const tagSlug = String(targetAssets[0]?.asset_tag || 'ASSET').replace(/[^a-zA-Z0-9_-]/g, '');

  const nextMeta = await uploadCustodySignatureMeta({
    db,
    tenantId,
    tagSlug,
    baseMeta: prevMeta,
    mode: cleanMode,
    issuerDataUrl,
    employeeDataUrl,
    photoDataUrl,
    issuerName,
    employeeName: employeeName || targetAssets[0]?.assigned_emp_name || actorName || 'Employee',
    actorName,
    canIssuerSign,
    nowIso,
  });

  if (publicTokenJti) {
    const prevJtis = Array.isArray(prevMeta?.consumedTokenJtis) ? prevMeta.consumedTokenJtis : [];
    nextMeta.signedTokenJti = publicTokenJti;
    nextMeta.signedViaPublicLink = true;
    nextMeta.consumedTokenJtis = Array.from(new Set([publicTokenJti, ...prevJtis])).slice(0, 20);
  }

  const metaJson = JSON.stringify(nextMeta);
  const hasEmployeeSignedNow = Boolean(employeeDataUrl && nextMeta.employeeSignPath);
  const isReturnMode = cleanMode === 'return';

  await db.from('asset_custody_logs').insert(
    targetAssets.map((a) => ({
      tenant_id: tenantId,
      asset_id: a.id,
      action_type: 'ACKNOWLEDGE',
      emp_user_id: a.assigned_user_id || (empFallback?.userId || null),
      emp_email: a.assigned_email || (empFallback?.email || null),
      emp_name: a.assigned_emp_name || nextMeta.employeeName || actorName,
      emp_code: a.assigned_emp_code || (empFallback?.empCode || null),
      department: a.assigned_department || null,
      condition_grade: a.condition_grade || 'GOOD',
      accessories_json: Array.isArray(a.accessories_json) ? a.accessories_json : [],
      handover_photo_path: metaJson,
      acknowledged_by_emp: Boolean(nextMeta.employeeSignPath),
      acknowledged_at: hasEmployeeSignedNow ? nowIso : (a.acknowledged_at || null),
      remarks: isReturnMode
        ? auditAction === 'PUBLIC_QR_HANDOVER_SIGN'
          ? 'Return clearance digital signature & proof submitted via Temporary No-Login QR Link'
          : 'Return clearance digital signature & proof recorded'
        : auditAction === 'PUBLIC_QR_HANDOVER_SIGN'
          ? 'Digital signature & proof submitted via Temporary No-Login QR Link'
          : 'Digital handover signature & proof recorded',
      actor_user_id: actorUserId,
      actor_name: actorName,
    }))
  );

  if (hasEmployeeSignedNow && !isReturnMode) {
    const assignedTargets = targetAssets.filter((a) => hasAssignedHolderForHandover(a));
    const pendingAckIds = assignedTargets.filter((a) => !a.acknowledged_at).map((a) => a.id);
    const alreadyAckIds = assignedTargets.filter((a) => Boolean(a.acknowledged_at)).map((a) => a.id);
    if (pendingAckIds.length > 0) {
      await db
        .from('company_assets')
        .update({ acknowledged_at: nowIso, updated_at: nowIso, ...(actorUserId ? { updated_by: actorUserId } : {}) })
        .in('id', pendingAckIds)
        .eq('tenant_id', tenantId);
    }
    if (alreadyAckIds.length > 0) {
      await db
        .from('company_assets')
        .update({ updated_at: nowIso, ...(actorUserId ? { updated_by: actorUserId } : {}) })
        .in('id', alreadyAckIds)
        .eq('tenant_id', tenantId);
    }
  } else if (validIds.length > 0) {
    await db
      .from('company_assets')
      .update({ updated_at: nowIso, ...(actorUserId ? { updated_by: actorUserId } : {}) })
      .in('id', validIds)
      .eq('tenant_id', tenantId);
  }

  const tags = targetAssets.map((a) => a.asset_tag).join(', ');
  try {
    await db.from('compliance_assets_audit_logs').insert({
      tenant_id: tenantId,
      actor_user_id: actorUserId,
      actor_email: actorEmail,
      actor_name: actorName,
      actor_role: actorRole,
      action: auditAction,
      entity_type: 'company_assets',
      entity_id: targetAssets[0]?.id || null,
      summary: `${isReturnMode ? 'Return clearance signature' : 'Digital signature'} recorded for ${tags}${nextMeta.issuerName ? ` · ${isReturnMode ? 'Received By' : 'Issued By'}: ${nextMeta.issuerName}` : ''}${nextMeta.employeeName ? ` · Employee: ${nextMeta.employeeName}` : ''}`,
    });
  } catch {}

  const urlMap = await signStoragePathsBatch(db, tenantId, [
    nextMeta.issuerSignPath,
    nextMeta.employeeSignPath,
    nextMeta.photoPath,
  ]);
  const issuerUrl = urlMap[nextMeta.issuerSignPath] || '';
  const employeeUrl = urlMap[nextMeta.employeeSignPath] || '';
  const photoUrl = urlMap[nextMeta.photoPath] || '';

  return {
    success: true,
    count: targetAssets.length,
    linkLocked: Boolean(publicTokenJti),
    meta: nextMeta,
    urls: { issuerUrl, employeeUrl, photoUrl },
  };
}

export async function saveAssetDigitalSignatures({
  assetIds = [],
  receiptMode = 'handover',
  issuerDataUrl = '',
  employeeDataUrl = '',
  photoDataUrl = '',
  issuerName = '',
  employeeName = '',
  empCode = '',
  requestedTenantId = null,
} = {}) {
  try {
    const actor = await requireComplianceActor({ allowSelfAssetAck: true, requestedTenantId });
    const ids = getActorIds(actor);
    const validIds = Array.from(new Set((Array.isArray(assetIds) ? assetIds : []).filter((id) => UUID_RE.test(String(id)))));
    if (validIds.length === 0) return { success: false, error: 'No asset found for digital signature.' };

    const { data: targetAssets, error: aErr } = await actor.db
      .from('company_assets')
      .select('*')
      .eq('tenant_id', actor.tenantId)
      .in('id', validIds);
    if (aErr) throw aErr;
    if (targetAssets?.length !== validIds.length) {
      return { success: false, error: 'Selected asset(s) not found.' };
    }

    const canWrite = Boolean(actor.perms.subTabs.asset_custody?.write);
    if (!canWrite) {
      const allMine = targetAssets.every((a) => isAssetAssignedToIds(a, ids));
      if (!allMine) {
        return { success: false, error: 'You can only sign handover receipts for assets issued to your Emp ID.' };
      }
    }

    const cleanMode = receiptMode === 'return' ? 'return' : 'handover';
    if (cleanMode === 'handover' && targetAssets.some((a) => !hasAssignedHolderForHandover(a))) {
      return {
        success: false,
        error: 'Asset abhi Company Pool me hai (unassigned). Digital Handover Sign se pehle Issue & Custody se employee ko Issue karein.',
      };
    }

    if (!issuerDataUrl && !employeeDataUrl && !photoDataUrl) {
      return { success: false, error: 'Draw at least one signature or attach a condition photo first.' };
    }

    return await persistDigitalSignatureAssets({
      db: actor.db,
      tenantId: actor.tenantId,
      targetAssets,
      validIds,
      receiptMode: receiptMode === 'return' ? 'return' : 'handover',
      issuerDataUrl,
      employeeDataUrl,
      photoDataUrl,
      issuerName,
      employeeName,
      actorUserId: actor.user.id,
      actorEmail: actor.user.email || null,
      actorName: actor.actorName,
      actorRole: actor.actorRole,
      empFallback: !canWrite ? ids : { empCode: empCode || '' },
      canIssuerSign: canWrite,
      auditAction: 'ASSET_DIGITAL_SIGNATURE',
    });
  } catch (err) {
    return { success: false, error: err?.message || 'Could not save digital signature.' };
  }
}

export async function createPublicHandoverSignLink({
  assetIds = [],
  empCode = '',
  empName = '',
  expiresHours = 24,
  allowIssuerSign = true,
  receiptMode = 'handover',
  origin = '',
  requestedTenantId = null,
} = {}) {
  try {
    const actor = await requireComplianceActor({ allowSelfAssetAck: true, requestedTenantId });
    const ids = getActorIds(actor);
    const validIds = Array.from(new Set((Array.isArray(assetIds) ? assetIds : []).filter((id) => UUID_RE.test(String(id)))));
    if (validIds.length === 0) return { success: false, error: 'No asset selected for temporary link.' };

    const { data: rows, error: fErr } = await actor.db
      .from('company_assets')
      .select('id, asset_tag, status, assigned_user_id, assigned_emp_code, assigned_email, assigned_emp_name')
      .eq('tenant_id', actor.tenantId)
      .in('id', validIds);
    if (fErr) throw fErr;
    if (!rows || rows.length === 0) return { success: false, error: 'Selected asset(s) not found.' };

    const cleanMode = receiptMode === 'return' ? 'return' : 'handover';
    if (cleanMode === 'handover' && rows.some((r) => !hasAssignedHolderForHandover(r))) {
      return {
        success: false,
        error: 'Asset abhi Company Pool me hai (unassigned). Pehle employee ko Issue karein, phir Handover Sign link banayein.',
      };
    }

    const canWrite = Boolean(actor.perms.subTabs.asset_custody?.write);
    if (!canWrite && !rows.every((r) => isAssetAssignedToIds(r, ids))) {
      return { success: false, error: 'Unauthorized to generate signing link for this asset.' };
    }

    const profile = receiptMode === 'return' ? null : await linkedProfile(actor.db, actor.tenantId, rows[0].assigned_user_id);
    const { token, expiresAt } = createHandoverSignToken({
      tenantId: actor.tenantId,
      assetIds: validIds,
      empCode: profile?.emp_code || empCode || rows[0]?.assigned_emp_code || '',
      empName: profile?.emp_name || empName || rows[0]?.assigned_emp_name || '',
      ttlHours: expiresHours,
      allowIssuerSign: Boolean(canWrite && allowIssuerSign),
      mode: receiptMode === 'return' ? 'return' : 'handover',
    });

    const cleanOrigin = String(origin || '').trim().replace(/\/+$/, '');
    const relPath = `/sign-handover?t=${encodeURIComponent(token)}`;
    const fullUrl = cleanOrigin ? `${cleanOrigin}${relPath}` : relPath;

    return {
      success: true,
      token,
      path: relPath,
      url: fullUrl,
      expiresAt,
      allowIssuerSign: Boolean(canWrite && allowIssuerSign),
    };
  } catch (err) {
    return { success: false, error: err?.message || 'Could not create temporary signing link.' };
  }
}

function sanitizePublicAsset(row) {
  const hydrated = hydrateAssetRow(row);
  return {
    id: hydrated.id,
    asset_tag: hydrated.asset_tag,
    asset_name: hydrated.asset_name,
    asset_category: hydrated.asset_category,
    brand_model: hydrated.brand_model || '',
    serial_or_imei: hydrated.serial_or_imei || '',
    registration_no: hydrated.registration_no || '',
    branch_name: hydrated.branch_name || 'Head Office',
    condition_grade: hydrated.condition_grade || 'GOOD',
    status: hydrated.status,
    purchase_cost: Number(hydrated.purchase_cost || 0),
    assigned_emp_name: hydrated.assigned_emp_name || '',
    assigned_emp_code: hydrated.assigned_emp_code || '',
    assigned_department: hydrated.assigned_department || '',
    assigned_at: hydrated.assigned_at || null,
    acknowledged_at: hydrated.acknowledged_at || null,
    accessories_json: Array.isArray(hydrated.accessories_json) ? hydrated.accessories_json : [],
    custom_fields_json: hydrated.custom_fields_json || {},
  };
}

async function checkPublicHandoverTokenConsumed(db, tenantId, validIds = [], receiptMode = 'handover', payload = {}) {
  if (!validIds.length) return false;
  const targetMode = receiptMode === 'return' ? 'return' : 'handover';
  const tokenJti = String(payload?.jti || '').trim();
  const tokenIatMs = Number(payload?.iat || 0);
  const { data: logs } = await db
    .from('asset_custody_logs')
    .select('asset_id, action_type, handover_photo_path, created_at')
    .eq('tenant_id', tenantId)
    .in('asset_id', validIds)
    .order('created_at', { ascending: false })
    .limit(100);

  const stoppedAssets = new Set();
  for (const row of logs || []) {
    if (stoppedAssets.has(row.asset_id)) continue;
    const actionType = String(row.action_type || '').toUpperCase();
    const isBoundary =
      targetMode === 'return'
        ? actionType === 'ISSUE' || actionType === 'TRANSFER'
        : actionType === 'ISSUE' || actionType === 'TRANSFER' || actionType === 'RETURN' || actionType === 'RETIRE';
    if (isBoundary) {
      stoppedAssets.add(row.asset_id);
      if (stoppedAssets.size >= validIds.length) break;
      continue;
    }
    let meta = null;
    if (row.handover_photo_path) {
      try {
        meta =
          typeof row.handover_photo_path === 'string'
            ? JSON.parse(row.handover_photo_path)
            : row.handover_photo_path;
      } catch {
        meta = null;
      }
    }
    if (meta && String(meta.mode || 'handover').toLowerCase() === targetMode) {
      const jtis = Array.isArray(meta.consumedTokenJtis) ? meta.consumedTokenJtis : [];
      if (tokenJti && (meta.signedTokenJti === tokenJti || jtis.includes(tokenJti))) {
        return true;
      }
      if (!tokenJti && meta.signedViaPublicLink && tokenIatMs > 0) {
        const logMs = Date.parse(meta.employeeSignedAt || row.created_at || 0);
        if (logMs >= tokenIatMs) return true;
      }
    }
  }
  return false;
}

export async function getPublicHandoverReceiptByToken(token = '') {
  try {
    const verified = verifyHandoverSignToken(token);
    if (!verified.valid) {
      return { success: false, expired: Boolean(verified.expired), error: verified.error || 'Invalid signing link.' };
    }
    const { payload } = verified;
    const validIds = payload.ids.filter((id) => UUID_RE.test(String(id)));
    if (!UUID_RE.test(String(payload.tid)) || validIds.length === 0) {
      return { success: false, error: 'Invalid signing scope.' };
    }

    const db = getGuardAdminClient();
    const { data: rows, error } = await db
      .from('company_assets')
      .select('*')
      .eq('tenant_id', payload.tid)
      .eq('is_archived', false)
      .in('id', validIds);
    if (error) throw error;
    if (!rows || rows.length === 0) {
      return { success: false, error: 'Assets for this handover receipt are no longer active.' };
    }

    const receiptMode = payload.m === 'return' ? 'return' : 'handover';
    if (receiptMode === 'handover' && !rows.every((r) => hasAssignedHolderForHandover(r))) {
      return {
        success: false,
        error: 'This asset is currently in Company Pool (unassigned or already returned). Please issue the asset to an employee before capturing handover signature.',
      };
    }
    const companyLabel = await resolveTenantCompanyLabel(db, payload.tid);
    const [meta, linkLocked] = await Promise.all([
      resolveLatestSignatureMeta(db, payload.tid, validIds, receiptMode),
      checkPublicHandoverTokenConsumed(db, payload.tid, validIds, receiptMode, payload),
    ]);
    const [issuerUrl, employeeUrl, photoUrl] = await Promise.all([
      signStoragePathSafe(db, payload.tid, meta.issuerSignPath),
      signStoragePathSafe(db, payload.tid, meta.employeeSignPath),
      signStoragePathSafe(db, payload.tid, meta.photoPath),
    ]);

    return {
      success: true,
      receiptMode,
      linkLocked,
      companyName: companyLabel,
      expiresAt: new Date(Number(payload.exp)).toISOString(),
      allowIssuerSign: Boolean(payload.ais),
      empName: payload.en || rows[0]?.assigned_emp_name || 'Employee',
      empCode: payload.ec || rows[0]?.assigned_emp_code || '',
      assets: rows.map(row => {
        const asset = sanitizePublicAsset(row);
        if (receiptMode === 'handover' && payload.ec && row.assigned_user_id && row.assigned_user_id === rows[0].assigned_user_id) {
          asset.assigned_emp_code = payload.ec;
          asset.assigned_emp_name = payload.en || asset.assigned_emp_name;
        }
        return asset;
      }),
      meta,
      urls: { issuerUrl, employeeUrl, photoUrl },
    };
  } catch (err) {
    return { success: false, error: err?.message || 'Failed to load public handover receipt.' };
  }
}

export async function savePublicHandoverSignatures({
  token = '',
  issuerDataUrl = '',
  employeeDataUrl = '',
  photoDataUrl = '',
  issuerName = '',
  employeeName = '',
} = {}) {
  try {
    const verified = verifyHandoverSignToken(token);
    if (!verified.valid) {
      return { success: false, expired: Boolean(verified.expired), error: verified.error || 'Invalid or expired signing link.' };
    }
    const { payload } = verified;
    const validIds = payload.ids.filter((id) => UUID_RE.test(String(id)));
    if (!UUID_RE.test(String(payload.tid)) || validIds.length === 0) {
      return { success: false, error: 'Invalid handover asset scope.' };
    }

    const canIssuerSign = Boolean(payload.ais);
    const cleanIssuerUrl = canIssuerSign ? issuerDataUrl : '';
    if (!cleanIssuerUrl && !employeeDataUrl && !photoDataUrl) {
      return { success: false, error: 'Draw at least one signature or upload a condition photo first.' };
    }

    const db = getGuardAdminClient();
    const { data: targetAssets, error } = await db
      .from('company_assets')
      .select('*')
      .eq('tenant_id', payload.tid)
      .eq('is_archived', false)
      .in('id', validIds);
    if (error) throw error;
    if (!targetAssets || targetAssets.length === 0) {
      return { success: false, error: 'Handover assets not found.' };
    }

    const receiptMode = payload.m === 'return' ? 'return' : 'handover';
    if (receiptMode === 'handover' && !targetAssets.every((r) => hasAssignedHolderForHandover(r))) {
      return {
        success: false,
        error: 'This asset is currently in Company Pool (unassigned or already returned). Please issue the asset to an employee before capturing handover signature.',
      };
    }
    const alreadySubmitted = await checkPublicHandoverTokenConsumed(db, payload.tid, validIds, receiptMode, payload);
    if (alreadySubmitted) {
      return {
        success: false,
        linkLocked: true,
        error: 'Yeh link pehle hi sign aur submit ho chuka hai. Reset ya dubara sign karne ke liye Admin / IT se naya link mangwayein.',
      };
    }
    const actorDisplay = String(
      employeeName || payload.en || targetAssets[0]?.assigned_emp_name || 'Employee (Temp QR)'
    ).trim();

    return await persistDigitalSignatureAssets({
      db,
      tenantId: payload.tid,
      targetAssets,
      validIds,
      receiptMode,
      issuerDataUrl: cleanIssuerUrl,
      employeeDataUrl,
      photoDataUrl,
      issuerName: issuerName || 'Admin / IT',
      employeeName: actorDisplay,
      actorUserId: null,
      actorEmail: null,
      actorName: actorDisplay,
      actorRole: 'PUBLIC_QR_SIGNER',
      empFallback: { empCode: payload.ec || '' },
      canIssuerSign,
      auditAction: 'PUBLIC_QR_HANDOVER_SIGN',
      publicTokenJti: String(payload.jti || '').trim(),
    });
  } catch (err) {
    return { success: false, error: err?.message || 'Could not submit handover signature.' };
  }
}

export async function getSingleAssetCustodyHistory({ assetId, requestedTenantId = null } = {}) {
  try {
    const actor = await requireComplianceActor({ subTabId: 'asset_custody', requestedTenantId });
    if (actor.perms.custodySelfOnly) throw new Error('Full custody history is restricted.');
    if (!assetId || !UUID_RE.test(String(assetId))) {
      return { success: false, error: 'Invalid asset ID.' };
    }
    const { data, error } = await readPages(actor.db
      .from('asset_custody_logs')
      .select('*')
      .eq('tenant_id', actor.tenantId)
      .eq('asset_id', assetId)
      .order('created_at', { ascending: false }));
    if (error) throw error;
    return { success: true, logs: data || [] };
  } catch (err) {
    return { success: false, error: err?.message || 'Could not load asset custody history.' };
  }
}

/* ============================================================================
 * 14. MONTHLY TELECOM & UTILITY BILLING LEDGER (Airtel / Vi / Jio / Power)
 * ========================================================================== */

const BILLING_ACCOUNT_TYPES = new Set([
  'TELECOM_POSTPAID',
  'INTERNET_LEASED_LINE',
  'ELECTRICITY_UTILITY',
  'CLOUD_SAAS',
  'OTHER',
]);

const BILLING_INVOICE_STATUSES = new Set([
  'OUTSTANDING',
  'PARTIAL',
  'PAID',
  'OVERDUE',
  'DISPUTED',
]);

function computeInvoiceFinancials({ billAmount = 0, paidAmount = 0, dueDate = '', requestedStatus = '' }) {
  const { bill, paid, outstanding } = invoiceAmounts(billAmount, paidAmount);
  const cleanReq = String(requestedStatus || '').trim().toUpperCase();

  if (cleanReq === 'DISPUTED' && outstanding > 0) {
    return { bill_amount: bill, paid_amount: paid, outstanding_amount: outstanding, status: 'DISPUTED' };
  }
  if (bill > 0 && outstanding === 0) {
    return { bill_amount: bill, paid_amount: bill, outstanding_amount: 0, status: 'PAID' };
  }
  if (cleanReq === 'PAID' && bill === 0) {
    return { bill_amount: 0, paid_amount: 0, outstanding_amount: 0, status: 'PAID' };
  }
  if (paid > 0 && outstanding > 0) {
    return { bill_amount: bill, paid_amount: paid, outstanding_amount: outstanding, status: 'PARTIAL' };
  }
  const daysLeft = dueDate ? daysUntilIST(dueDate) : null;
  if (daysLeft !== null && daysLeft < 0 && outstanding > 0) {
    return { bill_amount: bill, paid_amount: paid, outstanding_amount: outstanding, status: 'OVERDUE' };
  }
  return {
    bill_amount: bill,
    paid_amount: paid,
    outstanding_amount: outstanding,
    status: BILLING_INVOICE_STATUSES.has(cleanReq) && cleanReq !== 'PAID' ? cleanReq : 'OUTSTANDING',
  };
}

export async function saveBillingAccount(input = {}, requestedTenantId = null) {
  try {
    const actor = await requireComplianceActor({ write: true, subTabId: 'monthly_billing', requestedTenantId });
    const id = input.id && UUID_RE.test(String(input.id)) ? String(input.id) : null;
    const accountName = String(input.account_name || '').trim();
    const providerName = String(input.provider_name || 'Airtel').trim();
    const billableId = String(input.billable_id || '').trim();
    if (!accountName || !billableId) {
      return { success: false, error: 'Account Name and Billable ID / Account No are required.' };
    }

    const accTypeRaw = String(input.account_type || 'TELECOM_POSTPAID').trim().toUpperCase();
    const accType = BILLING_ACCOUNT_TYPES.has(accTypeRaw) ? accTypeRaw : 'TELECOM_POSTPAID';
    const cycleDay = Math.min(31, Math.max(1, Number(input.billing_cycle_day || 5)));
    const dueOffset = Math.min(60, Math.max(1, Number(input.due_day_offset || 19)));
    const nowIso = new Date().toISOString();

    const record = {
      tenant_id: actor.tenantId,
      account_name: accountName,
      provider_name: providerName,
      billable_id: billableId,
      account_type: accType,
      branch_name: String(input.branch_name || 'Head Office').trim() || 'Head Office',
      linked_sim_provider: input.linked_sim_provider ? String(input.linked_sim_provider).trim() : null,
      billing_cycle_day: cycleDay,
      due_day_offset: dueOffset,
      expected_monthly_budget: Math.max(0, Number(input.expected_monthly_budget || 0)),
      owner_user_id: input.owner_user_id && UUID_RE.test(String(input.owner_user_id)) ? String(input.owner_user_id) : null,
      owner_email: input.owner_email ? String(input.owner_email).trim().toLowerCase() : null,
      owner_name: input.owner_name ? String(input.owner_name).trim() : null,
      status: ['ACTIVE', 'PAUSED', 'CLOSED'].includes(String(input.status || '').toUpperCase())
        ? String(input.status).toUpperCase()
        : 'ACTIVE',
      notes: input.notes ? String(input.notes).trim() : null,
      updated_by: actor.user.id,
      updated_at: nowIso,
    };

    const query = id
      ? actor.db.from('compliance_billing_accounts').update(record).eq('id', id).eq('tenant_id', actor.tenantId).select('*').single()
      : actor.db.from('compliance_billing_accounts').insert({ ...record, created_by: actor.user.id }).select('*').single();

    const { data, error } = await query;
    if (error) {
      if (isMissingTableError(error)) {
        return { success: false, error: 'Please run migrations/77_compliance_monthly_billing.sql in Supabase SQL Editor first.' };
      }
      throw error;
    }

    await writeComplianceAudit(actor, {
      action: id ? 'UPDATE_BILLING_ACCOUNT' : 'CREATE_BILLING_ACCOUNT',
      entityType: 'compliance_billing_accounts',
      entityId: data.id,
      summary: `${id ? 'Updated' : 'Created'} billing account ${accountName} (${providerName} · Billable ID: ${billableId})`,
    });

    return { success: true, account: data };
  } catch (err) {
    return { success: false, error: err?.message || 'Could not save billing account.' };
  }
}

export async function saveMonthlyInvoice(input = {}, requestedTenantId = null) {
  try {
    const actor = await requireComplianceActor({ write: true, subTabId: 'monthly_billing', requestedTenantId });
    const id = input.id && UUID_RE.test(String(input.id)) ? String(input.id) : null;
    const accountId = input.account_id && UUID_RE.test(String(input.account_id)) ? String(input.account_id) : null;
    const invoiceId = String(input.invoice_id || '').trim();
    if (!accountId || !invoiceId) {
      return { success: false, error: 'Billing Account and Invoice ID are required.' };
    }

    const { data: acc, error: aErr } = await actor.db
      .from('compliance_billing_accounts')
      .select('id, account_name, provider_name, billable_id')
      .eq('id', accountId)
      .eq('tenant_id', actor.tenantId)
      .single();
    if (aErr || !acc) {
      return { success: false, error: 'Selected Billing Account was not found.' };
    }

    if (id) {
      const { data: prior, error } = await actor.db.from('compliance_monthly_invoices')
        .select('paid_amount,updated_at').eq('id', id).eq('tenant_id', actor.tenantId).single();
      if (error || !prior || prior.updated_at !== input.updated_at) throw new Error('Refresh this invoice before editing.');
      if (Number(input.paid_amount) !== Number(prior.paid_amount)) throw new Error('Use Record Payment to change the paid amount.');
    }
    const fin = computeInvoiceFinancials({
      billAmount: input.bill_amount,
      paidAmount: input.paid_amount,
      dueDate: input.due_date,
      requestedStatus: input.status,
    });
    const nowIso = new Date().toISOString();

    const record = {
      tenant_id: actor.tenantId,
      account_id: acc.id,
      invoice_id: invoiceId,
      billable_id: String(input.billable_id || acc.billable_id).trim(),
      status: fin.status,
      cycle_start_date: input.cycle_start_date || null,
      cycle_end_date: input.cycle_end_date || null,
      due_date: input.due_date || null,
      bill_amount: fin.bill_amount,
      paid_amount: fin.paid_amount,
      outstanding_amount: fin.outstanding_amount,
      payment_date: fin.status === 'PAID' || fin.paid_amount > 0 ? (input.payment_date || getISTTodayISO()) : null,
      payment_mode: input.payment_mode ? String(input.payment_mode).trim() : null,
      payment_ref: input.payment_ref ? String(input.payment_ref).trim() : null,
      invoice_doc_path: input.invoice_doc_path || null,
      invoice_doc_name: input.invoice_doc_name || null,
      payment_doc_path: input.payment_doc_path || null,
      payment_doc_name: input.payment_doc_name || null,
      active_sim_count: input.active_sim_count !== undefined && input.active_sim_count !== '' && input.active_sim_count !== null
        ? Math.max(0, parseInt(input.active_sim_count, 10) || 0)
        : null,
      remarks: input.remarks ? String(input.remarks).trim() : null,
      updated_by: actor.user.id,
      updated_at: nowIso,
    };

    const query = id
      ? actor.db.from('compliance_monthly_invoices').update(record).eq('updated_at', input.updated_at).eq('id', id).eq('tenant_id', actor.tenantId).select('*').single()
      : actor.db.from('compliance_monthly_invoices').insert({ ...record, created_by: actor.user.id }).select('*').single();

    const { data, error } = await query;
    if (error) {
      if (isMissingTableError(error)) {
        return { success: false, error: 'Please run migrations/77_compliance_monthly_billing.sql in Supabase SQL Editor first.' };
      }
      throw error;
    }

    await writeComplianceAudit(actor, {
      action: id ? 'UPDATE_MONTHLY_BILL' : 'CREATE_MONTHLY_BILL',
      entityType: 'compliance_monthly_invoices',
      entityId: data.id,
      summary: `${id ? 'Updated' : 'Logged'} monthly bill ${invoiceId} (${acc.account_name} · ₹${fin.bill_amount} · Status: ${fin.status})`,
    });

    return { success: true, invoice: data };
  } catch (err) {
    return { success: false, error: err?.message || 'Could not save monthly invoice.' };
  }
}

export async function recordMonthlyInvoicePayment({
  invoiceRecordId,
  expectedUpdatedAt = null,
  paidAmountNow = null,
  paymentDate = null,
  paymentMode = 'NEFT',
  paymentRef = '',
  paymentDocPath = null,
  paymentDocName = null,
  remarks = '',
  requestedTenantId = null,
} = {}) {
  try {
    const actor = await requireComplianceActor({ write: true, subTabId: 'monthly_billing', requestedTenantId });
    if (!invoiceRecordId || !UUID_RE.test(String(invoiceRecordId))) {
      return { success: false, error: 'Invalid invoice record ID.' };
    }

    const { data: current, error: fErr } = await actor.db
      .from('compliance_monthly_invoices')
      .select('*')
      .eq('id', invoiceRecordId)
      .eq('tenant_id', actor.tenantId)
      .single();
    if (fErr || !current) {
      return { success: false, error: 'Invoice record not found.' };
    }

    const increment = Number(paidAmountNow ?? current.outstanding_amount);
    if (!Number.isFinite(increment) || increment <= 0 || increment > Number(current.outstanding_amount)) {
      return { success: false, error: 'Enter a payment above zero and within the outstanding balance.' };
    }
    const totalPaid = Number(current.paid_amount || 0) + increment;
    const fin = computeInvoiceFinancials({
      billAmount: current.bill_amount,
      paidAmount: totalPaid,
      dueDate: current.due_date,
      requestedStatus: '',
    });
    if (expectedUpdatedAt && expectedUpdatedAt !== current.updated_at) {
      throw new Error('Invoice changed. Refresh before recording a payment.');
    }
    const nowIso = new Date().toISOString();

    const patch = {
      paid_amount: fin.paid_amount,
      outstanding_amount: fin.outstanding_amount,
      status: fin.status,
      payment_date: paymentDate || getISTTodayISO(),
      payment_mode: String(paymentMode || current.payment_mode || 'NEFT').trim(),
      payment_ref: String(paymentRef || '').trim() || null,
      payment_doc_path: paymentDocPath || null,
      payment_doc_name: paymentDocName || null,
      remarks: remarks ? String(remarks).trim() : current.remarks,
      updated_by: actor.user.id,
      updated_at: nowIso,
    };

    const { data: updated, error: uErr } = await actor.db
      .from('compliance_monthly_invoices')
      .update(patch)
      .eq('id', invoiceRecordId)
      .eq('tenant_id', actor.tenantId)
      .eq('is_archived', false)
      .eq('updated_at', current.updated_at)
      .eq('paid_amount', current.paid_amount)
      .select('*')
      .single();
    if (uErr?.code === 'PGRST116') throw new Error('Invoice changed. Refresh before recording a payment.');
    if (uErr) throw uErr;

    await writeComplianceAudit(actor, {
      action: 'PAY_MONTHLY_BILL',
      entityType: 'compliance_monthly_invoices',
      entityId: updated.id,
      summary: `Recorded payment ₹${increment} for Invoice ${updated.invoice_id} (${updated.payment_mode}${updated.payment_ref ? ` · Ref: ${updated.payment_ref}` : ''}) -> ${updated.status}`,
    });

    return { success: true, invoice: updated };
  } catch (err) {
    return { success: false, error: err?.message || 'Could not record payment.' };
  }
}

export async function importMonthlyBillingBulk({ rows = [], requestedTenantId = null } = {}) {
  try {
    const actor = await requireComplianceActor({ write: true, subTabId: 'monthly_billing', requestedTenantId });
    if (!Array.isArray(rows) || rows.length === 0) {
      return { success: false, error: 'No rows provided for import.' };
    }

    const { data: existingAccs, error: accErr } = await readPages(actor.db
      .from('compliance_billing_accounts')
      .select('*')
      .eq('tenant_id', actor.tenantId)
      .eq('is_archived', false));
    if (accErr) {
      if (isMissingTableError(accErr)) {
        return { success: false, error: 'Please run migrations/77_compliance_monthly_billing.sql in Supabase SQL Editor first.' };
      }
      throw accErr;
    }

    const accByBillable = new Map();
    for (const a of existingAccs || []) {
      accByBillable.set(String(a.billable_id || '').trim().toLowerCase(), a);
    }

    const { data: existingInvs } = await readPages(actor.db
      .from('compliance_monthly_invoices')
      .select('id, billable_id, invoice_id')
      .eq('tenant_id', actor.tenantId)
      .eq('is_archived', false));
    const invKeyMap = new Map();
    for (const iv of existingInvs || []) {
      invKeyMap.set(`${String(iv.billable_id || '').trim().toLowerCase()}::${String(iv.invoice_id || '').trim().toLowerCase()}`, iv.id);
    }

    let created = 0;
    let updated = 0;
    let skipped = 0;
    const errors = [];
    const nowIso = new Date().toISOString();

    for (let i = 0; i < rows.length; i += 1) {
      const r = rows[i];
      const invoiceId = String(r.invoice_id || '').trim();
      const billableId = String(r.billable_id || '').trim();
      if (!invoiceId || !billableId) {
        skipped += 1;
        errors.push(`Row ${i + 1}: Missing Invoice ID or Billable ID.`);
        continue;
      }

      const bKey = billableId.toLowerCase();
      let acc = accByBillable.get(bKey);
      if (!acc) {
        const prov = String(r.provider_name || (invoiceId.toUpperCase().startsWith('MF') ? 'Airtel' : 'Corporate Telecom')).trim();
        const accName = String(r.account_name || `${prov} Business (${billableId})`).trim();
        const { data: newAcc, error: naErr } = await actor.db
          .from('compliance_billing_accounts')
          .insert({
            tenant_id: actor.tenantId,
            account_name: accName,
            provider_name: prov,
            billable_id: billableId,
            account_type: 'TELECOM_POSTPAID',
            branch_name: String(r.branch_name || 'Head Office').trim() || 'Head Office',
            linked_sim_provider: prov === 'Corporate Telecom' ? null : prov,
            created_by: actor.user.id,
            updated_by: actor.user.id,
            updated_at: nowIso,
          })
          .select('*')
          .single();
        if (naErr) {
          skipped += 1;
          errors.push(`Row ${i + 1}: ${naErr.message}`);
          continue;
        }
        acc = newAcc;
        accByBillable.set(bKey, acc);
      }

      const billAmount = Number(r.bill_amount || 0);
      if (![billAmount, Number(r.paid_amount || 0), Number(r.outstanding_amount || 0)].every(v => Number.isFinite(v) && v >= 0 && v <= billAmount)) {
        skipped++;
        errors.push(`Row ${i + 1}: Invalid payment or outstanding amount.`);
        continue;
      }
      const rawOut = r.outstanding_amount !== undefined && r.outstanding_amount !== '' && r.outstanding_amount !== null
        ? Math.max(0, Number(r.outstanding_amount || 0))
        : null;
      const rawStatus = String(r.status || '').trim().toUpperCase();
      const paidAmount = rawStatus === 'PAID' && (rawOut === null || rawOut === 0)
        ? billAmount
        : rawOut !== null
          ? Math.max(0, billAmount - rawOut)
          : Math.max(0, Number(r.paid_amount || 0));

      const fin = computeInvoiceFinancials({
        billAmount,
        paidAmount,
        dueDate: r.due_date || '',
        requestedStatus: rawStatus,
      });

      const payload = {
        tenant_id: actor.tenantId,
        account_id: acc.id,
        invoice_id: invoiceId,
        billable_id: billableId,
        status: fin.status,
        cycle_start_date: r.cycle_start_date || null,
        cycle_end_date: r.cycle_end_date || null,
        due_date: r.due_date || null,
        bill_amount: fin.bill_amount,
        paid_amount: fin.paid_amount,
        outstanding_amount: fin.outstanding_amount,
        payment_date: fin.status === 'PAID' ? (r.payment_date || r.due_date || getISTTodayISO()) : null,
        payment_mode: r.payment_mode || null,
        payment_ref: r.payment_ref || null,
        remarks: r.remarks || null,
        updated_by: actor.user.id,
        updated_at: nowIso,
      };

      const invKey = `${bKey}::${invoiceId.toLowerCase()}`;
      const existingId = invKeyMap.get(invKey);
      if (existingId) {
        const { error: uErr } = await actor.db
          .from('compliance_monthly_invoices')
          .update(payload)
          .eq('id', existingId)
          .eq('tenant_id', actor.tenantId);
        if (uErr) {
          skipped += 1;
          errors.push(`Row ${i + 1}: ${uErr.message}`);
        } else {
          updated += 1;
        }
      } else {
        const { data: inserted, error: iErr } = await actor.db
          .from('compliance_monthly_invoices')
          .insert({ ...payload, created_by: actor.user.id })
          .select('id')
          .single();
        if (iErr) {
          skipped += 1;
          errors.push(`Row ${i + 1}: ${iErr.message}`);
        } else {
          invKeyMap.set(invKey, inserted.id);
          created += 1;
        }
      }
    }

    await writeComplianceAudit(actor, {
      action: 'IMPORT_MONTHLY_BILLING_EXCEL',
      entityType: 'compliance_monthly_invoices',
      summary: `Imported ${created} created, ${updated} updated, ${skipped} skipped monthly bill row(s)`,
    });

    return { success: true, created, updated, skipped, errors };
  } catch (err) {
    return { success: false, error: err?.message || 'Bulk monthly billing import failed.' };
  }
}

/* ============================================================================
 * 15. SOFT-ARCHIVE, SNOOZE & FULL MAINTENANCE EDIT CONTROLS
 * ========================================================================== */

const ARCHIVE_ENTITY_META = {
  compliance_items: { table: 'compliance_items', subTabId: null, label: 'License / Contract' },
  company_assets: { table: 'company_assets', subTabId: 'assets_register', label: 'Company Asset' },
  compliance_billing_accounts: { table: 'compliance_billing_accounts', subTabId: 'monthly_billing', label: 'Billing Account' },
  compliance_monthly_invoices: { table: 'compliance_monthly_invoices', subTabId: 'monthly_billing', label: 'Monthly Bill' },
};

export async function archiveComplianceRecord({ entityType, recordId, reason = '', requestedTenantId = null } = {}) {
  try {
    const meta = ARCHIVE_ENTITY_META[entityType];
    if (!meta || !recordId || !UUID_RE.test(String(recordId))) {
      return { success: false, error: 'Invalid record identifier for archive.' };
    }
    const actor = await requireComplianceActor({ write: true, subTabId: meta.subTabId, requestedTenantId });
    const { data: existing, error: fErr } = await actor.db
      .from(meta.table)
      .select('*')
      .eq('id', recordId)
      .eq('tenant_id', actor.tenantId)
      .single();
    if (fErr || !existing) {
      return { success: false, error: `${meta.label} not found.` };
    }
    if (entityType === 'compliance_items') await assertItemAccess(actor, recordId);
    if (entityType === 'company_assets' && existing.status === 'ASSIGNED') {
      return { success: false, error: 'Assigned asset cannot be archived directly. Please Return or Retire it first.' };
    }

    const nowIso = new Date().toISOString();
    const { error: uErr } = await actor.db
      .from(meta.table)
      .update({ is_archived: true, updated_by: actor.user.id, updated_at: nowIso })
      .eq('id', recordId)
      .eq('tenant_id', actor.tenantId);
    if (uErr) throw uErr;

    if (entityType === 'compliance_billing_accounts') {
      await actor.db
        .from('compliance_monthly_invoices')
        .update({ is_archived: true, updated_by: actor.user.id, updated_at: nowIso })
        .eq('account_id', recordId)
        .eq('tenant_id', actor.tenantId);
    }

    const displayLabel = existing.title || existing.asset_tag || existing.account_name || existing.invoice_id || recordId;
    await writeComplianceAudit(actor, {
      action: 'ARCHIVE_RECORD',
      entityType: meta.table,
      entityId: recordId,
      summary: `Archived ${meta.label}: ${displayLabel}${reason ? ` (${reason})` : ''}`,
    });

    return { success: true };
  } catch (err) {
    return { success: false, error: err?.message || 'Could not archive record.' };
  }
}

export async function snoozeComplianceItem({ itemId, days = 7, requestedTenantId = null } = {}) {
  try {
    const actor = await requireComplianceActor({ write: true, requestedTenantId });
    if (!itemId || !UUID_RE.test(String(itemId))) {
      return { success: false, error: 'Invalid compliance item ID.' };
    }
    await assertItemAccess(actor, itemId);
    const safeDays = Math.min(90, Math.max(1, Number(days || 7)));
    const todayIso = getISTTodayISO();
    const snoozeMs = Date.parse(`${todayIso}T00:00:00+05:30`) + safeDays * 86400000;
    const snoozedUntil = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(snoozeMs));
    const nowIso = new Date().toISOString();

    const { data, error } = await actor.db
      .from('compliance_items')
      .update({
        snoozed_until: snoozedUntil,
        workflow_status: 'SNOOZED',
        updated_by: actor.user.id,
        updated_at: nowIso,
      })
      .eq('id', itemId)
      .eq('tenant_id', actor.tenantId)
      .select('id, title, snoozed_until')
      .single();
    if (error) throw error;

    await writeComplianceAudit(actor, {
      action: 'SNOOZE_COMPLIANCE_ITEM',
      entityType: 'compliance_items',
      entityId: itemId,
      summary: `Snoozed alerts for "${data.title}" until ${snoozedUntil} (${safeDays}d IST)`,
    });

    return { success: true, item: data };
  } catch (err) {
    return { success: false, error: err?.message || 'Could not snooze item.' };
  }
}

export async function updateAssetMaintenanceLog(payload = {}, requestedTenantId = null) {
  try {
    const actor = await requireComplianceActor({ write: true, subTabId: 'maintenance_logs', requestedTenantId });
    const logId = payload.id && UUID_RE.test(String(payload.id)) ? String(payload.id) : null;
    if (!logId) return { success: false, error: 'Invalid maintenance log ID.' };

    const { data: current, error: fErr } = await actor.db
      .from('asset_maintenance_logs')
      .select('*')
      .eq('id', logId)
      .eq('tenant_id', actor.tenantId)
      .single();
    if (fErr || !current) return { success: false, error: 'Maintenance log not found.' };

    const serviceType = ['PREVENTIVE', 'REPAIR', 'AMC_VISIT', 'WARRANTY_CLAIM', 'INSURANCE_RENEWAL', 'VEHICLE_SERVICE'].includes(payload.service_type)
      ? payload.service_type
      : current.service_type;
    const nextStatus = ['SCHEDULED', 'IN_PROGRESS', 'COMPLETED'].includes(payload.status) ? payload.status : current.status;

    const patch = {
      service_type: serviceType,
      service_date: payload.service_date || current.service_date,
      next_due_date: payload.next_due_date || null,
      vendor_name: String(payload.vendor_name || '').trim() || null,
      odometer_km: payload.odometer_km !== '' && payload.odometer_km !== null && payload.odometer_km !== undefined
        ? Number(payload.odometer_km)
        : null,
      cost_amount: Math.max(0, Number(payload.cost_amount || 0)),
      invoice_ref: String(payload.invoice_ref || '').trim() || null,
      invoice_doc_path: payload.invoice_doc_path || current.invoice_doc_path || null,
      status: nextStatus,
      description: String(payload.description || '').trim() || null,
    };

    const { data: updated, error: uErr } = await actor.db
      .from('asset_maintenance_logs')
      .update(patch)
      .eq('id', logId)
      .eq('tenant_id', actor.tenantId)
      .select('*')
      .single();
    if (uErr) throw uErr;

    await writeComplianceAudit(actor, {
      action: 'UPDATE_MAINTENANCE_LOG',
      entityType: 'asset_maintenance_logs',
      entityId: updated.id,
      summary: `Updated maintenance ${serviceType} (₹${patch.cost_amount}) [${nextStatus}]`,
    });

    return { success: true, log: updated };
  } catch (err) {
    return { success: false, error: err?.message || 'Could not update maintenance log.' };
  }
}

export async function getEmployeePendingRecoveryAssets({
  targetUserId = null,
  targetEmail = '',
  targetEmpCode = '',
  requestedTenantId = null,
} = {}) {
  try {
    const auth = await getOptionalAuthenticatedUser({ allowCustomer: false });
    if (!auth?.user?.id || auth.isCustomer) return { success: true, count: 0, totalValue: 0, assets: [] };
    const db = auth.adminClient;
    let tenantId = auth.tenantId;
    if (auth.isMaster && requestedTenantId && UUID_RE.test(String(requestedTenantId).trim())) {
      tenantId = String(requestedTenantId).trim();
    }
    const ids = {
      userId: targetUserId ? String(targetUserId).trim() : null,
      empCode: normCode(targetEmpCode),
      email: normEmail(targetEmail),
    };
    if (!ids.userId && !ids.empCode && !ids.email) {
      return { success: true, count: 0, totalValue: 0, assets: [] };
    }
    const { data, error } = await db
      .from('company_assets')
      .select('id, asset_tag, asset_name, asset_category, branch_name, current_value, purchase_cost, assigned_user_id, assigned_email, assigned_emp_code')
      .eq('tenant_id', tenantId)
      .eq('is_archived', false)
      .eq('status', 'ASSIGNED');
    if (error) return { success: true, count: 0, totalValue: 0, assets: [] };
    const matched = (data || []).filter((a) => isAssetAssignedToIds(a, ids));
    const totalValue = matched.reduce((sum, a) => sum + Number(a.current_value ?? a.purchase_cost ?? 0), 0);
    return {
      success: true,
      count: matched.length,
      totalValue,
      assets: matched.map((a) => ({
        id: a.id,
        asset_tag: a.asset_tag,
        asset_name: a.asset_name,
        asset_category: a.asset_category,
        value: Number(a.current_value ?? a.purchase_cost ?? 0),
      })),
    };
  } catch {
    return { success: true, count: 0, totalValue: 0, assets: [] };
  }
}
