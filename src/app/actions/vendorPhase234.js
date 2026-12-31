'use server';

import {
  getOptionalAuthenticatedUser,
  UUID_RE,
  DEFAULT_SWAN_TENANT_ID,
} from '@/lib/serverAuthGuard';
import { getSubItemPermissions } from '@/utils/permissionUtils';
import {
  DEFAULT_APPROVAL_SLABS,
  calculatePoTotals,
  formatDocNumber,
  isInterstateSupply,
  normalizeCode,
  normalizeGstin,
  normalizePan,
  resolveRequiredApprovalSlabs,
  round2,
  round3,
} from '@/lib/vendorManagement';
import {
  buildLowStockPrSuggestions,
  computeVendorScorecard,
  evaluateInvoiceAnomalies,
} from '@/lib/vendorPhase234';
import { extractVendorInvoiceData } from '@/lib/vendorInvoiceOcr';
import {
  dispatchVendorNotification,
  resolvePortalUrl,
} from '@/lib/vendorNotifications';

const MISSING_CODES = new Set(['42P01', 'PGRST205', '42703']);

function isSchemaPending(error) {
  return Boolean(error && (MISSING_CODES.has(error.code) || /does not exist|schema cache/i.test(String(error.message || ''))));
}

function handleErr(error, fallback = 'Operation failed.') {
  if (isSchemaPending(error)) {
    return {
      success: false,
      schemaPending: true,
      error: 'Phase 2-4 tables pending. Run migrations/92_vendor_management_phase234.sql in Supabase SQL Editor.',
    };
  }
  return { success: false, error: error?.message || fallback };
}

async function requireActor({ subTab = null, write = false, manage = false, requestedTenantId = null } = {}) {
  const auth = await getOptionalAuthenticatedUser({ allowCustomer: false });
  if (!auth?.user?.id || auth.isCustomer) throw new Error('Please sign in again.');
  const db = auth.adminClient;
  const roleName = String(auth.roleRow?.role || '').trim();
  const isPrivileged = Boolean(auth.isMaster || auth.isAdmin);
  const mod = auth.roleRow?.module_access?.vendor_management;
  if (!isPrivileged && !(mod === true || mod?.view === true)) {
    throw new Error('No access to Vendor Management.');
  }
  if (subTab && !isPrivileged) {
    const sp = getSubItemPermissions(auth.roleRow?.module_access, roleName, 'vendor_management', subTab);
    if (!sp.view) throw new Error(`No access to "${subTab}".`);
    if (write && !(sp.add || sp.edit)) throw new Error(`Read-only access on "${subTab}".`);
  } else if (!isPrivileged && write && !(mod === true || mod?.add === true || mod?.edit === true)) {
    throw new Error('Read-only Vendor Management access.');
  }
  if (manage && !isPrivileged && mod?.is_manager !== true) {
    throw new Error('Manager/Admin privileges required.');
  }
  let tenantId = auth.tenantId || DEFAULT_SWAN_TENANT_ID;
  if (auth.isMaster && requestedTenantId && UUID_RE.test(String(requestedTenantId).trim())) {
    tenantId = String(requestedTenantId).trim();
  }
  return {
    db,
    tenantId,
    user: auth.user,
    isMaster: Boolean(auth.isMaster),
    isAdmin: Boolean(auth.isAdmin),
    actorName: auth.roleRow?.emp_name || auth.roleRow?.full_name || auth.roleRow?.name || auth.user.email || 'User',
    actorEmail: auth.user.email || '',
  };
}

async function writeAudit(actor, { action, entityType, entityId = '', summary = '', meta = {} }) {
  try {
    await actor.db.from('vm_audit_logs').insert({
      tenant_id: actor.tenantId,
      actor_type: 'EMPLOYEE',
      actor_id: actor.user.id,
      actor_name: actor.actorName,
      actor_email: actor.actorEmail,
      action,
      entity_type: entityType,
      entity_id: String(entityId || ''),
      summary: String(summary || '').slice(0, 600),
      meta_json: meta,
    });
  } catch {}
}

async function allocSeq(db, tenantId, seqField, prefixField, fallbackPrefix) {
  const { data: settings } = await db.from('vm_settings').select('*').eq('tenant_id', tenantId).maybeSingle();
  const seq = Math.max(1, Number(settings?.[seqField]) || 1);
  const prefix = String(settings?.[prefixField] || fallbackPrefix).trim() || fallbackPrefix;
  await db.from('vm_settings').update({ [seqField]: seq + 1 }).eq('tenant_id', tenantId);
  return { seq, prefix, settings };
}

// ============================================================================
// 1. PHASE 2-4 EXTENDED WORKSPACE DATA
// ============================================================================
export async function getVendorPhase234Data(requestedTenantId = null) {
  try {
    const actor = await requireActor({ requestedTenantId });
    const { db, tenantId } = actor;
    const [prs, rfqs, quotes, debitNotes, bankReqs, reminderRuns] = await Promise.all([
      db.from('vm_purchase_requisitions').select('*').eq('tenant_id', tenantId).order('created_at', { ascending: false }).limit(200),
      db.from('vm_rfqs').select('*').eq('tenant_id', tenantId).order('created_at', { ascending: false }).limit(200),
      db.from('vm_rfq_quotes').select('*').eq('tenant_id', tenantId).order('submitted_at', { ascending: false }).limit(500),
      db.from('vm_debit_notes').select('*').eq('tenant_id', tenantId).order('created_at', { ascending: false }).limit(200),
      db.from('vm_bank_change_requests').select('*').eq('tenant_id', tenantId).order('created_at', { ascending: false }).limit(100),
      db.from('vm_reminder_runs').select('*').eq('tenant_id', tenantId).order('created_at', { ascending: false }).limit(30),
    ]);
    const err = [prs.error, rfqs.error, quotes.error, debitNotes.error, bankReqs.error, reminderRuns.error].find(Boolean);
    if (err) return handleErr(err);
    return {
      success: true,
      data: {
        requisitions: prs.data || [],
        rfqs: rfqs.data || [],
        rfqQuotes: quotes.data || [],
        debitNotes: debitNotes.data || [],
        bankChangeRequests: bankReqs.data || [],
        reminderRuns: reminderRuns.data || [],
      },
    };
  } catch (err) {
    return { success: false, error: err?.message || 'Failed to load Phase 2-4 data.' };
  }
}

