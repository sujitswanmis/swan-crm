'use client';

import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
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
import {
  readFinanceLocalSnapshot,
  saveFinanceLocalSnapshot,
  applyFinanceWorkspaceDelta,
  computeFinanceDerivedState,
} from '@/utils/financeGstLocalDb';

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

const cardStyle = {
  background: '#ffffff',
  border: '1px solid #e2e8f0',
  borderRadius: 12,
  padding: 16,
};

const inputStyle = {
  width: '100%',
  padding: '8px 10px',
  borderRadius: 8,
  border: '1px solid #cbd5e1',
  fontSize: 13,
  background: '#fff',
};

const statusBadgeStyle = (status) => {
  const map = {
    PAID: { bg: '#dcfce7', color: '#166534' },
    POSTED: { bg: '#dbeafe', color: '#1e40af' },
    PARTIALLY_PAID: { bg: '#fef3c7', color: '#92400e' },
    DRAFT: { bg: '#f1f5f9', color: '#475569' },
    REVERSED: { bg: '#fee2e2', color: '#991b1b' },
    CANCELLED: { bg: '#fee2e2', color: '#991b1b' },
  };
  const c = map[status] || { bg: '#f1f5f9', color: '#334155' };
  return {
    display: 'inline-block',
    padding: '2px 8px',
    borderRadius: 999,
    fontSize: 11,
    fontWeight: 700,
    background: c.bg,
    color: c.color,
  };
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
    <div style={{ position: 'relative', width: '100%' }}>
      <Search size={13} style={{ position: 'absolute', left: 9, top: '50%', transform: 'translateY(-50%)', color: '#64748b', pointerEvents: 'none' }} />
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
        style={{ ...inputStyle, paddingLeft: 28, paddingRight: value ? 26 : 10 }}
      />
      {value && (
        <button
          type="button"
          onMouseDown={(e) => {
            e.preventDefault();
            onChangeText('');
            inputRef.current?.focus();
          }}
          style={{ position: 'absolute', right: 6, top: '50%', transform: 'translateY(-50%)', border: 'none', background: 'transparent', color: '#94a3b8', cursor: 'pointer', padding: 2 }}
          title="Clear"
        >
          <X size={13} />
        </button>
      )}

      {open && rect && (
        <div
          style={{
            position: 'fixed',
            left: rect.left,
            top: rect.top,
            bottom: rect.bottom,
            width: Math.min(rect.width, window.innerWidth - rect.left - 16),
            maxHeight: rect.maxHeight,
            overflowY: 'auto',
            background: '#ffffff',
            border: '1px solid #cbd5e1',
            borderRadius: 10,
            boxShadow: '0 14px 36px rgba(15, 23, 42, 0.22)',
            zIndex: 10050,
          }}
        >
          {filtered.length === 0 ? (
            <div style={{ padding: '10px 12px', fontSize: 12, color: '#64748b' }}>
              No saved item matched &ldquo;{value}&rdquo; — keep typing to use as a custom item.
            </div>
          ) : (
            filtered.map((it, i) => {
              const isHi = i === highlightIdx;
              const badge =
                it.source === 'PRODUCT_LIST'
                  ? { text: 'Product', bg: '#dcfce7', color: '#166534' }
                  : it.source === 'SAAS_CATALOG'
                    ? { text: 'SaaS', bg: '#dbeafe', color: '#1d4ed8' }
                    : { text: 'Recent', bg: '#fef3c7', color: '#92400e' };
              return (
                <div
                  key={it.key}
                  onMouseEnter={() => setHighlightIdx(i)}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    handlePick(it);
                  }}
                  style={{
                    padding: '8px 11px',
                    cursor: 'pointer',
                    background: isHi ? '#eff6ff' : '#ffffff',
                    borderBottom: '1px solid #f1f5f9',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 8,
                  }}
                >
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: 12.5, fontWeight: 700, color: '#0f172a', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {it.name}
                    </div>
                    <div style={{ fontSize: 11, color: '#64748b', display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', marginTop: 2 }}>
                      <span style={{ padding: '1px 6px', borderRadius: 999, fontSize: 10, fontWeight: 700, background: badge.bg, color: badge.color }}>
                        {badge.text}
                      </span>
                      {it.sku && <span style={{ fontFamily: 'monospace' }}>{it.sku}</span>}
                      {it.hsn_sac_code && <span>HSN/SAC: {it.hsn_sac_code}</span>}
                    </div>
                  </div>
                  <div style={{ textAlign: 'right', whiteSpace: 'nowrap', flexShrink: 0 }}>
                    <div style={{ fontSize: 12.5, fontWeight: 800, color: '#0f766e' }}>₹{Number(it.unit_price || 0).toLocaleString('en-IN')}</div>
                    <div style={{ fontSize: 10.5, color: '#64748b' }}>{it.gst_rate}% GST • {it.uom || 'NOS'}</div>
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
    <div style={{ position: 'relative', width: '100%' }}>
      <Search size={13} style={{ position: 'absolute', left: 9, top: '50%', transform: 'translateY(-50%)', color: selectedId ? '#0f766e' : '#64748b', pointerEvents: 'none' }} />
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
        style={{
          ...inputStyle,
          paddingLeft: 28,
          paddingRight: value ? 26 : 10,
          borderColor: selectedId ? '#0f766e' : '#cbd5e1',
        }}
      />
      {value && (
        <button
          type="button"
          onMouseDown={(e) => {
            e.preventDefault();
            onChangeText('');
            inputRef.current?.focus();
          }}
          style={{ position: 'absolute', right: 6, top: '50%', transform: 'translateY(-50%)', border: 'none', background: 'transparent', color: '#94a3b8', cursor: 'pointer', padding: 2 }}
          title="Clear"
        >
          <X size={13} />
        </button>
      )}

      {open && rect && (
        <div
          style={{
            position: 'fixed',
            left: rect.left,
            top: rect.top,
            width: Math.min(rect.width, window.innerWidth - rect.left - 16),
            maxHeight: rect.maxHeight,
            overflowY: 'auto',
            background: '#fff',
            border: '1px solid #cbd5e1',
            borderRadius: 10,
            boxShadow: '0 14px 36px rgba(15, 23, 42, 0.22)',
            zIndex: 10050,
          }}
        >
          {filtered.length === 0 ? (
            <div style={{ padding: '10px 12px', fontSize: 12, color: '#64748b' }}>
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
                style={{
                  padding: '8px 11px',
                  cursor: 'pointer',
                  background: i === highlightIdx ? '#eff6ff' : '#fff',
                  borderBottom: '1px solid #f1f5f9',
                  display: 'flex',
                  justifyContent: 'space-between',
                  gap: 8,
                }}
              >
                <div>
                  <div style={{ fontSize: 12.5, fontWeight: 700, color: '#0f172a' }}>{c.display_name}</div>
                  <div style={{ fontSize: 11, color: '#64748b' }}>
                    {c.gstin ? `GSTIN: ${c.gstin}` : 'Unregistered'} {c.state_name ? `• ${c.state_name}` : ''}
                  </div>
                </div>
                <span style={{ fontSize: 10, fontWeight: 700, padding: '2px 7px', borderRadius: 999, background: '#f1f5f9', color: '#334155', alignSelf: 'center' }}>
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
    <div style={{ ...cardStyle, padding: 0, overflowX: 'auto' }}>
      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
        <thead>
          <tr style={{ background: '#f8fafc', borderBottom: '1px solid #e2e8f0', textAlign: 'left' }}>
            <th style={{ padding: '10px 12px' }}>Doc No &amp; Date</th>
            <th style={{ padding: '10px 12px' }}>{showExpenseCat ? 'Expense Head & Payee' : 'Party & GSTIN'}</th>
            {showVendorInv && <th style={{ padding: '10px 12px' }}>Vendor Bill No</th>}
            <th style={{ padding: '10px 12px', textAlign: 'right' }}>Taxable</th>
            <th style={{ padding: '10px 12px', textAlign: 'right' }}>GST</th>
            <th style={{ padding: '10px 12px', textAlign: 'right' }}>Total</th>
            <th style={{ padding: '10px 12px', textAlign: 'right' }}>Balance Due</th>
            {showItc && <th style={{ padding: '10px 12px' }}>ITC &amp; GSTR-2B</th>}
            <th style={{ padding: '10px 12px' }}>Status</th>
            <th style={{ padding: '10px 12px' }}>Actions</th>
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 ? (
            <tr>
              <td colSpan={10} style={{ padding: 30, textAlign: 'center', color: '#64748b' }}>
                Abhi koi entry nahi hai. Upar green/blue button se pehli entry banayein!
              </td>
            </tr>
          ) : (
            rows.map((doc) => {
              const gstSum = Number(doc.cgst_amount || 0) + Number(doc.sgst_amount || 0) + Number(doc.igst_amount || 0);
              return (
                <tr key={doc.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                  <td style={{ padding: '10px 12px', whiteSpace: 'nowrap' }}>
                    <div style={{ fontWeight: 700, color: '#0f172a' }}>{doc.doc_number}</div>
                    <div style={{ fontSize: 11, color: '#64748b' }}>
                      {formatISTDate(doc.doc_date)} • {DOC_TYPE_META[doc.doc_type]?.short}
                    </div>
                  </td>
                  <td style={{ padding: '10px 12px' }}>
                    <div style={{ fontWeight: 600 }}>
                      {showExpenseCat ? (doc.expense_category || 'Expense') : (doc.counterparty_name_snapshot || '—')}
                    </div>
                    <div style={{ fontSize: 11, color: '#64748b' }}>
                      {showExpenseCat
                        ? (doc.counterparty_name_snapshot || 'Direct Expense')
                        : `${doc.counterparty_gstin_snapshot || 'Unregistered'} • ${doc.gst_category}`}
                    </div>
                  </td>
                  {showVendorInv && (
                    <td style={{ padding: '10px 12px', fontFamily: 'monospace', fontSize: 12 }}>
                      {doc.vendor_invoice_number || '—'}
                    </td>
                  )}
                  <td style={{ padding: '10px 12px', textAlign: 'right' }}>{formatINR(doc.taxable_amount)}</td>
                  <td style={{ padding: '10px 12px', textAlign: 'right', color: '#475569' }}>{formatINR(gstSum)}</td>
                  <td style={{ padding: '10px 12px', textAlign: 'right', fontWeight: 700 }}>{formatINR(doc.total_amount)}</td>
                  <td style={{ padding: '10px 12px', textAlign: 'right', fontWeight: 700, color: Number(doc.balance_amount) > 0 ? '#dc2626' : '#16a34a' }}>
                    {formatINR(doc.balance_amount)}
                  </td>
                  {showItc && (
                    <td style={{ padding: '10px 12px' }}>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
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
                          style={{ padding: '3px 6px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 11 }}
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
                          style={{ padding: '3px 6px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 11 }}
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
                  <td style={{ padding: '10px 12px' }}>
                    <span style={statusBadgeStyle(doc.status)}>{doc.status}</span>
                  </td>
                  <td style={{ padding: '10px 12px', whiteSpace: 'nowrap' }}>
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      <button
                        type="button"
                        onClick={() => setPrintDoc(doc)}
                        style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '4px 8px', borderRadius: 6, border: '1px solid #cbd5e1', background: '#fff', fontSize: 11, fontWeight: 600, cursor: 'pointer' }}
                        title="Print / PDF Invoice"
                      >
                        <Printer size={12} /> PDF
                      </button>
                      {canWrite && Number(doc.balance_amount || 0) > 0 && !['DRAFT', 'CANCELLED', 'REVERSED'].includes(doc.status) && (
                        <button
                          type="button"
                          onClick={() => handleOpenPaymentModal(side === 'SALES' ? 'RECEIPT' : 'PAYMENT', doc)}
                          style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '4px 8px', borderRadius: 6, border: '1px solid #16a34a', background: '#f0fdf4', color: '#15803d', fontSize: 11, fontWeight: 600, cursor: 'pointer' }}
                        >
                          <CreditCard size={12} /> {side === 'SALES' ? 'Receive' : 'Pay'}
                        </button>
                      )}
                      {canWrite && Number(doc.paid_amount || 0) === 0 && !['CANCELLED', 'REVERSED'].includes(doc.status) && (
                        <button
                          type="button"
                          onClick={async () => {
                            if (!window.confirm(`Mark ${doc.doc_number} as ${doc.status === 'DRAFT' ? 'CANCELLED' : 'REVERSED'}?`)) return;
                            const res = await cancelOrReverseDocument({ documentId: doc.id, reason: 'User requested reversal' }, { requestedTenantId: workspace?.tenantId || tenantId });
                            if (!res.success) return notify(res.error, 'error');
                            notify(`${doc.doc_number} updated.`, 'success');
                            loadData();
                          }}
                          style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '4px 8px', borderRadius: 6, border: '1px solid #fca5a5', background: '#fef2f2', color: '#b91c1c', fontSize: 11, cursor: 'pointer' }}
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
  );

  if (loading && !workspace) {
    return (
      <div style={{ padding: 32, textAlign: 'center', color: '#475569' }}>
        Loading Billing &amp; GST Book...
      </div>
    );
  }

  if (error) {
    return (
      <div style={{ padding: 24, maxWidth: 640, margin: '24px auto', background: '#fef2f2', border: '1px solid #fecaca', borderRadius: 12, color: '#991b1b' }}>
        <strong>Billing &amp; GST Book Unavailable:</strong> {error}
      </div>
    );
  }

  return (
    <div style={{ width: '100%', maxWidth: 'none', boxSizing: 'border-box', padding: '10px 14px', display: 'flex', flexDirection: 'column', gap: 12 }}>
      {/* Toast Notification */}
      {toast && (
        <div
          style={{
            position: 'fixed',
            bottom: 20,
            right: 20,
            zIndex: 10000,
            padding: '10px 16px',
            borderRadius: 10,
            background: toast.type === 'error' ? '#dc2626' : '#0f766e',
            color: '#fff',
            fontWeight: 600,
            fontSize: 13,
            boxShadow: '0 10px 30px rgba(0,0,0,0.2)',
          }}
        >
          {toast.message}
        </div>
      )}

      {/* Header Bar */}
      <div style={{ ...cardStyle, display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Building2 size={20} color="#0f766e" />
            <h2 style={{ margin: 0, fontSize: 19, fontWeight: 800, color: '#0f172a' }}>
              Billing &amp; GST Book
            </h2>
            <span style={{ fontSize: 11, padding: '2px 8px', borderRadius: 999, background: '#ecfdf5', color: '#047857', fontWeight: 700 }}>
              FY {workspace?.activeFy?.fy_code || '2026-27'}
            </span>
            <span
              title={lastSyncedAt ? `Last synced: ${new Date(lastSyncedAt).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata' })} IST` : 'LocalDB Cache'}
              style={{
                fontSize: 11,
                padding: '2px 8px',
                borderRadius: 999,
                background: syncState === 'delta' || syncState === 'full' ? '#eff6ff' : '#f0fdf4',
                color: syncState === 'delta' || syncState === 'full' ? '#1d4ed8' : '#15803d',
                border: '1px solid #bbf7d0',
                fontWeight: 600,
              }}
            >
              {syncState === 'delta' ? '↻ Delta Syncing...' : syncState === 'full' ? '↻ Full Syncing...' : '⚡ LocalDB Synced'}
            </span>
          </div>
          <div style={{ fontSize: 12, color: '#64748b', marginTop: 3 }}>
            {defaultProfile?.legal_name || 'SuPuja Creations'} • GSTIN: <strong>{defaultProfile?.gstin || 'Not Configured Yet'}</strong> ({defaultProfile?.state_code} {defaultProfile?.state_name})
          </div>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
          <input
            type="month"
            value={monthKey}
            onChange={(e) => setMonthKey(e.target.value)}
            style={{ padding: '7px 10px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 13 }}
          />
          {canWrite && (
            <>
              <button
                type="button"
                onClick={() => openDocCreator('SALES_INVOICE')}
                style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '8px 13px', borderRadius: 8, border: 'none', background: '#1d4ed8', color: '#fff', fontWeight: 700, fontSize: 13, cursor: 'pointer' }}
              >
                <Plus size={15} /> New Sales Invoice
              </button>
              <button
                type="button"
                onClick={() => openDocCreator('PURCHASE_BILL')}
                style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '8px 13px', borderRadius: 8, border: 'none', background: '#7c3aed', color: '#fff', fontWeight: 700, fontSize: 13, cursor: 'pointer' }}
              >
                <Plus size={15} /> Add Purchase Bill
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => handleExportCaExcel(monthKey)}
            style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '8px 13px', borderRadius: 8, border: '1px solid #0f766e', background: '#f0fdfa', color: '#0f766e', fontWeight: 700, fontSize: 13, cursor: 'pointer' }}
          >
            <Download size={15} /> CA Excel
          </button>
          <button
            type="button"
            onClick={() => loadData({ forceFull: false })}
            onDoubleClick={() => loadData({ forceFull: true })}
            style={{ padding: '8px 10px', borderRadius: 8, border: '1px solid #cbd5e1', background: '#fff', cursor: 'pointer' }}
            title="Click: Fast Delta Sync | Double-click: Full Sync"
          >
            <RefreshCw size={15} />
          </button>
        </div>
      </div>

      {/* First-Time GSTIN Setup Alert */}
      {!defaultProfile?.gstin && (
        <div
          style={{
            background: '#fffbeb',
            border: '1px solid #fde68a',
            borderRadius: 12,
            padding: '12px 16px',
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
            color: '#92400e',
            fontSize: 13,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <AlertTriangle size={18} />
            <span>
              <strong>Step 1:</strong> Apna naya 15-digit <strong>GSTIN</strong> aur Bank/UPI details add karein taaki aapke har Tax Invoice par sahi GSTIN aur CGST/SGST/IGST aaye.
            </span>
          </div>
          <button
            type="button"
            onClick={() => selectSubTab('setup')}
            style={{ padding: '6px 12px', borderRadius: 8, border: 'none', background: '#d97706', color: '#fff', fontWeight: 700, fontSize: 12, cursor: 'pointer' }}
          >
            Add My GSTIN Now →
          </button>
        </div>
      )}

      {/* Full-Width Wrapping Navigation Pills */}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, width: '100%' }}>
        {TABS.map((t) => {
          const Icon = t.icon;
          const active = activeTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => selectSubTab(t.id)}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                padding: '8px 13px',
                borderRadius: 9,
                border: active ? '1px solid #0f766e' : '1px solid #e2e8f0',
                background: active ? '#0f766e' : '#ffffff',
                color: active ? '#ffffff' : '#334155',
                fontWeight: 600,
                fontSize: 12.5,
                whiteSpace: 'nowrap',
                cursor: 'pointer',
              }}
            >
              <Icon size={14} /> {t.label}
            </button>
          );
        })}
      </div>

      {/* ================= TAB 1: DASHBOARD ================= */}
      {activeTab === 'dashboard' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
            {[
              { label: `Sales (${monthKey})`, value: formatINR(summary.monthSalesTotal), sub: `Taxable: ${formatINR(summary.monthSalesTaxable)}`, color: '#1d4ed8' },
              { label: `Purchases + Expenses (${monthKey})`, value: formatINR((summary.monthPurchaseTotal || 0) + (summary.monthExpenseTotal || 0)), sub: `Pur: ${formatINR(summary.monthPurchaseTotal)} | Exp: ${formatINR(summary.monthExpenseTotal)}`, color: '#7c3aed' },
              { label: `Output GST vs Eligible ITC`, value: formatINR(summary.netGstPayable), sub: `Out: ${formatINR(summary.totalOutputGst)} − ITC: ${formatINR(summary.totalEligibleItc)}`, color: '#0f766e' },
              { label: 'Customer Receivable (Aana Baaki)', value: formatINR(summary.totalReceivable), sub: `Vendor Payable (Dena Baaki): ${formatINR(summary.totalPayable)}`, color: '#dc2626' },
            ].map((kpi) => (
              <div key={kpi.label} style={{ ...cardStyle, borderLeft: `4px solid ${kpi.color}` }}>
                <div style={{ fontSize: 12, color: '#64748b', fontWeight: 600 }}>{kpi.label}</div>
                <div style={{ fontSize: 22, fontWeight: 800, color: '#0f172a', marginTop: 4 }}>{kpi.value}</div>
                <div style={{ fontSize: 11.5, color: '#475569', marginTop: 4 }}>{kpi.sub}</div>
              </div>
            ))}
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: 14 }}>
            <div style={cardStyle}>
              <h3 style={{ margin: '0 0 10px', fontSize: 15, fontWeight: 700 }}>Quick Daily Actions</h3>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                <button type="button" onClick={() => openDocCreator('SALES_INVOICE')} style={{ padding: 10, borderRadius: 8, border: '1px solid #bfdbfe', background: '#eff6ff', color: '#1d4ed8', fontWeight: 700, cursor: 'pointer', textAlign: 'left' }}>
                  + Sales Tax Invoice
                </button>
                <button type="button" onClick={() => openDocCreator('PURCHASE_BILL')} style={{ padding: 10, borderRadius: 8, border: '1px solid #ddd6fe', background: '#f5f3ff', color: '#6d28d9', fontWeight: 700, cursor: 'pointer', textAlign: 'left' }}>
                  + Vendor Purchase Bill
                </button>
                <button type="button" onClick={() => openDocCreator('EXPENSE_VOUCHER')} style={{ padding: 10, borderRadius: 8, border: '1px solid #fde68a', background: '#fffbeb', color: '#b45309', fontWeight: 700, cursor: 'pointer', textAlign: 'left' }}>
                  + Office / Cloud Expense
                </button>
                <button type="button" onClick={() => handleOpenPaymentModal('RECEIPT')} style={{ padding: 10, borderRadius: 8, border: '1px solid #bbf7d0', background: '#f0fdf4', color: '#15803d', fontWeight: 700, cursor: 'pointer', textAlign: 'left' }}>
                  + Record Payment
                </button>
              </div>
            </div>

            <div style={cardStyle}>
              <h3 style={{ margin: '0 0 10px', fontSize: 15, fontWeight: 700 }}>GST Breakdown ({monthKey})</h3>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, fontSize: 13 }}>
                <div style={{ background: '#f8fafc', padding: 10, borderRadius: 8 }}>
                  <div style={{ fontSize: 11, fontWeight: 700, color: '#64748b' }}>OUTPUT GST (SALES)</div>
                  <div>CGST: <strong>{formatINR(summary.monthOutputCgst)}</strong></div>
                  <div>SGST: <strong>{formatINR(summary.monthOutputSgst)}</strong></div>
                  <div>IGST: <strong>{formatINR(summary.monthOutputIgst)}</strong></div>
                </div>
                <div style={{ background: '#f8fafc', padding: 10, borderRadius: 8 }}>
                  <div style={{ fontSize: 11, fontWeight: 700, color: '#64748b' }}>ELIGIBLE INPUT ITC</div>
                  <div>CGST: <strong>{formatINR(summary.monthInputItcCgst)}</strong></div>
                  <div>SGST: <strong>{formatINR(summary.monthInputItcSgst)}</strong></div>
                  <div>IGST: <strong>{formatINR(summary.monthInputItcIgst)}</strong></div>
                </div>
              </div>
              <div style={{ fontSize: 11.5, color: '#64748b', marginTop: 8 }}>
                Unmatched Bank Entries: <strong>{summary.unmatchedBankCount || 0}</strong> • Vault Documents: <strong>{summary.totalDocumentsCount || 0}</strong>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ================= TAB 2: SALES & INVOICES ================= */}
      {activeTab === 'sales' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
            <input placeholder="Search invoice no or customer..." value={searchText} onChange={(e) => setSearchText(e.target.value)} style={{ ...inputStyle, maxWidth: 320 }} />
            {canWrite && (
              <button type="button" onClick={() => openDocCreator('SALES_INVOICE')} style={{ padding: '8px 14px', borderRadius: 8, border: 'none', background: '#1d4ed8', color: '#fff', fontWeight: 700, cursor: 'pointer' }}>
                + Create Sales Tax Invoice
              </button>
            )}
          </div>
          {renderDocTable(salesDocs, { side: 'SALES' })}
        </div>
      )}

      {/* ================= TAB 3: CREDIT & DEBIT NOTES ================= */}
      {activeTab === 'notes' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
            <input placeholder="Search credit/debit note..." value={searchText} onChange={(e) => setSearchText(e.target.value)} style={{ ...inputStyle, maxWidth: 300 }} />
            {canWrite && (
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button type="button" onClick={() => openDocCreator('CREDIT_NOTE')} style={{ padding: '8px 12px', borderRadius: 8, border: 'none', background: '#0f766e', color: '#fff', fontWeight: 700, fontSize: 12, cursor: 'pointer' }}>
                  + Sales Credit Note
                </button>
                <button type="button" onClick={() => openDocCreator('DEBIT_NOTE')} style={{ padding: '8px 12px', borderRadius: 8, border: 'none', background: '#1d4ed8', color: '#fff', fontWeight: 700, fontSize: 12, cursor: 'pointer' }}>
                  + Sales Debit Note
                </button>
                <button type="button" onClick={() => openDocCreator('PURCHASE_DEBIT_NOTE')} style={{ padding: '8px 12px', borderRadius: 8, border: 'none', background: '#7c3aed', color: '#fff', fontWeight: 700, fontSize: 12, cursor: 'pointer' }}>
                  + Purchase Debit Note
                </button>
              </div>
            )}
          </div>
          {renderDocTable(noteDocs, { showVendorInv: true, side: 'SALES' })}
        </div>
      )}

      {/* ================= TAB 4: PURCHASE REGISTER ================= */}
      {activeTab === 'purchases' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
            <input placeholder="Search vendor bill or supplier..." value={searchText} onChange={(e) => setSearchText(e.target.value)} style={{ ...inputStyle, maxWidth: 320 }} />
            {canWrite && (
              <button type="button" onClick={() => openDocCreator('PURCHASE_BILL')} style={{ padding: '8px 14px', borderRadius: 8, border: 'none', background: '#7c3aed', color: '#fff', fontWeight: 700, cursor: 'pointer' }}>
                + Record Purchase Bill
              </button>
            )}
          </div>
          {renderDocTable(purchaseDocs, { showVendorInv: true, showItc: true, side: 'PURCHASE' })}
        </div>
      )}

      {/* ================= TAB 5: EXPENSE REGISTER ================= */}
      {activeTab === 'expenses' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
            <input placeholder="Search expense category or payee..." value={searchText} onChange={(e) => setSearchText(e.target.value)} style={{ ...inputStyle, maxWidth: 320 }} />
            {canWrite && (
              <button type="button" onClick={() => openDocCreator('EXPENSE_VOUCHER')} style={{ padding: '8px 14px', borderRadius: 8, border: 'none', background: '#b45309', color: '#fff', fontWeight: 700, cursor: 'pointer' }}>
                + Record Expense Voucher
              </button>
            )}
          </div>
          {renderDocTable(expenseDocs, { showVendorInv: true, showItc: true, showExpenseCat: true, side: 'EXPENSE' })}
        </div>
      )}

      {/* ================= TAB 6: PAYMENTS ================= */}
      {activeTab === 'payments' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
            <div style={{ fontSize: 13, color: '#475569' }}>
              Customer Receipts &amp; Vendor Payouts ({payments.length} entries)
            </div>
            {canWrite && (
              <div style={{ display: 'flex', gap: 8 }}>
                <button type="button" onClick={() => handleOpenPaymentModal('RECEIPT')} style={{ padding: '8px 13px', borderRadius: 8, border: 'none', background: '#16a34a', color: '#fff', fontWeight: 700, fontSize: 13, cursor: 'pointer' }}>
                  + Customer Receipt (In)
                </button>
                <button type="button" onClick={() => handleOpenPaymentModal('PAYMENT')} style={{ padding: '8px 13px', borderRadius: 8, border: 'none', background: '#dc2626', color: '#fff', fontWeight: 700, fontSize: 13, cursor: 'pointer' }}>
                  + Vendor Payout (Out)
                </button>
              </div>
            )}
          </div>
          <div style={{ ...cardStyle, padding: 0, overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
              <thead>
                <tr style={{ background: '#f8fafc', borderBottom: '1px solid #e2e8f0', textAlign: 'left' }}>
                  <th style={{ padding: '10px 12px' }}>Receipt / Pay No</th>
                  <th style={{ padding: '10px 12px' }}>Date</th>
                  <th style={{ padding: '10px 12px' }}>Type</th>
                  <th style={{ padding: '10px 12px' }}>Party</th>
                  <th style={{ padding: '10px 12px' }}>Mode &amp; UTR</th>
                  <th style={{ padding: '10px 12px', textAlign: 'right' }}>Amount</th>
                  <th style={{ padding: '10px 12px' }}>Status</th>
                  {canWrite && <th style={{ padding: '10px 12px' }}>Action</th>}
                </tr>
              </thead>
              <tbody>
                {payments.length === 0 ? (
                  <tr>
                    <td colSpan={8} style={{ padding: 28, textAlign: 'center', color: '#64748b' }}>
                      Abhi koi payment record nahi hai.
                    </td>
                  </tr>
                ) : (
                  payments.map((p) => {
                    const cp = p.counterparty_id ? counterpartyMap[p.counterparty_id] : null;
                    return (
                      <tr key={p.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                        <td style={{ padding: '10px 12px', fontWeight: 700 }}>{p.payment_number}</td>
                        <td style={{ padding: '10px 12px' }}>{formatISTDate(p.payment_date)}</td>
                        <td style={{ padding: '10px 12px' }}>
                          <span style={{ fontSize: 11, fontWeight: 700, color: p.direction === 'RECEIPT' ? '#15803d' : '#b91c1c' }}>
                            {p.direction}
                          </span>
                        </td>
                        <td style={{ padding: '10px 12px' }}>{cp?.display_name || '—'}</td>
                        <td style={{ padding: '10px 12px', fontSize: 12 }}>
                          {p.payment_mode} {p.reference_utr ? `• ${p.reference_utr}` : ''}
                        </td>
                        <td style={{ padding: '10px 12px', textAlign: 'right', fontWeight: 700 }}>
                          {formatINR(p.amount)}
                          {Number(p.tds_deducted) > 0 && <div style={{ fontSize: 11, color: '#64748b' }}>TDS: {formatINR(p.tds_deducted)}</div>}
                        </td>
                        <td style={{ padding: '10px 12px' }}>
                          <span style={statusBadgeStyle(p.status)}>{p.status}</span>
                        </td>
                        {canWrite && (
                          <td style={{ padding: '10px 12px' }}>
                            {p.status !== 'REVERSED' && (
                              <button
                                type="button"
                                onClick={async () => {
                                  if (!window.confirm(`Reverse payment ${p.payment_number}? Linked invoice balances will reopen.`)) return;
                                  const res = await reverseFinancePayment({ paymentId: p.id, reason: 'Manual reversal' }, { requestedTenantId: workspace?.tenantId || tenantId });
                                  if (!res.success) return notify(res.error, 'error');
                                  notify('Payment reversed.', 'success');
                                  loadData();
                                }}
                                style={{ padding: '4px 8px', borderRadius: 6, border: '1px solid #fca5a5', background: '#fef2f2', color: '#b91c1c', fontSize: 11, cursor: 'pointer' }}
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
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, justifyContent: 'space-between', alignItems: 'center' }}>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              <input placeholder="Search name, GSTIN, mobile..." value={searchText} onChange={(e) => setSearchText(e.target.value)} style={{ ...inputStyle, width: 240 }} />
              {['ALL', 'CUSTOMER', 'VENDOR'].map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setPartyFilter(f)}
                  style={{
                    padding: '6px 12px',
                    borderRadius: 999,
                    border: '1px solid #cbd5e1',
                    background: partyFilter === f ? '#0f172a' : '#fff',
                    color: partyFilter === f ? '#fff' : '#334155',
                    fontSize: 12,
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  {f === 'ALL' ? 'All Parties' : f === 'CUSTOMER' ? 'Customers' : 'Vendors'}
                </button>
              ))}
            </div>
            {canWrite && (
              <div style={{ display: 'flex', gap: 8 }}>
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleImportParties}
                  style={{ padding: '8px 12px', borderRadius: 8, border: '1px solid #0f766e', background: '#f0fdfa', color: '#0f766e', fontWeight: 700, fontSize: 12.5, cursor: 'pointer' }}
                >
                  Sync from Party Master
                </button>
                <button
                  type="button"
                  onClick={() =>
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
                  }
                  style={{ padding: '8px 14px', borderRadius: 8, border: 'none', background: '#1d4ed8', color: '#fff', fontWeight: 700, fontSize: 13, cursor: 'pointer' }}
                >
                  + Add Customer / Vendor
                </button>
              </div>
            )}
          </div>

          <div style={{ ...cardStyle, padding: 0, overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
              <thead>
                <tr style={{ background: '#f8fafc', borderBottom: '1px solid #e2e8f0', textAlign: 'left' }}>
                  <th style={{ padding: '10px 12px' }}>Party Name</th>
                  <th style={{ padding: '10px 12px' }}>Type</th>
                  <th style={{ padding: '10px 12px' }}>GSTIN &amp; State</th>
                  <th style={{ padding: '10px 12px' }}>Contact</th>
                  <th style={{ padding: '10px 12px', textAlign: 'right' }}>Receivable</th>
                  <th style={{ padding: '10px 12px', textAlign: 'right' }}>Payable</th>
                  {canWrite && <th style={{ padding: '10px 12px' }}>Edit</th>}
                </tr>
              </thead>
              <tbody>
                {filteredParties.length === 0 ? (
                  <tr>
                    <td colSpan={7} style={{ padding: 28, textAlign: 'center', color: '#64748b' }}>
                      Koi Customer ya Vendor add nahi hua hai. Naya add karein ya Party Master se sync karein.
                    </td>
                  </tr>
                ) : (
                  filteredParties.map((c) => (
                    <tr key={c.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                      <td style={{ padding: '10px 12px' }}>
                        <div style={{ fontWeight: 700 }}>{c.display_name}</div>
                        {c.code && <div style={{ fontSize: 11, color: '#64748b' }}>{c.code}</div>}
                      </td>
                      <td style={{ padding: '10px 12px' }}>
                        <span style={{ fontSize: 11, padding: '2px 8px', borderRadius: 999, background: '#f1f5f9', fontWeight: 700 }}>
                          {c.counterparty_type}
                        </span>
                      </td>
                      <td style={{ padding: '10px 12px', fontSize: 12 }}>
                        <div style={{ fontFamily: 'monospace' }}>{c.gstin || 'Unregistered'}</div>
                        <div style={{ color: '#64748b' }}>{c.state_code ? `${c.state_code} — ${c.state_name}` : '—'}</div>
                      </td>
                      <td style={{ padding: '10px 12px', fontSize: 12 }}>
                        <div>{c.phone || '—'}</div>
                        <div style={{ color: '#64748b' }}>{c.email || ''}</div>
                      </td>
                      <td style={{ padding: '10px 12px', textAlign: 'right', fontWeight: 700, color: Number(c.receivable) > 0 ? '#1d4ed8' : '#64748b' }}>
                        {formatINR(c.receivable)}
                      </td>
                      <td style={{ padding: '10px 12px', textAlign: 'right', fontWeight: 700, color: Number(c.payable) > 0 ? '#b91c1c' : '#64748b' }}>
                        {formatINR(c.payable)}
                      </td>
                      {canWrite && (
                        <td style={{ padding: '10px 12px' }}>
                          <button type="button" onClick={() => setPartyModal({ ...c })} style={{ padding: '4px 10px', borderRadius: 6, border: '1px solid #cbd5e1', background: '#fff', fontSize: 12, cursor: 'pointer' }}>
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
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ ...cardStyle, display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
            <div>
              <h3 style={{ margin: 0, fontSize: 16, fontWeight: 800 }}>CA Monthly GST Filing Pack ({monthKey})</h3>
              <div style={{ fontSize: 12.5, color: '#475569', marginTop: 4 }}>
                Is Excel mein 6 clean sheets hain: <strong>GST Summary</strong>, <strong>Sales Register (GSTR-1)</strong>, <strong>Purchase &amp; ITC Register</strong>, <strong>Expenses</strong>, <strong>Outstanding</strong>, aur <strong>Bank Recon</strong>. Bas download karke apne CA ko bhej dein.
              </div>
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <button
                type="button"
                onClick={() => handleExportCaExcel(monthKey)}
                style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '10px 16px', borderRadius: 8, border: 'none', background: '#0f766e', color: '#fff', fontWeight: 700, cursor: 'pointer' }}
              >
                <Download size={16} /> Download {monthKey} CA Excel
              </button>
              <button
                type="button"
                onClick={() => handleExportCaExcel('ALL')}
                style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '10px 14px', borderRadius: 8, border: '1px solid #0f766e', background: '#fff', color: '#0f766e', fontWeight: 700, cursor: 'pointer' }}
              >
                Full Year Excel
              </button>
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 12 }}>
            <div style={cardStyle}>
              <div style={{ fontSize: 12, fontWeight: 700, color: '#1d4ed8' }}>GSTR-1 PREP (OUTWARD SALES)</div>
              <div style={{ fontSize: 22, fontWeight: 800, marginTop: 6 }}>{formatINR(summary.monthSalesTotal)}</div>
              <div style={{ fontSize: 12, color: '#475569', marginTop: 6 }}>
                Taxable: {formatINR(summary.monthSalesTaxable)}<br />
                Output CGST: {formatINR(summary.monthOutputCgst)} | SGST: {formatINR(summary.monthOutputSgst)}<br />
                Output IGST: {formatINR(summary.monthOutputIgst)}
              </div>
            </div>
            <div style={cardStyle}>
              <div style={{ fontSize: 12, fontWeight: 700, color: '#7c3aed' }}>GSTR-2B / INPUT ITC (ELIGIBLE ONLY)</div>
              <div style={{ fontSize: 22, fontWeight: 800, marginTop: 6 }}>{formatINR(summary.totalEligibleItc)}</div>
              <div style={{ fontSize: 12, color: '#475569', marginTop: 6 }}>
                ITC CGST: {formatINR(summary.monthInputItcCgst)} | SGST: {formatINR(summary.monthInputItcSgst)}<br />
                ITC IGST: {formatINR(summary.monthInputItcIgst)}<br />
                <em>Ineligible / Pending Review bills are excluded automatically.</em>
              </div>
            </div>
            <div style={cardStyle}>
              <div style={{ fontSize: 12, fontWeight: 700, color: '#0f766e' }}>ESTIMATED NET GST PAYABLE (GSTR-3B)</div>
              <div style={{ fontSize: 22, fontWeight: 800, marginTop: 6 }}>{formatINR(summary.netGstPayable)}</div>
              <div style={{ fontSize: 12, color: '#475569', marginTop: 6 }}>
                Output GST ({formatINR(summary.totalOutputGst)}) − Eligible ITC ({formatINR(summary.totalEligibleItc)}).<br />
                <strong>Note:</strong> Final statutory return must always be verified by your CA before portal filing.
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ================= TAB 11: GST & BANK SETUP ================= */}
      {activeTab === 'setup' && profileForm && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(380px, 1fr))', gap: 16 }}>
          <form onSubmit={handleSaveProfile} style={{ ...cardStyle, display: 'flex', flexDirection: 'column', gap: 12 }}>
            <h3 style={{ margin: 0, fontSize: 16, fontWeight: 800 }}>Company GSTIN, Address &amp; Bank Details</h3>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <div>
                <label style={{ fontSize: 12, fontWeight: 600 }}>Legal Business Name *</label>
                <input required value={profileForm.legal_name || ''} onChange={(e) => setProfileForm({ ...profileForm, legal_name: e.target.value })} style={inputStyle} />
              </div>
              <div>
                <label style={{ fontSize: 12, fontWeight: 600 }}>Trade Name</label>
                <input value={profileForm.trade_name || ''} onChange={(e) => setProfileForm({ ...profileForm, trade_name: e.target.value })} style={inputStyle} />
              </div>
              <div>
                <label style={{ fontSize: 12, fontWeight: 600 }}>15-Digit GSTIN</label>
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
                  style={inputStyle}
                />
              </div>
              <div>
                <label style={{ fontSize: 12, fontWeight: 600 }}>PAN</label>
                <input value={profileForm.pan || ''} onChange={(e) => setProfileForm({ ...profileForm, pan: e.target.value.toUpperCase() })} style={inputStyle} />
              </div>
              <div>
                <label style={{ fontSize: 12, fontWeight: 600 }}>State *</label>
                <select
                  value={profileForm.state_code || '03'}
                  onChange={(e) => setProfileForm({ ...profileForm, state_code: e.target.value, state_name: STATE_BY_CODE[e.target.value] || '' })}
                  style={inputStyle}
                >
                  {INDIAN_STATES.map((s) => (
                    <option key={s.code} value={s.code}>{s.code} — {s.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label style={{ fontSize: 12, fontWeight: 600 }}>Registration Type</label>
                <select value={profileForm.registration_type || 'REGULAR'} onChange={(e) => setProfileForm({ ...profileForm, registration_type: e.target.value })} style={inputStyle}>
                  <option value="REGULAR">Regular GST</option>
                  <option value="COMPOSITION">Composition Scheme</option>
                  <option value="UNREGISTERED">Unregistered</option>
                  <option value="SEZ">SEZ</option>
                </select>
              </div>
              <div style={{ gridColumn: '1 / -1' }}>
                <label style={{ fontSize: 12, fontWeight: 600 }}>Registered Address</label>
                <input value={profileForm.address_line || ''} onChange={(e) => setProfileForm({ ...profileForm, address_line: e.target.value })} style={inputStyle} />
              </div>
              <div>
                <label style={{ fontSize: 12, fontWeight: 600 }}>City</label>
                <input value={profileForm.city || ''} onChange={(e) => setProfileForm({ ...profileForm, city: e.target.value })} style={inputStyle} />
              </div>
              <div>
                <label style={{ fontSize: 12, fontWeight: 600 }}>PIN Code</label>
                <input value={profileForm.pincode || ''} onChange={(e) => setProfileForm({ ...profileForm, pincode: e.target.value })} style={inputStyle} />
              </div>
              <div>
                <label style={{ fontSize: 12, fontWeight: 600 }}>Bank Name</label>
                <input value={profileForm.bank_name || ''} onChange={(e) => setProfileForm({ ...profileForm, bank_name: e.target.value })} style={inputStyle} />
              </div>
              <div>
                <label style={{ fontSize: 12, fontWeight: 600 }}>Account Holder Name</label>
                <input value={profileForm.account_holder || ''} onChange={(e) => setProfileForm({ ...profileForm, account_holder: e.target.value })} style={inputStyle} />
              </div>
              <div>
                <label style={{ fontSize: 12, fontWeight: 600 }}>Bank Account No</label>
                <input value={profileForm.account_number || ''} onChange={(e) => setProfileForm({ ...profileForm, account_number: e.target.value })} style={inputStyle} />
              </div>
              <div>
                <label style={{ fontSize: 12, fontWeight: 600 }}>IFSC Code</label>
                <input value={profileForm.ifsc_code || ''} onChange={(e) => setProfileForm({ ...profileForm, ifsc_code: e.target.value.toUpperCase() })} style={inputStyle} />
              </div>
              <div>
                <label style={{ fontSize: 12, fontWeight: 600 }}>UPI ID (Printed on Invoice)</label>
                <input value={profileForm.upi_id || ''} onChange={(e) => setProfileForm({ ...profileForm, upi_id: e.target.value })} style={inputStyle} />
              </div>
              <div>
                <label style={{ fontSize: 12, fontWeight: 600 }}>Invoice Prefix (e.g. SPC / INV)</label>
                <input value={profileForm.invoice_prefix || 'INV'} onChange={(e) => setProfileForm({ ...profileForm, invoice_prefix: e.target.value.toUpperCase() })} style={inputStyle} />
              </div>
            </div>
            {canWrite && (
              <button disabled={saving} type="submit" style={{ padding: '10px 16px', borderRadius: 8, border: 'none', background: '#0f766e', color: '#fff', fontWeight: 700, cursor: 'pointer', alignSelf: 'flex-start' }}>
                <CheckCircle2 size={15} style={{ display: 'inline', verticalAlign: 'middle', marginRight: 6 }} />
                {saving ? 'Saving...' : 'Save GSTIN & Bank Profile'}
              </button>
            )}
          </form>

          {/* HSN / SAC Tax Master */}
          <div style={{ ...cardStyle, display: 'flex', flexDirection: 'column', gap: 12 }}>
            <h3 style={{ margin: 0, fontSize: 16, fontWeight: 800 }}>HSN / SAC &amp; Variable GST Rates</h3>
            {canWrite && (
              <form onSubmit={handleSaveTaxCode} style={{ display: 'grid', gridTemplateColumns: '85px 100px 1fr 85px auto', gap: 6, alignItems: 'center' }}>
                <select value={taxForm.code_type} onChange={(e) => setTaxForm({ ...taxForm, code_type: e.target.value, supply_type: e.target.value === 'HSN' ? 'GOODS' : 'SERVICES' })} style={inputStyle}>
                  <option value="SAC">SAC</option>
                  <option value="HSN">HSN</option>
                </select>
                <input required placeholder="Code" value={taxForm.code} onChange={(e) => setTaxForm({ ...taxForm, code: e.target.value })} style={inputStyle} />
                <input required placeholder="Service / Item description" value={taxForm.description} onChange={(e) => setTaxForm({ ...taxForm, description: e.target.value })} style={inputStyle} />
                <select value={taxForm.gst_rate} onChange={(e) => setTaxForm({ ...taxForm, gst_rate: Number(e.target.value) })} style={inputStyle}>
                  {GST_RATES.map((r) => <option key={r} value={r}>{r}%</option>)}
                </select>
                <button disabled={saving} type="submit" style={{ padding: '8px 12px', borderRadius: 8, border: 'none', background: '#1d4ed8', color: '#fff', fontWeight: 700, cursor: 'pointer' }}>Add</button>
              </form>
            )}
            <div style={{ maxHeight: 380, overflowY: 'auto', border: '1px solid #e2e8f0', borderRadius: 8 }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5 }}>
                <thead>
                  <tr style={{ background: '#f8fafc', borderBottom: '1px solid #e2e8f0', textAlign: 'left' }}>
                    <th style={{ padding: 8 }}>Code</th>
                    <th style={{ padding: 8 }}>Description</th>
                    <th style={{ padding: 8, textAlign: 'right' }}>GST %</th>
                  </tr>
                </thead>
                <tbody>
                  {taxCodes.map((tc) => (
                    <tr key={tc.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                      <td style={{ padding: 8, fontFamily: 'monospace', fontWeight: 700 }}>{tc.code_type} {tc.code}</td>
                      <td style={{ padding: 8 }}>{tc.description}</td>
                      <td style={{ padding: 8, textAlign: 'right', fontWeight: 700 }}>{Number(tc.gst_rate)}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ================= MODAL: CREATE DOCUMENT ================= */}
      {docModalType && docForm && (
        <div
          style={{ position: 'fixed', inset: 0, zIndex: 9990, background: 'rgba(15,23,42,0.6)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 14 }}
          onClick={() => setDocModalType(null)}
        >
          <div
            style={{ background: '#fff', width: '100%', maxWidth: 960, maxHeight: '92vh', borderRadius: 14, overflow: 'hidden', display: 'flex', flexDirection: 'column' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ padding: '14px 18px', background: '#0f172a', color: '#fff', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <strong>New {DOC_TYPE_META[docModalType]?.label}</strong>
              <button type="button" onClick={() => setDocModalType(null)} style={{ background: 'transparent', border: 'none', color: '#fff', fontSize: 18, cursor: 'pointer' }}>✕</button>
            </div>

            <div style={{ padding: 18, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 10 }}>
                <div style={{ gridColumn: 'span 2' }}>
                  <label style={{ fontSize: 12, fontWeight: 600 }}>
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
                  <label style={{ fontSize: 12, fontWeight: 600 }}>Document Date *</label>
                  <input type="date" value={docForm.doc_date} onChange={(e) => setDocForm({ ...docForm, doc_date: e.target.value })} style={inputStyle} />
                </div>

                <div>
                  <label style={{ fontSize: 12, fontWeight: 600 }}>Place of Supply (State)</label>
                  <select
                    value={docForm.place_of_supply_state_code}
                    onChange={(e) => setDocForm({ ...docForm, place_of_supply_state_code: e.target.value })}
                    style={inputStyle}
                  >
                    {INDIAN_STATES.map((s) => (
                      <option key={s.code} value={s.code}>{s.code} — {s.name}</option>
                    ))}
                  </select>
                </div>

                {['PURCHASE_BILL', 'PURCHASE_DEBIT_NOTE', 'PURCHASE_CREDIT_NOTE', 'EXPENSE_VOUCHER'].includes(docModalType) && (
                  <div>
                    <label style={{ fontSize: 12, fontWeight: 600 }}>Vendor Invoice / Bill No</label>
                    <input
                      placeholder="Supplier's bill number"
                      value={docForm.vendor_invoice_number}
                      onChange={(e) => setDocForm({ ...docForm, vendor_invoice_number: e.target.value })}
                      style={inputStyle}
                    />
                  </div>
                )}

                {docModalType === 'EXPENSE_VOUCHER' && (
                  <div>
                    <label style={{ fontSize: 12, fontWeight: 600 }}>Expense Category</label>
                    <select value={docForm.expense_category} onChange={(e) => setDocForm({ ...docForm, expense_category: e.target.value })} style={inputStyle}>
                      {EXPENSE_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
                    </select>
                  </div>
                )}

                {['CREDIT_NOTE', 'DEBIT_NOTE', 'PURCHASE_DEBIT_NOTE', 'PURCHASE_CREDIT_NOTE'].includes(docModalType) && (
                  <div>
                    <label style={{ fontSize: 12, fontWeight: 600 }}>Linked Original Invoice (Optional)</label>
                    <select value={docForm.original_document_id} onChange={(e) => setDocForm({ ...docForm, original_document_id: e.target.value })} style={inputStyle}>
                      <option value="">None</option>
                      {documents.filter((d) => ['SALES_INVOICE', 'PURCHASE_BILL'].includes(d.doc_type)).map((d) => (
                        <option key={d.id} value={d.id}>{d.doc_number} — {d.counterparty_name_snapshot}</option>
                      ))}
                    </select>
                  </div>
                )}

                {['PURCHASE_BILL', 'EXPENSE_VOUCHER'].includes(docModalType) && (
                  <div>
                    <label style={{ fontSize: 12, fontWeight: 600 }}>ITC Eligibility</label>
                    <select value={docForm.itc_eligibility} onChange={(e) => setDocForm({ ...docForm, itc_eligibility: e.target.value })} style={inputStyle}>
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
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                  <strong style={{ fontSize: 13 }}>Line Items</strong>
                  <button
                    type="button"
                    onClick={() => setDocForm({ ...docForm, lines: [...docForm.lines, EMPTY_LINE()] })}
                    style={{ padding: '4px 10px', borderRadius: 6, border: '1px solid #1d4ed8', background: '#eff6ff', color: '#1d4ed8', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}
                  >
                    + Add Line
                  </button>
                </div>
                <div style={{ overflowX: 'auto', border: '1px solid #e2e8f0', borderRadius: 8 }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
                    <thead>
                      <tr style={{ background: '#f8fafc', borderBottom: '1px solid #e2e8f0', textAlign: 'left' }}>
                        <th style={{ padding: 6 }}>Item / Service *</th>
                        <th style={{ padding: 6, width: 105 }}>HSN/SAC</th>
                        <th style={{ padding: 6, width: 70 }}>Qty</th>
                        <th style={{ padding: 6, width: 110 }}>Rate (₹)</th>
                        <th style={{ padding: 6, width: 85 }}>GST %</th>
                        <th style={{ padding: 6, width: 105, textAlign: 'right' }}>Line Total</th>
                        <th style={{ padding: 6, width: 36 }}></th>
                      </tr>
                    </thead>
                    <tbody>
                      {docForm.lines.map((line, idx) => {
                        const calcLine = liveTotals?.lines?.[idx];
                        return (
                          <tr key={idx} style={{ borderBottom: '1px solid #f1f5f9' }}>
                            <td style={{ padding: 6 }}>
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
                            <td style={{ padding: 6 }}>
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
                                style={inputStyle}
                              />
                            </td>
                            <td style={{ padding: 6 }}>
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
                                style={inputStyle}
                              />
                            </td>
                            <td style={{ padding: 6 }}>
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
                                style={inputStyle}
                              />
                            </td>
                            <td style={{ padding: 6 }}>
                              <select
                                value={line.gst_rate}
                                onChange={(e) => {
                                  const next = [...docForm.lines];
                                  next[idx] = { ...next[idx], gst_rate: Number(e.target.value) };
                                  setDocForm({ ...docForm, lines: next });
                                }}
                                style={inputStyle}
                              >
                                {GST_RATES.map((r) => <option key={r} value={r}>{r}%</option>)}
                              </select>
                            </td>
                            <td style={{ padding: 6, textAlign: 'right', fontWeight: 700 }}>
                              {formatINR(calcLine?.line_total || 0)}
                            </td>
                            <td style={{ padding: 6 }}>
                              {docForm.lines.length > 1 && (
                                <button
                                  type="button"
                                  onClick={() => setDocForm({ ...docForm, lines: docForm.lines.filter((_, i) => i !== idx) })}
                                  style={{ border: 'none', background: 'transparent', color: '#dc2626', cursor: 'pointer' }}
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
              <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 1fr', gap: 14 }}>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <input placeholder="E-Way Bill No (Optional, for Goods > ₹50,000)" value={docForm.eway_bill_no} onChange={(e) => setDocForm({ ...docForm, eway_bill_no: e.target.value })} style={inputStyle} />
                  <textarea rows={3} placeholder="Notes / Remarks" value={docForm.notes} onChange={(e) => setDocForm({ ...docForm, notes: e.target.value })} style={inputStyle} />
                </div>
                <div style={{ background: '#f8fafc', border: '1px solid #cbd5e1', borderRadius: 10, padding: 12, fontSize: 13 }}>
                  <div style={{ fontSize: 11, fontWeight: 700, color: '#0f766e', marginBottom: 6 }}>
                    AUTO TAX MODE: {liveTotals?.tax_regime?.replace(/_/g, ' ')}
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>Taxable Value:</span><strong>{formatINR(liveTotals?.taxable_amount)}</strong></div>
                  {Number(liveTotals?.cgst_amount) > 0 && <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>CGST:</span><span>{formatINR(liveTotals?.cgst_amount)}</span></div>}
                  {Number(liveTotals?.sgst_amount) > 0 && <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>SGST:</span><span>{formatINR(liveTotals?.sgst_amount)}</span></div>}
                  {Number(liveTotals?.igst_amount) > 0 && <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>IGST:</span><span>{formatINR(liveTotals?.igst_amount)}</span></div>}
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 8, paddingTop: 8, borderTop: '2px solid #0f172a', fontSize: 16, fontWeight: 800 }}>
                    <span>Grand Total:</span>
                    <span>{formatINR(liveTotals?.total_amount)}</span>
                  </div>
                </div>
              </div>
            </div>

            <div style={{ padding: '12px 18px', borderTop: '1px solid #e2e8f0', display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button type="button" onClick={() => setDocModalType(null)} style={{ padding: '8px 14px', borderRadius: 8, border: '1px solid #cbd5e1', background: '#fff', cursor: 'pointer' }}>Cancel</button>
              <button disabled={saving} type="button" onClick={() => handleSaveDocument('DRAFT')} style={{ padding: '8px 14px', borderRadius: 8, border: '1px solid #475569', background: '#f8fafc', fontWeight: 700, cursor: 'pointer' }}>Save as Draft</button>
              <button disabled={saving} type="button" onClick={() => handleSaveDocument('POSTED')} style={{ padding: '8px 18px', borderRadius: 8, border: 'none', background: '#0f766e', color: '#fff', fontWeight: 700, cursor: 'pointer' }}>
                {saving ? 'Posting...' : 'Finalize & Post'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================= MODAL: RECORD PAYMENT ================= */}
      {paymentModal && (
        <div
          style={{ position: 'fixed', inset: 0, zIndex: 9990, background: 'rgba(15,23,42,0.6)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 14 }}
          onClick={() => setPaymentModal(null)}
        >
          <form
            onSubmit={handleSavePayment}
            style={{ background: '#fff', width: '100%', maxWidth: 520, borderRadius: 14, padding: 18, display: 'flex', flexDirection: 'column', gap: 10 }}
            onClick={(e) => e.stopPropagation()}
          >
            <h3 style={{ margin: 0, fontSize: 16, fontWeight: 800 }}>
              {paymentModal.direction === 'RECEIPT' ? 'Record Customer Payment (Receipt)' : 'Record Vendor Payment (Payout)'}
            </h3>
            <select value={paymentModal.counterparty_id} onChange={(e) => setPaymentModal({ ...paymentModal, counterparty_id: e.target.value })} style={inputStyle}>
              <option value="">-- Select Customer / Vendor --</option>
              {counterparties.map((c) => <option key={c.id} value={c.id}>{c.display_name}</option>)}
            </select>
            <select value={paymentModal.document_id} onChange={(e) => setPaymentModal({ ...paymentModal, document_id: e.target.value })} style={inputStyle}>
              <option value="">-- Link Against Open Invoice / Bill (Optional) --</option>
              {documents.filter((d) => Number(d.balance_amount) > 0 && !['DRAFT', 'CANCELLED', 'REVERSED'].includes(d.status)).map((d) => (
                <option key={d.id} value={d.id}>{d.doc_number} • {d.counterparty_name_snapshot} (Due: {formatINR(d.balance_amount)})</option>
              ))}
            </select>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              <input required type="date" value={paymentModal.payment_date} onChange={(e) => setPaymentModal({ ...paymentModal, payment_date: e.target.value })} style={inputStyle} />
              <select value={paymentModal.payment_mode} onChange={(e) => setPaymentModal({ ...paymentModal, payment_mode: e.target.value })} style={inputStyle}>
                <option value="UPI">UPI</option>
                <option value="BANK_TRANSFER">Bank Transfer</option>
                <option value="NEFT_RTGS">NEFT / RTGS</option>
                <option value="IMPS">IMPS</option>
                <option value="CASH">Cash</option>
                <option value="CHEQUE">Cheque</option>
                <option value="CARD">Card</option>
              </select>
              <input required type="number" step="0.01" min="0.01" placeholder="Amount (₹)" value={paymentModal.amount} onChange={(e) => setPaymentModal({ ...paymentModal, amount: e.target.value })} style={inputStyle} />
              <input type="number" step="0.01" min="0" placeholder="TDS Deducted (₹)" value={paymentModal.tds_deducted} onChange={(e) => setPaymentModal({ ...paymentModal, tds_deducted: e.target.value })} style={inputStyle} />
            </div>
            <input placeholder="UTR / Transaction Reference No (Optional)" value={paymentModal.reference_utr} onChange={(e) => setPaymentModal({ ...paymentModal, reference_utr: e.target.value })} style={inputStyle} />
            <select value={paymentModal.bank_account_id} onChange={(e) => setPaymentModal({ ...paymentModal, bank_account_id: e.target.value })} style={inputStyle}>
              <option value="">-- Select Bank Account (Optional) --</option>
              {bankAccounts.map((b) => <option key={b.id} value={b.id}>{b.account_name} ({b.bank_name})</option>)}
            </select>
            <input placeholder="Notes" value={paymentModal.notes} onChange={(e) => setPaymentModal({ ...paymentModal, notes: e.target.value })} style={inputStyle} />
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 6 }}>
              <button type="button" onClick={() => setPaymentModal(null)} style={{ padding: '8px 14px', borderRadius: 8, border: '1px solid #cbd5e1', background: '#fff', cursor: 'pointer' }}>Cancel</button>
              <button disabled={saving} type="submit" style={{ padding: '8px 16px', borderRadius: 8, border: 'none', background: '#16a34a', color: '#fff', fontWeight: 700, cursor: 'pointer' }}>
                {saving ? 'Saving...' : 'Save Payment'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ================= MODAL: ADD / EDIT CUSTOMER OR VENDOR ================= */}
      {partyModal && (
        <div
          style={{ position: 'fixed', inset: 0, zIndex: 9990, background: 'rgba(15,23,42,0.6)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 14 }}
          onClick={() => setPartyModal(null)}
        >
          <form
            onSubmit={handleSaveParty}
            style={{ background: '#fff', width: '100%', maxWidth: 620, borderRadius: 14, padding: 18, display: 'flex', flexDirection: 'column', gap: 10 }}
            onClick={(e) => e.stopPropagation()}
          >
            <h3 style={{ margin: 0, fontSize: 16, fontWeight: 800 }}>
              {partyModal.id ? 'Edit Customer / Vendor' : 'Add Customer / Vendor'}
            </h3>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              <select value={partyModal.counterparty_type} onChange={(e) => setPartyModal({ ...partyModal, counterparty_type: e.target.value })} style={inputStyle}>
                <option value="CUSTOMER">Customer</option>
                <option value="VENDOR">Vendor / Supplier</option>
                <option value="BOTH">Both (Customer &amp; Vendor)</option>
              </select>
              <input required placeholder="Firm / Party Name *" value={partyModal.display_name || ''} onChange={(e) => setPartyModal({ ...partyModal, display_name: e.target.value })} style={inputStyle} />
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
                style={inputStyle}
              />
              <select value={partyModal.state_code || '03'} onChange={(e) => setPartyModal({ ...partyModal, state_code: e.target.value, state_name: STATE_BY_CODE[e.target.value] || '' })} style={inputStyle}>
                {INDIAN_STATES.map((s) => <option key={s.code} value={s.code}>{s.code} — {s.name}</option>)}
              </select>
              <input placeholder="Phone / Mobile" value={partyModal.phone || ''} onChange={(e) => setPartyModal({ ...partyModal, phone: e.target.value })} style={inputStyle} />
              <input placeholder="Email" value={partyModal.email || ''} onChange={(e) => setPartyModal({ ...partyModal, email: e.target.value })} style={inputStyle} />
              <input placeholder="Billing Address" value={partyModal.billing_address || ''} onChange={(e) => setPartyModal({ ...partyModal, billing_address: e.target.value })} style={{ ...inputStyle, gridColumn: '1 / -1' }} />
              <input placeholder="Bank Name (For Vendors)" value={partyModal.bank_name || ''} onChange={(e) => setPartyModal({ ...partyModal, bank_name: e.target.value })} style={inputStyle} />
              <input placeholder="Bank A/C No or UPI ID" value={partyModal.account_number || ''} onChange={(e) => setPartyModal({ ...partyModal, account_number: e.target.value })} style={inputStyle} />
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 6 }}>
              <button type="button" onClick={() => setPartyModal(null)} style={{ padding: '8px 14px', borderRadius: 8, border: '1px solid #cbd5e1', background: '#fff', cursor: 'pointer' }}>Cancel</button>
              <button disabled={saving} type="submit" style={{ padding: '8px 16px', borderRadius: 8, border: 'none', background: '#1d4ed8', color: '#fff', fontWeight: 700, cursor: 'pointer' }}>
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
