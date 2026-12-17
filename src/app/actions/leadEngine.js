'use server';

import { createClient as createSupabaseClient } from '@supabase/supabase-js';
import { requireAuthenticatedUser, requireAdminUser } from '@/lib/serverAuthGuard';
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
    .neq('status', 'DRAFT');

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