// ============================================================================
// 2. PURCHASE REQUISITIONS (PR)
// ============================================================================
export async function savePurchaseRequisition(payload, requestedTenantId = null) {
  try {
    const actor = await requireActor({ subTab: 'requisitions_rfq', write: true, requestedTenantId });
    const { db, tenantId } = actor;
    const lines = Array.isArray(payload?.line_items) ? payload.line_items.filter((i) => String(i?.name || '').trim() && Number(i?.qty) > 0) : [];
    if (lines.length === 0) return { success: false, error: 'Add at least one item/service line.' };

    const estimatedTotal = round2(lines.reduce((s, l) => s + (Number(l.qty) || 0) * (Number(l.estimated_rate || l.unit_rate || 0)), 0));
    const { seq, prefix } = await allocSeq(db, tenantId, 'pr_seq', 'pr_prefix', 'PR');
    const prNumber = formatDocNumber(prefix, seq);

    const { data, error } = await db
      .from('vm_purchase_requisitions')
      .insert({
        tenant_id: tenantId,
        pr_number: prNumber,
        department: String(payload?.department || 'General').trim(),
        order_type: ['GOODS', 'SERVICE', 'MIXED'].includes(String(payload?.order_type || '').toUpperCase()) ? String(payload.order_type).toUpperCase() : 'GOODS',
        priority: ['LOW', 'NORMAL', 'HIGH', 'URGENT'].includes(String(payload?.priority || '').toUpperCase()) ? String(payload.priority).toUpperCase() : 'NORMAL',
        required_by_date: payload?.required_by_date || null,
        line_items: lines,
        estimated_total: estimatedTotal,
        justification: String(payload?.justification || '').trim(),
        source_kind: ['MANUAL', 'LOW_STOCK_AUTO', 'MRP_BRIDGE'].includes(payload?.source_kind) ? payload.source_kind : 'MANUAL',
        status: payload?.submit_now ? 'PENDING_APPROVAL' : 'DRAFT',
        requested_by_user_id: actor.user.id,
        requested_by_name: actor.actorName,
      })
      .select('*')
      .single();
    if (error) return handleErr(error);

    await writeAudit(actor, {
      action: 'PR_CREATED',
      entityType: 'PR',
      entityId: data.id,
      summary: `${data.pr_number} (${data.priority}, ₹${estimatedTotal}) created`,
    });
    return { success: true, data };
  } catch (err) {
    return { success: false, error: err?.message || 'Failed to save PR.' };
  }
}

export async function actOnPurchaseRequisition({ prId, decision, remarks = '' }, requestedTenantId = null) {
  try {
    const actor = await requireActor({ subTab: 'requisitions_rfq', write: true, requestedTenantId });
    const { db, tenantId } = actor;
    if (!['APPROVED', 'REJECTED', 'CANCELLED'].includes(decision)) return { success: false, error: 'Invalid decision.' };
    const { data: pr } = await db.from('vm_purchase_requisitions').select('*').eq('tenant_id', tenantId).eq('id', prId).single();
    if (!pr) return { success: false, error: 'PR not found.' };
    if (decision === 'APPROVED' && pr.requested_by_user_id === actor.user.id && !actor.isMaster && !actor.isAdmin) {
      return { success: false, error: 'Maker–Checker rule: You cannot approve your own PR.' };
    }
    const { data, error } = await db.from('vm_purchase_requisitions').update({
      status: decision,
      approved_by_user_id: actor.user.id,
      approved_by_name: actor.actorName,
      approved_at: new Date().toISOString(),
      approval_remarks: String(remarks || '').trim(),
    }).eq('id', prId).eq('tenant_id', tenantId).select('*').single();
    if (error) return handleErr(error);
    await writeAudit(actor, { action: `PR_${decision}`, entityType: 'PR', entityId: prId, summary: `${pr.pr_number} → ${decision}` });
    return { success: true, data };
  } catch (err) {
    return { success: false, error: err?.message || 'PR action failed.' };
  }
}

export async function generateLowStockAutoPr(requestedTenantId = null) {
  try {
    const actor = await requireActor({ subTab: 'requisitions_rfq', write: true, requestedTenantId });
    const { db, tenantId } = actor;
    const [{ data: materials }, { data: pos }] = await Promise.all([
      db.from('vm_materials').select('*').eq('tenant_id', tenantId).eq('is_active', true),
      db.from('vm_purchase_orders').select('workflow_status, line_items').eq('tenant_id', tenantId),
    ]);
    const suggestions = buildLowStockPrSuggestions(materials || [], pos || []).filter((s) => !s.has_open_po);
    if (suggestions.length === 0) {
      return { success: false, error: 'No low-stock items without an open PO found.' };
    }
    return savePurchaseRequisition({
      department: 'Store / Inventory',
      order_type: 'GOODS',
      priority: 'HIGH',
      source_kind: 'LOW_STOCK_AUTO',
      submit_now: true,
      justification: `Auto-generated for ${suggestions.length} low-stock item(s).`,
      line_items: suggestions.map((s) => ({
        material_id: s.material_id,
        item_code: s.item_code,
        name: s.name,
        uom: s.uom,
        qty: s.suggested_qty,
        estimated_rate: s.estimated_rate,
      })),
    }, requestedTenantId);
  } catch (err) {
    return { success: false, error: err?.message || 'Auto-PR generation failed.' };
  }
}

