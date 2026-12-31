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
  canUserApproveSlab,
  computeMsmeDueDate,
  evaluateThreeWayMatch,
  formatDocNumber,
  isInterstateSupply,
  isValidGstin,
  normalizeApprovalSlabs,
  normalizeCode,
  normalizeGstin,
  normalizePan,
  resolveRequiredApprovalSlabs,
  round2,
  round3,
} from '@/lib/vendorManagement';
import {
  generateRandomVendorPin,
  hashVendorSecret,
} from '@/lib/vendorPortalAuth';
import {
  buildPaymentNotificationMessage,
  buildPoNotificationMessage,
  dispatchVendorNotification,
  resolvePortalUrl,
} from '@/lib/vendorNotifications';

const MISSING_TABLE_CODES = new Set(['42P01', 'PGRST205']);

function isMissingTableError(error) {
  return Boolean(error && (MISSING_TABLE_CODES.has(error.code) || /vm_settings|vm_vendors|vm_materials/i.test(String(error.message || '')) && /does not exist|schema cache/i.test(String(error.message || ''))));
}

function dbErr(error, fallback = 'Database operation failed.') {
  if (isMissingTableError(error)) {
    return {
      success: false,
      schemaPending: true,
      error: 'Vendor Management database tables are not created yet. Please run migrations/91_vendor_management.sql in Supabase SQL Editor.',
    };
  }
  return { success: false, error: error?.message || fallback };
}

async function requireVmActor({ subTab = null, write = false, manage = false, requestedTenantId = null } = {}) {
  const auth = await getOptionalAuthenticatedUser({ allowCustomer: false });
  if (!auth?.user?.id || auth.isCustomer) {
    throw new Error('Please sign in with an active workplace account.');
  }

  const db = auth.adminClient;
  const roleName = String(auth.roleRow?.role || '').trim();
  const isPrivileged = Boolean(auth.isMaster || auth.isAdmin);
  const mod = auth.roleRow?.module_access?.vendor_management;
  const canViewModule = isPrivileged || mod === true || mod?.view === true;

  if (!canViewModule) {
    throw new Error('You do not have permission to access Vendor Management.');
  }

  if (subTab && !isPrivileged) {
    const sp = getSubItemPermissions(auth.roleRow?.module_access, roleName, 'vendor_management', subTab);
    if (!sp.view) {
      throw new Error(`You do not have access to the "${subTab}" section of Vendor Management.`);
    }
    if (write && !(sp.add || sp.edit)) {
      throw new Error(`Read-only access on "${subTab}".`);
    }
  } else if (!isPrivileged && write && !(mod === true || mod?.add === true || mod?.edit === true)) {
    throw new Error('Read-only Vendor Management access.');
  }

  if (manage && !isPrivileged && mod?.is_manager !== true) {
    throw new Error('Only Vendor Management Admins / Managers can perform this action.');
  }

  let tenantId = auth.tenantId || DEFAULT_SWAN_TENANT_ID;
  if (auth.isMaster && requestedTenantId && UUID_RE.test(String(requestedTenantId).trim())) {
    tenantId = String(requestedTenantId).trim();
  }

  return {
    db,
    tenantId,
    user: auth.user,
    roleRow: auth.roleRow,
    roleLower: roleName.toLowerCase(),
    isMaster: Boolean(auth.isMaster),
    isAdmin: Boolean(auth.isAdmin),
    actorName: auth.roleRow?.emp_name || auth.roleRow?.full_name || auth.roleRow?.name || auth.user.email || 'User',
    actorEmail: auth.user.email || '',
  };
}

async function writeVmAudit(actor, { action, entityType, entityId = '', summary = '', meta = {} }) {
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
      meta_json: meta || {},
    });
  } catch (err) {
    console.warn('vm_audit_logs warning:', err?.message);
  }
}

async function ensureSettings(db, tenantId) {
  const { data, error } = await db
    .from('vm_settings')
    .select('*')
    .eq('tenant_id', tenantId)
    .maybeSingle();

  if (error) {
    if (isMissingTableError(error)) return { error };
    throw error;
  }
  if (data) return { settings: data };

  const { data: tenantRow } = await db
    .from('tenants')
    .select('name')
    .eq('id', tenantId)
    .maybeSingle();

  const { data: created, error: insErr } = await db
    .from('vm_settings')
    .insert({
      tenant_id: tenantId,
      company_legal_name: tenantRow?.name || 'Company Workspace',
      approval_slabs: DEFAULT_APPROVAL_SLABS,
    })
    .select('*')
    .single();
  if (insErr) return { error: insErr };
  return { settings: created };
}

async function allocateSequence(db, tenantId, seqField, prefixField, fallbackPrefix) {
  const { settings, error } = await ensureSettings(db, tenantId);
  if (error || !settings) throw error || new Error('Unable to load Vendor Management settings.');
  const seq = Math.max(1, Number(settings[seqField]) || 1);
  const prefix = String(settings[prefixField] || fallbackPrefix).trim() || fallbackPrefix;
  await db
    .from('vm_settings')
    .update({ [seqField]: seq + 1 })
    .eq('tenant_id', tenantId);
  return { seq, prefix, settings };
}

function stripVendorSecrets(v) {
  if (!v) return null;
  const { portal_secret_hash, ...safe } = v;
  return {
    ...safe,
    portal_has_secret: Boolean(portal_secret_hash),
  };
}

// ============================================================================
// 1. WORKSPACE BOOTSTRAP
// ============================================================================
export async function getVendorWorkspace(requestedTenantId = null) {
  try {
    const actor = await requireVmActor({ requestedTenantId });
    const { db, tenantId } = actor;

    const { settings, error: setErr } = await ensureSettings(db, tenantId);
    if (setErr) return dbErr(setErr);

    const [
      materialsRes,
      vendorsRes,
      rateCardsRes,
      posRes,
      approvalsRes,
      dispatchesRes,
      grnsRes,
      invoicesRes,
      stockLedgerRes,
      notifLogsRes,
      auditLogsRes,
      employeesRes,
    ] = await Promise.all([
      db.from('vm_materials').select('*').eq('tenant_id', tenantId).order('created_at', { ascending: false }),
      db.from('vm_vendors').select('*').eq('tenant_id', tenantId).order('created_at', { ascending: false }),
      db.from('vm_vendor_rate_cards').select('*').eq('tenant_id', tenantId).order('updated_at', { ascending: false }),
      db.from('vm_purchase_orders').select('*').eq('tenant_id', tenantId).order('created_at', { ascending: false }),
      db.from('vm_po_approvals').select('*').eq('tenant_id', tenantId).order('created_at', { ascending: false }),
      db.from('vm_po_dispatches').select('*').eq('tenant_id', tenantId).order('created_at', { ascending: false }).limit(300),
      db.from('vm_grn_receipts').select('*').eq('tenant_id', tenantId).order('created_at', { ascending: false }).limit(300),
      db.from('vm_vendor_invoices').select('*').eq('tenant_id', tenantId).order('created_at', { ascending: false }).limit(300),
      db.from('vm_stock_ledger').select('*').eq('tenant_id', tenantId).order('created_at', { ascending: false }).limit(250),
      db.from('vm_notification_logs').select('*').eq('tenant_id', tenantId).order('created_at', { ascending: false }).limit(250),
      db.from('vm_audit_logs').select('*').eq('tenant_id', tenantId).order('created_at', { ascending: false }).limit(250),
      db.from('user_roles').select('user_id, emp_name, email, role, is_approved').eq('tenant_id', tenantId).eq('is_approved', true),
    ]);

    const firstErr = [
      materialsRes.error, vendorsRes.error, rateCardsRes.error, posRes.error,
      approvalsRes.error, dispatchesRes.error, grnsRes.error, invoicesRes.error,
      stockLedgerRes.error, notifLogsRes.error, auditLogsRes.error,
    ].find(Boolean);
    if (firstErr) return dbErr(firstErr);

    const employees = (employeesRes.data || []).map((e) => ({
      user_id: e.user_id,
      name: e.emp_name || e.email || 'User',
      email: e.email || '',
      role: e.role || '',
    }));

    return {
      success: true,
      data: {
        actor: {
          userId: actor.user.id,
          name: actor.actorName,
          email: actor.actorEmail,
          role: actor.roleLower,
          isAdmin: actor.isAdmin,
          isMaster: actor.isMaster,
        },
        tenantId,
        settings: {
          ...settings,
          approval_slabs: normalizeApprovalSlabs(settings.approval_slabs),
        },
        materials: materialsRes.data || [],
        vendors: (vendorsRes.data || []).map(stripVendorSecrets),
        rateCards: rateCardsRes.data || [],
        purchaseOrders: posRes.data || [],
        approvals: approvalsRes.data || [],
        dispatches: dispatchesRes.data || [],
        grnReceipts: grnsRes.data || [],
        invoices: invoicesRes.data || [],
        stockLedger: stockLedgerRes.data || [],
        notificationLogs: notifLogsRes.data || [],
        auditLogs: auditLogsRes.data || [],
        employees,
      },
    };
  } catch (err) {
    return { success: false, error: err?.message || 'Failed to load Vendor Management workspace.' };
  }
}

