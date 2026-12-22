'use server';

import { createClient } from '@supabase/supabase-js';
import fs from 'fs/promises';
import path from 'path';
import { requireAuthenticatedOrTrustedJob, requireAdminUser } from '@/lib/serverAuthGuard';
import { expandCompanyAliases } from '@/utils/branchAccess';

const PRODUCT_ADMIN_MODULES = ['settings', 'config_master', 'product_master'];
const DEFAULT_SWAN_CONFIG_TENANT_ID = '00000000-0000-0000-0000-000000000001';

function deriveSaasProcessCodeFromProduct(product) {
  const idStr = String(product?.id || '').trim();
  if (idStr.startsWith('spc_saas_')) {
    return idStr.slice('spc_saas_'.length).trim().toUpperCase();
  }
  const base = String(product?.sku || product?.name || idStr)
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);
  if (!base) return null;
  return /^[A-Z]/.test(base) ? base : `PRD_${base}`;
}

async function syncSupujaProductToSaasCatalog(admin, product, { action = 'upsert' } = {}) {
  try {
    if (!admin || !product) return;
    const idStr = String(product.id || '');
    if (idStr.endsWith('_SETUP')) return;
    const processCode = deriveSaasProcessCodeFromProduct(product);
    if (!processCode) return;

    const { data: cfgRow } = await admin
      .from('tenant_entitlements')
      .select('config_json')
      .eq('tenant_id', DEFAULT_SWAN_CONFIG_TENANT_ID)
      .eq('module_key', 'SAAS_PRICING_CONFIG')
      .maybeSingle();

    const nextConfig = (cfgRow?.config_json && typeof cfgRow.config_json === 'object') ? { ...cfgRow.config_json } : {};
    const rates = { ...(nextConfig.rates || {}) };
    let customModules = Array.isArray(nextConfig.custom_modules) ? [...nextConfig.custom_modules] : [];

    if (action === 'delete') {
      customModules = customModules.filter((m) => m.source_product_id !== idStr && m.process_code !== processCode);
      delete rates[processCode];
    } else if (action === 'toggle') {
      customModules = customModules.map((m) =>
        (m.source_product_id === idStr || m.process_code === processCode)
          ? { ...m, is_active: product.is_active !== false }
          : m
      );
    } else {
      const rateNum = Number(product.price) >= 0 ? Number(product.price) : 0;
      rates[processCode] = rateNum;

      if (!idStr.startsWith('spc_saas_')) {
        const modEntry = {
          process_code: processCode,
          display_name: String(product.name || processCode).trim(),
          category: String(product.category || 'OPERATIONS').trim().toUpperCase(),
          description: String(product.description || `Synced from Product List (${product.uom || 'Units'})`).trim(),
          monthly_rate_per_user: rateNum,
          is_active: product.is_active !== false,
          source_product_id: idStr,
          updated_at: new Date().toISOString()
        };
        const existingIdx = customModules.findIndex((m) => m.source_product_id === idStr || m.process_code === processCode);
        if (existingIdx >= 0) {
          customModules[existingIdx] = { ...customModules[existingIdx], ...modEntry };
        } else {
          customModules.push(modEntry);
        }
      }
    }

    nextConfig.rates = rates;
    nextConfig.custom_modules = customModules;
    nextConfig.updated_at = new Date().toISOString();

    await admin.from('tenant_entitlements').upsert({
      tenant_id: DEFAULT_SWAN_CONFIG_TENANT_ID,
      module_key: 'SAAS_PRICING_CONFIG',
      is_enabled: true,
      config_json: nextConfig
    }, { onConflict: 'tenant_id,module_key' });
  } catch (saasSyncErr) {
    console.warn('Product List -> SaaS Catalog sync warning:', saasSyncErr?.message);
  }
}

const PRODUCTS_FILE_PATH = path.join(process.cwd(), 'src', 'config', 'tenant_products.json');

const getAdminClient = () => {
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
    return null;
  }
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY
  );
};

// Formats timestamp strictly in Indian Standard Time (IST, UTC+5:30)
function getISTTimestamp() {
  const now = new Date();
  const istOffsetMs = 5.5 * 60 * 60 * 1000;
  const istTime = new Date(now.getTime() + istOffsetMs);
  return istTime.toISOString().replace('Z', '+05:30');
}

