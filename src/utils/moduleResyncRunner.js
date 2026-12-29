'use client';

// ============================================================================
// Standalone Background Module Resync Runner for Offline Sync Center
// ----------------------------------------------------------------------------
// Uses dynamic imports so initial bundle stays zero-overhead and no locked
// module file needs modification. Each module resyncs ONLY when requested.
// ============================================================================

async function findExistingRecruiterScope(userId, tenantId) {
  if (typeof window === 'undefined' || !window.indexedDB || typeof window.indexedDB.databases !== 'function') {
    return null;
  }
  try {
    const list = await window.indexedDB.databases();
    if (!(list || []).some((d) => d?.name === 'supuja_recruiter_cache')) {
      return null;
    }
  } catch {
    return null;
  }

  return new Promise((resolve) => {
    let settled = false;
    let dbHandle = null;
    const finish = (val) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (dbHandle) {
        try { dbHandle.close(); } catch {}
        dbHandle = null;
      }
      resolve(val);
    };
    const timer = setTimeout(() => finish(null), 2500);

    try {
      const req = window.indexedDB.open('supuja_recruiter_cache');
      req.onupgradeneeded = () => {
        try { req.transaction?.abort(); } catch {}
      };
      req.onerror = () => finish(null);
      req.onblocked = () => finish(null);
      req.onsuccess = () => {
        dbHandle = req.result;
        if (!Array.from(dbHandle.objectStoreNames || []).includes('sync')) {
          return finish(null);
        }
        let best = null;
        try {
          const tx = dbHandle.transaction('sync', 'readonly');
          const curReq = tx.objectStore('sync').openCursor();
          curReq.onsuccess = (ev) => {
            const cur = ev.target.result;
            if (!cur) return;
            const rawKey = String(cur.value?.scope || cur.key || '');
            try {
              const parsed = JSON.parse(rawKey);
              if (
                Array.isArray(parsed) &&
                parsed[0] === userId &&
                parsed[1] === tenantId
              ) {
                const ts = Number(cur.value?.syncedAt || cur.value?.updatedAt) ||
                  Date.parse(cur.value?.syncedAt || cur.value?.updatedAt || '') || 0;
                if (!best || ts >= best.ts) {
                  best = {
                    scopeKey: rawKey,
                    filter: parsed[2] || 'All',
                    ts
                  };
                }
              }
            } catch {}
            cur.continue();
          };
          tx.oncomplete = () => finish(best);
          tx.onerror = () => finish(best);
          tx.onabort = () => finish(best);
        } catch {
          finish(null);
        }
      };
    } catch {
      finish(null);
    }
  });
}

/**
 * Background resync for a single operational module from Cloud -> LocalDB.
 * Returns { success: boolean, moduleId, count?: number, triggeredAsync?: boolean, error?: string }
 */
