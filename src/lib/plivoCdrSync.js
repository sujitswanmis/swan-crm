import 'server-only';
import { createHash, randomUUID } from 'node:crypto';
import { getWorkspaceTelephonyConfig } from '@/utils/telephonyConfig';

const DAY = 86400000;
const IST = 19800000;
const OVERLAP = 15 * 60000;
const PAGE = 20;
const iso = ms => new Date(ms).toISOString();
const providerTime = ms => iso(ms).slice(0, 19).replace('T', ' ');
const midnight = ms => Math.floor((ms + IST) / DAY) * DAY - IST;
const failure = (code, status = 503) => Object.assign(new Error(code), { code, status });
const dbData = ({ data, error }) => {
  if (error) throw failure(['PGRST202', 'PGRST205', '42P01'].includes(error.code) ? 'setup_required' : 'storage_error');
  return data;
};

export function accountKey(authId) {
  if (!authId) throw failure('missing_account');
  return createHash('sha256').update(authId).digest('hex');
}

export function canSyncCdr({ master, role }) {
  return master === true || (String(role.role).toLowerCase() === 'admin'
    && role.module_access?.calladmin?.sub_items?.calllogs?.edit !== false);
}

export async function cdrAccess(context) {
  const { db, company, tenantId, master, role } = context;
  if (!tenantId || !company) throw failure('scope_required', 403);
  const config = await getWorkspaceTelephonyConfig(company, tenantId);
  if (!config.isSwan) throw failure('access_denied', 403);
  const access = role.module_access || {};
  const all = master || ['admin', 'superadmin'].includes(String(role.role).toLowerCase())
    || access.assigned_branch_scope === 'ALL';
  let branches = null;
  if (!all) {
    const codes = new Set([role.branch_code, ...(Array.isArray(access.assigned_branch_codes) ? access.assigned_branch_codes : []),
      ...(Array.isArray(access.assigned_branches) ? access.assigned_branches : [])].filter(Boolean));
    const list = dbData(await db.from('tenant_branches').select('id,branch_code').eq('tenant_id', tenantId));
    branches = list.filter(b => codes.has(b.branch_code) || codes.has(b.id)).map(b => String(b.id)).sort();
    if (!branches.length) throw failure('access_denied', 403);
  }
  return { account: accountKey(config.authId), tenantId, branches, canSync: canSyncCdr(context) };
}

function windowFor(start, end) {
  return { start, end, offset: 0 };
}

// Windows are fixed while paginating. Use exclusive endpoints and IST midnights.
// Keep a separate cursor for each activity so a long import cannot starve new calls.
export function nextWindow(progress, now, kind) {
  const today = midnight(now);
  const oldest = midnight(now - 89 * DAY);
  const pending = progress[kind];
  if (pending && pending.start >= oldest) return pending;
  if (kind === 'recent') {
    const start = Math.max(oldest, (progress.through || now) - OVERLAP);
    return windowFor(start, Math.min(start + DAY, now));
  }
  if (kind === 'daily') {
    if (progress.checkedDay === today) return null;
    return windowFor(today - DAY, today);
  }
  const end = progress.before ?? now;
  if (end <= oldest) return null;
  return windowFor(Math.max(oldest, midnight(end - 1)), end);
}

function providerDate(value) {
  if (!value) return null;
  const stamp = String(value).replace(' ', 'T');
  if (!/(Z|[+-]\d\d:?\d\d)$/i.test(stamp) || !Number.isFinite(Date.parse(stamp))) throw failure('invalid_provider_data');
  return iso(Date.parse(stamp));
}

export function normalizeRows(objects, currency) {
  const unique = new Map();
  for (const c of objects) {
    if (!c?.call_uuid || !c.end_time) throw failure('invalid_provider_data');
    const unit = String(c.currency || currency || '').trim().toUpperCase();
    unique.set(c.call_uuid, {
      call_uuid: c.call_uuid, parent_call_uuid: c.parent_call_uuid || null,
      from_number: c.from_number, to_number: c.to_number, call_direction: c.call_direction,
      initiation_time: providerDate(c.initiation_time), answer_time: providerDate(c.answer_time),
      end_time: providerDate(c.end_time), call_duration: c.call_duration ?? null,
      bill_duration: c.bill_duration ?? c.billed_duration ?? null,
      hangup_cause_name: c.hangup_cause_name, hangup_source: c.hangup_source,
      total_amount: c.total_amount ?? null, currency: /^[A-Z]{3}$/.test(unit) ? unit : null
    });
  }
  return [...unique.values()];
}

async function getBatch(config, window, timeout) {
  const url = new URL(`https://api.plivo.com/v1/Account/${encodeURIComponent(config.authId)}/Call/`);
  url.search = new URLSearchParams({
    limit: String(PAGE), offset: String(window.offset),
    end_time__gte: providerTime(window.start), end_time__lt: providerTime(window.end)
  });
  const auth = Buffer.from(`${config.authId}:${config.authToken}`).toString('base64');
  const response = await fetch(url, {
    headers: { Authorization: `Basic ${auth}` }, cache: 'no-store', redirect: 'error',
    signal: AbortSignal.timeout(timeout)
  });
  if (!response.ok) throw failure(response.status === 429 ? 'provider_busy' : 'provider_error');
  const data = await response.json();
  if (!Array.isArray(data.objects) || data.objects.length > PAGE || !data.meta
      || (data.meta.next && !data.objects.length)) throw failure('invalid_provider_data');
  const next = Boolean(data.meta.next) || Number(data.meta.total_count) > window.offset + data.objects.length;
  if (next && !data.objects.length) throw failure('invalid_provider_data');
  return { rows: normalizeRows(data.objects, process.env.PLIVO_CDR_CURRENCY), count: data.objects.length, next };
}

