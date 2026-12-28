'use client';

/**
 * SPC Workspace — Billing & GST Book LocalDB (IndexedDB) + Incremental Delta Sync Engine
 * Dedicated isolated DB (`supuja_finance_gst_localdb_v1`), tenant-scoped, 0ms instant hydration.
 */

import { DOC_TYPE_META, round2 } from '@/lib/financeGst';
import { decryptLocalRecord, encryptLocalRecord } from './localDbCrypto.js';

const DB_NAME = 'supuja_finance_gst_localdb_v1';
const DB_VERSION = 1;
const STORE_SNAPSHOTS = 'workspace_snapshots';
const META_LS_PREFIX = 'spc_finance_gst_meta_v1_';
const FINANCE_KEEP_KEYS = ['scopeKey', 'tenantId', 'serverSyncedAt', 'savedAt'];

let cachedDb = null;
let openPromise = null;

function openFinanceLocalDb() {
  if (typeof window === 'undefined' || !('indexedDB' in window)) {
    return Promise.resolve(null);
  }
  if (cachedDb) return Promise.resolve(cachedDb);
  if (openPromise) return openPromise;

  openPromise = new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = (event) => {
        const db = event.target.result;
        if (!db.objectStoreNames.contains(STORE_SNAPSHOTS)) {
          db.createObjectStore(STORE_SNAPSHOTS, { keyPath: 'scopeKey' });
        }
      };
      req.onsuccess = (event) => {
        cachedDb = event.target.result;
        cachedDb.onversionchange = () => {
          if (cachedDb) {
            cachedDb.close();
            cachedDb = null;
            openPromise = null;
          }
        };
        resolve(cachedDb);
      };
      req.onerror = () => {
        openPromise = null;
        resolve(null);
      };
      req.onblocked = () => {
        openPromise = null;
        resolve(null);
      };
    } catch {
      openPromise = null;
      resolve(null);
    }
  });

  return openPromise;
}

export function buildFinanceScopeKey(tenantId = 'default') {
  return `finance_gst::${String(tenantId || 'default').trim().toLowerCase()}`;
}

export async function readFinanceLocalSnapshot(tenantId = 'default') {
  const scopeKey = buildFinanceScopeKey(tenantId);
  const db = await openFinanceLocalDb();
  if (!db) return null;

  const raw = await new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_SNAPSHOTS, 'readonly');
      const req = tx.objectStore(STORE_SNAPSHOTS).get(scopeKey);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  if (!raw) return null;
  return (await decryptLocalRecord(raw, DB_NAME)) || null;
}

export async function saveFinanceLocalSnapshot(tenantId = 'default', workspaceData = {}, serverSyncedAt = null) {
  if (typeof window === 'undefined' || !workspaceData) return;
  const scopeKey = buildFinanceScopeKey(tenantId);
  const syncedCursor = serverSyncedAt || workspaceData.serverSyncedAt || new Date().toISOString();

  const record = {
    scopeKey,
    tenantId: workspaceData.tenantId || tenantId,
    serverSyncedAt: syncedCursor,
    savedAt: new Date().toISOString(),
    data: {
      ...workspaceData,
      serverSyncedAt: syncedCursor,
    },
  };

  const encrypted = await encryptLocalRecord(record, FINANCE_KEEP_KEYS, DB_NAME);
  if (!encrypted) return false;

  try {
    localStorage.setItem(
      `${META_LS_PREFIX}${scopeKey}`,
      JSON.stringify({ serverSyncedAt: syncedCursor, savedAt: record.savedAt })
    );
  } catch {}

  const db = await openFinanceLocalDb();
  if (!db) return;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_SNAPSHOTS, 'readwrite');
      tx.objectStore(STORE_SNAPSHOTS).put(encrypted);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

export function mergeDeltaRows(existing = [], incoming = [], { sortKey = null, sortDir = 'desc', limit = 600 } = {}) {
  const base = Array.isArray(existing) ? existing : [];
  const delta = Array.isArray(incoming) ? incoming : [];
  if (delta.length === 0) return base;

  const map = new Map();
  for (const row of base) {
    if (row?.id) map.set(row.id, row);
  }
  for (const row of delta) {
    if (row?.id) map.set(row.id, row);
  }
  let merged = Array.from(map.values());

  if (sortKey) {
    merged.sort((a, b) => {
      const av = String(a?.[sortKey] || '');
      const bv = String(b?.[sortKey] || '');
      const cmp = av.localeCompare(bv);
      return sortDir === 'asc' ? cmp : -cmp;
    });
  }

  if (limit && merged.length > limit) {
    merged = merged.slice(0, limit);
  }
  return merged;
}

/**
 * Pure client-side KPI & Outstanding recomputer (0ms instant month switching & delta merging).
 */
