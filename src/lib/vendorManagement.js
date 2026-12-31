// Pure shared constants & calculation helpers for Vendor Management & Procurement (Phase 1)

export const VENDOR_TABS = [
  { id: 'dashboard', label: '📊 Dashboard' },
  { id: 'materials', label: '📦 Items & Material Master' },
  { id: 'vendors', label: '🏭 Vendors & KYC' },
  { id: 'rate_cards', label: '💲 Rate Cards' },
  { id: 'requisitions_rfq', label: '📝 PR & RFQ (L1)' },
  { id: 'purchase_orders', label: '🧾 Purchase Orders' },
  { id: 'approvals', label: '✅ Approvals Inbox' },
  { id: 'grn_qc', label: '📥 GRN & Quality Check' },
  { id: 'debit_notes', label: '↩️ Returns & Debit Notes' },
  { id: 'invoices_payments', label: '💳 Invoices & Payments' },
  { id: 'analytics_scorecard', label: '📈 Scorecard & Analytics' },
  { id: 'notifications_audit', label: '🔔 Alerts & Audit Logs' },
  { id: 'setup', label: '⚙️ Setup & Slabs' },
];

export const VENDOR_STAGES = [
  { id: 'S00', label: 'S00 - Draft', color: '#64748b', bg: '#f1f5f9' },
  { id: 'S01', label: 'S01 - KYC Pending', color: '#d97706', bg: '#fef3c7' },
  { id: 'S02', label: 'S02 - Under Review', color: '#2563eb', bg: '#dbeafe' },
  { id: 'S03', label: 'S03 - Approved', color: '#16a34a', bg: '#dcfce7' },
  { id: 'ON_HOLD', label: 'On Hold', color: '#ea580c', bg: '#ffedd5' },
  { id: 'BLACKLISTED', label: 'Blacklisted', color: '#dc2626', bg: '#fee2e2' },
];

export const MATERIAL_KINDS = [
  { id: 'RAW_MATERIAL', label: 'Raw Material', isService: false },
  { id: 'CONSUMABLE', label: 'Consumable', isService: false },
  { id: 'SPARE_PART', label: 'Spare Part / Tool', isService: false },
  { id: 'PACKAGING', label: 'Packaging Material', isService: false },
  { id: 'SERVICE', label: 'Service', isService: true },
  { id: 'AMC', label: 'AMC / Maintenance', isService: true },
  { id: 'SOFTWARE', label: 'Software / SaaS', isService: true },
];

export const MATERIAL_KIND_MAP = Object.fromEntries(MATERIAL_KINDS.map((k) => [k.id, k]));

export const UOM_OPTIONS = [
  'Pcs', 'Nos', 'Kg', 'Gram', 'Ton', 'Meter', 'Feet', 'Sq.Ft', 'Litre', 'ML',
  'Box', 'Packet', 'Set', 'Pair', 'Roll', 'Drum', 'Bag', 'Hour', 'Day', 'Month',
  'Year', 'Visit', 'Job', 'License', 'Lot',
];

export const GST_RATE_OPTIONS = [0, 5, 12, 18, 28];

export const DEFAULT_APPROVAL_SLABS = [
  {
    level: 1,
    label: 'L1 — Purchase Manager',
    min_amount: 0,
    max_amount: 25000,
    approver_roles: ['manager', 'purchase_manager', 'hod', 'admin', 'master_admin'],
    approver_user_ids: [],
  },
  {
    level: 2,
    label: 'L2 — Department HOD',
    min_amount: 25000.01,
    max_amount: 100000,
    approver_roles: ['hod', 'admin', 'master_admin'],
    approver_user_ids: [],
  },
  {
    level: 3,
    label: 'L3 — Director / Admin',
    min_amount: 100000.01,
    max_amount: null,
    approver_roles: ['admin', 'master_admin', 'masteradmin'],
    approver_user_ids: [],
  },
];

