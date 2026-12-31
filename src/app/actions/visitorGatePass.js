'use server';

import {
  getGuardAdminClient,
  getOptionalAuthenticatedUser,
  isAdminRole,
  isMasterAdminRole,
  resolveUserTenantId,
  UUID_RE,
  INACTIVE_STATUSES,
} from '@/lib/serverAuthGuard';
import {
  computeMaterialTotals,
  extractTokenFromScanInput,
  generateNextPassCode,
  getDaysOverdueRgp,
  getISTTodayISO,
  isEmployeePassOverdue,
  maskPhone,
  mergeVgpSettings,
  sanitizeIdLast4,
  cleanPrefix,
} from '@/lib/visitorGatePass';
import { createGatePassQrToken, verifyGatePassQrToken } from '@/lib/visitorGatePassToken';
import { getModulePermissions, getSubItemPermissions } from '@/utils/permissionUtils';
import { getUserBranchAccess, matchesCompanyToken } from '@/utils/branchAccess';

const STORAGE_BUCKET = 'visitor_gate_pass_docs';
const ALLOWED_IMAGE_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_PHOTO_BYTES = 3 * 1024 * 1024;

function isMissingVgpTable(err) {
  const msg = String(err?.message || err || '');
  return (
    err?.code === '42P01' ||
    /relation\s+"?public\.vgp_/i.test(msg) ||
    /Could not find the table\s+'public\.vgp_/i.test(msg)
  );
}

function cleanText(val, max = 200) {
  return String(val ?? '').trim().slice(0, max);
}

function cleanUpper(val, max = 40) {
  return String(val ?? '').trim().toUpperCase().slice(0, max);
}

function normEmail(val) {
  return String(val || '').trim().toLowerCase();
}

function toIsoOrNull(val) {
  if (!val) return null;
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString();
}

function toDateIsoOrNull(val) {
  const s = String(val || '').trim().slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null;
}

function actorDisplayName(actor) {
  return (
    cleanText(actor?.roleRow?.emp_name || actor?.roleRow?.full_name || actor?.user?.user_metadata?.full_name, 120) ||
    cleanText(actor?.user?.email, 120) ||
    'User'
  );
}

async function resolveVgpActor({ requestedTenantId = null, subTabId = null, action = 'view', allowSecurityDesk = false } = {}) {
  const auth = await getOptionalAuthenticatedUser({ allowCustomer: false });
  if (!auth?.user || auth.isCustomer) {
    return { error: 'Please sign in to access Visitor & Gate Pass.', status: 401 };
  }
  const roleRow = auth.roleRow || {};
  const userRole = String(roleRow.role || '').trim();
  const isMaster = isMasterAdminRole(auth.user, roleRow);
  const isAdmin = isAdminRole(auth.user, roleRow);
  const moduleAccess = { ...(roleRow.module_access || {}) };

  const parentPerms = getModulePermissions(moduleAccess, userRole, 'visitor_gate_pass');
  if (!isMaster && !isAdmin && !parentPerms.view) {
    return { error: 'You do not have permission to access Visitor & Gate Pass.', status: 403 };
  }

  let permitted = true;
  if (!isMaster && !isAdmin && subTabId) {
    const sub = getSubItemPermissions(moduleAccess, userRole, 'visitor_gate_pass', subTabId);
    const deskSub = allowSecurityDesk
      ? getSubItemPermissions(moduleAccess, userRole, 'visitor_gate_pass', 'security_desk')
      : null;
    if (action === 'view') {
      permitted = sub.view === true || Boolean(allowSecurityDesk && deskSub?.view === true);
    } else if (action === 'add') {
      permitted = sub.add === true || Boolean(allowSecurityDesk && deskSub?.add === true);
    } else if (action === 'edit') {
      permitted = sub.edit === true || Boolean(allowSecurityDesk && deskSub?.edit === true);
    } else if (action === 'delete') {
      permitted = sub.delete === true;
    } else if (action === 'approve') {
      permitted = parentPerms.is_manager === true || sub.edit === true;
    }
  } else if (!isMaster && !isAdmin && !subTabId && action !== 'view') {
    permitted = parentPerms[action] === true;
  }

  if (!permitted) {
    return { error: `Permission denied for this action (${subTabId || 'visitor_gate_pass'}:${action}).`, status: 403 };
  }

  let tenantId = resolveUserTenantId(roleRow, auth.user.email);
  if (isMaster && requestedTenantId && UUID_RE.test(String(requestedTenantId).trim())) {
    tenantId = String(requestedTenantId).trim();
  }

  const branchAccess = getUserBranchAccess(roleRow, userRole, auth.user.email);

  return {
    user: auth.user,
    roleRow,
    userRole,
    isMaster,
    isAdmin,
    moduleAccess,
    parentPerms,
    tenantId,
    branchAccess,
    name: actorDisplayName(auth),
    email: normEmail(auth.user.email || roleRow.email),
    db: auth.adminClient || getGuardAdminClient(),
  };
}

function isBranchAllowed(actor, branchName) {
  if (!actor || actor.isMaster || actor.isAdmin) return true;
  const ba = actor.branchAccess;
  if (!ba || ba.isAll) return true;
  const tokens = ba.allowedBranches || ba.branches || [];
  if (!Array.isArray(tokens) || tokens.length === 0) return true;
  return tokens.some((tok) => matchesCompanyToken(branchName, tok));
}

async function writeAudit(db, actor, { action, entityType, entityId = null, passCode = null, summary = '' }) {
  try {
    await db.from('vgp_audit_logs').insert({
      tenant_id: actor.tenantId,
      actor_user_id: actor.user?.id || null,
      actor_email: actor.email || null,
      actor_name: actor.name,
      actor_role: actor.userRole || 'user',
      action: cleanUpper(action, 40),
      entity_type: cleanUpper(entityType, 30),
      entity_id: entityId || null,
      pass_code: passCode ? cleanUpper(passCode, 48) : null,
      summary: cleanText(summary, 500),
    });
  } catch {
    // Audit logging should never crash core operation
  }
}

async function writeMovement(db, actor, { branchName, gateName, entityKind, entityId, passCode, direction, eventType, subjectName, partyOrCompany = '', vehicleNo = '', personOrQtyLabel = '', remarks = '' }) {
  const { error } = await db.from('vgp_movement_logs').insert({
    tenant_id: actor.tenantId,
    branch_name: cleanText(branchName || 'Head Office', 120),
    gate_name: cleanText(gateName || 'Main Gate', 80),
    entity_kind: entityKind,
    entity_id: entityId,
    pass_code: cleanUpper(passCode, 48),
    direction,
    event_type: eventType,
    subject_name: cleanText(subjectName, 160),
    party_or_company: cleanText(partyOrCompany, 160) || null,
    vehicle_no: cleanUpper(vehicleNo, 30) || null,
    person_or_qty_label: cleanText(personOrQtyLabel, 80) || null,
    remarks: cleanText(remarks, 400) || null,
    actor_user_id: actor.user?.id || null,
    actor_name: actor.name,
  });
  if (error) {
    console.warn('[VGP] Movement log insert warning:', error.message);
  }
}

async function loadSettings(db, tenantId) {
  const { data, error } = await db
    .from('vgp_settings')
    .select('*')
    .eq('tenant_id', tenantId)
    .maybeSingle();
  if (error) {
    if (isMissingVgpTable(error)) return { missing: true, settings: mergeVgpSettings(null) };
    throw error;
  }
  return { missing: false, settings: mergeVgpSettings(data) };
}

async function uploadVisitorPhotoDataUrl(db, tenantId, passCode, dataUrl) {
  const raw = String(dataUrl || '').trim();
  if (!raw) return null;
  const match = raw.match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=\s]+)$/i);
  if (!match) return null;
  const mime = match[1].toLowerCase();
  if (!ALLOWED_IMAGE_MIMES.has(mime)) return null;
  const buf = Buffer.from(match[2].replace(/\s+/g, ''), 'base64');
  if (buf.length === 0 || buf.length > MAX_PHOTO_BYTES) return null;
  const ext = mime === 'image/png' ? 'png' : mime === 'image/webp' ? 'webp' : 'jpg';
  const safeCode = cleanUpper(passCode, 40).replace(/[^A-Z0-9_-]/g, '_');
  const filePath = `${tenantId}/visitors/${safeCode}_${Date.now()}.${ext}`;
  const { error } = await db.storage.from(STORAGE_BUCKET).upload(filePath, buf, {
    contentType: mime,
    upsert: false,
  });
  if (error) {
    console.warn('[VGP] Photo upload skipped:', error.message);
    return null;
  }
  return filePath;
}

async function signPhotoUrl(db, photoPath) {
  if (!photoPath) return '';
  try {
    const { data, error } = await db.storage.from(STORAGE_BUCKET).createSignedUrl(photoPath, 3600);
    if (error || !data?.signedUrl) return '';
    return data.signedUrl;
  } catch {
    return '';
  }
}

function attachTokenSafe(tenantId, kind, row, ttlHours = 72) {
  if (!row?.id || !row?.pass_code) return '';
  try {
    return createGatePassQrToken({
      tenantId,
      kind,
      passId: row.id,
      passCode: row.pass_code,
      ttlHours,
      jti: row.qr_token_jti || '',
    }).token;
  } catch {
    return '';
  }
}

async function fetchTenantEmployees(db, tenantId) {
  const PAGE_SIZE = 1000;
  const rows = [];
  for (let from = 0; from < 10000; from += PAGE_SIZE) {
    const { data, error } = await db
      .from('user_roles')
      .select('user_id, emp_id, emp_code, emp_name, email, emp_official_mail_id, department, branch_name, company, role, emp_status, is_approved, tenant_id, module_access')
      .order('user_id', { ascending: true })
      .range(from, from + PAGE_SIZE - 1);
    if (error) {
      console.error('[VGP] Failed to fetch user_roles directory:', error.message);
      return { employees: [], error };
    }
    const batch = Array.isArray(data) ? data : [];
    rows.push(...batch);
    if (batch.length < PAGE_SIZE) break;
  }

  const employees = rows
    .filter((u) => {
      if (String(u.role || '').trim().toLowerCase() === 'customer') return false;
      const email = normEmail(u.email || u.emp_official_mail_id);
      if (resolveUserTenantId(u, email) !== tenantId) return false;
      const st = String(u.emp_status || u.module_access?.emp_status || 'active').trim().toLowerCase();
      return !INACTIVE_STATUSES.has(st) && u.is_approved !== false;
    })
    .map((u) => {
      const branchLabel = cleanText(u.branch_name || u.company || 'Head Office', 120);
      return {
        user_id: u.user_id,
        emp_code: cleanText(u.emp_id || u.emp_code, 40),
        emp_name: cleanText(u.emp_name || u.email || u.emp_official_mail_id, 120),
        email: normEmail(u.email || u.emp_official_mail_id),
        department: cleanText(u.department, 80),
        branch_name: branchLabel,
        branch: branchLabel,
      };
    })
    .sort((a, b) => a.emp_name.localeCompare(b.emp_name));

  return { employees, error: null };
}

