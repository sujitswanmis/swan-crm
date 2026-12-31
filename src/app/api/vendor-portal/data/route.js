import { NextResponse } from 'next/server';
import { getGuardAdminClient } from '@/lib/serverAuthGuard';
import {
  VENDOR_PORTAL_COOKIE,
  parseCookiesHeader,
  sanitizeVendorForPortal,
  verifyVendorSessionToken,
} from '@/lib/vendorPortalAuth';

export async function GET(request) {
  try {
    const cookiesMap = parseCookiesHeader(request.headers.get('cookie') || '');
    const check = verifyVendorSessionToken(cookiesMap[VENDOR_PORTAL_COOKIE] || '');
    if (!check.valid) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    const db = getGuardAdminClient();
    const { tenantId, vendorId, sessionVersion } = check.payload;

    const { data: vendor } = await db
      .from('vm_vendors')
      .select('*')
      .eq('tenant_id', tenantId)
      .eq('id', vendorId)
      .maybeSingle();

    if (
      !vendor ||
      !vendor.portal_enabled ||
      vendor.onboarding_stage === 'BLACKLISTED' ||
      Number(vendor.portal_session_version || 1) !== sessionVersion
    ) {
      return NextResponse.json({ success: false, error: 'Session revoked or expired.' }, { status: 401 });
    }

    const visibleStatuses = [
      'APPROVED', 'SENT', 'ACKNOWLEDGED', 'VENDOR_REJECTED',
      'PARTIALLY_DISPATCHED', 'DISPATCHED', 'PARTIALLY_RECEIVED', 'COMPLETED', 'CANCELLED',
    ];

    const [settingsRes, posRes, dispatchesRes, grnsRes, invoicesRes, rateCardsRes, notifsRes, rfqsRes, myQuotesRes, debitNotesRes] = await Promise.all([
      db.from('vm_settings').select('company_legal_name, company_gstin, company_state, company_billing_address, company_delivery_address').eq('tenant_id', tenantId).maybeSingle(),
      db.from('vm_purchase_orders').select('id, po_number, revision, order_type, po_date, expected_delivery_date, service_start_date, service_end_date, billing_address, delivery_address, place_of_supply, is_interstate, payment_terms, credit_days, advance_pct, line_items, subtotal, discount_total, taxable_total, cgst_total, sgst_total, igst_total, grand_total, terms_conditions, workflow_status, vendor_ack_status, vendor_ack_at, vendor_proposed_date, vendor_ack_remarks, created_at').eq('tenant_id', tenantId).eq('vendor_id', vendorId).in('workflow_status', visibleStatuses).order('created_at', { ascending: false }),
      db.from('vm_po_dispatches').select('*').eq('tenant_id', tenantId).eq('vendor_id', vendorId).order('created_at', { ascending: false }),
      db.from('vm_grn_receipts').select('id, grn_number, po_id, receipt_kind, receipt_date, qc_status, service_completion_pct, total_received_qty, total_accepted_qty, total_rejected_qty, damage_shortage_notes, created_at').eq('tenant_id', tenantId).eq('vendor_id', vendorId).order('created_at', { ascending: false }),
      db.from('vm_vendor_invoices').select('id, po_id, invoice_number, invoice_date, due_date, msme_due_date, taxable_amount, tax_amount, total_amount, match_status, payment_hold, hold_reason, payment_status, paid_amount, utr_number, payment_mode, paid_at, remarks, created_at').eq('tenant_id', tenantId).eq('vendor_id', vendorId).order('created_at', { ascending: false }),
      db.from('vm_vendor_rate_cards').select('id, material_id, unit_rate, gst_rate, moq, lead_time_days, credit_days, valid_from, valid_to, is_preferred, is_backup, is_active').eq('tenant_id', tenantId).eq('vendor_id', vendorId),
      db.from('vm_notification_logs').select('id, event_type, subject, message_preview, created_at').eq('tenant_id', tenantId).eq('vendor_id', vendorId).eq('channel', 'PORTAL').order('created_at', { ascending: false }).limit(50),
      db.from('vm_rfqs').select('id, rfq_number, title, order_type, line_items, invited_vendor_ids, due_date, status, remarks, created_at').eq('tenant_id', tenantId).order('created_at', { ascending: false }),
      db.from('vm_rfq_quotes').select('*').eq('tenant_id', tenantId).eq('vendor_id', vendorId).order('submitted_at', { ascending: false }),
      db.from('vm_debit_notes').select('id, debit_note_number, po_id, issue_date, reason, taxable_amount, tax_amount, total_amount, status, vendor_ack_remarks, settlement_ref, notes, created_at').eq('tenant_id', tenantId).eq('vendor_id', vendorId).order('created_at', { ascending: false }),
    ]);

    const invitedRfqs = (rfqsRes.error ? [] : (rfqsRes.data || [])).filter(
      (r) => Array.isArray(r.invited_vendor_ids) && r.invited_vendor_ids.includes(vendorId)
    );

    return NextResponse.json({
      success: true,
      data: {
        vendor: sanitizeVendorForPortal(vendor),
        company: settingsRes.data || {},
        purchaseOrders: posRes.data || [],
        dispatches: dispatchesRes.data || [],
        grnReceipts: grnsRes.data || [],
        invoices: invoicesRes.data || [],
        rateCards: rateCardsRes.data || [],
        notifications: notifsRes.data || [],
        rfqs: invitedRfqs,
        myQuotes: myQuotesRes.error ? [] : (myQuotesRes.data || []),
        debitNotes: debitNotesRes.error ? [] : (debitNotesRes.data || []),
      },
    });
  } catch (err) {
    return NextResponse.json({ success: false, error: err?.message || 'Unable to load portal data.' }, { status: 500 });
  }
}
