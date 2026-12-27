import { ACCESS_MODES, PLAN_CYCLES, PLAN_FEATURES } from '../config/saasPlanCatalog.js';

const LEADS = 'LEADS_ONLY';
const CALL = 'CALLING_STANDALONE';
const COMBO = 'LEADS_WITH_CALLING';
const known = new Set(PLAN_FEATURES.map(item => item.code));
const covered = (plan, code) => plan?.access[code] === 'included';
const packSizes = [25, 10, 5, 1];

function check(value, message) {
  if (!value) throw new Error(message);
}
function whole(value, label, min = 0, max = 100000) {
  check(Number.isSafeInteger(value) && value >= min && value <= max, label + ' must be a whole number from ' + min + ' to ' + max + '.');
  return value;
}
function money(value, label) {
  check(Number.isFinite(value) && value >= 0 && value <= 100000000 && Math.abs(Math.round(value * 100) - value * 100) < 0.00001, 'Check ' + label + ' (up to two decimal places).');
  return Math.round(value * 100);
}
const rupees = paise => paise / 100;
export const formatINR = value => new Intl.NumberFormat('en-IN', {
  style: 'currency', currency: 'INR', minimumFractionDigits: Number.isInteger(value) ? 0 : 2,
}).format(value);

export function validatePlanCatalog(input) {
  check(Array.isArray(input?.plans) && input.plans.length > 0 && input.plans.length <= 100, 'Choose 1–100 plans.');
  const rates = {}, packs = {};
  for (const { code, label } of PLAN_FEATURES) rates[code] = whole(input.rates?.[code], label, 1);
  for (const size of [...packSizes, 'unlimited']) packs[size] = whole(input.packs?.[size], 'Branch pack ' + size, 1);
  check(rates[COMBO] >= Math.max(rates[LEADS], rates[CALL]) && rates[COMBO] <= rates[LEADS] + rates[CALL], 'Combo must be between the higher individual fee and the combined total.');
  check(rates.FULL >= rates.BASIC, 'Full Analytics must cover Basic pricing.');
  const ids = new Set(['custom', 'hybrid']), names = new Set(['custom', 'hybrid']);
  const plans = input.plans.map(plan => {
    const { id, status, visibility, trial, badge, branches } = plan;
    const name = typeof plan.name === 'string' ? plan.name.trim() : '';
    check(typeof id === 'string' && /^[a-z][a-z0-9_-]{0,47}$/.test(id) && !ids.has(id), 'Use a unique plan ID.');
    check(name && name.length <= 48 && !names.has(name.toLowerCase()), 'Use a unique plan name (1–48 characters).');
    ids.add(id);
    names.add(name.toLowerCase());
    check(['active', 'inactive', 'retired'].includes(status) && ['public', 'private'].includes(visibility), 'Invalid plan state.');
    check(typeof trial === 'boolean' && ['', 'Most popular', 'Recommended'].includes(badge), 'Invalid plan options.');
    if (branches !== null) whole(branches, 'Branches', 1);
    const access = {};
    for (const { code, label } of PLAN_FEATURES) {
      const mode = plan.access?.[code];
      check(ACCESS_MODES.includes(mode), 'Choose access for ' + label + ' in ' + name + '.');
      access[code] = mode;
    }
    check((access[COMBO] === 'included') === (access[LEADS] === 'included' && access[CALL] === 'included'), name + ' needs consistent Leads and Calling access.');
    check(access.GEO !== 'included' || access.ATTENDANCE === 'included', name + ' needs Attendance for Geo.');
    check(access.FULL !== 'included' || access.BASIC === 'included', name + ' needs Basic for Full Analytics.');
    return { id, name, rate: whole(plan.rate, 'Monthly fee', 1), branches, status, visibility, trial, badge, access };
  });
  return { plans, rates, packs, setup: whole(input.setup, 'Setup fee', 0, 1000000) };
}

// At each minimum capacity, keep the lowest-cost covering mix, including overbuy.
export function cheapestBranchPack(required, packs) {
  whole(required, 'Extra branches');
  const best = [{ amount: 0, slots: 0, previous: 0 }];
  for (let n = 1; n <= required; n++) {
    let winner = { amount: packs.unlimited, slots: Infinity };
    for (const size of packSizes) {
      const previous = Math.max(0, n - size);
      const amount = best[previous].amount + packs[size];
      const slots = best[previous].slots + size;
      if (amount < winner.amount || (amount === winner.amount && slots < winner.slots)) {
        winner = { amount, slots, size, previous };
      }
    }
    if (winner.slots === Infinity) return { amount: winner.amount, slots: null, mix: 'Unlimited' };
    best.push(winner);
  }
  const counts = {};
  for (let i = required; i > 0; i = best[i].previous) counts[best[i].size] = (counts[best[i].size] || 0) + 1;
  const mix = packSizes.filter(size => counts[size]).map(size => counts[size] + ' × ' + size).join(' + ');
  return { amount: best[required].amount, slots: best[required].slots, mix: mix || 'Included' };
}

