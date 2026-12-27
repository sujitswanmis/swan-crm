/**
 * Phase 27 SaaS Analytics Metric Definitions (Integer Paise).
 * Rules:
 * - Excludes GST, one-time setup fees and metered usage from recurring MRR/ARR.
 * - Normalizes quarterly (÷3), half-yearly (÷6) and yearly (÷12) recurring terms to monthly MRR.
 * - Never fabricates CAC, LTV or profitability when verified cost data is absent.
 */
export function normalizeRecurringMrrPaise(termPaise, months = 1) {
  const safeTerm = Math.max(0, Math.round(Number(termPaise) || 0));
  const safeMonths = Math.max(1, Math.floor(Number(months) || 1));
  return Math.round(safeTerm / safeMonths);
}

export function computeSaasMetrics({
  activeWorkspaceItems = [],
  tenants = [],
  billingDocs = [],
  funnelEvents = [],
  now = new Date(),
}) {
  const nowMs = now.getTime();
  const activeTenantIds = new Set();
  const planDistribution = {};
  const cycleDistribution = {};
  let mrrPaise = 0;
  let totalSeatsPurchased = 0;

  for (const item of activeWorkspaceItems) {
    if (item.item_code !== 'WORKSPACE') continue;
    const validFrom = Date.parse(item.valid_from || 0);
    const validUntil = Date.parse(item.valid_until || 0);
    if (validFrom > nowMs || validUntil <= nowMs) continue;
    if (item.terms?.paid !== true) continue;
    const status = String(item.terms?.lifecycleStatus || 'ACTIVE').toUpperCase();
    if (status === 'SUSPENDED' || status === 'CANCELLED') continue;

    activeTenantIds.add(item.tenant_id);
    const months = Number(item.terms?.months || 1);
    const termPaise = item.terms?.termPaise != null
      ? Number(item.terms.termPaise)
      : Math.round(Number(item.terms?.term || 0) * 100);
    mrrPaise += normalizeRecurringMrrPaise(termPaise, months);
    totalSeatsPurchased += Math.max(0, Number(item.quantity || 0));

    const planId = String(item.terms?.planId || 'custom');
    planDistribution[planId] = (planDistribution[planId] || 0) + 1;
    const cycleKey = `${months}m`;
    cycleDistribution[cycleKey] = (cycleDistribution[cycleKey] || 0) + 1;
  }

  const arrPaise = mrrPaise * 12;
  const paidTenantCount = activeTenantIds.size;
  const arpaPaise = paidTenantCount > 0 ? Math.round(mrrPaise / paidTenantCount) : 0;
  const arpuPaise = totalSeatsPurchased > 0 ? Math.round(mrrPaise / totalSeatsPurchased) : 0;

  let collectedPaise = 0;
  let gstLiabilityPaise = 0;
  let discountPaise = 0;
  let refundedPaise = 0;
  const credited=new Set(billingDocs.filter(d=>d.doc_type==='CREDIT_NOTE' && d.payment_reference)
    .map(d=>JSON.stringify([d.tenant_id,d.checkout_id,d.payment_reference])));
  for (const doc of billingDocs) {
    if (['CANCELLED','SUPERSEDED','DRAFT'].includes(doc.status)) continue;
    if (doc.doc_type === 'TAX_INVOICE' && doc.status === 'PAID') {
      collectedPaise += Number(doc.total_paise || 0);
      gstLiabilityPaise += Number(doc.cgst_paise || 0) + Number(doc.sgst_paise || 0) + Number(doc.igst_paise || 0);
      discountPaise += Number(doc.discount_paise || 0);
    } else if (doc.doc_type === 'CREDIT_NOTE' || doc.doc_type === 'REFUND_RECORD') {
      if(doc.doc_type==='REFUND_RECORD' && credited.has(JSON.stringify([doc.tenant_id,doc.checkout_id,doc.payment_reference]))) continue;
      if(doc.doc_type==='CREDIT_NOTE') gstLiabilityPaise-=Number(doc.cgst_paise||0)+Number(doc.sgst_paise||0)+Number(doc.igst_paise||0);
      refundedPaise += Number(doc.total_paise || 0);
    }
  }

  const statusCounts = { total: tenants.length, active: 0, trial: 0, expired: 0, suspended: 0 };
  for (const t of tenants) {
    const st = String(t.status || '').toUpperCase();
    if (st === 'ACTIVE') statusCounts.active += 1;
    else if (st === 'TRIAL') statusCounts.trial += 1;
    else if (st === 'EXPIRED') statusCounts.expired += 1;
    else if (st === 'SUSPENDED') statusCounts.suspended += 1;
  }

  const funnelCounts = {};
  for (const ev of funnelEvents) {
    funnelCounts[ev.event_name] = (funnelCounts[ev.event_name] || 0) + 1;
  }

  return {
    mrrPaise,
    arrPaise,
    arpaPaise,
    arpuPaise,
    paidTenantCount,
    totalSeatsPurchased,
    collectedPaise,
    gstLiabilityPaise,
    discountPaise,
    refundedPaise,
    statusCounts,
    planDistribution,
    cycleDistribution,
    funnelCounts,
    cacAvailable: false,
    ltvAvailable: false,
    grossMarginAvailable: false,
    methodologyNote: 'MRR/ARR exclude GST, one-time setup fees and metered usage. CAC, LTV and profitability are omitted until verified cost data is connected.',
  };
}
