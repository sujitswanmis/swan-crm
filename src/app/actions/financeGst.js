'use server';

import {
  getOptionalAuthenticatedUser,
  UUID_RE,
  DEFAULT_SWAN_TENANT_ID,
  SUPUJA_TENANT_ID,
} from '@/lib/serverAuthGuard';
import { DEFAULT_PROCESS_CATALOG } from '@/utils/saasEntitlements';
import {
  DEFAULT_TAX_CODE_PRESETS,
  DOC_TYPE_META,
  calculateDocumentTotals,
  determineGstCategory,
  getISTFinancialYear,
  getISTMonthKey,
  getISTTodayISO,
  normalizeGstin,
  resolveStateFromNameOrCode,
  round2,
  STATE_BY_CODE,
  validateGstin,
} from '@/lib/financeGst';

const STORAGE_BUCKET = 'finance_documents';
const ALLOWED_UPLOAD_TYPES = new Set([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/webp',
  'text/csv',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-excel',
]);

async function requireFinanceActor({ write = false, manage = false, requestedTenantId = null } = {}) {
  const auth = await getOptionalAuthenticatedUser({ allowCustomer: false });
  if (!auth?.user?.id || auth.isCustomer) {
    throw new Error('Please sign in with an active workplace account.');
  }

  const db = auth.adminClient;
  const mod = auth.roleRow?.module_access?.finance_gst;
  const isPrivileged = auth.isMaster || auth.isAdmin;
  const canView = isPrivileged || mod === true || mod?.view === true;
  const canWrite = isPrivileged || (canView && (mod?.add === true || mod?.edit === true || mod === true));
  const canManage = isPrivileged || (canView && mod?.is_manager === true);

  if (!canView) {
    throw new Error('You do not have permission to access Billing & GST Book.');
  }
  if (write && !canWrite) {
    throw new Error('Read-only finance access: you cannot create or modify financial records.');
  }
  if (manage && !canManage) {
    throw new Error('Only Finance Admins or Administrators can perform this action.');
  }

  let tenantId = auth.tenantId;
  if (auth.isMaster && requestedTenantId && UUID_RE.test(String(requestedTenantId).trim())) {
    tenantId = String(requestedTenantId).trim();
  }

  // Enforce SaaS entitlement for non-HQ/non-default tenants
  const isHqOrDefault = tenantId === DEFAULT_SWAN_TENANT_ID || tenantId === SUPUJA_TENANT_ID;
  if (!auth.isMaster && !isHqOrDefault) {
    const { data: ent } = await db
      .from('tenant_entitlements')
      .select('is_enabled')
      .eq('tenant_id', tenantId)
      .eq('module_key', 'FINANCE_GST')
      .maybeSingle();
    if (!ent || ent.is_enabled !== true) {
      throw new Error('Billing & GST Book add-on is not enabled for this workspace. Contact Master Admin.');
    }
  }

  const actorName = auth.roleRow?.emp_name || auth.roleRow?.name || auth.user.email || 'User';
  const actorRole = auth.isMaster
    ? 'MASTER_ADMIN'
    : auth.isAdmin
      ? 'FINANCE_ADMIN'
      : canWrite
        ? 'ACCOUNTANT'
        : 'VIEWER_CA';

  return {
    db,
    tenantId,
    user: auth.user,
    roleRow: auth.roleRow,
    isMaster: auth.isMaster,
    isAdmin: auth.isAdmin,
    actorName,
    actorRole,
    perms: { view: canView, add: canWrite, edit: canWrite, manage: canManage },
  };
}

async function writeFinanceAudit(actor, { action, entityType, entityId = null, summary = '', before = null, after = null }) {
  try {
    await actor.db.from('fin_audit_logs').insert({
      tenant_id: actor.tenantId,
      actor_user_id: actor.user.id,
      actor_email: actor.user.email || null,
      actor_name: actor.actorName,
      actor_role: actor.actorRole,
      action,
      entity_type: entityType,
      entity_id: entityId,
      summary,
      before_json: before,
      after_json: after,
    });
  } catch (err) {
    console.warn('fin_audit_logs write warning:', err?.message);
  }
}

async function ensureTenantFinanceDefaults(db, tenantId, userId) {
  const todayISO = getISTTodayISO();
  const fyInfo = getISTFinancialYear(todayISO);

  // 1. Ensure current Financial Year exists
  const { data: existingFys } = await db
    .from('fin_financial_years')
    .select('*')
    .eq('tenant_id', tenantId)
    .order('start_date', { ascending: false });

  let fyRows = existingFys || [];
  if (!fyRows.some((f) => f.fy_code === fyInfo.fyCode)) {
    const { data: insertedFy } = await db
      .from('fin_financial_years')
      .upsert(
        {
          tenant_id: tenantId,
          fy_code: fyInfo.fyCode,
          start_date: fyInfo.startDate,
          end_date: fyInfo.endDate,
          status: 'OPEN',
          is_current: fyRows.length === 0,
        },
        { onConflict: 'tenant_id,fy_code' }
      )
      .select()
      .maybeSingle();
    if (insertedFy) fyRows = [insertedFy, ...fyRows.filter((f) => f.id !== insertedFy.id)];
  }

  // 2. Ensure at least one GSTIN profile exists (seeded from tenants table)
  const { data: existingProfiles } = await db
    .from('fin_gstin_profiles')
    .select('*')
    .eq('tenant_id', tenantId)
    .order('is_default', { ascending: false })
    .order('created_at', { ascending: true });

  let profileRows = existingProfiles || [];
  if (profileRows.length === 0) {
    const { data: tenantRow } = await db
      .from('tenants')
      .select('name, gstin, address, phone, primary_contact_email')
      .eq('id', tenantId)
      .maybeSingle();

    const gstCheck = validateGstin(tenantRow?.gstin || '');
    const { data: createdProfile } = await db
      .from('fin_gstin_profiles')
      .insert({
        tenant_id: tenantId,
        profile_name: 'Primary GSTIN Profile',
        legal_name: tenantRow?.name || 'SuPuja Creations',
        trade_name: tenantRow?.name || 'SuPuja Creations',
        gstin: gstCheck.valid && gstCheck.cleaned ? gstCheck.cleaned : null,
        pan: gstCheck.pan || null,
        state_code: gstCheck.stateCode || '03',
        state_name: gstCheck.stateName || 'Punjab',
        registration_type: 'REGULAR',
        filing_frequency: 'MONTHLY',
        address_line: tenantRow?.address || null,
        email: tenantRow?.primary_contact_email || null,
        phone: tenantRow?.phone || null,
        invoice_prefix: 'INV',
        credit_note_prefix: 'CN',
        debit_note_prefix: 'DN',
        is_default: true,
        is_active: true,
        created_by: userId,
      })
      .select()
      .maybeSingle();
    if (createdProfile) profileRows = [createdProfile];
  }

  // 3. Seed standard Indian HSN/SAC presets if tenant has none yet
  const { count: taxCodeCount } = await db
    .from('fin_tax_codes')
    .select('id', { count: 'exact', head: true })
    .eq('tenant_id', tenantId);

  if (!taxCodeCount || taxCodeCount === 0) {
    const seedRows = DEFAULT_TAX_CODE_PRESETS.map((p) => ({
      tenant_id: tenantId,
      code_type: p.code_type,
      code: p.code,
      description: p.description,
      supply_type: p.supply_type,
      gst_rate: p.gst_rate,
      cess_rate: 0,
      is_exempt: p.gst_rate === 0,
      is_active: true,
    }));
    try {
      await db.from('fin_tax_codes').insert(seedRows);
    } catch {
      // Ignore duplicate preset races on concurrent initial loads
    }
  }

  return { fyRows, profileRows };
}

function cleanStr(val, max = 240) {
  const s = String(val ?? '').trim();
  return s ? s.slice(0, max) : null;
}

const SWAN_PRODUCT_COMPANIES = new Set([
  'new swan group',
  'new swan',
  'nsmlr',
  'nstlp',
  'nstl',
  'swan agro',
  'tnt00002',
  '00000000-0000-0000-0000-000000000001',
]);