async function ensureConfigFile(filePath, defaultData = {}) {
  try {
    const dir = path.dirname(filePath);
    await fs.mkdir(dir, { recursive: true });
    try {
      await fs.access(filePath);
    } catch {
      await fs.writeFile(filePath, JSON.stringify(defaultData, null, 2), 'utf-8');
    }
  } catch (err) {
    console.error(`Error ensuring product config file ${filePath}:`, err);
  }
}

async function readLocalProducts() {
  try {
    await ensureConfigFile(PRODUCTS_FILE_PATH, {});
    const content = await fs.readFile(PRODUCTS_FILE_PATH, 'utf-8');
    return JSON.parse(content || '{}');
  } catch {
    return {};
  }
}

async function writeLocalProducts(data) {
  try {
    await ensureConfigFile(PRODUCTS_FILE_PATH, {});
    await fs.writeFile(PRODUCTS_FILE_PATH, JSON.stringify(data, null, 2), 'utf-8');
  } catch (err) {
    console.error('Error writing local products file:', err);
  }
}

const BRANCHES_FILE_PATH = path.join(process.cwd(), 'src', 'config', 'tenant_branches.json');

const KNOWN_TENANT_META = {
  'New Swan Group': { tenantId: '00000000-0000-0000-0000-000000000001', tenantCode: 'TNT00002' },
  'SuPuja Creations': { tenantId: '0a37b8e8-1c28-4e19-8891-951fc3f8f8af', tenantCode: 'TNT00001' },
  'Testing New Swan Group': { tenantId: '922d3e72-6588-457f-a562-4f1bdbf10d98', tenantCode: 'TNT00003' }
};

function resolveTenantKey(companyOrTenantId) {
  const rawKey = String(companyOrTenantId || 'Default').trim();
  let key = rawKey;

  const SWAN_ALIASES = [
    '00000000-0000-0000-0000-000000000001',
    'new_swan_group',
    'new swan',
    'new swan group',
    'nsg',
    'nstl',
    'nstlp',
    'nsmlr',
    'swan agro',
    'tnt00002'
  ];

  const SUPUJA_ALIASES = [
    '0a37b8e8-1c28-4e19-8891-951fc3f8f8af',
    'e7d483b2-3fcb-4eb2-9d39-e932b7bb5ff4',
    'supuja_creations',
    'supuja creations',
    'supuja creation',
    'tnt00001'
  ];

  const TESTING_ALIASES = [
    '922d3e72-6588-457f-a562-4f1bdbf10d98',
    'testing_new_swan_group',
    'testing new swan group',
    'tnt00003'
  ];

  const lower = rawKey.toLowerCase();
  if (SWAN_ALIASES.includes(lower)) {
    key = 'New Swan Group';
  } else if (SUPUJA_ALIASES.includes(lower)) {
    key = 'SuPuja Creations';
  } else if (TESTING_ALIASES.includes(lower)) {
    key = 'Testing New Swan Group';
  }

  const meta = KNOWN_TENANT_META[key] || {};
  return {
    key,
    rawKey,
    tenantId: meta.tenantId || (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(rawKey) ? rawKey : null),
    tenantCode: meta.tenantCode || null
  };
}

async function loadTenantBranchesForProducts(admin, key, rawKey, tenantId, tenantCode) {
  const byKey = new Map();
  const addBranch = (b) => {
    if (!b) return;
    const k = b.id || b.branch_code || b.branch_name;
    if (k) byKey.set(k, b);
  };

  try {
    const raw = await fs.readFile(BRANCHES_FILE_PATH, 'utf-8');
    const localMap = JSON.parse(raw || '{}');
    const matched = localMap[key] || localMap[rawKey] || Object.entries(localMap).find(
      ([k]) => k.toLowerCase() === key.toLowerCase() || k.toLowerCase() === rawKey.toLowerCase()
    )?.[1];
    if (Array.isArray(matched)) matched.forEach(addBranch);
  } catch (_) {}

  if (admin) {
    try {
      const orParts = [];
      if (tenantCode) orParts.push(`tenant_code.eq.${tenantCode}`);
      if (key) orParts.push(`company.ilike.${key}`);
      if (rawKey && rawKey !== key) orParts.push(`company.ilike.${rawKey}`);
      if (tenantId) orParts.push(`tenant_id.eq.${tenantId}`);
      if (orParts.length > 0) {
        const { data } = await admin.from('tenant_branches').select('*').or(orParts.join(','));
        if (Array.isArray(data)) data.forEach(addBranch);
      }
    } catch (_) {}
  }

  return Array.from(byKey.values());
}

