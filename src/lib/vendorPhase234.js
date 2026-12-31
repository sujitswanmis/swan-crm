// Pure analytics, RFQ L1 comparison, Vendor Scorecard, Payable Aging,
// Low-Stock Auto-PR, Fraud Anomaly & GST Invoice Parser engines (Phase 2 + 3 + 4).

import { round2, round3, normalizeGstin } from './vendorManagement.js';

/**
 * Ranks RFQ quotes side-by-side:
 * - Marks strict lowest-price quote as L1 (`is_l1: true`)
 * - Computes Best-Value score combining price (60%), delivery days (20%),
 *   credit days (10%), and vendor rating (10%).
 */
export function rankRfqQuotes(quotes = [], vendorMap = {}) {
  const valid = (Array.isArray(quotes) ? quotes : []).filter((q) => Number(q?.grand_total) > 0);
  if (valid.length === 0) return [];

  const minTotal = Math.min(...valid.map((q) => Number(q.grand_total)));
  const maxTotal = Math.max(...valid.map((q) => Number(q.grand_total)));
  const minDays = Math.min(...valid.map((q) => Math.max(0, Number(q.delivery_days) || 0)));
  const maxCredit = Math.max(...valid.map((q) => Math.max(0, Number(q.credit_days) || 0)), 1);

  return valid
    .map((q) => {
      const vendor = vendorMap[q.vendor_id] || {};
      const total = round2(q.grand_total);
      const delivery = Math.max(0, Number(q.delivery_days) || 0);
      const credit = Math.max(0, Number(q.credit_days) || 0);
      const rating = Math.min(5, Math.max(0, Number(vendor.rating_score) || 3));

      const priceScore = minTotal > 0 ? (minTotal / total) * 60 : 0;
      const deliveryScore = delivery === 0 ? 20 : Math.min(20, ((minDays || 1) / Math.max(1, delivery)) * 20);
      const creditScore = (credit / maxCredit) * 10;
      const ratingScore = (rating / 5) * 10;
      const valueScore = round2(priceScore + deliveryScore + creditScore + ratingScore);

      return {
        ...q,
        vendor_name: vendor.company_name || 'Vendor',
        vendor_code: vendor.vendor_code || '',
        vendor_rating: rating,
        is_l1: Math.abs(total - minTotal) < 0.01,
        diff_from_l1: round2(total - minTotal),
        diff_from_l1_pct: minTotal > 0 ? round2(((total - minTotal) / minTotal) * 100) : 0,
        savings_vs_highest: round2(maxTotal - total),
        value_score: valueScore,
      };
    })
    .sort((a, b) => a.grand_total - b.grand_total)
    .map((q, idx) => ({
      ...q,
      price_rank: `L${idx + 1}`,
      is_best_value: false,
    }))
    .map((q, _, arr) => {
      const bestVal = Math.max(...arr.map((x) => x.value_score));
      return {
        ...q,
        is_best_value: Math.abs(q.value_score - bestVal) < 0.01,
      };
    });
}

/**
 * Computes Vendor Performance Auto-Scorecard (0-5 stars) from real POs, GRNs, Invoices & RFQs.
 */