// ============================================================================
// 2. ITEMS & MATERIAL MASTER
// ============================================================================
export async function saveVendorMaterial(payload, requestedTenantId = null) {
  try {
    const actor = await requireVmActor({ subTab: 'materials', write: true, requestedTenantId });
    const { db, tenantId } = actor;

    const name = String(payload?.name || '').trim();
    if (!name) return { success: false, error: 'Item / Material name is required.' };

    const itemKind = String(payload?.item_kind || 'RAW_MATERIAL').toUpperCase();
    const isService = ['SERVICE', 'AMC', 'SOFTWARE'].includes(itemKind);
    let itemCode = normalizeCode(payload?.item_code || '');

    const row = {
      tenant_id: tenantId,
      item_kind: itemKind,
      name,
      category: String(payload?.category || 'General').trim() || 'General',
      sub_category: String(payload?.sub_category || '').trim(),
      specification: String(payload?.specification || '').trim(),
      hsn_sac: String(payload?.hsn_sac || '').trim(),
      gst_rate: Math.min(100, Math.max(0, round2(payload?.gst_rate ?? 18))),
      uom: String(payload?.uom || (isService ? 'Job' : 'Pcs')).trim(),
      track_stock: isService ? false : payload?.track_stock !== false,
      min_stock_level: isService ? 0 : Math.max(0, round3(payload?.min_stock_level || 0)),
      standard_rate: Math.max(0, round2(payload?.standard_rate || 0)),
      preferred_vendor_id: payload?.preferred_vendor_id && UUID_RE.test(payload.preferred_vendor_id) ? payload.preferred_vendor_id : null,
      backup_vendor_id: payload?.backup_vendor_id && UUID_RE.test(payload.backup_vendor_id) ? payload.backup_vendor_id : null,
      is_active: payload?.is_active !== false,
      notes: String(payload?.notes || '').trim(),
    };

    if (payload?.id && UUID_RE.test(payload.id)) {
      if (itemCode) row.item_code = itemCode;
      const { data, error } = await db
        .from('vm_materials')
        .update(row)
        .eq('tenant_id', tenantId)
        .eq('id', payload.id)
        .select('*')
        .single();
      if (error) return dbErr(error);
      await writeVmAudit(actor, {
        action: 'MATERIAL_UPDATED',
        entityType: 'MATERIAL',
        entityId: data.id,
        summary: `Updated material ${data.item_code} — ${data.name}`,
      });
      return { success: true, data };
    }

    if (!itemCode) {
      const { seq, prefix } = await allocateSequence(
        db,
        tenantId,
        isService ? 'service_seq' : 'material_seq',
        isService ? 'service_prefix' : 'material_prefix',
        isService ? 'SRV' : 'MAT'
      );
      itemCode = `${prefix}-${String(seq).padStart(4, '0')}`;
    }
    const openingStock = isService ? 0 : Math.max(0, round3(payload?.opening_stock || payload?.current_stock || 0));
    const { data, error } = await db
      .from('vm_materials')
      .insert({
        ...row,
        item_code: itemCode,
        current_stock: openingStock,
        created_by_user_id: actor.user.id,
        created_by_name: actor.actorName,
      })
      .select('*')
      .single();
    if (error) return dbErr(error);

    if (openingStock > 0) {
      await db.from('vm_stock_ledger').insert({
        tenant_id: tenantId,
        material_id: data.id,
        txn_type: 'OPENING',
        qty_change: openingStock,
        balance_after: openingStock,
        unit_rate: data.standard_rate,
        ref_type: 'OPENING',
        ref_number: data.item_code,
        remarks: 'Opening stock entered on material creation',
        actor_name: actor.actorName,
      });
    }

    await writeVmAudit(actor, {
      action: 'MATERIAL_CREATED',
      entityType: 'MATERIAL',
      entityId: data.id,
      summary: `Added ${data.item_kind} ${data.item_code} — ${data.name}`,
    });
    return { success: true, data };
  } catch (err) {
    return { success: false, error: err?.message || 'Failed to save material.' };
  }
}

export async function adjustMaterialStock({ materialId, txnType = 'ADJUSTMENT_IN', qty, remarks = '' }, requestedTenantId = null) {
  try {
    const actor = await requireVmActor({ subTab: 'materials', write: true, requestedTenantId });
    const { db, tenantId } = actor;
    if (!materialId || !UUID_RE.test(materialId)) return { success: false, error: 'Invalid material ID.' };
    const cleanQty = Math.abs(round3(qty || 0));
    if (cleanQty <= 0) return { success: false, error: 'Quantity must be greater than zero.' };

    const { data: mat, error: mErr } = await db
      .from('vm_materials')
      .select('*')
      .eq('tenant_id', tenantId)
      .eq('id', materialId)
      .single();
    if (mErr || !mat) return dbErr(mErr, 'Material not found.');

    const delta = ['ADJUSTMENT_OUT', 'RETURN_TO_VENDOR'].includes(txnType) ? -cleanQty : cleanQty;
    const nextBalance = Math.max(0, round3(Number(mat.current_stock || 0) + delta));

    await db.from('vm_materials').update({ current_stock: nextBalance }).eq('id', mat.id).eq('tenant_id', tenantId);
    const { data: entry, error } = await db
      .from('vm_stock_ledger')
      .insert({
        tenant_id: tenantId,
        material_id: mat.id,
        txn_type: txnType,
        qty_change: delta,
        balance_after: nextBalance,
        unit_rate: mat.last_purchase_rate || mat.standard_rate || 0,
        ref_type: 'MANUAL',
        ref_number: mat.item_code,
        remarks: String(remarks || '').trim(),
        actor_name: actor.actorName,
      })
      .select('*')
      .single();
    if (error) return dbErr(error);

    await writeVmAudit(actor, {
      action: 'STOCK_ADJUSTED',
      entityType: 'MATERIAL',
      entityId: mat.id,
      summary: `${mat.item_code}: ${txnType} ${delta} → Balance ${nextBalance}`,
    });
    return { success: true, data: { entry, balance: nextBalance } };
  } catch (err) {
    return { success: false, error: err?.message || 'Stock adjustment failed.' };
  }
}