// ============================================================================
// 3. MULTI-VENDOR RFQ & AUTO L1 AWARD -> 1-CLICK PO
// ============================================================================
export async function createRfqFromPr(payload, requestedTenantId = null) {
  try {
    const actor = await requireActor({ subTab: 'requisitions_rfq', write: true, requestedTenantId });
    const { db, tenantId } = actor;
    const vendorIds = Array.isArray(payload?.invited_vendor_ids) ? payload.invited_vendor_ids.filter((id) => UUID_RE.test(id)) : [];
    if (vendorIds.length === 0) return { success: false, error: 'Invite at least 1 vendor to the RFQ.' };

    const lines = Array.isArray(payload?.line_items) ? payload.line_items.filter((i) => String(i?.name || '').trim() && Number(i?.qty) > 0) : [];
    if (lines.length === 0) return { success: false, error: 'RFQ requires at least one item line.' };

    const { seq, prefix, settings } = await allocSeq(db, tenantId, 'rfq_seq', 'rfq_prefix', 'RFQ');
    const rfqNumber = formatDocNumber(prefix, seq);
    const baselineEst = round2(lines.reduce((s, l) => s + (Number(l.qty) || 0) * (Number(l.estimated_rate || l.unit_rate || 0)), 0));

    const { data: rfq, error } = await db
      .from('vm_rfqs')
      .insert({
        tenant_id: tenantId,
        rfq_number: rfqNumber,
        pr_id: payload?.pr_id && UUID_RE.test(payload.pr_id) ? payload.pr_id : null,
        title: String(payload?.title || `RFQ ${rfqNumber}`).trim(),
        order_type: ['GOODS', 'SERVICE', 'MIXED'].includes(payload?.order_type) ? payload.order_type : 'GOODS',
        line_items: lines,
        invited_vendor_ids: vendorIds,
        due_date: payload?.due_date || null,
        baseline_estimated_total: baselineEst,
        remarks: String(payload?.remarks || '').trim(),
        created_by_user_id: actor.user.id,
        created_by_name: actor.actorName,
      })
      .select('*')
      .single();
    if (error) return handleErr(error);

    if (rfq.pr_id) {
      await db.from('vm_purchase_requisitions').update({ status: 'RFQ_OPEN', linked_rfq_id: rfq.id }).eq('id', rfq.pr_id).eq('tenant_id', tenantId);
    }

    // Notify invited vendors via Email + WhatsApp + Portal
    const { data: vendors } = await db.from('vm_vendors').select('*').eq('tenant_id', tenantId).in('id', vendorIds);
    const portalUrl = resolvePortalUrl(settings);
    const itemSummary = lines.slice(0, 6).map((l, i) => `${i + 1}. ${l.name} (${l.qty} ${l.uom || 'Pcs'})`).join('\n');
    for (const v of vendors || []) {
      await dispatchVendorNotification({
        db,
        tenantId,
        settings,
        vendor: v,
        eventType: 'RFQ_INVITED',
        subject: `Quotation Request (${rfq.rfq_number}) — ${settings?.company_legal_name || 'Procurement'}`,
        messageText: [
          `Hello ${v.primary_contact_name || v.company_name},`,
          ``,
          `You are invited to submit your best quotation for *${rfq.title}* (${rfq.rfq_number}).`,
          `Due Date: ${rfq.due_date || 'ASAP'}`,
          ``,
          itemSummary,
          ``,
          `Submit your quote directly on Vendor Portal: ${portalUrl}`,
          `Username: ${v.portal_username || v.vendor_code}`,
        ].join('\n'),
      });
    }

    await writeAudit(actor, {
      action: 'RFQ_CREATED',
      entityType: 'RFQ',
      entityId: rfq.id,
      summary: `${rfq.rfq_number} broadcast to ${vendorIds.length} vendor(s)`,
    });
    return { success: true, data: rfq };
  } catch (err) {
    return { success: false, error: err?.message || 'RFQ creation failed.' };
  }
}

export async function recordManualRfqQuote(payload, requestedTenantId = null) {
  try {
    const actor = await requireActor({ subTab: 'requisitions_rfq', write: true, requestedTenantId });
    const { db, tenantId } = actor;
    const { rfq_id, vendor_id } = payload || {};
    if (!UUID_RE.test(rfq_id || '') || !UUID_RE.test(vendor_id || '')) return { success: false, error: 'Invalid RFQ or Vendor.' };
    const lines = Array.isArray(payload?.line_items) ? payload.line_items : [];
    const calc = calculatePoTotals(lines, false);

    const { data, error } = await db
      .from('vm_rfq_quotes')
      .upsert({
        tenant_id: tenantId,
        rfq_id,
        vendor_id,
        line_items: calc.items,
        subtotal: calc.taxable_total,
        tax_total: round2(calc.cgst_total + calc.sgst_total + calc.igst_total),
        grand_total: calc.grand_total,
        delivery_days: Math.max(0, Number(payload?.delivery_days) || 7),
        credit_days: Math.max(0, Number(payload?.credit_days) || 30),
        valid_till: payload?.valid_till || null,
        payment_terms: String(payload?.payment_terms || `Net ${payload?.credit_days || 30}`).trim(),
        remarks: String(payload?.remarks || '').trim(),
        submitted_by_vendor: false,
        submitted_at: new Date().toISOString(),
      }, { onConflict: 'rfq_id,vendor_id' })
      .select('*')
      .single();
    if (error) return handleErr(error);
    return { success: true, data };
  } catch (err) {
    return { success: false, error: err?.message || 'Failed to record quote.' };
  }
}