export async function syncPlivoCdr(db, { manual = false, expectedAccount } = {}) {
  const config = await getWorkspaceTelephonyConfig('', null);
  const account = accountKey(config.authId);
  if (!config.isSwan || !config.authToken || (expectedAccount && account !== expectedAccount)) throw failure('missing_account');
  const lock = randomUUID();
  const key = { p_account: account, p_lock: lock };
  const state = dbData(await db.rpc('claim_plivo_cdr_sync', key));
  if (state == null) return { status: 'running' };
  const now = Math.floor(Date.now() / 1000) * 1000;
  const deadline = Date.now() + (manual ? 11500 : 39000);
  const progress = { ...state };
  let errorCode = null;
  let batches = 0;
  const completed = new Set();
  try {
    while (batches < (manual ? 5 : 30) && deadline - Date.now() >= 1500) {
      // Yesterday can also be the next history window. Finish it once, then
      // advance both cursors instead of fetching every page twice.
      const dailyCoversHistory = progress.before === midnight(now) && !progress.history
        && progress.checkedDay !== midnight(now);
      const order = !dailyCoversHistory && (progress.before == null || progress.turn === 'history')
        ? ['history', 'daily'] : ['daily', 'history'];
      const kind = ['recent', ...order].find(k => !completed.has(k) && nextWindow(progress, now, k));
      if (!kind) break;
      const range = nextWindow(progress, now, kind);
      const batch = await getBatch(config, range, Math.min(9000, deadline - Date.now()));
      let success = null;
      if (batch.next) {
        progress[kind] = { ...range, offset: range.offset + batch.count };
      } else {
        progress[kind] = null;
        if (kind === 'recent') {
          progress.through = range.end;
          success = iso(range.end);
          completed.add(kind);
        } else if (kind === 'daily') {
          progress.checkedDay = range.end;
          if (progress.before === range.end && !progress.history) progress.before = range.start;
          completed.add(kind);
        } else {
          progress.before = range.start;
          if (range.end === midnight(now)) progress.checkedDay = range.end;
        }
      }
      if (kind !== 'recent') progress.turn = kind === 'history' ? 'daily' : 'history';
      dbData(await db.rpc('save_plivo_cdr_batch', {
        ...key, p_rows: batch.rows, p_progress: { ...progress }, p_success: success
      }));
      batches++;
    }
    return { status: progress.recent || progress.through < now ? 'pending' : 'synced', batches };
  } catch (err) {
    errorCode = err.name === 'TimeoutError' ? 'provider_timeout'
      : ['storage_error', 'setup_required', 'provider_busy', 'invalid_provider_data'].includes(err.code) ? err.code : 'provider_error';
    throw failure(errorCode);
  } finally {
    dbData(await db.rpc('finish_plivo_cdr_sync', { ...key, p_error: errorCode }));
  }
}

function dateBound(raw, exclusive) {
  if (!raw) return null;
  if (!/(Z|[+-]\d\d:\d\d)$/i.test(raw) || !Number.isFinite(Date.parse(raw))) throw failure('invalid_dates', 400);
  return iso(Date.parse(raw) + (exclusive ? 1000 : 0));
}

export async function readPlivoCdr(context, params) {
  const { account, tenantId, branches, canSync } = await cdrAccess(context);
  const { db } = context;
  const state = dbData(await db.from('plivo_cdr_sync_state')
    .select('last_success,locked_until,progress,error_code,revision').eq('account_key', account).maybeSingle());
  const now = Date.now();
  const progress = state?.progress || {};
  const sync = {
    canSync, lastSuccess: state?.last_success || null,
    status: Date.parse(state?.locked_until) > now ? 'running' : state?.error_code ? 'failed'
      : (!state?.last_success || progress.recent || now - Date.parse(state.last_success) > 900000) ? 'pending' : 'synced',
    importing: Boolean(nextWindow(progress, now, 'history')),
    historyFrom: progress.before ? iso(progress.before) : null
  };
  const offset = Math.max(0, Math.min(10000000, parseInt(params.get('offset'), 10) || 0));
  const limit = Math.max(1, Math.min(500, parseInt(params.get('limit'), 10) || 500));
  const args = {
    p_account: account, p_tenant: tenantId, p_branches: branches,
    p_start: dateBound(params.get('start_date'), false), p_end: dateBound(params.get('end_date'), true),
    p_search: (params.get('search') || '').trim().slice(0, 120), p_offset: offset, p_limit: limit
  };
  const snapshot = accountKey(JSON.stringify([account, tenantId, branches, context.user.id, state?.revision || 0]));
  const revision = accountKey(JSON.stringify([args, snapshot]));
  if (params.get('revision') === revision) return { unchanged: true, revision, sync };
  const result = dbData(await db.rpc('read_plivo_cdr', args));
  return { ...result, revision, snapshot, sync, hasMore: offset + result.calls.length < result.total };
}

export function cdrError(error) {
  const messages = {
    setup_required: 'Plivo CDR storage is not ready. Apply the CDR migration first.',
    provider_busy: 'Plivo is busy. Sync will retry on the next run.',
    provider_timeout: 'Plivo timed out. Saved calls are still available.',
    invalid_dates: 'Check the date range.'
  };
  if ([401, 403].includes(error.status)) return 'Access to this workspace’s Plivo CDR is unavailable.';
  return messages[error.code] || 'CDR sync or storage is unavailable. Please retry.';
}
