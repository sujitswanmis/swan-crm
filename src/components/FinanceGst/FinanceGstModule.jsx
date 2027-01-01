'use client';

import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import WorkspaceDataTable from '@/components/common/WorkspaceDataTable';
import UniversalFilterBar from '@/components/common/UniversalFilterBar';
import { ExecutiveKpiCard } from '@/components/common/ExecutiveKpiCard';
import {
  IndianRupee,
  FileText,
  ShoppingCart,
  Receipt,
  CreditCard,
  Users,
  Landmark,
  FolderOpen,
  FileSpreadsheet,
  Settings,
  Plus,
  Printer,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  Download,
  Repeat,
  Ban,
  Building2,
  Trash2,
  Search,
  X,
} from 'lucide-react';
import {
  DOC_TYPE_META,
  EXPENSE_CATEGORIES,
  GST_RATES,
  INDIAN_STATES,
  STATE_BY_CODE,
  calculateDocumentTotals,
  formatINR,
  formatISTDate,
  getISTMonthKey,
  getISTTodayISO,
  validateGstin,
} from '@/lib/financeGst';
import {
  getFinanceWorkspaceData,
  getFinanceWorkspaceDelta,
  saveGstinProfile,
  saveTaxCode,
  saveCounterparty,
  importCounterpartiesFromPartyMaster,
  saveFinanceDocument,
  updateDocumentGstReview,
  cancelOrReverseDocument,
  recordFinancePayment,
  reverseFinancePayment,
} from '@/app/actions/financeGst';
import TaxInvoicePrintModal from './TaxInvoicePrintModal';
import BankReconciliationTab from './BankReconciliationTab';
import DocumentsVaultTab from './DocumentsVaultTab';
import { exportCaMonthlyExcelPack } from './FinanceExcelExport';
import styles from './FinanceGst.module.css';
import { FinanceMobileNav, FinanceCardList } from './FinanceMobileCard';
import {
  readFinanceLocalSnapshot,
  saveFinanceLocalSnapshot,
  applyFinanceWorkspaceDelta,
  computeFinanceDerivedState,
} from '@/utils/financeGstLocalDb';
import { crmConfirm } from '@/components/common/GlobalAlertDialog';

const TABS = [
  { id: 'dashboard', label: 'Dashboard', icon: IndianRupee },
  { id: 'sales', label: 'Sales & Invoices', icon: FileText },
  { id: 'notes', label: 'Credit / Debit Notes', icon: Repeat },
  { id: 'purchases', label: 'Purchase Register', icon: ShoppingCart },
  { id: 'expenses', label: 'Expense Register', icon: Receipt },
  { id: 'payments', label: 'Payments', icon: CreditCard },
  { id: 'parties', label: 'Customers & Vendors', icon: Users },
  { id: 'bank_recon', label: 'Bank Reconciliation', icon: Landmark },
  { id: 'documents', label: 'Documents Vault', icon: FolderOpen },
  { id: 'ca_report', label: 'CA Monthly Report', icon: FileSpreadsheet },
  { id: 'setup', label: 'GST & Bank Setup', icon: Settings },
];

const EMPTY_LINE = () => ({
  item_name: '',
  description: '',
  hsn_sac_code: '998314',
  quantity: 1,
  uom: 'NOS',
  unit_price: 0,
  discount_amount: 0,
  gst_rate: 18,
  itc_eligible: true,
});

const INPUT_CLS =
  'crm-saas-input w-full box-border border border-solid border-line-strong px-2.5 py-2 text-[13px] text-ink bg-surface';

const getStatusBadgeClass = (status) => {
  const map = {
    PAID: 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-400 border-emerald-500/25',
    POSTED: 'bg-blue-500/12 text-blue-700 dark:text-blue-400 border-blue-500/25',
    PARTIALLY_PAID: 'bg-amber-500/12 text-amber-700 dark:text-amber-400 border-amber-500/25',
    DRAFT: 'bg-raised text-muted border-line',
    REVERSED: 'bg-rose-500/12 text-rose-700 dark:text-rose-400 border-rose-500/25',
    CANCELLED: 'bg-rose-500/12 text-rose-700 dark:text-rose-400 border-rose-500/25',
  };
  return `inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold border border-solid ${map[status] || 'bg-raised text-muted border-line'}`;
};