// ============================================================================
// 3. VENDORS MASTER, KYC & PORTAL CREDENTIALS
// ============================================================================
export async function saveVendor(payload, requestedTenantId = null) {
  try {
    const actor = await requireVmActor({ subTab: 'vendors', write: true, requestedTenantId });
    const { db, tenantId } = actor;

    const companyName = String(payload?.company_name || '').trim();
    if (!companyName) return { success: false, error: 'Vendor company name is required.' };

    const gstin = normalizeGstin(payload?.gstin || '');
    if (gstin && !isValidGstin(gstin)) {
      return { success: false, error: 'Invalid GSTIN format (expected 15-character GSTIN).' };
    }
    const pan = normalizePan(payload?.pan || '');

    // Duplicate GSTIN guard within tenant
    if (gstin) {
      let dupQ = db
        .from('vm_vendors')
        .select('id, vendor_code, company_name')
        .eq('tenant_id', tenantId)
        .eq('gstin', gstin);
      if (payload?.id && UUID_RE.test(payload.id)) dupQ = dupQ.neq('id', payload.id);
      const { data: dup } = await dupQ.maybeSingle();
      if (dup) {
        return { success: false, error: `Duplicate GSTIN! Already registered to ${dup.company_name} (${dup.vendor_code}).` };
      }
    }

    const stage = String(payload?.onboarding_stage || 'S00').toUpperCase();
    const statusReason = String(payload?.status_reason || '').trim();
    if (['ON_HOLD', 'BLACKLISTED'].includes(stage) && !statusReason) {
      return { success: false, error: `Please provide a mandatory reason before marking vendor as ${stage}.` };
    }

    const row = {
      tenant_id: tenantId,
      company_name: companyName,
      trade_name: String(payload?.trade_name || '').trim(),
      vendor_type: String(payload?.vendor_type || 'BOTH').toUpperCase(),
      category: String(payload?.category || 'General').trim() || 'General',
      tier: String(payload?.tier || 'REGULAR').toUpperCase(),
      onboarding_stage: stage,
      status_reason: statusReason,
      gstin,
      pan,
      is_msme: Boolean(payload?.is_msme),
      msme_udyam_no: String(payload?.msme_udyam_no || '').trim(),
      msme_category: String(payload?.msme_category || '').trim(),
      primary_contact_name: String(payload?.primary_contact_name || '').trim(),
      phone: String(payload?.phone || '').trim(),
      email: String(payload?.email || '').trim(),
      city: String(payload?.city || '').trim(),
      state: String(payload?.state || '').trim(),
      pincode: String(payload?.pincode || '').trim(),
      address: String(payload?.address || '').trim(),
      credit_days: Math.max(0, Math.min(365, Number(payload?.credit_days) || 30)),
      payment_terms: String(payload?.payment_terms || `Net ${Number(payload?.credit_days) || 30}`).trim(),
      bank_name: String(payload?.bank_name || '').trim(),
      bank_account_holder: String(payload?.bank_account_holder || '').trim(),
      bank_account_no: String(payload?.bank_account_no || '').trim(),
      bank_ifsc: String(payload?.bank_ifsc || '').trim().toUpperCase(),
      bank_branch: String(payload?.bank_branch || '').trim(),
      notes: String(payload?.notes || '').trim(),
      is_active: !['BLACKLISTED'].includes(stage) && payload?.is_active !== false,
    };

    if (stage === 'S03') {
      row.approved_by_name = actor.actorName;
      row.approved_at = new Date().toISOString();
    }

    if (payload?.id && UUID_RE.test(payload.id)) {
      const { data: existing } = await db
        .from('vm_vendors')
        .select('bank_name, bank_account_holder, bank_account_no, bank_ifsc, bank_branch')
        .eq('tenant_id', tenantId)
        .eq('id', payload.id)
        .maybeSingle();

      const bankChanged = existing && existing.bank_account_no && (
        String(existing.bank_account_no || '') !== row.bank_account_no ||
        String(existing.bank_ifsc || '') !== row.bank_ifsc
      );
      if (bankChanged) {
        // Phase 3 Maker–Checker: hold live bank details until approved!
        const newBankPayload = {
          bank_name: row.bank_name,
          bank_account_holder: row.bank_account_holder,
          bank_account_no: row.bank_account_no,
          bank_ifsc: row.bank_ifsc,
          bank_branch: row.bank_branch,
        };
        row.bank_name = existing.bank_name || '';
        row.bank_account_holder = existing.bank_account_holder || '';
        row.bank_account_no = existing.bank_account_no || '';
        row.bank_ifsc = existing.bank_ifsc || '';
        row.bank_branch = existing.bank_branch || '';
        row.bank_change_pending = true;
        try {
          await db.from('vm_bank_change_requests').insert({
            tenant_id: tenantId,
            vendor_id: payload.id,
            old_bank_json: existing,
            new_bank_json: newBankPayload,
            status: 'PENDING',
            requested_by_user_id: actor.user.id,
            requested_by_name: actor.actorName,
          });
        } catch {}
      }

      const { data, error } = await db
        .from('vm_vendors')
        .update(row)
        .eq('tenant_id', tenantId)
        .eq('id', payload.id)
        .select('*')
        .single();
      if (error) return dbErr(error);

      await writeVmAudit(actor, {
        action: bankChanged ? 'VENDOR_BANK_CHANGED' : 'VENDOR_UPDATED',
        entityType: 'VENDOR',
        entityId: data.id,
        summary: `Updated vendor ${data.vendor_code} (${data.company_name})${bankChanged ? ' — BANK ACCOUNT CHANGED!' : ''}`,
      });
      return { success: true, data: stripVendorSecrets(data), bankChanged: Boolean(bankChanged) };
    }

    const { seq, prefix } = await allocateSequence(db, tenantId, 'vendor_seq', 'vendor_prefix', 'VND');
    const vendorCode = normalizeCode(payload?.vendor_code || '') || `${prefix}-${String(seq).padStart(4, '0')}`;
    const { data, error } = await db
      .from('vm_vendors')
      .insert({
        ...row,
        vendor_code: vendorCode,
        portal_username: vendorCode.toLowerCase(),
        created_by_user_id: actor.user.id,
        created_by_name: actor.actorName,
      })
      .select('*')
      .single();
    if (error) return dbErr(error);

    await writeVmAudit(actor, {
      action: 'VENDOR_CREATED',
      entityType: 'VENDOR',
      entityId: data.id,
      summary: `Created vendor ${data.vendor_code} — ${data.company_name} (${data.onboarding_stage})`,
    });
    return { success: true, data: stripVendorSecrets(data) };
  } catch (err) {
    return { success: false, error: err?.message || 'Failed to save vendor.' };
  }
}

export async function configureVendorPortalAccess({
  vendorId,
  portalEnabled = true,
  portalUsername = '',
  secretType = 'PIN',
  secret = '',
  autoGenerate = false,
  revokeSessions = false,
  unlock = false,
  sendCredentials = false,
}, requestedTenantId = null) {
  try {
    const actor = await requireVmActor({ subTab: 'vendors', write: true, requestedTenantId });
    const { db, tenantId } = actor;
    if (!vendorId || !UUID_RE.test(vendorId)) return { success: false, error: 'Invalid vendor ID.' };

    const { data: vendor, error: vErr } = await db
      .from('vm_vendors')
      .select('*')
      .eq('tenant_id', tenantId)
      .eq('id', vendorId)
      .single();
    if (vErr || !vendor) return dbErr(vErr, 'Vendor not found.');

    const cleanUser = String(portalUsername || vendor.portal_username || vendor.vendor_code || '').trim().toLowerCase();
    if (!cleanUser) return { success: false, error: 'Portal username is required.' };

    const updates = {
      portal_enabled: Boolean(portalEnabled),
      portal_username: cleanUser,
      portal_secret_type: secretType === 'PASSWORD' ? 'PASSWORD' : 'PIN',
    };

    let plainSecret = '';
    if (autoGenerate) {
      plainSecret = generateRandomVendorPin();
      updates.portal_secret_type = 'PIN';
      updates.portal_secret_hash = hashVendorSecret(plainSecret);
      updates.portal_must_change_secret = true;
      updates.portal_session_version = (Number(vendor.portal_session_version) || 1) + 1;
    } else if (String(secret || '').trim()) {
      plainSecret = String(secret).trim();
      if (updates.portal_secret_type === 'PIN' && !/^\d{4,6}$/.test(plainSecret)) {
        return { success: false, error: 'PIN must be 4 to 6 digits.' };
      }
      if (updates.portal_secret_type === 'PASSWORD' && plainSecret.length < 6) {
        return { success: false, error: 'Password must be at least 6 characters.' };
      }
      updates.portal_secret_hash = hashVendorSecret(plainSecret);
      updates.portal_session_version = (Number(vendor.portal_session_version) || 1) + 1;
    } else if (portalEnabled && !vendor.portal_secret_hash) {
      return { success: false, error: 'Set a Password/PIN (or click Auto-Generate) to enable portal login.' };
    }

    if (revokeSessions) {
      updates.portal_session_version = (Number(vendor.portal_session_version) || 1) + 1;
    }
    if (unlock) {
      updates.portal_failed_attempts = 0;
      updates.portal_locked_until = null;
    }

    const { data: updated, error } = await db
      .from('vm_vendors')
      .update(updates)
      .eq('tenant_id', tenantId)
      .eq('id', vendorId)
      .select('*')
      .single();
    if (error) return dbErr(error);

    let notifyResults = [];
    if (sendCredentials && plainSecret) {
      const { settings } = await ensureSettings(db, tenantId);
      const portalUrl = resolvePortalUrl(settings);
      const text = [
        `Hello ${updated.primary_contact_name || updated.company_name},`,
        ``,
        `Your *Vendor Portal* access for *${settings?.company_legal_name || 'Our Company'}* is active.`,
        `*Portal URL:* ${portalUrl}`,
        `*Username:* ${updated.portal_username}`,
        `*${updated.portal_secret_type}:* ${plainSecret}`,
        ``,
        `Please login to view Purchase Orders, confirm delivery dates, submit dispatch updates & upload invoices.`,
      ].join('\n');
      notifyResults = await dispatchVendorNotification({
        db,
        tenantId,
        settings,
        vendor: updated,
        eventType: 'PORTAL_CREDENTIALS',
        subject: `Vendor Portal Login Credentials — ${settings?.company_legal_name || 'Procurement'}`,
        messageText: text,
      });
    }

    await writeVmAudit(actor, {
      action: 'VENDOR_PORTAL_CONFIGURED',
      entityType: 'VENDOR',
      entityId: updated.id,
      summary: `Portal ${updated.portal_enabled ? 'ENABLED' : 'DISABLED'} for ${updated.vendor_code} (user: ${updated.portal_username}${revokeSessions ? ', sessions revoked' : ''}${unlock ? ', unlocked' : ''})`,
    });

    return {
      success: true,
      data: stripVendorSecrets(updated),
      generatedSecret: autoGenerate ? plainSecret : null,
      notifyResults,
    };
  } catch (err) {
    return { success: false, error: err?.message || 'Failed to update vendor portal access.' };
  }
}

