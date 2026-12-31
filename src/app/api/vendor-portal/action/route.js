import { NextResponse } from 'next/server';
import { getGuardAdminClient, UUID_RE } from '@/lib/serverAuthGuard';
import {
  VENDOR_PORTAL_COOKIE,
  getVendorCookieOptions,
  hashVendorSecret,
  parseCookiesHeader,
  signVendorSessionToken,
  verifyVendorSecret,
  verifyVendorSessionToken,
} from '@/lib/vendorPortalAuth';
import {
  calculatePoTotals,
  computeMsmeDueDate,
  evaluateThreeWayMatch,
  round2,
} from '@/lib/vendorManagement';

export async function POST(request) {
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

    const body = await request.json().catch(() => ({}));
    const action = String(body?.action || '').trim();

    // 1. PO Acknowledgement (Accept / Reject / Propose Date)
    if (action === 'po_ack') {
      const poId = String(body?.poId || '');
      const status = String(body?.status || '').toUpperCase();
      if (!UUID_RE.test(poId) || !['ACCEPTED', 'REJECTED', 'DATE_PROPOSED'].includes(status)) {
        return NextResponse.json({ success: false, error: 'Invalid PO acknowledgement.' }, { status: 400 });
      }
      const { data: po } = await db
        .from('vm_purchase_orders')
        .select('id, po_number, workflow_status')
        .eq('tenant_id', tenantId)
        .eq('vendor_id', vendorId)
        .eq('id', poId)
        .maybeSingle();
      if (!po) return NextResponse.json({ success: false, error: 'PO not found.' }, { status: 404 });

      const nextWf = status === 'ACCEPTED' ? 'ACKNOWLEDGED' : status === 'REJECTED' ? 'VENDOR_REJECTED' : po.workflow_status;
      await db.from('vm_purchase_orders').update({
        vendor_ack_status: status,
        vendor_ack_at: new Date().toISOString(),
        vendor_proposed_date: status === 'DATE_PROPOSED' ? (body?.proposedDate || null) : null,
        vendor_ack_remarks: String(body?.remarks || '').trim(),
        workflow_status: nextWf,
      }).eq('id', po.id).eq('tenant_id', tenantId);

      await db.from('vm_audit_logs').insert({
        tenant_id: tenantId,
        actor_type: 'VENDOR',
        actor_id: vendorId,
        actor_name: vendor.company_name,
        actor_email: vendor.email || '',
        action: `VENDOR_PO_${status}`,
        entity_type: 'PO',
        entity_id: po.id,
        summary: `Vendor responded ${status} on ${po.po_number}${body?.remarks ? `: ${body.remarks}` : ''}`,
      });
      return NextResponse.json({ success: true, status });
    }

    // 2. Dispatch (Goods) / Progress Update (Service)
    if (action === 'submit_dispatch') {
      const poId = String(body?.poId || '');
      if (!UUID_RE.test(poId)) {
        return NextResponse.json({ success: false, error: 'Invalid PO ID.' }, { status: 400 });
      }
      const { data: po } = await db
        .from('vm_purchase_orders')
        .select('*')
        .eq('tenant_id', tenantId)
        .eq('vendor_id', vendorId)
        .eq('id', poId)
        .maybeSingle();
      if (!po) return NextResponse.json({ success: false, error: 'PO not found.' }, { status: 404 });

      const updateKind = ['DISPATCH', 'SERVICE_PROGRESS', 'SERVICE_COMPLETED'].includes(String(body?.updateKind || '').toUpperCase())
        ? String(body.updateKind).toUpperCase()
        : (po.order_type === 'SERVICE' ? 'SERVICE_PROGRESS' : 'DISPATCH');

      const { data: entry, error } = await db
        .from('vm_po_dispatches')
        .insert({
          tenant_id: tenantId,
          po_id: po.id,
          vendor_id: vendorId,
          update_kind: updateKind,
          dispatch_date: body?.dispatchDate || new Date().toISOString().slice(0, 10),
          challan_or_invoice_no: String(body?.challanNo || '').trim(),
          transporter_name: String(body?.transporterName || '').trim(),
          lr_docket_no: String(body?.lrDocketNo || '').trim(),
          vehicle_no: String(body?.vehicleNo || '').trim().toUpperCase(),
          eway_bill_no: String(body?.ewayBillNo || '').trim(),
          service_completion_pct: Math.min(100, Math.max(0, round2(body?.serviceCompletionPct || 0))),
          items_json: Array.isArray(body?.items) ? body.items : [],
          remarks: String(body?.remarks || '').trim(),
          submitted_by_vendor: true,
        })
        .select('*')
        .single();
      if (error) return NextResponse.json({ success: false, error: error.message }, { status: 500 });

      const nextWf = body?.partial ? 'PARTIALLY_DISPATCHED' : 'DISPATCHED';
      if (!['COMPLETED', 'CANCELLED'].includes(po.workflow_status)) {
        await db.from('vm_purchase_orders').update({ workflow_status: nextWf }).eq('id', po.id).eq('tenant_id', tenantId);
      }

      await db.from('vm_audit_logs').insert({
        tenant_id: tenantId,
        actor_type: 'VENDOR',
        actor_id: vendorId,
        actor_name: vendor.company_name,
        actor_email: vendor.email || '',
        action: `VENDOR_${updateKind}`,
        entity_type: 'PO',
        entity_id: po.id,
        summary: `Vendor submitted ${updateKind} for ${po.po_number} (LR/Ref: ${body?.lrDocketNo || body?.challanNo || '-'})`,
      });
      return NextResponse.json({ success: true, data: entry });
    }

    // 3. Submit Vendor Invoice (auto duplicate check + 3-Way Match)
    if (action === 'submit_invoice') {
      const poId = String(body?.poId || '');
      const invNo = String(body?.invoiceNumber || '').trim().toUpperCase();
      if (!UUID_RE.test(poId) || !invNo) {
        return NextResponse.json({ success: false, error: 'PO and Invoice Number are required.' }, { status: 400 });
      }
      const [{ data: po }, { data: settings }, { data: grns }] = await Promise.all([
        db.from('vm_purchase_orders').select('*').eq('tenant_id', tenantId).eq('vendor_id', vendorId).eq('id', poId).maybeSingle(),
        db.from('vm_settings').select('price_tolerance_pct, qty_tolerance_pct, default_credit_days, msme_payment_days').eq('tenant_id', tenantId).maybeSingle(),
        db.from('vm_grn_receipts').select('*').eq('tenant_id', tenantId).eq('po_id', poId),
      ]);
      if (!po) return NextResponse.json({ success: false, error: 'PO not found.' }, { status: 404 });

      const { data: dup } = await db
        .from('vm_vendor_invoices')
        .select('id')
        .eq('tenant_id', tenantId)
        .eq('vendor_id', vendorId)
        .eq('invoice_number', invNo)
        .maybeSingle();
      if (dup) {
        return NextResponse.json({ success: false, error: `Invoice "${invNo}" has already been submitted.` }, { status: 409 });
      }

      const taxable = Math.max(0, round2(body?.taxableAmount || 0));
      const tax = Math.max(0, round2(body?.taxAmount || 0));
      const total = round2(body?.totalAmount || taxable + tax);
      if (total <= 0) {
        return NextResponse.json({ success: false, error: 'Invoice total must be greater than zero.' }, { status: 400 });
      }

      const invDate = body?.invoiceDate || new Date().toISOString().slice(0, 10);
      const { dueDate, msmeDueDate } = computeMsmeDueDate(
        invDate,
        Boolean(vendor.is_msme),
        po.credit_days || vendor.credit_days || settings?.default_credit_days || 30,
        settings?.msme_payment_days || 45
      );

      const match = evaluateThreeWayMatch({
        po,
        grnReceipts: grns || [],
        invoice: { taxable_amount: taxable, tax_amount: tax, total_amount: total, line_items: [] },
        priceTolerancePct: settings?.price_tolerance_pct || 0,
        qtyTolerancePct: settings?.qty_tolerance_pct || 0,
      });

      const { data: inv, error } = await db
        .from('vm_vendor_invoices')
        .insert({
          tenant_id: tenantId,
          po_id: po.id,
          vendor_id: vendorId,
          invoice_number: invNo,
          invoice_date: invDate,
          due_date: dueDate,
          msme_due_date: msmeDueDate,
          vendor_gstin: vendor.gstin || '',
          taxable_amount: taxable,
          tax_amount: tax,
          total_amount: total,
          match_status: match.status,
          match_details: match.details,
          payment_hold: match.paymentHold,
          hold_reason: match.holdReason,
          payment_status: match.paymentHold ? 'ON_HOLD' : 'UNPAID',
          attachment_url: String(body?.attachmentUrl || '').trim(),
          remarks: String(body?.remarks || '').trim(),
          submitted_by_vendor: true,
          created_by_name: vendor.company_name,
        })
        .select('*')
        .single();
      if (error) return NextResponse.json({ success: false, error: error.message }, { status: 500 });

      await db.from('vm_audit_logs').insert({
        tenant_id: tenantId,
        actor_type: 'VENDOR',
        actor_id: vendorId,
        actor_name: vendor.company_name,
        actor_email: vendor.email || '',
        action: 'VENDOR_INVOICE_SUBMITTED',
        entity_type: 'INVOICE',
        entity_id: inv.id,
        summary: `Vendor submitted Invoice ${invNo} (₹${total}) for ${po.po_number} — Match: ${match.status}`,
      });
      return NextResponse.json({ success: true, data: inv, match });
    }

    // 4. Self-service Password / PIN Change
    if (action === 'change_secret') {
      const currentSecret = String(body?.currentSecret || '').trim();
      const newSecret = String(body?.newSecret || '').trim();
      const secretType = body?.secretType === 'PASSWORD' ? 'PASSWORD' : 'PIN';
      if (!verifyVendorSecret(currentSecret, vendor.portal_secret_hash)) {
        return NextResponse.json({ success: false, error: 'Current Password/PIN is incorrect.' }, { status: 400 });
      }
      if (secretType === 'PIN' && !/^\d{4,6}$/.test(newSecret)) {
        return NextResponse.json({ success: false, error: 'New PIN must be 4 to 6 digits.' }, { status: 400 });
      }
      if (secretType === 'PASSWORD' && newSecret.length < 6) {
        return NextResponse.json({ success: false, error: 'New Password must be at least 6 characters.' }, { status: 400 });
      }
      const nextSv = (Number(vendor.portal_session_version) || 1) + 1;
      await db.from('vm_vendors').update({
        portal_secret_hash: hashVendorSecret(newSecret),
        portal_secret_type: secretType,
        portal_must_change_secret: false,
        portal_session_version: nextSv,
      }).eq('id', vendorId).eq('tenant_id', tenantId);

      const newToken = signVendorSessionToken({ tenantId, vendorId, sessionVersion: nextSv });
      const res = NextResponse.json({ success: true });
      res.cookies.set(VENDOR_PORTAL_COOKIE, newToken, getVendorCookieOptions());
      return res;
    }

    // 5. Submit Vendor Quotation for RFQ (Phase 2)
    if (action === 'submit_rfq_quote') {
      const rfqId = String(body?.rfqId || '');
      if (!UUID_RE.test(rfqId)) {
        return NextResponse.json({ success: false, error: 'Invalid RFQ ID.' }, { status: 400 });
      }
      const { data: rfq } = await db
        .from('vm_rfqs')
        .select('*')
        .eq('tenant_id', tenantId)
        .eq('id', rfqId)
        .maybeSingle();
      if (!rfq || !Array.isArray(rfq.invited_vendor_ids) || !rfq.invited_vendor_ids.includes(vendorId)) {
        return NextResponse.json({ success: false, error: 'RFQ not found or not invited.' }, { status: 404 });
      }
      if (rfq.status !== 'OPEN') {
        return NextResponse.json({ success: false, error: `RFQ is already ${rfq.status}.` }, { status: 400 });
      }
      const lines = Array.isArray(body?.lineItems) ? body.lineItems : [];
      const calc = calculatePoTotals(lines, false);
      if (calc.grand_total <= 0) {
        return NextResponse.json({ success: false, error: 'Please quote rate > 0 for at least one item.' }, { status: 400 });
      }
      const { data: quote, error } = await db
        .from('vm_rfq_quotes')
        .upsert({
          tenant_id: tenantId,
          rfq_id: rfq.id,
          vendor_id: vendorId,
          line_items: calc.items,
          subtotal: calc.taxable_total,
          tax_total: round2(calc.cgst_total + calc.sgst_total + calc.igst_total),
          grand_total: calc.grand_total,
          delivery_days: Math.max(0, Number(body?.deliveryDays) || 7),
          credit_days: Math.max(0, Number(body?.creditDays) || 30),
          valid_till: body?.validTill || null,
          payment_terms: String(body?.paymentTerms || `Net ${body?.creditDays || 30}`).trim(),
          remarks: String(body?.remarks || '').trim(),
          submitted_by_vendor: true,
          submitted_at: new Date().toISOString(),
        }, { onConflict: 'rfq_id,vendor_id' })
        .select('*')
        .single();
      if (error) return NextResponse.json({ success: false, error: error.message }, { status: 500 });
      return NextResponse.json({ success: true, data: quote });
    }

    // 6. Acknowledge / Dispute Debit Note (Phase 2)
    if (action === 'ack_debit_note') {
      const dnId = String(body?.debitNoteId || '');
      const nextStatus = body?.dispute ? 'DISPUTED' : 'VENDOR_ACKNOWLEDGED';
      if (!UUID_RE.test(dnId)) {
        return NextResponse.json({ success: false, error: 'Invalid Debit Note ID.' }, { status: 400 });
      }
      const { data: dn } = await db
        .from('vm_debit_notes')
        .update({
          status: nextStatus,
          vendor_ack_remarks: String(body?.remarks || '').trim(),
          vendor_ack_at: new Date().toISOString(),
        })
        .eq('tenant_id', tenantId)
        .eq('vendor_id', vendorId)
        .eq('id', dnId)
        .select('*')
        .maybeSingle();
      if (!dn) return NextResponse.json({ success: false, error: 'Debit Note not found.' }, { status: 404 });
      return NextResponse.json({ success: true, data: dn });
    }

    return NextResponse.json({ success: false, error: 'Unsupported action.' }, { status: 400 });
  } catch (err) {
    return NextResponse.json({ success: false, error: err?.message || 'Portal action failed.' }, { status: 500 });
  }
}