export async function getVisitorGatePassWorkspace({ requestedTenantId = null, branch = 'All' } = {}) {
  try {
    const actor = await resolveVgpActor({ requestedTenantId, action: 'view' });
    if (actor.error) return { success: false, error: actor.error };

    const { db, tenantId, isMaster, isAdmin, userRole, moduleAccess } = actor;
    const { missing, settings } = await loadSettings(db, tenantId);
    if (missing) {
      return {
        success: false,
        schemaPending: true,
        error: 'Database schema migration pending: please run migrations/92_visitor_gate_pass.sql in Supabase SQL Editor.',
      };
    }

    const tabIds = ['dashboard', 'security_desk', 'visitor_passes', 'employee_passes', 'material_passes', 'rgp_tracker', 'movement_logs', 'audit_export', 'setup'];
    const subTabs = {};
    for (const id of tabIds) {
      subTabs[id] = isMaster || isAdmin
        ? { view: true, add: true, edit: true, delete: true }
        : getSubItemPermissions(moduleAccess, userRole, 'visitor_gate_pass', id);
    }

    const canSeeVisitor = subTabs.dashboard.view || subTabs.security_desk.view || subTabs.visitor_passes.view;
    const canSeeEmployee = subTabs.dashboard.view || subTabs.security_desk.view || subTabs.employee_passes.view;
    const canSeeMaterial = subTabs.dashboard.view || subTabs.security_desk.view || subTabs.material_passes.view || subTabs.rgp_tracker.view;
    const canSeeMovement = subTabs.dashboard.view || subTabs.movement_logs.view;
    const canSeeAudit = subTabs.audit_export.view;

    const filterBranch = (rows) => (rows || []).filter((r) => {
      if (!isBranchAllowed(actor, r.branch_name)) return false;
      if (branch && branch !== 'All' && !matchesCompanyToken(r.branch_name, branch)) return false;
      return true;
    });

    const [visRes, empRes, matRes, itemRes, retRes, movRes, audRes, userRes] = await Promise.all([
      canSeeVisitor
        ? db.from('vgp_visitor_passes').select('*').eq('tenant_id', tenantId).eq('is_archived', false).order('created_at', { ascending: false }).limit(500)
        : Promise.resolve({ data: [], error: null }),
      canSeeEmployee
        ? db.from('vgp_employee_passes').select('*').eq('tenant_id', tenantId).eq('is_archived', false).order('created_at', { ascending: false }).limit(500)
        : Promise.resolve({ data: [], error: null }),
      canSeeMaterial
        ? db.from('vgp_material_passes').select('*').eq('tenant_id', tenantId).eq('is_archived', false).order('created_at', { ascending: false }).limit(500)
        : Promise.resolve({ data: [], error: null }),
      canSeeMaterial
        ? db.from('vgp_material_items').select('*').eq('tenant_id', tenantId).order('line_no', { ascending: true }).limit(2500)
        : Promise.resolve({ data: [], error: null }),
      canSeeMaterial
        ? db.from('vgp_material_returns').select('*').eq('tenant_id', tenantId).order('received_at', { ascending: false }).limit(1000)
        : Promise.resolve({ data: [], error: null }),
      canSeeMovement
        ? db.from('vgp_movement_logs').select('*').eq('tenant_id', tenantId).order('occurred_at', { ascending: false }).limit(600)
        : Promise.resolve({ data: [], error: null }),
      canSeeAudit
        ? db.from('vgp_audit_logs').select('*').eq('tenant_id', tenantId).order('created_at', { ascending: false }).limit(500)
        : Promise.resolve({ data: [], error: null }),
      fetchTenantEmployees(db, tenantId),
    ]);

    const firstErr = [visRes.error, empRes.error, matRes.error, itemRes.error, retRes.error, movRes.error, audRes.error].find(Boolean);
    if (firstErr) {
      if (isMissingVgpTable(firstErr)) {
        return { success: false, schemaPending: true, error: 'Database schema migration pending: run migrations/92_visitor_gate_pass.sql.' };
      }
      throw firstErr;
    }

    if (userRes?.error) {
      throw userRes.error;
    }

    const itemsByPass = new Map();
    for (const it of itemRes.data || []) {
      const arr = itemsByPass.get(it.material_pass_id) || [];
      arr.push(it);
      itemsByPass.set(it.material_pass_id, arr);
    }
    const returnsByPass = new Map();
    for (const rt of retRes.data || []) {
      const arr = returnsByPass.get(rt.material_pass_id) || [];
      arr.push(rt);
      returnsByPass.set(rt.material_pass_id, arr);
    }

    const visitorPasses = filterBranch(visRes.data).map((row) => ({
      ...row,
      qr_token: attachTokenSafe(tenantId, 'VISITOR', row, Math.max(24, Number(settings.pass_validity_hours) || 12)),
    }));
    const employeePasses = filterBranch(empRes.data).map((row) => ({
      ...row,
      is_overdue: isEmployeePassOverdue(row),
      qr_token: attachTokenSafe(tenantId, 'EMPLOYEE', row, 48),
    }));
    const materialPasses = filterBranch(matRes.data).map((row) => ({
      ...row,
      items: itemsByPass.get(row.id) || [],
      returns: returnsByPass.get(row.id) || [],
      days_overdue: getDaysOverdueRgp(row),
      qr_token: attachTokenSafe(tenantId, row.pass_type, row, 24 * 60),
    }));

    const employees = userRes?.employees || [];

    return {
      success: true,
      tenantId,
      serverSyncedAt: new Date().toISOString(),
      actor: {
        userId: actor.user.id,
        email: actor.email,
        name: actor.name,
        role: actor.userRole,
        isAdmin: isMaster || isAdmin,
        isManager: isMaster || isAdmin || actor.parentPerms.is_manager === true,
      },
      perms: {
        view: true,
        add: isMaster || isAdmin || actor.parentPerms.add === true,
        edit: isMaster || isAdmin || actor.parentPerms.edit === true,
        delete: isMaster || isAdmin || actor.parentPerms.delete === true,
        isManager: isMaster || isAdmin || actor.parentPerms.is_manager === true,
        subTabs,
      },
      settings,
      visitorPasses,
      employeePasses,
      materialPasses,
      movementLogs: filterBranch(movRes.data),
      auditLogs: audRes.data || [],
      employees,
    };
  } catch (err) {
    if (isMissingVgpTable(err)) {
      return { success: false, schemaPending: true, error: 'Database schema migration pending: run migrations/92_visitor_gate_pass.sql.' };
    }
    return { success: false, error: err?.message || 'Failed to load Visitor & Gate Pass workspace.' };
  }
}

export async function saveVgpSettings({ requestedTenantId = null, settings = {} } = {}) {
  try {
    const actor = await resolveVgpActor({ requestedTenantId, subTabId: 'setup', action: 'edit' });
    if (actor.error) return { success: false, error: actor.error };

    const gatesRaw = Array.isArray(settings.gates_json) ? settings.gates_json : [];
    const gates = gatesRaw
      .map((g) => ({
        name: cleanText(g?.name, 80),
        branch_name: cleanText(g?.branch_name || 'Head Office', 100),
        type: ['ALL', 'VISITOR', 'MATERIAL', 'EMPLOYEE'].includes(String(g?.type || '').toUpperCase())
          ? String(g.type).toUpperCase()
          : 'ALL',
      }))
      .filter((g) => g.name);

    const cleanList = (arr, fallback) => {
      const list = (Array.isArray(arr) ? arr : [])
        .map((v) => cleanText(v, 80))
        .filter(Boolean);
      return list.length > 0 ? Array.from(new Set(list)).slice(0, 40) : fallback;
    };

    const payload = {
      tenant_id: actor.tenantId,
      gates_json: gates.length > 0 ? gates : [{ name: 'Main Gate', branch_name: 'Head Office', type: 'ALL' }],
      visitor_prefix: cleanPrefix(settings.visitor_prefix, 'VP'),
      employee_prefix: cleanPrefix(settings.employee_prefix, 'EP'),
      rgp_prefix: cleanPrefix(settings.rgp_prefix, 'RGP'),
      nrgp_prefix: cleanPrefix(settings.nrgp_prefix, 'NRGP'),
      require_visitor_approval: Boolean(settings.require_visitor_approval),
      require_employee_approval: Boolean(settings.require_employee_approval),
      require_rgp_approval: Boolean(settings.require_rgp_approval),
      require_nrgp_approval: Boolean(settings.require_nrgp_approval),
      pass_validity_hours: Math.max(1, Math.min(168, Math.round(Number(settings.pass_validity_hours) || 12))),
      default_rgp_due_days: Math.max(1, Math.min(365, Math.round(Number(settings.default_rgp_due_days) || 7))),
      id_proof_types_json: cleanList(settings.id_proof_types_json, ['Aadhaar Card', 'Driving License', 'PAN Card']),
      purposes_json: cleanList(settings.purposes_json, ['Business Meeting', 'Official Work']),
      vehicle_types_json: cleanList(settings.vehicle_types_json, ['Walk-In', 'Two Wheeler', 'Car / SUV']),
      print_footer_note: cleanText(settings.print_footer_note, 300),
      updated_by: actor.user.id,
      updated_at: new Date().toISOString(),
    };

    const { data, error } = await actor.db
      .from('vgp_settings')
      .upsert(payload, { onConflict: 'tenant_id' })
      .select('*')
      .single();
    if (error) throw error;

    await writeAudit(actor.db, actor, {
      action: 'UPDATE_SETTINGS',
      entityType: 'SETTINGS',
      entityId: data.id,
      summary: `Updated gate setup (${payload.gates_json.length} gates, prefixes ${payload.visitor_prefix}/${payload.employee_prefix}/${payload.rgp_prefix}/${payload.nrgp_prefix}).`,
    });

    return { success: true, settings: mergeVgpSettings(data) };
  } catch (err) {
    return { success: false, error: err?.message || 'Failed to save gate settings.' };
  }
}

export async function getVisitorPhotoSignedUrl({ requestedTenantId = null, photoPath = '' } = {}) {
  try {
    const actor = await resolveVgpActor({ requestedTenantId, action: 'view' });
    if (actor.error) return { success: false, error: actor.error };
    const cleanPath = String(photoPath || '').trim();
    if (!cleanPath || !cleanPath.startsWith(`${actor.tenantId}/`)) {
      return { success: false, error: 'Invalid photo path.' };
    }
    const url = await signPhotoUrl(actor.db, cleanPath);
    return { success: Boolean(url), url };
  } catch (err) {
    return { success: false, error: err?.message || 'Could not load photo.' };
  }
}