export async function clearVendorBankChangeFlag(vendorId, requestedTenantId = null) {
  try {
    const actor = await requireVmActor({ subTab: 'vendors', write: true, manage: true, requestedTenantId });
    const { data, error } = await actor.db
      .from('vm_vendors')
      .update({ bank_change_pending: false })
      .eq('tenant_id', actor.tenantId)
      .eq('id', vendorId)
      .select('*')
      .single();
    if (error) return dbErr(error);
    await writeVmAudit(actor, {
      action: 'VENDOR_BANK_VERIFIED',
      entityType: 'VENDOR',
      entityId: vendorId,
      summary: `Verified bank account change for ${data.vendor_code}`,
    });
    return { success: true, data: stripVendorSecrets(data) };
  } catch (err) {
    return { success: false, error: err?.message || 'Failed to verify bank change.' };
  }
}

// ============================================================================
// 4. RATE CARDS
// ============================================================================
export async function saveVendorRateCard(payload, requestedTenantId = null) {
  try {
    const actor = await requireVmActor({ subTab: 'rate_cards', write: true, requestedTenantId });
    const { db, tenantId } = actor;
    const vendorId = payload?.vendor_id;
    const materialId = payload?.material_id;
    if (!UUID_RE.test(vendorId || '') || !UUID_RE.test(materialId || '')) {
      return { success: false, error: 'Please select both a valid Vendor and Material.' };
    }

    const unitRate = Math.max(0, round2(payload?.unit_rate || 0));
    if (unitRate <= 0) return { success: false, error: 'Unit rate must be greater than zero.' };

    const { data: existing } = await db
      .from('vm_vendor_rate_cards')
      .select('*')
      .eq('tenant_id', tenantId)
      .eq('vendor_id', vendorId)
      .eq('material_id', materialId)
      .maybeSingle();

    let rateHistory = Array.isArray(existing?.rate_history) ? [...existing.rate_history] : [];
    if (existing && round2(existing.unit_rate) !== unitRate) {
      rateHistory.unshift({
        old_rate: round2(existing.unit_rate),
        new_rate: unitRate,
        changed_by: actor.actorName,
        changed_at: new Date().toISOString(),
      });
      rateHistory = rateHistory.slice(0, 20);
    }

    const row = {
      tenant_id: tenantId,
      vendor_id: vendorId,
      material_id: materialId,
      unit_rate: unitRate,
      gst_rate: Math.min(100, Math.max(0, round2(payload?.gst_rate ?? 18))),
      moq: Math.max(0.001, round3(payload?.moq || 1)),
      lead_time_days: Math.max(0, Number(payload?.lead_time_days) || 7),
      credit_days: Math.max(0, Number(payload?.credit_days) || 30),
      valid_from: payload?.valid_from || null,
      valid_to: payload?.valid_to || null,
      is_preferred: Boolean(payload?.is_preferred),
      is_backup: Boolean(payload?.is_backup),
      rate_history: rateHistory,
      remarks: String(payload?.remarks || '').trim(),
      is_active: payload?.is_active !== false,
    };

    const { data, error } = existing
      ? await db.from('vm_vendor_rate_cards').update(row).eq('id', existing.id).eq('tenant_id', tenantId).select('*').single()
      : await db.from('vm_vendor_rate_cards').insert(row).select('*').single();
    if (error) return dbErr(error);

    if (row.is_preferred) {
      await db.from('vm_materials').update({ preferred_vendor_id: vendorId }).eq('tenant_id', tenantId).eq('id', materialId);
    } else if (row.is_backup) {
      await db.from('vm_materials').update({ backup_vendor_id: vendorId }).eq('tenant_id', tenantId).eq('id', materialId);
    }

    await writeVmAudit(actor, {
      action: existing ? 'RATE_CARD_UPDATED' : 'RATE_CARD_CREATED',
      entityType: 'RATE_CARD',
      entityId: data.id,
      summary: `Rate card saved at ₹${unitRate} (MOQ ${row.moq}, ${row.lead_time_days}d lead)`,
    });
    return { success: true, data };
  } catch (err) {
    return { success: false, error: err?.message || 'Failed to save rate card.' };
  }
}