export function calculatePlanQuote(input, options) {
  const { plans, rates, packs, setup } = validatePlanCatalog(input);
  const { planId, users, branches, months, quantities = {}, gst = 0, credit = 0, usage = 0,
    newAccounts = 0, days = 1, remaining = days, deal = null, priorTerm = 0 } = options;
  const plan = plans.find(item => item.id === planId);
  check(planId === 'custom' || plan?.status === 'active', 'Select an active plan or Custom.');
  const cycle = PLAN_CYCLES.find(item => item.months === months);
  check(cycle, 'Select a valid billing cycle.');
  whole(users, 'Users', 1);
  whole(branches, 'Branches', 1);
  whole(days, 'Term days', 1, Math.min(months * 31, 366));
  whole(remaining, 'Remaining days', 1, days);
  whole(newAccounts, 'New WhatsApp accounts', 0, 10000);
  check(gst === 0 || gst === 18, 'Select a valid tax preview.');
  check(quantities && typeof quantities === 'object' && !Array.isArray(quantities) && Object.keys(quantities).every(key => known.has(key)), 'Unknown extra.');
  const lines = [];
  const count = key => quantities[key] ?? 0;
  const available = key => covered(plan, key) ? users : count(key);
  const included = plan ? plan.branches : 1;
  const extra = included === null ? 0 : Math.max(0, branches - included);
  const pack = cheapestBranchPack(extra, packs);
  if (plan) lines.push({ label: plan.name + ' seats', quantity: users, rate: plan.rate, amount: users * plan.rate });
  if (extra) lines.push({ label: 'Branches (' + pack.mix + ')', quantity: 1, rate: pack.amount, amount: pack.amount });
  let paidModule = false;
  for (const { code, label, unit, kind } of PLAN_FEATURES) {
    const quantity = whole(count(code), label, 0, unit === 'company' ? 1 : users);
    if (!quantity || covered(plan, code)) continue;
    check(!plan || plan.access[code] === 'addon', label + ' is unavailable as an add-on.');
    let rate = rates[code];
    if ([LEADS, CALL, COMBO].includes(code)) {
      const other = covered(plan, LEADS) ? LEADS : covered(plan, CALL) ? CALL : null;
      if (code === COMBO) check(plan?.access[LEADS] !== 'locked' && plan?.access[CALL] !== 'locked', 'Combo requires Leads and Calling.');
      if (other && plan.access[COMBO] === 'addon') rate = rates[COMBO] - rates[other];
    }
    if (code === 'FULL' && covered(plan, 'BASIC')) rate -= rates.BASIC;
    if (kind === 'module') paidModule = true;
    lines.push({ label, quantity, rate, amount: rate * quantity });
  }
  check(plan || paidModule, 'Choose a paid module for Custom.');
  check(count(LEADS) + count(CALL) + count(COMBO) <= users, 'Count shared Leads and Calling seats in the combo only.');
  check(count('BASIC') + count('FULL') <= users, 'Use separate analytics seat groups.');
  check(available('GEO') <= available('ATTENDANCE'), 'Geo needs an Attendance licence for each user.');
  check(!newAccounts || available('WHATSAPP_OFFICIAL') > 0, 'Select WhatsApp before adding setup.');
  const monthly = lines.reduce((sum, line) => sum + line.amount, 0);
  const gross = monthly * months * 100;
  const discount = deal === null ? monthly * months * cycle.discount : 0;
  const term = deal === null ? gross - discount : money(deal, 'negotiated term amount');
  const previous = money(priorTerm, 'previous full-term recurring amount');
  check(previous <= term, 'This change reduces the fee. Review credit or schedule it at renewal.');
  // Keep whole paise even when a large multi-seat quote times days exceeds Number precision.
  const recurring = Number((BigInt(term - previous) * BigInt(remaining) + BigInt(Math.floor(days / 2))) / BigInt(days));
  const oneTime = newAccounts * setup * 100;
  const beforeCredit = recurring + oneTime + money(usage, 'usage');
  const creditPaise = money(credit, 'credit');
  check(creditPaise <= beforeCredit, 'Credit exceeds the quote. Review the excess separately.');
  const net = beforeCredit - creditPaise;
  const tax = Number((BigInt(net) * BigInt(gst) + 50n) / 100n);
  return {
    name: plan?.name || 'Custom', cycle: cycle.name, users, branches, included, pack, lines, monthly,
    gross: rupees(gross), discount: rupees(discount), term: rupees(term), priorTerm, recurring: rupees(recurring),
    setup: rupees(oneTime), usage, credit, net: rupees(net), tax: rupees(tax), total: rupees(net + tax),
  };
}