// ============================================================================
// VISITOR PASSES
// ============================================================================
export async function createOrUpdateVisitorPass({ requestedTenantId = null, payload = {} } = {}) {
  try {
    const isEdit = Boolean(payload?.id);
    const actor = await resolveVgpActor({
      requestedTenantId,
      subTabId: 'visitor_passes',
      action: isEdit ? 'edit' : 'add',
      allowSecurityDesk: !isEdit,
    });
    if (actor.error) return { success: false, error: actor.error };

    const visitorName = cleanText(payload.visitor_name, 140);
    const purpose = cleanText(payload.purpose, 200);
    if (!visitorName) return { success: false, error: 'Visitor name is required.' };
    if (!purpose) return { success: false, error: 'Visit purpose is required.' };

    const branchName = cleanText(payload.branch_name || 'Head Office', 100);
    if (!isBranchAllowed(actor, branchName)) return { success: false, error: 'Branch access denied.' };

    const { settings } = await loadSettings(actor.db, actor.tenantId);
    const validHours = Math.max(1, Math.min(168, Number(settings.pass_validity_hours) || 12));
    const isPreReg = Boolean(payload.is_pre_registered);
    const arrivalIso = toIsoOrNull(payload.expected_arrival) || new Date().toISOString();
    const validUntilIso = toIsoOrNull(payload.valid_until) || new Date(new Date(arrivalIso).getTime() + validHours * 3600 * 1000).toISOString();
    const idLast4 = sanitizeIdLast4(payload.id_proof_last4);
    const autoCheckIn = !isEdit && Boolean(payload.check_in_immediately);

    if (isEdit) {
      const { data: existing, error: exErr } = await actor.db
        .from('vgp_visitor_passes')
        .select('*')
        .eq('tenant_id', actor.tenantId)
        .eq('id', payload.id)
        .maybeSingle();
      if (exErr) throw exErr;
      if (!existing) return { success: false, error: 'Visitor pass not found.' };
      if (!isBranchAllowed(actor, existing.branch_name)) return { success: false, error: 'Branch access denied.' };
      if (['CHECKED_OUT', 'CANCELLED'].includes(existing.status)) {
        return { success: false, error: 'Completed or cancelled passes cannot be edited.' };
      }

      let photoPath = existing.photo_path;
      if (payload.photo_data_url) {
        const uploaded = await uploadVisitorPhotoDataUrl(actor.db, actor.tenantId, existing.pass_code, payload.photo_data_url);
        if (uploaded) photoPath = uploaded;
      }

      const patch = {
        branch_name: branchName,
        gate_name: cleanText(payload.gate_name || existing.gate_name || 'Main Gate', 80),
        visitor_type: cleanUpper(payload.visitor_type || existing.visitor_type || 'GUEST', 24),
        visitor_name: visitorName,
        company_name: cleanText(payload.company_name, 140) || null,
        phone: cleanText(payload.phone, 24) || null,
        email: normEmail(payload.email) || null,
        id_proof_type: cleanText(payload.id_proof_type, 60) || null,
        id_proof_last4: idLast4 || existing.id_proof_last4 || null,
        vehicle_type: cleanText(payload.vehicle_type, 60) || null,
        vehicle_no: cleanUpper(payload.vehicle_no, 30) || null,
        person_count: Math.max(1, Math.min(100, Math.round(Number(payload.person_count) || 1))),
        host_user_id: UUID_RE.test(String(payload.host_user_id || '')) ? payload.host_user_id : null,
        host_name: cleanText(payload.host_name, 120) || null,
        host_email: normEmail(payload.host_email) || null,
        host_department: cleanText(payload.host_department, 80) || null,
        purpose,
        badge_no: cleanUpper(payload.badge_no, 30) || null,
        belongings_note: cleanText(payload.belongings_note, 300) || null,
        photo_path: photoPath,
        expected_arrival: arrivalIso,
        valid_until: validUntilIso,
        notes: cleanText(payload.notes, 500) || null,
        updated_by: actor.user.id,
        updated_at: new Date().toISOString(),
      };

      const { data: updated, error: upErr } = await actor.db
        .from('vgp_visitor_passes')
        .update(patch)
        .eq('tenant_id', actor.tenantId)
        .eq('id', existing.id)
        .select('*')
        .single();
      if (upErr) throw upErr;

      await writeAudit(actor.db, actor, {
        action: 'UPDATE_VISITOR_PASS',
        entityType: 'VISITOR',
        entityId: updated.id,
        passCode: updated.pass_code,
        summary: `Updated visitor pass for ${updated.visitor_name}.`,
      });

      return {
        success: true,
        pass: { ...updated, qr_token: attachTokenSafe(actor.tenantId, 'VISITOR', updated, validHours) },
      };
    }

    // Create new visitor pass
    const { data: existingCodes } = await actor.db
      .from('vgp_visitor_passes')
      .select('pass_code')
      .eq('tenant_id', actor.tenantId)
      .order('created_at', { ascending: false })
      .limit(500);
    const passCode = generateNextPassCode({
      branchName,
      prefix: settings.visitor_prefix || 'VP',
      existingCodes: (existingCodes || []).map((r) => r.pass_code),
    });

    const photoPath = payload.photo_data_url
      ? await uploadVisitorPhotoDataUrl(actor.db, actor.tenantId, passCode, payload.photo_data_url)
      : null;

    const approvalRequired = settings.require_visitor_approval !== false;
    const isAutoApproved = !approvalRequired || actor.isAdmin || actor.isMaster || actor.parentPerms.is_manager === true;
    const initialApprovalStatus = approvalRequired ? (isAutoApproved ? 'APPROVED' : 'PENDING') : 'NOT_REQUIRED';
    const initialStatus = autoCheckIn && isAutoApproved
      ? 'CHECKED_IN'
      : isPreReg
        ? (approvalRequired && !isAutoApproved ? 'PENDING_APPROVAL' : 'PRE_REGISTERED')
        : (isAutoApproved ? 'APPROVED' : 'PENDING_APPROVAL');

    const nowIso = new Date().toISOString();
    const { data: inserted, error: insErr } = await actor.db
      .from('vgp_visitor_passes')
      .insert({
        tenant_id: actor.tenantId,
        pass_code: passCode,
        branch_name: branchName,
        gate_name: cleanText(payload.gate_name || 'Main Gate', 80),
        visitor_type: cleanUpper(payload.visitor_type || 'GUEST', 24),
        visitor_name: visitorName,
        company_name: cleanText(payload.company_name, 140) || null,
        phone: cleanText(payload.phone, 24) || null,
        email: normEmail(payload.email) || null,
        id_proof_type: cleanText(payload.id_proof_type, 60) || null,
        id_proof_last4: idLast4 || null,
        vehicle_type: cleanText(payload.vehicle_type, 60) || null,
        vehicle_no: cleanUpper(payload.vehicle_no, 30) || null,
        person_count: Math.max(1, Math.min(100, Math.round(Number(payload.person_count) || 1))),
        host_user_id: UUID_RE.test(String(payload.host_user_id || '')) ? payload.host_user_id : null,
        host_name: cleanText(payload.host_name, 120) || null,
        host_email: normEmail(payload.host_email) || null,
        host_department: cleanText(payload.host_department, 80) || null,
        purpose,
        badge_no: cleanUpper(payload.badge_no, 30) || null,
        belongings_note: cleanText(payload.belongings_note, 300) || null,
        photo_path: photoPath,
        expected_arrival: arrivalIso,
        valid_until: validUntilIso,
        is_pre_registered: isPreReg,
        approval_required: approvalRequired,
        approval_status: initialApprovalStatus,
        approved_by: isAutoApproved ? actor.user.id : null,
        approved_by_name: isAutoApproved ? actor.name : null,
        approved_at: isAutoApproved ? nowIso : null,
        status: initialStatus,
        check_in_at: initialStatus === 'CHECKED_IN' ? nowIso : null,
        check_in_by_name: initialStatus === 'CHECKED_IN' ? actor.name : null,
        check_in_gate: initialStatus === 'CHECKED_IN' ? cleanText(payload.gate_name || 'Main Gate', 80) : null,
        notes: cleanText(payload.notes, 500) || null,
        created_by: actor.user.id,
        created_by_name: actor.name,
        updated_by: actor.user.id,
      })
      .select('*')
      .single();
    if (insErr) throw insErr;

    if (initialStatus === 'CHECKED_IN') {
      await writeMovement(actor.db, actor, {
        branchName,
        gateName: inserted.gate_name,
        entityKind: 'VISITOR',
        entityId: inserted.id,
        passCode: inserted.pass_code,
        direction: 'IN',
        eventType: 'CHECK_IN',
        subjectName: inserted.visitor_name,
        partyOrCompany: inserted.company_name || '',
        vehicleNo: inserted.vehicle_no || '',
        personOrQtyLabel: `${inserted.person_count} person(s)`,
        remarks: 'Walk-in check-in',
      });
    }

    await writeAudit(actor.db, actor, {
      action: initialStatus === 'CHECKED_IN' ? 'CREATE_AND_CHECK_IN_VISITOR' : 'CREATE_VISITOR_PASS',
      entityType: 'VISITOR',
      entityId: inserted.id,
      passCode: inserted.pass_code,
      summary: `Created visitor pass ${inserted.pass_code} for ${inserted.visitor_name} (${inserted.status}).`,
    });

    return {
      success: true,
      pass: { ...inserted, qr_token: attachTokenSafe(actor.tenantId, 'VISITOR', inserted, validHours) },
    };
  } catch (err) {
    return { success: false, error: err?.message || 'Failed to save visitor pass.' };
  }
}