export function computeFinanceDerivedState(rawState, selectedMonth) {
  if (!rawState) return null;

  const documents = Array.isArray(rawState.documents) ? rawState.documents : [];
  const counterpartiesRaw = Array.isArray(rawState.counterparties) ? rawState.counterparties : [];
  const bankStatements = Array.isArray(rawState.bankStatements) ? rawState.bankStatements : [];
  const attachments = Array.isArray(rawState.attachments) ? rawState.attachments : [];

  const activeDocs = documents.filter((d) => !['DRAFT', 'CANCELLED', 'REVERSED'].includes(d.status));
  const monthDocs = selectedMonth
    ? activeDocs.filter((d) => String(d.doc_date || '').startsWith(selectedMonth))
    : activeDocs;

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
  const statsByCp = {};

  for (const d of activeDocs) {
    const meta = DOC_TYPE_META[d.doc_type] || { side: 'SALES', sign: 1 };
    const bal = Number(d.balance_amount || 0);
    if (meta.side === 'SALES') {
      const signedBal = round2(meta.sign * bal);
      totalReceivable = round2(totalReceivable + signedBal);
      if (d.counterparty_id) {
        statsByCp[d.counterparty_id] = statsByCp[d.counterparty_id] || { receivable: 0, payable: 0, billed: 0, purchased: 0 };
        statsByCp[d.counterparty_id].receivable = round2(statsByCp[d.counterparty_id].receivable + signedBal);
        statsByCp[d.counterparty_id].billed = round2(statsByCp[d.counterparty_id].billed + meta.sign * Number(d.total_amount || 0));
      }
    } else {
      const signedBal = round2(meta.sign * bal);
      totalPayable = round2(totalPayable + signedBal);
      if (d.counterparty_id) {
        statsByCp[d.counterparty_id] = statsByCp[d.counterparty_id] || { receivable: 0, payable: 0, billed: 0, purchased: 0 };
        statsByCp[d.counterparty_id].payable = round2(statsByCp[d.counterparty_id].payable + signedBal);
        statsByCp[d.counterparty_id].purchased = round2(statsByCp[d.counterparty_id].purchased + meta.sign * Number(d.total_amount || 0));
      }
    }
  }

  const counterparties = counterpartiesRaw.map((c) => {
    const stats = statsByCp[c.id] || { receivable: 0, payable: 0, billed: 0, purchased: 0 };
    return { ...c, ...stats };
  });

  const totalOutputGst = round2(monthOutputCgst + monthOutputSgst + monthOutputIgst);
  const totalEligibleItc = round2(monthInputItcCgst + monthInputItcSgst + monthInputItcIgst);

  return {
    ...rawState,
    selectedMonth: selectedMonth || rawState.selectedMonth,
    counterparties,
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
      unmatchedBankCount: bankStatements.filter((s) => s.reconcile_status === 'UNMATCHED').length,
      totalDocumentsCount: attachments.length,
    },
  };
}

export function applyFinanceWorkspaceDelta(currentState, deltaPayload, selectedMonth) {
  if (!currentState || !deltaPayload) return currentState;
  const d = deltaPayload.delta || {};

  const mergedCatalog = Array.isArray(deltaPayload.catalogItems) && deltaPayload.catalogItems.length > 0
    ? deltaPayload.catalogItems
    : (currentState.catalogItems || []);

  const merged = {
    ...currentState,
    serverSyncedAt: deltaPayload.serverSyncedAt || currentState.serverSyncedAt,
    catalogItems: mergedCatalog,
    financialYears: mergeDeltaRows(currentState.financialYears, d.financialYears, { sortKey: 'start_date', sortDir: 'desc' }),
    gstinProfiles: mergeDeltaRows(currentState.gstinProfiles, d.gstinProfiles, { sortKey: 'created_at', sortDir: 'asc' }),
    taxCodes: mergeDeltaRows(currentState.taxCodes, d.taxCodes, { sortKey: 'code', sortDir: 'asc' }),
    counterparties: mergeDeltaRows(currentState.counterparties, d.counterparties, { sortKey: 'display_name', sortDir: 'asc' }),
    documents: mergeDeltaRows(currentState.documents, d.documents, { sortKey: 'doc_date', sortDir: 'desc', limit: 600 }),
    payments: mergeDeltaRows(currentState.payments, d.payments, { sortKey: 'payment_date', sortDir: 'desc', limit: 600 }),
    bankAccounts: mergeDeltaRows(currentState.bankAccounts, d.bankAccounts, { sortKey: 'created_at', sortDir: 'asc' }),
    bankStatements: mergeDeltaRows(currentState.bankStatements, d.bankStatements, { sortKey: 'txn_date', sortDir: 'desc', limit: 600 }),
    attachments: mergeDeltaRows(currentState.attachments, d.attachments, { sortKey: 'created_at', sortDir: 'desc', limit: 400 }),
    auditLogs: mergeDeltaRows(currentState.auditLogs, d.auditLogs, { sortKey: 'created_at', sortDir: 'desc', limit: 150 }),
  };

  return computeFinanceDerivedState(merged, selectedMonth);
}
