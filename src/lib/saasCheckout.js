import { PLAN_CYCLES, PLAN_FEATURES } from '@/config/saasPlanCatalog';
import { calculatePlanQuotePaise, cheapestBranchPack, validatePlanCatalog } from '@/lib/saasPlanPricing';
import {
  addMonthsIST,
  assertPaise,
  calculateGstPaise,
  computeIstTermDays,
  paiseToRupees,
  proratePaise,
  rupeesToPaise,
  stableQuoteFingerprint,
} from '@/lib/saasMoney';

export const QUOTE_TTL_MINUTES = 30;
export const CHECKOUT_PURCHASE_KINDS = new Set([
  'NEW_SUBSCRIPTION', 'RENEWAL', 'PLAN_UPGRADE', 'SCHEDULED_DOWNGRADE',
  'ADD_USERS', 'ADD_MODULES', 'ADD_BRANCH_PACK', 'CUSTOM_PLAN', 'HYBRID_PLAN',
  'CYCLE_CONVERSION', 'MULTI_ADDON', 'SETUP_ONLY', 'REACTIVATION', 'WALLET_TOPUP',
]);

const MODULE_FEATURE_CODES = new Set(PLAN_FEATURES.filter(f => f.kind === 'module').map(f => f.code));

export function classifyPurchaseKind({ explicitKind = null, planId, workspace, timing, months, users, branches, quantities = {}, newAccounts = 0 }) {
  if (explicitKind && CHECKOUT_PURCHASE_KINDS.has(explicitKind)) return explicitKind;
  if (planId === 'custom') return 'CUSTOM_PLAN';
  const hasExtras = Object.values(quantities || {}).some(q => Number(q) > 0);
  if (!workspace) return hasExtras ? 'HYBRID_PLAN' : 'NEW_SUBSCRIPTION';
  if (timing === 'now') {
    if (planId !== workspace.planId) return 'PLAN_UPGRADE';
    if (months !== workspace.months) return 'CYCLE_CONVERSION';
    const flags = [
      users > workspace.users,
      branches > (workspace.branchLimit ?? branches),
      hasExtras,
    ].filter(Boolean).length;
    if (flags > 1) return 'MULTI_ADDON';
    if (users > workspace.users) return 'ADD_USERS';
    if (branches > (workspace.branchLimit ?? branches)) return 'ADD_BRANCH_PACK';
    if (hasExtras) return 'ADD_MODULES';
    if (newAccounts > 0) return 'SETUP_ONLY';
  }
  if (months !== workspace.months) return 'CYCLE_CONVERSION';
  return hasExtras ? 'HYBRID_PLAN' : 'RENEWAL';
}

export function computeEffectiveEntitlements(catalog, planId, users, quantities = {}) {
  const clean = validatePlanCatalog(catalog);
  const plan = clean.plans.find(p => p.id === planId);
  const entitlements = [];
  const pools = [];
  const covered = code => plan?.access[code] === 'included';

  for (const feature of PLAN_FEATURES) {
    const extraSeats = Number(quantities?.[feature.code] || 0);
    const included = covered(feature.code);
    const totalSeats = included ? (feature.unit === 'company' ? 1 : users) : extraSeats;
    const isEnabled = totalSeats > 0;
    const control = feature.kind === 'control';
    // Persist disabled controls too, so a later downgrade clears previous coverage.
    entitlements.push({
      module_key: control ? 'PLAN_CONTROL_' + feature.code : feature.code,
      is_enabled: isEnabled,
      licensed_seats: totalSeats,
    });
    // Included controls cover the plan. Purchased per-user controls need assignments.
    const bundled = covered('LEADS_WITH_CALLING') && ['LEADS_ONLY','CALLING_STANDALONE'].includes(feature.code);
    if (isEnabled && feature.unit === 'user' && !bundled && !(control && included)) {
      pools.push({ code: feature.code, quantity: totalSeats, perUser: true });
    }
  }

  // Ensure combo mutual coverage aligns with runtime entitlement map
  const hasCombo = entitlements.some(e => e.module_key === 'LEADS_WITH_CALLING' && e.is_enabled);
  if (hasCombo) {
    const comboSeats = entitlements.find(e => e.module_key === 'LEADS_WITH_CALLING').licensed_seats;
    for (const e of entitlements) {
      if (['LEADS_ONLY','CALLING_STANDALONE'].includes(e.module_key) && !covered(e.module_key)) {
        e.is_enabled = true;
        e.licensed_seats = Math.min(users, e.licensed_seats + comboSeats);
      }
    }
  }

  return { entitlements, pools };
}