async function loadFinanceCatalogItems(db, tenantId, existingDocs = []) {
  const items = [];

  // 1. Live Read-Only Sync from Settings -> Product List (public.tenant_products)
  try {
    const [{ data: tenantRow }, { data: prodRows }] = await Promise.all([
      db.from('tenants').select('id, name, tenant_code').eq('id', tenantId).maybeSingle(),
      db
        .from('tenant_products')
        .select('id, tenant_id, company, name, sku, category, sub_category, uom, price, tax_rate, hsn_code, description, is_active')
        .neq('is_active', false)
        .order('name', { ascending: true })
        .limit(800),
    ]);

    const tName = String(tenantRow?.name || '').trim().toLowerCase();
    const tCode = String(tenantRow?.tenant_code || '').trim().toLowerCase();
    const tIdLower = String(tenantId || '').trim().toLowerCase();
    const isSwan = tIdLower === DEFAULT_SWAN_TENANT_ID;

    for (const p of prodRows || []) {
      const pTid = String(p.tenant_id || '').trim().toLowerCase();
      const pComp = String(p.company || '').trim().toLowerCase();
      const belongs =
        (pTid && pTid === tIdLower) ||
        (pComp && (pComp === tName || pComp === tCode || pComp === tIdLower)) ||
        (isSwan && (!pTid || pTid === DEFAULT_SWAN_TENANT_ID) && SWAN_PRODUCT_COMPANIES.has(pComp));

      if (!belongs || !p.name) continue;
      items.push({
        key: `prod_${p.id}`,
        source: 'PRODUCT_LIST',
        name: String(p.name).trim(),
        sku: p.sku || '',
        category: p.sub_category || p.category || 'Product',
        hsn_sac_code: p.hsn_code && p.hsn_code !== '0' ? String(p.hsn_code).trim() : '',
        uom: p.uom ? String(p.uom).trim().toUpperCase() : 'UNITS',
        unit_price: round2(Number(p.price || 0)),
        gst_rate: Number.isFinite(Number(p.tax_rate)) ? Number(p.tax_rate) : 18,
        description: p.description || '',
      });
    }
  } catch (err) {
    console.warn('Finance Product List catalog read warning:', err?.message);
  }

  // 2. Live Read-Only Sync from SaaS Master -> Dynamic Pricing & Catalog (Master HQ SuPuja Creations)
  if (tenantId === SUPUJA_TENANT_ID) {
    try {
      const { data: cfgRow } = await db
        .from('tenant_entitlements')
        .select('config_json')
        .eq('tenant_id', DEFAULT_SWAN_TENANT_ID)
        .eq('module_key', 'SAAS_PRICING_CONFIG')
        .maybeSingle();

      const liveRates = cfgRow?.config_json?.rates || {};
      const customModules = Array.isArray(cfgRow?.config_json?.custom_modules) ? cfgRow.config_json.custom_modules : [];

      const mergedCatalog = [
        ...DEFAULT_PROCESS_CATALOG.filter((m) => m.is_active !== false),
        ...customModules.filter((m) => m && m.is_active !== false && m.process_code),
      ];

      const seenCodes = new Set();
      for (const m of mergedCatalog) {
        if (seenCodes.has(m.process_code)) continue;
        seenCodes.add(m.process_code);
        const liveRate = liveRates[m.process_code] !== undefined ? Number(liveRates[m.process_code]) : Number(m.monthly_rate_per_user || 0);
        const isTelecom = ['CALLING_STANDALONE', 'AI_VOICE_CALL_CENTER', 'WHATSAPP_OFFICIAL'].includes(m.process_code);
        items.push({
          key: `saas_${m.process_code}`,
          source: 'SAAS_CATALOG',
          name: m.display_name || m.process_code,
          sku: m.process_code,
          category: m.category || 'SAAS',
          hsn_sac_code: isTelecom ? '998422' : '998314',
          uom: 'USER/MO',
          unit_price: round2(liveRate),
          gst_rate: 18,
          description: m.description || '',
        });

        if (Number(m.one_time_setup_rate || 0) > 0) {
          items.push({
            key: `saas_${m.process_code}_SETUP`,
            source: 'SAAS_CATALOG',
            name: `${m.display_name} — One-Time Setup`,
            sku: `${m.process_code}_SETUP`,
            category: 'SETUP',
            hsn_sac_code: '998314',
            uom: 'NOS',
            unit_price: round2(Number(m.one_time_setup_rate)),
            gst_rate: 18,
            description: `One-time onboarding & API setup for ${m.display_name}`,
          });
        }
      }
    } catch (err) {
      console.warn('Finance SaaS catalog read warning:', err?.message);
    }
  }

  // 3. Previously Used Custom Line Items from Recent Bills
  const seenNames = new Set(items.map((i) => i.name.toLowerCase()));
  for (const doc of existingDocs || []) {
    for (const line of doc.lines || []) {
      const nm = String(line.item_name || '').trim();
      if (!nm || seenNames.has(nm.toLowerCase())) continue;
      seenNames.add(nm.toLowerCase());
      items.push({
        key: `recent_${nm.toLowerCase().slice(0, 40)}`,
        source: 'RECENT_BILLS',
        name: nm,
        sku: '',
        category: 'Recent',
        hsn_sac_code: line.hsn_sac_code || '',
        uom: line.uom || 'NOS',
        unit_price: round2(Number(line.unit_price || 0)),
        gst_rate: Number(line.gst_rate ?? 18),
        description: line.description || '',
      });
    }
  }

  return items;
}

