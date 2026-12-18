'use server';

import { createClient as createSupabaseClient } from '@supabase/supabase-js';
import { requireAuthenticatedUser, requireAdminUser } from '@/lib/serverAuthGuard';
import { logAuditAction } from '@/app/actions/audit';
import { getUserBranchAccess } from '@/utils/branchAccess';

const getAdminClient = () => {
  return createSupabaseClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY
  );
};

function normalizeMobile(phone) {
  if (!phone) return '';
  const digitsOnly = String(phone).replace(/\D/g, '');
  if (digitsOnly.length === 12 && digitsOnly.startsWith('91')) {
    return digitsOnly.slice(2);
  }
  if (digitsOnly.length >= 10) {
    return digitsOnly.slice(-10);
  }
  return digitsOnly;
}

export async function getAtomicNextLeadId() {
  await requireAuthenticatedUser();
  const adminClient = getAdminClient();
  const { data, error } = await adminClient.rpc('generate_atomic_lead_id');
  if (error || !data) {
    // Safe fallback if RPC not installed yet
    const fallbackRef = `SWAN-LD-${Date.now().toString().slice(-6)}`;
    return fallbackRef;
  }
  return data;
}

const ALLOWED_LEAD_SORT_COLUMNS = new Set([
  'created_at', 'updated_at', 'lead_date', 'follow_up_date', 'company', 'name', 'status', 'priority', 'lead_ref_id', 'deal_value'
]);

function sanitizeSearchToken(raw) {
  return String(raw || '').replace(/[%_,()]/g, ' ').replace(/\s+/g, ' ').trim();
}

function getTenantCompanyScope(actor) {
  if (!actor || actor.isMaster) return { isMaster: true, companies: [], tenantId: null };
  let companies = [];
  try {
    const ba = getUserBranchAccess({
      moduleAccess: actor.roleRow?.module_access || {},
      userCompany: actor.company || actor.roleRow?.company || '',
      userRole: actor.role || actor.roleRow?.role || ''
    });
    if (Array.isArray(ba?.allowedCompanies)) companies = ba.allowedCompanies.filter(Boolean);
  } catch {}
  if (companies.length === 0 && actor.company) companies.push(actor.company);
  return { isMaster: false, companies, tenantId: actor.tenantId || null };
}

export async function checkDuplicateLead({ phone, email, firmName, district }) {
  const actor = await requireAuthenticatedUser();
  const scope = getTenantCompanyScope(actor);
  const adminClient = getAdminClient();
  const normalized = normalizeMobile(phone);

  let query = adminClient
    .from('leads')
    .select('id, lead_ref_id, name, company, phone, business_contact_1, status, assigned_to, created_at, our_company, tenant_id')
    .is('registration_deleted_at', null);

  if (!scope.isMaster) {
    if (scope.tenantId && scope.companies.length > 0) {
      query = query.or(`tenant_id.eq.${scope.tenantId},our_company.in.(${scope.companies.map(c => JSON.stringify(c)).join(',')})`);
    } else if (scope.tenantId) {
      query = query.eq('tenant_id', scope.tenantId);
    } else if (scope.companies.length > 0) {
      query = query.in('our_company', scope.companies);
    } else {
      return { isDuplicate: false, matches: [] };
    }
  }

  if (normalized && normalized.length === 10) {
    query = query.or(`phone.ilike.%${normalized}%,business_contact_1.ilike.%${normalized}%`);
  } else if (email) {
    const cleanEmail = sanitizeSearchToken(email);
    if (!cleanEmail) return { isDuplicate: false, matches: [] };
    query = query.ilike('email', cleanEmail);
  } else {
    return { isDuplicate: false, matches: [] };
  }

  const { data, error } = await query.limit(5);

  if (error || !data || data.length === 0) {
    return { isDuplicate: false, matches: [] };
  }

  return {
    isDuplicate: true,
    matches: data
  };
}