export function computeVendorScorecard({
  vendorId,
  purchaseOrders = [],
  grnReceipts = [],
  invoices = [],
  rfqs = [],
  rfqQuotes = [],
}) {
  const pos = (purchaseOrders || []).filter((p) => p.vendor_id === vendorId && !['DRAFT', 'CANCELLED', 'REJECTED'].includes(p.workflow_status));
  const grns = (grnReceipts || []).filter((g) => g.vendor_id === vendorId);
  const invs = (invoices || []).filter((i) => i.vendor_id === vendorId);
  const quotes = (rfqQuotes || []).filter((q) => q.vendor_id === vendorId);

  // 1. On-Time Delivery %
  let deliveredCount = 0;
  let onTimeCount = 0;
  for (const po of pos) {
    const due = po.order_type === 'SERVICE' ? po.service_end_date : po.expected_delivery_date;
    const poGrns = grns.filter((g) => g.po_id === po.id);
    if (poGrns.length === 0 || !due) continue;
    deliveredCount += 1;
    const firstReceiptDate = poGrns.map((g) => g.receipt_date).filter(Boolean).sort()[0];
    if (firstReceiptDate && firstReceiptDate <= due) onTimeCount += 1;
  }
  const otdPct = deliveredCount > 0 ? round2((onTimeCount / deliveredCount) * 100) : (pos.length > 0 ? 75 : 0);

  // 2. Quality / QC Pass %
  let totalRec = 0;
  let totalAcc = 0;
  let serviceSamples = 0;
  let servicePctSum = 0;
  for (const g of grns) {
    if (g.receipt_kind === 'SERVICE_ACCEPTANCE') {
      serviceSamples += 1;
      servicePctSum += Number(g.service_completion_pct) || 0;
    } else {
      totalRec += Number(g.total_received_qty) || 0;
      totalAcc += Number(g.total_accepted_qty) || 0;
    }
  }
  let qcPct = 0;
  if (totalRec > 0) qcPct = round2((totalAcc / totalRec) * 100);
  else if (serviceSamples > 0) qcPct = round2(servicePctSum / serviceSamples);
  else if (pos.length > 0) qcPct = 80;

  // 3. Invoice Accuracy % (3-Way Match pass rate)
  const evaluatedInvs = invs.filter((i) => i.match_status && i.match_status !== 'PENDING');
  const matchedInvs = evaluatedInvs.filter((i) => i.match_status === 'MATCHED').length;
  const invAccPct = evaluatedInvs.length > 0 ? round2((matchedInvs / evaluatedInvs.length) * 100) : (invs.length > 0 ? 75 : 0);

  // 4. Average RFQ Response Time (hours)
  const rfqMap = Object.fromEntries((rfqs || []).map((r) => [r.id, r]));
  let hrsSum = 0;
  let hrsCount = 0;
  for (const q of quotes) {
    const rfq = rfqMap[q.rfq_id];
    if (!rfq?.created_at || !q.submitted_at) continue;
    const diffHrs = Math.max(0.1, (new Date(q.submitted_at).getTime() - new Date(rfq.created_at).getTime()) / 3600000);
    if (Number.isFinite(diffHrs) && diffHrs < 720) {
      hrsSum += diffHrs;
      hrsCount += 1;
    }
  }
  const avgRespHrs = hrsCount > 0 ? round2(hrsSum / hrsCount) : 0;
  const respScore = hrsCount === 0 ? 75 : avgRespHrs <= 24 ? 100 : avgRespHrs <= 48 ? 80 : avgRespHrs <= 96 ? 60 : 40;

  // Weighted 0–5 star score (OTD 35%, QC 35%, Inv Acc 20%, Response 10%)
  const hasActivity = pos.length > 0 || grns.length > 0 || invs.length > 0 || quotes.length > 0;
  const compositePct = hasActivity ? (otdPct * 0.35 + qcPct * 0.35 + invAccPct * 0.2 + respScore * 0.1) : 0;
  const ratingScore = hasActivity ? round2(Math.min(5, Math.max(0.5, compositePct / 20))) : 0;

  return {
    rating_score: ratingScore,
    score_otd_pct: otdPct,
    score_qc_pct: qcPct,
    score_invoice_acc_pct: invAccPct,
    score_rfq_resp_hrs: avgRespHrs,
    score_total_pos: pos.length,
    has_activity: hasActivity,
  };
}

/**
 * Payable Aging Buckets (0-30, 31-60, 61-90, 90+ days from invoice_date / overdue from due_date)
 */
export function computePayableAging(invoices = [], todayISO = null) {
  const todayMs = todayISO ? new Date(todayISO).getTime() : Date.now();
  const buckets = {
    '0_30': { label: '0–30 Days', count: 0, amount: 0 },
    '31_60': { label: '31–60 Days', count: 0, amount: 0 },
    '61_90': { label: '61–90 Days', count: 0, amount: 0 },
    '90_plus': { label: '90+ Days', count: 0, amount: 0 },
  };
  let totalOutstanding = 0;
  let overdueCount = 0;
  let msmeOverdueCount = 0;
  const todayDateStr = new Date(todayMs).toISOString().slice(0, 10);

  for (const inv of invoices || []) {
    if (inv.payment_status === 'PAID') continue;
    const balance = round2(Math.max(0, Number(inv.total_amount || 0) - Number(inv.paid_amount || 0)));
    if (balance <= 0) continue;
    const invDateMs = inv.invoice_date ? new Date(inv.invoice_date).getTime() : todayMs;
    const ageDays = Math.max(0, Math.floor((todayMs - invDateMs) / 86400000));
    const key = ageDays <= 30 ? '0_30' : ageDays <= 60 ? '31_60' : ageDays <= 90 ? '61_90' : '90_plus';
    buckets[key].count += 1;
    buckets[key].amount = round2(buckets[key].amount + balance);
    totalOutstanding = round2(totalOutstanding + balance);
    if (inv.due_date && inv.due_date < todayDateStr) overdueCount += 1;
    if (inv.msme_due_date && inv.msme_due_date < todayDateStr) msmeOverdueCount += 1;
  }

  return {
    buckets,
    totalOutstanding,
    overdueCount,
    msmeOverdueCount,
  };
}

/**
 * Spend & Negotiation Savings Analytics
 */
