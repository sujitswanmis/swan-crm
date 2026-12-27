import { calculatePlanQuote, validatePlanCatalog } from './saasPlanPricing.js';

export const billingRoles = ['admin','tenant_admin','superadmin'];
export function canOpenBilling(role, access) {
  const flag = access?.settings?.sub_items?.subscription_billing;
  const normalized = String(role || '').trim().toLowerCase();
  if (normalized === 'tenant_admin' && access?.settings?.view !== true && access?.settings !== true) return false;
  return billingRoles.includes(normalized) &&
    (flag === undefined || flag?.view === true || flag === true);
}

export function tenantCatalog(source) {
  const result = validatePlanCatalog(source);
  result.plans = result.plans.filter(p => p.status === 'active' && p.visibility === 'public');
  return result;
}

const istDay = value => Math.floor((Date.parse(value) + 19800000) / 86400000);
export function tenantQuote(catalog, selection, workspace, now = new Date()) {
  const { planId, users, branches, months, quantities = {}, newAccounts = 0, timing = 'renewal' } = selection;
  if (!['renewal','now'].includes(timing)) throw new Error('Select a valid start date.');
  const options = { planId, users, branches, months, quantities, newAccounts, timing };
  const terms = {};
  if (timing === 'now') {
    if (!workspace || months !== workspace.months || users < workspace.users ||
        !Number.isFinite(workspace.term) || Date.parse(workspace.start) > +now || Date.parse(workspace.end) <= +now)
      throw new Error('For mid-cycle changes keep the paid cycle and existing seats.');
    const lastDay = istDay(new Date(Date.parse(workspace.end) - 1).toISOString());
    terms.days = lastDay - istDay(workspace.start) + 1;
    terms.remaining = lastDay - istDay(now.toISOString()) + 1;
    terms.priorTerm = workspace.term;
  }
  const quote = calculatePlanQuote(tenantCatalog(catalog), { ...options, ...terms });
  return { options, quote, ...terms };
}

export function mergeHistory(previous = [], delta = []) {
  const rows = new Map(previous.map(row => [row.request_id,row]));
  for (const row of delta) rows.set(row.request_id,row);
  return [...rows.values()].sort((a,b) => b.created_at.localeCompare(a.created_at)).slice(0,200);
}

export function displayDate(value) {
  return value ? new Date(value).toLocaleDateString('en-IN',{timeZone:'Asia/Kolkata',day:'numeric',month:'short',year:'numeric'}) : '—';
}