export async function getLeadsPaginated({ page = 1, pageSize = 100, stageFilter, search, assignedTo, sortBy = 'created_at', sortOrder = 'desc' }) {
  const actor = await requireAuthenticatedUser();
  const scope = getTenantCompanyScope(actor);
  const adminClient = getAdminClient();
  const safePage = Math.max(1, Number(page) || 1);
  const safeSize = Math.min(500, Math.max(1, Number(pageSize) || 100));
  const from = (safePage - 1) * safeSize;
  const to = from + safeSize - 1;
  const safeSortCol = ALLOWED_LEAD_SORT_COLUMNS.has(sortBy) ? sortBy : 'created_at';

  let query = adminClient
    .from('leads')
    .select('*', { count: 'exact' })
    .neq('status', 'DRAFT')
    .is('registration_deleted_at', null);

  if (!scope.isMaster) {
    if (scope.tenantId && scope.companies.length > 0) {
      query = query.or(`tenant_id.eq.${scope.tenantId},our_company.in.(${scope.companies.map(c => JSON.stringify(c)).join(',')})`);
    } else if (scope.tenantId) {
      query = query.eq('tenant_id', scope.tenantId);
    } else if (scope.companies.length > 0) {
      query = query.in('our_company', scope.companies);
    } else {
      return { leads: [], totalCount: 0, page: safePage, pageSize: safeSize };
    }
  }

  if (stageFilter) {
    query = query.ilike('status', `${sanitizeSearchToken(stageFilter)}%`);
  }

  if (search) {
    const safeSearch = sanitizeSearchToken(search);
    if (safeSearch) {
      query = query.or(`name.ilike.%${safeSearch}%,company.ilike.%${safeSearch}%,phone.ilike.%${safeSearch}%,business_contact_1.ilike.%${safeSearch}%,lead_ref_id.ilike.%${safeSearch}%`);
    }
  }

  if (assignedTo) {
    query = query.eq('assigned_to', assignedTo);
  }

  query = query.order(safeSortCol, { ascending: sortOrder === 'asc' }).range(from, to);

  const { data, count, error } = await query;

  if (error) {
    console.error('Error in getLeadsPaginated:', error);
    return { leads: [], totalCount: 0, page: safePage, pageSize: safeSize };
  }

  return {
    leads: data || [],
    totalCount: count || 0,
    page: safePage,
    pageSize: safeSize
  };
}