export async function transitionVisitorPass({ requestedTenantId = null, id, action, gateName = '', badgeNo = '', remarks = '' } = {}) {
  try {
    const cleanAction = cleanUpper(action, 30);
    const isApproval = ['APPROVE', 'REJECT'].includes(cleanAction);
    const actor = await resolveVgpActor({
      requestedTenantId,
      subTabId: 'visitor_passes',
      action: isApproval ? 'approve' : 'edit',
      allowSecurityDesk: ['CHECK_IN', 'CHECK_OUT'].includes(cleanAction),
    });
    if (actor.error) return { success: false, error: actor.error };

    const { data: row, error: fetchErr } = await actor.db
      .from('vgp_visitor_passes')
      .select('*')
      .eq('tenant_id', actor.tenantId)
      .eq('id', id)
      .maybeSingle();
    if (fetchErr) throw fetchErr;
    if (!row) return { success: false, error: 'Visitor pass not found.' };
    if (!isBranchAllowed(actor, row.branch_name)) return { success: false, error: 'Branch access denied.' };

    const nowIso = new Date().toISOString();
    const resolvedGate = cleanText(gateName || row.gate_name || 'Main Gate', 80);
    let patch = { updated_by: actor.user.id, updated_at: nowIso };
    let movement = null;

    if (cleanAction === 'APPROVE') {
      if (!['PENDING_APPROVAL', 'PRE_REGISTERED', 'REJECTED'].includes(row.status)) {
        return { success: false, error: `Cannot approve pass in ${row.status} status.` };
      }
      patch = {
        ...patch,
        approval_status: 'APPROVED',
        approved_by: actor.user.id,
        approved_by_name: actor.name,
        approved_at: nowIso,
        rejection_reason: null,
        status: 'APPROVED',
      };
    } else if (cleanAction === 'REJECT') {
      if (!['PENDING_APPROVAL', 'PRE_REGISTERED', 'APPROVED'].includes(row.status)) {
        return { success: false, error: `Cannot reject pass in ${row.status} status.` };
      }
      patch = {
        ...patch,
        approval_status: 'REJECTED',
        approved_by: actor.user.id,
        approved_by_name: actor.name,
        approved_at: nowIso,
        rejection_reason: cleanText(remarks || 'Rejected by host/admin', 300),
        status: 'REJECTED',
      };
    } else if (cleanAction === 'CHECK_IN') {
      const allowed = row.status === 'APPROVED' || (row.status === 'PRE_REGISTERED' && !row.approval_required);
      if (!allowed) return { success: false, error: `Visitor must be Approved before Check-In (current: ${row.status}).` };
      patch = {
        ...patch,
        status: 'CHECKED_IN',
        check_in_at: nowIso,
        check_in_by_name: actor.name,
        check_in_gate: resolvedGate,
        badge_no: cleanUpper(badgeNo || row.badge_no, 30) || null,
      };
      movement = {
        branchName: row.branch_name,
        gateName: resolvedGate,
        entityKind: 'VISITOR',
        entityId: row.id,
        passCode: row.pass_code,
        direction: 'IN',
        eventType: 'CHECK_IN',
        subjectName: row.visitor_name,
        partyOrCompany: row.company_name || '',
        vehicleNo: row.vehicle_no || '',
        personOrQtyLabel: `${row.person_count || 1} person(s)`,
        remarks,
      };
    } else if (cleanAction === 'CHECK_OUT') {
      if (row.status !== 'CHECKED_IN') {
        return { success: false, error: `Visitor is not currently inside (current: ${row.status}).` };
      }
      patch = {
        ...patch,
        status: 'CHECKED_OUT',
        check_out_at: nowIso,
        check_out_by_name: actor.name,
        check_out_gate: resolvedGate,
      };
      movement = {
        branchName: row.branch_name,
        gateName: resolvedGate,
        entityKind: 'VISITOR',
        entityId: row.id,
        passCode: row.pass_code,
        direction: 'OUT',
        eventType: 'CHECK_OUT',
        subjectName: row.visitor_name,
        partyOrCompany: row.company_name || '',
        vehicleNo: row.vehicle_no || '',
        personOrQtyLabel: `${row.person_count || 1} person(s)`,
        remarks,
      };
    } else if (cleanAction === 'CANCEL') {
      if (['CHECKED_IN', 'CHECKED_OUT'].includes(row.status)) {
        return { success: false, error: 'Cannot cancel a pass that has already checked in/out.' };
      }
      patch = { ...patch, status: 'CANCELLED', rejection_reason: cleanText(remarks, 300) || row.rejection_reason };
    } else {
      return { success: false, error: 'Unsupported action.' };
    }

    const { data: updated, error: upErr } = await actor.db
      .from('vgp_visitor_passes')
      .update(patch)
      .eq('tenant_id', actor.tenantId)
      .eq('id', row.id)
      .select('*')
      .single();
    if (upErr) throw upErr;

    if (movement) await writeMovement(actor.db, actor, movement);
    await writeAudit(actor.db, actor, {
      action: `VISITOR_${cleanAction}`,
      entityType: 'VISITOR',
      entityId: updated.id,
      passCode: updated.pass_code,
      summary: `${cleanAction} visitor pass ${updated.pass_code} (${updated.visitor_name})${remarks ? ` — ${cleanText(remarks, 120)}` : ''}.`,
    });

    return {
      success: true,
      pass: { ...updated, qr_token: attachTokenSafe(actor.tenantId, 'VISITOR', updated, 24) },
    };
  } catch (err) {
    return { success: false, error: err?.message || 'Failed to update visitor pass.' };
  }
}

// ============================================================================
// EMPLOYEE GATE PASSES (IN / OUT)
// ============================================================================
export async function createOrUpdateEmployeePass({ requestedTenantId = null, payload = {} } = {}) {
  try {
    const isEdit = Boolean(payload?.id);
    const actor = await resolveVgpActor({
      requestedTenantId,
      subTabId: 'employee_passes',
      action: isEdit ? 'edit' : 'add',
    });
    if (actor.error) return { success: false, error: actor.error };

    const empName = cleanText(payload.emp_name, 140);
    const reason = cleanText(payload.reason, 250);
    if (!empName) return { success: false, error: 'Employee name is required.' };
    if (!reason) return { success: false, error: 'Reason for gate pass is required.' };

    const branchName = cleanText(payload.branch_name || 'Head Office', 100);
    if (!isBranchAllowed(actor, branchName)) return { success: false, error: 'Branch access denied.' };

    const passType = ['OFFICIAL', 'PERSONAL', 'LUNCH_BREAK', 'MEDICAL', 'EARLY_EXIT', 'OTHER'].includes(cleanUpper(payload.pass_type, 24))
      ? cleanUpper(payload.pass_type, 24)
      : 'OFFICIAL';
    const willReturn = passType === 'EARLY_EXIT' ? false : payload.will_return !== false;
    const expectedOut = toIsoOrNull(payload.expected_out_at) || new Date().toISOString();
    const expectedReturn = willReturn ? toIsoOrNull(payload.expected_return_at) : null;
    if (willReturn && !expectedReturn) {
      return { success: false, error: 'Expected return time is required when employee will return.' };
    }

    const { settings } = await loadSettings(actor.db, actor.tenantId);

    if (isEdit) {
      const { data: existing, error: exErr } = await actor.db
        .from('vgp_employee_passes')
        .select('*')
        .eq('tenant_id', actor.tenantId)
        .eq('id', payload.id)
        .maybeSingle();
      if (exErr) throw exErr;
      if (!existing) return { success: false, error: 'Employee gate pass not found.' };
      if (['OUT', 'RETURNED', 'CLOSED_EARLY_EXIT', 'CANCELLED'].includes(existing.status)) {
        return { success: false, error: 'Cannot edit a pass after gate exit.' };
      }

      const { data: updated, error: upErr } = await actor.db
        .from('vgp_employee_passes')
        .update({
          branch_name: branchName,
          gate_name: cleanText(payload.gate_name || existing.gate_name || 'Main Gate', 80),
          emp_user_id: UUID_RE.test(String(payload.emp_user_id || '')) ? payload.emp_user_id : null,
          emp_code: cleanUpper(payload.emp_code, 40) || null,
          emp_name: empName,
          emp_email: normEmail(payload.emp_email) || null,
          department: cleanText(payload.department, 80) || null,
          phone: cleanText(payload.phone, 24) || null,
          pass_type: passType,
          will_return: willReturn,
          destination: cleanText(payload.destination, 160) || null,
          reason,
          vehicle_no: cleanUpper(payload.vehicle_no, 30) || null,
          items_carried_note: cleanText(payload.items_carried_note, 300) || null,
          expected_out_at: expectedOut,
          expected_return_at: expectedReturn,
          approver_user_id: UUID_RE.test(String(payload.approver_user_id || '')) ? payload.approver_user_id : null,
          approver_name: cleanText(payload.approver_name, 120) || null,
          notes: cleanText(payload.notes, 400) || null,
          updated_by: actor.user.id,
          updated_at: new Date().toISOString(),
        })
        .eq('tenant_id', actor.tenantId)
        .eq('id', existing.id)
        .select('*')
        .single();
      if (upErr) throw upErr;

      await writeAudit(actor.db, actor, {
        action: 'UPDATE_EMPLOYEE_PASS',
        entityType: 'EMPLOYEE',
        entityId: updated.id,
        passCode: updated.pass_code,
        summary: `Updated employee gate pass ${updated.pass_code} for ${updated.emp_name}.`,
      });
      return {
        success: true,
        pass: { ...updated, is_overdue: isEmployeePassOverdue(updated), qr_token: attachTokenSafe(actor.tenantId, 'EMPLOYEE', updated, 48) },
      };
    }

    const { data: existingCodes } = await actor.db
      .from('vgp_employee_passes')
      .select('pass_code')
      .eq('tenant_id', actor.tenantId)
      .order('created_at', { ascending: false })
      .limit(500);
    const passCode = generateNextPassCode({
      branchName,
      prefix: settings.employee_prefix || 'EP',
      existingCodes: (existingCodes || []).map((r) => r.pass_code),
    });

    const approvalRequired = settings.require_employee_approval !== false;
    const autoApprove = !approvalRequired || actor.isAdmin || actor.isMaster;
    const nowIso = new Date().toISOString();

    const { data: inserted, error: insErr } = await actor.db
      .from('vgp_employee_passes')
      .insert({
        tenant_id: actor.tenantId,
        pass_code: passCode,
        branch_name: branchName,
        gate_name: cleanText(payload.gate_name || 'Main Gate', 80),
        emp_user_id: UUID_RE.test(String(payload.emp_user_id || '')) ? payload.emp_user_id : null,
        emp_code: cleanUpper(payload.emp_code, 40) || null,
        emp_name: empName,
        emp_email: normEmail(payload.emp_email) || null,
        department: cleanText(payload.department, 80) || null,
        phone: cleanText(payload.phone, 24) || null,
        pass_type: passType,
        will_return: willReturn,
        destination: cleanText(payload.destination, 160) || null,
        reason,
        vehicle_no: cleanUpper(payload.vehicle_no, 30) || null,
        items_carried_note: cleanText(payload.items_carried_note, 300) || null,
        expected_out_at: expectedOut,
        expected_return_at: expectedReturn,
        approver_user_id: UUID_RE.test(String(payload.approver_user_id || '')) ? payload.approver_user_id : null,
        approver_name: cleanText(payload.approver_name, 120) || null,
        approval_required: approvalRequired,
        approval_status: approvalRequired ? (autoApprove ? 'APPROVED' : 'PENDING') : 'NOT_REQUIRED',
        approved_by: autoApprove ? actor.user.id : null,
        approved_by_name: autoApprove ? actor.name : null,
        approved_at: autoApprove ? nowIso : null,
        status: autoApprove ? 'APPROVED' : 'PENDING_APPROVAL',
        notes: cleanText(payload.notes, 400) || null,
        created_by: actor.user.id,
        created_by_name: actor.name,
        updated_by: actor.user.id,
      })
      .select('*')
      .single();
    if (insErr) throw insErr;

    await writeAudit(actor.db, actor, {
      action: 'CREATE_EMPLOYEE_PASS',
      entityType: 'EMPLOYEE',
      entityId: inserted.id,
      passCode: inserted.pass_code,
      summary: `Created ${inserted.pass_type} employee pass ${inserted.pass_code} for ${inserted.emp_name}.`,
    });

    return {
      success: true,
      pass: { ...inserted, is_overdue: false, qr_token: attachTokenSafe(actor.tenantId, 'EMPLOYEE', inserted, 48) },
    };
  } catch (err) {
    return { success: false, error: err?.message || 'Failed to save employee gate pass.' };
  }
}