// ============================================================================
// 5. PURCHASE ORDERS & MULTI-LEVEL APPROVAL ENGINE
// ============================================================================
export async function savePurchaseOrder(payload, requestedTenantId = null) {
  try {
    const actor = await requireVmActor({ subTab: 'purchase_orders', write: true, requestedTenantId });
    const { db, tenantId } = actor;

    const vendorId = payload?.vendor_id;
    if (!UUID_RE.test(vendorId || '')) return { success: false, error: 'Please select a valid vendor.' };

    const { data: vendor, error: vErr } = await db
      .from('vm_vendors')
      .select('*')
      .eq('tenant_id', tenantId)
      .eq('id', vendorId)
      .single();
    if (vErr || !vendor) return dbErr(vErr, 'Selected vendor not found.');
    if (vendor.onboarding_stage === 'BLACKLISTED') {
      return { success: false, error: 'Cannot raise PO for a BLACKLISTED vendor.' };
    }
    if (vendor.onboarding_stage === 'ON_HOLD') {
      return { success: false, error: `Vendor is ON HOLD (${vendor.status_reason || 'Review required'}).` };
    }

    const lineItems = Array.isArray(payload?.line_items) ? payload.line_items.filter((i) => String(i?.name || '').trim() && Number(i?.qty) > 0) : [];
    if (lineItems.length === 0) {
      return { success: false, error: 'Add at least one valid item/service line with quantity > 0.' };
    }

    const { settings, error: setErr } = await ensureSettings(db, tenantId);
    if (setErr) return dbErr(setErr);

    const interstate = payload?.is_interstate !== undefined
      ? Boolean(payload.is_interstate)
      : isInterstateSupply(settings.company_state, vendor.state, settings.company_gstin, vendor.gstin);

    const calc = calculatePoTotals(lineItems, interstate);
    const submitForApproval = Boolean(payload?.submit_for_approval);
    const requiredSlabs = resolveRequiredApprovalSlabs(calc.grand_total, settings.approval_slabs);

    const baseRow = {
      tenant_id: tenantId,
      order_type: ['GOODS', 'SERVICE', 'MIXED'].includes(String(payload?.order_type || '').toUpperCase())
        ? String(payload.order_type).toUpperCase()
        : 'GOODS',
      vendor_id: vendorId,
      po_date: payload?.po_date || new Date().toISOString().slice(0, 10),
      expected_delivery_date: payload?.expected_delivery_date || null,
      service_start_date: payload?.service_start_date || null,
      service_end_date: payload?.service_end_date || null,
      branch_name: String(payload?.branch_name || '').trim(),
      billing_address: String(payload?.billing_address || settings.company_billing_address || '').trim(),
      delivery_address: String(payload?.delivery_address || settings.company_delivery_address || '').trim(),
      place_of_supply: String(payload?.place_of_supply || vendor.state || settings.company_state || '').trim(),
      is_interstate: interstate,
      payment_terms: String(payload?.payment_terms || vendor.payment_terms || 'Net 30').trim(),
      credit_days: Math.max(0, Number(payload?.credit_days ?? vendor.credit_days ?? 30)),
      advance_pct: Math.min(100, Math.max(0, round2(payload?.advance_pct || 0))),
      line_items: calc.items,
      subtotal: calc.subtotal,
      discount_total: calc.discount_total,
      taxable_total: calc.taxable_total,
      cgst_total: calc.cgst_total,
      sgst_total: calc.sgst_total,
      igst_total: calc.igst_total,
      grand_total: calc.grand_total,
      terms_conditions: String(payload?.terms_conditions || settings.default_terms || '').trim(),
      internal_notes: String(payload?.internal_notes || '').trim(),
      required_approval_levels: requiredSlabs.length,
    };

    let savedPo = null;
    if (payload?.id && UUID_RE.test(payload.id)) {
      const { data: existing, error: exErr } = await db
        .from('vm_purchase_orders')
        .select('*')
        .eq('tenant_id', tenantId)
        .eq('id', payload.id)
        .single();
      if (exErr || !existing) return dbErr(exErr, 'PO not found.');

      const needsRevision = ['APPROVED', 'SENT', 'ACKNOWLEDGED', 'VENDOR_REJECTED'].includes(existing.workflow_status);
      const revHistory = Array.isArray(existing.revision_history) ? [...existing.revision_history] : [];
      if (needsRevision) {
        revHistory.unshift({
          revision: existing.revision,
          grand_total: existing.grand_total,
          line_items: existing.line_items,
          revised_by: actor.actorName,
          revised_at: new Date().toISOString(),
        });
      }

      const updates = {
        ...baseRow,
        revision: needsRevision ? (Number(existing.revision) || 0) + 1 : existing.revision,
        revision_history: revHistory.slice(0, 15),
        approval_status: submitForApproval ? 'PENDING_APPROVAL' : (needsRevision ? 'DRAFT' : existing.approval_status),
        workflow_status: submitForApproval ? 'PENDING_APPROVAL' : (needsRevision ? 'DRAFT' : existing.workflow_status),
        current_approval_level: submitForApproval ? requiredSlabs[0].level : (needsRevision ? 0 : existing.current_approval_level),
      };

      const { data, error } = await db
        .from('vm_purchase_orders')
        .update(updates)
        .eq('tenant_id', tenantId)
        .eq('id', existing.id)
        .select('*')
        .single();
      if (error) return dbErr(error);
      savedPo = data;
    } else {
      const { seq, prefix } = await allocateSequence(db, tenantId, 'po_seq', 'po_prefix', 'PO');
      const poNumber = formatDocNumber(prefix, seq, baseRow.po_date);
      const { data, error } = await db
        .from('vm_purchase_orders')
        .insert({
          ...baseRow,
          po_number: poNumber,
          approval_status: submitForApproval ? 'PENDING_APPROVAL' : 'DRAFT',
          workflow_status: submitForApproval ? 'PENDING_APPROVAL' : 'DRAFT',
          current_approval_level: submitForApproval ? requiredSlabs[0].level : 0,
          created_by_user_id: actor.user.id,
          created_by_email: actor.actorEmail,
          created_by_name: actor.actorName,
        })
        .select('*')
        .single();
      if (error) return dbErr(error);
      savedPo = data;
    }

    if (submitForApproval) {
      await db.from('vm_po_approvals').delete().eq('po_id', savedPo.id).eq('tenant_id', tenantId);
      const approvalRows = requiredSlabs.map((slab, idx) => ({
        tenant_id: tenantId,
        po_id: savedPo.id,
        level: slab.level,
        slab_label: slab.label,
        required_roles: slab.approver_roles,
        required_user_ids: slab.approver_user_ids,
        status: idx === 0 ? 'PENDING' : 'WAITING',
      }));
      await db.from('vm_po_approvals').insert(approvalRows);
    }

    await writeVmAudit(actor, {
      action: submitForApproval ? 'PO_SUBMITTED_FOR_APPROVAL' : (payload?.id ? 'PO_UPDATED' : 'PO_CREATED'),
      entityType: 'PO',
      entityId: savedPo.id,
      summary: `${savedPo.po_number} (Rev-${savedPo.revision}) — ₹${savedPo.grand_total} (${requiredSlabs.length} approval level(s))`,
    });
    return { success: true, data: savedPo };
  } catch (err) {
    return { success: false, error: err?.message || 'Failed to save Purchase Order.' };
  }
}

export async function submitPoForApproval(poId, requestedTenantId = null) {
  try {
    const actor = await requireVmActor({ subTab: 'purchase_orders', write: true, requestedTenantId });
    const { db, tenantId } = actor;
    const { data: po, error: pErr } = await db
      .from('vm_purchase_orders')
      .select('*')
      .eq('tenant_id', tenantId)
      .eq('id', poId)
      .single();
    if (pErr || !po) return dbErr(pErr, 'PO not found.');

    const { settings } = await ensureSettings(db, tenantId);
    const requiredSlabs = resolveRequiredApprovalSlabs(po.grand_total, settings?.approval_slabs);

    await db.from('vm_po_approvals').delete().eq('po_id', po.id).eq('tenant_id', tenantId);
    await db.from('vm_po_approvals').insert(
      requiredSlabs.map((slab, idx) => ({
        tenant_id: tenantId,
        po_id: po.id,
        level: slab.level,
        slab_label: slab.label,
        required_roles: slab.approver_roles,
        required_user_ids: slab.approver_user_ids,
        status: idx === 0 ? 'PENDING' : 'WAITING',
      }))
    );

    const { data: updated, error } = await db
      .from('vm_purchase_orders')
      .update({
        approval_status: 'PENDING_APPROVAL',
        workflow_status: 'PENDING_APPROVAL',
        current_approval_level: requiredSlabs[0].level,
        required_approval_levels: requiredSlabs.length,
      })
      .eq('tenant_id', tenantId)
      .eq('id', po.id)
      .select('*')
      .single();
    if (error) return dbErr(error);

    await writeVmAudit(actor, {
      action: 'PO_SUBMITTED_FOR_APPROVAL',
      entityType: 'PO',
      entityId: po.id,
      summary: `${po.po_number} submitted for ${requiredSlabs.length}-level approval (₹${po.grand_total})`,
    });
    return { success: true, data: updated };
  } catch (err) {
    return { success: false, error: err?.message || 'Failed to submit PO for approval.' };
  }
}

