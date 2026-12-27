'use server';

import { createClient } from '@supabase/supabase-js';
import { requireSaasMaster, SAAS_UUID } from '@/lib/saasAccess';
import { validatePlanCatalog, calculatePlanQuote } from '@/lib/saasPlanPricing';

async function master() {
  const client = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const actor = await requireSaasMaster(client);
  if (actor.master !== true || !actor.user?.id) throw new Error('Master Admin required.');
  return { client, userId: actor.user.id };
}

function failure(error) {
  if (['PGRST205', 'PGRST202', '42P01', '42883'].includes(error?.code)) {
    return { success: false, missing: true, error: 'Migration 81 is pending. Preview only. No changes saved.' };
  }
  if (error?.code === 'P0001') return { success: false, conflict: true, error: error.message };
  return { success: false, error: 'Could not access the plan catalog. Check your Master Admin session and retry.' };
}

export async function readPlanCatalog(since = 0, requestedRevision = null) {
  try {
    const { client, userId } = await master();
    if (![since, requestedRevision ?? 0].every(v => Number.isSafeInteger(v) && v >= 0)) {
      return { success: false, error: 'Invalid catalog revision.' };
    }
    const columns = 'revision,operation,created_at,effective_at';
    let query = client.from('saas_plan_versions').select(columns + ',catalog');
    query = requestedRevision ? query.eq('revision', requestedRevision) : query.gt('revision', since);
    const { data: record, error } = await query.order('revision', { ascending: false }).limit(1).maybeSingle();
    if (error) return { ...failure(error), userId };
    if (!record) return { success: true, userId, record: null, history: [] };
    if (requestedRevision) return { success: true, userId, record, history: [] };
    const history = await client.from('saas_plan_versions').select(columns)
      .gt('revision', since).order('revision', { ascending: false }).limit(25);
    if (history.error) return failure(history.error);
    return { success: true, userId, record, history: history.data };
  } catch (error) {
    return failure(error);
  }
}

export async function savePlanCatalog(request) {
  try {
    const { client, userId } = await master();
    if (request?.actor !== userId || !SAAS_UUID.test(request.requestId) ||
        !['draft', 'publish'].includes(request.operation) ||
        !Number.isSafeInteger(request.expected) || request.expected < 0) {
      return { success: false, error: 'Invalid request or account changed. Reopen plan management.' };
    }
    const effective = request.effective || null;
    if (effective && (request.operation !== 'publish' || typeof effective !== 'string' ||
        !/^\d{4}-\d\d-\d\dT\d\d:\d\d:00\+05:30$/.test(effective) || !Number.isFinite(Date.parse(effective)))) {
      return { success: false, error: 'Choose a valid effective date in IST.' };
    }
    const catalog = validatePlanCatalog(request.catalog);
    const { data, error } = await client.rpc('saas_save_plan_catalog', {
      p_actor: userId, p_request: request.requestId, p_expected: request.expected,
      p_operation: request.operation, p_catalog: catalog, p_effective: effective,
    });
    return error ? failure(error) : { success: true, revision: data };
  } catch (error) {
    return failure(error);
  }
}

export async function verifyPlanQuote(revision, options) {
  if (!Number.isSafeInteger(revision) || revision < 1) return { success: false, error: 'Save a draft first.' };
  const result = await readPlanCatalog(0, revision);
  if (!result.success || !result.record) return { success: false, error: result.error || 'Version unavailable.' };
  try {
    return { success: true, quote: calculatePlanQuote(result.record.catalog, options) };
  } catch {
    return { success: false, error: 'Invalid quote for the saved version.' };
  }
}