// ============================================================================
// 1. BOOTSTRAP & DASHBOARD WORKSPACE LOADER
// ============================================================================
export async function getFinanceWorkspaceData({ requestedTenantId = null, monthKey = null, fyId = null } = {}) {
  try {
    const actor = await requireFinanceActor({ requestedTenantId });
    const { db, tenantId } = actor;

    const { fyRows, profileRows } = await ensureTenantFinanceDefaults(db, tenantId, actor.user.id);
    const activeFy = fyRows.find((f) => f.id === fyId) || fyRows.find((f) => f.is_current) || fyRows[0] || null;
    const selectedMonth = monthKey && /^\d{4}-\d{2}$/.test(monthKey) ? monthKey : getISTMonthKey();

    const [taxCodesRes, counterpartiesRes, docsRes, paymentsRes, banksRes, stmtRes, attachRes, auditRes] = await Promise.all([
      db.from('fin_tax_codes').select('*').eq('tenant_id', tenantId).order('code', { ascending: true }),
      db.from('fin_counterparties').select('*').eq('tenant_id', tenantId).order('display_name', { ascending: true }),
      db.from('fin_documents').select('*').eq('tenant_id', tenantId).order('doc_date', { ascending: false }).order('created_at', { ascending: false }).limit(500),
      db.from('fin_payments').select('*').eq('tenant_id', tenantId).order('payment_date', { ascending: false }).order('created_at', { ascending: false }).limit(500),
      db.from('fin_bank_accounts').select('*').eq('tenant_id', tenantId).order('is_default', { ascending: false }).order('created_at', { ascending: true }),
      db.from('fin_bank_statement_lines').select('*').eq('tenant_id', tenantId).order('txn_date', { ascending: false }).limit(500),
      db.from('fin_attachments').select('*').eq('tenant_id', tenantId).order('created_at', { ascending: false }).limit(300),
      db.from('fin_audit_logs').select('*').eq('tenant_id', tenantId).order('created_at', { ascending: false }).limit(100),
    ]);

    const documents = docsRes.data || [];
    const docIds = documents.map((d) => d.id);
    let linesByDoc = {};
    if (docIds.length > 0) {
      const { data: lineRows } = await db
        .from('fin_document_lines')
        .select('*')
        .eq('tenant_id', tenantId)
        .in('document_id', docIds)
        .order('line_no', { ascending: true });
      for (const line of lineRows || []) {
        if (!linesByDoc[line.document_id]) linesByDoc[line.document_id] = [];
        linesByDoc[line.document_id].push(line);
      }
    }

    const enrichedDocs = documents.map((d) => ({
      ...d,
      lines: linesByDoc[d.id] || [],
    }));

    // Compute live dashboard KPIs for selected month & overall outstandings
    const activeDocs = enrichedDocs.filter((d) => !['DRAFT', 'CANCELLED', 'REVERSED'].includes(d.status));
    const monthDocs = activeDocs.filter((d) => String(d.doc_date || '').startsWith(selectedMonth));

    let monthSalesTaxable = 0;
    let monthSalesTotal = 0;
    let monthOutputCgst = 0;
    let monthOutputSgst = 0;
    let monthOutputIgst = 0;
    let monthPurchaseTotal = 0;
    let monthExpenseTotal = 0;
    let monthInputItcCgst = 0;
    let monthInputItcSgst = 0;
    let monthInputItcIgst = 0;

    for (const d of monthDocs) {
      const meta = DOC_TYPE_META[d.doc_type] || { side: 'SALES', sign: 1 };
      const sign = meta.sign;
      if (meta.side === 'SALES') {
        monthSalesTaxable = round2(monthSalesTaxable + sign * Number(d.taxable_amount || 0));
        monthSalesTotal = round2(monthSalesTotal + sign * Number(d.total_amount || 0));
        monthOutputCgst = round2(monthOutputCgst + sign * Number(d.cgst_amount || 0));
        monthOutputSgst = round2(monthOutputSgst + sign * Number(d.sgst_amount || 0));
        monthOutputIgst = round2(monthOutputIgst + sign * Number(d.igst_amount || 0));
      } else if (meta.side === 'PURCHASE') {
        monthPurchaseTotal = round2(monthPurchaseTotal + sign * Number(d.total_amount || 0));
        if (d.itc_eligibility === 'ELIGIBLE') {
          monthInputItcCgst = round2(monthInputItcCgst + sign * Number(d.cgst_amount || 0));
          monthInputItcSgst = round2(monthInputItcSgst + sign * Number(d.sgst_amount || 0));
          monthInputItcIgst = round2(monthInputItcIgst + sign * Number(d.igst_amount || 0));
        }
      } else if (meta.side === 'EXPENSE') {
        monthExpenseTotal = round2(monthExpenseTotal + Number(d.total_amount || 0));
        if (d.itc_eligibility === 'ELIGIBLE') {
          monthInputItcCgst = round2(monthInputItcCgst + Number(d.cgst_amount || 0));
          monthInputItcSgst = round2(monthInputItcSgst + Number(d.sgst_amount || 0));
          monthInputItcIgst = round2(monthInputItcIgst + Number(d.igst_amount || 0));
        }
      }
    }

    let totalReceivable = 0;
    let totalPayable = 0;
    const outstandingByCounterparty = {};

    for (const d of activeDocs) {
      const meta = DOC_TYPE_META[d.doc_type] || { side: 'SALES', sign: 1 };
      const bal = Number(d.balance_amount || 0);
      if (meta.side === 'SALES') {
        const signedBal = round2(meta.sign * bal);
        totalReceivable = round2(totalReceivable + signedBal);
        if (d.counterparty_id) {
          outstandingByCounterparty[d.counterparty_id] = outstandingByCounterparty[d.counterparty_id] || { receivable: 0, payable: 0, billed: 0, purchased: 0 };
          outstandingByCounterparty[d.counterparty_id].receivable = round2(outstandingByCounterparty[d.counterparty_id].receivable + signedBal);
          outstandingByCounterparty[d.counterparty_id].billed = round2(outstandingByCounterparty[d.counterparty_id].billed + meta.sign * Number(d.total_amount || 0));
        }
      } else {
        const signedBal = round2(meta.sign * bal);
        totalPayable = round2(totalPayable + signedBal);
        if (d.counterparty_id) {
          outstandingByCounterparty[d.counterparty_id] = outstandingByCounterparty[d.counterparty_id] || { receivable: 0, payable: 0, billed: 0, purchased: 0 };
          outstandingByCounterparty[d.counterparty_id].payable = round2(outstandingByCounterparty[d.counterparty_id].payable + signedBal);
          outstandingByCounterparty[d.counterparty_id].purchased = round2(outstandingByCounterparty[d.counterparty_id].purchased + meta.sign * Number(d.total_amount || 0));
        }
      }
    }

    const counterparties = (counterpartiesRes.data || []).map((c) => {
      const stats = outstandingByCounterparty[c.id] || { receivable: 0, payable: 0, billed: 0, purchased: 0 };
      return { ...c, ...stats };
    });

    const totalOutputGst = round2(monthOutputCgst + monthOutputSgst + monthOutputIgst);
    const totalEligibleItc = round2(monthInputItcCgst + monthInputItcSgst + monthInputItcIgst);
    const statementLines = stmtRes.data || [];

    const serverSyncedAt = new Date().toISOString();
    const catalogItems = await loadFinanceCatalogItems(db, tenantId, enrichedDocs);

    return {
      success: true,
      data: {
        tenantId,
        serverSyncedAt,
        actor: {
          name: actor.actorName,
          role: actor.actorRole,
          perms: actor.perms,
        },
        selectedMonth,
        activeFy,
        financialYears: fyRows,
        gstinProfiles: profileRows,
        taxCodes: taxCodesRes.data || [],
        catalogItems,
        counterparties,
        documents: enrichedDocs,
        payments: paymentsRes.data || [],
        bankAccounts: banksRes.data || [],
        bankStatements: statementLines,
        attachments: attachRes.data || [],
        auditLogs: auditRes.data || [],
        summary: {
          monthSalesTaxable,
          monthSalesTotal,
          monthPurchaseTotal,
          monthExpenseTotal,
          monthOutputCgst,
          monthOutputSgst,
          monthOutputIgst,
          totalOutputGst,
          monthInputItcCgst,
          monthInputItcSgst,
          monthInputItcIgst,
          totalEligibleItc,
          netGstPayable: round2(totalOutputGst - totalEligibleItc),
          totalReceivable,
          totalPayable,
          unmatchedBankCount: statementLines.filter((s) => s.reconcile_status === 'UNMATCHED').length,
          totalDocumentsCount: (attachRes.data || []).length,
        },
      },
    };
  } catch (err) {
    return { success: false, error: err?.message || 'Failed to load Finance & GST data.' };
  }
}

/**
 * Lightweight Incremental Delta Sync — fetches ONLY rows modified/created after `since`
 */
export async function getFinanceWorkspaceDelta({ requestedTenantId = null, since = null } = {}) {
  try {
    const actor = await requireFinanceActor({ requestedTenantId });
    const { db, tenantId } = actor;
    const serverSyncedAt = new Date().toISOString();

    if (!since || Number.isNaN(Date.parse(since))) {
      return { success: false, requiresFullSync: true, error: 'Missing sync cursor.' };
    }

    // Subtract 2 seconds buffer to safely absorb concurrent in-flight DB transactions
    const safeSince = new Date(Date.parse(since) - 2000).toISOString();

    const [fyRes, profRes, taxRes, cpRes, docsRes, payRes, banksRes, stmtRes, attachRes, auditRes] = await Promise.all([
      db.from('fin_financial_years').select('*').eq('tenant_id', tenantId).gte('updated_at', safeSince),
      db.from('fin_gstin_profiles').select('*').eq('tenant_id', tenantId).gte('updated_at', safeSince),
      db.from('fin_tax_codes').select('*').eq('tenant_id', tenantId).gte('updated_at', safeSince),
      db.from('fin_counterparties').select('*').eq('tenant_id', tenantId).gte('updated_at', safeSince),
      db.from('fin_documents').select('*').eq('tenant_id', tenantId).gte('updated_at', safeSince).limit(200),
      db.from('fin_payments').select('*').eq('tenant_id', tenantId).gte('updated_at', safeSince).limit(200),
      db.from('fin_bank_accounts').select('*').eq('tenant_id', tenantId).gte('updated_at', safeSince),
      db.from('fin_bank_statement_lines').select('*').eq('tenant_id', tenantId).or(`created_at.gte.${safeSince},reconciled_at.gte.${safeSince}`).limit(200),
      db.from('fin_attachments').select('*').eq('tenant_id', tenantId).gte('created_at', safeSince).limit(100),
      db.from('fin_audit_logs').select('*').eq('tenant_id', tenantId).gte('created_at', safeSince).limit(100),
    ]);

    const changedDocs = docsRes.data || [];
    let linesByDoc = {};
    if (changedDocs.length > 0) {
      const docIds = changedDocs.map((d) => d.id);
      const { data: lineRows } = await db
        .from('fin_document_lines')
        .select('*')
        .eq('tenant_id', tenantId)
        .in('document_id', docIds)
        .order('line_no', { ascending: true });
      for (const line of lineRows || []) {
        if (!linesByDoc[line.document_id]) linesByDoc[line.document_id] = [];
        linesByDoc[line.document_id].push(line);
      }
    }

    const enrichedChangedDocs = changedDocs.map((d) => ({
      ...d,
      lines: linesByDoc[d.id] || [],
    }));

    const delta = {
      financialYears: fyRes.data || [],
      gstinProfiles: profRes.data || [],
      taxCodes: taxRes.data || [],
      counterparties: cpRes.data || [],
      documents: enrichedChangedDocs,
      payments: payRes.data || [],
      bankAccounts: banksRes.data || [],
      bankStatements: stmtRes.data || [],
      attachments: attachRes.data || [],
      auditLogs: auditRes.data || [],
    };

    const changedCount = Object.values(delta).reduce((sum, arr) => sum + (arr?.length || 0), 0);
    const catalogItems = await loadFinanceCatalogItems(db, tenantId, enrichedChangedDocs);

    return {
      success: true,
      data: {
        tenantId,
        serverSyncedAt,
        changedCount,
        hasChanges: changedCount > 0,
        catalogItems,
        delta,
      },
    };
  } catch (err) {
    return { success: false, error: err?.message || 'Delta sync failed.' };
  }
}