export async function resyncSingleOperationalModule(moduleId, ctx = {}) {
  const {
    userId = '',
    userEmail = '',
    tenantId = '',
    userCompany = '',
    userRole = '',
    adminCompanyFilter = 'All',
    moduleAccess = {},
    isMasterAdmin = false,
    onSyncLeads = null
  } = ctx || {};

  try {
    if (moduleId === 'leads') {
      if (typeof onSyncLeads === 'function') {
        onSyncLeads();
      } else if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('crm_force_full_sync'));
      }
      return { success: true, moduleId: 'leads', triggeredAsync: true };
    }

    if (moduleId === 'party') {
      const [{ createPartyWorkspaceScope, fetchPartyWorkspaceResource, invalidatePartyWorkspace }, { getPartyWorkspaceData }] =
        await Promise.all([
          import('@/utils/partyWorkspaceCache'),
          import('@/app/actions/partyWorkspaceData')
        ]);
      const scope = createPartyWorkspaceScope({
        tenantId,
        company: userCompany || '',
        userId,
        userEmail,
        userRole: userRole || '',
        moduleAccess: moduleAccess || {}
      });
      if (!scope) {
        return { success: false, moduleId: 'party', error: 'Party workspace scope unavailable.' };
      }
      invalidatePartyWorkspace(scope, 'sync_center');
      const data = await fetchPartyWorkspaceResource(scope, 'parties', async () => {
        const res = await getPartyWorkspaceData(tenantId, 'parties', userCompany || null);
        if (!res?.success) throw new Error(res?.error || 'Party resync failed');
        return res.data || [];
      });
      return { success: true, moduleId: 'party', count: Array.isArray(data) ? data.length : 0 };
    }

    if (moduleId === 'delegations') {
      const [{ getDelegatedTasks }, { saveDelegationTasksLocally }] = await Promise.all([
        import('@/app/actions/delegationTask'),
        import('@/utils/offlineSync')
      ]);
      const res = await getDelegatedTasks({
        userEmail,
        viewType: 'all',
        status: 'ALL',
        priority: 'ALL',
        search: '',
        tenantId
      });
      if (!res?.success) throw new Error(res?.error || 'Delegations resync failed');
      const rows = Array.isArray(res.data) ? res.data : [];
      await saveDelegationTasksLocally(rows, userEmail);
      return { success: true, moduleId: 'delegations', count: rows.length };
    }

    if (moduleId === 'task_planner') {
      const [{ syncTaskPlannerDelta }, { getTaskPlannerScopeKey, saveTaskPlannerItemsToCache }] = await Promise.all([
        import('@/app/actions/taskPlanner'),
        import('@/utils/taskPlannerLocalDb')
      ]);
      const res = await syncTaskPlannerDelta({
        tenantId,
        employeeEmail: isMasterAdmin ? '' : userEmail,
        lastSyncedAt: null
      });
      if (!res?.success) throw new Error(res?.error || 'Task Planner resync failed');
      const scopeKey = getTaskPlannerScopeKey(tenantId, isMasterAdmin ? 'all' : userEmail);
      const changes = Array.isArray(res.changes) ? res.changes : [];
      await saveTaskPlannerItemsToCache(changes, scopeKey, res.serverTimestamp || new Date().toISOString(), true);
      return { success: true, moduleId: 'task_planner', count: changes.length };
    }

    if (moduleId === 'recruiter') {
      const { recruiterScopeKey, syncRecruiterRecords, notifyRecruiterSync } = await import('@/utils/recruiterLocalDb');
      const existing = await findExistingRecruiterScope(userId, tenantId);
      const filter = existing?.filter || adminCompanyFilter || 'All';
      const targetScopeKey = existing?.scopeKey || recruiterScopeKey({
        userId,
        tenantId,
        filter,
        permissions: ''
      });
      if (!targetScopeKey) {
        return { success: false, moduleId: 'recruiter', error: 'Recruiter scope unavailable.' };
      }
      const rows = await syncRecruiterRecords(targetScopeKey, { userId, tenantId, filter });
      notifyRecruiterSync({ tenantId });
      const total = (rows?.positions?.length || 0) + (rows?.candidates?.length || 0);
      return { success: true, moduleId: 'recruiter', count: total };
    }

    if (moduleId === 'checklists') {
      const [{ getEmployeeChecklistDashboard }, { saveChecklistsLocally }] = await Promise.all([
        import('@/app/actions/checklist'),
        import('@/utils/offlineSync')
      ]);
      const res = await getEmployeeChecklistDashboard({
        employeeEmail: userEmail,
        frequency: 'DAILY',
        targetDate: new Date(),
        tenantId
      });
      if (!res?.success) throw new Error(res?.error || 'Checklists resync failed');
      const rows = Array.isArray(res.data) ? res.data : [];
      await saveChecklistsLocally(rows, userEmail);
      return { success: true, moduleId: 'checklists', count: rows.length };
    }

    return { success: false, moduleId, error: 'Unsupported module for background resync.' };
  } catch (err) {
    return {
      success: false,
      moduleId,
      error: err?.message || 'Resync failed. Please try again.'
    };
  }
}