function getBranchTokens(branch) {
  if (!branch) return [];
  const rawTokens = [branch.id, branch.branch_code, branch.custom_code, branch.legacy_code, branch.branch_name]
    .map(v => String(v || '').trim())
    .filter(Boolean);
  const expanded = new Set();
  for (const tok of rawTokens) {
    expanded.add(tok.toLowerCase());
    for (const alias of expandCompanyAliases(tok)) {
      if (alias) expanded.add(String(alias).trim().toLowerCase());
    }
  }
  return Array.from(expanded);
}

function resolveBranchRecord(rawBranch, tenantBranches = [], explicitBranchId = null) {
  const cleanBranch = String(rawBranch || '').trim();
  const cleanId = String(explicitBranchId || '').trim();
  if ((!cleanBranch || cleanBranch.toLowerCase() === 'all branches' || cleanBranch.toLowerCase() === 'all') && (!cleanId || cleanId.toUpperCase() === 'ALL')) {
    return { branchId: 'ALL', branchName: 'All Branches' };
  }

  const probeTokens = new Set();
  for (const candidate of [cleanId, cleanBranch].filter(Boolean)) {
    probeTokens.add(candidate.toLowerCase());
    for (const alias of expandCompanyAliases(candidate)) {
      if (alias) probeTokens.add(String(alias).trim().toLowerCase());
    }
  }

  const matched = tenantBranches.find(b => getBranchTokens(b).some(t => probeTokens.has(t)));
  if (matched) {
    return {
      branchId: matched.id || matched.branch_code || cleanId || null,
      branchName: matched.branch_name || cleanBranch || 'All Branches'
    };
  }

  return {
    branchId: cleanId || null,
    branchName: cleanBranch || 'All Branches'
  };
}

function productMatchesBranchFilter(product, branchFilter, tenantBranches = []) {
  if (!branchFilter || branchFilter === 'ALL') return true;
  const pName = String(product?.branch_name || '').trim();
  const pId = String(product?.branch_id || '').trim();
  if (!pName || pName.toLowerCase() === 'all branches' || pId.toUpperCase() === 'ALL') {
    return true;
  }

  const targetTokens = new Set();
  targetTokens.add(String(branchFilter).trim().toLowerCase());
  for (const alias of expandCompanyAliases(branchFilter)) {
    if (alias) targetTokens.add(String(alias).trim().toLowerCase());
  }

  const matchedBranch = tenantBranches.find(b => getBranchTokens(b).some(t => targetTokens.has(t)));
  if (matchedBranch) {
    for (const t of getBranchTokens(matchedBranch)) targetTokens.add(t);
  }

  const productTokens = [pName, pId].filter(Boolean).map(v => v.toLowerCase());
  for (const pt of productTokens) {
    if (targetTokens.has(pt)) return true;
    for (const alias of expandCompanyAliases(pt)) {
      if (targetTokens.has(String(alias).trim().toLowerCase())) return true;
    }
  }
  return false;
}

/**
 * Get all products for a company/tenant, optionally filtered by branch
 */