// ============================================================================
// 2. GSTIN PROFILES, FINANCIAL YEARS & HSN/SAC TAX CODES
// ============================================================================
export async function saveGstinProfile(payload, { requestedTenantId = null } = {}) {
  try {
    const actor = await requireFinanceActor({ write: true, requestedTenantId });
    const gstCheck = validateGstin(payload.gstin || '');
    if (!gstCheck.valid) return { success: false, error: gstCheck.error };

    const legalName = cleanStr(payload.legal_name, 160);
    if (!legalName) return { success: false, error: 'Legal business name is required.' };

    const stateCode = gstCheck.stateCode || String(payload.state_code || '03').padStart(2, '0');
    const stateName = STATE_BY_CODE[stateCode] || cleanStr(payload.state_name, 80) || 'Punjab';

    const row = {
      tenant_id: actor.tenantId,
      profile_name: cleanStr(payload.profile_name, 120) || `${legalName} (${stateName})`,
      legal_name: legalName,
      trade_name: cleanStr(payload.trade_name, 160) || legalName,
      gstin: gstCheck.cleaned || null,
      pan: cleanStr(payload.pan, 20)?.toUpperCase() || gstCheck.pan || null,
      state_code: stateCode,
      state_name: stateName,
      registration_type: ['REGULAR', 'COMPOSITION', 'UNREGISTERED', 'SEZ'].includes(payload.registration_type)
        ? payload.registration_type
        : 'REGULAR',
      filing_frequency: ['MONTHLY', 'QUARTERLY_QRMP'].includes(payload.filing_frequency)
        ? payload.filing_frequency
        : 'MONTHLY',
      address_line: cleanStr(payload.address_line, 300),
      city: cleanStr(payload.city, 100),
      pincode: cleanStr(payload.pincode, 12),
      email: cleanStr(payload.email, 120),
      phone: cleanStr(payload.phone, 30),
      bank_name: cleanStr(payload.bank_name, 120),
      account_holder: cleanStr(payload.account_holder, 140),
      account_number: cleanStr(payload.account_number, 60),
      ifsc_code: cleanStr(payload.ifsc_code, 20)?.toUpperCase() || null,
      upi_id: cleanStr(payload.upi_id, 120),
      invoice_prefix: (cleanStr(payload.invoice_prefix, 20) || 'INV').toUpperCase(),
      credit_note_prefix: (cleanStr(payload.credit_note_prefix, 20) || 'CN').toUpperCase(),
      debit_note_prefix: (cleanStr(payload.debit_note_prefix, 20) || 'DN').toUpperCase(),
      terms_notes: cleanStr(payload.terms_notes, 500),
      is_default: Boolean(payload.is_default),
      updated_at: new Date().toISOString(),
    };

    if (row.is_default) {
      await actor.db
        .from('fin_gstin_profiles')
        .update({ is_default: false })
        .eq('tenant_id', actor.tenantId);
    }

    let saved;
    if (payload.id && UUID_RE.test(payload.id)) {
      const { data, error } = await actor.db
        .from('fin_gstin_profiles')
        .update(row)
        .eq('id', payload.id)
        .eq('tenant_id', actor.tenantId)
        .select()
        .single();
      if (error) throw error;
      saved = data;
    } else {
      const { data, error } = await actor.db
        .from('fin_gstin_profiles')
        .insert({ ...row, created_by: actor.user.id })
        .select()
        .single();
      if (error) throw error;
      saved = data;
    }

    await writeFinanceAudit(actor, {
      action: payload.id ? 'UPDATE_GSTIN_PROFILE' : 'CREATE_GSTIN_PROFILE',
      entityType: 'GSTIN_PROFILE',
      entityId: saved.id,
      summary: `${saved.legal_name} (${saved.gstin || 'Unregistered'})`,
      after: saved,
    });

    return { success: true, data: saved };
  } catch (err) {
    return { success: false, error: err?.message || 'Could not save GSTIN profile.' };
  }
}

export async function saveTaxCode(payload, { requestedTenantId = null } = {}) {
  try {
    const actor = await requireFinanceActor({ write: true, requestedTenantId });
    const code = cleanStr(payload.code, 20)?.toUpperCase();
    const description = cleanStr(payload.description, 220);
    if (!code || !description) return { success: false, error: 'HSN/SAC code and description are required.' };

    const gstRate = round2(Number(payload.gst_rate ?? 18));
    if (gstRate < 0 || gstRate > 40) return { success: false, error: 'GST rate must be between 0% and 40%.' };

    const row = {
      tenant_id: actor.tenantId,
      code_type: payload.code_type === 'HSN' ? 'HSN' : 'SAC',
      code,
      description,
      supply_type: payload.supply_type === 'GOODS' ? 'GOODS' : 'SERVICES',
      gst_rate: gstRate,
      cess_rate: Math.max(0, round2(Number(payload.cess_rate ?? 0))),
      is_exempt: Boolean(payload.is_exempt || gstRate === 0),
      is_rcm_applicable: Boolean(payload.is_rcm_applicable),
      is_active: true,
      updated_at: new Date().toISOString(),
    };

    const { data, error } = payload.id && UUID_RE.test(payload.id)
      ? await actor.db.from('fin_tax_codes').update(row).eq('id', payload.id).eq('tenant_id', actor.tenantId).select().single()
      : await actor.db.from('fin_tax_codes').insert(row).select().single();

    if (error) throw error;
    return { success: true, data };
  } catch (err) {
    return { success: false, error: err?.message || 'Could not save HSN/SAC tax code.' };
  }
}

// ============================================================================
// 3. CUSTOMER & VENDOR REGISTERS (+ READ-ONLY PARTY MASTER SYNC)
// ============================================================================
export async function saveCounterparty(payload, { requestedTenantId = null } = {}) {
  try {
    const actor = await requireFinanceActor({ write: true, requestedTenantId });
    const displayName = cleanStr(payload.display_name, 160);
    if (!displayName) return { success: false, error: 'Party / Customer / Vendor name is required.' };

    const gstCheck = validateGstin(payload.gstin || '');
    if (!gstCheck.valid) return { success: false, error: gstCheck.error };

    const stateCode = gstCheck.stateCode || (payload.state_code ? String(payload.state_code).padStart(2, '0') : null);
    const stateName = (stateCode && STATE_BY_CODE[stateCode]) || cleanStr(payload.state_name, 80);

    const row = {
      tenant_id: actor.tenantId,
      counterparty_type: ['CUSTOMER', 'VENDOR', 'BOTH'].includes(payload.counterparty_type)
        ? payload.counterparty_type
        : 'CUSTOMER',
      code: cleanStr(payload.code, 40),
      display_name: displayName,
      legal_name: cleanStr(payload.legal_name, 160) || displayName,
      gstin: gstCheck.cleaned || null,
      pan: cleanStr(payload.pan, 20)?.toUpperCase() || gstCheck.pan || null,
      state_code: stateCode,
      state_name: stateName,
      gst_treatment: [
        'REGISTERED_REGULAR', 'REGISTERED_COMPOSITION', 'UNREGISTERED', 'CONSUMER', 'OVERSEAS', 'SEZ',
      ].includes(payload.gst_treatment)
        ? payload.gst_treatment
        : gstCheck.cleaned ? 'REGISTERED_REGULAR' : 'UNREGISTERED',
      email: cleanStr(payload.email, 120),
      phone: cleanStr(payload.phone, 30),
      billing_address: cleanStr(payload.billing_address, 300),
      shipping_address: cleanStr(payload.shipping_address, 300),
      city: cleanStr(payload.city, 100),
      pincode: cleanStr(payload.pincode, 12),
      bank_name: cleanStr(payload.bank_name, 120),
      account_number: cleanStr(payload.account_number, 60),
      ifsc_code: cleanStr(payload.ifsc_code, 20)?.toUpperCase() || null,
      upi_id: cleanStr(payload.upi_id, 120),
      credit_days: Math.max(0, Math.min(365, parseInt(payload.credit_days || 0, 10) || 0)),
      opening_balance: round2(Number(payload.opening_balance || 0)),
      opening_balance_type: payload.opening_balance_type === 'CR' ? 'CR' : 'DR',
      notes: cleanStr(payload.notes, 400),
      is_active: true,
      updated_at: new Date().toISOString(),
    };

    let saved;
    if (payload.id && UUID_RE.test(payload.id)) {
      const { data, error } = await actor.db
        .from('fin_counterparties')
        .update(row)
        .eq('id', payload.id)
        .eq('tenant_id', actor.tenantId)
        .select()
        .single();
      if (error) throw error;
      saved = data;
    } else {
      const { data, error } = await actor.db
        .from('fin_counterparties')
        .insert({ ...row, created_by: actor.user.id })
        .select()
        .single();
      if (error) throw error;
      saved = data;
    }

    await writeFinanceAudit(actor, {
      action: payload.id ? 'UPDATE_COUNTERPARTY' : 'CREATE_COUNTERPARTY',
      entityType: 'COUNTERPARTY',
      entityId: saved.id,
      summary: `${saved.counterparty_type}: ${saved.display_name}`,
      after: saved,
    });

    return { success: true, data: saved };
  } catch (err) {
    return { success: false, error: err?.message || 'Could not save customer/vendor record.' };
  }
}