export async function transitionEmployeePass({ requestedTenantId = null, id, action, gateName = '', remarks = '' } = {}) {
  try {
    const cleanAction = cleanUpper(action, 30);
    const isApproval = ['APPROVE', 'REJECT'].includes(cleanAction);
    const actor = await resolveVgpActor({
      requestedTenantId,
      subTabId: 'employee_passes',
      action: isApproval ? 'approve' : 'edit',
      allowSecurityDesk: ['GATE_OUT', 'GATE_IN'].includes(cleanAction),
    });
    if (actor.error) return { success: false, error: actor.error };

    const { data: row, error: fetchErr } = await actor.db
      .from('vgp_employee_passes')
      .select('*')
      .eq('tenant_id', actor.tenantId)
      .eq('id', id)
      .maybeSingle();
    if (fetchErr) throw fetchErr;
    if (!row) return { success: false, error: 'Employee gate pass not found.' };
    if (!isBranchAllowed(actor, row.branch_name)) return { success: false, error: 'Branch access denied.' };

    const nowIso = new Date().toISOString();
    const resolvedGate = cleanText(gateName || row.gate_name || 'Main Gate', 80);
    let patch = { updated_by: actor.user.id, updated_at: nowIso };
    let movement = null;

    if (cleanAction === 'APPROVE') {
      if (!['PENDING_APPROVAL', 'REJECTED'].includes(row.status)) {
        return { success: false, error: `Cannot approve pass in ${row.status} status.` };
      }
      patch = { ...patch, approval_status: 'APPROVED', approved_by: actor.user.id, approved_by_name: actor.name, approved_at: nowIso, rejection_reason: null, status: 'APPROVED' };
    } else if (cleanAction === 'REJECT') {
      if (!['PENDING_APPROVAL', 'APPROVED'].includes(row.status)) {
        return { success: false, error: `Cannot reject pass in ${row.status} status.` };
      }
      patch = { ...patch, approval_status: 'REJECTED', approved_by: actor.user.id, approved_by_name: actor.name, approved_at: nowIso, rejection_reason: cleanText(remarks || 'Rejected', 300), status: 'REJECTED' };
    } else if (cleanAction === 'GATE_OUT') {
      if (row.status !== 'APPROVED') {
        return { success: false, error: `Employee pass must be Approved before Gate Out (current: ${row.status}).` };
      }
      patch = {
        ...patch,
        status: row.will_return ? 'OUT' : 'CLOSED_EARLY_EXIT',
        actual_out_at: nowIso,
        out_by_name: actor.name,
        out_gate: resolvedGate,
      };
      movement = {
        branchName: row.branch_name,
        gateName: resolvedGate,
        entityKind: 'EMPLOYEE',
        entityId: row.id,
        passCode: row.pass_code,
        direction: 'OUT',
        eventType: 'EMP_OUT',
        subjectName: row.emp_name,
        partyOrCompany: `${row.department || ''}${row.pass_type ? ` · ${row.pass_type}` : ''}`.trim(),
        vehicleNo: row.vehicle_no || '',
        personOrQtyLabel: row.will_return ? 'Will Return' : 'Early Exit',
        remarks,
      };
    } else if (cleanAction === 'GATE_IN') {
      if (row.status !== 'OUT') {
        return { success: false, error: `Employee is not currently marked OUT (current: ${row.status}).` };
      }
      const outMs = row.actual_out_at ? Date.parse(row.actual_out_at) : Date.now();
      const mins = Math.max(0, Math.round((Date.now() - outMs) / 60000));
      patch = {
        ...patch,
        status: 'RETURNED',
        actual_in_at: nowIso,
        in_by_name: actor.name,
        in_gate: resolvedGate,
        duration_minutes: mins,
      };
      movement = {
        branchName: row.branch_name,
        gateName: resolvedGate,
        entityKind: 'EMPLOYEE',
        entityId: row.id,
        passCode: row.pass_code,
        direction: 'IN',
        eventType: 'EMP_IN',
        subjectName: row.emp_name,
        partyOrCompany: `${row.department || ''}${row.pass_type ? ` · ${row.pass_type}` : ''}`.trim(),
        vehicleNo: row.vehicle_no || '',
        personOrQtyLabel: `${mins} min out`,
        remarks,
      };
    } else if (cleanAction === 'CANCEL') {
      if (['OUT', 'RETURNED', 'CLOSED_EARLY_EXIT'].includes(row.status)) {
        return { success: false, error: 'Cannot cancel after gate exit.' };
      }
      patch = { ...patch, status: 'CANCELLED', rejection_reason: cleanText(remarks, 300) || row.rejection_reason };
    } else {
      return { success: false, error: 'Unsupported action.' };
    }

    const { data: updated, error: upErr } = await actor.db
      .from('vgp_employee_passes')
      .update(patch)
      .eq('tenant_id', actor.tenantId)
      .eq('id', row.id)
      .select('*')
      .single();
    if (upErr) throw upErr;

    if (movement) await writeMovement(actor.db, actor, movement);
    await writeAudit(actor.db, actor, {
      action: `EMPLOYEE_${cleanAction}`,
      entityType: 'EMPLOYEE',
      entityId: updated.id,
      passCode: updated.pass_code,
      summary: `${cleanAction} employee pass ${updated.pass_code} (${updated.emp_name})${remarks ? ` — ${cleanText(remarks, 120)}` : ''}.`,
    });

    return {
      success: true,
      pass: { ...updated, is_overdue: isEmployeePassOverdue(updated), qr_token: attachTokenSafe(actor.tenantId, 'EMPLOYEE', updated, 48) },
    };
  } catch (err) {
    return { success: false, error: err?.message || 'Failed to update employee gate pass.' };
  }
}

// ============================================================================
// MATERIAL GATE PASSES (RGP / NRGP)
// ============================================================================
export async function createOrUpdateMaterialPass({ requestedTenantId = null, payload = {} } = {}) {
  try {
    const isEdit = Boolean(payload?.id);
    const actor = await resolveVgpActor({
      requestedTenantId,
      subTabId: 'material_passes',
      action: isEdit ? 'edit' : 'add',
    });
    if (actor.error) return { success: false, error: actor.error };

    const passType = cleanUpper(payload.pass_type, 10) === 'NRGP' ? 'NRGP' : 'RGP';
    const partyName = cleanText(payload.party_name, 140);
    const purpose = cleanText(payload.purpose, 250);
    if (!partyName) return { success: false, error: 'Party / recipient name is required.' };
    if (!purpose) return { success: false, error: 'Purpose is required.' };

    const branchName = cleanText(payload.branch_name || 'Head Office', 100);
    if (!isBranchAllowed(actor, branchName)) return { success: false, error: 'Branch access denied.' };

    const expectedReturnDate = passType === 'RGP' ? toDateIsoOrNull(payload.expected_return_date) : null;
    if (passType === 'RGP' && !expectedReturnDate) {
      return { success: false, error: 'Expected Return Date is mandatory for Returnable Gate Pass (RGP).' };
    }

    const rawItems = Array.isArray(payload.items) ? payload.items : [];
    const cleanItems = rawItems
      .map((it, idx) => {
        const name = cleanText(it?.item_name, 160);
        const qtyOut = Math.max(0, Number(it?.qty_out) || 0);
        const rate = Math.max(0, Number(it?.unit_rate) || 0);
        if (!name || qtyOut <= 0) return null;
        return {
          line_no: idx + 1,
          item_name: name,
          item_code: cleanText(it?.item_code, 60) || null,
          hsn_code: cleanText(it?.hsn_code, 20) || null,
          description: cleanText(it?.description, 250) || null,
          unit: cleanText(it?.unit || 'Nos', 20),
          qty_out: Number(qtyOut.toFixed(3)),
          qty_returned: 0,
          unit_rate: Number(rate.toFixed(2)),
          line_value: Number((qtyOut * rate).toFixed(2)),
          condition_out: cleanUpper(it?.condition_out || 'GOOD', 24),
          remarks: cleanText(it?.remarks, 200) || null,
        };
      })
      .filter(Boolean);

    if (cleanItems.length === 0) {
      return { success: false, error: 'Add at least one valid material item with quantity > 0.' };
    }

    const totals = computeMaterialTotals(cleanItems);
    const { settings } = await loadSettings(actor.db, actor.tenantId);

    if (isEdit) {
      const { data: existing, error: exErr } = await actor.db
        .from('vgp_material_passes')
        .select('*')
        .eq('tenant_id', actor.tenantId)
        .eq('id', payload.id)
        .maybeSingle();
      if (exErr) throw exErr;
      if (!existing) return { success: false, error: 'Material pass not found.' };
      if (!['DRAFT', 'PENDING_APPROVAL', 'REJECTED'].includes(existing.status)) {
        return { success: false, error: 'Only Draft, Pending, or Rejected material passes can be edited.' };
      }

      const { data: updated, error: upErr } = await actor.db
        .from('vgp_material_passes')
        .update({
          pass_type: passType,
          branch_name: branchName,
          gate_name: cleanText(payload.gate_name || existing.gate_name || 'Material Gate', 80),
          party_type: cleanUpper(payload.party_type || 'VENDOR', 24),
          party_name: partyName,
          party_company: cleanText(payload.party_company, 140) || null,
          party_phone: cleanText(payload.party_phone, 24) || null,
          party_gstin: cleanUpper(payload.party_gstin, 20) || null,
          party_address: cleanText(payload.party_address, 300) || null,
          vehicle_no: cleanUpper(payload.vehicle_no, 30) || null,
          transporter_name: cleanText(payload.transporter_name, 120) || null,
          driver_name: cleanText(payload.driver_name, 120) || null,
          driver_phone: cleanText(payload.driver_phone, 24) || null,
          reference_doc_type: cleanUpper(payload.reference_doc_type || 'CHALLAN', 24),
          reference_doc_no: cleanText(payload.reference_doc_no, 80) || null,
          purpose,
          department: cleanText(payload.department, 80) || null,
          requested_by_name: cleanText(payload.requested_by_name || actor.name, 120),
          authorized_by_name: cleanText(payload.authorized_by_name, 120) || null,
          expected_return_date: expectedReturnDate,
          total_items_count: totals.total_items_count,
          total_qty_out: totals.total_qty_out,
          total_qty_returned: 0,
          total_value: totals.total_value,
          notes: cleanText(payload.notes, 500) || null,
          updated_by: actor.user.id,
          updated_at: new Date().toISOString(),
        })
        .eq('tenant_id', actor.tenantId)
        .eq('id', existing.id)
        .select('*')
        .single();
      if (upErr) throw upErr;

      await actor.db.from('vgp_material_items').delete().eq('tenant_id', actor.tenantId).eq('material_pass_id', existing.id);
      const { data: insertedItems, error: itErr } = await actor.db
        .from('vgp_material_items')
        .insert(cleanItems.map((it) => ({ ...it, tenant_id: actor.tenantId, material_pass_id: existing.id })))
        .select('*');
      if (itErr) throw itErr;

      await writeAudit(actor.db, actor, {
        action: 'UPDATE_MATERIAL_PASS',
        entityType: passType,
        entityId: updated.id,
        passCode: updated.pass_code,
        summary: `Updated ${passType} pass ${updated.pass_code} (${cleanItems.length} items, ${totals.total_value}).`,
      });

      return {
        success: true,
        pass: {
          ...updated,
          items: insertedItems || cleanItems,
          returns: [],
          days_overdue: 0,
          qr_token: attachTokenSafe(actor.tenantId, passType, updated, 24 * 60),
        },
      };
    }

    const { data: existingCodes } = await actor.db
      .from('vgp_material_passes')
      .select('pass_code')
      .eq('tenant_id', actor.tenantId)
      .eq('pass_type', passType)
      .order('created_at', { ascending: false })
      .limit(500);
    const passCode = generateNextPassCode({
      branchName,
      prefix: passType === 'NRGP' ? (settings.nrgp_prefix || 'NRGP') : (settings.rgp_prefix || 'RGP'),
      existingCodes: (existingCodes || []).map((r) => r.pass_code),
    });

    const saveAsDraft = Boolean(payload.save_as_draft);
    const approvalRequired = passType === 'NRGP' ? settings.require_nrgp_approval !== false : settings.require_rgp_approval !== false;
    const autoApprove = !saveAsDraft && (!approvalRequired || actor.isAdmin || actor.isMaster);
    const nowIso = new Date().toISOString();
    const initialStatus = saveAsDraft ? 'DRAFT' : autoApprove ? 'APPROVED' : 'PENDING_APPROVAL';

    const { data: inserted, error: insErr } = await actor.db
      .from('vgp_material_passes')
      .insert({
        tenant_id: actor.tenantId,
        pass_code: passCode,
        pass_type: passType,
        branch_name: branchName,
        gate_name: cleanText(payload.gate_name || 'Material Gate', 80),
        party_type: cleanUpper(payload.party_type || 'VENDOR', 24),
        party_name: partyName,
        party_company: cleanText(payload.party_company, 140) || null,
        party_phone: cleanText(payload.party_phone, 24) || null,
        party_gstin: cleanUpper(payload.party_gstin, 20) || null,
        party_address: cleanText(payload.party_address, 300) || null,
        vehicle_no: cleanUpper(payload.vehicle_no, 30) || null,
        transporter_name: cleanText(payload.transporter_name, 120) || null,
        driver_name: cleanText(payload.driver_name, 120) || null,
        driver_phone: cleanText(payload.driver_phone, 24) || null,
        reference_doc_type: cleanUpper(payload.reference_doc_type || 'CHALLAN', 24),
        reference_doc_no: cleanText(payload.reference_doc_no, 80) || null,
        purpose,
        department: cleanText(payload.department, 80) || null,
        requested_by_user_id: actor.user.id,
        requested_by_name: cleanText(payload.requested_by_name || actor.name, 120),
        authorized_by_name: cleanText(payload.authorized_by_name || (autoApprove ? actor.name : ''), 120) || null,
        expected_return_date: expectedReturnDate,
        total_items_count: totals.total_items_count,
        total_qty_out: totals.total_qty_out,
        total_qty_returned: 0,
        total_value: totals.total_value,
        approval_required: approvalRequired,
        approval_status: saveAsDraft ? 'PENDING' : approvalRequired ? (autoApprove ? 'APPROVED' : 'PENDING') : 'NOT_REQUIRED',
        approved_by: autoApprove ? actor.user.id : null,
        approved_by_name: autoApprove ? actor.name : null,
        approved_at: autoApprove ? nowIso : null,
        status: initialStatus,
        notes: cleanText(payload.notes, 500) || null,
        created_by: actor.user.id,
        created_by_name: actor.name,
        updated_by: actor.user.id,
      })
      .select('*')
      .single();
    if (insErr) throw insErr;

    const { data: insertedItems, error: itErr } = await actor.db
      .from('vgp_material_items')
      .insert(cleanItems.map((it) => ({ ...it, tenant_id: actor.tenantId, material_pass_id: inserted.id })))
      .select('*');
    if (itErr) throw itErr;

    await writeAudit(actor.db, actor, {
      action: `CREATE_${passType}_PASS`,
      entityType: passType,
      entityId: inserted.id,
      passCode: inserted.pass_code,
      summary: `Created ${passType} pass ${inserted.pass_code} for ${partyName} (${cleanItems.length} items, ₹${totals.total_value}).`,
    });

    return {
      success: true,
      pass: {
        ...inserted,
        items: insertedItems || cleanItems,
        returns: [],
        days_overdue: 0,
        qr_token: attachTokenSafe(actor.tenantId, passType, inserted, 24 * 60),
      },
    };
  } catch (err) {
    return { success: false, error: err?.message || 'Failed to save material gate pass.' };
  }
}