export async function awardRfqToPo({ rfqId, quoteId }, requestedTenantId = null) {
  try {
    const actor = await requireActor({ subTab: 'requisitions_rfq', write: true, requestedTenantId });
    const { db, tenantId } = actor;
    const [{ data: rfq }, { data: quote }, { data: allQuotes }, { data: settings }] = await Promise.all([
      db.from('vm_rfqs').select('*').eq('tenant_id', tenantId).eq('id', rfqId).single(),
      db.from('vm_rfq_quotes').select('*').eq('tenant_id', tenantId).eq('id', quoteId).single(),
      db.from('vm_rfq_quotes').select('grand_total').eq('tenant_id', tenantId).eq('rfq_id', rfqId),
      db.from('vm_settings').select('*').eq('tenant_id', tenantId).maybeSingle(),
    ]);
    if (!rfq || !quote) return { success: false, error: 'RFQ or Quote not found.' };

    const { data: vendor } = await db.from('vm_vendors').select('*').eq('tenant_id', tenantId).eq('id', quote.vendor_id).single();
    if (!vendor) return { success: false, error: 'Vendor not found.' };

    const interstate = isInterstateSupply(settings?.company_state, vendor.state, settings?.company_gstin, vendor.gstin);
    const calc = calculatePoTotals(quote.line_items || rfq.line_items || [], interstate);
    const slabs = resolveRequiredApprovalSlabs(calc.grand_total, settings?.approval_slabs || DEFAULT_APPROVAL_SLABS);
    const { seq, prefix } = await allocSeq(db, tenantId, 'po_seq', 'po_prefix', 'PO');
    const poNumber = formatDocNumber(prefix, seq);

    const { data: po, error: poErr } = await db.from('vm_purchase_orders').insert({
      tenant_id: tenantId,
      po_number: poNumber,
      order_type: rfq.order_type || 'GOODS',
      vendor_id: vendor.id,
      po_date: new Date().toISOString().slice(0, 10),
      expected_delivery_date: new Date(Date.now() + (Number(quote.delivery_days) || 7) * 86400000).toISOString().slice(0, 10),
      billing_address: settings?.company_billing_address || '',
      delivery_address: settings?.company_delivery_address || '',
      place_of_supply: vendor.state || settings?.company_state || '',
      is_interstate: interstate,
      payment_terms: quote.payment_terms || vendor.payment_terms || `Net ${quote.credit_days || 30}`,
      credit_days: Number(quote.credit_days) || vendor.credit_days || 30,
      line_items: calc.items,
      subtotal: calc.subtotal,
      discount_total: calc.discount_total,
      taxable_total: calc.taxable_total,
      cgst_total: calc.cgst_total,
      sgst_total: calc.sgst_total,
      igst_total: calc.igst_total,
      grand_total: calc.grand_total,
      terms_conditions: settings?.default_terms || '',
      internal_notes: `Awarded from ${rfq.rfq_number}`,
      approval_status: 'PENDING_APPROVAL',
      workflow_status: 'PENDING_APPROVAL',
      current_approval_level: slabs[0].level,
      required_approval_levels: slabs.length,
      created_by_user_id: actor.user.id,
      created_by_email: actor.actorEmail,
      created_by_name: actor.actorName,
    }).select('*').single();
    if (poErr) return handleErr(poErr);

    await db.from('vm_po_approvals').insert(
      slabs.map((s, idx) => ({
        tenant_id: tenantId,
        po_id: po.id,
        level: s.level,
        slab_label: s.label,
        required_roles: s.approver_roles,
        required_user_ids: s.approver_user_ids,
        status: idx === 0 ? 'PENDING' : 'WAITING',
      }))
    );

    const maxQuote = Math.max(...(allQuotes || []).map((q) => Number(q.grand_total) || 0), 0);
    const baseline = Number(rfq.baseline_estimated_total) > maxQuote ? Number(rfq.baseline_estimated_total) : maxQuote;
    const savings = Math.max(0, round2(baseline - calc.grand_total));

    await db.from('vm_rfq_quotes').update({ is_selected: false }).eq('rfq_id', rfq.id).eq('tenant_id', tenantId);
    await db.from('vm_rfq_quotes').update({ is_selected: true }).eq('id', quote.id).eq('tenant_id', tenantId);
    await db.from('vm_rfqs').update({
      status: 'AWARDED',
      awarded_vendor_id: vendor.id,
      awarded_quote_id: quote.id,
      awarded_po_id: po.id,
      awarded_total: calc.grand_total,
      savings_amount: savings,
    }).eq('id', rfq.id).eq('tenant_id', tenantId);

    if (rfq.pr_id) {
      await db.from('vm_purchase_requisitions').update({ status: 'PO_CREATED', linked_po_id: po.id }).eq('id', rfq.pr_id).eq('tenant_id', tenantId);
    }

    await writeAudit(actor, {
      action: 'RFQ_AWARDED_TO_PO',
      entityType: 'RFQ',
      entityId: rfq.id,
      summary: `${rfq.rfq_number} awarded to ${vendor.company_name} → ${po.po_number} (Savings: ₹${savings})`,
    });
    return { success: true, data: { po, savings } };
  } catch (err) {
    return { success: false, error: err?.message || 'Award failed.' };
  }
}