export async function executeBulkAssignment({ selectedLeadIds, source, sourceName, targetEmployeeId, targetEmployeeName, assignmentMode = 'REASSIGN_ALL', remarks = '' }) {
  const actor = await requireAdminUser({ allowModuleKeys: ['leads', 'registration'], requireWrite: true });
  const scope = getTenantCompanyScope(actor);
  const adminClient = getAdminClient();
  if (!selectedLeadIds || selectedLeadIds.length === 0) {
    throw new Error('No leads selected for assignment');
  }

  const isNoneMode = assignmentMode === 'NONE' || assignmentMode === 'none' || assignmentMode === 'UNASSIGNED';
  const newAssignee = isNoneMode ? null : (targetEmployeeId || targetEmployeeName || null);

  // Filter selected IDs strictly to caller's tenant/company scope
  let scopedQuery = adminClient
    .from('leads')
    .select('id')
    .in('id', selectedLeadIds);
  if (!scope.isMaster) {
    if (scope.tenantId && scope.companies.length > 0) {
      scopedQuery = scopedQuery.or(`tenant_id.eq.${scope.tenantId},our_company.in.(${scope.companies.map(c => JSON.stringify(c)).join(',')})`);
    } else if (scope.tenantId) {
      scopedQuery = scopedQuery.eq('tenant_id', scope.tenantId);
    } else if (scope.companies.length > 0) {
      scopedQuery = scopedQuery.in('our_company', scope.companies);
    } else {
      throw new Error('Tenant scope not configured for bulk assignment');
    }
  }
  const { data: allowedRows, error: scopeErr } = await scopedQuery;
  if (scopeErr) throw new Error(scopeErr.message);
  const verifiedIds = (allowedRows || []).map(r => r.id);
  if (verifiedIds.length === 0) {
    throw new Error('No permitted leads found for assignment');
  }

  // 1. Create assignment batch record
  const batchRef = `BATCH-${Date.now().toString(36).toUpperCase()}`;
  await adminClient
    .from('lead_bulk_assignment_batches')
    .insert([{
      batch_ref_code: batchRef,
      source: source || 'ALL',
      source_name: sourceName || 'ALL',
      total_selected: verifiedIds.length,
      assigned_count: verifiedIds.length,
      target_employee_id: isNoneMode ? null : (targetEmployeeId || null),
      target_employee_name: isNoneMode ? 'Unassigned' : (targetEmployeeName || 'Unassigned'),
      assignment_mode: assignmentMode,
      remarks: remarks || (isNoneMode ? 'Moved to Unassigned Pool' : '')
    }]);

  // 2. Perform bulk update on leads table with updated_at for delta sync
  const { error: updateErr } = await adminClient
    .from('leads')
    .update({ assigned_to: newAssignee, updated_at: new Date().toISOString() })
    .in('id', verifiedIds);

  if (updateErr) throw new Error(updateErr.message);

  if (!isNoneMode && (targetEmployeeId || targetEmployeeName)) {
    try {
      const { triggerPushAlert } = await import('@/utils/fcmPushSender');
      await triggerPushAlert({
        userIds: targetEmployeeId ? [targetEmployeeId] : [],
        names: targetEmployeeName ? [targetEmployeeName] : [],
        title: `🎯 ${verifiedIds.length} New Lead${verifiedIds.length > 1 ? 's' : ''} Assigned`,
        body: `${verifiedIds.length} lead(s) aapko assign ki gayi hain${remarks ? ` • ${remarks}` : ''}.`,
        url: '/leads',
        tag: `lead-bulk-${batchRef}`,
        data: { type: 'leads_assigned', batchRef, count: String(verifiedIds.length) }
      });
    } catch (_) {}
  }

  return {
    success: true,
    batchRef,
    assignedCount: verifiedIds.length
  };
}

/**
 * Tenant-scoped server action to hydrate lead_notes for visible LeadTable rows
 * using idx_lead_notes_lead_id_created_at_desc (avoids browser RLS/anon glitches).
 */