/**
 * Independent server-side checkout quote builder in integer paise.
 * Never accepts frontend prices, discounts, tax, credits or tenant permissions.
 */
export function buildServerCheckoutQuote({
  catalog,
  catalogRevision,
  selection,
  workspace = null,
  activeUsersCount = 0,
  activeBranchesCount = 0,
  availableCreditPaise = 0,
  applyCredit = false,
  taxConfig = null,
  buyer = {},
  now = new Date(),
  quoteTtlMinutes = QUOTE_TTL_MINUTES,
}) {
  if (!Number.isSafeInteger(catalogRevision) || catalogRevision < 1) {
    throw new Error('A published catalog revision is required before checkout.');
  }
  const cleanCatalog = validatePlanCatalog(catalog);
  const {
    planId,
    users,
    branches,
    months,
    quantities = {},
    newAccounts = 0,
    timing = 'renewal',
    purchaseKind: requestedKind = null,
    walletTopupPaise = 0,
  } = selection || {};
  if (!['now','renewal'].includes(timing)) throw new Error('Choose a valid start date.');
  if (['dealPaise','exemptTax','usagePaise','creditPaise','gstRate'].some(key => Object.hasOwn(selection || {},key))) {
    throw new Error('Pricing, credits, usage and tax are server managed.');
  }
  const active = workspace && Date.parse(workspace.end) > now.getTime();
  const conversion = requestedKind === 'CYCLE_CONVERSION' && active && months !== workspace.months;
  if (requestedKind && !['WALLET_TOPUP','RENEWAL'].includes(requestedKind) && !conversion) {
    throw new Error('Invalid checkout operation.');
  }
  const explicitKind = requestedKind === 'WALLET_TOPUP' ? requestedKind : conversion ? 'CYCLE_CONVERSION' : null;

  // Special flow: Prepaid usage wallet top-up (separate from software licence fees)
  if (explicitKind === 'WALLET_TOPUP') {
    const topup = assertPaise(Number(walletTopupPaise), 'Wallet top-up', { min: 10000, max: 100_000_000 });
    const gst = calculateGstPaise({
      taxablePaise: topup,
      taxConfig,
      buyerGstin: buyer.gstin,
      buyerState: buyer.state,
      exempt: false,
    });
    const expiresAt = new Date(now.getTime() + quoteTtlMinutes * 60_000);
    const fingerprint = stableQuoteFingerprint({
      catalogRevision, purchaseKind: 'WALLET_TOPUP', topup, gstMode: gst.gstMode, totalPaise: gst.totalPaise,
    });
    return {
      purchaseKind: 'WALLET_TOPUP',
      catalogRevision,
      selection: { purchaseKind: 'WALLET_TOPUP', walletTopupPaise: topup },
      breakdown: {
        name: 'Prepaid Usage Wallet Top-up',
        cycle: 'One-time',
        users: 0,
        branches: 0,
        includedBranches: 0,
        pack: { amount: 0, slots: 0, mix: 'N/A' },
        lines: [{
          label: 'Prepaid Usage Wallet Top-up',
          hsn_sac: taxConfig?.usage_hsn_sac || '998429',
          quantity: 1,
          ratePaise: topup,
          amountPaise: topup,
          recurring: false,
        }],
        subtotalPaise: topup,
        discountPaise: 0,
        setupPaise: 0,
        usagePaise: topup,
        creditPaise: 0,
        taxablePaise: gst.taxablePaise,
        cgstPaise: gst.cgstPaise,
        sgstPaise: gst.sgstPaise,
        igstPaise: gst.igstPaise,
        roundOffPaise: gst.roundOffPaise,
        totalPaise: gst.totalPaise,
        gstMode: gst.gstMode,
        gstRate: gst.gstRate,
        buyerType: gst.buyerType,
        placeOfSupplyState: gst.placeOfSupplyState,
      },
      workspacePayload: null,
      termStart: now.toISOString(),
      termEnd: now.toISOString(),
      quoteFingerprint: fingerprint,
      expiresAt: expiresAt.toISOString(),
    };
  }

  // Enforce plan visibility/active check
  const plan = cleanCatalog.plans.find(p => p.id === planId);
  if (planId !== 'custom' && (!plan || plan.status !== 'active' || plan.visibility !== 'public')) {
    throw new Error('Selected plan is inactive or unavailable.');
  }
  const cycle = PLAN_CYCLES.find(c => c.months === months);
  if (!cycle) throw new Error('Select a valid billing cycle (1, 3, 6 or 12 months).');

  // Capacity checks when changing seats/branches
  if (timing === 'now' && (!active || (!conversion && months !== workspace.months))) {
    throw new Error('An active subscription with the same cycle is required.');
  }
  if ((timing === 'now' || conversion) && workspace && users < workspace.users) {
    throw new Error('Mid-cycle seat reductions must be scheduled for next renewal.');
  }
  if (users < activeUsersCount) {
    throw new Error(`Cannot reduce seat capacity (${users}) below active employees (${activeUsersCount}).`);
  }
  if (branches < activeBranchesCount) {
    throw new Error(`Cannot reduce branch capacity (${branches}) below active branches (${activeBranchesCount}).`);
  }

  const normalizedQuantities = {};
  for (const [k, v] of Object.entries(quantities || {})) {
    const qty = Number(v || 0);
    if (!Number.isSafeInteger(qty) || qty < 0) throw new Error(`Invalid quantity for ${k}.`);
    if (qty > 0 && plan?.access[k] !== 'included') normalizedQuantities[k] = qty;
  }

  let termStart = now;
  let termEnd = addMonthsIST(now, months);
  let termDays = 1;
  let remainingDays = 1;
  let priorTermRupees = 0;

  if (timing === 'renewal' && active && !conversion) {
    termStart = new Date(workspace.end);
    termEnd = addMonthsIST(termStart, months);
  } else if (!conversion && timing === 'now' && workspace?.start && workspace?.end && Date.parse(workspace.end) > now.getTime()) {
    termStart = new Date(now.getTime());
    termEnd = new Date(workspace.end);
    const span = computeIstTermDays(workspace.start, workspace.end, now);
    termDays = span.totalDays;
    remainingDays = Math.max(1, span.remainingDays);
    priorTermRupees = Number(workspace.term || 0);
  }

  const calcOptions = {
    planId,
    users,
    branches,
    months,
    quantities: normalizedQuantities,
    newAccounts: Number(newAccounts || 0),
    gst: 0,
    usage: 0,
    credit: 0,
    days: termDays,
    remaining: remainingDays,
    priorTerm: priorTermRupees,
    deal: null,
  };

  let quotePaise;
  if (explicitKind === 'CYCLE_CONVERSION' && workspace?.start && workspace?.end && Date.parse(workspace.end) > now.getTime()) {
    // Credit remaining unused days of the paid current cycle when switching monthly -> yearly
    const baseQuote = calculatePlanQuotePaise(cleanCatalog, { ...calcOptions, days: 1, remaining: 1, priorTerm: 0 });
    const oldSpan = computeIstTermDays(workspace.start, workspace.end, now);
    const oldTermPaise = workspace.termPaise != null ? Number(workspace.termPaise) : rupeesToPaise(workspace.term || 0, 'Previous term');
    const unusedCredit = proratePaise(oldTermPaise, oldSpan.remainingDays, oldSpan.totalDays);
    const nextCredit = Math.min(unusedCredit, baseQuote.recurringPaise + baseQuote.setupPaise + baseQuote.usagePaise);
    quotePaise = {
      ...baseQuote,
      creditPaise: nextCredit,
      taxablePaise: Math.max(0, baseQuote.recurringPaise + baseQuote.setupPaise + baseQuote.usagePaise - nextCredit),
    };
  } else {
    quotePaise = calculatePlanQuotePaise(cleanCatalog, calcOptions);
  }

  // Apply eligible available wallet credit (never exceeds payable before tax)
  const extraCredit = applyCredit && availableCreditPaise > 0
    ? Math.min(availableCreditPaise, quotePaise.taxablePaise)
    : 0;
  const totalCreditPaise = quotePaise.creditPaise + extraCredit;
  const taxablePaise = Math.max(0, quotePaise.recurringPaise + quotePaise.setupPaise + quotePaise.usagePaise - totalCreditPaise);

  const gst = calculateGstPaise({
    taxablePaise,
    taxConfig,
    buyerGstin: buyer.gstin,
    buyerState: buyer.state,
    exempt: false,
  });

  const purchaseKind = active && timing==='renewal' && !conversion ? 'RENEWAL' : classifyPurchaseKind({
    explicitKind, planId, workspace, timing, months, users, branches, quantities: normalizedQuantities, newAccounts,
  });

  const extraBranches = plan ? (plan.branches === null ? 0 : Math.max(0, branches - plan.branches)) : Math.max(0, branches - 1);
  const pack = cheapestBranchPack(extraBranches, cleanCatalog.packs);
  const branchLimit = plan?.branches === null ? null : (plan ? plan.branches : 1) + (pack.slots === null ? 0 : pack.slots);
  const resolvedBranchLimit = pack.slots === null ? null : branchLimit;

  const { entitlements, pools } = computeEffectiveEntitlements(cleanCatalog, planId, users, normalizedQuantities);
  const lineItems = quotePaise.linesPaise.map(l => ({
    label: months===1 ? l.label : l.label + ' (' + months + ' months)',
    hsn_sac: taxConfig?.default_hsn_sac || '998314',
    quantity: l.quantity,
    ratePaise: l.ratePaise * months,
    amountPaise: l.amountPaise * months,
    recurring: true,
  }));
  if (quotePaise.setupPaise > 0) {
    lineItems.push({
      label: `WhatsApp Official One-Time Setup (${newAccounts} account${Number(newAccounts) > 1 ? 's' : ''})`,
      hsn_sac: taxConfig?.setup_hsn_sac || '998313',
      quantity: Number(newAccounts),
      ratePaise: cleanCatalog.setup * 100,
      amountPaise: quotePaise.setupPaise,
      recurring: false,
    });
  }
  if (quotePaise.usagePaise > 0) {
    lineItems.push({
      label: 'Metered Usage Charges',
      hsn_sac: taxConfig?.usage_hsn_sac || '998429',
      quantity: 1,
      ratePaise: quotePaise.usagePaise,
      amountPaise: quotePaise.usagePaise,
      recurring: false,
    });
  }

  // Build exact M2 WORKSPACE item payload (preserves M2 rupee `term` + adds `termPaise`)
  const workspacePayload = {
    previousItem: workspace?.id || null,
    cycleStart: timing === 'now' && !conversion ? workspace.start : termStart.toISOString(),
    planId,
    planName: plan?.name || 'Custom',
    users,
    branches,
    branchLimit: resolvedBranchLimit,
    months,
    term: paiseToRupees(quotePaise.termPaise),
    termPaise: quotePaise.termPaise,
    quantities: normalizedQuantities,
    pools,
    entitlements,
    catalogRevision,
  };

  const expiresAt = new Date(now.getTime() + quoteTtlMinutes * 60_000);
  const quoteFingerprint = stableQuoteFingerprint({
    catalogRevision,
    purchaseKind,
    planId,
    users,
    branches,
    months,
    timing,
    quantities: normalizedQuantities,
    newAccounts: Number(newAccounts || 0),
    previousItem: workspace?.id || null,
    termStart: termStart.toISOString().slice(0, 10),
    termEnd: termEnd.toISOString().slice(0, 10),
    totalCreditPaise,
    gstMode: gst.gstMode,
    totalPaise: gst.totalPaise,
  });

  return {
    purchaseKind,
    catalogRevision,
    selection: {
      planId, users, branches, months, timing, quantities: normalizedQuantities,
      newAccounts: Number(newAccounts || 0), applyCredit: Boolean(applyCredit),
    },
    breakdown: {
      name: plan?.name || 'Custom',
      cycle: cycle.name,
      users,
      branches,
      includedBranches: plan ? plan.branches : 1,
      effectiveBranchLimit: resolvedBranchLimit,
      pack,
      lines: lineItems,
      termDays,
      remainingDays,
      priorTermPaise: quotePaise.priorTermPaise,
      subtotalPaise: quotePaise.grossPaise,
      discountPaise: quotePaise.discountPaise,
      recurringPaise: quotePaise.recurringPaise,
      setupPaise: quotePaise.setupPaise,
      usagePaise: quotePaise.usagePaise,
      balanceDebitPaise: extraCredit,
      conversionCreditPaise: quotePaise.creditPaise,
      creditPaise: totalCreditPaise,
      taxablePaise: gst.taxablePaise,
      cgstPaise: gst.cgstPaise,
      sgstPaise: gst.sgstPaise,
      igstPaise: gst.igstPaise,
      roundOffPaise: gst.roundOffPaise,
      totalPaise: gst.totalPaise,
      gstMode: gst.gstMode,
      gstRate: gst.gstRate,
      buyerType: gst.buyerType,
      placeOfSupplyState: gst.placeOfSupplyState,
    },
    workspacePayload,
    termStart: termStart.toISOString(),
    termEnd: termEnd.toISOString(),
    quoteFingerprint,
    expiresAt: expiresAt.toISOString(),
  };
}