// ============================================================================
// 4. RETURNS & DEBIT NOTES
// ============================================================================
export async function createDebitNote(payload, requestedTenantId = null) {
  try {
    const actor = await requireActor({ subTab: 'debit_notes', write: true, requestedTenantId });
    const { db, tenantId } = actor;
    if (!UUID_RE.test(payload?.vendor_id || '')) return { success: false, error: 'Select a valid vendor.' };

    const lines = Array.isArray(payload?.line_items) ? payload.line_items.filter((i) => Number(i?.qty) > 0 && Number(i?.unit_rate) >= 0) : [];
    const taxable = lines.length > 0
      ? round2(lines.reduce((s, l) => s + (Number(l.qty) || 0) * (Number(l.unit_rate) || 0), 0))
      : round2(payload?.taxable_amount || 0);
    const tax = lines.length > 0
      ? round2(lines.reduce((s, l) => s + ((Number(l.qty) || 0) * (Number(l.unit_rate) || 0) * (Number(l.gst_rate ?? 18))) / 100, 0))
      : round2(payload?.tax_amount || 0);
    const total = round2(taxable + tax);
    if (total <= 0) return { success: false, error: 'Debit note total must be greater than zero.' };

    const { seq, prefix, settings } = await allocSeq(db, tenantId, 'debit_note_seq', 'debit_note_prefix', 'DN');
    const dnNumber = formatDocNumber(prefix, seq);

    const { data: dn, error } = await db.from('vm_debit_notes').insert({
      tenant_id: tenantId,
      debit_note_number: dnNumber,
      po_id: payload?.po_id && UUID_RE.test(payload.po_id) ? payload.po_id : null,
      grn_id: payload?.grn_id && UUID_RE.test(payload.grn_id) ? payload.grn_id : null,
      vendor_id: payload.vendor_id,
      issue_date: payload?.issue_date || new Date().toISOString().slice(0, 10),
      reason: payload?.reason || 'QUALITY_REJECTED',
      line_items: lines,
      taxable_amount: taxable,
      tax_amount: tax,
      total_amount: total,
      stock_deducted: Boolean(payload?.deduct_stock),
      status: 'ISSUED',
      notes: String(payload?.notes || '').trim(),
      created_by_user_id: actor.user.id,
      created_by_name: actor.actorName,
    }).select('*').single();
    if (error) return handleErr(error);

    if (payload?.deduct_stock) {
      for (const l of lines) {
        if (!l.material_id || !UUID_RE.test(l.material_id)) continue;
        const { data: mat } = await db.from('vm_materials').select('id, current_stock, track_stock').eq('id', l.material_id).eq('tenant_id', tenantId).maybeSingle();
        if (!mat || !mat.track_stock) continue;
        const qty = Math.abs(round3(l.qty));
        const nextBal = Math.max(0, round3(Number(mat.current_stock || 0) - qty));
        await db.from('vm_materials').update({ current_stock: nextBal }).eq('id', mat.id).eq('tenant_id', tenantId);
        await db.from('vm_stock_ledger').insert({
          tenant_id: tenantId,
          material_id: mat.id,
          txn_type: 'RETURN_TO_VENDOR',
          qty_change: -qty,
          balance_after: nextBal,
          unit_rate: round2(l.unit_rate || 0),
          ref_type: 'DEBIT_NOTE',
          ref_id: dn.id,
          ref_number: dn.debit_note_number,
          remarks: `Return / Debit Note ${dn.debit_note_number}`,
          actor_name: actor.actorName,
        });
      }
    }

    // Notify vendor via Email + WhatsApp + Portal
    const { data: vendor } = await db.from('vm_vendors').select('*').eq('id', payload.vendor_id).eq('tenant_id', tenantId).single();
    if (vendor) {
      const portalUrl = resolvePortalUrl(settings);
      await dispatchVendorNotification({
        db,
        tenantId,
        settings,
        vendor,
        eventType: 'DEBIT_NOTE_ISSUED',
        subject: `Debit Note Issued: ${dn.debit_note_number} — ₹${total}`,
        messageText: `Hello ${vendor.primary_contact_name || vendor.company_name},\n\nDebit Note *${dn.debit_note_number}* of *₹${total.toFixed(2)}* has been issued.\nReason: ${dn.reason}\nNotes: ${dn.notes || '-'}\n\nView details on Vendor Portal: ${portalUrl}`,
      });
    }

    await writeAudit(actor, { action: 'DEBIT_NOTE_CREATED', entityType: 'DEBIT_NOTE', entityId: dn.id, summary: `${dn.debit_note_number} — ₹${total} (${dn.reason})` });
    return { success: true, data: dn };
  } catch (err) {
    return { success: false, error: err?.message || 'Failed to create Debit Note.' };
  }
}

export async function settleDebitNote({ debitNoteId, status = 'SETTLED', settlementRef = '' }, requestedTenantId = null) {
  try {
    const actor = await requireActor({ subTab: 'debit_notes', write: true, requestedTenantId });
    const { data, error } = await actor.db
      .from('vm_debit_notes')
      .update({
        status,
        settlement_ref: String(settlementRef || '').trim(),
        settled_at: status === 'SETTLED' ? new Date().toISOString() : null,
      })
      .eq('tenant_id', actor.tenantId)
      .eq('id', debitNoteId)
      .select('*')
      .single();
    if (error) return handleErr(error);
    await writeAudit(actor, { action: 'DEBIT_NOTE_UPDATED', entityType: 'DEBIT_NOTE', entityId: debitNoteId, summary: `${data.debit_note_number} → ${status}` });
    return { success: true, data };
  } catch (err) {
    return { success: false, error: err?.message || 'Failed to update Debit Note.' };
  }
}

// ============================================================================
// 5. BANK-CHANGE MAKER–CHECKER APPROVAL (Phase 3)
// ============================================================================
export async function reviewBankChangeRequest({ requestId, decision, remarks = '' }, requestedTenantId = null) {
  try {
    const actor = await requireActor({ subTab: 'vendors', write: true, manage: true, requestedTenantId });
    const { db, tenantId } = actor;
    if (!['APPROVED', 'REJECTED'].includes(decision)) return { success: false, error: 'Invalid decision.' };
    const { data: req } = await db.from('vm_bank_change_requests').select('*').eq('tenant_id', tenantId).eq('id', requestId).single();
    if (!req || req.status !== 'PENDING') return { success: false, error: 'Request not found or already reviewed.' };
    if (req.requested_by_user_id === actor.user.id && !actor.isMaster) {
      return { success: false, error: 'Maker–Checker rule: You cannot approve a bank change that you requested.' };
    }

    await db.from('vm_bank_change_requests').update({
      status: decision,
      reviewed_by_user_id: actor.user.id,
      reviewed_by_name: actor.actorName,
      review_remarks: String(remarks || '').trim(),
      reviewed_at: new Date().toISOString(),
    }).eq('id', req.id).eq('tenant_id', tenantId);

    if (decision === 'APPROVED') {
      const nb = req.new_bank_json || {};
      await db.from('vm_vendors').update({
        bank_name: nb.bank_name || '',
        bank_account_holder: nb.bank_account_holder || '',
        bank_account_no: nb.bank_account_no || '',
        bank_ifsc: nb.bank_ifsc || '',
        bank_branch: nb.bank_branch || '',
        bank_change_pending: false,
        pending_bank_json: null,
      }).eq('id', req.vendor_id).eq('tenant_id', tenantId);
    } else {
      await db.from('vm_vendors').update({
        bank_change_pending: false,
        pending_bank_json: null,
      }).eq('id', req.vendor_id).eq('tenant_id', tenantId);
    }

    await writeAudit(actor, { action: `BANK_CHANGE_${decision}`, entityType: 'VENDOR', entityId: req.vendor_id, summary: `Bank change request ${decision} by ${actor.actorName}` });
    return { success: true };
  } catch (err) {
    return { success: false, error: err?.message || 'Bank change review failed.' };
  }
}