export function computeSpendAnalytics({ purchaseOrders = [], vendors = [], rfqs = [], debitNotes = [] }) {
  const vendorMap = Object.fromEntries((vendors || []).map((v) => [v.id, v]));
  const validPos = (purchaseOrders || []).filter((p) => !['CANCELLED', 'REJECTED', 'DRAFT'].includes(p.workflow_status));

  const byMonth = {};
  const byVendor = {};
  const byCategory = {};
  let totalSpend = 0;

  for (const po of validPos) {
    const amt = round2(po.grand_total || 0);
    totalSpend = round2(totalSpend + amt);
    const month = String(po.po_date || '').slice(0, 7) || 'Unknown';
    byMonth[month] = round2((byMonth[month] || 0) + amt);

    const v = vendorMap[po.vendor_id];
    const vName = v?.company_name || 'Unknown';
    byVendor[vName] = round2((byVendor[vName] || 0) + amt);

    const cat = v?.category || po.order_type || 'General';
    byCategory[cat] = round2((byCategory[cat] || 0) + amt);
  }

  const totalSavings = round2(
    (rfqs || []).filter((r) => r.status === 'AWARDED' && Number(r.savings_amount) > 0)
      .reduce((s, r) => s + Number(r.savings_amount || 0), 0)
  );
  const totalDebitRecovery = round2(
    (debitNotes || []).filter((d) => d.status !== 'CANCELLED')
      .reduce((s, d) => s + Number(d.total_amount || 0), 0)
  );

  return {
    totalSpend,
    totalSavings,
    totalDebitRecovery,
    monthlySeries: Object.entries(byMonth)
      .sort(([a], [b]) => a.localeCompare(b))
      .slice(-12)
      .map(([month, amount]) => ({ month, amount })),
    topVendors: Object.entries(byVendor)
      .sort(([, a], [, b]) => b - a)
      .slice(0, 8)
      .map(([name, amount]) => ({ name: name.slice(0, 22), amount })),
    categoryBreakdown: Object.entries(byCategory)
      .sort(([, a], [, b]) => b - a)
      .map(([name, amount]) => ({ name, amount })),
  };
}

/**
 * Low-Stock Auto-PR Suggestions (Phase 4 / MRP bridge)
 */
export function buildLowStockPrSuggestions(materials = [], purchaseOrders = []) {
  const openMatIds = new Set();
  for (const po of purchaseOrders || []) {
    if (['COMPLETED', 'CANCELLED', 'REJECTED'].includes(po.workflow_status)) continue;
    for (const item of po.line_items || []) {
      if (item?.material_id) openMatIds.add(item.material_id);
    }
  }

  return (materials || [])
    .filter((m) => m.is_active !== false && m.track_stock && Number(m.min_stock_level) > 0 && Number(m.current_stock) <= Number(m.min_stock_level))
    .map((m) => {
      const targetStock = round3(Number(m.min_stock_level) * 2);
      const suggestedQty = Math.max(1, round3(targetStock - Number(m.current_stock)));
      const estRate = round2(m.last_purchase_rate || m.standard_rate || 0);
      return {
        material_id: m.id,
        item_code: m.item_code,
        name: m.name,
        uom: m.uom,
        current_stock: round3(m.current_stock),
        min_stock_level: round3(m.min_stock_level),
        suggested_qty: suggestedQty,
        estimated_rate: estRate,
        estimated_total: round2(suggestedQty * estRate),
        preferred_vendor_id: m.preferred_vendor_id || null,
        has_open_po: openMatIds.has(m.id),
      };
    });
}

/**
 * Fraud / Duplicate / Anomaly Guard for Vendor Invoices
 */