export async function importCounterpartiesFromPartyMaster({ requestedTenantId = null } = {}) {
  try {
    const actor = await requireFinanceActor({ write: true, requestedTenantId });
    const { db, tenantId } = actor;

    // Strictly READ-ONLY select on party_master & party_roles & party_addresses
    const { data: parties, error } = await db
      .from('party_master')
      .select('id, party_universal_code, firm_name, legal_name, gstin, pan, official_email, primary_mobile, party_status')
      .eq('tenant_id', tenantId)
      .not('party_status', 'in', '("Rejected","Closed","Blacklisted")')
      .limit(300);

    if (error) throw error;
    if (!parties || parties.length === 0) {
      return { success: true, imported: 0, message: 'No active parties found in Party Master for this workspace.' };
    }

    const partyIds = parties.map((p) => p.id);
    const [rolesRes, addrRes] = await Promise.all([
      db.from('party_roles').select('party_id, role_type').in('party_id', partyIds),
      db.from('party_addresses').select('party_id, address_line_1, city, state, pincode, address_type').in('party_id', partyIds),
    ]);

    const rolesByParty = {};
    for (const r of rolesRes.data || []) {
      if (!rolesByParty[r.party_id]) rolesByParty[r.party_id] = [];
      rolesByParty[r.party_id].push(r.role_type);
    }
    const addrByParty = {};
    for (const a of addrRes.data || []) {
      if (!addrByParty[a.party_id] || a.address_type === 'BILLING') addrByParty[a.party_id] = a;
    }

    let imported = 0;
    for (const p of parties) {
      const roles = rolesByParty[p.id] || [];
      const isVendor = roles.some((r) => ['VENDOR', 'JOB_WORKER', 'TRANSPORTER', 'CONTRACTOR', 'SERVICE_PROVIDER'].includes(r));
      const isCustomer = roles.some((r) => ['DISTRIBUTOR', 'DEALER', 'DIRECT_CUSTOMER', 'END_CUSTOMER_FARMER'].includes(r));
      const cType = isVendor && isCustomer ? 'BOTH' : isVendor ? 'VENDOR' : 'CUSTOMER';

      const gstCheck = validateGstin(p.gstin || '');
      const addr = addrByParty[p.id];
      const stateResolved = gstCheck.stateCode
        ? { code: gstCheck.stateCode, name: gstCheck.stateName }
        : resolveStateFromNameOrCode(addr?.state || '');

      const { error: upsertErr } = await db
        .from('fin_counterparties')
        .upsert(
          {
            tenant_id: tenantId,
            party_id: p.id,
            counterparty_type: cType,
            code: p.party_universal_code || null,
            display_name: p.firm_name,
            legal_name: p.legal_name || p.firm_name,
            gstin: gstCheck.valid && gstCheck.cleaned ? gstCheck.cleaned : null,
            pan: cleanStr(p.pan, 20)?.toUpperCase() || gstCheck.pan || null,
            state_code: stateResolved.code || null,
            state_name: stateResolved.name || null,
            gst_treatment: gstCheck.valid && gstCheck.cleaned ? 'REGISTERED_REGULAR' : 'UNREGISTERED',
            email: p.official_email || null,
            phone: p.primary_mobile || null,
            billing_address: addr?.address_line_1 || null,
            city: addr?.city || null,
            pincode: addr?.pincode || null,
            is_active: true,
            created_by: actor.user.id,
          },
          { onConflict: 'tenant_id,party_id', ignoreDuplicates: true }
        );
      if (!upsertErr) imported += 1;
    }

    await writeFinanceAudit(actor, {
      action: 'IMPORT_PARTY_MASTER',
      entityType: 'COUNTERPARTY',
      summary: `Synced ${imported} counterparties from Party Master`,
    });

    return { success: true, imported };
  } catch (err) {
    return { success: false, error: err?.message || 'Party Master import failed.' };
  }
}