// ============================================================================
// 6. BULK EXCEL IMPORT (Materials, Vendors, Rate Cards)
// ============================================================================
export async function bulkImportVendorEntities({ entity, rows = [] }, requestedTenantId = null) {
  try {
    const subTab = entity === 'vendors' ? 'vendors' : entity === 'rate_cards' ? 'rate_cards' : 'materials';
    const actor = await requireActor({ subTab, write: true, requestedTenantId });
    const { db, tenantId } = actor;
    if (!Array.isArray(rows) || rows.length === 0) return { success: false, error: 'No rows found in uploaded Excel.' };

    let imported = 0;
    const errors = [];

    if (entity === 'materials') {
      for (let i = 0; i < rows.length; i++) {
        const r = rows[i];
        if (!r?.name || !r?.item_code) { errors.push(`Row ${i + 2}: item_code & name required`); continue; }
        const isSvc = ['SERVICE', 'AMC', 'SOFTWARE'].includes(String(r.item_kind || '').toUpperCase());
        const { error } = await db.from('vm_materials').upsert({
          tenant_id: tenantId,
          item_code: normalizeCode(r.item_code),
          item_kind: String(r.item_kind || 'RAW_MATERIAL').toUpperCase(),
          name: String(r.name).trim(),
          category: String(r.category || 'General').trim(),
          hsn_sac: String(r.hsn_sac || '').trim(),
          gst_rate: round2(r.gst_rate ?? 18),
          uom: String(r.uom || (isSvc ? 'Job' : 'Pcs')).trim(),
          standard_rate: round2(r.standard_rate || 0),
          current_stock: isSvc ? 0 : round3(r.opening_stock || 0),
          min_stock_level: isSvc ? 0 : round3(r.min_stock_level || 0),
          track_stock: !isSvc,
          specification: String(r.specification || '').trim(),
        }, { onConflict: 'tenant_id,item_code' });
        if (error) errors.push(`Row ${i + 2}: ${error.message}`);
        else imported += 1;
      }
    } else if (entity === 'vendors') {
      for (let i = 0; i < rows.length; i++) {
        const r = rows[i];
        if (!r?.company_name || !r?.vendor_code) { errors.push(`Row ${i + 2}: vendor_code & company_name required`); continue; }
        const { error } = await db.from('vm_vendors').upsert({
          tenant_id: tenantId,
          vendor_code: normalizeCode(r.vendor_code),
          company_name: String(r.company_name).trim(),
          vendor_type: String(r.vendor_type || 'BOTH').toUpperCase(),
          category: String(r.category || 'General').trim(),
          tier: String(r.tier || 'REGULAR').toUpperCase(),
          onboarding_stage: String(r.onboarding_stage || 'S00').toUpperCase(),
          gstin: normalizeGstin(r.gstin || ''),
          pan: normalizePan(r.pan || ''),
          primary_contact_name: String(r.primary_contact_name || '').trim(),
          phone: String(r.phone || '').trim(),
          email: String(r.email || '').trim(),
          state: String(r.state || '').trim(),
          city: String(r.city || '').trim(),
          credit_days: Number(r.credit_days) || 30,
          payment_terms: `Net ${Number(r.credit_days) || 30}`,
          is_msme: String(r.is_msme || '').toLowerCase() === 'true' || r.is_msme === true || String(r.is_msme || '').toUpperCase() === 'YES',
          portal_username: normalizeCode(r.vendor_code).toLowerCase(),
        }, { onConflict: 'tenant_id,vendor_code' });
        if (error) errors.push(`Row ${i + 2}: ${error.message}`);
        else imported += 1;
      }
    } else if (entity === 'rate_cards') {
      const [{ data: vs }, { data: ms }] = await Promise.all([
        db.from('vm_vendors').select('id, vendor_code').eq('tenant_id', tenantId),
        db.from('vm_materials').select('id, item_code').eq('tenant_id', tenantId),
      ]);
      const vByCode = Object.fromEntries((vs || []).map((v) => [String(v.vendor_code).toUpperCase(), v.id]));
      const mByCode = Object.fromEntries((ms || []).map((m) => [String(m.item_code).toUpperCase(), m.id]));
      for (let i = 0; i < rows.length; i++) {
        const r = rows[i];
        const vid = vByCode[normalizeCode(r.vendor_code || '')];
        const mid = mByCode[normalizeCode(r.item_code || '')];
        if (!vid || !mid || !(Number(r.unit_rate) > 0)) { errors.push(`Row ${i + 2}: invalid vendor_code / item_code / unit_rate`); continue; }
        const { error } = await db.from('vm_vendor_rate_cards').upsert({
          tenant_id: tenantId,
          vendor_id: vid,
          material_id: mid,
          unit_rate: round2(r.unit_rate),
          gst_rate: round2(r.gst_rate ?? 18),
          moq: round3(r.moq || 1),
          lead_time_days: Number(r.lead_time_days) || 7,
          credit_days: Number(r.credit_days) || 30,
          valid_to: r.valid_to ? String(r.valid_to).slice(0, 10) : null,
          is_preferred: String(r.is_preferred || '').toLowerCase() === 'true',
          is_backup: String(r.is_backup || '').toLowerCase() === 'true',
        }, { onConflict: 'tenant_id,vendor_id,material_id' });
        if (error) errors.push(`Row ${i + 2}: ${error.message}`);
        else imported += 1;
      }
    }

    await writeAudit(actor, { action: 'BULK_IMPORT', entityType: entity.toUpperCase(), summary: `Imported ${imported}/${rows.length} ${entity} row(s)` });
    return { success: true, imported, total: rows.length, errors: errors.slice(0, 20) };
  } catch (err) {
    return { success: false, error: err?.message || 'Bulk import failed.' };
  }
}