export async function actOnPoApproval({ poId, approvalId, decision, remarks = '' }, requestedTenantId = null) {
  try {
    const actor = await requireVmActor({ subTab: 'approvals', write: true, requestedTenantId });
    const { db, tenantId } = actor;
    if (!['APPROVED', 'REJECTED', 'RETURNED'].includes(decision)) {
      return { success: false, error: 'Invalid approval decision.' };
    }
    if (decision !== 'APPROVED' && !String(remarks || '').trim()) {
      return { success: false, error: 'Remarks are required when returning or rejecting a PO.' };
    }

    const [{ data: po }, { data: approval }, { data: allSteps }] = await Promise.all([
      db.from('vm_purchase_orders').select('*').eq('tenant_id', tenantId).eq('id', poId).single(),
      db.from('vm_po_approvals').select('*').eq('tenant_id', tenantId).eq('id', approvalId).single(),
      db.from('vm_po_approvals').select('*').eq('tenant_id', tenantId).eq('po_id', poId).order('level', { ascending: true }),
    ]);
    if (!po || !approval) return { success: false, error: 'PO or approval step not found.' };
    if (approval.status !== 'PENDING') return { success: false, error: 'This approval step is no longer pending.' };

    // Maker-Checker guard: requester cannot self-approve unless Master Admin
    if (po.created_by_user_id && po.created_by_user_id === actor.user.id && !actor.isMaster) {
      return { success: false, error: 'Maker–Checker rule: You cannot approve a Purchase Order that you created.' };
    }

    if (!canUserApproveSlab(approval, {
      userId: actor.user.id,
      userRole: actor.roleLower,
      isMaster: actor.isMaster,
      isAdmin: actor.isAdmin,
    })) {
      return { success: false, error: `Your role is not authorized for ${approval.slab_label}.` };
    }

    await db.from('vm_po_approvals').update({
      status: decision,
      acted_by_user_id: actor.user.id,
      acted_by_name: actor.actorName,
      acted_by_email: actor.actorEmail,
      remarks: String(remarks || '').trim(),
      acted_at: new Date().toISOString(),
    }).eq('id', approval.id).eq('tenant_id', tenantId);

    let poUpdates = {};
    let notifyResults = [];
    let isFinalApproved = false;

    if (decision === 'REJECTED') {
      poUpdates = { approval_status: 'REJECTED', workflow_status: 'REJECTED' };
    } else if (decision === 'RETURNED') {
      poUpdates = { approval_status: 'RETURNED', workflow_status: 'DRAFT', current_approval_level: 0 };
    } else {
      const nextStep = (allSteps || []).find((s) => s.level > approval.level && s.status === 'WAITING');
      if (nextStep) {
        await db.from('vm_po_approvals').update({ status: 'PENDING' }).eq('id', nextStep.id).eq('tenant_id', tenantId);
        poUpdates = { current_approval_level: nextStep.level };
      } else {
        isFinalApproved = true;
        poUpdates = { approval_status: 'APPROVED', workflow_status: 'APPROVED' };
      }
    }

    const { data: updatedPo, error: upErr } = await db
      .from('vm_purchase_orders')
      .update(poUpdates)
      .eq('tenant_id', tenantId)
      .eq('id', po.id)
      .select('*')
      .single();
    if (upErr) return dbErr(upErr);

    // Auto-send notification to vendor on final PO approval!
    if (isFinalApproved) {
      const { settings } = await ensureSettings(db, tenantId);
      if (settings?.auto_send_on_po_approve !== false) {
        const { data: vendor } = await db.from('vm_vendors').select('*').eq('tenant_id', tenantId).eq('id', po.vendor_id).single();
        if (vendor) {
          const portalUrl = resolvePortalUrl(settings);
          const { subject, text } = buildPoNotificationMessage({ po: updatedPo, vendor, settings, portalUrl });
          notifyResults = await dispatchVendorNotification({
            db,
            tenantId,
            settings,
            vendor,
            po: updatedPo,
            eventType: 'PO_APPROVED_SENT',
            subject,
            messageText: text,
          });
          await db.from('vm_purchase_orders').update({
            workflow_status: 'SENT',
            last_notified_at: new Date().toISOString(),
          }).eq('id', po.id).eq('tenant_id', tenantId);
          updatedPo.workflow_status = 'SENT';
          updatedPo.last_notified_at = new Date().toISOString();
        }
      }
    }

    await writeVmAudit(actor, {
      action: `PO_APPROVAL_${decision}`,
      entityType: 'PO',
      entityId: po.id,
      summary: `${po.po_number} [${approval.slab_label}] → ${decision}${isFinalApproved ? ' (FINAL APPROVED & SENT)' : ''}`,
    });

    return { success: true, data: updatedPo, isFinalApproved, notifyResults };
  } catch (err) {
    return { success: false, error: err?.message || 'Approval action failed.' };
  }
}

export async function sendPoToVendor(poId, requestedTenantId = null) {
  try {
    const actor = await requireVmActor({ subTab: 'purchase_orders', write: true, requestedTenantId });
    const { db, tenantId } = actor;
    const [{ data: po }, { settings }] = await Promise.all([
      db.from('vm_purchase_orders').select('*').eq('tenant_id', tenantId).eq('id', poId).single(),
      ensureSettings(db, tenantId),
    ]);
    if (!po) return { success: false, error: 'PO not found.' };
    if (po.approval_status !== 'APPROVED') {
      return { success: false, error: 'Only fully approved POs can be sent to vendors.' };
    }
    const { data: vendor } = await db.from('vm_vendors').select('*').eq('tenant_id', tenantId).eq('id', po.vendor_id).single();
    if (!vendor) return { success: false, error: 'Vendor not found.' };

    const portalUrl = resolvePortalUrl(settings);
    const { subject, text } = buildPoNotificationMessage({
      po,
      vendor,
      settings,
      portalUrl,
      eventLabel: po.last_notified_at ? 'Purchase Order Reminder / Resend' : 'New Purchase Order Issued',
    });
    const notifyResults = await dispatchVendorNotification({
      db,
      tenantId,
      settings,
      vendor,
      po,
      eventType: po.last_notified_at ? 'PO_RESENT' : 'PO_SENT',
      subject,
      messageText: text,
    });

    const nextStatus = po.workflow_status === 'APPROVED' ? 'SENT' : po.workflow_status;
    await db.from('vm_purchase_orders').update({
      workflow_status: nextStatus,
      last_notified_at: new Date().toISOString(),
    }).eq('id', po.id).eq('tenant_id', tenantId);

    await writeVmAudit(actor, {
      action: 'PO_SENT_TO_VENDOR',
      entityType: 'PO',
      entityId: po.id,
      summary: `Sent PO ${po.po_number} alert to ${vendor.company_name}`,
      meta: { notifyResults },
    });
    return { success: true, notifyResults };
  } catch (err) {
    return { success: false, error: err?.message || 'Failed to notify vendor.' };
  }
}

export async function cancelPurchaseOrder({ poId, reason = '' }, requestedTenantId = null) {
  try {
    const actor = await requireVmActor({ subTab: 'purchase_orders', write: true, requestedTenantId });
    const { db, tenantId } = actor;
    const { data, error } = await db
      .from('vm_purchase_orders')
      .update({
        workflow_status: 'CANCELLED',
        internal_notes: String(reason || '').trim(),
      })
      .eq('tenant_id', tenantId)
      .eq('id', poId)
      .select('*')
      .single();
    if (error) return dbErr(error);
    await writeVmAudit(actor, {
      action: 'PO_CANCELLED',
      entityType: 'PO',
      entityId: poId,
      summary: `Cancelled PO ${data.po_number}: ${reason || 'No reason provided'}`,
    });
    return { success: true, data };
  } catch (err) {
    return { success: false, error: err?.message || 'Failed to cancel PO.' };
  }
}