export const WORKFLOW_STATUS_META = {
  DRAFT: { label: 'Draft', color: '#475569', bg: '#f1f5f9' },
  PENDING_APPROVAL: { label: 'Pending Approval', color: '#b45309', bg: '#fef3c7' },
  APPROVED: { label: 'Approved (Unsent)', color: '#0369a1', bg: '#e0f2fe' },
  SENT: { label: 'Sent to Vendor', color: '#4f46e5', bg: '#e0e7ff' },
  ACKNOWLEDGED: { label: 'Vendor Accepted', color: '#15803d', bg: '#dcfce7' },
  VENDOR_REJECTED: { label: 'Vendor Rejected', color: '#b91c1c', bg: '#fee2e2' },
  PARTIALLY_DISPATCHED: { label: 'Partially Dispatched', color: '#7c3aed', bg: '#ede9fe' },
  DISPATCHED: { label: 'Dispatched / In Progress', color: '#6d28d9', bg: '#ede9fe' },
  PARTIALLY_RECEIVED: { label: 'Partially Received', color: '#0f766e', bg: '#ccfbf1' },
  COMPLETED: { label: 'Completed', color: '#166534', bg: '#bbf7d0' },
  CANCELLED: { label: 'Cancelled', color: '#64748b', bg: '#e2e8f0' },
  REJECTED: { label: 'Rejected', color: '#991b1b', bg: '#fee2e2' },
};

export const MATCH_STATUS_META = {
  PENDING: { label: 'Pending GRN / Check', color: '#475569', bg: '#f1f5f9' },
  MATCHED: { label: '3-Way Matched', color: '#15803d', bg: '#dcfce7' },
  PRICE_MISMATCH: { label: 'Price Mismatch', color: '#b91c1c', bg: '#fee2e2' },
  QTY_MISMATCH: { label: 'Qty Mismatch', color: '#c2410c', bg: '#ffedd5' },
  GST_MISMATCH: { label: 'GST Mismatch', color: '#a16207', bg: '#fef9c3' },
  MULTI_MISMATCH: { label: 'Multiple Mismatches', color: '#991b1b', bg: '#fee2e2' },
  DUPLICATE_BLOCKED: { label: 'Duplicate Blocked', color: '#7f1d1d', bg: '#fecaca' },
};