export async function getTenantProducts(companyOrTenantId = 'Default', branchFilter = 'ALL') {
  await requireAuthenticatedOrTrustedJob();
  try {
    const { key, rawKey, tenantId, tenantCode } = resolveTenantKey(companyOrTenantId);
    const admin = getAdminClient();
    const tenantBranches = (branchFilter && branchFilter !== 'ALL')
      ? await loadTenantBranchesForProducts(admin, key, rawKey, tenantId, tenantCode)
      : [];

    let dbProducts = [];
    try {
      if (admin) {
        let query = admin
          .from('tenant_products')
          .select('*')
          .order('created_at', { ascending: false });

        if (rawKey && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(rawKey)) {
          query = query.or(`company.ilike.${key},tenant_id.eq.${rawKey}`);
        } else {
          query = query.ilike('company', key);
        }

        const { data, error } = await query;
        if (!error && Array.isArray(data)) {
          dbProducts = data;
        }
      }
    } catch (_dbErr) {
      // Supabase table tenant_products may not exist yet, fallback to JSON
    }

    const localMap = await readLocalProducts();
    let localProducts = Array.isArray(localMap[key]) ? localMap[key] : null;
    if (!localProducts) {
      const matchKey = Object.keys(localMap).find(
        k => k.toLowerCase() === key.toLowerCase() || k.toLowerCase() === rawKey.toLowerCase()
      );
      if (matchKey) {
        localProducts = localMap[matchKey];
      }
    }
    localProducts = localProducts || [];

    // Merge Local & DB products: DB records ALWAYS take priority over stale local JSON fallback
    const mergedMap = new Map();
    const getDedupeKey = (p) => {
      const c = p.company || key;
      if (p.sku && String(p.sku).trim()) return `${c}_SKU_${String(p.sku).trim().toUpperCase()}`;
      if (p.name && String(p.name).trim()) return `${c}_NAME_${String(p.name).trim().toLowerCase()}_${p.branch_name || 'All'}`;
      return p.id;
    };

    localProducts.forEach(p => mergedMap.set(getDedupeKey(p), p));
    dbProducts.forEach(p => {
      const k = getDedupeKey(p);
      const existing = mergedMap.get(k);
      if (existing) {
        mergedMap.set(k, {
          ...existing,
          ...p,
          sub_category: p.sub_category || existing.sub_category || '',
          coverage_type: p.coverage_type || existing.coverage_type || '',
          coverage_period: p.coverage_period !== undefined && p.coverage_period !== null ? p.coverage_period : existing.coverage_period,
          coverage_period_unit: p.coverage_period_unit || existing.coverage_period_unit || 'Months',
          coverage_terms: p.coverage_terms || existing.coverage_terms || ''
        });
      } else {
        mergedMap.set(k, p);
      }
    });

    let finalProducts = Array.from(mergedMap.values());
    if (branchFilter && branchFilter !== 'ALL') {
      finalProducts = finalProducts.filter(p => productMatchesBranchFilter(p, branchFilter, tenantBranches));
    }

    // If completely empty for New Swan Group, seed default products for ease of initial use
    if (finalProducts.length === 0 && (key === 'New Swan Group' || key === 'Swan Agro')) {
      const defaultProducts = [
        {
          id: `prod_seed_1`,
          company: key,
          branch_name: 'All Branches',
          name: 'Rotavator – Super Series',
          sku: 'SWAN-ROT-SUP-01',
          category: 'Implement',
          uom: 'Units',
          price: 115000,
          tax_rate: 12,
          hsn_code: '8432',
          stock_quantity: 45,
          min_order_qty: 1,
          description: 'Heavy duty super series rotavator with multi speed gearbox for soil pulverization.',
          is_active: true,
          created_at: getISTTimestamp(),
          updated_at: getISTTimestamp()
        },
        {
          id: `prod_seed_2`,
          company: key,
          branch_name: 'All Branches',
          name: 'Laser Land Leveller',
          sku: 'SWAN-LVL-LSR-02',
          category: 'Land Leveller',
          uom: 'Units',
          price: 325000,
          tax_rate: 12,
          hsn_code: '8432',
          stock_quantity: 18,
          min_order_qty: 1,
          description: 'Precision dual slope transmitter receiver laser levelling unit.',
          is_active: true,
          created_at: getISTTimestamp(),
          updated_at: getISTTimestamp()
        },
        {
          id: `prod_seed_3`,
          company: key,
          branch_name: 'All Branches',
          name: 'Super Seeder',
          sku: 'SWAN-SDR-SUP-03',
          category: 'Seeder',
          uom: 'Units',
          price: 245000,
          tax_rate: 12,
          hsn_code: '8432',
          stock_quantity: 22,
          min_order_qty: 1,
          description: 'Next generation super seeder for direct paddy stubble wheat sowing.',
          is_active: true,
          created_at: getISTTimestamp(),
          updated_at: getISTTimestamp()
        },
        {
          id: `prod_seed_4`,
          company: key,
          branch_name: 'All Branches',
          name: 'Genuine Swan Blades & Gearbox Spares',
          sku: 'SWAN-SPR-BLD-04',
          category: 'Spare Part',
          uom: 'Pcs',
          price: 850,
          tax_rate: 18,
          hsn_code: '843290',
          stock_quantity: 500,
          min_order_qty: 10,
          description: 'High tensile Boron steel genuine heat-treated replacement blades.',
          is_active: true,
          created_at: getISTTimestamp(),
          updated_at: getISTTimestamp()
        }
      ];

      localMap[key] = defaultProducts;
      await writeLocalProducts(localMap);
      finalProducts = defaultProducts;
    }

    return {
      success: true,
      products: finalProducts
    };
  } catch (err) {
    console.error('getTenantProducts error:', err);
    return { success: false, error: err.message, products: [] };
  }
}