// ============================================================================
// 6. GRN & SERVICE ACCEPTANCE QC (+ AUTO STOCK INWARD)
// ============================================================================
export async function recordGrnReceipt(payload, requestedTenantId = null) {
  try {
    const actor = await requireVmActor({ subTab: 'grn_qc', write: true, requestedTenantId });
    const { db, tenantId } = actor;
    const poId = payload?.po_id;
    if (!UUID_RE.test(poId || '')) return { success: false, error: 'Select a valid PO.' };

    const { data: po, error: pErr } = await db
      .from('vm_purchase_orders')
      .select('*')
      .eq('tenant_id', tenantId)
      .eq('id', poId)
      .single();
    if (pErr || !po) return dbErr(pErr, 'PO not found.');

    const receiptKind = po.order_type === 'SERVICE' ? 'SERVICE_ACCEPTANCE' : (payload?.receipt_kind || 'GRN');
    const lines = Array.isArray(payload?.line_items) ? payload.line_items : [];
    const totalReceived = round3(lines.reduce((s, l) => s + (Number(l.received_qty) || 0), 0));
    const totalAccepted = round3(lines.reduce((s, l) => s + (Number(l.accepted_qty) || 0), 0));
    const totalRejected = round3(lines.reduce((s, l) => s + Math.max(0, (Number(l.received_qty) || 0) - (Number(l.accepted_qty) || 0)), 0));
    const servicePct = Math.min(100, Math.max(0, round2(payload?.service_completion_pct || 0)));

    if (receiptKind === 'GRN' && totalReceived <= 0) {
      return { success: false, error: 'Enter received quantity > 0 for at least one line item.' };
    }

    const qcStatus = receiptKind === 'SERVICE_ACCEPTANCE'
      ? (servicePct >= 100 ? 'PASS' : 'PARTIAL')
      : (totalAccepted <= 0 ? 'REJECTED' : totalRejected > 0 ? 'PARTIAL' : 'PASS');

    const { seq, prefix } = await allocateSequence(db, tenantId, 'grn_seq', 'grn_prefix', 'GRN');
    const grnNumber = formatDocNumber(prefix, seq, payload?.receipt_date);

    const { data: grn, error } = await db
      .from('vm_grn_receipts')
      .insert({
        tenant_id: tenantId,
        grn_number: grnNumber,
        po_id: po.id,
        vendor_id: po.vendor_id,
        receipt_kind: receiptKind,
        receipt_date: payload?.receipt_date || new Date().toISOString().slice(0, 10),
        challan_no: String(payload?.challan_no || '').trim(),
        qc_status: qcStatus,
        line_items: lines,
        service_completion_pct: servicePct,
        total_received_qty: totalReceived,
        total_accepted_qty: totalAccepted,
        total_rejected_qty: totalRejected,
        damage_shortage_notes: String(payload?.damage_shortage_notes || '').trim(),
        debit_note_recommended: totalRejected > 0,
        received_by_user_id: actor.user.id,
        received_by_name: actor.actorName,
      })
      .select('*')
      .single();
    if (error) return dbErr(error);

    // Update material stock ledger automatically for accepted goods
    if (receiptKind === 'GRN') {
      for (const l of lines) {
        const accQty = Math.max(0, round3(l.accepted_qty || 0));
        if (accQty <= 0 || !l.material_id || !UUID_RE.test(l.material_id)) continue;
        const { data: mat } = await db
          .from('vm_materials')
          .select('id, current_stock, track_stock')
          .eq('tenant_id', tenantId)
          .eq('id', l.material_id)
          .maybeSingle();
        if (!mat || !mat.track_stock) continue;
        const newBal = round3(Number(mat.current_stock || 0) + accQty);
        const unitRate = round2(l.unit_rate || 0);
        await db.from('vm_materials').update({
          current_stock: newBal,
          last_purchase_rate: unitRate > 0 ? unitRate : undefined,
        }).eq('id', mat.id).eq('tenant_id', tenantId);
        await db.from('vm_stock_ledger').insert({
          tenant_id: tenantId,
          material_id: mat.id,
          txn_type: 'GRN_INWARD',
          qty_change: accQty,
          balance_after: newBal,
          unit_rate: unitRate,
          ref_type: 'GRN',
          ref_id: grn.id,
          ref_number: grn.grn_number,
          remarks: `Inward against PO ${po.po_number}`,
          actor_name: actor.actorName,
        });
      }
    }

    // Recompute PO workflow status
    const { data: allGrns } = await db
      .from('vm_grn_receipts')
      .select('total_accepted_qty, service_completion_pct')
      .eq('tenant_id', tenantId)
      .eq('po_id', po.id);

    let nextPoStatus = 'PARTIALLY_RECEIVED';
    if (receiptKind === 'SERVICE_ACCEPTANCE') {
      const maxPct = Math.max(...(allGrns || []).map((g) => Number(g.service_completion_pct) || 0), 0);
      nextPoStatus = maxPct >= 100 ? 'COMPLETED' : 'PARTIALLY_RECEIVED';
    } else {
      const ordered = round3((po.line_items || []).reduce((s, i) => s + (Number(i.qty) || 0), 0));
      const accTotal = round3((allGrns || []).reduce((s, g) => s + (Number(g.total_accepted_qty) || 0), 0));
      nextPoStatus = ordered > 0 && accTotal >= ordered ? 'COMPLETED' : 'PARTIALLY_RECEIVED';
    }
    await db.from('vm_purchase_orders').update({ workflow_status: nextPoStatus }).eq('id', po.id).eq('tenant_id', tenantId);

    // Re-evaluate pending invoices on this PO with 3-Way Match!
    await reRunMatchForPo(db, tenantId, po);

    await writeVmAudit(actor, {
      action: receiptKind === 'SERVICE_ACCEPTANCE' ? 'SERVICE_ACCEPTED' : 'GRN_RECORDED',
      entityType: 'GRN',
      entityId: grn.id,
      summary: `${grn.grn_number} against ${po.po_number} — QC: ${qcStatus} (Accepted: ${totalAccepted}, Rejected: ${totalRejected})`,
    });

    return { success: true, data: grn, poStatus: nextPoStatus };
  } catch (err) {
    return { success: false, error: err?.message || 'Failed to record GRN.' };
  }
}

async function reRunMatchForPo(db, tenantId, po) {
  const [{ settings }, { data: grns }, { data: invs }] = await Promise.all([
    ensureSettings(db, tenantId),
    db.from('vm_grn_receipts').select('*').eq('tenant_id', tenantId).eq('po_id', po.id),
    db.from('vm_vendor_invoices').select('*').eq('tenant_id', tenantId).eq('po_id', po.id),
  ]);
  for (const inv of invs || []) {
    if (inv.payment_status === 'PAID') continue;
    const match = evaluateThreeWayMatch({
      po,
      grnReceipts: grns || [],
      invoice: inv,
      priceTolerancePct: settings?.price_tolerance_pct || 0,
      qtyTolerancePct: settings?.qty_tolerance_pct || 0,
    });
    await db.from('vm_vendor_invoices').update({
      match_status: match.status,
      match_details: match.details,
      payment_hold: match.paymentHold,
      hold_reason: match.holdReason,
      payment_status: match.paymentHold && inv.paid_amount <= 0 ? 'ON_HOLD' : (inv.paid_amount > 0 ? inv.payment_status : 'UNPAID'),
    }).eq('id', inv.id).eq('tenant_id', tenantId);
  }
}

// ============================================================================
// 7. VENDOR INVOICES, 3-WAY MATCH & PAYMENTS / UTR ALERT
// ============================================================================
export async function saveVendorInvoice(payload, requestedTenantId = null) {
  try {
    const actor = await requireVmActor({ subTab: 'invoices_payments', write: true, requestedTenantId });
    const { db, tenantId } = actor;

    const poId = payload?.po_id;
    const invNo = String(payload?.invoice_number || '').trim().toUpperCase();
    if (!UUID_RE.test(poId || '') || !invNo) {
      return { success: false, error: 'PO and Invoice Number are required.' };
    }

    const [{ data: po }, { settings }, { data: grns }] = await Promise.all([
      db.from('vm_purchase_orders').select('*').eq('tenant_id', tenantId).eq('id', poId).single(),
      ensureSettings(db, tenantId),
      db.from('vm_grn_receipts').select('*').eq('tenant_id', tenantId).eq('po_id', poId),
    ]);
    if (!po) return { success: false, error: 'PO not found.' };

    const { data: vendor } = await db.from('vm_vendors').select('*').eq('tenant_id', tenantId).eq('id', po.vendor_id).single();

    // Duplicate bill guard
    const { data: dup } = await db
      .from('vm_vendor_invoices')
      .select('id, invoice_number')
      .eq('tenant_id', tenantId)
      .eq('vendor_id', po.vendor_id)
      .eq('invoice_number', invNo)
      .maybeSingle();
    if (dup) {
      return { success: false, error: `Duplicate Invoice Guard: Invoice "${invNo}" already exists for this vendor.` };
    }

    const taxable = Math.max(0, round2(payload?.taxable_amount || 0));
    const tax = Math.max(0, round2(payload?.tax_amount || 0));
    const total = round2(payload?.total_amount || taxable + tax);
    const invDate = payload?.invoice_date || new Date().toISOString().slice(0, 10);
    const { dueDate, msmeDueDate } = computeMsmeDueDate(
      invDate,
      Boolean(vendor?.is_msme),
      po.credit_days || vendor?.credit_days || settings?.default_credit_days || 30,
      settings?.msme_payment_days || 45
    );

    const match = evaluateThreeWayMatch({
      po,
      grnReceipts: grns || [],
      invoice: { taxable_amount: taxable, tax_amount: tax, total_amount: total, line_items: payload?.line_items || [] },
      priceTolerancePct: settings?.price_tolerance_pct || 0,
      qtyTolerancePct: settings?.qty_tolerance_pct || 0,
    });

    const { data, error } = await db
      .from('vm_vendor_invoices')
      .insert({
        tenant_id: tenantId,
        po_id: po.id,
        vendor_id: po.vendor_id,
        invoice_number: invNo,
        invoice_date: invDate,
        due_date: dueDate,
        msme_due_date: msmeDueDate,
        vendor_gstin: normalizeGstin(payload?.vendor_gstin || vendor?.gstin || ''),
        line_items: Array.isArray(payload?.line_items) ? payload.line_items : [],
        taxable_amount: taxable,
        tax_amount: tax,
        total_amount: total,
        match_status: match.status,
        match_details: match.details,
        payment_hold: match.paymentHold,
        hold_reason: match.holdReason,
        payment_status: match.paymentHold ? 'ON_HOLD' : 'UNPAID',
        attachment_url: String(payload?.attachment_url || '').trim(),
        remarks: String(payload?.remarks || '').trim(),
        created_by_name: actor.actorName,
      })
      .select('*')
      .single();
    if (error) return dbErr(error);

    await writeVmAudit(actor, {
      action: 'INVOICE_RECORDED',
      entityType: 'INVOICE',
      entityId: data.id,
      summary: `Invoice ${invNo} (₹${total}) for ${po.po_number} → 3-Way Match: ${match.status}`,
    });
    return { success: true, data, match };
  } catch (err) {
    return { success: false, error: err?.message || 'Failed to record invoice.' };
  }
}