export async function getLeadNotesBatch(leadIds = []) {
  try {
    const actor = await requireAuthenticatedUser();
    const scope = getTenantCompanyScope(actor);
    const uniqueIds = Array.from(new Set(
      (Array.isArray(leadIds) ? leadIds : [])
        .map(id => String(id || '').trim())
        .filter(Boolean)
    )).slice(0, 300);

    if (uniqueIds.length === 0) {
      return { success: true, map: {} };
    }

    const adminClient = getAdminClient();
    let verifiedIds = uniqueIds;

    if (!scope.isMaster) {
      let allowedIds = [];
      for (let i = 0; i < uniqueIds.length; i += 100) {
        const slice = uniqueIds.slice(i, i + 100);
        let q = adminClient.from('leads').select('id').in('id', slice);
        if (scope.tenantId && scope.companies.length > 0) {
          q = q.or(`tenant_id.eq.${scope.tenantId},our_company.in.(${scope.companies.map(c => JSON.stringify(c)).join(',')})`);
        } else if (scope.tenantId) {
          q = q.eq('tenant_id', scope.tenantId);
        } else if (scope.companies.length > 0) {
          q = q.in('our_company', scope.companies);
        } else {
          return { success: true, map: {} };
        }
        const { data: allowedRows, error: scopeErr } = await q;
        if (scopeErr) throw new Error(scopeErr.message);
        if (Array.isArray(allowedRows)) {
          allowedIds.push(...allowedRows.map(r => String(r.id)));
        }
      }
      verifiedIds = allowedIds;
    }

    if (verifiedIds.length === 0) {
      return { success: true, map: {} };
    }

    const map = {};
    const seenByLead = new Map();
    const chunkSize = 40;
    for (let i = 0; i < verifiedIds.length; i += chunkSize) {
      const chunkIds = verifiedIds.slice(i, i + chunkSize);
      for (let page = 0; page < 3; page++) {
        const { data: chunkNotes, error } = await adminClient
          .from('lead_notes')
          .select('id, lead_id, created_at, note_text, created_by')
          .in('lead_id', chunkIds)
          .order('created_at', { ascending: false })
          .range(page * 1000, (page + 1) * 1000 - 1);
        if (error) throw new Error(error.message);
        if (!Array.isArray(chunkNotes) || chunkNotes.length === 0) break;
        for (const n of chunkNotes) {
          if (!n?.lead_id) continue;
          const k = String(n.lead_id);
          if (!seenByLead.has(k)) seenByLead.set(k, new Set());
          const seen = seenByLead.get(k);
          const nk = n.id ? String(n.id) : `${n.created_at}_${n.note_text}`;
          if (seen.has(nk)) continue;
          seen.add(nk);
          if (!map[k]) map[k] = [];
          map[k].push(n);
        }
        if (chunkNotes.length < 1000) break;
      }
    }

    for (const k of Object.keys(map)) {
      map[k].sort((a, b) => (Date.parse(b.created_at || 0) || 0) - (Date.parse(a.created_at || 0) || 0));
    }

    return { success: true, map };
  } catch (err) {
    console.warn('getLeadNotesBatch warning:', err?.message || err);
    return { success: false, error: err?.message || 'Failed to load lead notes', map: {} };
  }
}

function canActorDeleteOrRestoreLeads(actor) {
  if (!actor) return false;
  if (actor.isMaster || actor.isAdmin) return true;
  const ma = actor.roleRow?.module_access || {};
  return Boolean(
    ma?.can_delete_leads === true ||
    ma?.report?.delete === true ||
    ma?.leads?.delete === true
  );
}

function getActorDisplayName(actor) {
  return String(
    actor?.roleRow?.emp_name ||
    actor?.name ||
    actor?.email?.split('@')[0] ||
    'User'
  ).trim();
}

function sanitizeLeadIdList(leadIds = []) {
  return Array.from(new Set(
    (Array.isArray(leadIds) ? leadIds : [])
      .map(id => String(id || '').trim())
      .filter(Boolean)
  ));
}

function buildLeadAuditSummary(verb, rows = []) {
  if (rows.length === 1) {
    const l = rows[0];
    const leadName = l.company || l.name || 'Unnamed Lead';
    const refId = l.lead_ref_id ? `Ref: ${l.lead_ref_id}` : `ID: ${String(l.id).slice(0, 8)}`;
    const contact = l.phone || l.email || '';
    return `${verb} lead: "${leadName}" (${refId}${contact ? `, Contact: ${contact}` : ''})`;
  }
  const preview = rows.slice(0, 10).map((l, idx) => {
    const leadName = l.company || l.name || 'Unnamed Lead';
    const refId = l.lead_ref_id ? `Ref: ${l.lead_ref_id}` : `ID: ${String(l.id).slice(0, 8)}`;
    return `${idx + 1}) "${leadName}" (${refId})`;
  });
  const extra = rows.length - 10;
  return `${verb} ${rows.length} lead(s): ${preview.join('; ')}${extra > 0 ? ` and ${extra} more` : ''}`;
}

