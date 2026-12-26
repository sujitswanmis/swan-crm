'use server';

import { requireAuthenticatedUser, resolveScopedTenantId } from '@/lib/serverAuthGuard';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DEFAULT_TENANT_ID = '00000000-0000-0000-0000-000000000001';

async function runHeadCount(buildQuery) {
  try {
    const { count, error } = await buildQuery();
    if (error) return { count: null, error: error.message || 'Count failed' };
    return { count: Number.isSafeInteger(count) ? count : 0, error: null };
  } catch (err) {
    return { count: null, error: err?.message || 'Count failed' };
  }
}

/**
 * Lightweight, strictly read-only head:true cloud count check for top operational
 * CRM modules. Zero row downloads, zero mutations, strictly scoped to the
 * authenticated user's verified session, tenant, and module permissions.
 */
export async function getOperationalSyncCloudCounts({ tenantId = null } = {}) {
  try {
    const actor = await requireAuthenticatedUser({ allowCustomer: false });
    const db = actor.adminClient;
    const requestedUuid = tenantId && UUID_REGEX.test(String(tenantId).trim())
      ? String(tenantId).trim()
      : null;
    const scoped = resolveScopedTenantId(actor, requestedUuid || actor.tenantId || DEFAULT_TENANT_ID);
    const effectiveTenantId = UUID_REGEX.test(String(scoped || '')) ? String(scoped) : DEFAULT_TENANT_ID;
    const actorEmail = String(actor.user?.email || '').trim().toLowerCase();
    const ma = actor.roleRow?.module_access || {};
    const isPrivileged = Boolean(actor.isMaster || actor.isAdmin);

    const canDelegations = isPrivileged || ma.delegation?.view === true;
    const canChecklists = isPrivileged || ma.checklist?.view === true;
    const canTaskPlanner = isPrivileged || ma.task_planner?.view === true;
    const canParty = isPrivileged || ma.party?.view === true || ma.channel_ops?.view === true;
    const canRecruiter = isPrivileged || ma.recruiter?.view === true;
    const recruiterFullTenant = isPrivileged || Boolean(ma.recruiter?.is_manager);

    const [
      delegationsRes,
      taskPlannerRes,
      partyRes,
      recruiterPosRes,
      recruiterCandRes,
      checklistsRes
    ] = await Promise.all([
      canDelegations
        ? runHeadCount(() =>
            db.from('delegation_tasks')
              .select('id', { count: 'exact', head: true })
              .eq('tenant_id', effectiveTenantId)
          )
        : Promise.resolve({ count: null, error: null }),
      canTaskPlanner
        ? runHeadCount(() => {
            let q = db.from('task_planner_items')
              .select('id', { count: 'exact', head: true })
              .eq('tenant_id', effectiveTenantId);
            if (!actor.isMaster && actorEmail) {
              q = q.eq('employee_email', actorEmail);
            }
            return q;
          })
        : Promise.resolve({ count: null, error: null }),
      canParty
        ? runHeadCount(() =>
            db.from('party_master')
              .select('id', { count: 'exact', head: true })
              .eq('tenant_id', effectiveTenantId)
          )
        : Promise.resolve({ count: null, error: null }),
      canRecruiter
        ? runHeadCount(() =>
            db.from('recruitment_positions')
              .select('id', { count: 'exact', head: true })
              .eq('tenant_id', effectiveTenantId)
          )
        : Promise.resolve({ count: null, error: null }),
      canRecruiter
        ? runHeadCount(() =>
            db.from('recruitment_candidates')
              .select('id', { count: 'exact', head: true })
              .eq('tenant_id', effectiveTenantId)
          )
        : Promise.resolve({ count: null, error: null }),
      canChecklists
        ? runHeadCount(() =>
            db.from('checklist_templates')
              .select('id', { count: 'exact', head: true })
              .eq('tenant_id', effectiveTenantId)
              .eq('is_active', true)
          )
        : Promise.resolve({ count: null, error: null })
    ]);

    const recruiterCloudTotal =
      canRecruiter && recruiterPosRes.count !== null && recruiterCandRes.count !== null
        ? recruiterPosRes.count + recruiterCandRes.count
        : null;

    return {
      success: true,
      checkedAt: new Date().toISOString(),
      tenantId: effectiveTenantId,
      isMaster: Boolean(actor.isMaster),
      modules: {
        delegations: {
          allowed: canDelegations,
          cloudCount: delegationsRes.count,
          isExactScope: true,
          error: delegationsRes.error
        },
        task_planner: {
          allowed: canTaskPlanner,
          cloudCount: taskPlannerRes.count,
          isExactScope: true,
          error: taskPlannerRes.error
        },
        party: {
          allowed: canParty,
          cloudCount: partyRes.count,
          isExactScope: true,
          error: partyRes.error
        },
        recruiter: {
          allowed: canRecruiter,
          cloudCount: recruiterCloudTotal,
          positionsCount: recruiterPosRes.count,
          candidatesCount: recruiterCandRes.count,
          isExactScope: recruiterFullTenant,
          error: recruiterPosRes.error || recruiterCandRes.error
        },
        checklists: {
          allowed: canChecklists,
          cloudCount: checklistsRes.count,
          // checklist_cache stores expanded frequency slots (daily/weekly/monthly), not raw templates.
          isExactScope: false,
          unit: 'active templates',
          error: checklistsRes.error
        }
      }
    };
  } catch (err) {
    return {
      success: false,
      error: err?.message || 'Could not verify cloud sync counts.'
    };
  }
}