export async function transitionMaterialPass({ requestedTenantId = null, id, action, gateName = '', remarks = '', newExpectedReturnDate = '' } = {}) {
  try {
    const cleanAction = cleanUpper(action, 30);
    const isApproval = ['APPROVE', 'REJECT'].includes(cleanAction);
    const actor = await resolveVgpActor({
      requestedTenantId,
      subTabId: cleanAction === 'EXTEND_DUE' ? 'rgp_tracker' : 'material_passes',
      action: isApproval ? 'approve' : 'edit',
      allowSecurityDesk: cleanAction === 'DISPATCH_OUT',
    });
    if (actor.error) return { success: false, error: actor.error };

    const { data: row, error: fetchErr } = await actor.db
      .from('vgp_material_passes')
      .select('*')
      .eq('tenant_id', actor.tenantId)
      .eq('id', id)
      .maybeSingle();
    if (fetchErr) throw fetchErr;
    if (!row) return { success: false, error: 'Material gate pass not found.' };
    if (!isBranchAllowed(actor, row.branch_name)) return { success: false, error: 'Branch access denied.' };

    const nowIso = new Date().toISOString();
    const resolvedGate = cleanText(gateName || row.gate_name || 'Material Gate', 80);
    let patch = { updated_by: actor.user.id, updated_at: nowIso };
    let movement = null;

    if (cleanAction === 'SUBMIT') {
      if (row.status !== 'DRAFT' && row.status !== 'REJECTED') return { success: false, error: 'Only Draft/Rejected passes can be submitted.' };
      patch = { ...patch, status: 'PENDING_APPROVAL', approval_status: 'PENDING' };
    } else if (cleanAction === 'APPROVE') {
      if (!['DRAFT', 'PENDING_APPROVAL', 'REJECTED'].includes(row.status)) {
        return { success: false, error: `Cannot approve pass in ${row.status} status.` };
      }
      patch = { ...patch, approval_status: 'APPROVED', approved_by: actor.user.id, approved_by_name: actor.name, authorized_by_name: row.authorized_by_name || actor.name, approved_at: nowIso, rejection_reason: null, status: 'APPROVED' };
    } else if (cleanAction === 'REJECT') {
      if (!['PENDING_APPROVAL', 'APPROVED'].includes(row.status)) {
        return { success: false, error: `Cannot reject pass in ${row.status} status.` };
      }
      patch = { ...patch, approval_status: 'REJECTED', approved_by: actor.user.id, approved_by_name: actor.name, approved_at: nowIso, rejection_reason: cleanText(remarks || 'Rejected', 300), status: 'REJECTED' };
    } else if (cleanAction === 'DISPATCH_OUT') {
      if (row.status !== 'APPROVED') {
        return { success: false, error: `Pass must be Approved before dispatch (current: ${row.status}).` };
      }
      patch = {
        ...patch,
        status: row.pass_type === 'NRGP' ? 'CLOSED' : 'OUT',
        dispatched_at: nowIso,
        dispatched_by_name: actor.name,
        dispatched_gate: resolvedGate,
        closed_at: row.pass_type === 'NRGP' ? nowIso : null,
      };
      movement = {
        branchName: row.branch_name,
        gateName: resolvedGate,
        entityKind: row.pass_type,
        entityId: row.id,
        passCode: row.pass_code,
        direction: 'OUT',
        eventType: 'DISPATCH_OUT',
        subjectName: row.party_name,
        partyOrCompany: row.party_company || '',
        vehicleNo: row.vehicle_no || '',
        personOrQtyLabel: `${row.total_items_count} items / qty ${row.total_qty_out}`,
        remarks,
      };
    } else if (cleanAction === 'EXTEND_DUE') {
      if (row.pass_type !== 'RGP' || !['OUT', 'PARTIALLY_RETURNED'].includes(row.status)) {
        return { success: false, error: 'Due date extension is only for active RGP passes.' };
      }
      const nextDate = toDateIsoOrNull(newExpectedReturnDate);
      if (!nextDate) return { success: false, error: 'Valid new expected return date is required.' };
      patch = {
        ...patch,
        expected_return_date: nextDate,
        notes: [row.notes, `[Due extended to ${nextDate} by ${actor.name}${remarks ? `: ${cleanText(remarks, 120)}` : ''}]`].filter(Boolean).join('\n'),
      };
    } else if (cleanAction === 'CLOSE') {
      if (!['OUT', 'PARTIALLY_RETURNED', 'RETURNED'].includes(row.status)) {
        return { success: false, error: `Cannot close pass in ${row.status} status.` };
      }
      patch = { ...patch, status: 'CLOSED', closed_at: nowIso };
    } else if (cleanAction === 'CANCEL') {
      if (['OUT', 'PARTIALLY_RETURNED', 'RETURNED', 'CLOSED'].includes(row.status)) {
        return { success: false, error: 'Cannot cancel material pass after dispatch.' };
      }
      patch = { ...patch, status: 'CANCELLED', rejection_reason: cleanText(remarks, 300) || row.rejection_reason };
    } else {
      return { success: false, error: 'Unsupported action.' };
    }

    const { data: updated, error: upErr } = await actor.db
      .from('vgp_material_passes')
      .update(patch)
      .eq('tenant_id', actor.tenantId)
      .eq('id', row.id)
      .select('*')
      .single();
    if (upErr) throw upErr;

    if (movement) await writeMovement(actor.db, actor, movement);
    await writeAudit(actor.db, actor, {
      action: `MATERIAL_${cleanAction}`,
      entityType: row.pass_type,
      entityId: updated.id,
      passCode: updated.pass_code,
      summary: `${cleanAction} ${row.pass_type} pass ${updated.pass_code}${remarks ? ` — ${cleanText(remarks, 120)}` : ''}.`,
    });

    return {
      success: true,
      pass: { ...updated, days_overdue: getDaysOverdueRgp(updated), qr_token: attachTokenSafe(actor.tenantId, row.pass_type, updated, 24 * 60) },
    };
  } catch (err) {
    return { success: false, error: err?.message || 'Failed to update material pass.' };
  }
}