// ============================================================================
// 4. SALES INVOICES, CREDIT/DEBIT NOTES, PURCHASE BILLS & EXPENSE VOUCHERS
// ============================================================================
export async function saveFinanceDocument(payload, { requestedTenantId = null } = {}) {
  try {
    const actor = await requireFinanceActor({ write: true, requestedTenantId });
    const { db, tenantId } = actor;

    const docType = String(payload.doc_type || 'SALES_INVOICE');
    const meta = DOC_TYPE_META[docType];
    if (!meta) return { success: false, error: 'Invalid document type.' };

    const docDate = /^\d{4}-\d{2}-\d{2}$/.test(String(payload.doc_date || ''))
      ? String(payload.doc_date)
      : getISTTodayISO();

    const { fyRows, profileRows } = await ensureTenantFinanceDefaults(db, tenantId, actor.user.id);
    const fyInfo = getISTFinancialYear(docDate);
    let fyRow = fyRows.find((f) => f.fy_code === fyInfo.fyCode) || fyRows[0];
    if (!fyRow) return { success: false, error: 'Financial year not configured.' };
    if (fyRow.status !== 'OPEN') {
      return { success: false, error: `Financial year ${fyRow.fy_code} is ${fyRow.status}. Cannot post new entries.` };
    }

    const profile = profileRows.find((p) => p.id === payload.gstin_profile_id) || profileRows.find((p) => p.is_default) || profileRows[0];
    if (!profile) return { success: false, error: 'Please save your Company GSTIN profile in Setup first.' };

    let counterparty = null;
    if (payload.counterparty_id && UUID_RE.test(payload.counterparty_id)) {
      const { data: cp } = await db
        .from('fin_counterparties')
        .select('*')
        .eq('id', payload.counterparty_id)
        .eq('tenant_id', tenantId)
        .maybeSingle();
      counterparty = cp || null;
    }

    if (meta.side === 'SALES' && !counterparty && !cleanStr(payload.counterparty_name_snapshot, 160)) {
      return { success: false, error: 'Please select a Customer (or enter customer name for B2C).' };
    }
    if (meta.side === 'PURCHASE' && !counterparty) {
      return { success: false, error: 'Please select a Vendor for Purchase Bill / Note.' };
    }

    const rawLines = Array.isArray(payload.lines) ? payload.lines.filter((l) => cleanStr(l.item_name, 200)) : [];
    if (rawLines.length === 0) {
      return { success: false, error: 'Please add at least one line item with a name and amount.' };
    }

    const posStateCode =
      String(payload.place_of_supply_state_code || counterparty?.state_code || profile.state_code || '03').padStart(2, '0');
    const posStateName = STATE_BY_CODE[posStateCode] || counterparty?.state_name || profile.state_name;

    const totals = calculateDocumentTotals({
      lines: rawLines,
      sellerStateCode: profile.state_code,
      placeOfSupplyStateCode: posStateCode,
      registrationType: profile.registration_type,
      counterpartyTreatment: counterparty?.gst_treatment || 'UNREGISTERED',
      taxRegimeOverride: payload.tax_regime || null,
      tdsAmount: payload.tds_amount || 0,
      autoRoundOff: Boolean(payload.auto_round_off),
    });

    if (totals.total_amount <= 0) {
      return { success: false, error: 'Total document amount must be greater than ₹0.' };
    }

    const gstCategory = determineGstCategory({
      counterpartyGstin: counterparty?.gstin || payload.counterparty_gstin_snapshot,
      counterpartyTreatment: counterparty?.gst_treatment || 'UNREGISTERED',
      taxRegime: totals.tax_regime,
      totalAmount: totals.total_amount,
      isReverseCharge: Boolean(payload.is_reverse_charge),
    });

    const desiredStatus = payload.status === 'DRAFT' ? 'DRAFT' : 'POSTED';
    const isPurchaseOrExpense = meta.side === 'PURCHASE' || meta.side === 'EXPENSE';

    // Determine prefix & atomic gap-free document number
    let docNumber = cleanStr(payload.doc_number, 60);
    const isEditingDraft = Boolean(payload.id && UUID_RE.test(payload.id));

    if (!docNumber || (desiredStatus === 'POSTED' && docNumber.startsWith('DRAFT-'))) {
      if (desiredStatus === 'DRAFT') {
        docNumber = `DRAFT-${meta.prefix}-${Date.now().toString().slice(-6)}`;
      } else {
        const prefix =
          docType === 'SALES_INVOICE'
            ? profile.invoice_prefix || 'INV'
            : docType === 'CREDIT_NOTE'
              ? profile.credit_note_prefix || 'CN'
              : docType === 'DEBIT_NOTE'
                ? profile.debit_note_prefix || 'DN'
                : meta.prefix;

        const { data: generatedNo, error: seqErr } = await db.rpc('fin_next_document_number', {
          p_tenant_id: tenantId,
          p_gstin_profile_id: profile.id,
          p_fy_id: fyRow.id,
          p_doc_type: docType,
          p_prefix: prefix,
          p_fy_short: fyInfo.fyShort,
        });
        if (seqErr) throw seqErr;
        docNumber = generatedNo;
      }
    }

    // Never auto-claim ineligible ITC: default to PENDING_REVIEW if purchase/expense has GST and user didn't pick
    const validItcValues = ['NOT_APPLICABLE', 'ELIGIBLE', 'INELIGIBLE', 'BLOCKED_SEC_17_5', 'PENDING_REVIEW'];
    let itcEligibility = validItcValues.includes(payload.itc_eligibility)
      ? payload.itc_eligibility
      : isPurchaseOrExpense
        ? (totals.total_tax > 0 ? 'PENDING_REVIEW' : 'NOT_APPLICABLE')
        : 'NOT_APPLICABLE';

    const gstr2bStatus = isPurchaseOrExpense && totals.total_tax > 0
      ? (['PENDING', 'MATCHED', 'MISMATCH', 'MISSING_IN_2B'].includes(payload.gstr2b_status) ? payload.gstr2b_status : 'PENDING')
      : 'NOT_APPLICABLE';

    const headerRow = {
      tenant_id: tenantId,
      gstin_profile_id: profile.id,
      fy_id: fyRow.id,
      counterparty_id: counterparty?.id || null,
      doc_type: docType,
      doc_number: docNumber,
      vendor_invoice_number: cleanStr(payload.vendor_invoice_number, 80),
      doc_date: docDate,
      due_date: /^\d{4}-\d{2}-\d{2}$/.test(String(payload.due_date || '')) ? payload.due_date : null,
      expense_category: cleanStr(payload.expense_category, 100),
      counterparty_name_snapshot: counterparty?.display_name || cleanStr(payload.counterparty_name_snapshot, 160) || 'Walk-in / B2C',
      counterparty_gstin_snapshot: counterparty?.gstin || normalizeGstin(payload.counterparty_gstin_snapshot) || null,
      place_of_supply_state_code: posStateCode,
      place_of_supply_state_name: posStateName,
      tax_regime: totals.tax_regime,
      gst_category: gstCategory,
      is_reverse_charge: Boolean(payload.is_reverse_charge),
      itc_eligibility: itcEligibility,
      gstr2b_status: gstr2bStatus,
      subtotal_amount: totals.subtotal_amount,
      discount_amount: totals.discount_amount,
      taxable_amount: totals.taxable_amount,
      cgst_amount: totals.cgst_amount,
      sgst_amount: totals.sgst_amount,
      igst_amount: totals.igst_amount,
      cess_amount: totals.cess_amount,
      round_off_amount: totals.round_off_amount,
      tds_amount: totals.tds_amount,
      total_amount: totals.total_amount,
      paid_amount: 0,
      balance_amount: totals.total_amount,
      status: desiredStatus,
      original_document_id: payload.original_document_id && UUID_RE.test(payload.original_document_id)
        ? payload.original_document_id
        : null,
      eway_bill_no: cleanStr(payload.eway_bill_no, 40),
      reason: cleanStr(payload.reason, 240),
      notes: cleanStr(payload.notes, 600),
      posted_by: desiredStatus === 'POSTED' ? actor.user.id : null,
      posted_at: desiredStatus === 'POSTED' ? new Date().toISOString() : null,
      updated_at: new Date().toISOString(),
    };

    let savedDoc;
    if (isEditingDraft) {
      const { data: existing } = await db
        .from('fin_documents')
        .select('id, status')
        .eq('id', payload.id)
        .eq('tenant_id', tenantId)
        .maybeSingle();
      if (!existing) return { success: false, error: 'Document not found.' };
      if (existing.status !== 'DRAFT') {
        return { success: false, error: 'Posted documents cannot be edited. Create a Credit/Debit Note or Reversal instead.' };
      }
      const { data: updated, error: updErr } = await db
        .from('fin_documents')
        .update(headerRow)
        .eq('id', payload.id)
        .eq('tenant_id', tenantId)
        .select()
        .single();
      if (updErr) throw updErr;
      savedDoc = updated;
      await db.from('fin_document_lines').delete().eq('document_id', savedDoc.id).eq('tenant_id', tenantId);
    } else {
      const { data: inserted, error: insErr } = await db
        .from('fin_documents')
        .insert({ ...headerRow, created_by: actor.user.id })
        .select()
        .single();
      if (insErr) {
        if (String(insErr.message || '').includes('uq_fin_documents_vendor_invoice')) {
          return { success: false, error: 'Duplicate Vendor Bill Number detected for this supplier in the same Financial Year.' };
        }
        throw insErr;
      }
      savedDoc = inserted;
    }

    const lineInserts = totals.lines.map((l) => ({
      ...l,
      tenant_id: tenantId,
      document_id: savedDoc.id,
    }));
    const { error: linesErr } = await db.from('fin_document_lines').insert(lineInserts);
    if (linesErr) throw linesErr;

    await writeFinanceAudit(actor, {
      action: desiredStatus === 'POSTED' ? `POST_${docType}` : `SAVE_DRAFT_${docType}`,
      entityType: 'DOCUMENT',
      entityId: savedDoc.id,
      summary: `${savedDoc.doc_number} (${savedDoc.counterparty_name_snapshot}) ₹${savedDoc.total_amount}`,
      after: savedDoc,
    });

    return { success: true, data: { ...savedDoc, lines: lineInserts } };
  } catch (err) {
    return { success: false, error: err?.message || 'Failed to save financial document.' };
  }
}

export async function updateDocumentGstReview({ documentId, itc_eligibility, gstr2b_status, eway_bill_no, notes }, { requestedTenantId = null } = {}) {
  try {
    const actor = await requireFinanceActor({ write: true, requestedTenantId });
    if (!UUID_RE.test(String(documentId || ''))) return { success: false, error: 'Valid document ID required.' };

    const patch = { updated_at: new Date().toISOString() };
    if (['NOT_APPLICABLE', 'ELIGIBLE', 'INELIGIBLE', 'BLOCKED_SEC_17_5', 'PENDING_REVIEW'].includes(itc_eligibility)) {
      patch.itc_eligibility = itc_eligibility;
    }
    if (['NOT_APPLICABLE', 'PENDING', 'MATCHED', 'MISMATCH', 'MISSING_IN_2B'].includes(gstr2b_status)) {
      patch.gstr2b_status = gstr2b_status;
    }
    if (eway_bill_no !== undefined) patch.eway_bill_no = cleanStr(eway_bill_no, 40);
    if (notes !== undefined) patch.notes = cleanStr(notes, 600);

    const { data, error } = await actor.db
      .from('fin_documents')
      .update(patch)
      .eq('id', documentId)
      .eq('tenant_id', actor.tenantId)
      .select()
      .single();
    if (error) throw error;

    await writeFinanceAudit(actor, {
      action: 'UPDATE_GST_REVIEW',
      entityType: 'DOCUMENT',
      entityId: data.id,
      summary: `${data.doc_number}: ITC=${data.itc_eligibility}, 2B=${data.gstr2b_status}`,
      after: patch,
    });

    return { success: true, data };
  } catch (err) {
    return { success: false, error: err?.message || 'Could not update GST/ITC review status.' };
  }
}

export async function cancelOrReverseDocument({ documentId, reason = '' }, { requestedTenantId = null } = {}) {
  try {
    const actor = await requireFinanceActor({ write: true, requestedTenantId });
    if (!UUID_RE.test(String(documentId || ''))) return { success: false, error: 'Valid document ID required.' };

    const { data: doc, error: fetchErr } = await actor.db
      .from('fin_documents')
      .select('*')
      .eq('id', documentId)
      .eq('tenant_id', actor.tenantId)
      .single();
    if (fetchErr || !doc) return { success: false, error: 'Document not found.' };

    if (Number(doc.paid_amount || 0) > 0) {
      return { success: false, error: 'Cannot cancel/reverse a document that already has payments allocated. Reverse the payment first or issue a Credit Note.' };
    }

    const nextStatus = doc.status === 'DRAFT' ? 'CANCELLED' : 'REVERSED';
    const { data: updated, error: updErr } = await actor.db
      .from('fin_documents')
      .update({
        status: nextStatus,
        balance_amount: 0,
        reason: cleanStr(reason, 240) || `${nextStatus} by ${actor.actorName}`,
        updated_at: new Date().toISOString(),
      })
      .eq('id', doc.id)
      .eq('tenant_id', actor.tenantId)
      .select()
      .single();
    if (updErr) throw updErr;

    await writeFinanceAudit(actor, {
      action: `${nextStatus}_DOCUMENT`,
      entityType: 'DOCUMENT',
      entityId: doc.id,
      summary: `${doc.doc_number} marked ${nextStatus}. Reason: ${reason || 'N/A'}`,
      before: { status: doc.status, balance_amount: doc.balance_amount },
      after: { status: nextStatus, balance_amount: 0 },
    });

    return { success: true, data: updated };
  } catch (err) {
    return { success: false, error: err?.message || 'Could not cancel/reverse document.' };
  }
}