function SearchableCatalogInput({ value, items = [], onChangeText, onSelectItem, placeholder = 'Search or type item / service...' }) {
  const [open, setOpen] = useState(false);
  const [highlightIdx, setHighlightIdx] = useState(0);
  const [rect, setRect] = useState(null);
  const inputRef = useRef(null);

  const dedupedItems = useMemo(() => {
    const seen = new Set();
    const out = [];
    // Prefer PRODUCT_LIST (editable in Settings) then SAAS_CATALOG then RECENT_BILLS
    const ordered = [
      ...items.filter((i) => i.source === 'PRODUCT_LIST'),
      ...items.filter((i) => i.source === 'SAAS_CATALOG'),
      ...items.filter((i) => i.source === 'RECENT_BILLS'),
    ];
    for (const it of ordered) {
      const k = String(it?.name || '').trim().toLowerCase();
      if (!k || seen.has(k)) continue;
      seen.add(k);
      out.push(it);
    }
    return out;
  }, [items]);

  const filtered = useMemo(() => {
    const q = String(value || '').trim().toLowerCase();
    if (!q) return dedupedItems.slice(0, 40);
    return dedupedItems
      .filter((it) => {
        const hay = `${it.name || ''} ${it.sku || ''} ${it.hsn_sac_code || ''} ${it.category || ''}`.toLowerCase();
        return hay.includes(q);
      })
      .slice(0, 40);
  }, [dedupedItems, value]);

  const updatePopupRect = useCallback(() => {
    if (!inputRef.current) return;
    const r = inputRef.current.getBoundingClientRect();
    const spaceBelow = window.innerHeight - r.bottom;
    const maxH = Math.min(270, Math.max(150, spaceBelow - 16));
    const openUp = spaceBelow < 180 && r.top > spaceBelow;
    setRect({
      left: r.left,
      width: Math.max(r.width, 320),
      top: openUp ? undefined : r.bottom + 4,
      bottom: openUp ? window.innerHeight - r.top + 4 : undefined,
      maxHeight: maxH,
    });
  }, []);

  useEffect(() => {
    if (!open) return;
    updatePopupRect();
    const onScrollOrResize = () => updatePopupRect();
    window.addEventListener('resize', onScrollOrResize);
    window.addEventListener('scroll', onScrollOrResize, true);
    return () => {
      window.removeEventListener('resize', onScrollOrResize);
      window.removeEventListener('scroll', onScrollOrResize, true);
    };
  }, [open, updatePopupRect]);

  const handlePick = (item) => {
    onSelectItem(item);
    setOpen(false);
  };

  return (
    <div className="relative w-full">
      <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted pointer-events-none" />
      <input
        ref={inputRef}
        type="text"
        value={value}
        placeholder={placeholder}
        onFocus={() => {
          setHighlightIdx(0);
          updatePopupRect();
          setOpen(true);
        }}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onChange={(e) => {
          onChangeText(e.target.value);
          setHighlightIdx(0);
          if (!open) {
            updatePopupRect();
            setOpen(true);
          }
        }}
        onKeyDown={(e) => {
          if (!open) return;
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            setHighlightIdx((prev) => Math.min(filtered.length - 1, prev + 1));
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setHighlightIdx((prev) => Math.max(0, prev - 1));
          } else if (e.key === 'Enter' && filtered[highlightIdx]) {
            e.preventDefault();
            handlePick(filtered[highlightIdx]);
          } else if (e.key === 'Escape') {
            setOpen(false);
          }
        }}
        className={`${INPUT_CLS} pl-7 ${value ? 'pr-7' : 'pr-2.5'}`}
      />
      {value && (
        <button
          type="button"
          onMouseDown={(e) => {
            e.preventDefault();
            onChangeText('');
            inputRef.current?.focus();
          }}
          className="absolute right-1.5 top-1/2 -translate-y-1/2 border-0 bg-transparent text-muted hover:text-ink cursor-pointer p-0.5 inline-flex items-center justify-center"
          title="Clear"
        >
          <X size={13} />
        </button>
      )}

      {open && rect && (
        <div
          className="fixed overflow-y-auto bg-surface border border-solid border-line-strong rounded-xl shadow-xl z-[10050]"
          style={{
            left: rect.left,
            top: rect.top,
            bottom: rect.bottom,
            width: Math.min(rect.width, window.innerWidth - rect.left - 16),
            maxHeight: rect.maxHeight,
          }}
        >
          {filtered.length === 0 ? (
            <div className="px-3 py-2.5 text-xs text-muted">
              No saved item matched &ldquo;{value}&rdquo; — keep typing to use as a custom item.
            </div>
          ) : (
            filtered.map((it, i) => {
              const isHi = i === highlightIdx;
              const badge =
                it.source === 'PRODUCT_LIST'
                  ? { text: 'Product', cls: 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-400 border-emerald-500/25' }
                  : it.source === 'SAAS_CATALOG'
                    ? { text: 'SaaS', cls: 'bg-blue-500/12 text-blue-700 dark:text-blue-400 border-blue-500/25' }
                    : { text: 'Recent', cls: 'bg-amber-500/12 text-amber-700 dark:text-amber-400 border-amber-500/25' };
              return (
                <div
                  key={it.key}
                  onMouseEnter={() => setHighlightIdx(i)}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    handlePick(it);
                  }}
                  className={`px-3 py-2 cursor-pointer border-b border-solid border-line flex items-center justify-between gap-2 transition-colors ${
                    isHi ? 'bg-accent/10' : 'bg-surface hover:bg-raised'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="text-[12.5px] font-bold text-ink whitespace-nowrap overflow-hidden text-ellipsis">
                      {it.name}
                    </div>
                    <div className="text-[11px] text-muted flex items-center gap-1.5 flex-wrap mt-0.5 tabular-nums">
                      <span className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold border border-solid ${badge.cls}`}>
                        {badge.text}
                      </span>
                      {it.sku && <span className="font-mono">{it.sku}</span>}
                      {it.hsn_sac_code && <span>HSN/SAC: {it.hsn_sac_code}</span>}
                    </div>
                  </div>
                  <div className="text-right whitespace-nowrap shrink-0 tabular-nums">
                    <div className="text-[12.5px] font-extrabold text-teal-700 dark:text-teal-400">
                      ₹{Number(it.unit_price || 0).toLocaleString('en-IN')}
                    </div>
                    <div className="text-[10.5px] text-muted">{it.gst_rate}% GST • {it.uom || 'NOS'}</div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}

function SearchablePartyInput({ value, selectedId, parties = [], onChangeText, onSelectParty, placeholder = 'Search customer / vendor or type walk-in name...' }) {
  const [open, setOpen] = useState(false);
  const [highlightIdx, setHighlightIdx] = useState(0);
  const [rect, setRect] = useState(null);
  const inputRef = useRef(null);

  const filtered = useMemo(() => {
    const q = String(value || '').trim().toLowerCase();
    if (!q) return parties.slice(0, 35);
    return parties
      .filter((c) => {
        const hay = `${c.display_name || ''} ${c.gstin || ''} ${c.phone || ''} ${c.counterparty_type || ''}`.toLowerCase();
        return hay.includes(q);
      })
      .slice(0, 35);
  }, [parties, value]);

  const updatePopupRect = useCallback(() => {
    if (!inputRef.current) return;
    const r = inputRef.current.getBoundingClientRect();
    setRect({
      left: r.left,
      top: r.bottom + 4,
      width: Math.max(r.width, 300),
      maxHeight: Math.min(260, Math.max(140, window.innerHeight - r.bottom - 16)),
    });
  }, []);

  useEffect(() => {
    if (!open) return;
    updatePopupRect();
    window.addEventListener('resize', updatePopupRect);
    window.addEventListener('scroll', updatePopupRect, true);
    return () => {
      window.removeEventListener('resize', updatePopupRect);
      window.removeEventListener('scroll', updatePopupRect, true);
    };
  }, [open, updatePopupRect]);

  return (
    <div className="relative w-full">
      <Search
        size={13}
        className={`absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none ${
          selectedId ? 'text-teal-600 dark:text-teal-400' : 'text-muted'
        }`}
      />
      <input
        ref={inputRef}
        type="text"
        value={value}
        placeholder={placeholder}
        onFocus={() => {
          setHighlightIdx(0);
          updatePopupRect();
          setOpen(true);
        }}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onChange={(e) => {
          onChangeText(e.target.value);
          setHighlightIdx(0);
          if (!open) {
            updatePopupRect();
            setOpen(true);
          }
        }}
        onKeyDown={(e) => {
          if (!open) return;
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            setHighlightIdx((p) => Math.min(filtered.length - 1, p + 1));
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setHighlightIdx((p) => Math.max(0, p - 1));
          } else if (e.key === 'Enter' && filtered[highlightIdx]) {
            e.preventDefault();
            onSelectParty(filtered[highlightIdx]);
            setOpen(false);
          } else if (e.key === 'Escape') {
            setOpen(false);
          }
        }}
        className={`${INPUT_CLS} pl-7 ${value ? 'pr-7' : 'pr-2.5'} ${
          selectedId ? 'border-teal-600 dark:border-teal-400' : ''
        }`}
      />
      {value && (
        <button
          type="button"
          onMouseDown={(e) => {
            e.preventDefault();
            onChangeText('');
            inputRef.current?.focus();
          }}
          className="absolute right-1.5 top-1/2 -translate-y-1/2 border-0 bg-transparent text-muted hover:text-ink cursor-pointer p-0.5 inline-flex items-center justify-center"
          title="Clear"
        >
          <X size={13} />
        </button>
      )}

      {open && rect && (
        <div
          className="fixed overflow-y-auto bg-surface border border-solid border-line-strong rounded-xl shadow-xl z-[10050]"
          style={{
            left: rect.left,
            top: rect.top,
            width: Math.min(rect.width, window.innerWidth - rect.left - 16),
            maxHeight: rect.maxHeight,
          }}
        >
          {filtered.length === 0 ? (
            <div className="px-3 py-2.5 text-xs text-muted">
              No registered party found — &ldquo;{value}&rdquo; will be billed as Walk-in / B2C.
            </div>
          ) : (
            filtered.map((c, i) => (
              <div
                key={c.id}
                onMouseEnter={() => setHighlightIdx(i)}
                onMouseDown={(e) => {
                  e.preventDefault();
                  onSelectParty(c);
                  setOpen(false);
                }}
                className={`px-3 py-2 cursor-pointer border-b border-solid border-line flex justify-between gap-2 transition-colors ${
                  i === highlightIdx ? 'bg-accent/10' : 'bg-surface hover:bg-raised'
                }`}
              >
                <div>
                  <div className="text-[12.5px] font-bold text-ink">{c.display_name}</div>
                  <div className="text-[11px] text-muted tabular-nums">
                    {c.gstin ? `GSTIN: ${c.gstin}` : 'Unregistered'} {c.state_name ? `• ${c.state_name}` : ''}
                  </div>
                </div>
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-raised text-muted border border-solid border-line self-center">
                  {c.counterparty_type}
                </span>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}

export default function FinanceGstModule({ initialSubTab = 'dashboard', activeSubTab = null, onSubTabChange = null, tenantId = null }) {
  const [activeTab, setActiveTab] = useState(
    TABS.some((t) => t.id === (activeSubTab || initialSubTab)) ? (activeSubTab || initialSubTab) : 'dashboard'
  );
  const [monthKey, setMonthKey] = useState(getISTMonthKey());
  const [loading, setLoading] = useState(true);
  const [syncState, setSyncState] = useState('idle'); // 'idle' | 'local' | 'delta' | 'full' | 'synced'
  const [lastSyncedAt, setLastSyncedAt] = useState(null);
  const [saving, setSaving] = useState(false);
  const [workspace, setWorkspace] = useState(null);
  const workspaceRef = useRef(null);
  const lastSyncedRef = useRef(null);
  const monthKeyRef = useRef(monthKey);
  const [error, setError] = useState('');
  const [toast, setToast] = useState(null);

  // Modals & forms
  const [printDoc, setPrintDoc] = useState(null);
  const [docModalType, setDocModalType] = useState(null); // e.g. 'SALES_INVOICE', 'PURCHASE_BILL', etc.
  const [docForm, setDocForm] = useState(null);

  const [paymentModal, setPaymentModal] = useState(null);
  const [partyModal, setPartyModal] = useState(null);
  const [partyFilter, setPartyFilter] = useState('ALL');
  const [searchText, setSearchText] = useState('');

  // Setup state
  const [profileForm, setProfileForm] = useState(null);
  const [taxForm, setTaxForm] = useState({ code_type: 'SAC', code: '', description: '', supply_type: 'SERVICES', gst_rate: 18 });

  useEffect(() => {
    const incoming = activeSubTab || initialSubTab;
    if (incoming && TABS.some((t) => t.id === incoming)) {
      setActiveTab(incoming);
    }
  }, [activeSubTab, initialSubTab]);

  const selectSubTab = useCallback((tabId) => {
    setActiveTab(tabId);
    if (typeof onSubTabChange === 'function') {
      onSubTabChange(tabId);
    }
  }, [onSubTabChange]);

  const notify = useCallback((message, type = 'success') => {
    setToast({ message, type, id: Date.now() });
    setTimeout(() => setToast(null), 4500);
  }, []);

  useEffect(() => {
    workspaceRef.current = workspace;
  }, [workspace]);

  useEffect(() => {
    monthKeyRef.current = monthKey;
    setWorkspace((prev) => (prev ? computeFinanceDerivedState(prev, monthKey) : prev));
  }, [monthKey]);

  const performFullSync = useCallback(async ({ silent = false } = {}) => {
    if (!silent) setLoading(true);
    setSyncState('full');
    setError('');
    const res = await getFinanceWorkspaceData({ requestedTenantId: tenantId, monthKey: monthKeyRef.current });
    setLoading(false);
    if (!res.success) {
      setSyncState('idle');
      if (!workspaceRef.current) setError(res.error || 'Unable to load Billing & GST Book.');
      return;
    }
    const derived = computeFinanceDerivedState(res.data, monthKeyRef.current);
    setWorkspace(derived);
    workspaceRef.current = derived;
    const cursor = res.data.serverSyncedAt || new Date().toISOString();
    lastSyncedRef.current = cursor;
    setLastSyncedAt(cursor);
    setSyncState('synced');
    const defaultProf = derived.gstinProfiles?.[0];
    if (defaultProf) {
      setProfileForm((prev) => prev || { ...defaultProf });
    }
    saveFinanceLocalSnapshot(derived.tenantId || tenantId || 'default', derived, cursor);
  }, [tenantId]);

  const loadData = useCallback(async ({ forceFull = false } = {}) => {
    if (forceFull || !workspaceRef.current || !lastSyncedRef.current) {
      return performFullSync({ silent: Boolean(workspaceRef.current) });
    }
    setSyncState('delta');
    const res = await getFinanceWorkspaceDelta({
      requestedTenantId: workspaceRef.current?.tenantId || tenantId,
      since: lastSyncedRef.current,
    });
    if (!res.success) {
      if (res.requiresFullSync) return performFullSync({ silent: true });
      setSyncState('synced');
      return;
    }
    const cursor = res.data.serverSyncedAt || new Date().toISOString();
    lastSyncedRef.current = cursor;
    setLastSyncedAt(cursor);
    if (res.data.hasChanges || (Array.isArray(res.data.catalogItems) && res.data.catalogItems.length > 0)) {
      const nextState = applyFinanceWorkspaceDelta(workspaceRef.current, res.data, monthKeyRef.current);
      setWorkspace(nextState);
      workspaceRef.current = nextState;
      const defaultProf = nextState.gstinProfiles?.[0];
      if (defaultProf) setProfileForm((prev) => prev || { ...defaultProf });
      saveFinanceLocalSnapshot(nextState.tenantId || tenantId || 'default', nextState, cursor);
    } else {
      saveFinanceLocalSnapshot(workspaceRef.current.tenantId || tenantId || 'default', workspaceRef.current, cursor);
    }
    setSyncState('synced');
  }, [tenantId, performFullSync]);

  // Instant 0ms LocalDB Hydration -> Immediate Background Delta Sync
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const cached = await readFinanceLocalSnapshot(tenantId || 'default');
      if (cancelled) return;
      if (cached?.data) {
        const derived = computeFinanceDerivedState(cached.data, monthKeyRef.current);
        setWorkspace(derived);
        workspaceRef.current = derived;
        lastSyncedRef.current = cached.serverSyncedAt || cached.data.serverSyncedAt || null;
        setLastSyncedAt(lastSyncedRef.current);
        setLoading(false);
        setSyncState('local');
        const defaultProf = derived.gstinProfiles?.[0];
        if (defaultProf) setProfileForm((prev) => prev || { ...defaultProf });
        // Background incremental delta sync
        loadData({ forceFull: !lastSyncedRef.current });
      } else {
        performFullSync({ silent: false });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [tenantId, loadData, performFullSync]);

  // Auto silent Delta Sync on browser focus (throttled to 5s) so newly added Products appear immediately
  useEffect(() => {
    let lastFocusSync = 0;
    const handleFocus = () => {
      const now = Date.now();
      if (now - lastFocusSync < 5000) return;
      lastFocusSync = now;
      if (workspaceRef.current && lastSyncedRef.current) {
        loadData({ forceFull: false });
      }
    };
    window.addEventListener('focus', handleFocus);
    return () => window.removeEventListener('focus', handleFocus);
  }, [loadData]);

  const canWrite = Boolean(workspace?.actor?.perms?.add || workspace?.actor?.perms?.edit);
  const defaultProfile = workspace?.gstinProfiles?.[0] || null;
  const counterparties = workspace?.counterparties || [];
  const documents = workspace?.documents || [];
  const payments = workspace?.payments || [];
  const taxCodes = workspace?.taxCodes || [];
  const catalogItems = workspace?.catalogItems || [];
  const bankAccounts = workspace?.bankAccounts || [];
  const bankStatements = workspace?.bankStatements || [];
  const attachments = workspace?.attachments || [];
  const summary = workspace?.summary || {};

  const catalogGroups = useMemo(() => {
    const productList = catalogItems.filter((i) => i.source === 'PRODUCT_LIST');
    const saasCatalog = catalogItems.filter((i) => i.source === 'SAAS_CATALOG');
    const recentBills = catalogItems.filter((i) => i.source === 'RECENT_BILLS');
    return { productList, saasCatalog, recentBills };
  }, [catalogItems]);

  const catalogByKey = useMemo(
    () => Object.fromEntries(catalogItems.map((i) => [i.key, i])),
    [catalogItems]
  );

  const counterpartyMap = useMemo(
    () => Object.fromEntries(counterparties.map((c) => [c.id, c])),
    [counterparties]
  );
  const profileMap = useMemo(
    () => Object.fromEntries((workspace?.gstinProfiles || []).map((p) => [p.id, p])),
    [workspace?.gstinProfiles]
  );

  // Open new document form (and trigger silent delta sync so newly added products appear instantly)
  const openDocCreator = (docType, prefill = {}) => {
    if (workspaceRef.current && lastSyncedRef.current) {
      loadData({ forceFull: false });
    }
    const isPurchaseOrExp = ['PURCHASE_BILL', 'PURCHASE_DEBIT_NOTE', 'PURCHASE_CREDIT_NOTE', 'EXPENSE_VOUCHER'].includes(docType);
    setDocModalType(docType);
    setDocForm({
      doc_type: docType,
      gstin_profile_id: defaultProfile?.id || '',
      counterparty_id: prefill.counterparty_id || '',
      counterparty_name_snapshot: prefill.counterparty_name_snapshot || '',
      counterparty_gstin_snapshot: prefill.counterparty_gstin_snapshot || '',
      doc_date: getISTTodayISO(),
      due_date: '',
      vendor_invoice_number: '',
      expense_category: docType === 'EXPENSE_VOUCHER' ? EXPENSE_CATEGORIES[0] : '',
      place_of_supply_state_code: defaultProfile?.state_code || '03',
      tax_regime: '',
      is_reverse_charge: false,
      itc_eligibility: isPurchaseOrExp ? 'ELIGIBLE' : 'NOT_APPLICABLE',
      gstr2b_status: isPurchaseOrExp ? 'PENDING' : 'NOT_APPLICABLE',
      original_document_id: prefill.original_document_id || '',
      eway_bill_no: '',
      reason: '',
      notes: '',
      auto_round_off: true,
      status: 'POSTED',
      lines: [
        {
          ...EMPTY_LINE(),
          hsn_sac_code: taxCodes[0]?.code || '998314',
          gst_rate: docType === 'EXPENSE_VOUCHER' ? 0 : (taxCodes[0]?.gst_rate ?? 18),
        },
      ],
    });
  };

  // Live tax preview inside Document Modal
  const liveTotals = useMemo(() => {
    if (!docForm) return null;
    const prof = profileMap[docForm.gstin_profile_id] || defaultProfile;
    const cp = docForm.counterparty_id ? counterpartyMap[docForm.counterparty_id] : null;
    return calculateDocumentTotals({
      lines: docForm.lines || [],
      sellerStateCode: prof?.state_code || '03',
      placeOfSupplyStateCode: docForm.place_of_supply_state_code || cp?.state_code || prof?.state_code || '03',
      registrationType: prof?.registration_type || 'REGULAR',
      counterpartyTreatment: cp?.gst_treatment || 'UNREGISTERED',
      taxRegimeOverride: docForm.tax_regime || null,
      autoRoundOff: docForm.auto_round_off,
    });
  }, [docForm, profileMap, defaultProfile, counterpartyMap]);

  const handleSaveDocument = async (saveStatus) => {
    if (!docForm) return;
    setSaving(true);
    const res = await saveFinanceDocument(
      { ...docForm, status: saveStatus },
      { requestedTenantId: workspace?.tenantId || tenantId }
    );
    setSaving(false);
    if (!res.success) return notify(res.error, 'error');
    notify(
      saveStatus === 'DRAFT'
        ? `Draft saved (${res.data.doc_number}).`
        : `${DOC_TYPE_META[docForm.doc_type]?.label || 'Document'} posted: ${res.data.doc_number}!`,
      'success'
    );
    setDocModalType(null);
    setDocForm(null);
    loadData();
  };

  const handleOpenPaymentModal = (direction, targetDoc = null) => {
    setPaymentModal({
      direction,
      counterparty_id: targetDoc?.counterparty_id || '',
      bank_account_id: bankAccounts[0]?.id || '',
      payment_date: getISTTodayISO(),
      payment_mode: 'UPI',
      reference_utr: '',
      amount: targetDoc ? String(targetDoc.balance_amount || targetDoc.total_amount || '') : '',
      tds_deducted: '0',
      document_id: targetDoc?.id || '',
      notes: targetDoc ? `Payment against ${targetDoc.doc_number}` : '',
    });
  };

  const handleSavePayment = async (e) => {
    e.preventDefault();
    if (!paymentModal) return;
    setSaving(true);
    const allocations = paymentModal.document_id
      ? [{ document_id: paymentModal.document_id, allocated_amount: Number(paymentModal.amount || 0) + Number(paymentModal.tds_deducted || 0) }]
      : [];
    const res = await recordFinancePayment(
      { ...paymentModal, allocations },
      { requestedTenantId: workspace?.tenantId || tenantId }
    );
    setSaving(false);
    if (!res.success) return notify(res.error, 'error');
    notify(`Payment recorded: ${res.data.payment_number}`, 'success');
    setPaymentModal(null);
    loadData();
  };

  const handleSaveParty = async (e) => {
    e.preventDefault();
    if (!partyModal) return;
    setSaving(true);
    const res = await saveCounterparty(partyModal, { requestedTenantId: workspace?.tenantId || tenantId });
    setSaving(false);
    if (!res.success) return notify(res.error, 'error');
    notify(`${res.data.display_name} saved!`, 'success');
    setPartyModal(null);
    loadData();
  };

  const handleImportParties = async () => {
    setSaving(true);
    const res = await importCounterpartiesFromPartyMaster({ requestedTenantId: workspace?.tenantId || tenantId });
    setSaving(false);
    if (!res.success) return notify(res.error, 'error');
    notify(`Party Master sync complete (${res.imported} synced).`, 'success');
    loadData();
  };

  const handleSaveProfile = async (e) => {
    e.preventDefault();
    if (!profileForm) return;
    setSaving(true);
    const res = await saveGstinProfile({ ...profileForm, is_default: true }, { requestedTenantId: workspace?.tenantId || tenantId });
    setSaving(false);
    if (!res.success) return notify(res.error, 'error');
    notify('Company GSTIN & Bank details saved!', 'success');
    setProfileForm(res.data);
    loadData();
  };

  const handleSaveTaxCode = async (e) => {
    e.preventDefault();
    setSaving(true);
    const res = await saveTaxCode(taxForm, { requestedTenantId: workspace?.tenantId || tenantId });
    setSaving(false);
    if (!res.success) return notify(res.error, 'error');
    notify(`Tax code ${res.data.code} (${res.data.gst_rate}%) added!`, 'success');
    setTaxForm({ code_type: 'SAC', code: '', description: '', supply_type: 'SERVICES', gst_rate: 18 });
    loadData();
  };

  const handleExportCaExcel = async (scopeMonth) => {
    try {
      const fileName = await exportCaMonthlyExcelPack({
        monthKey: scopeMonth,
        gstinProfile: defaultProfile,
        documents,
        counterparties,
        bankStatements,
        summary,
      });
      notify(`CA Excel Pack downloaded: ${fileName}`, 'success');
    } catch (err) {
      notify(err?.message || 'Excel export failed.', 'error');
    }
  };

  // Filtered document lists
  const filterDocs = (types) => {
    const q = searchText.trim().toLowerCase();
    return documents.filter((d) => {
      if (!types.includes(d.doc_type)) return false;
      if (!q) return true;
      return (
        String(d.doc_number || '').toLowerCase().includes(q) ||
        String(d.vendor_invoice_number || '').toLowerCase().includes(q) ||
        String(d.counterparty_name_snapshot || '').toLowerCase().includes(q) ||
        String(d.expense_category || '').toLowerCase().includes(q)
      );
    });
  };

  const salesDocs = useMemo(() => filterDocs(['SALES_INVOICE']), [documents, searchText]);
  const noteDocs = useMemo(() => filterDocs(['CREDIT_NOTE', 'DEBIT_NOTE', 'PURCHASE_DEBIT_NOTE', 'PURCHASE_CREDIT_NOTE']), [documents, searchText]);
  const purchaseDocs = useMemo(() => filterDocs(['PURCHASE_BILL']), [documents, searchText]);
  const expenseDocs = useMemo(() => filterDocs(['EXPENSE_VOUCHER']), [documents, searchText]);

  const filteredParties = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return counterparties.filter((c) => {
      if (partyFilter === 'CUSTOMER' && c.counterparty_type === 'VENDOR') return false;
      if (partyFilter === 'VENDOR' && c.counterparty_type === 'CUSTOMER') return false;
      if (!q) return true;
      return (
        String(c.display_name || '').toLowerCase().includes(q) ||
        String(c.gstin || '').toLowerCase().includes(q) ||
        String(c.phone || '').toLowerCase().includes(q)
      );
    });
  }, [counterparties, partyFilter, searchText]);

  const renderDocTable = (rows, { showVendorInv = false, showItc = false, showExpenseCat = false, side = 'SALES' } = {}) => (
    <>
      <div className={styles.mobileOnly}>
        <FinanceCardList
          emptyText="Abhi koi entry nahi hai. Upar green/blue button se pehli entry banayein!"
          items={rows.map((doc) => {
            const gstSum = Number(doc.cgst_amount || 0) + Number(doc.sgst_amount || 0) + Number(doc.igst_amount || 0);
            const balanceNum = Number(doc.balance_amount || 0);
            const canPay = canWrite && balanceNum > 0 && !['DRAFT', 'CANCELLED', 'REVERSED'].includes(doc.status);
            const canCancel = canWrite && Number(doc.paid_amount || 0) === 0 && !['CANCELLED', 'REVERSED'].includes(doc.status);
            const primaryActions = [];
            if (canPay) {
              primaryActions.push({
                key: 'pay',
                label: side === 'SALES' ? 'Receive Pay' : 'Pay Bill',
                icon: CreditCard,
                tone: 'success',
                onClick: () => handleOpenPaymentModal(side === 'SALES' ? 'RECEIPT' : 'PAYMENT', doc),
              });
            }
            primaryActions.push({
              key: 'pdf',
              label: 'PDF / Print',
              icon: Printer,
              tone: primaryActions.length ? undefined : 'primary',
              onClick: () => setPrintDoc(doc),
            });
            const moreActions = [];
            if (canCancel) {
              moreActions.push({
                key: 'cancel',
                label: doc.status === 'DRAFT' ? 'Cancel Document' : 'Reverse Document',
                icon: Ban,
                danger: true,
                onClick: async () => {
                  if (!(await crmConfirm(`Mark ${doc.doc_number} as ${doc.status === 'DRAFT' ? 'CANCELLED' : 'REVERSED'}?`))) return;
                  const res = await cancelOrReverseDocument({ documentId: doc.id, reason: 'User requested reversal' }, { requestedTenantId: workspace?.tenantId || tenantId });
                  if (!res.success) return notify(res.error, 'error');
                  notify(`${doc.doc_number} updated.`, 'success');
                  loadData();
                },
              });
            }
            return {
              key: doc.id,
              title: showExpenseCat ? (doc.expense_category || 'Expense') : (doc.counterparty_name_snapshot || '—'),
              badges: (
                <>
                  <span className="font-mono text-[10.5px] font-bold px-1.5 py-0.5 rounded bg-raised text-ink border border-solid border-line">
                    {doc.doc_number}
                  </span>
                  <span className="text-[10.5px] font-semibold px-1.5 py-0.5 rounded bg-blue-500/12 text-blue-700 dark:text-blue-400">
                    {DOC_TYPE_META[doc.doc_type]?.short}
                  </span>
                </>
              ),
              statusBadge: <span className={getStatusBadgeClass(doc.status)}>{doc.status}</span>,
              subtitle: showExpenseCat
                ? `${doc.counterparty_name_snapshot || 'Direct Expense'} • ${formatISTDate(doc.doc_date)}`
                : `${doc.counterparty_gstin_snapshot || 'Unregistered'} • ${formatISTDate(doc.doc_date)}`,
              metaLeft: (
                <span className={balanceNum > 0 ? 'text-rose-600 dark:text-rose-400 font-bold' : 'text-emerald-600 dark:text-emerald-400 font-semibold'}>
                  Due: {formatINR(doc.balance_amount)}
                </span>
              ),
              metaRight: formatINR(doc.total_amount),
              details: [
                { label: 'Taxable', value: formatINR(doc.taxable_amount) },
                { label: 'GST', value: formatINR(gstSum) },
                { label: 'Total', value: formatINR(doc.total_amount) },
                { label: 'Balance Due', value: formatINR(doc.balance_amount) },
                ...(showVendorInv ? [{ label: 'Vendor Bill No', value: doc.vendor_invoice_number || '—' }] : []),
                { label: 'Category', value: doc.gst_category || '—' },
                ...(showItc ? [{
                  label: 'ITC & GSTR-2B',
                  value: (
                    <div className="flex flex-col gap-1.5 mt-0.5">
                      <select
                        disabled={!canWrite}
                        value={doc.itc_eligibility}
                        onChange={async (e) => {
                          const res = await updateDocumentGstReview(
                            { documentId: doc.id, itc_eligibility: e.target.value },
                            { requestedTenantId: workspace?.tenantId || tenantId }
                          );
                          if (!res.success) return notify(res.error, 'error');
                          notify('ITC status updated.', 'success');
                          loadData();
                        }}
                        className="crm-saas-input w-full border border-solid border-line-strong px-2 py-1.5 rounded-lg text-xs"
                      >
                        <option value="ELIGIBLE">ITC: Eligible</option>
                        <option value="PENDING_REVIEW">ITC: Pending Review</option>
                        <option value="INELIGIBLE">ITC: Ineligible</option>
                        <option value="BLOCKED_SEC_17_5">Blocked Sec 17(5)</option>
                        <option value="NOT_APPLICABLE">N/A</option>
                      </select>
                      <select
                        disabled={!canWrite}
                        value={doc.gstr2b_status}
                        onChange={async (e) => {
                          const res = await updateDocumentGstReview(
                            { documentId: doc.id, gstr2b_status: e.target.value },
                            { requestedTenantId: workspace?.tenantId || tenantId }
                          );
                          if (!res.success) return notify(res.error, 'error');
                          notify('GSTR-2B status updated.', 'success');
                          loadData();
                        }}
                        className="crm-saas-input w-full border border-solid border-line-strong px-2 py-1.5 rounded-lg text-xs"
                      >
                        <option value="PENDING">2B: Pending</option>
                        <option value="MATCHED">2B: Matched</option>
                        <option value="MISMATCH">2B: Mismatch</option>
                        <option value="MISSING_IN_2B">2B: Missing</option>
                        <option value="NOT_APPLICABLE">2B: N/A</option>
                      </select>
                    </div>
                  ),
                  wide: true,
                }] : []),
              ],
              primaryActions,
              moreActions,
            };
          })}
        />
      </div>

      <div className={`crm-saas-card overflow-x-auto ${styles.desktopOnly}`}>
      <table className="w-full border-collapse text-[13px]">
        <thead>
          <tr className="bg-raised border-b border-solid border-line text-left">
            <th className="px-3 py-2.5 text-[11px] font-semibold uppercase tracking-wide text-muted">Doc No &amp; Date</th>
            <th className="px-3 py-2.5 text-[11px] font-semibold uppercase tracking-wide text-muted">
              {showExpenseCat ? 'Expense Head & Payee' : 'Party & GSTIN'}
            </th>
            {showVendorInv && (
              <th className="px-3 py-2.5 text-[11px] font-semibold uppercase tracking-wide text-muted">Vendor Bill No</th>
            )}
            <th className="px-3 py-2.5 text-[11px] font-semibold uppercase tracking-wide text-muted text-right">Taxable</th>
            <th className="px-3 py-2.5 text-[11px] font-semibold uppercase tracking-wide text-muted text-right">GST</th>
            <th className="px-3 py-2.5 text-[11px] font-semibold uppercase tracking-wide text-muted text-right">Total</th>
            <th className="px-3 py-2.5 text-[11px] font-semibold uppercase tracking-wide text-muted text-right">Balance Due</th>
            {showItc && (
              <th className="px-3 py-2.5 text-[11px] font-semibold uppercase tracking-wide text-muted">ITC &amp; GSTR-2B</th>
            )}
            <th className="px-3 py-2.5 text-[11px] font-semibold uppercase tracking-wide text-muted">Status</th>
            <th className="px-3 py-2.5 text-[11px] font-semibold uppercase tracking-wide text-muted">Actions</th>
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 ? (
            <tr>
              <td colSpan={10} className="p-8 text-center text-muted">
                Abhi koi entry nahi hai. Upar green/blue button se pehli entry banayein!
              </td>
            </tr>
          ) : (
            rows.map((doc) => {
              const gstSum = Number(doc.cgst_amount || 0) + Number(doc.sgst_amount || 0) + Number(doc.igst_amount || 0);
              return (
                <tr key={doc.id} className="border-b border-solid border-line hover:bg-raised/60 transition-colors">
                  <td className="px-3 py-2.5 whitespace-nowrap tabular-nums">
                    <div className="font-bold text-ink">{doc.doc_number}</div>
                    <div className="text-[11px] text-muted">
                      {formatISTDate(doc.doc_date)} • {DOC_TYPE_META[doc.doc_type]?.short}
                    </div>
                  </td>
                  <td className="px-3 py-2.5">
                    <div className="font-semibold text-ink">
                      {showExpenseCat ? (doc.expense_category || 'Expense') : (doc.counterparty_name_snapshot || '—')}
                    </div>
                    <div className="text-[11px] text-muted tabular-nums">
                      {showExpenseCat
                        ? (doc.counterparty_name_snapshot || 'Direct Expense')
                        : `${doc.counterparty_gstin_snapshot || 'Unregistered'} • ${doc.gst_category}`}
                    </div>
                  </td>
                  {showVendorInv && (
                    <td className="px-3 py-2.5 font-mono text-xs text-muted tabular-nums">
                      {doc.vendor_invoice_number || '—'}
                    </td>
                  )}
                  <td className="px-3 py-2.5 text-right text-ink tabular-nums">{formatINR(doc.taxable_amount)}</td>
                  <td className="px-3 py-2.5 text-right text-muted tabular-nums">{formatINR(gstSum)}</td>
                  <td className="px-3 py-2.5 text-right font-bold text-ink tabular-nums">{formatINR(doc.total_amount)}</td>
                  <td
                    className={`px-3 py-2.5 text-right font-bold tabular-nums ${
                      Number(doc.balance_amount) > 0
                        ? 'text-rose-600 dark:text-rose-400'
                        : 'text-emerald-600 dark:text-emerald-400'
                    }`}
                  >
                    {formatINR(doc.balance_amount)}
                  </td>
                  {showItc && (
                    <td className="px-3 py-2.5">
                      <div className="flex flex-col gap-1">
                        <select
                          disabled={!canWrite}
                          value={doc.itc_eligibility}
                          onChange={async (e) => {
                            const res = await updateDocumentGstReview(
                              { documentId: doc.id, itc_eligibility: e.target.value },
                              { requestedTenantId: workspace?.tenantId || tenantId }
                            );
                            if (!res.success) return notify(res.error, 'error');
                            notify('ITC status updated.', 'success');
                            loadData();
                          }}
                          className="crm-saas-input border border-solid border-line-strong px-1.5 py-1 rounded-md text-[11px]"
                        >
                          <option value="ELIGIBLE">ITC: Eligible</option>
                          <option value="PENDING_REVIEW">ITC: Pending Review</option>
                          <option value="INELIGIBLE">ITC: Ineligible</option>
                          <option value="BLOCKED_SEC_17_5">Blocked Sec 17(5)</option>
                          <option value="NOT_APPLICABLE">N/A</option>
                        </select>
                        <select
                          disabled={!canWrite}
                          value={doc.gstr2b_status}
                          onChange={async (e) => {
                            const res = await updateDocumentGstReview(
                              { documentId: doc.id, gstr2b_status: e.target.value },
                              { requestedTenantId: workspace?.tenantId || tenantId }
                            );
                            if (!res.success) return notify(res.error, 'error');
                            notify('GSTR-2B status updated.', 'success');
                            loadData();
                          }}
                          className="crm-saas-input border border-solid border-line-strong px-1.5 py-1 rounded-md text-[11px]"
                        >
                          <option value="PENDING">2B: Pending</option>
                          <option value="MATCHED">2B: Matched</option>
                          <option value="MISMATCH">2B: Mismatch</option>
                          <option value="MISSING_IN_2B">2B: Missing</option>
                          <option value="NOT_APPLICABLE">2B: N/A</option>
                        </select>
                      </div>
                    </td>
                  )}
                  <td className="px-3 py-2.5">
                    <span className={getStatusBadgeClass(doc.status)}>{doc.status}</span>
                  </td>
                  <td className="px-3 py-2.5 whitespace-nowrap">
                    <div className="flex gap-1.5 flex-wrap">
                      <button
                        type="button"
                        onClick={() => setPrintDoc(doc)}
                        className="crm-saas-btn-secondary inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-solid border-line-strong text-[11px] font-semibold cursor-pointer"
                        title="Print / PDF Invoice"
                      >
                        <Printer size={12} /> PDF
                      </button>
                      {canWrite && Number(doc.balance_amount || 0) > 0 && !['DRAFT', 'CANCELLED', 'REVERSED'].includes(doc.status) && (
                        <button
                          type="button"
                          onClick={() => handleOpenPaymentModal(side === 'SALES' ? 'RECEIPT' : 'PAYMENT', doc)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-solid border-emerald-500/35 bg-emerald-500/12 hover:bg-emerald-500/20 text-emerald-700 dark:text-emerald-400 text-[11px] font-semibold cursor-pointer transition-colors"
                        >
                          <CreditCard size={12} /> {side === 'SALES' ? 'Receive' : 'Pay'}
                        </button>
                      )}
                      {canWrite && Number(doc.paid_amount || 0) === 0 && !['CANCELLED', 'REVERSED'].includes(doc.status) && (
                        <button
                          type="button"
                          onClick={async () => {
                            if (!(await crmConfirm(`Mark ${doc.doc_number} as ${doc.status === 'DRAFT' ? 'CANCELLED' : 'REVERSED'}?`))) return;
                            const res = await cancelOrReverseDocument({ documentId: doc.id, reason: 'User requested reversal' }, { requestedTenantId: workspace?.tenantId || tenantId });
                            if (!res.success) return notify(res.error, 'error');
                            notify(`${doc.doc_number} updated.`, 'success');
                            loadData();
                          }}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-solid border-rose-500/35 bg-rose-500/12 hover:bg-rose-500/20 text-rose-700 dark:text-rose-400 text-[11px] cursor-pointer transition-colors"
                          title="Cancel / Reverse"
                        >
                          <Ban size={12} />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })
          )}
        </tbody>
      </table>
    </div>
    </>
  );

  if (loading && !workspace) {
    return (
      <div className="p-8 text-center text-muted text-sm">
        Loading Billing &amp; GST Book...
      </div>
    );
  }

  if (error) {
    return (
      <div className="p-6 max-w-[640px] my-6 mx-auto rounded-2xl bg-rose-500/10 border border-solid border-rose-500/30 text-rose-700 dark:text-rose-400 text-sm">
        <strong>Billing &amp; GST Book Unavailable:</strong> {error}
      </div>
    );
  }

  return (
    <div className={`${styles.workspace} w-full max-w-none box-border px-2.5 py-2 md:px-3.5 md:py-2.5 flex flex-col gap-3`}>
      {/* Toast Notification */}
      {toast && (
        <div
          className={`fixed bottom-5 right-5 z-[10000] px-4 py-2.5 rounded-xl text-white font-semibold text-[13px] shadow-xl ${
            toast.type === 'error' ? 'bg-rose-600' : 'bg-teal-700'
          }`}
        >
          {toast.message}
        </div>
      )}

      {/* Codex-standard slim mobile header + snap tab strip */}
      <div className={styles.mobileHeaderTop}>
        <div className="flex items-center gap-2 min-w-0">
          <Building2 size={18} className="text-teal-600 dark:text-teal-400 shrink-0" />
          <h2 className="m-0 text-[15px] font-extrabold text-ink truncate">Billing &amp; GST Book</h2>
        </div>
        <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10.5px] font-bold bg-emerald-500/12 text-emerald-700 dark:text-emerald-400 border border-solid border-emerald-500/25 tabular-nums shrink-0">
          FY {workspace?.activeFy?.fy_code || '2026-27'}
        </span>
      </div>

      <FinanceMobileNav
        tabs={TABS}
        activeTab={activeTab}
        onSelectTab={selectSubTab}
        onRefresh={() => loadData({ forceFull: false })}
        syncState={syncState}
      />

      {/* Header Bar (Full desktop header; compact actions on mobile) */}
      <div className="crm-saas-card p-3 md:p-4 flex flex-wrap items-center justify-between gap-3">
        <div className={styles.desktopOnly}>
          <div className="flex items-center gap-2 flex-wrap">
            <Building2 size={20} className="text-teal-600 dark:text-teal-400 shrink-0" />
            <h2 className="m-0 text-[16px] md:text-[19px] font-extrabold text-ink tracking-tight">
              Billing &amp; GST Book
            </h2>
            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-500/12 text-emerald-700 dark:text-emerald-400 border border-solid border-emerald-500/25 tabular-nums">
              FY {workspace?.activeFy?.fy_code || '2026-27'}
            </span>
            <span
              title={lastSyncedAt ? `Last synced: ${new Date(lastSyncedAt).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata' })} IST` : 'LocalDB Cache'}
              className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold border border-solid ${
                syncState === 'delta' || syncState === 'full'
                  ? 'bg-blue-500/12 text-blue-700 dark:text-blue-400 border-blue-500/25'
                  : 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-400 border-emerald-500/25'
              }`}
            >
              {syncState === 'delta' ? '↻ Delta Syncing...' : syncState === 'full' ? '↻ Full Syncing...' : '⚡ LocalDB Synced'}
            </span>
          </div>
          <div className="text-xs text-muted mt-1">
            {defaultProfile?.legal_name || 'SuPuja Creations'} • GSTIN:{' '}
            <strong className="text-ink font-mono tabular-nums">{defaultProfile?.gstin || 'Not Configured Yet'}</strong>{' '}
            ({defaultProfile?.state_code} {defaultProfile?.state_name})
          </div>
        </div>

        <div className="flex flex-wrap gap-2 items-center w-full md:w-auto">
          <input
            type="month"
            value={monthKey}
            onChange={(e) => setMonthKey(e.target.value)}
            className="crm-saas-input border border-solid border-line-strong px-2.5 py-1.5 text-[13px] w-full sm:w-auto min-w-0 tabular-nums"
          />
          {canWrite && (
            <>
              <button
                type="button"
                onClick={() => openDocCreator('SALES_INVOICE')}
                className="crm-saas-btn-primary inline-flex items-center gap-1.5 px-3.5 py-2 border-0 text-[13px] cursor-pointer"
              >
                <Plus size={15} /> New Sales Invoice
              </button>
              <button
                type="button"
                onClick={() => openDocCreator('PURCHASE_BILL')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border-0 bg-violet-600 hover:bg-violet-700 text-white font-semibold text-[13px] cursor-pointer shadow-xs transition-colors"
              >
                <Plus size={15} /> Add Purchase Bill
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => handleExportCaExcel(monthKey)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-solid border-teal-500/35 bg-teal-500/12 hover:bg-teal-500/20 text-teal-700 dark:text-teal-400 font-semibold text-[13px] cursor-pointer transition-colors"
          >
            <Download size={15} /> CA Excel
          </button>
          <button
            type="button"
            onClick={() => loadData({ forceFull: false })}
            onDoubleClick={() => loadData({ forceFull: true })}
            className="crm-saas-btn-secondary inline-flex items-center justify-center p-2 border border-solid border-line-strong text-ink cursor-pointer"
            title="Click: Fast Delta Sync | Double-click: Full Sync"
          >
            <RefreshCw size={15} />
          </button>
        </div>
      </div>

      {/* First-Time GSTIN Setup Alert */}
      {!defaultProfile?.gstin && (
        <div className="rounded-2xl bg-amber-500/12 border border-solid border-amber-500/30 px-4 py-3 flex flex-wrap items-center justify-between gap-2.5 text-amber-800 dark:text-amber-300 text-[13px]">
          <div className="flex items-center gap-2">
            <AlertTriangle size={18} className="shrink-0" />
            <span>
              <strong>Step 1:</strong> Apna naya 15-digit <strong>GSTIN</strong> aur Bank/UPI details add karein taaki aapke har Tax Invoice par sahi GSTIN aur CGST/SGST/IGST aaye.
            </span>
          </div>
          <button
            type="button"
            onClick={() => selectSubTab('setup')}
            className="px-3 py-1.5 rounded-lg border-0 bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs cursor-pointer transition-colors"
          >
            Add My GSTIN Now →
          </button>
        </div>
      )}

      {/* Full-Width Wrapping Navigation Pills (Desktop) */}
      <div className={`crm-saas-pill-track flex-wrap w-full gap-1 p-1.5 box-border ${styles.desktopFlex}`}>
        {TABS.map((t) => {
          const Icon = t.icon;
          const active = activeTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => selectSubTab(t.id)}
              className={`shrink-0 inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border-0 text-[12.5px] whitespace-nowrap cursor-pointer transition-all ${
                active
                  ? 'bg-accent text-white font-semibold shadow-xs'
                  : 'bg-transparent text-muted hover:text-ink hover:bg-surface/80 font-medium'
              }`}
            >
              <Icon size={14} /> {t.label}
            </button>
          );
        })}
      </div>

      {/* ================= TAB 1: DASHBOARD ================= */}
      {activeTab === 'dashboard' && (
        <div className="flex flex-col gap-4">
          <div className="grid grid-cols-2 gap-2 md:grid-cols-[repeat(auto-fit,minmax(min(100%,220px),1fr))] md:gap-3 lux-stagger">
            {[
              {
                label: `Sales (${monthKey})`,
                value: formatINR(summary.monthSalesTotal),
                sub: `Taxable: ${formatINR(summary.monthSalesTaxable)}`,
                icon: IndianRupee,
                tone: 'blue',
              },
              {
                label: `Purchases + Expenses (${monthKey})`,
                value: formatINR((summary.monthPurchaseTotal || 0) + (summary.monthExpenseTotal || 0)),
                sub: `Pur: ${formatINR(summary.monthPurchaseTotal)} | Exp: ${formatINR(summary.monthExpenseTotal)}`,
                icon: ShoppingCart,
                tone: 'violet',
              },
              {
                label: `Output GST vs Eligible ITC`,
                value: formatINR(summary.netGstPayable),
                sub: `Out: ${formatINR(summary.totalOutputGst)} − ITC: ${formatINR(summary.totalEligibleItc)}`,
                icon: Landmark,
                tone: 'teal',
              },
              {
                label: 'Customer Receivable (Aana Baaki)',
                value: formatINR(summary.totalReceivable),
                sub: `Vendor Payable (Dena Baaki): ${formatINR(summary.totalPayable)}`,
                icon: CreditCard,
                tone: 'rose',
              },
            ].map((kpi) => (
              <ExecutiveKpiCard
                key={kpi.label}
                label={kpi.label}
                value={kpi.value}
                sub={kpi.sub}
                icon={kpi.icon}
                tone={kpi.tone}
              />
            ))}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-[repeat(auto-fit,minmax(min(100%,320px),1fr))] gap-3.5">
            <div className="crm-saas-card p-3 md:p-4">
              <h3 className="m-0 mb-2.5 text-[15px] font-bold text-ink">Quick Daily Actions</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => openDocCreator('SALES_INVOICE')}
                  className="p-2.5 rounded-xl border border-solid border-blue-500/30 bg-blue-500/10 hover:bg-blue-500/18 text-blue-700 dark:text-blue-400 font-bold text-[13px] cursor-pointer text-left transition-colors"
                >
                  + Sales Tax Invoice
                </button>
                <button
                  type="button"
                  onClick={() => openDocCreator('PURCHASE_BILL')}
                  className="p-2.5 rounded-xl border border-solid border-violet-500/30 bg-violet-500/10 hover:bg-violet-500/18 text-violet-700 dark:text-violet-400 font-bold text-[13px] cursor-pointer text-left transition-colors"
                >
                  + Vendor Purchase Bill
                </button>
                <button
                  type="button"
                  onClick={() => openDocCreator('EXPENSE_VOUCHER')}
                  className="p-2.5 rounded-xl border border-solid border-amber-500/30 bg-amber-500/10 hover:bg-amber-500/18 text-amber-700 dark:text-amber-400 font-bold text-[13px] cursor-pointer text-left transition-colors"
                >
                  + Office / Cloud Expense
                </button>
                <button
                  type="button"
                  onClick={() => handleOpenPaymentModal('RECEIPT')}
                  className="p-2.5 rounded-xl border border-solid border-emerald-500/30 bg-emerald-500/10 hover:bg-emerald-500/18 text-emerald-700 dark:text-emerald-400 font-bold text-[13px] cursor-pointer text-left transition-colors"
                >
                  + Record Payment
                </button>
              </div>
            </div>

            <div className="crm-saas-card p-3 md:p-4">
              <h3 className="m-0 mb-2.5 text-[15px] font-bold text-ink">GST Breakdown ({monthKey})</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-[13px] tabular-nums">
                <div className="bg-raised border border-solid border-line p-3 rounded-xl flex flex-col gap-0.5 text-ink">
                  <div className="text-[11px] font-bold text-muted uppercase tracking-wide mb-1">OUTPUT GST (SALES)</div>
                  <div>CGST: <strong>{formatINR(summary.monthOutputCgst)}</strong></div>
                  <div>SGST: <strong>{formatINR(summary.monthOutputSgst)}</strong></div>
                  <div>IGST: <strong>{formatINR(summary.monthOutputIgst)}</strong></div>
                </div>
                <div className="bg-raised border border-solid border-line p-3 rounded-xl flex flex-col gap-0.5 text-ink">
                  <div className="text-[11px] font-bold text-muted uppercase tracking-wide mb-1">ELIGIBLE INPUT ITC</div>
                  <div>CGST: <strong>{formatINR(summary.monthInputItcCgst)}</strong></div>
                  <div>SGST: <strong>{formatINR(summary.monthInputItcSgst)}</strong></div>
                  <div>IGST: <strong>{formatINR(summary.monthInputItcIgst)}</strong></div>
                </div>
              </div>
              <div className="text-[11.5px] text-muted mt-2.5 tabular-nums">
                Unmatched Bank Entries: <strong className="text-ink">{summary.unmatchedBankCount || 0}</strong> • Vault Documents:{' '}
                <strong className="text-ink">{summary.totalDocumentsCount || 0}</strong>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ================= TAB 2: SALES & INVOICES ================= */}
      {activeTab === 'sales' && (
        <div className="flex flex-col gap-3">
          <UniversalFilterBar
            className="mb-0"
            searchValue={searchText}
            onSearchChange={setSearchText}
            searchPlaceholder="Search invoice no or customer..."
            searchAriaLabel="Search sales invoices"
            primaryAction={canWrite ? {
              label: 'Create Sales Tax Invoice',
              mobileLabel: 'New',
              onClick: () => openDocCreator('SALES_INVOICE')
            } : null}
          />
          {renderDocTable(salesDocs, { side: 'SALES' })}
        </div>
      )}

      {/* ================= TAB 3: CREDIT & DEBIT NOTES ================= */}
      {activeTab === 'notes' && (
        <div className="flex flex-col gap-3">
          <UniversalFilterBar
            className="mb-0"
            searchValue={searchText}
            onSearchChange={setSearchText}
            searchPlaceholder="Search credit/debit note..."
            searchAriaLabel="Search credit and debit notes"
            moreMenuTitle="Create Note"
            actions={canWrite ? (
              <>
                <button
                  type="button"
                  onClick={() => openDocCreator('CREDIT_NOTE')}
                  className="h-9 px-3 rounded-lg border-0 bg-teal-600 hover:bg-teal-700 text-white font-bold text-xs cursor-pointer shadow-xs transition-colors whitespace-nowrap"
                >
                  + Sales Credit Note
                </button>
                <button
                  type="button"
                  onClick={() => openDocCreator('DEBIT_NOTE')}
                  className="crm-saas-btn-primary h-9 border-0 px-3 text-xs cursor-pointer whitespace-nowrap"
                >
                  + Sales Debit Note
                </button>
                <button
                  type="button"
                  onClick={() => openDocCreator('PURCHASE_DEBIT_NOTE')}
                  className="h-9 px-3 rounded-lg border-0 bg-violet-600 hover:bg-violet-700 text-white font-bold text-xs cursor-pointer shadow-xs transition-colors whitespace-nowrap"
                >
                  + Purchase Debit Note
                </button>
              </>
            ) : null}
            mobileMoreItems={canWrite ? [
              { key: 'cn', label: 'Sales Credit Note', icon: Plus, onClick: () => openDocCreator('CREDIT_NOTE') },
              { key: 'dn', label: 'Sales Debit Note', icon: Plus, onClick: () => openDocCreator('DEBIT_NOTE') },
              { key: 'pdn', label: 'Purchase Debit Note', icon: Plus, onClick: () => openDocCreator('PURCHASE_DEBIT_NOTE') }
            ] : null}
          />
          {renderDocTable(noteDocs, { showVendorInv: true, side: 'SALES' })}
        </div>
      )}

      {/* ================= TAB 4: PURCHASE REGISTER ================= */}
      {activeTab === 'purchases' && (
        <div className="flex flex-col gap-3">
          <UniversalFilterBar
            className="mb-0"
            searchValue={searchText}
            onSearchChange={setSearchText}
            searchPlaceholder="Search vendor bill or supplier..."
            searchAriaLabel="Search purchase bills"
            primaryAction={canWrite ? {
              label: 'Record Purchase Bill',
              mobileLabel: 'New',
              onClick: () => openDocCreator('PURCHASE_BILL'),
              className: 'bg-violet-600 hover:bg-violet-700'
            } : null}
          />
          {renderDocTable(purchaseDocs, { showVendorInv: true, showItc: true, side: 'PURCHASE' })}
        </div>
      )}

      {/* ================= TAB 5: EXPENSE REGISTER ================= */}
      {activeTab === 'expenses' && (
        <div className="flex flex-col gap-3">
          <UniversalFilterBar
            className="mb-0"
            searchValue={searchText}
            onSearchChange={setSearchText}
            searchPlaceholder="Search expense category or payee..."
            searchAriaLabel="Search expense vouchers"
            primaryAction={canWrite ? {
              label: 'Record Expense Voucher',
              mobileLabel: 'New',
              onClick: () => openDocCreator('EXPENSE_VOUCHER'),
              className: 'bg-amber-600 hover:bg-amber-700'
            } : null}
          />
          {renderDocTable(expenseDocs, { showVendorInv: true, showItc: true, showExpenseCat: true, side: 'EXPENSE' })}
        </div>
      )}

      {/* ================= TAB 6: PAYMENTS ================= */}
      {activeTab === 'payments' && (
        <div className="flex flex-col gap-3">
          <div className="flex justify-between flex-wrap gap-2.5 items-center">
            <div className="text-[13px] text-muted tabular-nums">
              Customer Receipts &amp; Vendor Payouts ({payments.length} entries)
            </div>
            {canWrite && (
              <div className="flex gap-2 flex-wrap">
                <button
                  type="button"
                  onClick={() => handleOpenPaymentModal('RECEIPT')}
                  className="px-3.5 py-2 rounded-xl border-0 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-[13px] cursor-pointer shadow-xs transition-colors"
                >
                  + Customer Receipt (In)
                </button>
                <button
                  type="button"
                  onClick={() => handleOpenPaymentModal('PAYMENT')}
                  className="px-3.5 py-2 rounded-xl border-0 bg-rose-600 hover:bg-rose-700 text-white font-semibold text-[13px] cursor-pointer shadow-xs transition-colors"
                >
                  + Vendor Payout (Out)
                </button>
              </div>
            )}
          </div>
          <div className={styles.mobileOnly}>
            <FinanceCardList
              emptyText="Abhi koi payment record nahi hai."
              items={payments.map((p) => {
                const cp = p.counterparty_id ? counterpartyMap[p.counterparty_id] : null;
                const isReceipt = p.direction === 'RECEIPT';
                return {
                  key: p.id,
                  title: cp?.display_name || '—',
                  badges: (
                    <>
                      <span className="font-mono text-[10.5px] font-bold px-1.5 py-0.5 rounded bg-raised text-ink border border-solid border-line">
                        {p.payment_number}
                      </span>
                      <span className={`text-[10.5px] font-bold px-1.5 py-0.5 rounded ${isReceipt ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-400' : 'bg-rose-500/12 text-rose-700 dark:text-rose-400'}`}>
                        {p.direction}
                      </span>
                    </>
                  ),
                  statusBadge: <span className={getStatusBadgeClass(p.status)}>{p.status}</span>,
                  subtitle: `${p.payment_mode}${p.reference_utr ? ` • ${p.reference_utr}` : ''}`,
                  metaLeft: formatISTDate(p.payment_date),
                  metaRight: formatINR(p.amount),
                  details: [
                    { label: 'Payment No', value: p.payment_number },
                    { label: 'Date', value: formatISTDate(p.payment_date) },
                    { label: 'Mode', value: p.payment_mode },
                    { label: 'UTR / Ref', value: p.reference_utr || '—' },
                    { label: 'Amount', value: formatINR(p.amount) },
                    ...(Number(p.tds_deducted) > 0 ? [{ label: 'TDS Deducted', value: formatINR(p.tds_deducted) }] : []),
                  ],
                  moreActions: canWrite && p.status !== 'REVERSED' ? [{
                    key: 'reverse',
                    label: 'Reverse Payment',
                    icon: Ban,
                    danger: true,
                    onClick: async () => {
                      if (!(await crmConfirm(`Reverse payment ${p.payment_number}? Linked invoice balances will reopen.`))) return;
                      const res = await reverseFinancePayment({ paymentId: p.id, reason: 'Manual reversal' }, { requestedTenantId: workspace?.tenantId || tenantId });
                      if (!res.success) return notify(res.error, 'error');
                      notify('Payment reversed.', 'success');
                      loadData();
                    },
                  }] : [],
                };
              })}
            />
          </div>

          <div className={`crm-saas-card overflow-x-auto ${styles.desktopOnly}`}>
            <table className="w-full border-collapse text-[13px]">
              <thead>
                <tr className="bg-raised border-b border-solid border-line text-left">
                  <th className="px-3 py-2.5 text-[11px] font-semibold uppercase tracking-wide text-muted">Receipt / Pay No</th>
                  <th className="px-3 py-2.5 text-[11px] font-semibold uppercase tracking-wide text-muted">Date</th>
                  <th className="px-3 py-2.5 text-[11px] font-semibold uppercase tracking-wide text-muted">Type</th>
                  <th className="px-3 py-2.5 text-[11px] font-semibold uppercase tracking-wide text-muted">Party</th>
                  <th className="px-3 py-2.5 text-[11px] font-semibold uppercase tracking-wide text-muted">Mode &amp; UTR</th>
                  <th className="px-3 py-2.5 text-[11px] font-semibold uppercase tracking-wide text-muted text-right">Amount</th>
                  <th className="px-3 py-2.5 text-[11px] font-semibold uppercase tracking-wide text-muted">Status</th>
                  {canWrite && <th className="px-3 py-2.5 text-[11px] font-semibold uppercase tracking-wide text-muted">Action</th>}
                </tr>
              </thead>
              <tbody>
                {payments.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="p-7 text-center text-muted">
                      Abhi koi payment record nahi hai.
                    </td>
                  </tr>
                ) : (
                  payments.map((p) => {
                    const cp = p.counterparty_id ? counterpartyMap[p.counterparty_id] : null;
                    return (
                      <tr key={p.id} className="border-b border-solid border-line hover:bg-raised/60 transition-colors">
                        <td className="px-3 py-2.5 font-bold text-ink tabular-nums">{p.payment_number}</td>
                        <td className="px-3 py-2.5 text-ink whitespace-nowrap tabular-nums">{formatISTDate(p.payment_date)}</td>
                        <td className="px-3 py-2.5">
                          <span
                            className={`text-[11px] font-bold ${
                              p.direction === 'RECEIPT'
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : 'text-rose-700 dark:text-rose-400'
                            }`}
                          >
                            {p.direction}
                          </span>
                        </td>
                        <td className="px-3 py-2.5 text-ink">{cp?.display_name || '—'}</td>
                        <td className="px-3 py-2.5 text-xs text-muted tabular-nums">
                          {p.payment_mode} {p.reference_utr ? `• ${p.reference_utr}` : ''}
                        </td>
                        <td className="px-3 py-2.5 text-right font-bold text-ink tabular-nums">
                          {formatINR(p.amount)}
                          {Number(p.tds_deducted) > 0 && (
                            <div className="text-[11px] font-normal text-muted tabular-nums">
                              TDS: {formatINR(p.tds_deducted)}
                            </div>
                          )}
                        </td>
                        <td className="px-3 py-2.5">
                          <span className={getStatusBadgeClass(p.status)}>{p.status}</span>
                        </td>
                        {canWrite && (
                          <td className="px-3 py-2.5">
                            {p.status !== 'REVERSED' && (
                              <button
                                type="button"
                                onClick={async () => {
                                  if (!(await crmConfirm(`Reverse payment ${p.payment_number}? Linked invoice balances will reopen.`))) return;
                                  const res = await reverseFinancePayment({ paymentId: p.id, reason: 'Manual reversal' }, { requestedTenantId: workspace?.tenantId || tenantId });
                                  if (!res.success) return notify(res.error, 'error');
                                  notify('Payment reversed.', 'success');
                                  loadData();
                                }}
                                className="px-2.5 py-1 rounded-lg border border-solid border-rose-500/35 bg-rose-500/12 hover:bg-rose-500/20 text-rose-700 dark:text-rose-400 text-[11px] font-semibold cursor-pointer transition-colors"
                              >
                                Reverse
                              </button>
                            )}
                          </td>
                        )}
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ================= TAB 7: CUSTOMERS & VENDORS ================= */}
      {activeTab === 'parties' && (
        <div className="flex flex-col gap-3">
          <UniversalFilterBar
            className="mb-0"
            searchValue={searchText}
            onSearchChange={setSearchText}
            searchPlaceholder="Search name, GSTIN, mobile..."
            searchAriaLabel="Search parties"
            filterSheetTitle="Party Type Filter"
            activeFilterCount={partyFilter !== 'ALL' ? 1 : 0}
            onReset={() => { setSearchText(''); setPartyFilter('ALL'); }}
            filters={
              <div className="crm-saas-pill-track flex flex-nowrap overflow-x-auto whitespace-nowrap no-scrollbar max-w-full md:flex-wrap">
                {['ALL', 'CUSTOMER', 'VENDOR'].map((f) => {
                  const active = partyFilter === f;
                  return (
                    <button
                      key={f}
                      type="button"
                      onClick={() => setPartyFilter(f)}
                      className={`shrink-0 px-3 py-1.5 rounded-lg border-0 text-xs cursor-pointer transition-all ${
                        active
                          ? 'bg-surface text-ink font-semibold shadow-xs'
                          : 'bg-transparent text-muted hover:text-ink font-medium'
                      }`}
                    >
                      {f === 'ALL' ? 'All Parties' : f === 'CUSTOMER' ? 'Customers' : 'Vendors'}
                    </button>
                  );
                })}
              </div>
            }
            actions={canWrite ? (
              <button
                type="button"
                disabled={saving}
                onClick={handleImportParties}
                className="h-9 px-3 rounded-lg border border-solid border-teal-500/35 bg-teal-500/12 hover:bg-teal-500/20 text-teal-700 dark:text-teal-400 font-semibold text-xs cursor-pointer disabled:opacity-60 transition-colors whitespace-nowrap"
              >
                Sync from Party Master
              </button>
            ) : null}
            mobileMoreItems={canWrite ? [
              { key: 'sync_parties', label: 'Sync from Party Master', icon: RefreshCw, disabled: saving, onClick: handleImportParties }
            ] : null}
            primaryAction={canWrite ? {
              label: 'Add Customer / Vendor',
              mobileLabel: 'Add',
              onClick: () =>
                setPartyModal({
                  counterparty_type: partyFilter === 'VENDOR' ? 'VENDOR' : 'CUSTOMER',
                  display_name: '',
                  gstin: '',
                  state_code: defaultProfile?.state_code || '03',
                  gst_treatment: 'REGISTERED_REGULAR',
                  phone: '',
                  email: '',
                  billing_address: '',
                      city: '',
                      pincode: '',
                      credit_days: 0,
                      bank_name: '',
                      account_number: '',
                      ifsc_code: '',
                      upi_id: '',
                    })
            } : null}
          />

          <div className={styles.mobileOnly}>
            <FinanceCardList
              emptyText="Koi Customer ya Vendor add nahi hua hai. Naya add karein ya Party Master se sync karein."
              items={filteredParties.map((c) => ({
                key: c.id,
                title: c.display_name,
                badges: (
                  <>
                    <span className="text-[10.5px] font-bold px-1.5 py-0.5 rounded bg-raised text-ink border border-solid border-line">
                      {c.counterparty_type}
                    </span>
                    {c.code && <span className="font-mono text-[10.5px] text-muted">{c.code}</span>}
                  </>
                ),
                subtitle: `${c.gstin || 'Unregistered'}${c.state_name ? ` • ${c.state_name}` : ''}`,
                metaLeft: (
                  <span className={Number(c.receivable) > 0 ? 'text-blue-600 dark:text-blue-400 font-bold' : 'text-muted'}>
                    Recv: {formatINR(c.receivable)}
                  </span>
                ),
                metaRight: (
                  <span className={Number(c.payable) > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-muted'}>
                    Pay: {formatINR(c.payable)}
                  </span>
                ),
                details: [
                  { label: 'GSTIN', value: c.gstin || 'Unregistered' },
                  { label: 'State', value: c.state_code ? `${c.state_code} — ${c.state_name}` : '—' },
                  { label: 'Phone', value: c.phone || '—' },
                  { label: 'Email', value: c.email || '—' },
                  { label: 'Receivable', value: formatINR(c.receivable) },
                  { label: 'Payable', value: formatINR(c.payable) },
                ],
                primaryActions: canWrite ? [{
                  key: 'edit',
                  label: 'Edit Party',
                  icon: Users,
                  tone: 'primary',
                  onClick: () => setPartyModal({ ...c }),
                }] : [],
              }))}
            />
          </div>

          <div className={`crm-saas-card overflow-x-auto ${styles.desktopOnly}`}>
            <table className="w-full border-collapse text-[13px]">
              <thead>
                <tr className="bg-raised border-b border-solid border-line text-left">
                  <th className="px-3 py-2.5 text-[11px] font-semibold uppercase tracking-wide text-muted">Party Name</th>
                  <th className="px-3 py-2.5 text-[11px] font-semibold uppercase tracking-wide text-muted">Type</th>
                  <th className="px-3 py-2.5 text-[11px] font-semibold uppercase tracking-wide text-muted">GSTIN &amp; State</th>
                  <th className="px-3 py-2.5 text-[11px] font-semibold uppercase tracking-wide text-muted">Contact</th>
                  <th className="px-3 py-2.5 text-[11px] font-semibold uppercase tracking-wide text-muted text-right">Receivable</th>
                  <th className="px-3 py-2.5 text-[11px] font-semibold uppercase tracking-wide text-muted text-right">Payable</th>
                  {canWrite && <th className="px-3 py-2.5 text-[11px] font-semibold uppercase tracking-wide text-muted">Edit</th>}
                </tr>
              </thead>
              <tbody>
                {filteredParties.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="p-7 text-center text-muted">
                      Koi Customer ya Vendor add nahi hua hai. Naya add karein ya Party Master se sync karein.
                    </td>
                  </tr>
                ) : (
                  filteredParties.map((c) => (
                    <tr key={c.id} className="border-b border-solid border-line hover:bg-raised/60 transition-colors">
                      <td className="px-3 py-2.5">
                        <div className="font-bold text-ink">{c.display_name}</div>
                        {c.code && <div className="text-[11px] text-muted font-mono tabular-nums">{c.code}</div>}
                      </td>
                      <td className="px-3 py-2.5">
                        <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-raised text-ink border border-solid border-line">
                          {c.counterparty_type}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 text-xs">
                        <div className="font-mono text-ink tabular-nums">{c.gstin || 'Unregistered'}</div>
                        <div className="text-muted tabular-nums">{c.state_code ? `${c.state_code} — ${c.state_name}` : '—'}</div>
                      </td>
                      <td className="px-3 py-2.5 text-xs">
                        <div className="text-ink tabular-nums">{c.phone || '—'}</div>
                        <div className="text-muted">{c.email || ''}</div>
                      </td>
                      <td
                        className={`px-3 py-2.5 text-right font-bold tabular-nums ${
                          Number(c.receivable) > 0 ? 'text-blue-600 dark:text-blue-400' : 'text-muted'
                        }`}
                      >
                        {formatINR(c.receivable)}
                      </td>
                      <td
                        className={`px-3 py-2.5 text-right font-bold tabular-nums ${
                          Number(c.payable) > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-muted'
                        }`}
                      >
                        {formatINR(c.payable)}
                      </td>
                      {canWrite && (
                        <td className="px-3 py-2.5">
                          <button
                            type="button"
                            onClick={() => setPartyModal({ ...c })}
                            className="crm-saas-btn-secondary px-2.5 py-1 rounded-lg border border-solid border-line-strong text-xs cursor-pointer"
                          >
                            Edit
                          </button>
                        </td>
                      )}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ================= TAB 8: BANK RECONCILIATION ================= */}
      {activeTab === 'bank_recon' && (
        <BankReconciliationTab
          tenantId={workspace?.tenantId || tenantId}
          canWrite={canWrite}
          bankAccounts={bankAccounts}
          bankStatements={bankStatements}
          payments={payments}
          onRefresh={loadData}
          notify={notify}
        />
      )}

      {/* ================= TAB 9: DOCUMENTS VAULT ================= */}
      {activeTab === 'documents' && (
        <DocumentsVaultTab
          tenantId={workspace?.tenantId || tenantId}
          canWrite={canWrite}
          attachments={attachments}
          documents={documents}
          onRefresh={loadData}
          notify={notify}
        />
      )}

      {/* ================= TAB 10: CA MONTHLY REPORT ================= */}
      {activeTab === 'ca_report' && (
        <div className="flex flex-col gap-3.5">
          <div className="crm-saas-card p-3 md:p-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="m-0 text-[15px] md:text-base font-extrabold text-ink">CA Monthly GST Filing Pack ({monthKey})</h3>
              <div className="hidden md:block text-[12.5px] text-muted mt-1">
                Is Excel mein 6 clean sheets hain: <strong className="text-ink">GST Summary</strong>,{' '}
                <strong className="text-ink">Sales Register (GSTR-1)</strong>,{' '}
                <strong className="text-ink">Purchase &amp; ITC Register</strong>,{' '}
                <strong className="text-ink">Expenses</strong>, <strong className="text-ink">Outstanding</strong>, aur{' '}
                <strong className="text-ink">Bank Recon</strong>. Bas download karke apne CA ko bhej dein.
              </div>
            </div>
            <div className="flex gap-2 flex-wrap">
              <button
                type="button"
                onClick={() => handleExportCaExcel(monthKey)}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border-0 bg-teal-600 hover:bg-teal-700 text-white font-bold text-[13px] cursor-pointer shadow-xs transition-colors"
              >
                <Download size={16} /> Download {monthKey} CA Excel
              </button>
              <button
                type="button"
                onClick={() => handleExportCaExcel('ALL')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-solid border-teal-500/35 bg-teal-500/10 hover:bg-teal-500/18 text-teal-700 dark:text-teal-400 font-bold text-[13px] cursor-pointer transition-colors"
              >
                Full Year Excel
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 md:grid-cols-[repeat(auto-fit,minmax(min(100%,260px),1fr))] md:gap-3 lux-stagger">
            <ExecutiveKpiCard
              label="GSTR-1 PREP (OUTWARD SALES)"
              value={formatINR(summary.monthSalesTotal)}
              icon={FileText}
              tone="blue"
            >
              <div className="text-xs text-muted mt-0.5 leading-relaxed tabular-nums">
                Taxable: {formatINR(summary.monthSalesTaxable)}
                <br />
                Output CGST: {formatINR(summary.monthOutputCgst)} | SGST: {formatINR(summary.monthOutputSgst)}
                <br />
                Output IGST: {formatINR(summary.monthOutputIgst)}
              </div>
            </ExecutiveKpiCard>
            <ExecutiveKpiCard
              label="GSTR-2B / INPUT ITC (ELIGIBLE ONLY)"
              value={formatINR(summary.totalEligibleItc)}
              icon={Receipt}
              tone="violet"
            >
              <div className="text-xs text-muted mt-0.5 leading-relaxed tabular-nums">
                ITC CGST: {formatINR(summary.monthInputItcCgst)} | SGST: {formatINR(summary.monthInputItcSgst)}
                <br />
                ITC IGST: {formatINR(summary.monthInputItcIgst)}
                <br />
                <em>Ineligible / Pending Review bills are excluded automatically.</em>
              </div>
            </ExecutiveKpiCard>
            <ExecutiveKpiCard
              label="ESTIMATED NET GST PAYABLE (GSTR-3B)"
              value={formatINR(summary.netGstPayable)}
              icon={FileSpreadsheet}
              tone="teal"
              className="col-span-2 md:col-span-1"
            >
              <div className="text-xs text-muted mt-0.5 leading-relaxed tabular-nums">
                Output GST ({formatINR(summary.totalOutputGst)}) − Eligible ITC ({formatINR(summary.totalEligibleItc)}).
                <br />
                <strong className="text-ink">Note:</strong> Final statutory return must always be verified by your CA before portal filing.
              </div>
            </ExecutiveKpiCard>
          </div>
        </div>
      )}

      {/* ================= TAB 11: GST & BANK SETUP ================= */}
      {activeTab === 'setup' && profileForm && (
        <div className="grid grid-cols-1 md:grid-cols-[repeat(auto-fit,minmax(min(100%,360px),1fr))] gap-4">
          <form onSubmit={handleSaveProfile} className="crm-saas-card p-3 md:p-4 flex flex-col gap-3">
            <h3 className="m-0 text-base font-extrabold text-ink">Company GSTIN, Address &amp; Bank Details</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="block text-xs font-semibold text-muted mb-1">Legal Business Name *</label>
                <input
                  required
                  value={profileForm.legal_name || ''}
                  onChange={(e) => setProfileForm({ ...profileForm, legal_name: e.target.value })}
                  className={INPUT_CLS}
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-muted mb-1">Trade Name</label>
                <input
                  value={profileForm.trade_name || ''}
                  onChange={(e) => setProfileForm({ ...profileForm, trade_name: e.target.value })}
                  className={INPUT_CLS}
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-muted mb-1">15-Digit GSTIN</label>
                <input
                  placeholder="e.g. 03ABCDE1234F1Z5"
                  value={profileForm.gstin || ''}
                  onChange={(e) => {
                    const val = e.target.value.toUpperCase();
                    const check = validateGstin(val);
                    setProfileForm({
                      ...profileForm,
                      gstin: val,
                      ...(check.valid && check.stateCode ? { state_code: check.stateCode, state_name: check.stateName, pan: check.pan } : {}),
                    });
                  }}
                  className={`${INPUT_CLS} font-mono tabular-nums`}
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-muted mb-1">PAN</label>
                <input
                  value={profileForm.pan || ''}
                  onChange={(e) => setProfileForm({ ...profileForm, pan: e.target.value.toUpperCase() })}
                  className={`${INPUT_CLS} font-mono`}
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-muted mb-1">State *</label>
                <select
                  value={profileForm.state_code || '03'}
                  onChange={(e) => setProfileForm({ ...profileForm, state_code: e.target.value, state_name: STATE_BY_CODE[e.target.value] || '' })}
                  className={INPUT_CLS}
                >
                  {INDIAN_STATES.map((s) => (
                    <option key={s.code} value={s.code}>{s.code} — {s.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-muted mb-1">Registration Type</label>
                <select
                  value={profileForm.registration_type || 'REGULAR'}
                  onChange={(e) => setProfileForm({ ...profileForm, registration_type: e.target.value })}
                  className={INPUT_CLS}
                >
                  <option value="REGULAR">Regular GST</option>
                  <option value="COMPOSITION">Composition Scheme</option>
                  <option value="UNREGISTERED">Unregistered</option>
                  <option value="SEZ">SEZ</option>
                </select>
              </div>
              <div className="col-span-full">
                <label className="block text-xs font-semibold text-muted mb-1">Registered Address</label>
                <input
                  value={profileForm.address_line || ''}
                  onChange={(e) => setProfileForm({ ...profileForm, address_line: e.target.value })}
                  className={INPUT_CLS}
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-muted mb-1">City</label>
                <input
                  value={profileForm.city || ''}
                  onChange={(e) => setProfileForm({ ...profileForm, city: e.target.value })}
                  className={INPUT_CLS}
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-muted mb-1">PIN Code</label>
                <input
                  value={profileForm.pincode || ''}
                  onChange={(e) => setProfileForm({ ...profileForm, pincode: e.target.value })}
                  className={`${INPUT_CLS} tabular-nums`}
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-muted mb-1">Bank Name</label>
                <input
                  value={profileForm.bank_name || ''}
                  onChange={(e) => setProfileForm({ ...profileForm, bank_name: e.target.value })}
                  className={INPUT_CLS}
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-muted mb-1">Account Holder Name</label>
                <input
                  value={profileForm.account_holder || ''}
                  onChange={(e) => setProfileForm({ ...profileForm, account_holder: e.target.value })}
                  className={INPUT_CLS}
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-muted mb-1">Bank Account No</label>
                <input
                  value={profileForm.account_number || ''}
                  onChange={(e) => setProfileForm({ ...profileForm, account_number: e.target.value })}
                  className={`${INPUT_CLS} font-mono tabular-nums`}
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-muted mb-1">IFSC Code</label>
                <input
                  value={profileForm.ifsc_code || ''}
                  onChange={(e) => setProfileForm({ ...profileForm, ifsc_code: e.target.value.toUpperCase() })}
                  className={`${INPUT_CLS} font-mono`}
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-muted mb-1">UPI ID (Printed on Invoice)</label>
                <input
                  value={profileForm.upi_id || ''}
                  onChange={(e) => setProfileForm({ ...profileForm, upi_id: e.target.value })}
                  className={INPUT_CLS}
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-muted mb-1">Invoice Prefix (e.g. SPC / INV)</label>
                <input
                  value={profileForm.invoice_prefix || 'INV'}
                  onChange={(e) => setProfileForm({ ...profileForm, invoice_prefix: e.target.value.toUpperCase() })}
                  className={`${INPUT_CLS} font-mono`}
                />
              </div>
            </div>
            {canWrite && (
              <button
                disabled={saving}
                type="submit"
                className="inline-flex items-center gap-1.5 self-start px-4 py-2.5 rounded-xl border-0 bg-teal-600 hover:bg-teal-700 text-white font-bold text-[13px] cursor-pointer shadow-xs disabled:opacity-60 transition-colors"
              >
                <CheckCircle2 size={15} />
                {saving ? 'Saving...' : 'Save GSTIN & Bank Profile'}
              </button>
            )}
          </form>

          {/* HSN / SAC Tax Master */}
          <div className="crm-saas-card p-3 md:p-4 flex flex-col gap-3">
            <h3 className="m-0 text-[15px] md:text-base font-extrabold text-ink">HSN / SAC &amp; Variable GST Rates</h3>
            {canWrite && (
              <form onSubmit={handleSaveTaxCode} className="grid grid-cols-2 md:grid-cols-[85px_100px_1fr_85px_auto] gap-2 md:gap-1.5 items-center">
                <select
                  value={taxForm.code_type}
                  onChange={(e) => setTaxForm({ ...taxForm, code_type: e.target.value, supply_type: e.target.value === 'HSN' ? 'GOODS' : 'SERVICES' })}
                  className={`${INPUT_CLS} min-w-0`}
                >
                  <option value="SAC">SAC</option>
                  <option value="HSN">HSN</option>
                </select>
                <input
                  required
                  placeholder="Code"
                  value={taxForm.code}
                  onChange={(e) => setTaxForm({ ...taxForm, code: e.target.value })}
                  className={`${INPUT_CLS} min-w-0 font-mono tabular-nums`}
                />
                <input
                  required
                  placeholder="Service / Item description"
                  value={taxForm.description}
                  onChange={(e) => setTaxForm({ ...taxForm, description: e.target.value })}
                  className={`${INPUT_CLS} col-span-2 md:col-span-1 min-w-0`}
                />
                <select
                  value={taxForm.gst_rate}
                  onChange={(e) => setTaxForm({ ...taxForm, gst_rate: Number(e.target.value) })}
                  className={`${INPUT_CLS} min-w-0 tabular-nums`}
                >
                  {GST_RATES.map((r) => <option key={r} value={r}>{r}%</option>)}
                </select>
                <button
                  disabled={saving}
                  type="submit"
                  className="crm-saas-btn-primary border-0 px-3 py-2 text-[13px] cursor-pointer disabled:opacity-60"
                >
                  Add
                </button>
              </form>
            )}
            <div className="min-w-0 overflow-hidden border border-solid border-line rounded-xl">
              <WorkspaceDataTable compact id="finance-gst-tax-codes" label="GST tax codes" columns={[
                ['code', 'Code', 130, 100],
                ['description', 'Description', 240, 160],
                ['rate', 'GST %', 84, 70, 'right'],
              ]}>
                <tbody>
                  {taxCodes.map((tc) => (
                    <tr key={tc.id} className="border-b border-solid border-line hover:bg-raised/60 transition-colors">
                      <td className="p-2 font-mono font-bold text-ink tabular-nums">{tc.code_type} {tc.code}</td>
                      <td className="p-2 text-ink">{tc.description}</td>
                      <td className="p-2 text-right font-bold text-ink tabular-nums">{Number(tc.gst_rate)}%</td>
                    </tr>
                  ))}
                </tbody>
              </WorkspaceDataTable>
            </div>
          </div>
        </div>
      )}

      {/* ================= MODAL: CREATE DOCUMENT ================= */}
      {docModalType && docForm && (
        <div
          className="crm-saas-modal-backdrop z-[9990]"
          onClick={() => setDocModalType(null)}
        >
          <div
            className="crm-saas-modal w-full max-w-[960px] max-h-[92vh] overflow-hidden flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-3.5 py-3 md:px-5 md:py-3.5 bg-surface border-b border-solid border-line flex justify-between items-center">
              <strong className="text-[15px] font-bold text-ink">New {DOC_TYPE_META[docModalType]?.label}</strong>
              <button
                type="button"
                onClick={() => setDocModalType(null)}
                className="crm-saas-btn-secondary inline-flex items-center justify-center p-1.5 border border-solid border-line-strong text-muted hover:text-ink cursor-pointer"
                title="Close"
              >
                <X size={16} />
              </button>
            </div>

            <div className="p-3.5 md:p-5 overflow-y-auto flex flex-col gap-3.5">
              <div className="grid grid-cols-1 md:grid-cols-[repeat(auto-fit,minmax(min(100%,200px),1fr))] gap-2.5">
                <div className="col-span-full md:col-span-2">
                  <label className="block text-xs font-semibold text-muted mb-1">
                    {DOC_TYPE_META[docModalType]?.side === 'SALES'
                      ? 'Customer (Search Party or Walk-in Name) *'
                      : DOC_TYPE_META[docModalType]?.side === 'PURCHASE'
                        ? 'Vendor (Search Registered Supplier) *'
                        : 'Vendor / Payee (Optional)'}
                  </label>
                  <SearchablePartyInput
                    value={docForm.counterparty_name_snapshot || ''}
                    selectedId={docForm.counterparty_id}
                    parties={counterparties}
                    onChangeText={(text) =>
                      setDocForm({
                        ...docForm,
                        counterparty_id: '',
                        counterparty_name_snapshot: text,
                        counterparty_gstin_snapshot: '',
                      })
                    }
                    onSelectParty={(cp) =>
                      setDocForm({
                        ...docForm,
                        counterparty_id: cp.id,
                        counterparty_name_snapshot: cp.display_name,
                        counterparty_gstin_snapshot: cp.gstin || '',
                        place_of_supply_state_code: cp.state_code || docForm.place_of_supply_state_code,
                      })
                    }
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-muted mb-1">Document Date *</label>
                  <input
                    type="date"
                    value={docForm.doc_date}
                    onChange={(e) => setDocForm({ ...docForm, doc_date: e.target.value })}
                    className={`${INPUT_CLS} tabular-nums`}
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-muted mb-1">Place of Supply (State)</label>
                  <select
                    value={docForm.place_of_supply_state_code}
                    onChange={(e) => setDocForm({ ...docForm, place_of_supply_state_code: e.target.value })}
                    className={INPUT_CLS}
                  >
                    {INDIAN_STATES.map((s) => (
                      <option key={s.code} value={s.code}>{s.code} — {s.name}</option>
                    ))}
                  </select>
                </div>

                {['PURCHASE_BILL', 'PURCHASE_DEBIT_NOTE', 'PURCHASE_CREDIT_NOTE', 'EXPENSE_VOUCHER'].includes(docModalType) && (
                  <div>
                    <label className="block text-xs font-semibold text-muted mb-1">Vendor Invoice / Bill No</label>
                    <input
                      placeholder="Supplier's bill number"
                      value={docForm.vendor_invoice_number}
                      onChange={(e) => setDocForm({ ...docForm, vendor_invoice_number: e.target.value })}
                      className={`${INPUT_CLS} font-mono tabular-nums`}
                    />
                  </div>
                )}

                {docModalType === 'EXPENSE_VOUCHER' && (
                  <div>
                    <label className="block text-xs font-semibold text-muted mb-1">Expense Category</label>
                    <select
                      value={docForm.expense_category}
                      onChange={(e) => setDocForm({ ...docForm, expense_category: e.target.value })}
                      className={INPUT_CLS}
                    >
                      {EXPENSE_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
                    </select>
                  </div>
                )}

                {['CREDIT_NOTE', 'DEBIT_NOTE', 'PURCHASE_DEBIT_NOTE', 'PURCHASE_CREDIT_NOTE'].includes(docModalType) && (
                  <div>
                    <label className="block text-xs font-semibold text-muted mb-1">Linked Original Invoice (Optional)</label>
                    <select
                      value={docForm.original_document_id}
                      onChange={(e) => setDocForm({ ...docForm, original_document_id: e.target.value })}
                      className={INPUT_CLS}
                    >
                      <option value="">None</option>
                      {documents.filter((d) => ['SALES_INVOICE', 'PURCHASE_BILL'].includes(d.doc_type)).map((d) => (
                        <option key={d.id} value={d.id}>{d.doc_number} — {d.counterparty_name_snapshot}</option>
                      ))}
                    </select>
                  </div>
                )}

                {['PURCHASE_BILL', 'EXPENSE_VOUCHER'].includes(docModalType) && (
                  <div>
                    <label className="block text-xs font-semibold text-muted mb-1">ITC Eligibility</label>
                    <select
                      value={docForm.itc_eligibility}
                      onChange={(e) => setDocForm({ ...docForm, itc_eligibility: e.target.value })}
                      className={INPUT_CLS}
                    >
                      <option value="ELIGIBLE">Eligible for ITC</option>
                      <option value="PENDING_REVIEW">Pending CA Review</option>
                      <option value="INELIGIBLE">Ineligible (No ITC)</option>
                      <option value="BLOCKED_SEC_17_5">Blocked u/s 17(5)</option>
                    </select>
                  </div>
                )}
              </div>

              {/* Line Items */}
              <div>
                <div className="flex justify-between items-center mb-1.5">
                  <strong className="text-[13px] text-ink">Line Items</strong>
                  <button
                    type="button"
                    onClick={() => setDocForm({ ...docForm, lines: [...docForm.lines, EMPTY_LINE()] })}
                    className="px-2.5 py-1 rounded-lg border border-solid border-accent/35 bg-accent/10 hover:bg-accent/18 text-accent text-xs font-semibold cursor-pointer transition-colors"
                  >
                    + Add Line
                  </button>
                </div>
                <div className="overflow-x-auto border border-solid border-line rounded-xl">
                  <table className="w-full border-collapse text-xs">
                    <thead>
                      <tr className="bg-raised border-b border-solid border-line text-left">
                        <th className="p-2 text-[11px] font-semibold uppercase tracking-wide text-muted">Item / Service *</th>
                        <th className="p-2 text-[11px] font-semibold uppercase tracking-wide text-muted w-[105px]">HSN/SAC</th>
                        <th className="p-2 text-[11px] font-semibold uppercase tracking-wide text-muted w-[74px]">Qty</th>
                        <th className="p-2 text-[11px] font-semibold uppercase tracking-wide text-muted w-[112px]">Rate (₹)</th>
                        <th className="p-2 text-[11px] font-semibold uppercase tracking-wide text-muted w-[88px]">GST %</th>
                        <th className="p-2 text-[11px] font-semibold uppercase tracking-wide text-muted w-[108px] text-right">Line Total</th>
                        <th className="p-2 w-[36px]"></th>
                      </tr>
                    </thead>
                    <tbody>
                      {docForm.lines.map((line, idx) => {
                        const calcLine = liveTotals?.lines?.[idx];
                        return (
                          <tr key={idx} className="border-b border-solid border-line">
                            <td className="p-1.5">
                              <SearchableCatalogInput
                                value={line.item_name}
                                items={catalogItems}
                                placeholder="Search product / service (Name, SKU, HSN)..."
                                onChangeText={(text) => {
                                  const next = [...docForm.lines];
                                  next[idx] = { ...next[idx], item_name: text };
                                  setDocForm({ ...docForm, lines: next });
                                }}
                                onSelectItem={(picked) => {
                                  const next = [...docForm.lines];
                                  next[idx] = {
                                    ...next[idx],
                                    item_name: picked.name,
                                    description: picked.description || next[idx].description,
                                    hsn_sac_code: picked.hsn_sac_code || next[idx].hsn_sac_code,
                                    uom: picked.uom || next[idx].uom || 'NOS',
                                    unit_price: picked.unit_price,
                                    gst_rate: picked.gst_rate,
                                  };
                                  setDocForm({ ...docForm, lines: next });
                                }}
                              />
                            </td>
                            <td className="p-1.5">
                              <input
                                list="spc-tax-codes-datalist"
                                value={line.hsn_sac_code}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  const matched = taxCodes.find((t) => t.code === val);
                                  const next = [...docForm.lines];
                                  next[idx] = { ...next[idx], hsn_sac_code: val, ...(matched ? { gst_rate: Number(matched.gst_rate) } : {}) };
                                  setDocForm({ ...docForm, lines: next });
                                }}
                                className={`${INPUT_CLS} font-mono tabular-nums`}
                              />
                            </td>
                            <td className="p-1.5">
                              <input
                                type="number"
                                step="0.01"
                                min="0"
                                value={line.quantity}
                                onChange={(e) => {
                                  const next = [...docForm.lines];
                                  next[idx] = { ...next[idx], quantity: e.target.value };
                                  setDocForm({ ...docForm, lines: next });
                                }}
                                className={`${INPUT_CLS} tabular-nums`}
                              />
                            </td>
                            <td className="p-1.5">
                              <input
                                type="number"
                                step="0.01"
                                min="0"
                                value={line.unit_price}
                                onChange={(e) => {
                                  const next = [...docForm.lines];
                                  next[idx] = { ...next[idx], unit_price: e.target.value };
                                  setDocForm({ ...docForm, lines: next });
                                }}
                                className={`${INPUT_CLS} tabular-nums`}
                              />
                            </td>
                            <td className="p-1.5">
                              <select
                                value={line.gst_rate}
                                onChange={(e) => {
                                  const next = [...docForm.lines];
                                  next[idx] = { ...next[idx], gst_rate: Number(e.target.value) };
                                  setDocForm({ ...docForm, lines: next });
                                }}
                                className={`${INPUT_CLS} tabular-nums`}
                              >
                                {GST_RATES.map((r) => <option key={r} value={r}>{r}%</option>)}
                              </select>
                            </td>
                            <td className="p-1.5 text-right font-bold text-ink tabular-nums">
                              {formatINR(calcLine?.line_total || 0)}
                            </td>
                            <td className="p-1.5">
                              {docForm.lines.length > 1 && (
                                <button
                                  type="button"
                                  onClick={() => setDocForm({ ...docForm, lines: docForm.lines.filter((_, i) => i !== idx) })}
                                  className="border-0 bg-transparent text-rose-600 dark:text-rose-400 hover:text-rose-700 cursor-pointer p-1 inline-flex items-center justify-center"
                                  title="Remove Line"
                                >
                                  <Trash2 size={14} />
                                </button>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                  <datalist id="spc-tax-codes-datalist">
                    {taxCodes.map((t) => (
                      <option key={t.id} value={t.code}>{t.description} ({t.gst_rate}%)</option>
                    ))}
                  </datalist>
                </div>
              </div>

              {/* Notes & Totals Preview */}
              <div className="grid grid-cols-1 md:grid-cols-[1.2fr_1fr] gap-3.5">
                <div className="flex flex-col gap-2">
                  <input
                    placeholder="E-Way Bill No (Optional, for Goods > ₹50,000)"
                    value={docForm.eway_bill_no}
                    onChange={(e) => setDocForm({ ...docForm, eway_bill_no: e.target.value })}
                    className={`${INPUT_CLS} font-mono tabular-nums`}
                  />
                  <textarea
                    rows={3}
                    placeholder="Notes / Remarks"
                    value={docForm.notes}
                    onChange={(e) => setDocForm({ ...docForm, notes: e.target.value })}
                    className={INPUT_CLS}
                  />
                </div>
                <div className="bg-raised border border-solid border-line-strong rounded-xl p-3.5 text-[13px] text-ink tabular-nums">
                  <div className="text-[11px] font-bold text-teal-700 dark:text-teal-400 uppercase tracking-wide mb-1.5">
                    AUTO TAX MODE: {liveTotals?.tax_regime?.replace(/_/g, ' ')}
                  </div>
                  <div className="flex justify-between py-0.5">
                    <span className="text-muted">Taxable Value:</span>
                    <strong>{formatINR(liveTotals?.taxable_amount)}</strong>
                  </div>
                  {Number(liveTotals?.cgst_amount) > 0 && (
                    <div className="flex justify-between py-0.5">
                      <span className="text-muted">CGST:</span>
                      <span>{formatINR(liveTotals?.cgst_amount)}</span>
                    </div>
                  )}
                  {Number(liveTotals?.sgst_amount) > 0 && (
                    <div className="flex justify-between py-0.5">
                      <span className="text-muted">SGST:</span>
                      <span>{formatINR(liveTotals?.sgst_amount)}</span>
                    </div>
                  )}
                  {Number(liveTotals?.igst_amount) > 0 && (
                    <div className="flex justify-between py-0.5">
                      <span className="text-muted">IGST:</span>
                      <span>{formatINR(liveTotals?.igst_amount)}</span>
                    </div>
                  )}
                  <div className="flex justify-between mt-2 pt-2 border-t-2 border-solid border-line-strong text-base font-extrabold text-ink">
                    <span>Grand Total:</span>
                    <span>{formatINR(liveTotals?.total_amount)}</span>
                  </div>
                </div>
              </div>
            </div>

            <div className="px-3.5 py-3 md:px-5 md:py-3 border-t border-solid border-line bg-surface flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={() => setDocModalType(null)}
                className="crm-saas-btn-secondary border border-solid border-line-strong px-3.5 py-2 text-[13px] cursor-pointer"
              >
                Cancel
              </button>
              <button
                disabled={saving}
                type="button"
                onClick={() => handleSaveDocument('DRAFT')}
                className="crm-saas-btn-secondary border border-solid border-line-strong bg-raised px-3.5 py-2 text-[13px] cursor-pointer disabled:opacity-60"
              >
                Save as Draft
              </button>
              <button
                disabled={saving}
                type="button"
                onClick={() => handleSaveDocument('POSTED')}
                className="px-4 py-2 rounded-xl border-0 bg-teal-600 hover:bg-teal-700 text-white font-bold text-[13px] cursor-pointer shadow-xs disabled:opacity-60 transition-colors"
              >
                {saving ? 'Posting...' : 'Finalize & Post'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================= MODAL: RECORD PAYMENT ================= */}
      {paymentModal && (
        <div
          className="crm-saas-modal-backdrop z-[9990]"
          onClick={() => setPaymentModal(null)}
        >
          <form
            onSubmit={handleSavePayment}
            className="crm-saas-modal w-full max-w-[520px] p-5 flex flex-col gap-2.5"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="m-0 mb-1 text-base font-extrabold text-ink">
              {paymentModal.direction === 'RECEIPT' ? 'Record Customer Payment (Receipt)' : 'Record Vendor Payment (Payout)'}
            </h3>
            <select
              value={paymentModal.counterparty_id}
              onChange={(e) => setPaymentModal({ ...paymentModal, counterparty_id: e.target.value })}
              className={INPUT_CLS}
            >
              <option value="">-- Select Customer / Vendor --</option>
              {counterparties.map((c) => <option key={c.id} value={c.id}>{c.display_name}</option>)}
            </select>
            <select
              value={paymentModal.document_id}
              onChange={(e) => setPaymentModal({ ...paymentModal, document_id: e.target.value })}
              className={INPUT_CLS}
            >
              <option value="">-- Link Against Open Invoice / Bill (Optional) --</option>
              {documents.filter((d) => Number(d.balance_amount) > 0 && !['DRAFT', 'CANCELLED', 'REVERSED'].includes(d.status)).map((d) => (
                <option key={d.id} value={d.id}>{d.doc_number} • {d.counterparty_name_snapshot} (Due: {formatINR(d.balance_amount)})</option>
              ))}
            </select>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input
                required
                type="date"
                value={paymentModal.payment_date}
                onChange={(e) => setPaymentModal({ ...paymentModal, payment_date: e.target.value })}
                className={`${INPUT_CLS} tabular-nums`}
              />
              <select
                value={paymentModal.payment_mode}
                onChange={(e) => setPaymentModal({ ...paymentModal, payment_mode: e.target.value })}
                className={INPUT_CLS}
              >
                <option value="UPI">UPI</option>
                <option value="BANK_TRANSFER">Bank Transfer</option>
                <option value="NEFT_RTGS">NEFT / RTGS</option>
                <option value="IMPS">IMPS</option>
                <option value="CASH">Cash</option>
                <option value="CHEQUE">Cheque</option>
                <option value="CARD">Card</option>
              </select>
              <input
                required
                type="number"
                step="0.01"
                min="0.01"
                placeholder="Amount (₹)"
                value={paymentModal.amount}
                onChange={(e) => setPaymentModal({ ...paymentModal, amount: e.target.value })}
                className={`${INPUT_CLS} tabular-nums`}
              />
              <input
                type="number"
                step="0.01"
                min="0"
                placeholder="TDS Deducted (₹)"
                value={paymentModal.tds_deducted}
                onChange={(e) => setPaymentModal({ ...paymentModal, tds_deducted: e.target.value })}
                className={`${INPUT_CLS} tabular-nums`}
              />
            </div>
            <input
              placeholder="UTR / Transaction Reference No (Optional)"
              value={paymentModal.reference_utr}
              onChange={(e) => setPaymentModal({ ...paymentModal, reference_utr: e.target.value })}
              className={`${INPUT_CLS} font-mono tabular-nums`}
            />
            <select
              value={paymentModal.bank_account_id}
              onChange={(e) => setPaymentModal({ ...paymentModal, bank_account_id: e.target.value })}
              className={INPUT_CLS}
            >
              <option value="">-- Select Bank Account (Optional) --</option>
              {bankAccounts.map((b) => <option key={b.id} value={b.id}>{b.account_name} ({b.bank_name})</option>)}
            </select>
            <input
              placeholder="Notes"
              value={paymentModal.notes}
              onChange={(e) => setPaymentModal({ ...paymentModal, notes: e.target.value })}
              className={INPUT_CLS}
            />
            <div className="flex justify-end gap-2 mt-1.5">
              <button
                type="button"
                onClick={() => setPaymentModal(null)}
                className="crm-saas-btn-secondary border border-solid border-line-strong px-3.5 py-2 text-[13px] cursor-pointer"
              >
                Cancel
              </button>
              <button
                disabled={saving}
                type="submit"
                className="px-4 py-2 rounded-xl border-0 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-[13px] cursor-pointer shadow-xs disabled:opacity-60 transition-colors"
              >
                {saving ? 'Saving...' : 'Save Payment'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ================= MODAL: ADD / EDIT CUSTOMER OR VENDOR ================= */}
      {partyModal && (
        <div
          className="crm-saas-modal-backdrop z-[9990]"
          onClick={() => setPartyModal(null)}
        >
          <form
            onSubmit={handleSaveParty}
            className="crm-saas-modal w-full max-w-[620px] p-5 flex flex-col gap-2.5"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="m-0 mb-1 text-base font-extrabold text-ink">
              {partyModal.id ? 'Edit Customer / Vendor' : 'Add Customer / Vendor'}
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <select
                value={partyModal.counterparty_type}
                onChange={(e) => setPartyModal({ ...partyModal, counterparty_type: e.target.value })}
                className={INPUT_CLS}
              >
                <option value="CUSTOMER">Customer</option>
                <option value="VENDOR">Vendor / Supplier</option>
                <option value="BOTH">Both (Customer &amp; Vendor)</option>
              </select>
              <input
                required
                placeholder="Firm / Party Name *"
                value={partyModal.display_name || ''}
                onChange={(e) => setPartyModal({ ...partyModal, display_name: e.target.value })}
                className={INPUT_CLS}
              />
              <input
                placeholder="15-Digit GSTIN (Optional)"
                value={partyModal.gstin || ''}
                onChange={(e) => {
                  const v = e.target.value.toUpperCase();
                  const c = validateGstin(v);
                  setPartyModal({
                    ...partyModal,
                    gstin: v,
                    ...(c.valid && c.stateCode ? { state_code: c.stateCode, state_name: c.stateName, pan: c.pan, gst_treatment: 'REGISTERED_REGULAR' } : {}),
                  });
                }}
                className={`${INPUT_CLS} font-mono tabular-nums`}
              />
              <select
                value={partyModal.state_code || '03'}
                onChange={(e) => setPartyModal({ ...partyModal, state_code: e.target.value, state_name: STATE_BY_CODE[e.target.value] || '' })}
                className={INPUT_CLS}
              >
                {INDIAN_STATES.map((s) => <option key={s.code} value={s.code}>{s.code} — {s.name}</option>)}
              </select>
              <input
                placeholder="Phone / Mobile"
                value={partyModal.phone || ''}
                onChange={(e) => setPartyModal({ ...partyModal, phone: e.target.value })}
                className={`${INPUT_CLS} tabular-nums`}
              />
              <input
                placeholder="Email"
                value={partyModal.email || ''}
                onChange={(e) => setPartyModal({ ...partyModal, email: e.target.value })}
                className={INPUT_CLS}
              />
              <input
                placeholder="Billing Address"
                value={partyModal.billing_address || ''}
                onChange={(e) => setPartyModal({ ...partyModal, billing_address: e.target.value })}
                className={`${INPUT_CLS} col-span-full`}
              />
              <input
                placeholder="Bank Name (For Vendors)"
                value={partyModal.bank_name || ''}
                onChange={(e) => setPartyModal({ ...partyModal, bank_name: e.target.value })}
                className={INPUT_CLS}
              />
              <input
                placeholder="Bank A/C No or UPI ID"
                value={partyModal.account_number || ''}
                onChange={(e) => setPartyModal({ ...partyModal, account_number: e.target.value })}
                className={`${INPUT_CLS} font-mono tabular-nums`}
              />
            </div>
            <div className="flex justify-end gap-2 mt-1.5">
              <button
                type="button"
                onClick={() => setPartyModal(null)}
                className="crm-saas-btn-secondary border border-solid border-line-strong px-3.5 py-2 text-[13px] cursor-pointer"
              >
                Cancel
              </button>
              <button
                disabled={saving}
                type="submit"
                className="crm-saas-btn-primary border-0 px-4 py-2 text-[13px] cursor-pointer disabled:opacity-60"
              >
                {saving ? 'Saving...' : 'Save Party'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ================= MODAL: A4 PRINTABLE GST TAX INVOICE ================= */}
      {printDoc && (
        <TaxInvoicePrintModal
          document={printDoc}
          gstinProfile={profileMap[printDoc.gstin_profile_id] || defaultProfile}
          counterparty={printDoc.counterparty_id ? counterpartyMap[printDoc.counterparty_id] : null}
          onClose={() => setPrintDoc(null)}
        />
      )}
    </div>
  );
}