// ============================================================================
// 7. VENDOR SCORECARD RECOMPUTE (Phase 4)
// ============================================================================
export async function recomputeVendorScorecards(requestedTenantId = null) {
  try {
    const actor = await requireActor({ subTab: 'analytics_scorecard', write: true, requestedTenantId });
    const { db, tenantId } = actor;
    const [{ data: vendors }, { data: pos }, { data: grns }, { data: invs }, { data: rfqs }, { data: quotes }] = await Promise.all([
      db.from('vm_vendors').select('id').eq('tenant_id', tenantId),
      db.from('vm_purchase_orders').select('*').eq('tenant_id', tenantId),
      db.from('vm_grn_receipts').select('*').eq('tenant_id', tenantId),
      db.from('vm_vendor_invoices').select('*').eq('tenant_id', tenantId),
      db.from('vm_rfqs').select('id, created_at').eq('tenant_id', tenantId),
      db.from('vm_rfq_quotes').select('rfq_id, vendor_id, submitted_at').eq('tenant_id', tenantId),
    ]);
    let updated = 0;
    const nowIso = new Date().toISOString();
    for (const v of vendors || []) {
      const sc = computeVendorScorecard({
        vendorId: v.id,
        purchaseOrders: pos || [],
        grnReceipts: grns || [],
        invoices: invs || [],
        rfqs: rfqs || [],
        rfqQuotes: quotes || [],
      });
      await db.from('vm_vendors').update({
        rating_score: sc.rating_score,
        score_otd_pct: sc.score_otd_pct,
        score_qc_pct: sc.score_qc_pct,
        score_invoice_acc_pct: sc.score_invoice_acc_pct,
        score_rfq_resp_hrs: sc.score_rfq_resp_hrs,
        score_total_pos: sc.score_total_pos,
        score_updated_at: nowIso,
      }).eq('id', v.id).eq('tenant_id', tenantId);
      updated += 1;
    }
    await writeAudit(actor, { action: 'SCORECARDS_RECOMPUTED', entityType: 'VENDOR', summary: `Recomputed performance scorecards for ${updated} vendor(s)` });
    return { success: true, updated };
  } catch (err) {
    return handleErr(err);
  }
}

// ============================================================================
// 8. AI INVOICE OCR SCAN + FRAUD ANOMALY CHECK (Phase 4)
// ============================================================================
export async function scanVendorInvoiceAction({ base64Data = '', mimeType = '', rawText = '', poId = '' }, requestedTenantId = null) {
  try {
    const actor = await requireActor({ subTab: 'invoices_payments', requestedTenantId });
    const ocr = await extractVendorInvoiceData({ base64Data, mimeType, rawText });
    if (!ocr.success) return ocr;

    let anomalies = [];
    if (poId && UUID_RE.test(poId)) {
      const { data: po } = await actor.db.from('vm_purchase_orders').select('*').eq('tenant_id', actor.tenantId).eq('id', poId).maybeSingle();
      if (po) {
        const [{ data: vendor }, { data: existingInvs }] = await Promise.all([
          actor.db.from('vm_vendors').select('*').eq('tenant_id', actor.tenantId).eq('id', po.vendor_id).maybeSingle(),
          actor.db.from('vm_vendor_invoices').select('vendor_id, invoice_number, invoice_date, total_amount').eq('tenant_id', actor.tenantId).eq('vendor_id', po.vendor_id),
        ]);
        anomalies = evaluateInvoiceAnomalies({ invoice: ocr.data, existingInvoices: existingInvs || [], vendor, po });
      }
    }
    return { success: true, data: ocr.data, anomalies };
  } catch (err) {
    return { success: false, error: err?.message || 'Invoice scan failed.' };
  }
}