// ============================================================================
// 5. PAYMENT MANAGEMENT (RECEIPTS, PAYOUTS & INVOICE SETTLEMENT)
// ============================================================================
export async function recordFinancePayment(payload, { requestedTenantId = null } = {}) {
  try {
    const actor = await requireFinanceActor({ write: true, requestedTenantId });
    const { db, tenantId } = actor;

    const direction = ['RECEIPT', 'PAYMENT', 'REFUND_OUT', 'REFUND_IN'].includes(payload.direction)
      ? payload.direction
      : 'RECEIPT';
    const amount = round2(Number(payload.amount || 0));
    const tds = Math.max(0, round2(Number(payload.tds_deducted || 0)));
    if (amount <= 0) return { success: false, error: 'Payment amount must be greater than ₹0.' };

    const paymentDate = /^\d{4}-\d{2}-\d{2}$/.test(String(payload.payment_date || ''))
      ? payload.payment_date
      : getISTTodayISO();

    const { fyRows, profileRows } = await ensureTenantFinanceDefaults(db, tenantId, actor.user.id);
    const fyInfo = getISTFinancialYear(paymentDate);
    const fyRow = fyRows.find((f) => f.fy_code === fyInfo.fyCode) || fyRows[0];
    const profile = profileRows.find((p) => p.is_default) || profileRows[0];

    const prefix = direction === 'RECEIPT' ? 'RCPT' : direction === 'PAYMENT' ? 'PAY' : 'RFND';
    const { data: paymentNumber, error: seqErr } = await db.rpc('fin_next_document_number', {
      p_tenant_id: tenantId,
      p_gstin_profile_id: profile.id,
      p_fy_id: fyRow.id,
      p_doc_type: `PAYMENT_${direction}`,
      p_prefix: prefix,
      p_fy_short: fyInfo.fyShort,
    });
    if (seqErr) throw seqErr;

    const totalSettlement = round2(amount + tds);
    let allocatedTotal = 0;
    const allocations = Array.isArray(payload.allocations)
      ? payload.allocations.filter((a) => UUID_RE.test(String(a.document_id || '')) && Number(a.allocated_amount) > 0)
      : [];

    for (const a of allocations) {
      allocatedTotal = round2(allocatedTotal + round2(Number(a.allocated_amount)));
    }
    if (allocatedTotal > totalSettlement + 0.01) {
      return { success: false, error: 'Allocated total cannot exceed Payment Amount + TDS.' };
    }

    const { data: payment, error: payErr } = await db
      .from('fin_payments')
      .insert({
        tenant_id: tenantId,
        gstin_profile_id: profile.id,
        fy_id: fyRow.id,
        counterparty_id: payload.counterparty_id && UUID_RE.test(payload.counterparty_id) ? payload.counterparty_id : null,
        bank_account_id: payload.bank_account_id && UUID_RE.test(payload.bank_account_id) ? payload.bank_account_id : null,
        direction,
        payment_number: paymentNumber,
        payment_date: paymentDate,
        payment_mode: ['BANK_TRANSFER', 'UPI', 'NEFT_RTGS', 'IMPS', 'CHEQUE', 'CASH', 'CARD', 'GATEWAY'].includes(payload.payment_mode)
          ? payload.payment_mode
          : 'BANK_TRANSFER',
        reference_utr: cleanStr(payload.reference_utr, 80),
        amount,
        tds_deducted: tds,
        allocated_amount: allocatedTotal,
        unallocated_amount: Math.max(0, round2(totalSettlement - allocatedTotal)),
        status: 'POSTED',
        notes: cleanStr(payload.notes, 400),
        created_by: actor.user.id,
      })
      .select()
      .single();

    if (payErr) {
      if (String(payErr.message || '').includes('uq_fin_payments_utr')) {
        return { success: false, error: 'This UTR / Payment Reference has already been recorded.' };
      }
      throw payErr;
    }

    // Apply allocations & update linked document balances
    for (const a of allocations) {
      const allocAmt = round2(Number(a.allocated_amount));
      const { data: targetDoc } = await db
        .from('fin_documents')
        .select('id, total_amount, paid_amount, balance_amount, status')
        .eq('id', a.document_id)
        .eq('tenant_id', tenantId)
        .maybeSingle();

      if (!targetDoc || ['DRAFT', 'CANCELLED', 'REVERSED'].includes(targetDoc.status)) continue;

      const applied = Math.min(allocAmt, round2(Number(targetDoc.balance_amount || 0)));
      if (applied <= 0) continue;

      await db.from('fin_payment_allocations').insert({
        tenant_id: tenantId,
        payment_id: payment.id,
        document_id: targetDoc.id,
        allocated_amount: applied,
      });

      const newPaid = round2(Number(targetDoc.paid_amount || 0) + applied);
      const newBal = Math.max(0, round2(Number(targetDoc.total_amount || 0) - newPaid));
      const newStatus = newBal <= 0.01 ? 'PAID' : 'PARTIALLY_PAID';

      await db
        .from('fin_documents')
        .update({
          paid_amount: newPaid,
          balance_amount: newBal,
          status: newStatus,
          updated_at: new Date().toISOString(),
        })
        .eq('id', targetDoc.id)
        .eq('tenant_id', tenantId);
    }

    await writeFinanceAudit(actor, {
      action: `RECORD_${direction}`,
      entityType: 'PAYMENT',
      entityId: payment.id,
      summary: `${payment.payment_number} ₹${payment.amount} (${payment.payment_mode})`,
      after: payment,
    });

    return { success: true, data: payment };
  } catch (err) {
    return { success: false, error: err?.message || 'Could not record payment.' };
  }
}

export async function reverseFinancePayment({ paymentId, reason = '' }, { requestedTenantId = null } = {}) {
  try {
    const actor = await requireFinanceActor({ write: true, requestedTenantId });
    const { db, tenantId } = actor;
    if (!UUID_RE.test(String(paymentId || ''))) return { success: false, error: 'Invalid payment ID.' };

    const { data: pay } = await db
      .from('fin_payments')
      .select('*')
      .eq('id', paymentId)
      .eq('tenant_id', tenantId)
      .maybeSingle();
    if (!pay) return { success: false, error: 'Payment not found.' };
    if (pay.status === 'REVERSED') return { success: false, error: 'Payment is already reversed.' };

    const { data: allocs } = await db
      .from('fin_payment_allocations')
      .select('id, document_id, allocated_amount')
      .eq('payment_id', paymentId)
      .eq('tenant_id', tenantId);

    for (const a of allocs || []) {
      const { data: doc } = await db
        .from('fin_documents')
        .select('id, total_amount, paid_amount')
        .eq('id', a.document_id)
        .eq('tenant_id', tenantId)
        .maybeSingle();
      if (!doc) continue;
      const newPaid = Math.max(0, round2(Number(doc.paid_amount || 0) - Number(a.allocated_amount || 0)));
      const newBal = round2(Number(doc.total_amount || 0) - newPaid);
      await db
        .from('fin_documents')
        .update({
          paid_amount: newPaid,
          balance_amount: newBal,
          status: newPaid > 0 ? 'PARTIALLY_PAID' : 'POSTED',
          updated_at: new Date().toISOString(),
        })
        .eq('id', doc.id)
        .eq('tenant_id', tenantId);
    }

    const { data: updated, error } = await db
      .from('fin_payments')
      .update({
        status: 'REVERSED',
        notes: [pay.notes, `Reversed: ${reason || actor.actorName}`].filter(Boolean).join(' | '),
        updated_at: new Date().toISOString(),
      })
      .eq('id', paymentId)
      .eq('tenant_id', tenantId)
      .select()
      .single();
    if (error) throw error;

    await writeFinanceAudit(actor, {
      action: 'REVERSE_PAYMENT',
      entityType: 'PAYMENT',
      entityId: paymentId,
      summary: `Reversed ${pay.payment_number} (₹${pay.amount})`,
    });

    return { success: true, data: updated };
  } catch (err) {
    return { success: false, error: err?.message || 'Could not reverse payment.' };
  }
}