export async function recordVendorPayment({ invoiceId, paidAmount, utrNumber, paymentMode = 'NEFT', releaseHold = false, remarks = '' }, requestedTenantId = null) {
  try {
    const actor = await requireVmActor({ subTab: 'invoices_payments', write: true, requestedTenantId });
    const { db, tenantId } = actor;
    if (!UUID_RE.test(invoiceId || '')) return { success: false, error: 'Invalid invoice ID.' };
    const amt = round2(paidAmount || 0);
    if (amt <= 0) return { success: false, error: 'Paid amount must be greater than zero.' };

    const [{ data: inv }, { settings }] = await Promise.all([
      db.from('vm_vendor_invoices').select('*').eq('tenant_id', tenantId).eq('id', invoiceId).single(),
      ensureSettings(db, tenantId),
    ]);
    if (!inv) return { success: false, error: 'Invoice not found.' };
    if (inv.payment_hold && !releaseHold) {
      return { success: false, error: `Payment is ON HOLD (${inv.hold_reason}). Check "Override Hold" only after review.` };
    }

    const totalPaid = round2(Number(inv.paid_amount || 0) + amt);
    const nextStatus = totalPaid >= round2(inv.total_amount) - 0.5 ? 'PAID' : 'PARTIAL';

    const { data: updated, error } = await db
      .from('vm_vendor_invoices')
      .update({
        paid_amount: totalPaid,
        payment_status: nextStatus,
        payment_hold: false,
        utr_number: String(utrNumber || '').trim().toUpperCase(),
        payment_mode: String(paymentMode || 'NEFT').trim(),
        paid_at: new Date().toISOString(),
        remarks: String(remarks || inv.remarks || '').trim(),
      })
      .eq('tenant_id', tenantId)
      .eq('id', invoiceId)
      .select('*')
      .single();
    if (error) return dbErr(error);

    let notifyResults = [];
    if (settings?.auto_send_on_utr_payment !== false) {
      const [{ data: vendor }, { data: po }] = await Promise.all([
        db.from('vm_vendors').select('*').eq('tenant_id', tenantId).eq('id', updated.vendor_id).single(),
        db.from('vm_purchase_orders').select('*').eq('tenant_id', tenantId).eq('id', updated.po_id).single(),
      ]);
      if (vendor) {
        const portalUrl = resolvePortalUrl(settings);
        const { subject, text } = buildPaymentNotificationMessage({ invoice: updated, po, vendor, settings, portalUrl });
        notifyResults = await dispatchVendorNotification({
          db,
          tenantId,
          settings,
          vendor,
          po,
          eventType: 'PAYMENT_UTR_SENT',
          subject,
          messageText: text,
        });
      }
    }

    await writeVmAudit(actor, {
      action: 'VENDOR_PAYMENT_RECORDED',
      entityType: 'INVOICE',
      entityId: updated.id,
      summary: `Invoice ${updated.invoice_number}: Paid ₹${amt} (Total ₹${totalPaid}/${updated.total_amount}, UTR: ${updated.utr_number || '-'})`,
    });
    return { success: true, data: updated, notifyResults };
  } catch (err) {
    return { success: false, error: err?.message || 'Payment update failed.' };
  }
}

// ============================================================================
// 8. SETTINGS & APPROVAL SLABS
// ============================================================================
export async function saveVendorSettings(payload, requestedTenantId = null) {
  try {
    const actor = await requireVmActor({ subTab: 'setup', write: true, manage: true, requestedTenantId });
    const { db, tenantId } = actor;
    await ensureSettings(db, tenantId);

    const slabs = normalizeApprovalSlabs(payload?.approval_slabs);
    const updates = {
      po_prefix: normalizeCode(payload?.po_prefix || 'PO', 10) || 'PO',
      grn_prefix: normalizeCode(payload?.grn_prefix || 'GRN', 10) || 'GRN',
      material_prefix: normalizeCode(payload?.material_prefix || 'MAT', 10) || 'MAT',
      service_prefix: normalizeCode(payload?.service_prefix || 'SRV', 10) || 'SRV',
      vendor_prefix: normalizeCode(payload?.vendor_prefix || 'VND', 10) || 'VND',
      company_legal_name: String(payload?.company_legal_name || '').trim(),
      company_gstin: normalizeGstin(payload?.company_gstin || ''),
      company_state: String(payload?.company_state || 'Punjab').trim(),
      company_billing_address: String(payload?.company_billing_address || '').trim(),
      company_delivery_address: String(payload?.company_delivery_address || '').trim(),
      price_tolerance_pct: Math.max(0, Math.min(50, round2(payload?.price_tolerance_pct || 0))),
      qty_tolerance_pct: Math.max(0, Math.min(50, round2(payload?.qty_tolerance_pct || 0))),
      default_credit_days: Math.max(0, Math.min(365, Number(payload?.default_credit_days) || 30)),
      msme_payment_days: Math.max(1, Math.min(45, Number(payload?.msme_payment_days) || 45)),
      notify_email_enabled: payload?.notify_email_enabled !== false,
      notify_whatsapp_enabled: payload?.notify_whatsapp_enabled !== false,
      auto_send_on_po_approve: payload?.auto_send_on_po_approve !== false,
      auto_send_on_utr_payment: payload?.auto_send_on_utr_payment !== false,
      portal_base_url: String(payload?.portal_base_url || '').trim(),
      default_terms: String(payload?.default_terms || '').trim(),
      approval_slabs: slabs,
      ...(payload?.pr_prefix ? { pr_prefix: normalizeCode(payload.pr_prefix, 10) || 'PR' } : {}),
      ...(payload?.rfq_prefix ? { rfq_prefix: normalizeCode(payload.rfq_prefix, 10) || 'RFQ' } : {}),
      ...(payload?.debit_note_prefix ? { debit_note_prefix: normalizeCode(payload.debit_note_prefix, 10) || 'DN' } : {}),
      ...(payload?.remind_po_ack_hours !== undefined ? { remind_po_ack_hours: Math.max(1, Number(payload.remind_po_ack_hours) || 24) } : {}),
      ...(payload?.remind_delivery_days_before !== undefined ? { remind_delivery_days_before: Math.max(1, Number(payload.remind_delivery_days_before) || 2) } : {}),
      ...(payload?.remind_msme_days_before !== undefined ? { remind_msme_days_before: Math.max(1, Number(payload.remind_msme_days_before) || 7) } : {}),
      ...(payload?.remind_rate_expiry_days !== undefined ? { remind_rate_expiry_days: Math.max(1, Number(payload.remind_rate_expiry_days) || 15) } : {}),
      ...(payload?.auto_reminders_enabled !== undefined ? { auto_reminders_enabled: Boolean(payload.auto_reminders_enabled) } : {}),
      ...(payload?.bank_change_maker_checker !== undefined ? { bank_change_maker_checker: Boolean(payload.bank_change_maker_checker) } : {}),
    };

    const { data, error } = await db
      .from('vm_settings')
      .update(updates)
      .eq('tenant_id', tenantId)
      .select('*')
      .single();
    if (error) return dbErr(error);

    await writeVmAudit(actor, {
      action: 'SETTINGS_UPDATED',
      entityType: 'SETTINGS',
      entityId: tenantId,
      summary: `Updated VM settings & ${slabs.length} approval slab(s)`,
    });
    return { success: true, data };
  } catch (err) {
    return { success: false, error: err?.message || 'Failed to save settings.' };
  }
}

export async function retryVendorNotification(logId, requestedTenantId = null) {
  try {
    const actor = await requireVmActor({ subTab: 'notifications_audit', write: true, requestedTenantId });
    const { db, tenantId } = actor;
    const { data: log } = await db
      .from('vm_notification_logs')
      .select('*')
      .eq('tenant_id', tenantId)
      .eq('id', logId)
      .single();
    if (!log) return { success: false, error: 'Log entry not found.' };
    if (!log.vendor_id) return { success: false, error: 'No vendor linked to this log.' };
    if (log.po_id) {
      return sendPoToVendor(log.po_id, requestedTenantId);
    }
    return { success: false, error: 'Retry is currently available for PO notifications.' };
  } catch (err) {
    return { success: false, error: err?.message || 'Retry failed.' };
  }
}