// ============================================================================
// 9. AUTOMATED REMINDER SWEEP (Phase 3 — On-Demand + Cron Shared Helper)
// ============================================================================
export async function runVendorReminderSweepForTenant({ db, tenantId, triggerSource = 'CRON', triggeredBy = 'System Cron' }) {
  const { data: settings } = await db.from('vm_settings').select('*').eq('tenant_id', tenantId).maybeSingle();
  if (!settings || settings.auto_reminders_enabled === false) {
    return { alertsSent: 0, summary: { skipped: 'Auto reminders disabled' } };
  }

  const now = Date.now();
  const todayStr = new Date(now).toISOString().slice(0, 10);
  const ackHours = Math.max(1, Number(settings.remind_po_ack_hours) || 24);
  const delDays = Math.max(1, Number(settings.remind_delivery_days_before) || 2);
  const msmeDays = Math.max(1, Number(settings.remind_msme_days_before) || 7);
  const rateDays = Math.max(1, Number(settings.remind_rate_expiry_days) || 15);
  const portalUrl = resolvePortalUrl(settings);

  const [{ data: pos }, { data: vendors }, { data: invs }, { data: rateCards }, { data: existingToday }] = await Promise.all([
    db.from('vm_purchase_orders').select('*').eq('tenant_id', tenantId).in('workflow_status', ['SENT', 'ACKNOWLEDGED', 'PARTIALLY_DISPATCHED', 'PARTIALLY_RECEIVED']),
    db.from('vm_vendors').select('*').eq('tenant_id', tenantId),
    db.from('vm_vendor_invoices').select('*').eq('tenant_id', tenantId).neq('payment_status', 'PAID'),
    db.from('vm_vendor_rate_cards').select('*').eq('tenant_id', tenantId).eq('is_active', true),
    db.from('vm_notification_logs').select('event_type, po_id, vendor_id').eq('tenant_id', tenantId).gte('created_at', `${todayStr}T00:00:00.000Z`),
  ]);

  const vendorMap = Object.fromEntries((vendors || []).map((v) => [v.id, v]));
  const sentTodayKeys = new Set((existingToday || []).map((l) => `${l.event_type}:${l.po_id || ''}:${l.vendor_id || ''}`));
  let alertsSent = 0;
  const summary = { po_ack: 0, delivery_due: 0, overdue: 0, msme_due: 0, rate_expiry: 0 };

  for (const po of pos || []) {
    const v = vendorMap[po.vendor_id];
    if (!v) continue;

    // 24h unacknowledged PO reminder
    if (po.workflow_status === 'SENT' && po.vendor_ack_status === 'PENDING' && po.last_notified_at) {
      const ageHrs = (now - new Date(po.last_notified_at).getTime()) / 3600000;
      const key = `REMIND_PO_ACK:${po.id}:${v.id}`;
      if (ageHrs >= ackHours && !sentTodayKeys.has(key)) {
        await dispatchVendorNotification({
          db, tenantId, settings, vendor: v, po,
          eventType: 'REMIND_PO_ACK',
          subject: `Reminder: Please Acknowledge PO ${po.po_number}`,
          messageText: `Hello ${v.primary_contact_name || v.company_name},\n\nReminder: PO *${po.po_number}* is still awaiting acknowledgement on Vendor Portal.\nPlease Accept/Propose Date: ${portalUrl}`,
        });
        sentTodayKeys.add(key);
        summary.po_ack += 1;
        alertsSent += 1;
      }
    }

    // Pre-delivery / Overdue reminders
    const due = po.order_type === 'SERVICE' ? po.service_end_date : po.expected_delivery_date;
    if (due) {
      const diffDays = Math.ceil((new Date(due).getTime() - now) / 86400000);
      if (diffDays <= delDays && diffDays >= 0) {
        const key = `REMIND_DELIVERY_DUE:${po.id}:${v.id}`;
        if (!sentTodayKeys.has(key)) {
          await dispatchVendorNotification({
            db, tenantId, settings, vendor: v, po,
            eventType: 'REMIND_DELIVERY_DUE',
            subject: `Upcoming Delivery Reminder: PO ${po.po_number} (Due ${due})`,
            messageText: `Hello ${v.primary_contact_name || v.company_name},\n\nPO *${po.po_number}* is due on *${due}*. Please confirm dispatch details on Vendor Portal: ${portalUrl}`,
          });
          sentTodayKeys.add(key);
          summary.delivery_due += 1;
          alertsSent += 1;
        }
      } else if (diffDays < 0) {
        const key = `REMIND_PO_OVERDUE:${po.id}:${v.id}`;
        if (!sentTodayKeys.has(key)) {
          await dispatchVendorNotification({
            db, tenantId, settings, vendor: v, po,
            eventType: 'REMIND_PO_OVERDUE',
            subject: `OVERDUE Alert: PO ${po.po_number} (Was due ${due})`,
            messageText: `Hello ${v.primary_contact_name || v.company_name},\n\nPO *${po.po_number}* is overdue (due date was *${due}*). Please urgently share revised delivery status: ${portalUrl}`,
          });
          sentTodayKeys.add(key);
          summary.overdue += 1;
          alertsSent += 1;
        }
      }
    }
  }

  // MSME 45-day alerts (logged as INTERNAL alert for Accounts team)
  const msmeLimitDate = new Date(now + msmeDays * 86400000).toISOString().slice(0, 10);
  for (const inv of invs || []) {
    if (inv.msme_due_date && inv.msme_due_date <= msmeLimitDate) {
      summary.msme_due += 1;
    }
  }

  // Rate card expiry alerts
  const rateLimitDate = new Date(now + rateDays * 86400000).toISOString().slice(0, 10);
  for (const rc of rateCards || []) {
    if (rc.valid_to && rc.valid_to <= rateLimitDate) {
      summary.rate_expiry += 1;
    }
  }

  try {
    await db.from('vm_reminder_runs').insert({
      tenant_id: tenantId,
      run_date: todayStr,
      trigger_source: triggerSource,
      alerts_sent: alertsSent,
      summary_json: summary,
      triggered_by: triggeredBy,
    });
  } catch {}

  return { alertsSent, summary };
}

export async function triggerVendorRemindersNow(requestedTenantId = null) {
  try {
    const actor = await requireActor({ subTab: 'notifications_audit', write: true, requestedTenantId });
    const res = await runVendorReminderSweepForTenant({
      db: actor.db,
      tenantId: actor.tenantId,
      triggerSource: 'MANUAL',
      triggeredBy: actor.actorName,
    });
    return { success: true, ...res };
  } catch (err) {
    return handleErr(err);
  }
}

// ============================================================================
// 10. READ-ONLY MRP SUPPLY BRIDGE (Phase 4 — ready for future mrp/mrp_against)
// ============================================================================
export async function getVendorMrpSupplySummary(requestedTenantId = null) {
  try {
    const actor = await requireActor({ requestedTenantId });
    const [{ data: materials }, { data: pos }] = await Promise.all([
      actor.db.from('vm_materials').select('id, item_code, name, uom, current_stock, min_stock_level, last_purchase_rate, standard_rate, preferred_vendor_id').eq('tenant_id', actor.tenantId).eq('track_stock', true).eq('is_active', true),
      actor.db.from('vm_purchase_orders').select('po_number, expected_delivery_date, workflow_status, line_items').eq('tenant_id', actor.tenantId).in('workflow_status', ['APPROVED', 'SENT', 'ACKNOWLEDGED', 'PARTIALLY_DISPATCHED', 'DISPATCHED', 'PARTIALLY_RECEIVED']),
    ]);
    return {
      success: true,
      materials: materials || [],
      inboundPos: pos || [],
      lowStockSuggestions: buildLowStockPrSuggestions(materials || [], pos || []),
    };
  } catch (err) {
    return handleErr(err);
  }
}