/** Apply a verified promotion before stored credit. */
export function applyPromotion(quote, offer, coupon, buyer, taxConfig, catalog) {
  const b=quote.breakdown, w=quote.workspacePayload;
  const bonus = ['FREE_MONTHS','FREE_USERS','FREE_BRANCHES'].includes(coupon.coupon_type);
  if (bonus && (quote.selection.timing==='now' || quote.purchaseKind==='CYCLE_CONVERSION')) {
    throw new Error('Bonus offers require a complete subscription term.');
  }
  if (coupon.coupon_type==='FREE_MONTHS' && offer.bonusMonths) {
    quote.termEnd=addMonthsIST(new Date(quote.termEnd),offer.bonusMonths).toISOString();
    w.bonusMonths=offer.bonusMonths;
  } else if (coupon.coupon_type==='FREE_USERS' && offer.bonusUsers) {
    if(w.planId==='custom') throw new Error('A base plan is required for bonus users.');
    w.users+=offer.bonusUsers;
    if(w.users>10000) throw new Error('Seat limit exceeded.');
    Object.assign(w,computeEffectiveEntitlements(catalog,w.planId,w.users,w.quantities));
  } else if(coupon.coupon_type==='FREE_BRANCHES' && offer.bonusBranches && w.branchLimit!==null) {
    w.branchLimit+=offer.bonusBranches;
    b.effectiveBranchLimit=w.branchLimit;
  } else if(bonus || !offer.discountPaise) throw new Error('No applicable coupon benefit.');
  const base=b.recurringPaise+b.setupPaise+b.usagePaise-b.conversionCreditPaise;
  const discount=Math.min(base,offer.discountPaise);
  const debit=Math.min(base-discount,b.balanceDebitPaise);
  const gst=calculateGstPaise({taxablePaise:base-discount-debit,taxConfig,buyerGstin:buyer.gstin,buyerState:buyer.state});
  const benefit = bonus ? (offer.bonusMonths+' months, '+offer.bonusUsers+' users, '+offer.bonusBranches+' branches') : '';
  Object.assign(b,gst,{couponCode:offer.couponCode,couponVersion:coupon.updated_at,couponDiscountPaise:discount,
    discountPaise:b.discountPaise+discount, balanceDebitPaise:debit,creditPaise:debit+b.conversionCreditPaise});
  b.lines.push({label:'Coupon '+offer.couponCode+' '+benefit,hsn_sac:taxConfig.default_hsn_sac || '998314',
    quantity:1,ratePaise:-discount,amountPaise:-discount,recurring:false});
  quote.quoteFingerprint=stableQuoteFingerprint({original:quote.quoteFingerprint,coupon:offer.couponCode,
    version:coupon.updated_at,discount,debit,total:gst.totalPaise});
  return quote;
}