async function resolveVerifiedScopedLeadRows(adminClient, scope, uniqueIds, selectCols, filterMode = 'all') {
  const verified = [];
  for (let i = 0; i < uniqueIds.length; i += 100) {
    const slice = uniqueIds.slice(i, i + 100);
    let q = adminClient.from('leads').select(selectCols).in('id', slice);
    if (filterMode === 'active') {
      q = q.is('registration_deleted_at', null);
    } else if (filterMode === 'archived') {
      q = q.not('registration_deleted_at', 'is', null);
    }
    if (!scope.isMaster) {
      if (scope.tenantId && scope.companies.length > 0) {
        q = q.or(`tenant_id.eq.${scope.tenantId},our_company.in.(${scope.companies.map(c => JSON.stringify(c)).join(',')})`);
      } else if (scope.tenantId) {
        q = q.eq('tenant_id', scope.tenantId);
      } else if (scope.companies.length > 0) {
        q = q.in('our_company', scope.companies);
      } else {
        return [];
      }
    }
    const { data, error } = await q;
    if (error) throw new Error(error.message || 'Failed to verify leads scope');
    if (Array.isArray(data) && data.length > 0) {
      verified.push(...data);
    }
  }
  return verified;
}

/**
 * Soft-delete (archive) one or more leads into SALES > New Lead Registration > Lead Deleted.
 * Runs via service_role after strict auth, delete permission, and tenant/company scoping
 * so browser `REVOKE DELETE FROM authenticated` remains 100% enforced.
 */
export async function archiveLeadsBatch(leadIds = [], reason = '') {
  try {
    const actor = await requireAuthenticatedUser({ allowCustomer: false });
    if (!canActorDeleteOrRestoreLeads(actor)) {
      return { success: false, error: 'Permission Denied: You do not have permission to delete leads.', archivedIds: [], archivedCount: 0, archivedRows: [] };
    }
    const cleanReason = String(reason || '').trim();
    if (cleanReason.length < 3 || cleanReason.length > 1000) {
      return { success: false, error: 'Please enter a deletion reason (3–1000 characters).', archivedIds: [], archivedCount: 0, archivedRows: [] };
    }
    const uniqueIds = sanitizeLeadIdList(leadIds);
    if (uniqueIds.length === 0) {
      return { success: false, error: 'No leads selected for deletion.', archivedIds: [], archivedCount: 0, archivedRows: [] };
    }

    const scope = getTenantCompanyScope(actor);
    const adminClient = getAdminClient();
    const verifiedRows = await resolveVerifiedScopedLeadRows(
      adminClient,
      scope,
      uniqueIds,
      'id, lead_ref_id, company, name, phone, email, city_name, state_name, status, our_company, tenant_id, registration_deleted_at',
      'active'
    );
    if (verifiedRows.length === 0) {
      return { success: false, error: 'No active permitted leads found to delete (they may already be deleted or outside your branch scope).', archivedIds: [], archivedCount: 0, archivedRows: [] };
    }

    const nowIso = new Date().toISOString();
    const actorLabel = getActorDisplayName(actor);
    const archivedIds = [];
    const archivedRows = [];

    for (let i = 0; i < verifiedRows.length; i += 100) {
      const chunkRows = verifiedRows.slice(i, i + 100);
      const chunkIds = chunkRows.map(r => r.id);
      const { data: updated, error: updateErr } = await adminClient
        .from('leads')
        .update({
          registration_deleted_at: nowIso,
          registration_deleted_by: actorLabel,
          registration_delete_reason: cleanReason,
          updated_at: nowIso
        })
        .in('id', chunkIds)
        .is('registration_deleted_at', null)
        .select('id, lead_ref_id, company, name, phone, city_name, state_name, status, our_company, registration_deleted_at, registration_deleted_by, registration_delete_reason, updated_at');

      if (updateErr) throw new Error(updateErr.message || 'Failed to move leads to Lead Deleted.');
      if (Array.isArray(updated)) {
        for (const r of updated) {
          archivedIds.push(r.id);
          if (archivedRows.length < 250) archivedRows.push(r);
        }
      }
    }

    if (archivedIds.length === 0) {
      return { success: false, error: 'Selected leads were already deleted in another session. Please refresh.', archivedIds: [], archivedCount: 0, archivedRows: [] };
    }

    try {
      const matchedRows = verifiedRows.filter(r => archivedIds.includes(r.id));
      await logAuditAction(
        archivedIds.length === 1 ? 'Delete Lead (Archive)' : 'Delete Leads (Archive)',
        `${buildLeadAuditSummary('Moved to Lead Deleted', matchedRows)} • Reason: ${cleanReason}`,
        { mode: 'soft_delete', count: archivedIds.length, reason: cleanReason, actor: actorLabel }
      );
    } catch (_) {}

    return {
      success: true,
      archivedIds,
      archivedCount: archivedIds.length,
      archivedRows,
      error: null
    };
  } catch (err) {
    console.error('archiveLeadsBatch error:', err?.message || err);
    return {
      success: false,
      error: err?.message || 'Could not move selected leads to Lead Deleted.',
      archivedIds: [],
      archivedCount: 0,
      archivedRows: []
    };
  }
}