export async function recordRgpReturn({ requestedTenantId = null, materialPassId, gateName = '', vehicleNo = '', returnChallanNo = '', remarks = '', returns = [] } = {}) {
  try {
    const actor = await resolveVgpActor({
      requestedTenantId,
      subTabId: 'rgp_tracker',
      action: 'edit',
      allowSecurityDesk: true,
    });
    if (actor.error) return { success: false, error: actor.error };

    const { data: pass, error: passErr } = await actor.db
      .from('vgp_material_passes')
      .select('*')
      .eq('tenant_id', actor.tenantId)
      .eq('id', materialPassId)
      .maybeSingle();
    if (passErr) throw passErr;
    if (!pass) return { success: false, error: 'RGP pass not found.' };
    if (pass.pass_type !== 'RGP') return { success: false, error: 'Only RGP passes accept material returns.' };
    if (!['OUT', 'PARTIALLY_RETURNED'].includes(pass.status)) {
      return { success: false, error: `Cannot record return in ${pass.status} status.` };
    }
    if (!isBranchAllowed(actor, pass.branch_name)) return { success: false, error: 'Branch access denied.' };

    const { data: items, error: itErr } = await actor.db
      .from('vgp_material_items')
      .select('*')
      .eq('tenant_id', actor.tenantId)
      .eq('material_pass_id', pass.id);
    if (itErr) throw itErr;

    const itemById = new Map((items || []).map((i) => [i.id, i]));
    const receiptItems = [];
    let batchQty = 0;

    for (const entry of Array.isArray(returns) ? returns : []) {
      const qtyNow = Number(entry?.qty_returning) || 0;
      if (qtyNow <= 0) continue;
      const item = itemById.get(entry.item_id);
      if (!item) return { success: false, error: 'Invalid item in return payload.' };
      const remaining = Number((Number(item.qty_out) - Number(item.qty_returned)).toFixed(3));
      if (qtyNow > remaining + 0.0001) {
        return { success: false, error: `Return qty (${qtyNow}) exceeds pending qty (${remaining}) for "${item.item_name}".` };
      }
      const nextReturned = Number((Number(item.qty_returned) + qtyNow).toFixed(3));
      const { error: updItemErr } = await actor.db
        .from('vgp_material_items')
        .update({ qty_returned: nextReturned })
        .eq('tenant_id', actor.tenantId)
        .eq('id', item.id);
      if (updItemErr) throw updItemErr;
      item.qty_returned = nextReturned;
      batchQty += qtyNow;
      receiptItems.push({
        item_id: item.id,
        item_name: item.item_name,
        unit: item.unit,
        qty_returned: Number(qtyNow.toFixed(3)),
        condition: cleanUpper(entry.condition || 'GOOD', 24),
      });
    }

    if (receiptItems.length === 0) {
      return { success: false, error: 'Enter a return quantity greater than 0 for at least one item.' };
    }

    const totalReturned = Number((items || []).reduce((s, i) => s + Number(i.qty_returned || 0), 0).toFixed(3));
    const totalOut = Number((items || []).reduce((s, i) => s + Number(i.qty_out || 0), 0).toFixed(3));
    const isFullReturn = totalReturned >= totalOut - 0.0001;
    const nextStatus = isFullReturn ? 'RETURNED' : 'PARTIALLY_RETURNED';
    const nowIso = new Date().toISOString();
    const resolvedGate = cleanText(gateName || pass.gate_name || 'Material Gate', 80);
    const receiptNo = `${pass.pass_code}-RTN-${Date.now().toString().slice(-4)}`;

    const { data: receipt, error: recErr } = await actor.db
      .from('vgp_material_returns')
      .insert({
        tenant_id: actor.tenantId,
        material_pass_id: pass.id,
        return_receipt_no: receiptNo,
        received_at: nowIso,
        received_by: actor.user.id,
        received_by_name: actor.name,
        gate_name: resolvedGate,
        vehicle_no: cleanUpper(vehicleNo || pass.vehicle_no, 30) || null,
        return_challan_no: cleanText(returnChallanNo, 80) || null,
        items_json: receiptItems,
        total_qty_returned: Number(batchQty.toFixed(3)),
        remarks: cleanText(remarks, 400) || null,
      })
      .select('*')
      .single();
    if (recErr) throw recErr;

    const { data: updatedPass, error: upPassErr } = await actor.db
      .from('vgp_material_passes')
      .update({
        total_qty_returned: totalReturned,
        status: nextStatus,
        last_returned_at: nowIso,
        updated_by: actor.user.id,
        updated_at: nowIso,
      })
      .eq('tenant_id', actor.tenantId)
      .eq('id', pass.id)
      .select('*')
      .single();
    if (upPassErr) throw upPassErr;

    await writeMovement(actor.db, actor, {
      branchName: pass.branch_name,
      gateName: resolvedGate,
      entityKind: 'RGP',
      entityId: pass.id,
      passCode: pass.pass_code,
      direction: 'IN',
      eventType: isFullReturn ? 'FULL_RETURN_IN' : 'PARTIAL_RETURN_IN',
      subjectName: pass.party_name,
      partyOrCompany: pass.party_company || '',
      vehicleNo: cleanUpper(vehicleNo || pass.vehicle_no, 30),
      personOrQtyLabel: `Qty returned: ${Number(batchQty.toFixed(3))}`,
      remarks: returnChallanNo ? `Challan: ${returnChallanNo}` : remarks,
    });

    await writeAudit(actor.db, actor, {
      action: isFullReturn ? 'RGP_FULL_RETURN' : 'RGP_PARTIAL_RETURN',
      entityType: 'RGP',
      entityId: pass.id,
      passCode: pass.pass_code,
      summary: `Recorded ${isFullReturn ? 'full' : 'partial'} RGP return (${Number(batchQty.toFixed(3))}) on ${pass.pass_code}, receipt ${receiptNo}.`,
    });

    return {
      success: true,
      pass: {
        ...updatedPass,
        items,
        days_overdue: getDaysOverdueRgp(updatedPass),
        qr_token: attachTokenSafe(actor.tenantId, 'RGP', updatedPass, 24 * 60),
      },
      receipt,
    };
  } catch (err) {
    return { success: false, error: err?.message || 'Failed to record RGP return.' };
  }
}

// ============================================================================
// SECURITY DESK QR / PASS CODE LOOKUP
// ============================================================================
export async function lookupGatePassForSecurity({ requestedTenantId = null, scanInput = '' } = {}) {
  try {
    const actor = await resolveVgpActor({
      requestedTenantId,
      subTabId: 'security_desk',
      action: 'view',
    });
    if (actor.error) return { success: false, error: actor.error };

    const { token, code } = extractTokenFromScanInput(scanInput);
    if (!token && !code) {
      return { success: false, error: 'Enter a valid Pass Code or scan a QR Pass.' };
    }

    let kind = '';
    let passId = '';
    let passCode = code;

    if (token) {
      const check = verifyGatePassQrToken(token, { allowExpired: true });
      if (!check.valid) return { success: false, error: check.error || 'Invalid QR token.' };
      if (String(check.payload.tid) !== String(actor.tenantId)) {
        return { success: false, error: 'This QR pass belongs to a different workspace.' };
      }
      kind = String(check.payload.k).toUpperCase();
      passId = check.payload.pid;
      passCode = check.payload.code || '';
    }

    const fetchVisitor = async () => {
      let q = actor.db.from('vgp_visitor_passes').select('*').eq('tenant_id', actor.tenantId).eq('is_archived', false);
      q = passId ? q.eq('id', passId) : q.ilike('pass_code', passCode);
      const { data } = await q.maybeSingle();
      if (!data) return null;
      const photo_url = data.photo_path ? await signPhotoUrl(actor.db, data.photo_path) : '';
      return { kind: 'VISITOR', pass: { ...data, photo_url, qr_token: attachTokenSafe(actor.tenantId, 'VISITOR', data, 24) } };
    };

    const fetchEmployee = async () => {
      let q = actor.db.from('vgp_employee_passes').select('*').eq('tenant_id', actor.tenantId).eq('is_archived', false);
      q = passId ? q.eq('id', passId) : q.ilike('pass_code', passCode);
      const { data } = await q.maybeSingle();
      if (!data) return null;
      return { kind: 'EMPLOYEE', pass: { ...data, is_overdue: isEmployeePassOverdue(data), qr_token: attachTokenSafe(actor.tenantId, 'EMPLOYEE', data, 48) } };
    };

    const fetchMaterial = async () => {
      let q = actor.db.from('vgp_material_passes').select('*').eq('tenant_id', actor.tenantId).eq('is_archived', false);
      q = passId ? q.eq('id', passId) : q.ilike('pass_code', passCode);
      const { data } = await q.maybeSingle();
      if (!data) return null;
      const { data: items } = await actor.db.from('vgp_material_items').select('*').eq('tenant_id', actor.tenantId).eq('material_pass_id', data.id).order('line_no', { ascending: true });
      const { data: returns } = await actor.db.from('vgp_material_returns').select('*').eq('tenant_id', actor.tenantId).eq('material_pass_id', data.id).order('received_at', { ascending: false });
      return {
        kind: data.pass_type,
        pass: {
          ...data,
          items: items || [],
          returns: returns || [],
          days_overdue: getDaysOverdueRgp(data),
          qr_token: attachTokenSafe(actor.tenantId, data.pass_type, data, 24 * 60),
        },
      };
    };

    let result = null;
    if (kind === 'VISITOR') result = await fetchVisitor();
    else if (kind === 'EMPLOYEE') result = await fetchEmployee();
    else if (kind === 'RGP' || kind === 'NRGP') result = await fetchMaterial();
    else {
      result = (await fetchVisitor()) || (await fetchEmployee()) || (await fetchMaterial());
    }

    if (!result) return { success: false, error: `No active gate pass found for "${passCode || 'scanned QR'}".` };
    if (!isBranchAllowed(actor, result.pass.branch_name)) {
      return { success: false, error: 'You do not have access to this pass branch.' };
    }
    return { success: true, ...result };
  } catch (err) {
    return { success: false, error: err?.message || 'Failed to look up gate pass.' };
  }
}

// ============================================================================
// PUBLIC READ-ONLY QR VERIFICATION (NO LOGIN REQUIRED, STRICTLY MASKED)
// ============================================================================
export async function getPublicGatePassByToken(token = '') {
  try {
    const check = verifyGatePassQrToken(token, { allowExpired: true });
    if (!check.valid) return { success: false, error: check.error || 'Invalid gate pass QR link.' };

    const { tid: tenantId, k: rawKind, pid: passId } = check.payload;
    const kind = String(rawKind).toUpperCase();
    const db = getGuardAdminClient();

    const [{ data: tenantRow }, { settings }] = await Promise.all([
      db.from('tenants').select('name, tenant_code').eq('id', tenantId).maybeSingle(),
      loadSettings(db, tenantId),
    ]);
    const tenantName = cleanText(tenantRow?.name || tenantRow?.tenant_code || 'SPC Workspace', 120);

    if (kind === 'VISITOR') {
      const { data: row, error } = await db
        .from('vgp_visitor_passes')
        .select('pass_code, branch_name, gate_name, visitor_type, visitor_name, company_name, phone, id_proof_type, id_proof_last4, vehicle_no, person_count, host_name, purpose, valid_until, status, check_in_at, check_out_at, photo_path')
        .eq('tenant_id', tenantId)
        .eq('id', passId)
        .eq('is_archived', false)
        .maybeSingle();
      if (error || !row) return { success: false, error: 'Visitor pass not found.' };
      const photo_url = row.photo_path ? await signPhotoUrl(db, row.photo_path) : '';
      return {
        success: true,
        expired: Boolean(check.expired),
        kind,
        tenantName,
        footerNote: settings.print_footer_note || '',
        pass: {
          pass_code: row.pass_code,
          branch_name: row.branch_name,
          gate_name: row.gate_name,
          visitor_type: row.visitor_type,
          visitor_name: row.visitor_name,
          company_name: row.company_name,
          phone_masked: maskPhone(row.phone),
          id_proof_type: row.id_proof_type,
          id_proof_last4: row.id_proof_last4,
          vehicle_no: row.vehicle_no,
          person_count: row.person_count,
          host_name: row.host_name,
          purpose: row.purpose,
          valid_until: row.valid_until,
          status: row.status,
          check_in_at: row.check_in_at,
          check_out_at: row.check_out_at,
          photo_url,
        },
        items: [],
      };
    }

    if (kind === 'EMPLOYEE') {
      const { data: row, error } = await db
        .from('vgp_employee_passes')
        .select('pass_code, branch_name, gate_name, emp_code, emp_name, department, pass_type, will_return, destination, reason, expected_out_at, expected_return_at, actual_out_at, actual_in_at, status')
        .eq('tenant_id', tenantId)
        .eq('id', passId)
        .eq('is_archived', false)
        .maybeSingle();
      if (error || !row) return { success: false, error: 'Employee gate pass not found.' };
      return {
        success: true,
        expired: Boolean(check.expired),
        kind,
        tenantName,
        footerNote: settings.print_footer_note || '',
        pass: row,
        items: [],
      };
    }

    if (kind === 'RGP' || kind === 'NRGP') {
      const { data: row, error } = await db
        .from('vgp_material_passes')
        .select('id, pass_code, pass_type, branch_name, gate_name, party_name, party_company, vehicle_no, transporter_name, reference_doc_type, reference_doc_no, purpose, authorized_by_name, approved_by_name, expected_return_date, total_items_count, total_qty_out, total_qty_returned, status')
        .eq('tenant_id', tenantId)
        .eq('id', passId)
        .eq('is_archived', false)
        .maybeSingle();
      if (error || !row) return { success: false, error: 'Material gate pass not found.' };
      const { data: items } = await db
        .from('vgp_material_items')
        .select('id, line_no, item_name, unit, qty_out, qty_returned')
        .eq('tenant_id', tenantId)
        .eq('material_pass_id', row.id)
        .order('line_no', { ascending: true });
      return {
        success: true,
        expired: Boolean(check.expired),
        kind: row.pass_type,
        tenantName,
        footerNote: settings.print_footer_note || '',
        pass: row,
        items: items || [],
      };
    }

    return { success: false, error: 'Unknown pass type.' };
  } catch (err) {
    return { success: false, error: err?.message || 'Could not verify gate pass.' };
  }
}