export function evaluateInvoiceAnomalies({ invoice, existingInvoices = [], vendor = null, po = null }) {
  const flags = [];
  const invNo = String(invoice?.invoice_number || '').trim().toUpperCase();
  const invTotal = round2(invoice?.total_amount || 0);
  const invGstin = normalizeGstin(invoice?.vendor_gstin || '');
  const venGstin = normalizeGstin(vendor?.gstin || '');

  // 1. Same invoice number duplicate
  if (invNo && existingInvoices.some((e) => e.vendor_id === vendor?.id && String(e.invoice_number || '').trim().toUpperCase() === invNo)) {
    flags.push({ severity: 'CRITICAL', code: 'DUPLICATE_INVOICE_NO', message: `Invoice number "${invNo}" already exists for this vendor.` });
  }

  // 2. Same amount within ±1₹ on same date (possible double billing with slightly altered number)
  if (invTotal > 0 && invoice?.invoice_date && existingInvoices.some((e) => e.vendor_id === vendor?.id && e.invoice_date === invoice.invoice_date && Math.abs(round2(e.total_amount) - invTotal) <= 1)) {
    flags.push({ severity: 'WARN', code: 'POSSIBLE_DUPLICATE_AMOUNT', message: `Another bill of ₹${invTotal} exists for this vendor on ${invoice.invoice_date}.` });
  }

  // 3. GSTIN mismatch against Vendor Master
  if (invGstin && venGstin && invGstin !== venGstin) {
    flags.push({ severity: 'CRITICAL', code: 'GSTIN_MISMATCH', message: `Invoice GSTIN (${invGstin}) does not match Vendor Master GSTIN (${venGstin}).` });
  }

  // 4. Bank change pending hold alert
  if (vendor?.bank_change_pending) {
    flags.push({ severity: 'WARN', code: 'BANK_CHANGE_PENDING', message: 'Vendor bank account change is pending Maker–Checker verification.' });
  }

  // 5. Large spike vs PO (> 15%)
  if (po && Number(po.grand_total) > 0 && invTotal > Number(po.grand_total) * 1.15) {
    flags.push({ severity: 'CRITICAL', code: 'EXCESS_VALUE_SPIKE', message: `Invoice exceeds PO value by >15% (Bill ₹${invTotal} vs PO ₹${po.grand_total}).` });
  }

  return flags;
}

/**
 * Deterministic Indian GST Invoice text parser (used as PDF/text OCR engine & fallback)
 */
export function parseIndianGstInvoiceText(rawText = '') {
  const text = String(rawText || '').replace(/\r/g, '\n');
  const gstinMatch = text.match(/\b([0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1})\b/i);
  const invNoMatch = text.match(/(?:invoice\s*(?:no|number|#)|bill\s*(?:no|number)|inv\.?\s*no)[\s.:#-]*([A-Z0-9][A-Z0-9\/\-_]{2,25})/i);
  const dateMatch = text.match(/(?:invoice\s*date|bill\s*date|date)[\s.:#-]*(\d{1,2}[\/\-\.]\d{1,2}[\/\-\.]\d{2,4}|\d{4}-\d{2}-\d{2})/i);
  const taxableMatch = text.match(/(?:taxable\s*(?:value|amount|total)|sub\s*total|subtotal)[\s.:₹RsINR]*([\d,]+\.?\d{0,2})/i);
  const totalMatch = text.match(/(?:grand\s*total|invoice\s*total|net\s*payable|total\s*amount)[\s.:₹RsINR]*([\d,]+\.?\d{0,2})/i);
  const cgstMatch = text.match(/\bcgst(?:\s*@?\s*\d{1,2}(?:\.\d{1,2})?\s*%)?[^\d\n]{0,18}([\d,]+(?:\.\d{1,2})?)/i);
  const sgstMatch = text.match(/\bsgst(?:\s*@?\s*\d{1,2}(?:\.\d{1,2})?\s*%)?[^\d\n]{0,18}([\d,]+(?:\.\d{1,2})?)/i);
  const igstMatch = text.match(/\bigst(?:\s*@?\s*\d{1,2}(?:\.\d{1,2})?\s*%)?[^\d\n]{0,18}([\d,]+(?:\.\d{1,2})?)/i);
  const hsnMatch = text.match(/hsn(?:\/sac)?[\s.:#-]*(\d{4,8})/i);

  const num = (m) => m ? round2(Number(String(m[1]).replace(/,/g, '')) || 0) : 0;

  let isoDate = '';
  if (dateMatch?.[1]) {
    const raw = dateMatch[1].trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
      isoDate = raw;
    } else {
      const parts = raw.split(/[\/\-\.]/);
      if (parts.length === 3) {
        const [d, m, y] = parts;
        const yr = y.length === 2 ? `20${y}` : y;
        isoDate = `${yr}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      }
    }
  }

  const taxable = num(taxableMatch);
  const cgst = num(cgstMatch);
  const sgst = num(sgstMatch);
  const igst = num(igstMatch);
  const tax = round2(cgst + sgst + igst);
  const total = num(totalMatch) || round2(taxable + tax);

  return {
    invoice_number: invNoMatch?.[1]?.trim().toUpperCase() || '',
    invoice_date: isoDate,
    vendor_gstin: gstinMatch?.[1]?.trim().toUpperCase() || '',
    hsn_sac: hsnMatch?.[1]?.trim() || '',
    taxable_amount: taxable || (total > 0 && tax > 0 ? round2(total - tax) : total),
    tax_amount: tax,
    total_amount: total,
    cgst_amount: cgst,
    sgst_amount: sgst,
    igst_amount: igst,
    confidence: [invNoMatch, gstinMatch, totalMatch || taxableMatch].filter(Boolean).length >= 2 ? 'HIGH' : 'PARTIAL',
  };
}