/**
 * M3 integer-paise adapter over the single M1 pricing engine.
 * Prevents duplicate pricing logic while guaranteeing paise-safe checkout math.
 */
export function calculatePlanQuotePaise(input, options) {
  const quote = calculatePlanQuote(input, { ...options, gst: 0, credit: 0 });
  const toPaise = value => Math.round(Number(value || 0) * 100);
  const creditPaise = options.creditPaise !== undefined ? options.creditPaise : toPaise(options.credit || 0);
  const beforeCreditPaise = toPaise(quote.recurring) + toPaise(quote.setup) + toPaise(quote.usage);
  check(Number.isSafeInteger(creditPaise) && creditPaise >= 0 && creditPaise <= beforeCreditPaise, 'Credit exceeds the quote.');
  return {
    ...quote,
    monthlyPaise: toPaise(quote.monthly),
    grossPaise: toPaise(quote.gross),
    discountPaise: toPaise(quote.discount),
    termPaise: toPaise(quote.term),
    priorTermPaise: toPaise(quote.priorTerm),
    recurringPaise: toPaise(quote.recurring),
    setupPaise: toPaise(quote.setup),
    usagePaise: toPaise(quote.usage),
    creditPaise,
    taxablePaise: beforeCreditPaise - creditPaise,
    linesPaise: quote.lines.map(line => ({
      ...line,
      ratePaise: toPaise(line.rate),
      amountPaise: toPaise(line.amount),
    })),
  };
}

// M1 preview only. This must never be used to grant an employee a permission.
export function previewPlanAccess(plan) {
  const has = code => covered(plan, code);
  const pipelines = [
    ['LEADS_ONLY', 'Leads', '01–08'], ['PARTY_MASTER', 'Party', 'S00–S08'],
    ['DAILY_ORDER_FOLLOWUP', 'Orders', 'S01–S13'], ['COMPLAINT_MANAGEMENT', 'Complaints', 'C01–C06'],
    ['RECRUITER', 'Recruiter', 'S00–S12'],
  ];
  const modules = pipelines.filter(([key]) => has(key));
  const dashboards = modules.filter(([code]) => code !== 'COMPLAINT_MANAGEMENT').map(([, name]) => name);
  if (has('ATTENDANCE') || has('PAYROLL_SALARY')) dashboards.push('HR');
  return [
    ['Attendance', !has('ATTENDANCE') ? 'Not included' : has('FIELD_FORCE') ? 'Live' : has('GEO') ? 'Geo' : 'Normal'],
    ['Analytics', has('FULL') ? 'Full + team scorecard' : has('BASIC') ? 'Basic' : 'Not included'],
    ['All stages', modules.map(([,name]) => name).join(', ') || 'None'],
    ['Separate stages', has('STAGES') && modules.length ? modules.map(([,name,range]) => name + ' ' + range).join(', ') : 'None'],
    ['Dashboards', has('DASHBOARDS') && dashboards.length ? dashboards.join(', ') : 'None'],
    ['Administration', ['ROLES','HIERARCHY','AUDIT'].filter(has).map(key => PLAN_FEATURES.find(f => f.code === key).label).join(', ') || 'Basic user management'],
  ];
}

// Only compare plans that preserve the selected base coverage. Never downgrade
// an existing full licence to a read-only or limited feature to claim a saving.
export function comparePlanQuotes(catalog, options) {
  if (options.deal != null) return [];
  const current = catalog.plans.find(plan => plan.id === options.planId);
  return catalog.plans.flatMap(plan => {
    if (plan.status !== 'active' || plan.visibility !== 'public' || plan.id === current?.id) return [];
    if (current && PLAN_FEATURES.some(({ code }) => {
      const mode = current.access[code];
      return ['included', 'limited', 'read_only'].includes(mode) && !covered(plan, code) && plan.access[code] !== mode;
    })) return [];
    try {
      const quote = calculatePlanQuote(catalog, { ...options, planId: plan.id });
      return [{ id: plan.id, ...quote }];
    } catch {
      return []; // Requested extras are unavailable on this plan.
    }
  }).sort((a, b) => a.total - b.total);
}