export async function getVgpTodaySummaryDate() {
  return getISTTodayISO();
}

// ============================================================================
// INCREMENTAL DELTA SYNC (for LocalDB + 60s silent background refresh)
// ============================================================================
export async function getVisitorGatePassDelta({ requestedTenantId = null, since = null, viewerId = null, branch = 'All' } = {}) {
  try {
    const actor = await resolveVgpActor({ requestedTenantId, action: 'view' });
    if (actor.error) return { success: false, error: actor.error };

    if (!since || Number.isNaN(Date.parse(since))) {
      return { success: false, requiresFullSync: true, error: 'Missing sync cursor.' };
    }
    if (viewerId && String(actor.user.id) !== String(viewerId)) {
      return { success: false, requiresFullSync: true, error: 'Viewer changed.' };
    }

    const { db, tenantId, isMaster, isAdmin, userRole, moduleAccess } = actor;
    const safeSince = new Date(Date.parse(since) - 2000).toISOString();
    const serverSyncedAt = new Date().toISOString();

    const tabIds = ['dashboard', 'security_desk', 'visitor_passes', 'employee_passes', 'material_passes', 'rgp_tracker', 'movement_logs', 'audit_export', 'setup'];
    const subTabs = {};
    for (const id of tabIds) {
      subTabs[id] = isMaster || isAdmin
        ? { view: true, add: true, edit: true, delete: true }
        : getSubItemPermissions(moduleAccess, userRole, 'visitor_gate_pass', id);
    }

    const canSeeVisitor = subTabs.dashboard.view || subTabs.security_desk.view || subTabs.visitor_passes.view;
    const canSeeEmployee = subTabs.dashboard.view || subTabs.security_desk.view || subTabs.employee_passes.view;
    const canSeeMaterial = subTabs.dashboard.view || subTabs.security_desk.view || subTabs.material_passes.view || subTabs.rgp_tracker.view;
    const canSeeMovement = subTabs.dashboard.view || subTabs.movement_logs.view;
    const canSeeAudit = subTabs.audit_export.view;

    const filterBranch = (rows) => (rows || []).filter((r) => {
      if (!isBranchAllowed(actor, r.branch_name)) return false;
      if (branch && branch !== 'All' && !matchesCompanyToken(r.branch_name, branch)) return false;
      return true;
    });

    const [settingsRes, visRes, empRes, matRes, movRes, audRes] = await Promise.all([
      db.from('vgp_settings').select('*').eq('tenant_id', tenantId).gte('updated_at', safeSince).maybeSingle(),
      canSeeVisitor
        ? db.from('vgp_visitor_passes').select('*').eq('tenant_id', tenantId).gte('updated_at', safeSince).order('updated_at', { ascending: false }).limit(250)
        : Promise.resolve({ data: [], error: null }),
      canSeeEmployee
        ? db.from('vgp_employee_passes').select('*').eq('tenant_id', tenantId).gte('updated_at', safeSince).order('updated_at', { ascending: false }).limit(250)
        : Promise.resolve({ data: [], error: null }),
      canSeeMaterial
        ? db.from('vgp_material_passes').select('*').eq('tenant_id', tenantId).gte('updated_at', safeSince).order('updated_at', { ascending: false }).limit(250)
        : Promise.resolve({ data: [], error: null }),
      canSeeMovement
        ? db.from('vgp_movement_logs').select('*').eq('tenant_id', tenantId).gte('occurred_at', safeSince).order('occurred_at', { ascending: false }).limit(300)
        : Promise.resolve({ data: [], error: null }),
      canSeeAudit
        ? db.from('vgp_audit_logs').select('*').eq('tenant_id', tenantId).gte('created_at', safeSince).order('created_at', { ascending: false }).limit(250)
        : Promise.resolve({ data: [], error: null }),
    ]);

    const firstErr = [settingsRes.error, visRes.error, empRes.error, matRes.error, movRes.error, audRes.error].find(Boolean);
    if (firstErr) {
      if (isMissingVgpTable(firstErr)) {
        return { success: false, schemaPending: true, error: 'Database schema migration pending: run migrations/92_visitor_gate_pass.sql.' };
      }
      throw firstErr;
    }

    const updatedMatRows = filterBranch(matRes.data);
    let materialPasses = [];
    if (updatedMatRows.length > 0) {
      const matIds = updatedMatRows.map((m) => m.id);
      const [itRes, rtRes] = await Promise.all([
        db.from('vgp_material_items').select('*').eq('tenant_id', tenantId).in('material_pass_id', matIds).order('line_no', { ascending: true }),
        db.from('vgp_material_returns').select('*').eq('tenant_id', tenantId).in('material_pass_id', matIds).order('received_at', { ascending: false }),
      ]);
      const itemsByPass = new Map();
      for (const it of itRes.data || []) {
        const arr = itemsByPass.get(it.material_pass_id) || [];
        arr.push(it);
        itemsByPass.set(it.material_pass_id, arr);
      }
      const returnsByPass = new Map();
      for (const rt of rtRes.data || []) {
        const arr = returnsByPass.get(rt.material_pass_id) || [];
        arr.push(rt);
        returnsByPass.set(rt.material_pass_id, arr);
      }
      materialPasses = updatedMatRows.map((row) => ({
        ...row,
        items: itemsByPass.get(row.id) || [],
        returns: returnsByPass.get(row.id) || [],
        days_overdue: getDaysOverdueRgp(row),
        qr_token: attachTokenSafe(tenantId, row.pass_type, row, 24 * 60),
      }));
    }

    const validHours = settingsRes.data?.pass_validity_hours || 24;
    return {
      success: true,
      tenantId,
      serverSyncedAt,
      settings: settingsRes.data ? mergeVgpSettings(settingsRes.data) : null,
      visitorPasses: filterBranch(visRes.data).map((row) => ({
        ...row,
        qr_token: attachTokenSafe(tenantId, 'VISITOR', row, Math.max(24, Number(validHours) || 12)),
      })),
      employeePasses: filterBranch(empRes.data).map((row) => ({
        ...row,
        is_overdue: isEmployeePassOverdue(row),
        qr_token: attachTokenSafe(tenantId, 'EMPLOYEE', row, 48),
      })),
      materialPasses,
      movementLogs: filterBranch(movRes.data),
      auditLogs: audRes.data || [],
    };
  } catch (err) {
    if (isMissingVgpTable(err)) {
      return { success: false, schemaPending: true, error: 'Database schema migration pending: run migrations/92_visitor_gate_pass.sql.' };
    }
    return { success: false, error: err?.message || 'Delta sync failed.' };
  }
}

// ============================================================================
// SOFT-DELETE / ARCHIVE GATE PASS (Strictly delete === true, Zero Hard Delete)
// ============================================================================
export async function archiveGatePass({ requestedTenantId = null, kind = '', id = '', remarks = '' } = {}) {
  try {
    const cleanKind = cleanUpper(kind, 16);
    const subTabMap = {
      VISITOR: 'visitor_passes',
      EMPLOYEE: 'employee_passes',
      RGP: 'material_passes',
      NRGP: 'material_passes',
    };
    const tableMap = {
      VISITOR: 'vgp_visitor_passes',
      EMPLOYEE: 'vgp_employee_passes',
      RGP: 'vgp_material_passes',
      NRGP: 'vgp_material_passes',
    };
    const subTabId = subTabMap[cleanKind];
    const table = tableMap[cleanKind];
    if (!subTabId || !table || !id) {
      return { success: false, error: 'Invalid pass type or ID.' };
    }

    const actor = await resolveVgpActor({ requestedTenantId, subTabId, action: 'delete' });
    if (actor.error) return { success: false, error: actor.error };

    const { data: row, error: fetchErr } = await actor.db
      .from(table)
      .select('id, pass_code, branch_name, status, is_archived')
      .eq('tenant_id', actor.tenantId)
      .eq('id', id)
      .maybeSingle();
    if (fetchErr) throw fetchErr;
    if (!row || row.is_archived) return { success: false, error: 'Pass not found or already archived.' };
    if (!isBranchAllowed(actor, row.branch_name)) return { success: false, error: 'Branch access denied.' };

    const blockedActive = new Set(['CHECKED_IN', 'OUT', 'PARTIALLY_RETURNED']);
    if (blockedActive.has(row.status)) {
      return { success: false, error: `Active pass (${row.status}) cannot be archived. Complete check-out/return first.` };
    }

    const { error: upErr } = await actor.db
      .from(table)
      .update({
        is_archived: true,
        updated_by: actor.user.id,
        updated_at: new Date().toISOString(),
      })
      .eq('tenant_id', actor.tenantId)
      .eq('id', row.id);
    if (upErr) throw upErr;

    await writeAudit(actor.db, actor, {
      action: 'ARCHIVE_PASS',
      entityType: cleanKind,
      entityId: row.id,
      passCode: row.pass_code,
      summary: `Archived ${cleanKind} pass ${row.pass_code}${remarks ? ` — ${cleanText(remarks, 140)}` : ''}.`,
    });

    return { success: true, id: row.id, pass_code: row.pass_code };
  } catch (err) {
    return { success: false, error: err?.message || 'Could not archive gate pass.' };
  }
}