/**
 * Restore one or more archived leads from SALES > New Lead Registration > Lead Deleted.
 */
export async function restoreArchivedLeadsBatch(leadIds = []) {
  try {
    const actor = await requireAuthenticatedUser({ allowCustomer: false });
    if (!canActorDeleteOrRestoreLeads(actor)) {
      return { success: false, error: 'Permission Denied: You do not have permission to restore deleted leads.', restoredIds: [], restoredCount: 0, restoredRows: [] };
    }
    const uniqueIds = sanitizeLeadIdList(leadIds);
    if (uniqueIds.length === 0) {
      return { success: false, error: 'No deleted leads selected to restore.', restoredIds: [], restoredCount: 0, restoredRows: [] };
    }

    const scope = getTenantCompanyScope(actor);
    const adminClient = getAdminClient();
    const verifiedRows = await resolveVerifiedScopedLeadRows(
      adminClient,
      scope,
      uniqueIds,
      'id, lead_ref_id, company, name, phone, email, status, our_company, registration_deleted_at',
      'archived'
    );
    if (verifiedRows.length === 0) {
      return { success: false, error: 'No deleted leads found in your scope to restore.', restoredIds: [], restoredCount: 0, restoredRows: [] };
    }

    const nowIso = new Date().toISOString();
    const actorLabel = getActorDisplayName(actor);
    const restoredIds = [];
    const restoredRows = [];

    for (let i = 0; i < verifiedRows.length; i += 100) {
      const chunkIds = verifiedRows.slice(i, i + 100).map(r => r.id);
      const { data: updated, error: updateErr } = await adminClient
        .from('leads')
        .update({
          registration_deleted_at: null,
          registration_deleted_by: null,
          registration_delete_reason: null,
          updated_at: nowIso
        })
        .in('id', chunkIds)
        .not('registration_deleted_at', 'is', null)
        .select('*');

      if (updateErr) throw new Error(updateErr.message || 'Failed to restore selected leads.');
      if (Array.isArray(updated)) {
        for (const r of updated) {
          restoredIds.push(r.id);
          if (restoredRows.length < 250) restoredRows.push(r);
        }
      }
    }

    if (restoredIds.length === 0) {
      return { success: false, error: 'Selected leads were already restored or removed in another session. Please refresh.', restoredIds: [], restoredCount: 0, restoredRows: [] };
    }

    try {
      const matchedRows = verifiedRows.filter(r => restoredIds.includes(r.id));
      await logAuditAction(
        restoredIds.length === 1 ? 'Restore Lead' : 'Restore Leads',
        buildLeadAuditSummary('Restored from Lead Deleted', matchedRows),
        { mode: 'restore', count: restoredIds.length, actor: actorLabel }
      );
    } catch (_) {}

    return {
      success: true,
      restoredIds,
      restoredCount: restoredIds.length,
      restoredRows,
      error: null
    };
  } catch (err) {
    console.error('restoreArchivedLeadsBatch error:', err?.message || err);
    return {
      success: false,
      error: err?.message || 'Could not restore deleted leads.',
      restoredIds: [],
      restoredCount: 0,
      restoredRows: []
    };
  }
}