export function getModuleFeatureCodes() {
  return MODULE_FEATURE_CODES;
}

export function checkoutPayload(quote, taxConfig, buyer) {
  return {
    catalog_revision: quote.catalogRevision,
    purchase_kind: quote.purchaseKind,
    selection_json: quote.selection,
    breakdown_json: quote.breakdown,
    workspace_payload_json: quote.workspacePayload,
    term_start_ist: quote.termStart,
    term_end_ist: quote.termEnd,
    subtotal_paise: quote.breakdown.subtotalPaise,
    discount_paise: quote.breakdown.discountPaise,
    setup_paise: quote.breakdown.setupPaise,
    usage_paise: quote.breakdown.usagePaise,
    credit_paise: quote.breakdown.creditPaise,
    taxable_paise: quote.breakdown.taxablePaise,
    cgst_paise: quote.breakdown.cgstPaise,
    sgst_paise: quote.breakdown.sgstPaise,
    igst_paise: quote.breakdown.igstPaise,
    round_off_paise: quote.breakdown.roundOffPaise,
    total_paise: quote.breakdown.totalPaise,
    gst_mode: quote.breakdown.gstMode,
    gst_rate: quote.breakdown.gstRate,
    buyer_type: quote.breakdown.buyerType,
    place_of_supply_state: quote.breakdown.placeOfSupplyState,
    hsn_sac: taxConfig?.default_hsn_sac || '998314',
    quote_fingerprint: quote.quoteFingerprint,
    expires_at: quote.expiresAt,
    buyer_snapshot: buyer,
    line_items_json: quote.breakdown.lines,
    notes: `Server-verified ${quote.purchaseKind} quote (Catalog Rev #${quote.catalogRevision})`,
  };
}