/**
 * Save or update a product for a tenant & branch
 */
export async function saveTenantProduct({
  id = null,
  company = 'Default',
  tenantId = null,
  branchId = null,
  branchName = 'All Branches',
  name,
  sku = '',
  category = 'General',
  subCategory = '',
  sub_category = '',
  coverageType = 'Warranty',
  coverage_type = '',
  coveragePeriod = null,
  coverage_period = null,
  coveragePeriodUnit = 'Months',
  coverage_period_unit = '',
  coverageDuration = '',
  coverage_duration = '',
  coverageTerms = 'Manufacturing Defects Only',
  coverage_terms = '',
  uom = 'Pcs',
  price = 0,
  taxRate = 18,
  hsnCode = '',
  stockQuantity = 0,
  minOrderQty = 1,
  description = '',
  isActive = true
}) {
  await requireAdminUser({ allowModuleKeys: PRODUCT_ADMIN_MODULES });
  try {
    if (!name || !name.trim()) {
      return { success: false, error: 'Product Name is required.' };
    }

    const { key, rawKey, tenantId: resolvedTenantId, tenantCode } = resolveTenantKey(company);
    const admin = getAdminClient();
    const tenantBranches = await loadTenantBranchesForProducts(admin, key, rawKey, tenantId || resolvedTenantId, tenantCode);
    const resolvedBranch = resolveBranchRecord(branchName, tenantBranches, branchId);
    const cleanName = name.trim();
    const cleanSku = (sku || `PRD-${cleanName.replace(/[^a-zA-Z0-9]/g, '').slice(0, 4).toUpperCase()}-${Date.now().toString().slice(-4)}`).trim().toUpperCase();
    const prodId = id || `prod_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const istTime = getISTTimestamp();
    const cleanSubCategory = (subCategory || sub_category || '').trim();
    const cleanCoverageType = (coverage_type || coverageType || 'None').trim();
    const rawCoveragePeriod = coverage_period !== undefined && coverage_period !== null && coverage_period !== ''
      ? coverage_period
      : (coveragePeriod !== undefined && coveragePeriod !== null && coveragePeriod !== '' ? coveragePeriod : null);
    const cleanCoveragePeriod = rawCoveragePeriod !== null && rawCoveragePeriod !== '' && !isNaN(Number(rawCoveragePeriod))
      ? Number(rawCoveragePeriod)
      : null;
    const cleanCoveragePeriodUnit = (coverage_duration || coverageDuration || coverage_period_unit || coveragePeriodUnit || 'Months').trim();
    const cleanCoverageTerms = (coverage_terms !== undefined && coverage_terms !== null && coverage_terms !== ''
      ? coverage_terms
      : (coverageTerms || '')).trim();

    const productRecord = {
      id: prodId,
      company: key,
      tenant_id: tenantId || resolvedTenantId || null,
      branch_id: resolvedBranch.branchId,
      branch_name: resolvedBranch.branchName,
      name: cleanName,
      sku: cleanSku,
      category: (category || 'General').trim(),
      sub_category: cleanSubCategory,
      coverage_type: cleanCoverageType,
      coverage_period: cleanCoveragePeriod,
      coverage_period_unit: cleanCoveragePeriodUnit,
      coverage_terms: cleanCoverageTerms,
      uom: (uom || 'Pcs').trim(),
      price: Number(price) >= 0 ? Number(price) : 0,
      tax_rate: Number(taxRate) >= 0 ? Number(taxRate) : 18,
      hsn_code: (hsnCode || '').trim().toUpperCase(),
      stock_quantity: Number(stockQuantity) >= 0 ? Number(stockQuantity) : 0,
      min_order_qty: Number(minOrderQty) >= 1 ? Number(minOrderQty) : 1,
      description: (description || '').trim(),
      is_active: isActive !== false,
      updated_at: istTime,
      created_at: id ? undefined : istTime
    };

    // 1. Try upserting to Supabase
    try {
      const admin = getAdminClient();
      if (admin) {
        const { error: upsertErr } = await admin.from('tenant_products').upsert(productRecord, { onConflict: 'id' });
        // Fallback if columns do not exist yet in DB schema cache
        if (upsertErr) {
          const {
            sub_category: _sc,
            coverage_type: _ct,
            coverage_period: _cp,
            coverage_period_unit: _cpu,
            coverage_terms: _cm,
            ...dbSafeRecord
          } = productRecord;
          await admin.from('tenant_products').upsert(dbSafeRecord, { onConflict: 'id' });
        }

        // Non-blocking 2-way sync: ANY SuPuja Creations Product (Add or Edit) -> SaaS Master Pricing Catalog
        if (key === 'SuPuja Creations') {
          await syncSupujaProductToSaasCatalog(admin, productRecord, { action: 'upsert' });
        }
      }
    } catch (_dbErr) {
      // Table may not exist yet, fallback to JSON storage
    }

    // 2. Update local JSON storage
    const localMap = await readLocalProducts();
    if (!Array.isArray(localMap[key])) {
      localMap[key] = [];
    }

    const existingIdx = localMap[key].findIndex(p => p.id === prodId || (p.sku && p.sku === cleanSku));
    if (existingIdx >= 0) {
      localMap[key][existingIdx] = {
        ...localMap[key][existingIdx],
        ...productRecord,
        created_at: localMap[key][existingIdx].created_at || istTime
      };
    } else {
      localMap[key].unshift(productRecord);
    }

    await writeLocalProducts(localMap);

    // Audit log
    try {
      const { logAuditAction } = await import('@/app/actions/audit');
      await logAuditAction(
        id ? 'Update Product' : 'Add Product',
        `Product "${cleanName}" (${cleanSku}) saved for ${key} [Branch: ${branchName}]`
      );
    } catch (_) {}

    return {
      success: true,
      message: `Product "${cleanName}" successfully saved!`,
      product: productRecord
    };
  } catch (err) {
    console.error('saveTenantProduct error:', err);
    return { success: false, error: err.message };
  }
}

/**
 * Toggle product active status
 */
export async function toggleTenantProductStatus(productId, company = 'Default', isActive = true) {
  await requireAdminUser({ allowModuleKeys: PRODUCT_ADMIN_MODULES });
  try {
    if (!productId) return { success: false, error: 'Product ID is required.' };
    const { key } = resolveTenantKey(company);
    const istTime = getISTTimestamp();

    // 1. Try DB update
    try {
      const admin = getAdminClient();
      if (admin) {
        const { data: toggledRow } = await admin
          .from('tenant_products')
          .update({ is_active: isActive, updated_at: istTime })
          .eq('id', productId)
          .select('id, sku, name, company, price, category, description, uom, is_active')
          .maybeSingle();
        if (key === 'SuPuja Creations' && toggledRow) {
          await syncSupujaProductToSaasCatalog(admin, toggledRow, { action: 'toggle' });
        }
      }
    } catch (_) {}

    // 2. Update local JSON
    const localMap = await readLocalProducts();
    if (Array.isArray(localMap[key])) {
      const target = localMap[key].find(p => p.id === productId);
      if (target) {
        target.is_active = isActive;
        target.updated_at = istTime;
        await writeLocalProducts(localMap);
      }
    }

    return { success: true };
  } catch (err) {
    console.error('toggleTenantProductStatus error:', err);
    return { success: false, error: err.message };
  }
}

/**
 * Delete a product
 */
export async function deleteTenantProduct(productId, company = 'Default') {
  await requireAdminUser({ allowModuleKeys: PRODUCT_ADMIN_MODULES });
  try {
    if (!productId) return { success: false, error: 'Product ID is required.' };
    const { key } = resolveTenantKey(company);

    // 1. Try Supabase delete
    try {
      const admin = getAdminClient();
      if (admin) {
        const { data: oldRow } = await admin
          .from('tenant_products')
          .select('id, sku, name, company')
          .eq('id', productId)
          .maybeSingle();
        await admin.from('tenant_products').delete().eq('id', productId);
        if (key === 'SuPuja Creations' && oldRow) {
          await syncSupujaProductToSaasCatalog(admin, oldRow, { action: 'delete' });
        }
      }
    } catch (_) {}

    // 2. Remove from local JSON
    const localMap = await readLocalProducts();
    if (Array.isArray(localMap[key])) {
      localMap[key] = localMap[key].filter(p => p.id !== productId);
      await writeLocalProducts(localMap);
    }

    try {
      const { logAuditAction } = await import('@/app/actions/audit');
      await logAuditAction('Delete Product', `Product ${productId} removed from ${key}`);
    } catch (_) {}

    return {
      success: true,
      message: 'Product successfully removed.'
    };
  } catch (err) {
    console.error('deleteTenantProduct error:', err);
    return { success: false, error: err.message };
  }
}

/**
 * Bulk delete multiple products
 */
export async function deleteTenantProductsBulk(productIds = [], company = 'Default') {
  await requireAdminUser({ allowModuleKeys: PRODUCT_ADMIN_MODULES });
  try {
    if (!Array.isArray(productIds) || productIds.length === 0) {
      return { success: false, error: 'No product IDs provided.' };
    }
    const { key } = resolveTenantKey(company);

    // 1. Supabase bulk delete
    try {
      const admin = getAdminClient();
      if (admin) {
        await admin.from('tenant_products').delete().in('id', productIds);
      }
    } catch (_) {}

    // 2. Remove from local JSON
    const localMap = await readLocalProducts();
    if (Array.isArray(localMap[key])) {
      localMap[key] = localMap[key].filter(p => !productIds.includes(p.id));
      await writeLocalProducts(localMap);
    }

    try {
      const { logAuditAction } = await import('@/app/actions/audit');
      await logAuditAction('Delete Products Bulk', `${productIds.length} products removed from ${key}`);
    } catch (_) {}

    return {
      success: true,
      count: productIds.length,
      message: `Successfully deleted ${productIds.length} products.`
    };
  } catch (err) {
    console.error('deleteTenantProductsBulk error:', err);
    return { success: false, error: err.message };
  }
}

/**
 * Bulk import products for a tenant
 */
export async function importTenantProducts(productsList = [], company = 'Default', targetBranch = 'All Branches') {
  await requireAdminUser({ allowModuleKeys: PRODUCT_ADMIN_MODULES });
  try {
    if (!Array.isArray(productsList) || productsList.length === 0) {
      return { success: false, error: 'No products provided for import.' };
    }

    const { key, rawKey, tenantId: resolvedTenantId, tenantCode } = resolveTenantKey(company);
    const admin = getAdminClient();
    const tenantBranches = await loadTenantBranchesForProducts(admin, key, rawKey, resolvedTenantId, tenantCode);
    const istTime = getISTTimestamp();

    // 1. Pre-lookup existing products for this company to prevent duplicate entries
    const existingBySku = new Map();
    const existingByName = new Map();

    const localMap = await readLocalProducts();
    const localList = Array.isArray(localMap[key]) ? localMap[key] : [];
    localList.forEach(p => {
      if (p.sku && String(p.sku).trim()) existingBySku.set(String(p.sku).trim().toUpperCase(), p);
      if (p.name && String(p.name).trim()) existingByName.set(String(p.name).trim().toLowerCase(), p);
    });

    try {
      if (admin) {
        const { data: dbRows } = await admin.from('tenant_products').select('id, name, sku, company').ilike('company', key);
        if (Array.isArray(dbRows)) {
          dbRows.forEach(p => {
            if (p.sku && String(p.sku).trim()) existingBySku.set(String(p.sku).trim().toUpperCase(), p);
            if (p.name && String(p.name).trim()) existingByName.set(String(p.name).trim().toLowerCase(), p);
          });
        }
      }
    } catch (_) {}

    const prepared = productsList
      .filter(p => p && (p.name || p.product_name))
      .map((p, idx) => {
        const cleanName = (p.name || p.product_name).trim();
        const rawSku = (p.sku || p.code || '').trim().toUpperCase();
        const existing = (rawSku && existingBySku.get(rawSku)) || existingByName.get(cleanName.toLowerCase());

        const matchedId = p.id || existing?.id || `prod_${Date.now()}_${idx}_${Math.random().toString(36).substring(2, 6)}`;
        const cleanSku = rawSku || existing?.sku || `PRD-${cleanName.replace(/[^a-zA-Z0-9]/g, '').slice(0, 4).toUpperCase()}-${(Date.now() + idx).toString().slice(-4)}`;
        const resolvedBranch = resolveBranchRecord(
          p.branch_name || targetBranch || existing?.branch_name || 'All Branches',
          tenantBranches,
          p.branch_id || existing?.branch_id || null
        );

        const rawCoveragePeriod = p.coverage_period !== undefined && p.coverage_period !== null && p.coverage_period !== ''
          ? p.coverage_period
          : (p.coveragePeriod !== undefined && p.coveragePeriod !== null && p.coveragePeriod !== ''
            ? p.coveragePeriod
            : (existing?.coverage_period ?? null));
        const cleanCoveragePeriod = rawCoveragePeriod !== null && rawCoveragePeriod !== '' && !isNaN(Number(rawCoveragePeriod))
          ? Number(rawCoveragePeriod)
          : null;

        return {
          id: matchedId,
          company: key,
          tenant_id: p.tenant_id || resolvedTenantId || existing?.tenant_id || null,
          branch_id: resolvedBranch.branchId,
          branch_name: resolvedBranch.branchName,
          name: cleanName,
          sku: cleanSku,
          category: (p.category || existing?.category || 'General').trim(),
          sub_category: (p.sub_category || p.subCategory || existing?.sub_category || '').trim(),
          coverage_type: (p.coverage_type || p.coverageType || existing?.coverage_type || 'Warranty').trim(),
          coverage_period: cleanCoveragePeriod,
          coverage_period_unit: (p.coverage_duration || p.coverageDuration || p.coverage_period_unit || p.coveragePeriodUnit || existing?.coverage_period_unit || 'Months').trim(),
          coverage_terms: (p.coverage_terms || p.coverageTerms || existing?.coverage_terms || 'Manufacturing Defects Only').trim(),
          uom: (p.uom || existing?.uom || 'Pcs').trim(),
          price: Number(p.price) >= 0 ? Number(p.price) : 0,
          tax_rate: Number(p.tax_rate) >= 0 ? Number(p.tax_rate) : (existing?.tax_rate ?? 18),
          hsn_code: (p.hsn_code || p.hsn || existing?.hsn_code || '').trim().toUpperCase(),
          stock_quantity: Number(p.stock_quantity || p.stock) >= 0 ? Number(p.stock_quantity || p.stock) : (existing?.stock_quantity ?? 0),
          min_order_qty: Number(p.min_order_qty || p.moq) >= 1 ? Number(p.min_order_qty || p.moq) : 1,
          description: (p.description || existing?.description || '').trim(),
          is_active: p.is_active !== false,
          created_at: existing?.created_at || istTime,
          updated_at: istTime
        };
      });

    if (prepared.length === 0) {
      return { success: false, error: 'No valid products could be parsed.' };
    }

    // 2. Try DB bulk upsert
    try {
      const admin = getAdminClient();
      if (admin) {
        const { error: bulkErr } = await admin.from('tenant_products').upsert(prepared, { onConflict: 'id' });
        // Fallback if some columns do not exist yet in DB schema cache
        if (bulkErr) {
          const dbSafe = prepared.map(({ sub_category: _sc, coverage_type: _ct, coverage_period: _cp, coverage_period_unit: _cpu, coverage_terms: _cm, ...rest }) => rest);
          await admin.from('tenant_products').upsert(dbSafe, { onConflict: 'id' });
        }
      }
    } catch (_) {}

    // 3. Update local JSON
    if (!Array.isArray(localMap[key])) {
      localMap[key] = [];
    }

    // Merge by SKU / ID
    const existingMap = new Map();
    localMap[key].forEach(p => existingMap.set(p.sku || p.id, p));
    prepared.forEach(p => existingMap.set(p.sku || p.id, p));

    localMap[key] = Array.from(existingMap.values());
    await writeLocalProducts(localMap);

    return {
      success: true,
      count: prepared.length,
      message: `Successfully imported ${prepared.length} products.`
    };
  } catch (err) {
    console.error('importTenantProducts error:', err);
    return { success: false, error: err.message };
  }
}