// ============================================================================
// 6. BANK ACCOUNTS & BANK RECONCILIATION
// ============================================================================
export async function saveBankAccount(payload, { requestedTenantId = null } = {}) {
  try {
    const actor = await requireFinanceActor({ write: true, requestedTenantId });
    const accountName = cleanStr(payload.account_name, 140);
    const bankName = cleanStr(payload.bank_name, 120);
    if (!accountName || !bankName) return { success: false, error: 'Account name and Bank name are required.' };

    const row = {
      tenant_id: actor.tenantId,
      account_name: accountName,
      bank_name: bankName,
      account_number_masked: cleanStr(payload.account_number_masked, 40),
      ifsc_code: cleanStr(payload.ifsc_code, 20)?.toUpperCase() || null,
      upi_id: cleanStr(payload.upi_id, 120),
      opening_balance: round2(Number(payload.opening_balance || 0)),
      is_default: Boolean(payload.is_default),
      is_active: true,
      updated_at: new Date().toISOString(),
    };

    const { data, error } = payload.id && UUID_RE.test(payload.id)
      ? await actor.db.from('fin_bank_accounts').update(row).eq('id', payload.id).eq('tenant_id', actor.tenantId).select().single()
      : await actor.db.from('fin_bank_accounts').insert({ ...row, created_by: actor.user.id }).select().single();

    if (error) throw error;
    return { success: true, data };
  } catch (err) {
    return { success: false, error: err?.message || 'Could not save bank account.' };
  }
}

export async function importBankStatementLines({ bankAccountId, rows = [] }, { requestedTenantId = null } = {}) {
  try {
    const actor = await requireFinanceActor({ write: true, requestedTenantId });
    if (!UUID_RE.test(String(bankAccountId || ''))) return { success: false, error: 'Please select a Bank Account first.' };
    if (!Array.isArray(rows) || rows.length === 0) return { success: false, error: 'No valid statement rows found to import.' };

    const batchId = `STMT-${Date.now()}`;
    const cleanRows = [];
    for (const r of rows.slice(0, 500)) {
      const txnDate = /^\d{4}-\d{2}-\d{2}$/.test(String(r.txn_date || '')) ? r.txn_date : null;
      const debit = Math.max(0, round2(Number(r.debit || 0)));
      const credit = Math.max(0, round2(Number(r.credit || 0)));
      if (!txnDate || (debit === 0 && credit === 0) || (debit > 0 && credit > 0)) continue;
      cleanRows.push({
        tenant_id: actor.tenantId,
        bank_account_id: bankAccountId,
        import_batch_id: batchId,
        txn_date: txnDate,
        description: cleanStr(r.description, 260) || 'Bank Transaction',
        reference_no: cleanStr(r.reference_no, 80),
        debit,
        credit,
        running_balance: r.running_balance !== undefined && r.running_balance !== '' && Number.isFinite(Number(r.running_balance))
          ? round2(Number(r.running_balance))
          : null,
        reconcile_status: 'UNMATCHED',
      });
    }

    if (cleanRows.length === 0) {
      return { success: false, error: 'Could not parse valid rows. Ensure Date (YYYY-MM-DD) and either Debit or Credit amount.' };
    }

    const { data, error } = await actor.db.from('fin_bank_statement_lines').insert(cleanRows).select();
    if (error) throw error;

    await writeFinanceAudit(actor, {
      action: 'IMPORT_BANK_STATEMENT',
      entityType: 'BANK_STATEMENT',
      entityId: bankAccountId,
      summary: `Imported ${data.length} bank statement entries (${batchId})`,
    });

    return { success: true, imported: data.length, data };
  } catch (err) {
    return { success: false, error: err?.message || 'Bank statement import failed.' };
  }
}

export async function reconcileBankStatementLine({ lineId, status, matchedPaymentId = null, notes = '' }, { requestedTenantId = null } = {}) {
  try {
    const actor = await requireFinanceActor({ write: true, requestedTenantId });
    if (!UUID_RE.test(String(lineId || ''))) return { success: false, error: 'Invalid statement line ID.' };
    if (!['UNMATCHED', 'MATCHED', 'EXCLUDED'].includes(status)) return { success: false, error: 'Invalid reconciliation status.' };

    const patch = {
      reconcile_status: status,
      matched_payment_id: status === 'MATCHED' && UUID_RE.test(String(matchedPaymentId || '')) ? matchedPaymentId : null,
      reconcile_notes: cleanStr(notes, 300),
      reconciled_by: status === 'UNMATCHED' ? null : actor.user.id,
      reconciled_at: status === 'UNMATCHED' ? null : new Date().toISOString(),
    };

    const { data, error } = await actor.db
      .from('fin_bank_statement_lines')
      .update(patch)
      .eq('id', lineId)
      .eq('tenant_id', actor.tenantId)
      .select()
      .single();
    if (error) throw error;

    return { success: true, data };
  } catch (err) {
    return { success: false, error: err?.message || 'Reconciliation update failed.' };
  }
}

// ============================================================================
// 7. DOCUMENT MANAGEMENT VAULT (PRIVATE SUPABASE STORAGE)
// ============================================================================
export async function uploadFinanceAttachment(formData) {
  try {
    const requestedTenantId = formData.get('requestedTenantId') || null;
    const actor = await requireFinanceActor({ write: true, requestedTenantId });

    const file = formData.get('file');
    if (!file || typeof file.arrayBuffer !== 'function') {
      return { success: false, error: 'Please select a file to upload.' };
    }
    if (file.size > 10 * 1024 * 1024) {
      return { success: false, error: 'File size cannot exceed 10 MB.' };
    }
    if (file.type && !ALLOWED_UPLOAD_TYPES.has(file.type)) {
      return { success: false, error: 'Only PDF, PNG, JPG, WEBP, CSV, and Excel files are allowed.' };
    }

    const rawName = String(file.name || 'document.pdf').replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 120);
    const storagePath = `${actor.tenantId}/${getISTMonthKey()}/${Date.now()}_${rawName}`;
    const buffer = Buffer.from(await file.arrayBuffer());

    const { error: uploadErr } = await actor.db.storage
      .from(STORAGE_BUCKET)
      .upload(storagePath, buffer, {
        contentType: file.type || 'application/octet-stream',
        upsert: false,
      });
    if (uploadErr) throw uploadErr;

    const entityType = ['DOCUMENT', 'PAYMENT', 'BANK_STATEMENT', 'GST_CHALLAN', 'GENERAL'].includes(formData.get('entity_type'))
      ? formData.get('entity_type')
      : 'GENERAL';
    const rawEntityId = formData.get('entity_id');
    const entityId = rawEntityId && UUID_RE.test(String(rawEntityId)) ? String(rawEntityId) : null;
    const category = [
      'SALES_INVOICE', 'PURCHASE_BILL', 'EXPENSE_RECEIPT', 'CREDIT_DEBIT_NOTE',
      'EWAY_BILL', 'PAYMENT_PROOF', 'BANK_STATEMENT', 'GST_RETURN', 'GST_CHALLAN', 'OTHER',
    ].includes(formData.get('category'))
      ? formData.get('category')
      : 'OTHER';

    const { data: saved, error: dbErr } = await actor.db
      .from('fin_attachments')
      .insert({
        tenant_id: actor.tenantId,
        entity_type: entityType,
        entity_id: entityId,
        category,
        title: cleanStr(formData.get('title'), 160) || rawName,
        storage_bucket: STORAGE_BUCKET,
        storage_path: storagePath,
        file_name: rawName,
        mime_type: file.type || null,
        file_size_bytes: file.size || buffer.length,
        notes: cleanStr(formData.get('notes'), 300),
        uploaded_by: actor.user.id,
        uploaded_by_name: actor.actorName,
      })
      .select()
      .single();
    if (dbErr) throw dbErr;

    await writeFinanceAudit(actor, {
      action: 'UPLOAD_DOCUMENT',
      entityType: 'ATTACHMENT',
      entityId: saved.id,
      summary: `Uploaded ${saved.title} (${saved.category})`,
    });

    return { success: true, data: saved };
  } catch (err) {
    return { success: false, error: err?.message || 'Document upload failed.' };
  }
}

export async function getFinanceAttachmentSignedUrl({ attachmentId, requestedTenantId = null }) {
  try {
    const actor = await requireFinanceActor({ requestedTenantId });
    if (!UUID_RE.test(String(attachmentId || ''))) return { success: false, error: 'Invalid attachment ID.' };

    const { data: row } = await actor.db
      .from('fin_attachments')
      .select('*')
      .eq('id', attachmentId)
      .eq('tenant_id', actor.tenantId)
      .maybeSingle();
    if (!row) return { success: false, error: 'Document not found.' };

    const { data: signed, error } = await actor.db.storage
      .from(row.storage_bucket || STORAGE_BUCKET)
      .createSignedUrl(row.storage_path, 300);
    if (error || !signed?.signedUrl) throw error || new Error('Could not generate secure preview link.');

    return { success: true, url: signed.signedUrl, fileName: row.file_name, mimeType: row.mime_type };
  } catch (err) {
    return { success: false, error: err?.message || 'Failed to open document.' };
  }
}