export function round2(val) {
  const n = Number(val);
  if (!Number.isFinite(n)) return 0;
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export function round3(val) {
  const n = Number(val);
  if (!Number.isFinite(n)) return 0;
  return Math.round((n + Number.EPSILON) * 1000) / 1000;
}

export function normalizeCode(raw = '', maxLen = 40) {
  return String(raw || '').trim().toUpperCase().replace(/[^A-Z0-9_/-]/g, '').slice(0, maxLen);
}

export function normalizeGstin(raw = '') {
  return String(raw || '').trim().toUpperCase().replace(/\s+/g, '').slice(0, 15);
}

export function normalizePan(raw = '') {
  return String(raw || '').trim().toUpperCase().replace(/\s+/g, '').slice(0, 10);
}

export function isValidGstin(gstin = '') {
  if (!gstin) return true;
  return /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/.test(normalizeGstin(gstin));
}

export function formatDocNumber(prefix = 'PO', seq = 1, dateInput = null) {
  const d = dateInput ? new Date(dateInput) : new Date();
  const valid = !Number.isNaN(d.getTime()) ? d : new Date();
  const month = valid.getMonth() + 1;
  const yr = valid.getFullYear();
  const fyStart = month >= 4 ? yr : yr - 1;
  const fyLabel = `${String(fyStart).slice(-2)}${String(fyStart + 1).slice(-2)}`;
  const cleanPrefix = String(prefix || 'PO').trim().toUpperCase().replace(/[^A-Z0-9]/g, '') || 'PO';
  return `${cleanPrefix}/${fyLabel}/${String(Math.max(1, Number(seq) || 1)).padStart(4, '0')}`;
}

export function formatCurrencyINR(amount = 0) {
  const n = Number(amount) || 0;
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(n);
}

export function isInterstateSupply(companyState = '', vendorState = '', companyGstin = '', vendorGstin = '') {
  const cg = normalizeGstin(companyGstin);
  const vg = normalizeGstin(vendorGstin);
  if (cg.length === 15 && vg.length === 15) {
    return cg.slice(0, 2) !== vg.slice(0, 2);
  }
  const cs = String(companyState || '').trim().toLowerCase();
  const vs = String(vendorState || '').trim().toLowerCase();
  if (!cs || !vs) return false;
  return cs !== vs;
}

export function calculatePoTotals(lineItems = [], isInterstate = false) {
  const rows = Array.isArray(lineItems) ? lineItems : [];
  let subtotal = 0;
  let discountTotal = 0;
  let taxableTotal = 0;
  let cgstTotal = 0;
  let sgstTotal = 0;
  let igstTotal = 0;

  const normalizedItems = rows.map((item, idx) => {
    const qty = Math.max(0, round3(item.qty || 0));
    const unitRate = Math.max(0, round2(item.unit_rate || 0));
    const discountPct = Math.min(100, Math.max(0, round2(item.discount_pct || 0)));
    const gstRate = Math.min(100, Math.max(0, round2(item.gst_rate ?? 18)));
    const lineGross = round2(qty * unitRate);
    const lineDiscount = round2((lineGross * discountPct) / 100);
    const taxable = round2(Math.max(0, lineGross - lineDiscount));
    const gstAmt = round2((taxable * gstRate) / 100);
    const cgst = isInterstate ? 0 : round2(gstAmt / 2);
    const sgst = isInterstate ? 0 : round2(gstAmt - cgst);
    const igst = isInterstate ? gstAmt : 0;
    const lineTotal = round2(taxable + gstAmt);

    subtotal = round2(subtotal + lineGross);
    discountTotal = round2(discountTotal + lineDiscount);
    taxableTotal = round2(taxableTotal + taxable);
    cgstTotal = round2(cgstTotal + cgst);
    sgstTotal = round2(sgstTotal + sgst);
    igstTotal = round2(igstTotal + igst);

    return {
      line_no: idx + 1,
      material_id: item.material_id || null,
      item_code: String(item.item_code || '').trim(),
      name: String(item.name || '').trim(),
      item_kind: String(item.item_kind || 'RAW_MATERIAL').trim(),
      hsn_sac: String(item.hsn_sac || '').trim(),
      uom: String(item.uom || 'Pcs').trim(),
      qty,
      unit_rate: unitRate,
      discount_pct: discountPct,
      gst_rate: gstRate,
      taxable_amount: taxable,
      cgst_amount: cgst,
      sgst_amount: sgst,
      igst_amount: igst,
      line_total: lineTotal,
      description: String(item.description || '').trim(),
      received_qty: round3(item.received_qty || 0),
      accepted_qty: round3(item.accepted_qty || 0),
    };
  });

  const grandTotal = round2(taxableTotal + cgstTotal + sgstTotal + igstTotal);
  return {
    items: normalizedItems,
    subtotal,
    discount_total: discountTotal,
    taxable_total: taxableTotal,
    cgst_total: cgstTotal,
    sgst_total: sgstTotal,
    igst_total: igstTotal,
    grand_total: grandTotal,
  };
}

export function normalizeApprovalSlabs(slabs) {
  const src = Array.isArray(slabs) && slabs.length > 0 ? slabs : DEFAULT_APPROVAL_SLABS;
  return src
    .map((s, idx) => ({
      level: Number(s.level) || idx + 1,
      label: String(s.label || `Level ${idx + 1}`).trim(),
      min_amount: Math.max(0, round2(s.min_amount ?? 0)),
      max_amount: s.max_amount === null || s.max_amount === undefined || s.max_amount === ''
        ? null
        : Math.max(0, round2(s.max_amount)),
      approver_roles: Array.isArray(s.approver_roles)
        ? s.approver_roles.map((r) => String(r || '').trim().toLowerCase()).filter(Boolean)
        : ['admin', 'master_admin'],
      approver_user_ids: Array.isArray(s.approver_user_ids)
        ? s.approver_user_ids.map((id) => String(id || '').trim()).filter(Boolean)
        : [],
    }))
    .sort((a, b) => a.level - b.level);
}

/**
 * Multi-level cumulative slab matching:
 * e.g. PO ₹1,50,000 triggers L1 (≥0), L2 (≥25,000.01), and L3 (≥1,00,000.01) in sequence!
 * PO ₹18,000 triggers only L1. PO ₹60,000 triggers L1 → L2.
 */
export function resolveRequiredApprovalSlabs(grandTotal = 0, rawSlabs = DEFAULT_APPROVAL_SLABS) {
  const amount = Math.max(0, round2(grandTotal));
  const slabs = normalizeApprovalSlabs(rawSlabs);
  const matched = slabs.filter((slab) => amount >= slab.min_amount);
  if (matched.length === 0 && slabs.length > 0) {
    return [slabs[0]];
  }
  return matched;
}

export function canUserApproveSlab(slab, { userId = '', userRole = '', isMaster = false, isAdmin = false } = {}) {
  if (isMaster) return true;
  const uid = String(userId || '').trim();
  const role = String(userRole || '').trim().toLowerCase();
  const userList = Array.isArray(slab?.required_user_ids || slab?.approver_user_ids)
    ? (slab.required_user_ids || slab.approver_user_ids).map(String)
    : [];
  const roleList = Array.isArray(slab?.required_roles || slab?.approver_roles)
    ? (slab.required_roles || slab.approver_roles).map((r) => String(r || '').toLowerCase())
    : [];

  if (uid && userList.includes(uid)) return true;
  if (isAdmin && (roleList.includes('admin') || roleList.includes('master_admin') || roleList.includes('masteradmin') || userList.length === 0)) {
    return true;
  }
  return Boolean(role && roleList.includes(role));
}

export function computeMsmeDueDate(invoiceDateISO, isMsme = false, creditDays = 30, msmeMaxDays = 45) {
  const base = invoiceDateISO ? new Date(invoiceDateISO) : new Date();
  if (Number.isNaN(base.getTime())) return { dueDate: null, msmeDueDate: null };
  const cDays = Math.max(0, Math.min(365, Number(creditDays) || 30));
  const mDays = Math.max(1, Math.min(45, Number(msmeMaxDays) || 45));
  const due = new Date(base.getTime() + cDays * 86400000);
  const msme = isMsme ? new Date(base.getTime() + Math.min(cDays, mDays) * 86400000) : null;
  return {
    dueDate: due.toISOString().slice(0, 10),
    msmeDueDate: msme ? msme.toISOString().slice(0, 10) : null,
  };
}

/**
 * 3-Way Match Engine: PO <-> GRN/Service Acceptance <-> Vendor Invoice
 */
export function evaluateThreeWayMatch({
  po,
  grnReceipts = [],
  invoice,
  priceTolerancePct = 0,
  qtyTolerancePct = 0,
}) {
  const details = {
    po_number: po?.po_number || '',
    po_taxable: round2(po?.taxable_total || 0),
    po_total: round2(po?.grand_total || 0),
    inv_taxable: round2(invoice?.taxable_amount || 0),
    inv_tax: round2(invoice?.tax_amount || 0),
    inv_total: round2(invoice?.total_amount || 0),
    is_service: po?.order_type === 'SERVICE',
    issues: [],
    grn_count: Array.isArray(grnReceipts) ? grnReceipts.length : 0,
  };

  if (!po || !invoice) {
    return { status: 'PENDING', paymentHold: false, holdReason: '', details };
  }

  const priceTol = Math.max(0, Number(priceTolerancePct) || 0);
  const qtyTol = Math.max(0, Number(qtyTolerancePct) || 0);
  const receipts = Array.isArray(grnReceipts) ? grnReceipts : [];

  if (receipts.length === 0) {
    details.issues.push('No GRN / Service Acceptance recorded yet.');
    return {
      status: 'PENDING',
      paymentHold: true,
      holdReason: 'Awaiting GRN / Service Acceptance before payment.',
      details,
    };
  }

  const issues = [];
  let hasPrice = false;
  let hasQty = false;
  let hasGst = false;

  const poItems = Array.isArray(po.line_items) ? po.line_items : [];
  const totalOrderedQty = round3(poItems.reduce((sum, i) => sum + (Number(i.qty) || 0), 0));
  const totalAcceptedQty = round3(receipts.reduce((sum, g) => sum + (Number(g.total_accepted_qty) || 0), 0));

  if (po.order_type === 'SERVICE') {
    const maxCompletion = Math.max(...receipts.map((g) => Number(g.service_completion_pct) || 0), 0);
    const allowedAmount = round2((details.po_total * Math.min(100, maxCompletion + qtyTol)) / 100);
    details.service_completion_pct = maxCompletion;
    if (details.inv_total > allowedAmount + 1) {
      hasQty = true;
      issues.push(`Invoice ₹${details.inv_total.toFixed(2)} exceeds accepted service completion (${maxCompletion}% ≈ ₹${allowedAmount.toFixed(2)}).`);
    }
  } else {
    // Check billed vs accepted qty if invoice carries line_items, else fallback to value ratio
    const invItems = Array.isArray(invoice.line_items) ? invoice.line_items : [];
    if (invItems.length > 0) {
      const invQty = round3(invItems.reduce((sum, i) => sum + (Number(i.qty) || 0), 0));
      const allowedQty = round3(totalAcceptedQty * (1 + qtyTol / 100));
      details.ordered_qty = totalOrderedQty;
      details.accepted_qty = totalAcceptedQty;
      details.invoiced_qty = invQty;
      if (invQty > allowedQty + 0.001) {
        hasQty = true;
        issues.push(`Invoiced qty (${invQty}) exceeds GRN accepted qty (${totalAcceptedQty}).`);
      }
      // Check line-level unit rate variance when matched by item_code / material_id
      for (const invLine of invItems) {
        const poLine = poItems.find(
          (p) =>
            (invLine.material_id && p.material_id === invLine.material_id) ||
            (invLine.item_code && p.item_code && String(p.item_code).toUpperCase() === String(invLine.item_code).toUpperCase())
        );
        if (poLine && Number(poLine.unit_rate) > 0) {
          const allowedRate = round2(Number(poLine.unit_rate) * (1 + priceTol / 100));
          if (Number(invLine.unit_rate) > allowedRate + 0.01) {
            hasPrice = true;
            issues.push(`${invLine.name || invLine.item_code}: Invoice rate ₹${invLine.unit_rate} > PO rate ₹${poLine.unit_rate} (+${priceTol}% tol).`);
          }
        }
      }
    } else if (totalOrderedQty > 0) {
      const acceptanceRatio = Math.min(1, totalAcceptedQty / totalOrderedQty);
      const allowedTotal = round2(details.po_total * acceptanceRatio * (1 + qtyTol / 100));
      details.ordered_qty = totalOrderedQty;
      details.accepted_qty = totalAcceptedQty;
      if (totalAcceptedQty <= 0) {
        hasQty = true;
        issues.push('Accepted GRN qty is 0.');
      } else if (acceptanceRatio < 1 && details.inv_total > allowedTotal + 2) {
        hasQty = true;
        issues.push(`Invoice ₹${details.inv_total.toFixed(2)} exceeds accepted GRN value ₹${allowedTotal.toFixed(2)} (${totalAcceptedQty}/${totalOrderedQty} qty).`);
      }
    }
  }

  // Overall price / total ceiling check against PO total
  const allowedGrandTotal = round2(details.po_total * (1 + priceTol / 100));
  if (details.inv_total > allowedGrandTotal + 2) {
    hasPrice = true;
    issues.push(`Invoice total ₹${details.inv_total.toFixed(2)} exceeds PO total ₹${details.po_total.toFixed(2)} (+${priceTol}% tolerance).`);
  }

  // GST rate / tax consistency check
  if (details.po_taxable > 0 && details.inv_taxable > 0) {
    const poTaxRate = round2(((details.po_total - details.po_taxable) / details.po_taxable) * 100);
    const invTaxRate = round2((details.inv_tax / details.inv_taxable) * 100);
    details.po_effective_gst_pct = poTaxRate;
    details.inv_effective_gst_pct = invTaxRate;
    if (Math.abs(poTaxRate - invTaxRate) > 0.5) {
      hasGst = true;
      issues.push(`Effective GST% mismatch: PO ${poTaxRate}% vs Invoice ${invTaxRate}%.`);
    }
  }

  details.issues = issues;
  const mismatchKinds = [hasPrice, hasQty, hasGst].filter(Boolean).length;
  if (mismatchKinds === 0) {
    return { status: 'MATCHED', paymentHold: false, holdReason: '', details };
  }
  const status = mismatchKinds > 1
    ? 'MULTI_MISMATCH'
    : hasPrice
      ? 'PRICE_MISMATCH'
      : hasQty
        ? 'QTY_MISMATCH'
        : 'GST_MISMATCH';
  return {
    status,
    paymentHold: true,
    holdReason: issues.join(' | '),
    details,
  };
}