/**
 * Permanently delete (purge) leads that are ALREADY inside Lead Deleted (`registration_deleted_at IS NOT NULL`).
 * Strictly Admin / Master Admin only, requires explicit confirmation === 'DELETE'.
 */
export async function permanentlyDeleteArchivedLeadsBatch(leadIds = [], confirmation = '') {
  try {
    const actor = await requireAuthenticatedUser({ allowCustomer: false });
    if (!(actor.isMaster || actor.isAdmin)) {
      return { success: false, error: 'Permission Denied: Only Admin can permanently delete leads from Lead Deleted.', deletedIds: [], deletedCount: 0 };
    }
    if (String(confirmation || '').trim().toUpperCase() !== 'DELETE') {
      return { success: false, error: 'Confirmation required: Please type DELETE to permanently delete leads.', deletedIds: [], deletedCount: 0 };
    }
    const uniqueIds = sanitizeLeadIdList(leadIds);
    if (uniqueIds.length === 0) {
      return { success: false, error: 'No deleted leads selected for permanent deletion.', deletedIds: [], deletedCount: 0 };
    }

    const scope = getTenantCompanyScope(actor);
    const adminClient = getAdminClient();
    const verifiedRows = await resolveVerifiedScopedLeadRows(
      adminClient,
      scope,
      uniqueIds,
      'id, lead_ref_id, company, name, phone, email, status, our_company, registration_delete_reason, registration_deleted_by, registration_deleted_at',
      'archived'
    );
    if (verifiedRows.length === 0) {
      return { success: false, error: 'No archived leads found in your scope. Only leads already in Lead Deleted can be permanently deleted.', deletedIds: [], deletedCount: 0 };
    }

    const actorLabel = getActorDisplayName(actor);
    try {
      await logAuditAction(
        verifiedRows.length === 1 ? 'Permanently Delete Lead' : 'Permanently Delete Leads',
        buildLeadAuditSummary('Permanently deleted from Lead Deleted', verifiedRows),
        {
          mode: 'permanent_delete',
          count: verifiedRows.length,
          actor: actorLabel,
          snapshots: verifiedRows.slice(0, 25).map(r => ({
            id: r.id,
            lead_ref_id: r.lead_ref_id || null,
            company: r.company || null,
            name: r.name || null,
            phone: r.phone || null,
            our_company: r.our_company || null,
            reason: r.registration_delete_reason || null
          }))
        }
      );
    } catch (_) {}

    const deletedIds = [];
    for (let i = 0; i < verifiedRows.length; i += 100) {
      const chunkIds = verifiedRows.slice(i, i + 100).map(r => r.id);
      try {
        await adminClient.from('lead_notes').delete().in('lead_id', chunkIds);
      } catch (_) {}

      const { data: removed, error: deleteErr } = await adminClient
        .from('leads')
        .delete()
        .in('id', chunkIds)
        .not('registration_deleted_at', 'is', null)
        .select('id');

      if (deleteErr) throw new Error(deleteErr.message || 'Failed to permanently delete leads.');
      if (Array.isArray(removed)) {
        deletedIds.push(...removed.map(r => r.id));
      }
    }

    if (deletedIds.length === 0) {
      return { success: false, error: 'Selected leads could not be permanently deleted (they may already be removed).', deletedIds: [], deletedCount: 0 };
    }

    return {
      success: true,
      deletedIds,
      deletedCount: deletedIds.length,
      error: null
    };
  } catch (err) {
    console.error('permanentlyDeleteArchivedLeadsBatch error:', err?.message || err);
    return {
      success: false,
      error: err?.message || 'Could not permanently delete leads.',
      deletedIds: [],
      deletedCount: 0
    };
  }
}
